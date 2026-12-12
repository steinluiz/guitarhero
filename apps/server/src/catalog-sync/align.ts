// Pure audio alignment math for catalog sync. No I/O, so it is
// testable with synthetic signals.

/** Envelope frames per second. One frame is the timing resolution (10 ms). */
export const ENVELOPE_RATE = 100;

/** In-place iterative radix-2 FFT. `re.length` must be a power of two. */
export function fft(re: Float64Array, im: Float64Array, inverse = false) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j] as number, re[i] as number];
      [im[i], im[j]] = [im[j] as number, im[i] as number];
    }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const angle = ((inverse ? 2 : -2) * Math.PI) / size;
    const wr = Math.cos(angle),
      wi = Math.sin(angle);
    for (let start = 0; start < n; start += size) {
      let cr = 1,
        ci = 0;
      for (let k = 0; k < size / 2; k++) {
        const a = start + k,
          b = a + size / 2;
        const br = re[b] as number,
          bi = im[b] as number;
        const tr = br * cr - bi * ci,
          ti = br * ci + bi * cr;
        re[b] = (re[a] as number) - tr;
        im[b] = (im[a] as number) - ti;
        re[a] = (re[a] as number) + tr;
        im[a] = (im[a] as number) + ti;
        const next = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = next;
      }
    }
  }
  if (inverse)
    for (let i = 0; i < n; i++) {
      re[i] = (re[i] as number) / n;
      im[i] = (im[i] as number) / n;
    }
}

/**
 * Onset strength at ENVELOPE_RATE: how much louder each 10 ms frame is than
 * the one before, on a log scale. It keeps the rhythm and drops timbre and
 * loudness, so two different mixes of one performance still line up.
 */
export function onsetEnvelope(
  samples: Float32Array,
  sampleRate: number,
): Float64Array {
  const hop = Math.round(sampleRate / ENVELOPE_RATE);
  const frames = Math.floor(samples.length / hop);
  const out = new Float64Array(frames);
  let previous = 0;
  let sum = 0;
  for (let f = 0; f < frames; f++) {
    let energy = 0;
    for (let i = f * hop; i < (f + 1) * hop; i++) {
      const s = samples[i] as number;
      energy += s * s;
    }
    const level = Math.log(Math.sqrt(energy / hop) + 1e-4);
    const rise = f === 0 ? 0 : Math.max(0, level - previous);
    previous = level;
    out[f] = rise;
    sum += rise;
  }
  const mean = frames ? sum / frames : 0;
  for (let f = 0; f < frames; f++) out[f] = (out[f] as number) - mean;
  return out;
}

/** Correlation of `video` against `chart` for every lag, via FFT. */
function correlate(chart: Float64Array, video: Float64Array) {
  let n = 1;
  while (n < chart.length + video.length) n <<= 1;
  const ar = new Float64Array(n),
    ai = new Float64Array(n),
    br = new Float64Array(n),
    bi = new Float64Array(n);
  ar.set(chart);
  br.set(video);
  fft(ar, ai);
  fft(br, bi);
  // video ⋆ chart: B · conj(A)
  for (let i = 0; i < n; i++) {
    const r =
      (br[i] as number) * (ar[i] as number) +
      (bi[i] as number) * (ai[i] as number);
    const m =
      (bi[i] as number) * (ar[i] as number) -
      (br[i] as number) * (ai[i] as number);
    br[i] = r;
    bi[i] = m;
  }
  fft(br, bi, true);
  return { values: br, n };
}

/**
 * Candidate lags, in frames, such that `video[t] ≈ chart[t - lag]`, within
 * ±maxLag, most likely first. A positive lag means the video plays later.
 *
 * Correlating the whole song at once fails when the video runs at a slightly
 * different speed: the drift smears the peak away. Short chunks barely drift,
 * so each chunk votes for its best few lags. Songs built on a repeating loop
 * match in several places, so this returns every well-supported group of
 * votes and leaves the choice to `align`.
 */
export function coarseCandidates(
  chart: Float64Array,
  video: Float64Array,
  maxLag: number,
  { chunkS = 20, peaksPerChunk = 3, count = 6 } = {},
): number[] {
  const size = chunkS * ENVELOPE_RATE;
  const apart = ENVELOPE_RATE / 2;
  const videoNorm = norm(video) || 1;
  const votes: { lag: number; score: number }[] = [];
  for (let start = 0; start < chart.length; start += size) {
    const chunk = new Float64Array(chart.length);
    chunk.set(chart.subarray(start, start + size), start);
    const energy = norm(chunk);
    if (energy === 0) continue;
    const { values, n } = correlate(chunk, video);
    const peaks: { lag: number; score: number }[] = [];
    for (let lag = -maxLag; lag <= maxLag; lag++)
      peaks.push({
        lag,
        score: (values[(lag + n) % n] as number) / (energy * videoNorm),
      });
    peaks.sort((a, b) => b.score - a.score);
    const kept: typeof peaks = [];
    for (const peak of peaks) {
      if (kept.length >= peaksPerChunk) break;
      if (kept.every((k) => Math.abs(k.lag - peak.lag) >= apart))
        kept.push(peak);
    }
    votes.push(...kept);
  }
  // Votes within a second of each other count together; drift stays inside.
  const radius = ENVELOPE_RATE;
  const groups = votes
    .map((vote) => ({
      lag: vote.lag,
      total: votes
        .filter((v) => Math.abs(v.lag - vote.lag) <= radius)
        .reduce((sum, v) => sum + v.score, 0),
    }))
    .sort((a, b) => b.total - a.total);
  const out: number[] = [];
  for (const group of groups) {
    if (out.length >= count) break;
    if (out.every((lag) => Math.abs(lag - group.lag) > radius))
      out.push(group.lag);
  }
  return out;
}

