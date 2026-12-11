import type { Chart, Difficulty } from "@gh/engine";
import {
  DIFFICULTIES,
  isRecord,
  normalizeChart,
  normalizeLegacyNotes,
  type ParsedCharts,
} from "./model.ts";

export interface JsonChartOptions {
  readonly difficulty: Difficulty;
  readonly videoId?: string;
  readonly offsetMs?: number;
}

export function parseJsonChart(text: string): ParsedCharts {
  const value: unknown = JSON.parse(text);
  if (!isRecord(value)) throw new TypeError("chart JSON inválido");
  const charts: Partial<Record<Difficulty, Chart>> = {};
  for (const { id } of DIFFICULTIES) {
    const notes = value[id];
    if (Array.isArray(notes))
      charts[id] = normalizeChart({ notes: normalizeLegacyNotes(notes) });
  }
  if (Array.isArray(value.notes)) {
    const difficulty = value.difficulty ?? "expert";
    const match = DIFFICULTIES.find(({ id }) => id === difficulty);
    if (!match) throw new Error("dificuldade inválida no chart JSON");
    charts[match.id] = normalizeChart({
      notes: normalizeLegacyNotes(value.notes),
    });
  }
  const { videoId, offsetMs } = value;
  return {
    charts,
    ...(typeof videoId === "string" ? { videoId } : {}),
    ...(typeof offsetMs === "number" && Number.isFinite(offsetMs)
      ? { offsetMs }
      : {}),
  };
}

/** Export the seconds-based JSON shape understood by the original game. */
export function exportJsonChart(
  chart: Pick<Chart, "notes">,
  options: JsonChartOptions,
): string {
  return JSON.stringify(
    {
      ...options,
      notes: chart.notes.map(({ t, lane, len }) => ({
        t: t / 1000,
        lane,
        len: len / 1000,
      })),
    },
    null,
    2,
  );
}
