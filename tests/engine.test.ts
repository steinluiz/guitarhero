import { expect, test } from "bun:test";
import { normalizeChart } from "@gh/charts";
import {
  createReplay,
  Engine,
  type Input,
  type Lane,
  type Note,
  parseReplay,
  serializeReplay,
} from "@gh/engine";

function tap(t: number, lane: Lane = 0): Input[] {
  return [
    { t, lane, kind: "down" },
    { t, lane, kind: "up" },
  ];
}

function notesAt(...times: number[]): Note[] {
  return times.map((t) => ({ t, lane: 0, len: 0 }));
}

for (const [offset, hits] of [
  [-120.001, 0],
  [-120, 1],
  [120, 1],
  [120.001, 0],
] as const) {
  test(`judges a press at ${offset} ms from the onset using the input timestamp`, () => {
    const engine = new Engine(normalizeChart({ notes: notesAt(1000) }));
    for (const input of tap(1000 + offset)) engine.queue(input);
    engine.update(1500);
    expect(engine.stats.hits).toBe(hits);
    expect(engine.stats.misses).toBe(1 - hits);
  });
}

test("oldest eligible note wins and each chord lane counts", () => {
  const chart = normalizeChart({
    notes: [...notesAt(1000, 1100), { t: 1100, lane: 2, len: 0 }],
  });
  const engine = new Engine(chart);
  const events = engine.processUpTo(1200, [...tap(1100), ...tap(1100, 2)]);
  expect(events).toEqual([
    { type: "hit", t: 1100, noteIndex: 0, lane: 0 },
    { type: "hit", t: 1100, noteIndex: 2, lane: 2 },
  ]);
  expect(engine.stats).toMatchObject({
    score: 100,
    hits: 2,
    combo: 2,
    misses: 0,
  });
  expect(engine.update(1220)).toEqual([]);
  expect(engine.update(1220.001)).toEqual([
    { type: "miss", t: 1220, noteIndex: 1, lane: 0 },
  ]);
  expect(engine.stats).toMatchObject({ combo: 0, maxCombo: 2, misses: 1 });
});

test("an empty press breaks the combo without counting as a missed note", () => {
  const chart = normalizeChart({ notes: notesAt(1000, 1100, 2000) });
  const engine = new Engine(chart);
  const events = engine.processUpTo(1500, [
    ...tap(1000),
    ...tap(1100),
    ...tap(1500, 4),
  ]);
  expect(events.at(-1)).toEqual({ type: "overstrum", t: 1500, lane: 4 });
  expect(engine.stats).toMatchObject({
    hits: 2,
    combo: 0,
    maxCombo: 2,
    misses: 0,
  });
  for (const input of tap(2000)) engine.queue(input);
  engine.update(2000);
  expect(engine.stats).toMatchObject({ combo: 1, score: 150 });
});

test("spamming every lane cannot keep a combo alive", () => {
  const chart = normalizeChart({ notes: notesAt(1000, 2000, 3000) });
  const engine = new Engine(chart);
  const spam: Input[] = [];
  for (let t = 500; t <= 3200; t += 50)
    for (const lane of [0, 1, 2, 3, 4] as const) spam.push(...tap(t, lane));
  engine.processUpTo(3500, spam);
  expect(engine.stats.hits).toBe(3);
  expect(engine.stats.combo).toBe(0);
  expect(engine.stats.maxCombo).toBe(1);
});

test("an empty press during a sustain commits prior points before dropping the multiplier", () => {
  const warmup = Array.from({ length: 15 }, (_, i) => i * 100);
  const chart = normalizeChart({
    notes: [...notesAt(...warmup), { t: 1500, lane: 0, len: 1000 }],
  });
  const engine = new Engine(chart);
  // 14 notes at 1x (700) + 15th note at 2x (100) + sustain onset at 2x (100) = 900.
  engine.processUpTo(2000, [
    ...warmup.flatMap((t) => tap(t)),
    { t: 1500, lane: 0, kind: "down" },
    ...tap(2000, 1),
  ]);
  // First 500 ms of sustain accrued at 2x (+30) before the empty press dropped combo to 0.
  expect(engine.stats).toMatchObject({
    score: 930,
    combo: 0,
    maxCombo: 16,
    multiplier: 1,
    misses: 0,
  });
  // Remaining 500 ms of sustain accrues at 1x (+15).
  engine.update(2500);
  expect(engine.stats.score).toBe(945);
});

test("sustain accrues within the note tail and stops at release", () => {
  const engine = new Engine(
    normalizeChart({ notes: [{ t: 1000, lane: 0, len: 1000 }] }),
  );
  engine.queue({ t: 880, kind: "down", lane: 0 });
  engine.update(1000);
  expect(engine.stats.score).toBe(50);
  expect(engine.notes[0]?.held).toBe(true);
  engine.queue({ t: 1500, kind: "up", lane: 0 });
  for (const input of tap(1600)) engine.queue(input);
  engine.update(1900);
  expect(engine.stats.score).toBe(65);
  expect(engine.notes[0]?.held).toBe(false);
  expect(engine.heldLanes[0]).toBe(false);
});

