import {
  chartId,
  parseChartFile,
  parseJsonChart,
  parseMidiFile,
} from "@gh/charts";
import {
  type Beat,
  type Chart,
  createReplay,
  type Difficulty,
  type Input,
  type Note,
  type PhraseState,
  type StarPhrase,
  type Stats,
} from "@gh/engine";
import type { ReplayCase } from "./run-replay.ts";

export const MIDI_SONGS = ["mr-brightside", "scar-tissue", "toxicity"] as const;
export type ChartSource =
  | (typeof MIDI_SONGS)[number]
  | "moonscraper"
  | "recorded";
const fixtures = new URL("fixtures/", import.meta.url);

type LegacyChart = {
  notes: Note[];
  beats: Beat[];
  starPhrases?: StarPhrase[];
  source: "imported";
};
export type LegacyParseResult = {
  charts: Partial<Record<Difficulty, LegacyChart>>;
  name?: string;
  artist?: string;
};

export type GoldenStats = Pick<
  Stats,
  | "score"
  | "combo"
  | "maxCombo"
  | "hits"
  | "misses"
  | "accuracy"
  | "power"
  | "powerActive"
  | "powerActivations"
> & { phrases: PhraseState[] };

interface LegacyReplayCase {
  name: string;
  chart: ChartSource;
  difficulty: Difficulty;
  end: number;
  inputs: Input[];
  legacy: GoldenStats;
}

export async function loadChartSource(source: ChartSource) {
  if (source === "moonscraper")
    return parseChartFile(
      await Bun.file(new URL("sample.chart", fixtures)).text(),
    );
  if (source === "recorded")
    return parseJsonChart(
      await Bun.file(new URL("sample.json", fixtures)).text(),
    );
  return parseMidiFile(
    await Bun.file(
      new URL(`../apps/web/public/songs/${source}/notes.mid`, import.meta.url),
    ).arrayBuffer(),
  );
}

export async function loadLegacyChart(
  source: ChartSource,
): Promise<LegacyParseResult> {
  return Bun.file(new URL(`legacy/${source}.json`, fixtures)).json();
}

export async function loadGoldenReplays(): Promise<
  (ReplayCase & { expected: GoldenStats })[]
> {
  const sources: ChartSource[] = [...MIDI_SONGS, "moonscraper", "recorded"];
  const chartEntries = await Promise.all(
    sources.map(
      async (source) => [source, await loadChartSource(source)] as const,
    ),
  );
  const parsed = new Map(chartEntries);
  const legacy: LegacyReplayCase[] = await Bun.file(
    new URL("legacy/replays.json", fixtures),
  ).json();

  return Promise.all(
    legacy.map(
      async ({ name, end, chart: source, difficulty, inputs, legacy }) => {
        const chart: Chart | undefined = parsed.get(source)?.charts[difficulty];
        if (!chart)
          throw new Error(`Fixture ${source} has no ${difficulty} chart`);
        const replay = createReplay(
          await chartId(chart),
          { difficulty },
          inputs,
        );
        let expected = legacy;
        if (name === "legacy last frame grants an out-of-window hit") {
          // The physical press is 121 ms after the note, despite the old frame reading 110 ms.
          expected = {
            ...legacy,
            score: 0,
            combo: 0,
            maxCombo: 0,
            hits: 0,
            misses: 1,
            accuracy: 0,
          };
        } else if (
          name === "legacy last sustain frame drops the partial tail"
        ) {
          // 990 ms held earns 29.7 sustain points plus 50 for the gem.
          expected = { ...legacy, score: 80 };
        }
        return { name, chart, replay, end, expected };
      },
    ),
  );
}
