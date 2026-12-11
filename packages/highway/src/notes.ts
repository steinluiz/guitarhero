import { Container, MeshSimple, Sprite, Texture } from "pixi.js";
import type { Art } from "./art.ts";
import { CanvasRibbon } from "./canvas-ribbon.ts";
import type { Effects } from "./effects.ts";
import {
  COLORS,
  DisplayPool,
  depthScale,
  itemAt,
  laneX,
  lowerBound,
  POWER,
  type Projection,
  visibleGem,
  windowCapacity,
} from "./layout.ts";
import type { HighwayFrame } from "./types.ts";

export class Notes {
  readonly beatsLayer = new Container();
  readonly layer = new Container();
  private readonly tails = this.layer.addChild(new Container());
  private readonly heads = this.layer.addChild(new Container());
  private readonly beats = new DisplayPool(() =>
    this.beatsLayer.addChild(new Sprite(Texture.WHITE)),
  );
  private readonly ribbons;
  private readonly gems;
  private notes: HighwayFrame["notes"] | null = null;
  private beatMap: HighwayFrame["beats"] | null = null;
  private speed = 0;
  private ends = new Float64Array(0);
  private overlap = 0;
  private readonly g: Projection;
  private readonly art: Art;
  constructor(g: Projection, art: Art, canvas: boolean) {
    this.ribbons = new DisplayPool(() => {
      if (canvas) return this.tails.addChild(new CanvasRibbon({}));
      const mesh = this.tails.addChild(
        new MeshSimple({ texture: Texture.WHITE }),
      );
      // MeshSimple otherwise uploads every reserved ribbon on every render.
      mesh.onRender = null;
      return mesh;
    });
    this.g = g;
    this.art = art;
    this.gems = new DisplayPool(() => {
      const view = this.heads.addChild(new Container());
      const halo = view.addChild(new Sprite(art.glow));
      halo.tint = POWER;
      halo.anchor.set(0.5);
      halo.blendMode = "add";
      const head = view.addChild(new Sprite(art.gems[0]));
      head.anchor.set(0.5);
      return Object.assign(view, { halo, head });
    });
  }
  // The contract hands us live NoteStates with immutable chart timings. Size
  // the pools when the chart/speed changes, then reuse them through all seeks.
  private prepare(f: HighwayFrame) {
    const changed = this.notes !== f.notes;
    if (changed) {
      this.notes = f.notes;
      this.ends = new Float64Array(f.notes.length);
      const releases: number[] = [];
      let end = -Infinity;
      for (let i = 0; i < f.notes.length; i++) {
        const n = itemAt(f.notes, i);
        if (n.len > 0) releases.push(n.t + n.len);
        this.ends[i] = end = Math.max(end, n.t + n.len);
      }
      releases.sort((a, b) => a - b);
      let active = 0,
        expired = 0;
      this.overlap = 0;
      for (const n of f.notes) {
        while (expired < releases.length && itemAt(releases, expired) < n.t) {
          active--;
          expired++;
        }
        if (n.len > 0) active++;
        this.overlap = Math.max(this.overlap, active);
      }
    }
    if (changed || this.speed !== f.lookaheadMs) {
      const capacity = windowCapacity(f.notes, f.lookaheadMs * 1.12 + 0.001);
      this.gems.reserve(capacity);
      this.ribbons.reserve(Math.min(f.notes.length, capacity + this.overlap));
    }
    if (this.beatMap !== f.beats || this.speed !== f.lookaheadMs) {
      this.beatMap = f.beats;
      this.beats.reserve(windowCapacity(f.beats, f.lookaheadMs * 1.05 + 0.001));
    }
    this.speed = f.lookaheadMs;
  }

  draw(f: HighwayFrame, effects: Effects) {
    this.prepare(f);
    const g = this.g,
      time = f.songTimeMs,
      speed = Math.max(0.001, f.lookaheadMs);
    for (
      let i = lowerBound(f.beats, time - speed * 0.05);
      i < f.beats.length;
      i++
    ) {
      const b = itemAt(f.beats, i),
        z = (b.t - time) / speed;
      if (z > 1) break;
      const s = depthScale(z),
        line = this.beats.take();
      line.position.set(g.x(s, -1), g.y(s));
      line.setSize(2 * g.halfW * s, b.bar ? 2 * s : 1);
      line.alpha = b.bar ? 0.22 : 0.07;
    }
    this.beats.finish();
    if (f.mode === "play") {
      // Prefix maximum end times keep long sustains visible past any number
      // of newer notes. Binary search works after seeks in either direction.
      let lo = 0,
        hi = this.ends.length;
      while (lo < hi) {
        const m = (lo + hi) >>> 1;
        if (itemAt(this.ends, m) < time) lo = m + 1;
        else hi = m;
      }
      const first = lowerBound(f.notes, time - 0.12 * speed);
      let end = first;
      while (end < f.notes.length && itemAt(f.notes, end).t <= time + speed)
        end++;
      for (let i = lo; i < end; i++) {
        const n = itemAt(f.notes, i);
        if (
          n.len <= 0 ||
          n.t + n.len < time ||
          n.status === "missed" ||
          (n.status === "hit" && !n.held)
        )
          continue;
        const near = depthScale(Math.max(0, (n.t - time) / speed));
        const far = depthScale(Math.min(1, (n.t + n.len - time) / speed));
        const tail = this.ribbons.take(),
          v = tail.vertices,
          x = laneX(n.lane);
        v[0] = g.x(far, x - 0.035);
        v[1] = g.y(far);
        v[2] = g.x(far, x + 0.035);
        v[3] = v[1];
        v[4] = g.x(near, x + 0.035);
        v[5] = g.y(near);
        v[6] = g.x(near, x - 0.035);
        v[7] = v[5];
        if (tail instanceof MeshSimple)
          tail.geometry.getBuffer("aPosition").update();
        tail.tint = COLORS[n.lane];
        tail.alpha = n.held ? 1 : 2 / 3;
        if (n.held) effects.sustain(n.lane, f);
      }
      const pulse = 0.5 + 0.5 * Math.sin(f.nowMs / 120);
      for (let i = end - 1; i >= first; i--) {
        const n = itemAt(f.notes, i),
          z = (n.t - time) / speed;
        if (!visibleGem(n, z)) continue;
        const s = depthScale(z),
          r = g.halfW * 0.11 * s;
        const star =
          n.status !== "missed" &&
          n.starPhrase !== null &&
          !f.phrases[n.starPhrase]?.failed;
        const view = this.gems.take();
        view.position.set(g.x(s, laneX(n.lane)), g.y(s));
        view.head.texture = star
          ? itemAt(this.art.stars, n.lane)
          : itemAt(this.art.gems, n.status === "missed" ? 5 : n.lane);
        view.head.scale.set(r / 48);
        view.halo.visible = star;
        if (star) {
          view.halo.setSize(r * (3.4 + pulse), r * (2.5 + pulse));
          view.halo.alpha = 0.5 + 0.3 * pulse;
        }
      }
    }
    this.ribbons.finish();
    this.gems.finish();
  }
}
