import { expect, test } from "bun:test";
import { chartId, normalizeChart } from "@gh/charts";
import { ENGINE_VERSION, Engine, type Input } from "@gh/engine";
import {
  decodeServerMessage,
  PROTOCOL_VERSION,
  type ServerMessage,
} from "@gh/protocol";
import { NetClient, type NetEvents } from "../../../web/src/net/client.ts";
import { startServer } from "./server.ts";

function next<K extends ServerMessage["type"]>(
  client: NetClient,
  type: K,
  predicate: (message: NetEvents[K]) => boolean = () => true,
): Promise<NetEvents[K]> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      unsubscribe();
      reject(new Error(`Timed out waiting for ${type}`));
    }, 10_000);
    const unsubscribe = client.on(type, (message) => {
      if (!predicate(message)) return;
      clearTimeout(timeout);
      unsubscribe();
      resolve(message);
    });
  });
}

test("Bun server runs a full match and replays buffered input after reconnect", async () => {
  const { server, stop } = await startServer({
    port: 0,
    hostname: "127.0.0.1",
  });
  const url = new URL("/ws", server.url);
  url.protocol = "ws:";
  const host = new NetClient({ url: url.href, name: "Lia" });
  let dropGuestBatch = false;
  const guest = new NetClient({
    url: url.href,
    name: "Rui",
    openSocket: (address) => {
      const socket = new WebSocket(address);
      const send = socket.send.bind(socket);
      socket.send = (data) => {
        if (
          dropGuestBatch &&
          typeof data === "string" &&
          JSON.parse(data).type === "inputs"
        ) {
          dropGuestBatch = false;
          socket.close();
        } else send(data);
      };
      return socket;
    },
  });
  try {
    expect(await (await fetch(new URL("/healthz", server.url))).text()).toBe(
      "ok",
    );
    const [a, b] = await Promise.all([host.connect(), guest.connect()]);
    const created = next(host, "room");
    host.send({ type: "create" });
    const { room: lobby } = await created;
    expect(lobby.code).toMatch(/^[A-HJ-NP-Z]{4}$/);
    const joined = next(host, "room", ({ room }) => room.players.length === 2);
    guest.join(lobby.code.toLowerCase());
    await joined;

    const chart = normalizeChart({
      notes: [
        { t: 100, lane: 0, len: 400 },
        { t: 650, lane: 1, len: 0 },
        { t: 980, lane: 2, len: 150 },
        { t: 1550, lane: 3, len: 0 },
      ],
    });
    const selected = next(
      guest,
      "room",
      ({ room }) => room.song?.custom === true,
    );
    host.send({
      type: "setSong",
      chart: {
        title: "Teste",
        artist: "",
        videoId: "abcdefghijk",
        offsetMs: 0,
        charts: { medium: chart },
      },
    });
    await selected;
    const ready = next(host, "room", ({ room }) =>
      room.players.some((player) => player.id === b.id && player.ready),
    );
    guest.send({ type: "ready", ready: true });
    await ready;
    const bothLoaded = Promise.all([next(host, "load"), next(guest, "load")]);
    host.send({ type: "start" });
    const loads = await bothLoaded;
    expect(loads[0].chartId).toBe(await chartId(chart));
    expect(loads[1].chart).toEqual(chart);
    const bothStarted = Promise.all([next(host, "go"), next(guest, "go")]);
    host.markLoaded();
    guest.markLoaded();
    const [hostStart, guestStart] = await bothStarted;
    expect(hostStart.startAt).toBe(guestStart.startAt);
    const start = host.serverToPerf(hostStart.startAt);
    expect(start - performance.now()).toBeGreaterThan(3700);
    const at = (songTime: number) =>
      Bun.sleep(Math.max(0, start + songTime - performance.now()));
    const hostEngine = new Engine(chart, { difficulty: "medium" });
    const guestEngine = new Engine(chart, { difficulty: "medium" });

    const h = (input: Input) => host.queueInput(hostEngine.queue(input));
    const g = (input: Input) => guest.queueInput(guestEngine.queue(input));
    await at(100);
    const guestFirstAck = next(guest, "ack", ({ seq }) => seq === 0);
    const first = { kind: "down", lane: 0, t: 100 } as const;
    h(first);
    g(first);
    await guestFirstAck;
    const reconnect = next(guest, "resume");
    const disconnected = next(host, "room", ({ room }) =>
      room.players.some(
        (player) =>
          player.id === b.id && player.presence.kind === "disconnected",
      ),
    );
    const resent = next(guest, "ack", ({ seq }) => seq === 1);
    const release = { kind: "up", lane: 0, t: 505 } as const;
    dropGuestBatch = true;
    g(release);
    await disconnected;
    const resumed = await reconnect;
    await resent;
    expect(
      resumed.room.players.find(({ id }) => id === b.id)?.presence.kind,
    ).toBe("connected");
    expect(resumed.lastAckSeq).toBe(0);
    expect(resumed.ackedInputs).toEqual([first]);
    expect(guest.id).toBe(b.id);
    expect(guest.sessionToken).toBe(b.token);
    guestEngine.processUpTo(400, [...resumed.ackedInputs, release]);

    await at(650);
    h(release);
    h({ kind: "down", lane: 1, t: 650 });
    g({ kind: "down", lane: 1, t: 650 });
    const scoreUpdate = next(host, "scores", ({ players }) =>
      players.some(({ score }) => score >= 100),
    );
    await at(980);
    h({ kind: "up", lane: 1, t: 680 });
    g({ kind: "up", lane: 1, t: 680 });
    h({ kind: "down", lane: 2, t: 980 });
    await scoreUpdate;
    await at(1550);
    h({ kind: "up", lane: 2, t: 1130 });
    h({ kind: "down", lane: 3, t: 1550 });
    g({ kind: "down", lane: 3, t: 1550 });

    const finished = Promise.all([
      next(host, "results"),
      next(guest, "results"),
    ]);
    await at(hostEngine.endTime);
    hostEngine.update(hostEngine.endTime);
    guestEngine.update(guestEngine.endTime);
    host.finish();
    guest.finish();
    const [hostResults, guestResults] = await finished;
    expect(hostResults).toEqual(guestResults);
    expect(hostResults.players).toEqual([
      { id: a.id, name: "Lia", stats: hostEngine.stats, quit: false },
      { id: b.id, name: "Rui", stats: guestEngine.stats, quit: false },
    ]);
    const reset = next(guest, "room", ({ room }) => room.state === "lobby");
    host.send({ type: "backToLobby" });
    expect(
      (await reset).room.players.every(
        ({ ready, finished }) => !ready && !finished,
      ),
    ).toBe(true);
  } finally {
    host.close();
    guest.close();
    await stop();
  }
}, 15_000);

