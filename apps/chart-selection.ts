import { DIFFICULTIES } from "@gh/charts";
import type { Difficulty } from "@gh/engine";

/** The legacy match falls back to the last available difficulty. */
export function selectDifficulty<T>(
  charts: Readonly<Partial<Record<Difficulty, T>>>,
  difficulty: Difficulty,
): T | undefined {
  if (charts[difficulty] !== undefined) return charts[difficulty];
  for (const { id } of [...DIFFICULTIES].reverse()) {
    if (charts[id] !== undefined) return charts[id];
  }
}
