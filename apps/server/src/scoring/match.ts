import {
  type Chart,
  type Difficulty,
  Engine,
  type Input,
  type Stats,
} from "@gh/engine";

export class MatchScoring {
  private readonly engines: Map<string, Engine>;

  constructor(chart: Chart, difficulty: Difficulty, ids: readonly string[]) {
    this.engines = new Map(
      ids.map((id) => [id, new Engine(chart, { difficulty })]),
    );
  }

  update(
    id: string,
    events: readonly Input[],
    through: number,
  ): Stats | undefined {
    const engine = this.engines.get(id);
    if (!engine) return undefined;
    for (const event of events) engine.queue(event);
    engine.update(Math.max(engine.time, through));
    return engine.stats;
  }

  project(
    id: string,
    through: number,
  ): ReturnType<Engine["projectScore"]> | undefined {
    const engine = this.engines.get(id);
    if (engine && Number.isFinite(through))
      return engine.projectScore(Math.max(engine.time, through));
  }

  remove(id: string): void {
    this.engines.delete(id);
  }
}