test("live projection accrues sustains and misses without consuming a late input", () => {
  const chart = normalizeChart({
    notes: [
      { t: 0, lane: 0, len: 1000 },
      { t: 200, lane: 1, len: 0 },
    ],
    starPhrases: [{ t0: 0, t1: 300 }],
  });
  const engine = new Engine(chart);
  engine.processUpTo(0, [{ t: 0, lane: 0, kind: "down" }]);
  expect(engine.projectScore(100)).toEqual({
    score: 53,
    combo: 1,
    accuracy: 1,
  });
  expect(engine.projectScore(500)).toEqual({
    score: 65,
    combo: 0,
    accuracy: 0.5,
  });
  expect(engine.stats).toMatchObject({
    score: 50,
    misses: 0,
    phrasesFailed: 0,
  });
  expect(engine.notes[1]?.status).toBe("pending");
  engine.queue({ t: 200, lane: 1, kind: "down" });
  engine.update(500);
  expect(engine.stats).toMatchObject({
    score: 115,
    misses: 0,
    phrasesCompleted: 1,
  });
});

test("the render stats view is reused while saved stats stay fixed", () => {
  const engine = new Engine(
    normalizeChart({ notes: [{ t: 1000, lane: 0, len: 1000 }] }),
  );
  const view = engine.liveStats;
  expect(Object.isFrozen(view)).toBe(true);
  engine.queue({ t: 1000, kind: "down", lane: 0 });
  engine.update(1000);
  const snapshot = engine.stats;
  engine.update(1500);
  expect(engine.liveStats).toBe(view);
  expect(view.score).toBe(65);
  expect(snapshot.score).toBe(50);
  engine.processUpTo(1200, []);
  expect(engine.liveStats).toBe(view);
  expect(view).toMatchObject({ score: 0, hits: 0, misses: 1 });
  expect(snapshot.hits).toBe(1);
});

test("authored phrases require the full chord and award one quarter of a meter", () => {
  const notes: Note[] = [
    { t: 1000, lane: 0, len: 0 },
    { t: 1000, lane: 1, len: 0 },
    ...notesAt(2000),
  ];
  const starPhrases = [
    { t0: 1000, t1: 1300 },
    { t0: 2000, t1: 2300 },
  ];
  const engine = new Engine(normalizeChart({ notes, starPhrases }));
  const events = engine.processUpTo(2500, [...tap(1000), ...tap(2000)]);
  expect(engine.stats).toMatchObject({
    power: 0.25,
    phrasesFailed: 1,
    phrasesCompleted: 1,
  });
  expect(engine.phrases).toEqual([
    { total: 2, hit: 1, failed: true },
    { total: 1, hit: 1, failed: false },
  ]);
  expect(events.map(({ type }) => type)).toEqual([
    "hit",
    "miss",
    "phraseFailed",
    "hit",
    "phraseComplete",
  ]);
});

test("power activates at half, doubles the multiplier up to 8x and drains on song time", () => {
  const times = Array.from({ length: 47 }, (_, i) => i * 250);
  const notes: Note[] = [
    ...notesAt(...times),
    { t: 19000, lane: 0, len: 2000 },
  ];
  const starPhrases = [
    { t0: 0, t1: 100 },
    { t0: 250, t1: 350 },
  ];
  const engine = new Engine(normalizeChart({ notes, starPhrases }));
  const events = engine.processUpTo(12000, [
    ...tap(0),
    { t: 125, kind: "power" },
    ...times.slice(1).flatMap((t) => tap(t)),
    { t: 12000, kind: "power" },
  ]);
  expect(events.filter(({ type }) => type === "powerActivated")).toEqual([
    { type: "powerActivated", t: 12000 },
  ]);
  // 14 at 1x + 15 at 2x + 15 at 3x + 3 at 4x = 700 + 1500 + 2250 + 600.
  expect(engine.stats).toMatchObject({
    score: 5050,
    power: 0.5,
    powerActive: true,
    multiplier: 8,
    powerActivations: 1,
  });
  engine.queue({ t: 19000, lane: 0, kind: "down" });
  expect(engine.update(20000)).toContainEqual({ type: "powerEnded", t: 20000 });
  expect(engine.stats).toMatchObject({
    score: 5690,
    power: 0,
    powerActive: false,
    multiplier: 4,
  });
  engine.update(21000);
  expect(engine.stats.score).toBe(5810);
});

test("clamps late inputs forward and preserves insertion order for equal timestamps", () => {
  const engine = new Engine(normalizeChart({ notes: notesAt(0, 100, 200) }));
  engine.update(110);
  const first = engine.queue({ t: 0, lane: 0, kind: "down" });
  const second = engine.queue({ t: 150, lane: 0, kind: "up" });
  const third = engine.queue({ t: 40, lane: 0, kind: "down" });
  expect([first.t, second.t, third.t]).toEqual([110, 150, 150]);
  expect(engine.update(160)).toEqual([
    { type: "hit", t: 110, lane: 0, noteIndex: 0 },
    { type: "hit", t: 150, lane: 0, noteIndex: 1 },
  ]);
  expect(() => engine.update(150)).toThrow("Invalid update time");
});

