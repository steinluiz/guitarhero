import { describe, expect, test } from "bun:test";
import { normalizeChart } from "@gh/charts";
import { PROTOCOL_VERSION } from "@gh/protocol";
import {
  LOAD_TIMEOUT_MS,
  type Room,
  type RoomAction,
  RoomActor,
  SEAT_HOLD_MS,
  START_DELAY_MS,
} from "./actor.ts";

const version = { protocolVersion: PROTOCOL_VERSION } as const;
const host = "1";
const guest = "2";
const chart = normalizeChart({ notes: [{ t: 100, lane: 0, len: 200 }] });

function reduce(room: Room, action: RoomAction, now = 100) {
  const result = RoomActor.reduce(room, action, now);
  if (!result.room) throw new Error("Missing room");
  return { room: result.room, effects: result.effects };
}

function command(
  room: Room,
  id: string,
  message: Extract<RoomAction, { type: "command" }>["message"],
  now?: number,
) {
  return reduce(room, { type: "command", id, message }, now);
}

function createLobby(): Room {
  const first = RoomActor.create("ABCD", host, "Lia");
  const { room } = reduce(first, { type: "join", id: guest, name: "Rui" });
  return command(room, host, {
    type: "setSong",
    song: {
      song: {
        id: "custom",
        title: "Teste",
        artist: "",
        videoId: "abcdefghijk",
        offsetMs: 0,
        custom: true,
      },
      charts: { expert: { chart, chartId: "0".repeat(64) } },
    },
  }).room;
}

describe("RoomActor", () => {
  test("preserves host authority, the readiness error and both start barriers", () => {
    const lobby = createLobby();
    expect(
      command(lobby, guest, {
        ...version,
        type: "setDifficulty",
        diff: "expert",
      }).room,
    ).toBe(lobby);
    expect(command(lobby, guest, { ...version, type: "start" }).room).toBe(
      lobby,
    );
    expect(
      command(lobby, host, { ...version, type: "start" }).effects,
    ).toContainEqual({
      type: "send",
      id: host,
      message: { ...version, type: "error", message: "Esperando: Rui." },
    });
    const ready = command(lobby, guest, {
      ...version,
      type: "ready",
      ready: true,
    }).room;
    const loading = command(ready, host, { ...version, type: "start" });
    expect(lobby.state).toBe("lobby");
    expect(lobby.players[1]?.ready).toBe(false);
    expect(loading.room.state).toBe("loading");
    expect(loading.effects).toContainEqual({
      type: "timer",
      key: "load",
      delay: LOAD_TIMEOUT_MS,
      action: { type: "loadTimeout" },
    });
    expect(RoomActor.joinError(loading.room, "3")).toBe(
      "A partida já começou nessa sala. Espere acabar.",
    );
    const oneLoaded = command(loading.room, host, {
      ...version,
      type: "loaded",
    }).room;
    expect(oneLoaded.state).toBe("loading");
    expect(
      command(oneLoaded, guest, { ...version, type: "loaded" }, 500).room
        .startAt,
    ).toBe(500 + START_DELAY_MS);
    expect(
      reduce(oneLoaded, { type: "loadTimeout" }, LOAD_TIMEOUT_MS).room.startAt,
    ).toBe(LOAD_TIMEOUT_MS + START_DELAY_MS);
  });

  test("holds a disconnected seat, resumes its identity and migrates an expired host", () => {
    const lobby = createLobby();
    const disconnected = reduce(lobby, { type: "disconnect", id: host }, 200);
    const expiry = { type: "seatTimeout", id: host, since: 200 } as const;
    expect(disconnected.effects).toContainEqual({
      type: "timer",
      key: host,
      delay: SEAT_HOLD_MS,
      action: expiry,
    });
    expect(disconnected.room.hostId).toBe(host);
    expect(disconnected.room.players[0]?.presence).toEqual({
      kind: "disconnected",
      since: 200,
    });
    const resumed = reduce(
      disconnected.room,
      { type: "connect", id: host, name: "Lia" },
      500,
    ).room;
    expect(reduce(resumed, expiry, 60_200).room).toBe(resumed);
    const expired = reduce(disconnected.room, expiry, 60_200).room;
    expect(expired.hostId).toBe(guest);
    expect(expired.players).toHaveLength(1);
    expect(
      RoomActor.reduce(expired, { type: "leave", id: guest }, 60_201).room,
    ).toBeNull();
  });

  test("reserves eight seats and rejects ahead-of-time, unordered and implausibly fast inputs", () => {
    let lobby = createLobby();
    for (let id = 3; id <= 8; id++)
      lobby = reduce(lobby, {
        type: "join",
        id: String(id),
        name: "Jogador",
      }).room;
    expect(RoomActor.joinError(lobby, "9")).toBe("A sala está cheia (máx. 8).");
    lobby = createLobby();
    lobby = command(lobby, guest, {
      ...version,
      type: "ready",
      ready: true,
    }).room;
    const loading = command(lobby, host, { ...version, type: "start" }).room;
    const playing = reduce(loading, { type: "loadTimeout" }).room;
    const start = playing.startAt ?? 0;
    const down = { kind: "down", t: 100, lane: 0 } as const;
    const first = {
      ...version,
      type: "inputs" as const,
      seq: 0,
      events: [down],
    };
    expect(
      command(playing, host, { ...first, seq: 1 }, start + 100).effects,
    ).toEqual([]);
    expect(command(playing, host, first, start - 1000).effects).toEqual([]);
    expect(
      command(
        playing,
        host,
        { ...first, events: Array.from({ length: 49 }, () => down) },
        start + 100,
      ).effects,
    ).toEqual([]);
    const accepted = reduce(
      playing,
      { type: "command", id: host, message: { ...first, events: [down] } },
      start + 100,
    );
    expect(accepted.effects.map(({ type }) => type)).toEqual(["score", "send"]);
    expect(
      command(
        accepted.room,
        host,
        { ...first, events: [down] },
        start + 100,
      ).effects.map(({ type }) => type),
    ).toEqual(["send"]);
    expect(
      command(
        accepted.room,
        host,
        { ...first, seq: 1, events: [{ ...down, t: 99 }] },
        start + 100,
      ).effects,
    ).toEqual([]);
  });
});
