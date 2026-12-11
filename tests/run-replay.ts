import { type Chart, Engine, type EngineEvent, type Replay } from "@gh/engine";

export interface ReplayCase {
  readonly name: string;
  readonly chart: Chart;
  readonly replay: Replay;
  readonly end: number;
}

export function runReplay(
  { name, chart, replay, end }: ReplayCase,
  frameMs?: number,
) {
  const engine = new Engine(chart, replay.params);
  const events: EngineEvent[] = [];

  if (frameMs === undefined) {
    events.push(...engine.processUpTo(end, replay.inputs));
  } else {
    let index = 0;
    for (let t = -3000; ; t = Math.min(end, t + frameMs)) {
      while (index < replay.inputs.length) {
        const input = replay.inputs[index];
        if (!input || input.t > t) break;
        engine.queue(input);
        index++;
      }
      events.push(...engine.update(t));
      if (t === end) break;
    }
  }

  return { name, stats: engine.stats, phrases: engine.phrases, events };
}

export type ReplayResult = ReturnType<typeof runReplay>;