test("versioned replay round-trips and supports reset, seek and continued processing", () => {
  const chart = normalizeChart({ notes: notesAt(0, 500) });
  const params = {
    difficulty: "hard",
    offsets: { chart: -1336, audio: 15, input: 5, visual: 0 },
    modifiers: {},
  } as const;
  const replay = createReplay("a".repeat(64), params, [...tap(0), ...tap(500)]);
  const decoded = parseReplay(serializeReplay(replay));
  expect(decoded).toEqual(replay);
  expect(() =>
    parseReplay(JSON.stringify({ ...replay, formatVersion: 999 })),
  ).toThrow("Unsupported");
  expect(() =>
    parseReplay(JSON.stringify({ ...replay, engineVersion: "1.1.0" })),
  ).toThrow("Unsupported");
  expect(() =>
    createReplay(replay.chartId, params, [...tap(500), ...tap(0)]),
  ).toThrow("input order");

  const engine = new Engine(chart, decoded.params);
  engine.update(1000);
  expect(engine.stats.misses).toBe(2);
  engine.processUpTo(50, decoded.inputs);
  expect(engine.stats).toMatchObject({ hits: 1, misses: 0 });
  engine.update(1000);
  expect(engine.stats).toMatchObject({ score: 100, hits: 2, misses: 0 });
});

test("a full activation lasts sixteen seconds and a phrase begun before it refills up to the cap", () => {
  const times = [0, 500, 1000, 1500, 1800, 3000];
  const chart = normalizeChart({
    notes: notesAt(...times),
    starPhrases: [
      ...times.slice(0, 4).map((t0) => ({ t0, t1: t0 + 100 })),
      { t0: 1800, t1: 3100 },
    ],
  });
  const engine = new Engine(chart);
  for (const t of times.slice(0, 5)) {
    for (const input of tap(t)) engine.queue(input);
  }
  engine.queue({ t: 2000, kind: "power" });
  engine.update(2999);
  expect(engine.stats.power).toBe(15001 / 16000);
  for (const input of tap(3000)) engine.queue(input);
  engine.update(3000);
  expect(engine.stats.power).toBe(1);
  engine.update(18999);
  expect(engine.stats.powerActive).toBe(true);
  expect(engine.update(19000)).toEqual([{ type: "powerEnded", t: 19000 }]);
  expect(engine.stats.powerActive).toBe(false);
});

test("a phrase whose first note arrives during power turns into normal notes", () => {
  const notes = notesAt(0, 500, 1000, 1500, 3000, 3500);
  const chart = normalizeChart({
    notes,
    starPhrases: [
      { t0: 0, t1: 100 },
      { t0: 500, t1: 600 },
      { t0: 3000, t1: 3600 },
    ],
  });
  const engine = new Engine(chart);
  const events = engine.processUpTo(4000, [
    ...tap(0),
    ...tap(500),
    { t: 800, kind: "power" },
    ...[1000, 1500, 3000, 3500].flatMap((t) => tap(t)),
  ]);
  expect(engine.notes.slice(4).map((n) => n.starPhrase)).toEqual([null, null]);
  expect(events.filter(({ type }) => type.startsWith("phrase"))).toEqual([
    { type: "phraseComplete", t: 0, phraseIndex: 0 },
    { type: "phraseComplete", t: 500, phraseIndex: 1 },
  ]);
  // Power started at 800 with 8 s and was not extended.
  expect(engine.stats).toMatchObject({
    phrasesCompleted: 2,
    phrasesFailed: 0,
    powerActive: true,
    power: 4800 / 16000,
  });
});

test("an empty press breaks the star phrase in progress", () => {
  const chart = normalizeChart({
    notes: notesAt(1000, 1500, 2000),
    starPhrases: [{ t0: 1000, t1: 2100 }],
  });
  const engine = new Engine(chart);
  const events = engine.processUpTo(2500, [
    ...tap(1000),
    ...tap(1200, 3),
    ...tap(1500),
    ...tap(2000),
  ]);
  expect(events).toContainEqual({
    type: "phraseFailed",
    t: 1200,
    phraseIndex: 0,
  });
  expect(engine.stats).toMatchObject({
    hits: 3,
    misses: 0,
    phrasesFailed: 1,
    phrasesCompleted: 0,
    power: 0,
  });
});

test("an empty press before a star phrase's window leaves it intact", () => {
  const chart = normalizeChart({
    notes: notesAt(1000, 1500),
    starPhrases: [{ t0: 1000, t1: 1600 }],
  });
  const engine = new Engine(chart);
  engine.processUpTo(2000, [...tap(500, 3), ...tap(1000), ...tap(1500)]);
  expect(engine.stats).toMatchObject({ phrasesCompleted: 1, power: 0.25 });
});
