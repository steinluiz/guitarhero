import type { Chart, Difficulty, Lane, Note } from "@gh/engine";
import { sha256 } from "./sha256.ts";

export const DIFFICULTIES = [
  { id: "easy", label: "Fácil", chartSection: "EasySingle" },
  { id: "medium", label: "Médio", chartSection: "MediumSingle" },
  { id: "hard", label: "Difícil", chartSection: "HardSingle" },
  { id: "expert", label: "Expert", chartSection: "ExpertSingle" },
] as const;

export interface ParsedCharts {
  readonly charts: Partial<Record<Difficulty, Chart>>;
  readonly name?: string;
  readonly artist?: string;
  readonly videoId?: string;
  readonly offsetMs?: number;
}

export type ChartInput = Pick<Chart, "notes"> & Partial<Omit<Chart, "notes">>;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Copy into the canonical chart shape and sort events by song time. */
export function normalizeChart(chart: ChartInput): Chart {
  const notes = chart.notes
    .filter(
      ({ t, lane }) =>
        Number.isFinite(t) && Number.isInteger(lane) && lane >= 0 && lane < 5,
    )
    .map(({ t, lane, len }) => ({
      t,
      lane,
      len: Number.isFinite(len) && len > 0 ? len : 0,
    }))
    .sort((a, b) => a.t - b.t || a.lane - b.lane);
  const beats = (chart.beats ?? [])
    .filter(({ t }) => Number.isFinite(t))
    .map(({ t, bar }) => ({ t, bar }))
    .sort((a, b) => a.t - b.t);
  const starPhrases = (chart.starPhrases ?? [])
    .filter(
      ({ t0, t1 }) => Number.isFinite(t0) && Number.isFinite(t1) && t0 <= t1,
    )
    .map(({ t0, t1 }) => ({ t0, t1 }));
  let phraseEnd = -Infinity;
  for (const { t0, t1 } of starPhrases) {
    if (t0 < phraseEnd)
      throw new RangeError(
        "As frases de poder devem estar em ordem e não podem se sobrepor.",
      );
    phraseEnd = t1;
  }
  const tempoMap = (chart.tempoMap ?? [])
    .filter(
      ({ t, bpm }) => Number.isFinite(t) && Number.isFinite(bpm) && bpm > 0,
    )
    .map(({ t, bpm }) => ({ t, bpm }))
    .sort((a, b) => a.t - b.t);
  const sections = (chart.sections ?? [])
    .filter(({ t }) => Number.isFinite(t))
    .map(({ t, name }) => ({ t, name }))
    .sort((a, b) => a.t - b.t);
  return { notes, beats, starPhrases, tempoMap, sections };
}

/** Adapt the seconds-based format used by legacy JSON exports and localStorage. */
export function normalizeLegacyNotes(notes: readonly unknown[]): Note[] {
  const normalized: Note[] = [];
  for (const note of notes) {
    if (
      !isRecord(note) ||
      typeof note.t !== "number" ||
      !Number.isFinite(note.t * 1000)
    )
      continue;

    const lane =
      typeof note.lane === "number" || typeof note.lane === "string"
        ? Number(note.lane)
        : NaN;
    if (!Number.isFinite(lane) || lane < 0 || lane > 4) continue;
    const len =
      typeof note.len === "number" || typeof note.len === "string"
        ? Number(note.len) * 1000
        : 0;
    normalized.push({
      t: note.t * 1000,
      lane: Math.floor(lane) as Lane,
      len: Number.isFinite(len) && len > 0 ? len : 0,
    });
  }
  return normalized.sort((a, b) => a.t - b.t || a.lane - b.lane);
}

/** Lowercase hex SHA-256 of the UTF-8 canonical chart JSON. */
export async function chartId(chart: ChartInput): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(normalizeChart(chart)));
  const subtle = globalThis.crypto?.subtle;
  const digest = subtle
    ? new Uint8Array(await subtle.digest("SHA-256", bytes))
    : sha256(bytes);
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}
