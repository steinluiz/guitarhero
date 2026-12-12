/**
 * Cloudflare Workers entry. Workers Assets serves the built site; `/ws` goes
 * to one Durable Object that runs the same hub as the Bun server, so every
 * session and room lives in a single in-memory instance, as it does locally.
 * The catalog admin needs a filesystem, ffmpeg and yt-dlp, so it stays local.
 */
import { MAX_MESSAGE_BYTES } from "@gh/protocol";
import { serverBusy } from "../../server-messages.ts";
import { SONGS } from "../../song-catalog.ts";
import { loadCatalogSong, type RoomSong } from "./rooms/catalog.ts";
import {
  createHub,
  DEFAULT_LIMITS,
  type HubSocket,
  newConnection,
} from "./transport/hub.ts";

// Minimal Workers runtime types, so the repo needs no extra type package.
interface CfWebSocket extends WebSocket {
  accept(): void;
}
declare const WebSocketPair: {
  new (): { 0: CfWebSocket; 1: CfWebSocket };
};
interface Fetcher {
  fetch(input: Request | string | URL, init?: RequestInit): Promise<Response>;
}
interface DurableObjectNamespace {
  idFromName(name: string): unknown;
  get(id: unknown): Fetcher;
}
interface Env {
  readonly ASSETS: Fetcher;
  readonly LOBBY: DurableObjectNamespace;
}

const maxSockets = DEFAULT_LIMITS.maxSessions * 2 + 8;
const encoder = new TextEncoder();

class WorkerSocket implements HubSocket {
  readonly data = newConnection();
  readonly topics = new Set<string>();
  readonly ws: CfWebSocket;
  readonly #onClosed: (socket: WorkerSocket) => void;
  #closed = false;

  constructor(ws: CfWebSocket, onClosed: (socket: WorkerSocket) => void) {
    this.ws = ws;
    this.#onClosed = onClosed;
  }

  get readyState(): number {
    return this.#closed ? 3 : this.ws.readyState;
  }

  send(text: string): void {
    try {
      this.ws.send(text);
    } catch {
      this.closed();
    }
  }

  close(code?: number, reason?: string): void {
    try {
      this.ws.close(code, reason);
    } catch {
      // Workers accepts fewer close codes than Bun; fall back to a normal close.
      try {
        this.ws.close(1000, reason);
      } catch {}
    }
    // Bun reports server-initiated closes asynchronously; match that.
    queueMicrotask(() => this.closed());
  }

  subscribe(topic: string): void {
    this.topics.add(topic);
  }

  unsubscribe(topic: string): void {
    this.topics.delete(topic);
  }

  closed(): void {
    if (this.#closed) return;
    this.#closed = true;
    this.#onClosed(this);
  }
}

export class Lobby {
  readonly #sockets = new Set<WorkerSocket>();
  readonly #songs = new Map<string, Promise<RoomSong>>();
  readonly #hub: ReturnType<typeof createHub>;
  readonly #env: Env;

  constructor(_state: unknown, env: Env) {
    this.#env = env;
    this.#hub = createHub({
      limits: DEFAULT_LIMITS,
      loadSong: (id) => this.#loadSong(id),
      publish: (topic, text) => {
        for (const socket of this.#sockets)
          if (socket.topics.has(topic)) socket.send(text);
      },
    });
  }

  /**
   * Charts load when a host first picks the song, then stay cached. Loading
   * the whole catalog up front would exceed the Workers subrequest limit.
   */
  #loadSong(id: string): Promise<RoomSong | undefined> {
    const entry = SONGS.find((song) => song.id === id);
    if (!entry) return Promise.resolve(undefined);
    let song = this.#songs.get(id);
    if (!song) {
      song = loadCatalogSong(entry, async (path) => {
        const response = await this.#env.ASSETS.fetch(
          new URL(path, "https://assets.invalid"),
        );
        if (!response.ok) throw new Error(`${path}: ${response.status}`);
        return response.arrayBuffer();
      });
      this.#songs.set(id, song);
      // Retry on the next pick if this load failed.
      song.catch(() => this.#songs.delete(id));
    }
    return song;
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket")
      return new Response(null, { status: 426 });
    if (this.#sockets.size >= maxSockets)
      return new Response(serverBusy, { status: 503 });
    const hub = this.#hub;
    const pair = new WebSocketPair();
    const ws = pair[1];
    ws.accept();
    const socket = new WorkerSocket(ws, (closed) => {
      this.#sockets.delete(closed);
      hub.close(closed);
    });
    this.#sockets.add(socket);
    ws.addEventListener("message", (event) => {
      if (typeof event.data !== "string") return;
      if (encoder.encode(event.data).byteLength > MAX_MESSAGE_BYTES) {
        socket.close(1009, "message too big");
        return;
      }
      hub.message(socket, event.data);
    });
    ws.addEventListener("close", () => socket.closed());
    ws.addEventListener("error", () => socket.closed());
    return new Response(null, {
      status: 101,
      webSocket: pair[0],
    } as ResponseInit);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === "/healthz") return new Response("ok");
    if (pathname === "/ws")
      return env.LOBBY.get(env.LOBBY.idFromName("lobby")).fetch(request);
    if (pathname.startsWith("/api/"))
      return new Response(null, { status: 404 });
    return env.ASSETS.fetch(request);
  },
};
