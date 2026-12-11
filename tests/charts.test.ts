import { expect, test } from "bun:test";
import {
  chartId,
  exportJsonChart,
  normalizeChart,
  normalizeLegacyNotes,
  parseChartFile,
  parseJsonChart,
  parseMidiFile,
} from "@gh/charts";
import {
  loadChartSource,
  loadLegacyChart,
  MIDI_SONGS,
} from "./golden-sources.ts";

for (const source of [...MIDI_SONGS, "moonscraper", "recorded"] as const) {
  test(`matches the legacy ${source} chart for every difficulty`, async () => {
    const [actual, legacy] = await Promise.all([
      loadChartSource(source),
      loadLegacyChart(source),
    ]);
    expect(Object.keys(actual.charts)).toEqual(Object.keys(legacy.charts));
    expect(actual.name).toBe(legacy.name);
    expect(actual.artist).toBe(legacy.artist);
    for (const [difficulty, chart] of Object.entries(legacy.charts)) {
      const current = actual.charts[difficulty as keyof typeof legacy.charts];
      expect(current?.notes).toEqual(
        chart.notes.map(({ t, lane, len }) => ({
          t: t * 1000,
          lane,
          len: len * 1000,
        })),
      );
      expect(current?.beats).toEqual(
        chart.beats.map(({ t, bar }) => ({ t: t * 1000, bar })),
      );
      expect(current?.starPhrases).toEqual(
        (chart.starPhrases ?? []).map(({ t0, t1 }) => ({
          t0: t0 * 1000,
          t1: t1 * 1000,
        })),
      );
    }
  });
}

test("exposes tempo changes and sustains that span tempo changes", async () => {
  const { charts } = await loadChartSource("moonscraper");
  expect(charts.expert?.tempoMap).toEqual([
    { t: 125, bpm: 120 },
    { t: 1125, bpm: 150 },
    { t: 1525, bpm: 100 },
  ]);
  expect(charts.expert?.notes.find(({ lane }) => lane === 4)).toMatchObject({
    t: 875,
    lane: 4,
  });
  expect(charts.expert?.notes.find(({ lane }) => lane === 4)?.len).toBeCloseTo(
    950,
    10,
  );
});

test("accepts a legacy recording and exports the legacy exchange format", () => {
  const notes = normalizeLegacyNotes([
    { t: 1.5, len: 0.3, lane: 1 },
    { t: 0, lane: 2 },
    { t: 0, lane: 9 },
    { t: "1", lane: 2 },
  ]);
  const chart = normalizeChart({ notes });
  expect(chart.notes).toEqual([
    { t: 0, lane: 2, len: 0 },
    { t: 1500, lane: 1, len: 300 },
  ]);
  const options = {
    difficulty: "medium",
    videoId: "gGdGFtwCNBE",
    offsetMs: -1336,
  } as const;
  const exported = exportJsonChart(chart, options);
  expect(JSON.parse(exported)).toEqual({
    ...options,
    notes: [
      { t: 0, lane: 2, len: 0 },
      { t: 1.5, lane: 1, len: 0.3 },
    ],
  });
  expect(parseJsonChart(exported)).toEqual({
    charts: { medium: chart },
    videoId: options.videoId,
    offsetMs: options.offsetMs,
  });
});

test("chartId hashes canonical JSON with SHA-256", async () => {
  const chart = normalizeChart({
    notes: [
      { t: 500, lane: 1, len: 0 },
      { t: 10, lane: 3, len: 0 },
    ],
  });
  const expected = new Bun.CryptoHasher("sha256")
    .update(JSON.stringify(chart))
    .digest("hex");
  expect(await chartId(chart)).toBe(expected);
  expect(await chartId({ notes: [...chart.notes].reverse() })).toBe(expected);
  expect(
    await chartId({ ...chart, starPhrases: [{ t0: 0, t1: 200 }] }),
  ).not.toBe(expected);
});

test("chart IDs match Web Crypto when subtle is unavailable on HTTP", async () => {
  const charts = [
    normalizeChart({ notes: [] }),
    normalizeChart({
      notes: Array.from({ length: 129 }, (_, t) => ({
        t: t / 3,
        lane: 0,
        len: 0,
      })),
      sections: [{ t: 0, name: "Introdução 🎸" }],
    }),
  ];
  const expected = await Promise.all(charts.map(chartId));
  const cryptoProperty = Object.getOwnPropertyDescriptor(globalThis, "crypto");
  if (!cryptoProperty) throw new Error("Missing Web Crypto");
  let actual: Promise<string>[];
  try {
    Object.defineProperty(globalThis, "crypto", {
      configurable: true,
      value: {},
    });
    actual = charts.map(chartId);
  } finally {
    Object.defineProperty(globalThis, "crypto", cryptoProperty);
  }
  expect(await Promise.all(actual)).toEqual(expected);
});

test("Moonscraper scans malformed headers once and bounds UTF-8 input", () => {
  const chart = parseChartFile(
    `${"[".repeat(32_768)}[ExpertSingle] { 0 = N 1 0 }`,
  );
  expect(chart.charts.expert?.notes).toEqual([{ t: 0, lane: 1, len: 0 }]);
  expect(() => parseChartFile("é".repeat(8 * 1024 * 1024 + 1))).toThrow(
    "grande demais",
  );
});

test("rejects malformed or unbounded timing data", () => {
  expect(() => parseMidiFile(new Uint8Array([0x4d, 0x54, 0x68]))).toThrow(
    "truncado",
  );
  expect(() => parseChartFile("[Song] { Resolution = -1 }")).toThrow(
    "resolução",
  );
  expect(() => parseChartFile("[ExpertSingle] { 9999999999 = N 1 0 }")).toThrow(
    "batidas demais",
  );
});
