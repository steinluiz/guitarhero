import { expect, test } from "bun:test";
import { SongClock } from "./song-clock.ts";

test("damps by sample time, ignores duplicate samples and snaps across a seek", () => {
  const clock = new SongClock();
  clock.sample({ perf: 0, sourceTime: 0, rate: 1 });
  clock.sample({ perf: 50, sourceTime: 60, rate: 1 });
  expect(clock.map(50)).toBeCloseTo(55, 10);
  clock.sample({ perf: 70, sourceTime: 60, rate: 1 });
  expect(clock.map(70)).toBeCloseTo(75, 10);
  clock.sample({ perf: 100, sourceTime: 500, rate: 1 });
  expect(clock.map(100)).toBe(500);
  expect(clock.renderTime(150)).toBe(550);
  clock.sample({ perf: 160, sourceTime: 510, rate: 1 });
  expect(clock.map(160)).toBe(510);
  expect(clock.renderTime(160)).toBe(550);
});

test("damping converges equally at different sample rates", () => {
  function run(step: number) {
    const clock = new SongClock();
    clock.sample({ perf: 0, sourceTime: 0, rate: 1 });
    for (let perf = step; perf <= 100; perf += step)
      clock.sample({ perf, sourceTime: perf + 20, rate: 1 });
    return clock.map(100);
  }
  expect(run(5)).toBeCloseTo(115, 10);
  expect(run(5)).toBeCloseTo(run(25), 10);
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