test("drops invalid messages and rejects incompatible protocol or engine versions in pt-BR", async () => {
  const { server, stop } = await startServer({
    port: 0,
    hostname: "127.0.0.1",
  });
  const url = new URL("/ws", server.url);
  url.protocol = "ws:";
  try {
    for (const versions of [
      { protocolVersion: PROTOCOL_VERSION + 1, engineVersion: ENGINE_VERSION },
      { protocolVersion: PROTOCOL_VERSION, engineVersion: "incompatível" },
    ]) {
      const socket = new WebSocket(url);
      const response = await new Promise<ServerMessage | null>(
        (resolve, reject) => {
          socket.addEventListener(
            "error",
            () => reject(new Error("Socket error")),
            { once: true },
          );
          socket.addEventListener(
            "message",
            ({ data }) => resolve(decodeServerMessage(String(data))),
            { once: true },
          );
          socket.addEventListener(
            "open",
            () => {
              socket.send("{");
              socket.send(
                JSON.stringify({
                  type: "create",
                  protocolVersion: PROTOCOL_VERSION,
                  unexpected: true,
                }),
              );
              socket.send(
                JSON.stringify({ type: "hello", name: "Lia", ...versions }),
              );
            },
            { once: true },
          );
        },
      );
      expect(response?.type).toBe("error");
      if (response?.type === "error")
        expect(response.message).toContain("recarregue a página");
      socket.close();
    }
  } finally {
    await stop();
  }
});
