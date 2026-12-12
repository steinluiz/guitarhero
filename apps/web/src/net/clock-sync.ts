import type { PongMessage } from "@gh/protocol";
import { clockUnsynchronized } from "../i18n/index.ts";

const SAMPLE_WINDOW_MS = 60_000;

interface Sample {
  readonly at: number;
  readonly offset: number;
  readonly rtt: number;
}

export class ClockSync {
  private readonly origin: number;
  private readonly samples: Sample[] = [];
  private offset: number | null = null;

  constructor(origin: number = performance.timeOrigin) {
    this.origin = origin;
  }

  get synchronized(): boolean {
    return this.offset !== null;
  }

  pingTime(perf: number): number {
    return this.origin + perf;
  }

  record(pong: PongMessage, perfNow: number): void {
    const sentAt = pong.t;
    const received = this.pingTime(perfNow);
    const rtt = received - sentAt - (pong.server - pong.receivedAt);
    if (rtt < 0 || sentAt < this.origin || sentAt > received) return;
    const offset = (pong.receivedAt - sentAt + (pong.server - received)) / 2;
    this.samples.push({ at: perfNow, offset, rtt });
    let best = this.samples.at(-1);
    while (this.samples[0] && perfNow - this.samples[0].at > SAMPLE_WINDOW_MS)
      this.samples.shift();
    for (const sample of this.samples) {
      if (!best || sample.rtt <= best.rtt) best = sample;
    }
    this.offset = best?.offset ?? null;
  }

  serverToPerf(serverTime: number): number {
    if (this.offset === null) throw new Error(clockUnsynchronized);
    return serverTime - this.offset - this.origin;
  }

  clear(): void {
    this.samples.length = 0;
    this.offset = null;
  }
}
