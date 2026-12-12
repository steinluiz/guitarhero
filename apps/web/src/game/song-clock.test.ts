import { expect, test } from "bun:test";
import { CLOCK_MAX_SLEW, SongClock } from "./song-clock.ts";

test("corrects small errors by slewing, never by jumping", () => {
  const clock = new SongClock();
  clock.sample({ perf: 0, sourceTime: 0, rate: 1 });
  // The source runs 20 ms ahead from here on.
  let previous = clock.renderTime(0);
  for (let perf = 16; perf <= 4000; perf += 16) {
    clock.sample({ perf, sourceTime: perf + 20, rate: 1 });
    const now = clock.renderTime(perf);
    const step = now - previous;
    expect(step).toBeGreaterThanOrEqual(16 * (1 - CLOCK_MAX_SLEW) - 1e-9);
    expect(step).toBeLessThanOrEqual(16 * (1 + CLOCK_MAX_SLEW) + 1e-9);
    previous = now;
  }
  expect(clock.map(4000)).toBeCloseTo(4020, 0);
});

test("ignores duplicate samples and snaps across a seek", () => {
  const clock = new SongClock();
  clock.sample({ perf: 0, sourceTime: 0, rate: 1 });
  clock.sample({ perf: 50, sourceTime: 50, rate: 1 });
  clock.sample({ perf: 70, sourceTime: 50, rate: 1 });
  expect(clock.map(70)).toBeCloseTo(70, 10);
  clock.sample({ perf: 100, sourceTime: 500, rate: 1 });
  expect(clock.map(100)).toBe(500);
  expect(clock.renderTime(150)).toBe(550);
  // A backwards seek is held by the monotonic render time, not the judge clock.
  clock.sample({ perf: 160, sourceTime: 300, rate: 1 });
  expect(clock.map(160)).toBe(300);
  expect(clock.renderTime(160)).toBe(550);
});

test("correction converges equally at different sample rates", () => {
  function run(step: number) {
    const clock = new SongClock();
    clock.sample({ perf: 0, sourceTime: 0, rate: 1 });
    for (let perf = step; perf <= 5000; perf += step)
      clock.sample({ perf, sourceTime: perf + 30, rate: 1 });
    return clock.map(5000);
  }
  expect(run(5)).toBeCloseTo(5030, 0);
  expect(Math.abs(run(5) - run(25))).toBeLessThan(1);
});

test("decouples the capped count-in, freezes on pause and keeps the offsets separate", () => {
  const clock = new SongClock({
    offsets: { chart: -100, audio: 30, input: 20, visual: 50 },
  });
  clock.countIn(4000, 3000);
  expect(clock.map(0)).toBe(-3000);
  expect(clock.songTime(3500)).toBe(-430);
  expect(clock.inputTime(3500)).toBe(-450);
  expect(clock.renderTime(3500)).toBe(-380);
  expect(clock.map(4010)).toBe(0);
  clock.sample({ perf: 4010, sourceTime: 0, rate: 1 });
  clock.pause(4500);
  expect(clock.map(6000)).toBe(490);
  clock.sample({ perf: 6500, sourceTime: 490, rate: 1 });
  expect(clock.map(6550)).toBe(540);
});

test("smooths periodic YouTube-style jitter without frame stalls or jumps", () => {
  const clock = new SongClock();
  const dt = 1000 / 60;
  clock.sample({ perf: 0, sourceTime: 0, rate: 1 });
  let previous = clock.renderTime(0);
  // Simulate 250 ms YouTube infoDelivery reports with +/-25 ms alternating step noise.
  for (let frame = 1; frame <= 600; frame++) {
    const perf = frame * dt;
    const report = Math.floor(perf / 250);
    const noise = report % 2 === 0 ? 25 : -25;
    clock.sample({ perf, sourceTime: perf + noise, rate: 1 });
    const now = clock.renderTime(perf);
    const step = now - previous;
    expect(step).toBeGreaterThanOrEqual(dt * (1 - CLOCK_MAX_SLEW) - 1e-6);
    expect(step).toBeLessThanOrEqual(dt * (1 + CLOCK_MAX_SLEW) + 1e-6);
    previous = now;
  }
  expect(Math.abs(clock.map(600 * dt) - 600 * dt)).toBeLessThan(15);
});

test("maps a slower upload back onto chart time with the video rate", () => {
  const clock = new SongClock({ offsets: { chart: 5000 } });
  clock.setVideoRate(1.002);
  clock.reset(0, 0, 1);
  // The chart starts 5 s into the video, which then runs 0.2% slow:
  // 100.2 s of video after that point is 100 s of chart.
  clock.sample({ perf: 105_200, sourceTime: 105_200, rate: 1 });
  expect(clock.songTime(105_200)).toBeCloseTo(100_000, 6);
  // An invalid rate falls back to playing the chart unscaled.
  clock.setVideoRate(Number.NaN);
  expect(clock.songTime(105_200)).toBe(100_200);
});
