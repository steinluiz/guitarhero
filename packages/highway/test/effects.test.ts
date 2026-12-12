// biome-ignore lint/style/noRestrictedImports: Bun's test runner is a dev-only dependency.
import { expect, test } from "bun:test";
import { Texture } from "pixi.js";
import type { Art } from "../src/art.ts";
import { Effects } from "../src/effects.ts";
import { Projection } from "../src/layout.ts";

// Effects only needs textures to build its sprites; blank ones will do.
const blank = Texture.EMPTY;
const art = {
  glow: blank,
  dot: blank,
  ring: blank,
  buttons: Array.from({ length: 5 }, () => [blank, blank, blank, blank]),
  keys: Array.from({ length: 5 }, () => blank),
  bursts: Array.from({ length: 16 }, () => blank),
  flames: Array.from({ length: 8 }, () => blank),
} as unknown as Art;

function hitAt(now: number) {
  const g = new Projection();
  g.resize(1280, 720);
  const effects = new Effects(art, g, false);
  effects.push([{ type: "hit", t: 0, noteIndex: 0, lane: 0 }], now);
  return effects;
}

test("a hit punches the neck, scaled by the player's strength", () => {
  const effects = hitAt(1000);
  const medium = effects.punch(1000, false, 1);
  expect(medium).toBeGreaterThan(1);
  // Strong doubles the zoom and weak halves it.
  expect(effects.punch(1000, false, 2) - 1).toBeCloseTo((medium - 1) * 2, 9);
  expect(effects.punch(1000, false, 0.5) - 1).toBeCloseTo((medium - 1) / 2, 9);
});

test("off, idle, reduced motion and an expired punch leave the neck still", () => {
  const effects = hitAt(1000);
  expect(effects.punch(1000, false, 0)).toBe(1);
  expect(effects.punch(1000, true, 1)).toBe(1);
  expect(effects.punch(1000 + 500, false, 1)).toBe(1);
  expect(effects.punch(1000, false, Number.NaN)).toBe(1);
  effects.reducedMotion = true;
  expect(effects.punch(1000, false, 1)).toBe(1);
});
