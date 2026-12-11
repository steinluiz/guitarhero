import type { ReplayOffsets } from "@gh/engine";
import type { AudioSample } from "../audio/source.ts";

/**
 * Sample noise filter. YouTube's getCurrentTime() extrapolates the last
 * player report with Date.now(), so each report lands a few ms off and the
 * error steps at the report cadence. Filtering keeps those steps out of view.
 */
export const CLOCK_FILTER_HALF_LIFE_MS = 120;
/** Time to work off a filtered error, before the slew cap applies. */
export const CLOCK_CORRECTION_MS = 400;
/** Largest speed change used to correct drift (4% is not visible). */
export const CLOCK_MAX_SLEW = 0.04;
/** Errors beyond this are seeks, stalls or ads: jump straight to the source. */
export const CLOCK_SNAP_THRESHOLD_MS = 120;
export const MAX_SAMPLE_EXTRAPOLATION_MS = 500;

export interface SongClockOptions {
  readonly filterHalfLifeMs?: number;
  readonly correctionMs?: number;
  readonly maxSlew?: number;
  readonly snapThresholdMs?: number;
  readonly offsets?: Partial<ReplayOffsets>;
}

/**
 * Maps performance.now() to song time. The position never jumps for small
 * errors: the clock runs a few percent fast or slow until it has caught up,
 * so notes scroll at a constant speed and judgment matches what is drawn.
 */
export class SongClock {
  private readonly filterHalfLifeMs: number;
  private readonly correctionMs: number;
  private readonly maxSlew: number;
  private readonly snapThresholdMs: number;
  private offsets: ReplayOffsets;
  private anchorPerf = 0;
  private anchorSource = 0;
  private rate = 0;
  /** Extra speed applied on top of rate while correcting drift. */
  private slew = 0;
  private filteredError = 0;
  private previousSource: number | null = null;
  private previousSamplePerf = 0;
  private previousRender = -Infinity;
  private countInDuration: number | null = null;
  /** Video ms per chart ms, for uploads that run slightly fast or slow. */
  private videoRate = 1;

  constructor({
    filterHalfLifeMs = CLOCK_FILTER_HALF_LIFE_MS,
    correctionMs = CLOCK_CORRECTION_MS,
    maxSlew = CLOCK_MAX_SLEW,
    snapThresholdMs = CLOCK_SNAP_THRESHOLD_MS,
    offsets,
  }: SongClockOptions = {}) {
    this.filterHalfLifeMs = filterHalfLifeMs;
    this.correctionMs = correctionMs;
    this.maxSlew = maxSlew;
    this.snapThresholdMs = snapThresholdMs;
    this.offsets = { chart: 0, audio: 0, input: 0, visual: 0, ...offsets };
  }

  configureOffsets(offsets: Partial<ReplayOffsets>): void {
    this.offsets = { ...this.offsets, ...offsets };
    this.previousRender = -Infinity;
  }

  /** A positive, finite rate; anything else plays the chart unscaled. */
  setVideoRate(rate: number): void {
    this.videoRate = Number.isFinite(rate) && rate > 0 ? rate : 1;
    this.previousRender = -Infinity;
  }

  reset(perf: number, sourceTime = 0, rate = 0): void {
    this.anchorPerf = perf;
    this.anchorSource = sourceTime;
    this.rate = rate;
    this.slew = 0;
    this.filteredError = 0;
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
    this.slew = 0;
    this.filteredError = 0;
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
    if (
      this.previousSource === null ||
      this.stalled(perf) ||
      rate !== this.rate ||
      Math.abs(error) > this.snapThresholdMs
    ) {
      this.anchorSource = sourceTime;
      this.slew = 0;
      this.filteredError = 0;
    } else {
      // Re-anchor at the current position so the correction never jumps.
      const gain =
        1 - 2 ** (-(perf - this.previousSamplePerf) / this.filterHalfLifeMs);
      this.filteredError += (error - this.filteredError) * gain;
      this.anchorSource = expected;
      this.slew = Math.max(
        -this.maxSlew,
        Math.min(this.maxSlew, this.filteredError / this.correctionMs),
      );
    }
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
      this.anchorSource +
      (through - this.anchorPerf) * this.rate * (1 + this.slew);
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
    return (
      (this.map(perf) - this.offsets.chart - this.offsets.audio) /
      this.videoRate
    );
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
