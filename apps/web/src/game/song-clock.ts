import type { ReplayOffsets } from "@gh/engine";
import type { AudioSample } from "../audio/source.ts";

export const CLOCK_HALF_LIFE_MS = 50;
export const CLOCK_SNAP_THRESHOLD_MS = 33.33;
export const MAX_SAMPLE_EXTRAPOLATION_MS = 500;

export interface SongClockOptions {
  readonly halfLifeMs?: number;
  readonly snapThresholdMs?: number;
  readonly offsets?: Partial<ReplayOffsets>;
}

export class SongClock {
  private readonly halfLifeMs: number;
  private readonly snapThresholdMs: number;
  private offsets: ReplayOffsets;
  private anchorPerf = 0;
  private anchorSource = 0;
  private rate = 0;
  private previousSource: number | null = null;
  private previousSamplePerf = 0;
  private previousRender = -Infinity;
  private countInDuration: number | null = null;

  constructor({
    halfLifeMs = CLOCK_HALF_LIFE_MS,
    snapThresholdMs = CLOCK_SNAP_THRESHOLD_MS,
    offsets,
  }: SongClockOptions = {}) {
    this.halfLifeMs = halfLifeMs;
    this.snapThresholdMs = snapThresholdMs;
    this.offsets = { chart: 0, audio: 0, input: 0, visual: 0, ...offsets };
  }

  configureOffsets(offsets: Partial<ReplayOffsets>): void {
    this.offsets = { ...this.offsets, ...offsets };
    this.previousRender = -Infinity;
  }

  reset(perf: number, sourceTime = 0, rate = 0): void {
    this.anchorPerf = perf;
    this.anchorSource = sourceTime;
    this.rate = rate;
    this.countInDuration = null;
    this.previousSource = null;
    this.previousRender = -Infinity;
  }

  countIn(startAt: number, durationMs: number): void {
    this.reset(startAt, 0, 1);
    this.countInDuration = durationMs;
  }

  pause(perf: number): void {
    this.anchorSource = this.map(perf);
    this.anchorPerf = perf;
    this.rate = 0;
    this.countInDuration = null;
    this.previousSource = null;
  }

  /** Feed changed PLAYING samples only. The first after a pause or seek reacquires the source. */
  sample({ perf, sourceTime, rate }: AudioSample): void {
    if (
      !Number.isFinite(perf) ||
      !Number.isFinite(sourceTime) ||
      !Number.isFinite(rate) ||
      rate <= 0
    )
      return;
    if (sourceTime === this.previousSource && rate === this.rate) return;
    if (this.previousSource !== null && perf <= this.previousSamplePerf) return;

    const expected = this.map(perf);
    const error = sourceTime - expected;
    const snap =
      this.previousSource === null ||
      this.stalled(perf) ||
      Math.abs(error) > this.snapThresholdMs;
    const gain = snap
      ? 1
      : 1 - 2 ** (-(perf - this.previousSamplePerf) / this.halfLifeMs);
    this.anchorSource = expected + error * gain;
    this.anchorPerf = perf;
    this.rate = rate;
    this.countInDuration = null;
    this.previousSource = sourceTime;
    this.previousSamplePerf = perf;
  }

  /** Map perf time to source position, before any user offsets. */
  map(perf: number): number {
    const through =
      this.previousSource === null
        ? perf
        : Math.min(perf, this.previousSamplePerf + MAX_SAMPLE_EXTRAPOLATION_MS);
    const position =
      this.anchorSource + (through - this.anchorPerf) * this.rate;
    return this.countInDuration === null
      ? position
      : Math.max(-this.countInDuration, Math.min(0, position));
  }

  stalled(perf: number): boolean {
    return (
      this.previousSource !== null &&
      perf - this.previousSamplePerf >= MAX_SAMPLE_EXTRAPOLATION_MS
    );
  }

  songTime(perf: number): number {
    return this.map(perf) - this.offsets.chart - this.offsets.audio;
  }

  inputTime(perf: number): number {
    return this.songTime(perf) - this.offsets.input;
  }

  renderTime(perf: number): number {
    this.previousRender = Math.max(
      this.previousRender,
      this.songTime(perf) + this.offsets.visual,
    );
    return this.previousRender;
  }
}