export interface Alignment {
  readonly fit: LineFit;
  readonly windows: readonly WindowMatch[];
}

/**
 * Tries each candidate lag with the full window-by-window measurement and
 * keeps the one most of the song agrees with. A repeated loop lines up in
 * places; the true alignment lines up everywhere.
 */
export function align(
  chart: Float64Array,
  video: Float64Array,
  maxLag: number,
): Alignment | null {
  let best: Alignment | null = null,
    bestSupport = -Infinity;
  for (const lag of coarseCandidates(chart, video, maxLag)) {
    const windows = windowLags(chart, video, lag);
    const fit = fitLine(windows);
    if (!fit) continue;
    const support = fit.inliers.reduce((sum, p) => sum + p.score, 0);
    if (support > bestSupport) {
      bestSupport = support;
      best = { fit, windows };
    }
  }
  return best;
}

function norm(x: Float64Array) {
  let s = 0;
  for (const v of x) s += v * v;
  return Math.sqrt(s);
}

export interface WindowMatch {
  /** Window center in the chart, seconds. */
  readonly chartS: number;
  /** Video minus chart time at that point, ms. */
  readonly lagMs: number;
  /** Normalized correlation at the peak, 0..1. */
  readonly score: number;
}

/**
 * Measures the lag in windows along the chart, starting near `around`.
 * Parabolic interpolation around each peak gives sub-frame precision.
 */
export function windowLags(
  chart: Float64Array,
  video: Float64Array,
  around: number,
  { windowS = 12, stepS = 5, searchS = 1.5 } = {},
): WindowMatch[] {
  const R = ENVELOPE_RATE;
  const size = windowS * R,
    search = Math.round(searchS * R);
  const out: WindowMatch[] = [];
  // Follow the lag from window to window so a slow drift never leaves the
  // search range.
  let center = around;
  for (let start = 0; start + size <= chart.length; start += stepS * R) {
    const a = chart.subarray(start, start + size);
    const energy = norm(a);
    if (energy === 0) continue;
    const values: number[] = [];
    let best = -1,
      bestValue = -Infinity;
    for (let d = -search; d <= search; d++) {
      const from = start + center + d;
      let v = Number.NaN;
      if (from >= 0 && from + size <= video.length) {
        const b = video.subarray(from, from + size);
        let dot = 0;
        for (let i = 0; i < size; i++)
          dot += (a[i] as number) * (b[i] as number);
        v = dot / (energy * (norm(b) || 1));
      }
      values.push(v);
      if (v > bestValue) {
        bestValue = v;
        best = values.length - 1;
      }
    }
    if (best <= 0 || best >= values.length - 1) continue;
    const l = values[best - 1] as number,
      c = values[best] as number,
      r = values[best + 1] as number;
    const curve = l - 2 * c + r;
    const shift = curve < 0 ? (0.5 * (l - r)) / curve : 0;
    const lag = center + best - search;
    out.push({
      chartS: (start + size / 2) / R,
      lagMs: ((lag + shift) * 1000) / R,
      score: c,
    });
    if (c >= 0.15) center = lag;
  }
  return out;
}

export interface LineFit {
  /** Lag at chart time 0, ms: the catalog's offsetMs. */
  readonly offsetMs: number;
  /** Video ms per chart ms: the catalog's videoRate. */
  readonly videoRate: number;
  readonly inliers: readonly WindowMatch[];
  readonly outliers: readonly WindowMatch[];
  /** Root mean square distance of the inliers from the line, ms. */
  readonly residualMs: number;
}

/**
 * Fits lag = offset + (rate − 1)·t through the windows, weighted by score,
 * dropping points that stray from the line (silence, solos, edits).
 */
export function fitLine(
  points: readonly WindowMatch[],
  { minScore = 0.15, toleranceMs = 30 } = {},
): LineFit | null {
  let inliers = points.filter((p) => p.score >= minScore);
  let line = { a: 0, b: 0 };
  for (let pass = 0; pass < 5; pass++) {
    if (inliers.length < 2) return null;
    line = weightedFit(inliers);
    const residuals = inliers.map((p) => Math.abs(p.lagMs - predict(line, p)));
    const sorted = [...residuals].sort((x, y) => x - y);
    const median = sorted[Math.floor(sorted.length / 2)] as number;
    const limit = Math.max(toleranceMs, median * 3);
    const kept = inliers.filter((_, i) => (residuals[i] as number) <= limit);
    if (kept.length === inliers.length) break;
    inliers = kept;
  }
  const outliers = points.filter((p) => !inliers.includes(p));
  const residualMs = Math.sqrt(
    inliers.reduce((s, p) => s + (p.lagMs - predict(line, p)) ** 2, 0) /
      inliers.length,
  );
  return {
    offsetMs: line.b,
    videoRate: 1 + line.a / 1000,
    inliers,
    outliers,
    residualMs,
  };
}

function predict(line: { a: number; b: number }, p: WindowMatch) {
  return line.a * p.chartS + line.b;
}

function weightedFit(points: readonly WindowMatch[]) {
  let sw = 0,
    sx = 0,
    sy = 0,
    sxx = 0,
    sxy = 0;
  for (const p of points) {
    const w = p.score;
    sw += w;
    sx += w * p.chartS;
    sy += w * p.lagMs;
    sxx += w * p.chartS * p.chartS;
    sxy += w * p.chartS * p.lagMs;
  }
  const denominator = sw * sxx - sx * sx;
  const a = denominator ? (sw * sxy - sx * sy) / denominator : 0;
  return { a, b: (sy - a * sx) / sw };
}
