import { expect, test } from "bun:test";
import { align, ENVELOPE_RATE, fft, fitLine, onsetEnvelope } from "./align.ts";

const RATE = 4000;

/** Deterministic pseudo-random numbers, so the test never flakes. */
function random(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

/** Short decaying noise bursts at irregular times, like picked notes. */
function performance(seconds: number, seed: number) {
  const next = random(seed);
  const hits: number[] = [];
  for (let t = 0.5; t < seconds; t += 0.12 + next() * 0.5) hits.push(t);
  return hits;
}

/** Renders hits placed at `offsetS + t·rate` seconds of video, with noise. */
function render(
  hits: number[],
  seconds: number,
  { offsetS = 0, rate = 1, noise = 0, seed = 1 } = {},
) {
  const next = random(seed);
  const out = new Float32Array(Math.ceil(seconds * RATE));
  for (let i = 0; i < out.length; i++) out[i] = (next() - 0.5) * noise;
  for (const t of hits) {
    const at = Math.round((offsetS + t * rate) * RATE);
    for (let i = 0; i < 0.08 * RATE; i++) {
      const j = at + i;
      if (j >= 0 && j < out.length)
        out[j] =
          (out[j] as number) + (next() - 0.5) * Math.exp(-i / (0.015 * RATE));
    }
  }
  return out;
}

test("fft round-trips and finds a pure tone", () => {
  const n = 64;
  const re = new Float64Array(n).map((_, i) =>
    Math.cos((2 * Math.PI * 5 * i) / n),
  );
  const im = new Float64Array(n);
  const original = re.slice();
  fft(re, im);
  expect(Math.hypot(re[5] as number, im[5] as number)).toBeCloseTo(n / 2, 6);
  fft(re, im, true);
  for (let i = 0; i < n; i++)
    expect(re[i]).toBeCloseTo(original[i] as number, 9);
});

test("recovers an offset and a speed difference from noisy audio", () => {
  const hits = performance(120, 7);
  const chart = render(hits, 122, { seed: 2 });
  // The video starts the song 2.3 s earlier and plays it 0.2% slower.
  const video = render(hits, 122, {
    offsetS: -2.3,
    rate: 1.002,
    noise: 0.05,
    seed: 3,
  });
  const a = onsetEnvelope(chart, RATE);
  const b = onsetEnvelope(video, RATE);
  const fit = align(a, b, 10 * ENVELOPE_RATE)?.fit;
  expect(fit).toBeDefined();
  expect(Math.abs((fit?.offsetMs ?? 0) + 2300)).toBeLessThan(15);
  expect(Math.abs((fit?.videoRate ?? 0) - 1.002)).toBeLessThan(0.0002);
  expect(fit?.residualMs ?? Infinity).toBeLessThan(10);
});

test("picks the true alignment in a song built on a repeating loop", () => {
  // A 10 s loop played 12 times, plus a few notes that differ each time:
  // every repetition matches the loop, only one matches the whole song.
  const loop = performance(10, 11);
  const extra = random(5);
  const hits: number[] = [];
  for (let r = 0; r < 12; r++) {
    for (const t of loop) hits.push(r * 10 + t);
    for (let k = 0; k < 3; k++) hits.push(r * 10 + extra() * 10);
  }
  hits.sort((x, y) => x - y);
  const chart = render(hits, 122, { seed: 2 });
  const video = render(hits, 122, { offsetS: -2.3, noise: 0.05, seed: 3 });
  const fit = align(
    onsetEnvelope(chart, RATE),
    onsetEnvelope(video, RATE),
    30 * ENVELOPE_RATE,
  )?.fit;
  expect(Math.abs((fit?.offsetMs ?? 0) + 2300)).toBeLessThan(15);
});

test("rejects windows that disagree with the rest", () => {
  const points = Array.from({ length: 20 }, (_, i) => ({
    chartS: i * 10,
    lagMs: -1000 + (i === 7 ? 800 : 0),
    score: 0.8,
  }));
  const fit = fitLine(points);
  expect(fit?.outliers.map((p) => p.chartS)).toEqual([70]);
  expect(fit?.offsetMs).toBeCloseTo(-1000, 6);
  expect(fit?.videoRate).toBeCloseTo(1, 9);
});
