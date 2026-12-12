import { expect, test } from "bun:test";
import { summarizeTiming } from "../game/session.ts";
import { ui } from "../i18n/index.ts";
import { rankingDetail, timingCorrection } from "./results.tsx";

test("provisional ranking distinguishes finished peers from peers still playing", () => {
  const live = {
    id: "peer",
    name: "Beto",
    score: 100,
    combo: 1,
    accuracy: 1,
    finished: false,
    quit: false,
  };
  expect(rankingDetail(false, live, null)).toBe(ui.playing);
  expect(rankingDetail(true, live, null)).toBe("✓");
  expect(rankingDetail(false, { ...live, finished: true }, null)).toBe("✓");
  expect(rankingDetail(true, { ...live, quit: true }, null)).toBe(ui.left);
});

test("suggests an audio offset only from enough consistent hits", () => {
  expect(summarizeTiming([-36, -35, 35, 36])).toMatchObject({
    early: 1,
    late: 1,
  });
  expect(
    timingCorrection(
      summarizeTiming(
        Array.from({ length: 30 }, (_, index) => (index < 12 ? -70 : 65)),
      ),
    ),
  ).toBeNull();
  const late = summarizeTiming(
    Array.from({ length: 30 }, (_, i) => 40 + (i % 5)),
  );
  expect(late?.medianMs).toBe(42);
  expect(timingCorrection(late)).toBe(42);
  expect(timingCorrection(summarizeTiming([60, 70, 80]))).toBeNull();
  expect(
    timingCorrection(summarizeTiming(Array.from({ length: 30 }, () => -3))),
  ).toBeNull();
  expect(
    timingCorrection(summarizeTiming(Array.from({ length: 30 }, () => -25))),
  ).toBe(-25);
  expect(summarizeTiming([])).toBeNull();
});
