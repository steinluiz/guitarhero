// biome-ignore lint/style/noRestrictedImports: Bun's test runner is a dev-only dependency.
import { expect, test } from "bun:test";
import type { NoteState } from "@gh/engine";
import {
  DisplayPool,
  depthScale,
  FrameBudget,
  itemAt,
  laneX,
  lowerBound,
  Projection,
  visibleGem,
  windowCapacity,
} from "../src/layout.ts";

test("quality ignores isolated stalls and pauses, and steps down on persistent pressure", () => {
  const budget = new FrameBudget();
  let time = 0;
  for (let frame = 0; frame < 80; frame++) {
    time += frame === 40 ? 600 : 16;
    budget.observe(time, true);
  }
  expect(budget.economy).toBe(false);
  budget.observe(time, false);
  for (let frame = 0; frame < 60; frame++) {
    time += 34;
    budget.observe(time, true);
  }
  expect(budget.economy).toBe(false);
  budget.observe(time + 34, true);
  expect(budget.economy).toBe(true);
});

test("the strike line, horizon and lane centers use the legacy perspective at both aspect limits", () => {
  const geometry = new Projection();
  for (const [w, h] of [
    [850, 686],
    [1280, 320],
    [220, 740],
  ] as const) {
    geometry.resize(w, h);
    const half = Math.min(w * 0.3, h * 0.42);
    expect(geometry.y(depthScale(0))).toBeCloseTo(h * 0.86, 8);
    expect(geometry.y(depthScale(1))).toBeCloseTo(h * 0.06, 8);
    expect(geometry.y(depthScale(-0.12))).toBeGreaterThan(h * 0.86);
    expect(geometry.x(depthScale(0), laneX(0))).toBeCloseTo(
      w / 2 - 0.8 * half,
      8,
    );
    expect(geometry.x(depthScale(1), laneX(4))).toBeCloseTo(
      w / 2 + (0.8 * half) / 3.4,
      8,
    );
  }
});

test("pooled views survive an empty frame, shrink, and grow without being recreated", () => {
  let created = 0;
  const pool = new DisplayPool<{ id: number; visible: boolean }>(() => ({
    id: ++created,
    visible: true,
  }));
  pool.reserve(3);
  const a = pool.take(),
    b = pool.take(),
    c = pool.take();
  pool.finish();
  expect(pool.take()).toBe(a);
  pool.finish();
  expect(a.visible).toBe(true);
  expect(b.visible).toBe(false);
  expect(c.visible).toBe(false);
  pool.finish();
  expect(a.visible).toBe(false);
  pool.reserve(2);
  pool.take();
  expect(pool.take()).toBe(b);
  pool.finish();
  expect(created).toBe(3);
});
test("notes at both projection edges and on all lanes of a chord survive a seek", () => {
  const notes = [0, 12, 12, 12, 124, 125, 236].map(
    (t, i): NoteState => ({
      t,
      lane: 0,
      len: 0,
      held: false,
      starPhrase: null,
      status: i === 2 ? "hit" : i === 3 ? "missed" : "pending",
    }),
  );
  function visible(time: number) {
    const hits = [];
    for (let i = lowerBound(notes, time - 12); i < notes.length; i++) {
      const n = itemAt(notes, i);
      if (n.t > time + 100) break;
      if (visibleGem(n, (n.t - time) / 100)) hits.push(i);
    }
    return hits;
  }
  expect(visible(24)).toEqual([1, 3, 4]);
  expect(visible(136)).toEqual([4, 5, 6]);
  expect(visible(24)).toEqual([1, 3, 4]);
  expect(windowCapacity(notes, 112)).toBe(4);
  expect(windowCapacity([], 112)).toBe(0);
});
