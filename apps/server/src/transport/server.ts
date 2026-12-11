import { ENGINE_VERSION } from "@gh/engine";
import {
  type ClientMessage,
  decodeClientMessage,
  helloHandshakeSchema,
  MAX_MESSAGE_BYTES,
  PROTOCOL_VERSION,
  ROOM_CODE_ALPHABET,
  type ServerMessage,
} from "@gh/protocol";
import type { ServerWebSocket } from "bun";
import { missingChart, reloadPage, roomNotFound } from "../../../pt-BR.ts";
import {
  type Room,
  type RoomAction,
  RoomActor,
  type RoomEffect,
  SEAT_HOLD_MS,
} from "../rooms/actor.ts";
import {
  loadCatalog,
  prepareCustomSong,
  type RoomSong,
} from "../rooms/catalog.ts";
import { MatchScoring } from "../scoring/match.ts";
import { serveStatic } from "./static.ts";

interface Connection {
  session: Session | null;
  pending: Promise<void> | null;
}

type Socket = ServerWebSocket<Connection>;
type Timer = ReturnType<typeof setTimeout>;

interface Session {
  readonly id: string;
  readonly token: string;
  name: string;
  socket: Socket | null;
  room: RoomEntry | null;
  expiry: Timer | null;
}

interface RoomEntry {
  room: Room;
  readonly timers: Map<string, Timer>;
  scoring: MatchScoring | null;
}

export interface ServerOptions {
  readonly port?: number;
  readonly hostname?: string;
  readonly webDist?: URL;
  readonly catalogAssets?: URL;
}

// The source file lives one level deeper than the bundled entry point.
const appRoot = new URL(
  import.meta.url.endsWith("/transport/server.ts") ? "../../" : "../",
  import.meta.url,
);
const webDistPath = new URL("../web/dist/", appRoot);
const publicPath = new URL("../../public/", appRoot);

function encodeRoomCode(rooms: ReadonlyMap<string, RoomEntry>): string {
  let code: string;
  do {
    const letters = crypto.getRandomValues(new Uint8Array(4));
    code = Array.from(letters, (letter) =>
      ROOM_CODE_ALPHABET.charAt(letter % ROOM_CODE_ALPHABET.length),
    ).join("");
  } while (rooms.has(code));
  return code;
}

function send(socket: Socket | null, message: ServerMessage): void {
  if (socket?.readyState !== 1) return;
  let text = JSON.stringify(message);
  if (
    message.type === "resume" &&
    message.match &&
    new TextEncoder().encode(text).byteLength > MAX_MESSAGE_BYTES
  ) {
    // When the custom chart and replay cannot share a frame, deliver match metadata first.
    const { match, ...resume } = message;
    socket.send(
      JSON.stringify({
        ...match,
        type: "load",
        protocolVersion: PROTOCOL_VERSION,
      }),
    );
    text = JSON.stringify(resume);
  }
  socket.send(text);
}

function sendError(socket: Socket, message: string): void {
  send(socket, { type: "error", protocolVersion: PROTOCOL_VERSION, message });
}

