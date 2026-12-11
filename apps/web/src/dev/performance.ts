import type { EngineEvent } from "@gh/engine";

class Samples {
  private readonly values = new Float64Array(8192);
  private count = 0;

  add(value: number) {
    this.values[this.count++ % this.values.length] = value;
  }

  summary() {
    const sorted = this.values.slice(0, this.count).sort();
    const percentile = (fraction: number) => {
      const value = sorted[Math.ceil(sorted.length * fraction) - 1];
      return value === undefined ? null : Math.round(value * 100) / 100;
    };
    return {
      count: this.count,
      p50: percentile(0.5),
      p95: percentile(0.95),
      p99: percentile(0.99),
    };
  }
}

export class GameplayProbe {
  private previous = 0;
  private hits = 0;
  private overstrums = 0;
  private misses = 0;
  private readonly intervals = new Samples();
  private readonly render = new Samples();
  private readonly dispatch = new Samples();
  private readonly judgment = new Samples();
  private readonly submit = new Samples();
  private readonly pending = Array.from({ length: 5 }, () => [] as number[]);
  private readonly presses: number[] = [];

  press(lane: number, timestamp: number, judging: boolean) {
    this.dispatch.add(performance.now() - timestamp);
    this.presses.push(timestamp);
    if (judging) this.pending[lane]?.push(timestamp);
  }

  judge(event: EngineEvent) {
    if (event.type === "miss") this.misses++;
    if (event.type !== "hit" && event.type !== "overstrum") return;
    if (event.type === "hit") this.hits++;
    else this.overstrums++;
    const timestamp = this.pending[event.lane]?.shift();
    if (timestamp !== undefined)
      this.judgment.add(performance.now() - timestamp);
  }

  frame(start: number, renderStart: number) {
    const end = performance.now();
    if (this.previous) this.intervals.add(start - this.previous);
    this.previous = start;
    this.render.add(end - renderStart);
    for (const timestamp of this.presses) this.submit.add(end - timestamp);
    this.presses.length = 0;
  }

  interrupt() {
    this.previous = 0;
    this.presses.length = 0;
    for (const lane of this.pending) lane.length = 0;
  }

  summary() {
    return {
      hits: this.hits,
      overstrums: this.overstrums,
      misses: this.misses,
      frameMs: this.intervals.summary(),
      renderMs: this.render.summary(),
      dispatchMs: this.dispatch.summary(),
      judgmentMs: this.judgment.summary(),
      submitMs: this.submit.summary(),
    };
  }
}

declare global {
  interface Window {
    palcoPerf?: GameplayProbe;
  }
}
