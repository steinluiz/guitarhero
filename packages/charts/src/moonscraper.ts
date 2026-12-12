import type { Chart, Difficulty, Lane, Note, StarPhrase } from "@gh/engine";
import { DIFFICULTIES, normalizeChart, type ParsedCharts } from "./model.ts";
import { makeTiming, type TickTempo } from "./timing.ts";

const MAX_CHART_FILE_BYTES = 16 * 1024 * 1024;
const WHITESPACE = /\s/;

function tick(value: string | undefined): number {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 0)
    throw new Error("invalid tick in the .chart");
  return number;
}

export function parseChartFile(text: string): ParsedCharts {
  if (
    text.length > MAX_CHART_FILE_BYTES ||
    new TextEncoder().encode(text).byteLength > MAX_CHART_FILE_BYTES
  )
    throw new RangeError("The .chart file is too large.");

  const sections = new Map<string, string[]>();
  let headerStart = -1;
  let header: string | null = null;
  let bodyStart = -1;
  for (let index = 0; index < text.length; index++) {
    const character = text.charAt(index);
    if (bodyStart >= 0) {
      if (character !== "}") continue;
      if (header !== null)
        sections.set(
          header,
          text
            .slice(bodyStart, index)
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter(Boolean),
        );
      bodyStart = -1;
      header = null;
    } else if (character === "[") {
      header = null;
      headerStart = index + 1;
    } else if (headerStart >= 0 && character === "]") {
      header = text.slice(headerStart, index).trim();
      headerStart = -1;
    } else if (header !== null && character === "{") {
      bodyStart = index + 1;
    } else if (header !== null && !WHITESPACE.test(character)) {
      header = null;
    }
  }
  const metadata = new Map<string, string>();
  for (const line of sections.get("Song") ?? []) {
    const equals = line.indexOf("=");
    if (equals >= 0) {
      metadata.set(
        line.slice(0, equals).trim(),
        line
          .slice(equals + 1)
          .trim()
          .replace(/^"|"$/g, ""),
      );
    }
  }
  const resolution = Number(metadata.get("Resolution")) || 192;
  if (!Number.isSafeInteger(resolution) || resolution < 1)
    throw new Error("invalid resolution in the .chart");
  const offset = Number(metadata.get("Offset")) || 0;
  if (!Number.isFinite(offset * 1000))
    throw new Error("invalid offset in the .chart");

  const tempos: TickTempo[] = [];
  for (const line of sections.get("SyncTrack") ?? []) {
    const match = /^(\d+)\s*=\s*B\s+(\d+)/.exec(line);
    if (!match) continue;
    const bpm = tick(match[2]) / 1000;
    if (bpm === 0) throw new Error("invalid tempo in the .chart");
    tempos.push({ tick: tick(match[1]), bpm });
  }
  const { toSeconds, beatGrid, tempoMap } = makeTiming(
    tempos,
    resolution,
    offset,
  );

  const raw = new Map<
    Difficulty,
    { notes: Note[]; starPhrases: StarPhrase[] }
  >();
  let lastTick = 0;
  for (const { id, chartSection } of DIFFICULTIES) {
    const lines = sections.get(chartSection);
    if (!lines) continue;
    const notes: Note[] = [];
    const starPhrases: StarPhrase[] = [];
    for (const line of lines) {
      const match = /^(\d+)\s*=\s*(N|S)\s+(\d+)\s+(\d+)/.exec(line);
      if (!match) continue;
      const number = tick(match[3]);
      const start = tick(match[1]);
      const end = start + tick(match[4]);
      if (match[2] === "S") {
        if (number === 2)
          starPhrases.push({
            t0: toSeconds(start) * 1000,
            t1: toSeconds(end) * 1000,
          });
      } else if (number <= 4) {
        const t = toSeconds(start);
        const len = end === start ? 0 : toSeconds(end) - t;
        notes.push({ t: t * 1000, lane: number as Lane, len: len * 1000 });
        lastTick = Math.max(lastTick, end);
      }
    }
    raw.set(id, { notes, starPhrases });
  }

  const beats = beatGrid(lastTick);
  const charts: Partial<Record<Difficulty, Chart>> = {};
  for (const [id, chart] of raw)
    charts[id] = normalizeChart({ ...chart, beats, tempoMap });
  const name = metadata.get("Name");
  const artist = metadata.get("Artist");
  return {
    charts,
    ...(name === undefined ? {} : { name }),
    ...(artist === undefined ? {} : { artist }),
  };
}