export async function startServer(options: ServerOptions = {}) {
  const webDist = options.webDist ?? webDistPath;
  const catalog = await loadCatalog(
    options.catalogAssets ??
      ((await Bun.file(
        new URL("songs/mr-brightside/notes.mid", publicPath),
      ).exists())
        ? publicPath
        : webDist),
  );
  const rooms = new Map<string, RoomEntry>();
  const sessions = new Map<string, Session>();
  const tokens = new Map<string, Session>();
  let nextId = 1;

  function forget(session: Session): void {
    if (session.expiry !== null) clearTimeout(session.expiry);
    sessions.delete(session.id);
    tokens.delete(session.token);
  }

  function seatExpired(session: Session): void {
    if (!session.room && !session.socket) forget(session);
  }

  function publish(entry: RoomEntry, message: ServerMessage): void {
    server.publish(entry.room.code, JSON.stringify(message));
  }

  function dispatch(
    entry: RoomEntry,
    action: RoomAction,
    now = performance.now(),
  ): void {
    const { room, effects } = RoomActor.reduce(entry.room, action, now);
    if (room) entry.room = room;
    for (const effect of effects) apply(entry, effect);
    if (room === null) {
      for (const timer of entry.timers.values()) clearTimeout(timer);
      rooms.delete(entry.room.code);
    }
  }

  function apply(entry: RoomEntry, effect: RoomEffect): void {
    switch (effect.type) {
      case "send":
        send(sessions.get(effect.id)?.socket ?? null, effect.message);
        break;
      case "broadcast":
        publish(entry, effect.message);
        break;
      case "timer": {
        clearTimeout(entry.timers.get(effect.key));
        const timer = setTimeout(() => {
          entry.timers.delete(effect.key);
          dispatch(entry, effect.action);
        }, effect.delay);
        entry.timers.set(effect.key, timer);
        break;
      }
      case "cancelTimer":
        clearTimeout(entry.timers.get(effect.key));
        entry.timers.delete(effect.key);
        break;
      case "dropSeat": {
        const session = sessions.get(effect.id);
        if (session) {
          session.socket?.unsubscribe(entry.room.code);
          session.room = null;
          seatExpired(session);
        }
        entry.scoring?.remove(effect.id);
        break;
      }
      case "initEngines":
        entry.scoring = new MatchScoring(
          effect.chart,
          effect.difficulty,
          effect.ids,
        );
        break;
      case "clearEngines":
        entry.scoring = null;
        break;
      case "score": {
        const stats = entry.scoring?.update(
          effect.id,
          effect.events,
          effect.through,
        );
        if (stats)
          dispatch(entry, {
            type: "scored",
            id: effect.id,
            stats,
            final: effect.final,
          });
        break;
      }
    }
  }

  function leave(session: Session): void {
    if (session.room) dispatch(session.room, { type: "leave", id: session.id });
  }

  function welcome(
    socket: Socket,
    message: Extract<ClientMessage, { type: "hello" }>,
  ): void {
    const current = socket.data.session;
    const previous =
      current ?? (message.token ? tokens.get(message.token) : undefined);
    const id = previous?.id ?? String(nextId++);
    const name = message.name.replace(/\s+/g, " ").trim() || `Jogador ${id}`;
    const session = previous ?? {
      id,
      name,
      token: crypto.randomUUID(),
      socket,
      room: null,
      expiry: null,
    };
    if (session.expiry !== null) clearTimeout(session.expiry);
    session.expiry = null;
    const replaced = session.socket;
    session.socket = socket;
    session.name = name;
    socket.data.session = session;
    sessions.set(id, session);
    tokens.set(session.token, session);
    if (replaced && replaced !== socket) {
      if (session.room) replaced.unsubscribe(session.room.room.code);
      replaced.close(4001);
    }
    send(socket, {
      type: "welcome",
      protocolVersion: PROTOCOL_VERSION,
      engineVersion: ENGINE_VERSION,
      id,
      token: session.token,
    });
    if (session.room) {
      socket.subscribe(session.room.room.code);
      dispatch(session.room, {
        type: current ? "rename" : "connect",
        id,
        name,
      });
    }
  }

  function receive(
    socket: Socket,
    message: ClientMessage,
  ): void | Promise<void> {
    if (socket.readyState !== 1) return;
    if (message.type === "hello") {
      if (message.engineVersion !== ENGINE_VERSION) {
        sendError(socket, reloadPage);
        socket.close(1002);
      } else {
        welcome(socket, message);
      }
      return;
    }
    if (message.type === "ping") {
      const receivedAt = performance.now();
      send(socket, {
        type: "pong",
        protocolVersion: PROTOCOL_VERSION,
        t: message.t,
        receivedAt,
        server: performance.now(),
      });
      return;
    }

    const session = socket.data.session;
    if (!session || session.socket !== socket) return;
    const { id, name } = session;
    const room = session.room;
    switch (message.type) {
      case "create": {
        leave(session);
        const code = encodeRoomCode(rooms);
        const created = RoomActor.create(code, id, name);
        const entry: RoomEntry = {
          room: created,
          timers: new Map(),
          scoring: null,
        };
        rooms.set(code, entry);
        session.room = entry;
        socket.subscribe(code);
        publish(entry, {
          type: "room",
          protocolVersion: PROTOCOL_VERSION,
          room: RoomActor.snapshot(created),
        });
        break;
      }
      case "join": {
        const target = rooms.get(message.code);
        if (!target) return sendError(socket, roomNotFound);
        const error = RoomActor.joinError(target.room, id);
        if (error) return sendError(socket, error);
        if (target !== room) leave(session);
        session.room = target;
        socket.subscribe(message.code);
        dispatch(target, { type: "join", id, name });
        break;
      }
      case "leave":
        leave(session);
        send(socket, { type: "left", protocolVersion: PROTOCOL_VERSION });
        break;
      case "setSong": {
        if (
          !room ||
          room.room.hostId !== id ||
          room.room.state === "loading" ||
          room.room.state === "playing"
        )
          return;
        const select = (song: RoomSong | undefined) => {
          if (
            socket.readyState !== 1 ||
            session.socket !== socket ||
            session.room !== room
          )
            return;
          if (!song) sendError(socket, missingChart);
          else
            dispatch(room, {
              type: "command",
              id,
              message: { type: "setSong", song },
            });
        };
        if ("catalogId" in message) select(catalog.get(message.catalogId));
        else return prepareCustomSong(message.chart).then(select);
        break;
      }
      default:
        if (room) dispatch(room, { type: "command", id, message });
    }
  }

  const server = Bun.serve<Connection>({
    port: options.port ?? Number(Bun.env.PORT ?? 8080),
    ...(options.hostname ? { hostname: options.hostname } : {}),
    fetch(request, server) {
      const { pathname } = new URL(request.url);
      if (pathname === "/healthz") return new Response("ok");
      if (pathname === "/ws") {
        if (server.upgrade(request, { data: { session: null, pending: null } }))
          return;
        return new Response(null, { status: 426 });
      }
      return serveStatic(request, webDist);
    },
    websocket: {
      maxPayloadLength: MAX_MESSAGE_BYTES,
      backpressureLimit: 2 * MAX_MESSAGE_BYTES,
      closeOnBackpressureLimit: true,
      sendPings: true,
      message(socket, raw) {
        if (typeof raw !== "string") return;
        const message = decodeClientMessage(raw);
        if (!message) {
          // A valid hello from a different protocol version needs a reload response.
          if (raw.length <= 2048) {
            try {
              const parsed = helloHandshakeSchema.safeParse(JSON.parse(raw));
              if (
                parsed.success &&
                parsed.data.protocolVersion !== PROTOCOL_VERSION
              ) {
                sendError(socket, reloadPage);
                socket.close(1002);
              }
            } catch {
              // Malformed messages are ignored.
            }
          }
          return;
        }
        const { data } = socket;
        const pending = data.pending
          ? data.pending.then(() => receive(socket, message))
          : receive(socket, message);
        if (pending) {
          const task: Promise<void> = pending
            .catch(() => sendError(socket, missingChart))
            .finally(() => {
              if (data.pending === task) data.pending = null;
            });
          data.pending = task;
        }
      },
      close(socket) {
        const session = socket.data.session;
        if (!session || session.socket !== socket) return;
        session.socket = null;
        if (session.room)
          dispatch(session.room, { type: "disconnect", id: session.id });
        else
          session.expiry = setTimeout(() => seatExpired(session), SEAT_HOLD_MS);
      },
    },
  });

  async function stop(): Promise<void> {
    for (const session of sessions.values()) session.socket = null;
    for (const entry of rooms.values())
      for (const timer of entry.timers.values()) clearTimeout(timer);
    for (const session of sessions.values()) forget(session);
    rooms.clear();
    await server.stop(true);
  }

  return { server, stop };
}
