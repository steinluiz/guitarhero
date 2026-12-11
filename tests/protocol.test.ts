import { expect, test } from "bun:test";
import { normalizeChart } from "@gh/charts";
import { ENGINE_VERSION, Engine } from "@gh/engine";
import {
  type ClientMessage,
  chartSchema,
  decodeClientMessage,
  decodeServerMessage,
  helloHandshakeSchema,
  MAX_CUSTOM_CHART_NOTES,
  MAX_INPUT_BATCH_EVENTS,
  MAX_MESSAGE_BYTES,
  PROTOCOL_VERSION,
  type RoomState,
  type ServerMessage,
  type Song,
} from "@gh/protocol";

const version = { protocolVersion: PROTOCOL_VERSION } as const;
const chart = normalizeChart({ notes: [{ t: 0, lane: 1, len: 200 }] });
const catalog = {
  id: "toxicity",
  title: "Toxicity",
  artist: "System of a Down",
  videoId: "4K9yi0jdm4M",
  offsetMs: -4775,
  custom: false,
} satisfies Song;
const player = {
  id: "host",
  name: "Jogador",
  presence: { kind: "connected" },
  loaded: true,
  ready: true,
  finished: false,
} as const;
const room = {
  code: "ABCD",
  hostId: player.id,
  state: "playing",
  difficulty: "expert",
  song: catalog,
  players: [player],
} satisfies RoomState;
const match = {
  song: catalog,
  chartId: "a".repeat(64),
  rules: { difficulty: "expert" },
  engineVersion: ENGINE_VERSION,
} as const;
const input = { t: 0, lane: 0, kind: "down" } as const;
const custom = {
  title: "Outra música",
  artist: "YouTube",
  videoId: catalog.videoId,
  offsetMs: 200,
  charts: { expert: chart },
};
const hello = {
  type: "hello",
  ...version,
  engineVersion: ENGINE_VERSION,
  name: "Jogador",
} as const;

test("overlapping and unsorted star phrases are rejected before scoring", () => {
  for (const starPhrases of [
    [
      { t0: 0, t1: 100 },
      { t0: 90, t1: 200 },
    ],
    [
      { t0: 100, t1: 200 },
      { t0: 0, t1: 100 },
    ],
  ]) {
    const invalid = { ...chart, starPhrases };
    expect(chartSchema.safeParse(invalid).success).toBe(false);
    expect(() => normalizeChart(invalid)).toThrow("frases de poder");
  }
  expect(
    chartSchema.safeParse({
      ...chart,
      starPhrases: [
        { t0: 0, t1: 100 },
        { t0: 100, t1: 200 },
      ],
    }).success,
  ).toBe(true);
});

test("engine assigns each note at most once even when called with overlapping phrases", () => {
  const engine = new Engine({
    ...chart,
    notes: [
      { t: 0, lane: 0, len: 0 },
      { t: 100, lane: 1, len: 0 },
    ],
    starPhrases: [
      { t0: 0, t1: 100 },
      { t0: 0, t1: 200 },
    ],
  });
  expect(engine.notes.map(({ starPhrase }) => starPhrase)).toEqual([0, 1]);
  expect(engine.phrases.map(({ total }) => total)).toEqual([1, 1]);
});

test("accepts every client message and rejects it in the server-to-client direction", () => {
  const messages = [
    hello,
    { type: "create", ...version },
    { type: "join", ...version, code: room.code },
    { type: "leave", ...version },
    { type: "setSong", ...version, catalogId: catalog.id },
    { type: "setSong", ...version, chart: custom },
    { type: "setDifficulty", ...version, diff: "hard" },
    { type: "ready", ...version, ready: true },
    { type: "start", ...version },
    { type: "loaded", ...version },
    { type: "ping", ...version, t: 300 },
    {
      type: "inputs",
      ...version,
      seq: 1,
      events: [{ ...input, t: -85 }, input, { kind: "power", t: 42 }],
    },
    { type: "finished", ...version, lastSeq: 1, quit: true },
    { type: "backToLobby", ...version },
  ] satisfies ClientMessage[];
  for (const message of messages) {
    expect(decodeClientMessage(JSON.stringify(message))).toEqual(message);
    expect(decodeServerMessage(JSON.stringify(message))).toBeNull();
  }
});

