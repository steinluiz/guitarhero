import type { Difficulty, Lane } from "./chart-model.ts";

export type Input =
  | { readonly t: number; readonly lane: Lane; readonly kind: "down" | "up" }
  | { readonly t: number; readonly kind: "power" };

export interface ReplayOffsets {
  readonly chart: number;
  readonly audio: number;
  readonly input: number;
  readonly visual: number;
}

export interface EngineParams {
  readonly difficulty: Difficulty;
  /** Offset provenance for an already-mapped song-time input stream. */
  readonly offsets?: ReplayOffsets;
  readonly modifiers?: Readonly<Record<string, never>>;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isInput(value: unknown): value is Input {
  if (
    !isRecord(value) ||
    typeof value.t !== "number" ||
    !Number.isFinite(value.t)
  )
    return false;
  return (
    value.kind === "power" ||
    ((value.kind === "down" || value.kind === "up") &&
      typeof value.lane === "number" &&
      Number.isInteger(value.lane) &&
      value.lane >= 0 &&
      value.lane <= 4)
  );
}
