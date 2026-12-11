import { type EngineParams, type Input, isInput, isRecord } from "./input.ts";

export const ENGINE_VERSION = "1.1.0";
export const REPLAY_FORMAT_VERSION = 1;

export interface Replay {
  readonly formatVersion: typeof REPLAY_FORMAT_VERSION;
  readonly engineVersion: typeof ENGINE_VERSION | "1.0.0";
  readonly chartId: string;
  readonly params: EngineParams;
  readonly inputs: readonly Input[];
}

function isParams(value: unknown): value is EngineParams {
  if (!isRecord(value)) return false;
  const { difficulty, offsets, modifiers } = value;
  return (
    (difficulty === "easy" ||
      difficulty === "medium" ||
      difficulty === "hard" ||
      difficulty === "expert") &&
    (offsets === undefined ||
      (isRecord(offsets) &&
        ["chart", "audio", "input", "visual"].every(
          (key) =>
            typeof offsets[key] === "number" && Number.isFinite(offsets[key]),
        ))) &&
    (modifiers === undefined ||
      (isRecord(modifiers) && Object.keys(modifiers).length === 0))
  );
}

function validateReplay(value: unknown): Replay {
  if (!isRecord(value)) throw new TypeError("Invalid replay");
  const { formatVersion, engineVersion, chartId, params, inputs } = value;
  if (
    formatVersion !== REPLAY_FORMAT_VERSION ||
    (engineVersion !== ENGINE_VERSION && engineVersion !== "1.0.0")
  )
    throw new TypeError("Unsupported replay version");
  if (
    typeof chartId !== "string" ||
    !/^[0-9a-f]{64}$/.test(chartId) ||
    !isParams(params) ||
    !Array.isArray(inputs)
  )
    throw new TypeError("Invalid replay");
  let previous = -Infinity;
  const orderedInputs = inputs.map((input: unknown) => {
    if (!isInput(input) || input.t < previous)
      throw new TypeError("Invalid replay input order or shape");
    previous = input.t;
    return input.kind === "power"
      ? { t: input.t, kind: input.kind }
      : { t: input.t, kind: input.kind, lane: input.lane };
  });
  return {
    formatVersion,
    engineVersion,
    chartId,
    params,
    inputs: orderedInputs,
  };
}

export function createReplay(
  chartId: string,
  params: EngineParams,
  inputs: readonly Input[],
): Replay {
  return validateReplay({
    formatVersion: REPLAY_FORMAT_VERSION,
    engineVersion: ENGINE_VERSION,
    chartId,
    params,
    inputs,
  });
}

export function serializeReplay(replay: Replay): string {
  return JSON.stringify(replay);
}

export function parseReplay(json: string): Replay {
  return validateReplay(JSON.parse(json));
}
