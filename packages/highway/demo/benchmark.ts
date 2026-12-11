import { makeArt } from "../src/art.ts";
import { Effects } from "../src/effects.ts";
import { Projection } from "../src/layout.ts";
import type { HighwayFrame } from "../src/types.ts";

// Isolate the feedback update from Pixi submission, browser compositing and
// the song clock. Batch frames to exceed the browser timer's resolution.
export function benchmark(frame: HighwayFrame, fps = 60) {
  const projection = new Projection();
  projection.resize(850, 686);
  const art = makeArt();
  const effects = new Effects(art, projection);
  const sample = { ...frame, phase: "playing" as const };
  const hit = [{ type: "hit" as const, lane: 2 as const, noteIndex: 0, t: 0 }];
  const batches: number[] = [];
  let nextHit = 0;
  try {
    for (let batch = 0; batch < 101; batch++) {
      const start = performance.now();
      for (let i = 0; i < 240; i++) {
        sample.nowMs = ((batch * 240 + i) * 1000) / fps;
        if (sample.nowMs >= nextHit) {
          effects.push(hit, sample.nowMs);
          nextHit += 50;
        }
        effects.draw(sample, false);
      }
      if (batch > 0) batches.push((performance.now() - start) / 240);
    }
    batches.sort((a, b) => a - b);
    return {
      fps,
      frames: batches.length * 240,
      meanMs: batches.reduce((a, b) => a + b) / batches.length,
      p95BatchMs: batches[94],
    };
  } finally {
    effects.layer.destroy({ children: true });
    effects.buttons.destroy({ children: true });
    art.destroy();
  }
}