test("accepts every server message and rejects it in the client-to-server direction", () => {
  const { id, name } = player;
  const messages = [
    {
      type: "welcome",
      ...version,
      engineVersion: ENGINE_VERSION,
      id,
      token: "session",
    },
    { type: "room", ...version, room },
    { type: "load", ...version, ...match },
    {
      type: "load",
      ...version,
      ...match,
      song: { ...catalog, custom: true },
      chart,
    },
    { type: "go", ...version, startAt: 4000 },
    { type: "pong", ...version, t: 300, receivedAt: 310, server: 311 },
    { type: "ack", ...version, seq: 1 },
    {
      type: "scores",
      ...version,
      players: [
        {
          id,
          name,
          score: 50,
          combo: 1,
          accuracy: 1,
          finished: false,
          quit: false,
        },
      ],
    },
    {
      type: "results",
      ...version,
      players: [{ id, name, stats: new Engine(chart).stats, quit: false }],
      replayIds: { [id]: "123" },
    },
    {
      type: "resume",
      ...version,
      room,
      startAt: 4000,
      lastAckSeq: 1,
      inputCount: 1,
      match,
    },
    { type: "resumeInputs", ...version, offset: 0, events: [input] },
    {
      type: "inputsRejected",
      ...version,
      seq: 3,
      expectedSeq: 2,
      retryAfterMs: 100,
      message: "Tente novamente.",
    },
    { type: "finishDeferred", ...version, retryAfterMs: 100 },
    { type: "error", ...version, message: "Sala não encontrada." },
    { type: "left", ...version },
  ] satisfies ServerMessage[];
  for (const message of messages) {
    expect(decodeServerMessage(JSON.stringify(message))).toEqual(message);
    expect(decodeClientMessage(JSON.stringify(message))).toBeNull();
  }
});

test("fractional power results round-trip and isolate an invalid player entry", () => {
  const notes = [0, 100, 200, 300].map((t) => ({
    t,
    len: 0,
    lane: 0 as const,
  }));
  const engine = new Engine(
    normalizeChart({
      notes,
      starPhrases: notes.map(({ t }) => ({ t0: t, t1: t + 50 })),
    }),
  );
  const t = 384.14285714285717;
  engine.processUpTo(t, [
    ...notes.flatMap(({ t }) => [
      { kind: "down" as const, lane: 0 as const, t },
      { kind: "up" as const, lane: 0 as const, t: t + 1 },
    ]),
    { kind: "power", t },
  ]);
  expect(engine.stats.power).toBe(1);
  const valid = {
    id: player.id,
    name: player.name,
    stats: engine.stats,
    quit: false,
  };
  const invalid = {
    ...valid,
    id: "other",
    stats: { ...engine.stats, power: 2 },
  };
  expect(
    decodeServerMessage(
      JSON.stringify({
        ...version,
        type: "results",
        players: [valid, invalid],
      }),
    ),
  ).toEqual({ ...version, type: "results", players: [valid] });
});

test("rejects bad envelopes, inputs, room codes, and client-supplied scores", () => {
  const badMessages = [
    { ...hello, protocolVersion: PROTOCOL_VERSION + 1 },
    { type: "start" },
    { type: "join", ...version, code: "B0OI" },
    { type: "inputs", ...version, seq: 0, events: [{ ...input, lane: 5 }] },
    { type: "inputs", ...version, seq: 0, events: [{ ...input, t: 1 }, input] },
    {
      type: "inputs",
      ...version,
      seq: 0,
      events: [{ kind: "power", lane: 0, t: 1 }],
    },
    { type: "inputs", ...version, seq: -1, events: [input] },
    {
      type: "inputs",
      ...version,
      seq: 0,
      events: Array.from({ length: MAX_INPUT_BATCH_EVENTS + 1 }, () => input),
    },
    { type: "finished", ...version, score: 99999, lastSeq: 1 },
    { type: "setSong", ...version, catalogId: catalog.id, chart: custom },
  ];
  for (const message of badMessages)
    expect(decodeClientMessage(JSON.stringify(message))).toBeNull();
  expect(decodeClientMessage("{")).toBeNull();
  expect(
    helloHandshakeSchema.safeParse({
      ...hello,
      protocolVersion: PROTOCOL_VERSION + 1,
    }).success,
  ).toBe(true);
  expect(
    decodeServerMessage(
      JSON.stringify({
        type: "load",
        ...version,
        ...match,
        song: { ...catalog, custom: true },
      }),
    ),
  ).toBeNull();
});

test("rejects oversized UTF-8 frames, invalid charts, and unsupported difficulties", () => {
  const message = { type: "setSong", ...version, chart: custom };
  const uploadWith = (charts: unknown) =>
    decodeClientMessage(
      JSON.stringify({ ...message, chart: { ...custom, charts } }),
    );
  expect(uploadWith({})).toBeNull();
  expect(uploadWith({ master: chart })).toBeNull();
  expect(
    uploadWith({ expert: { ...chart, notes: [{ t: 0, lane: 1, len: -1 }] } }),
  ).toBeNull();
  expect(
    uploadWith({
      expert: { ...chart, notes: [{ t: 5, lane: 1, len: 0 }, ...chart.notes] },
    }),
  ).toBeNull();
  expect(
    uploadWith({
      expert: {
        ...chart,
        notes: Array.from(
          { length: MAX_CUSTOM_CHART_NOTES + 1 },
          () => chart.notes[0],
        ),
      },
    }),
  ).toBeNull();
  // JSON whitespace may fill a frame, so check the byte count before decoding.
  const text = JSON.stringify({
    type: "error",
    ...version,
    message: "Não deu.",
  });
  expect(
    decodeServerMessage(text.padEnd(MAX_MESSAGE_BYTES - 1)),
  ).not.toBeNull();
  expect(decodeServerMessage(text.padEnd(MAX_MESSAGE_BYTES))).toBeNull();
});
