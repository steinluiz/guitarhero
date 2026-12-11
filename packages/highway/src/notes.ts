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

const SINGLE_INLAY = [0] as const;
const DOUBLE_INLAY = [-0.2, 0.2] as const;

export class Notes {
  readonly beatsLayer = new Container();
  readonly layer = new Container();
  private readonly tails = this.layer.addChild(new Container());
  private readonly heads = this.layer.addChild(new Container());
  // Beat lines; bars become metal frets (shadow below, metal on top).
  private readonly beats = new DisplayPool(() => {
    const view = this.beatsLayer.addChild(new Container());
    const shadow = view.addChild(new Sprite(Texture.WHITE));
    shadow.tint = 0;
    const metal = view.addChild(new Sprite(Texture.WHITE));
    return Object.assign(view, { shadow, metal });
  });
  // Fretboard inlays between frets: one every 2 bars, double every 8.
  private readonly inlays = new DisplayPool(() => {
    const dot = this.beatsLayer.addChild(new Sprite(this.art.dot));
    dot.anchor.set(0.5);
    dot.tint = 0xfaf5eb;
    return dot;
  });
  private barNumber = new Int32Array(0);
  private previousBar = new Int32Array(0);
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
    if (this.beatMap !== f.beats) {
      this.barNumber = new Int32Array(f.beats.length);
      this.previousBar = new Int32Array(f.beats.length);
      let bars = 0,
        last = -1;
      for (let i = 0; i < f.beats.length; i++) {
        this.previousBar[i] = last;
        if (itemAt(f.beats, i).bar) {
          bars++;
          last = i;
        }
        this.barNumber[i] = bars;
      }
    }
    if (this.beatMap !== f.beats || this.speed !== f.lookaheadMs) {
      this.beatMap = f.beats;
      const capacity = windowCapacity(f.beats, f.lookaheadMs * 1.05 + 0.001);
      this.beats.reserve(capacity);
      this.inlays.reserve(capacity * 2);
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
        y = g.y(s),
        left = g.x(s, -1),
        width = 2 * g.halfW * s,
        fade = Math.min(1, (1 - z) * 4), // fades into the horizon
        line = this.beats.take();
      if (!b.bar) {
        line.shadow.visible = false;
        line.metal.tint = 0xffdcbe;
        line.metal.alpha = 0.06 * fade;
        line.metal.position.set(left, y - 0.5);
        line.metal.setSize(width, 1);
        continue;
      }
      const shadow = 3 * s + 1,
        metal = 2.2 * s + 0.5;
      line.shadow.visible = true;
      line.shadow.alpha = 0.5 * fade;
      line.shadow.position.set(left, y + 1.5 * s - shadow / 2);
      line.shadow.setSize(width, shadow);
      line.metal.tint = 0xe4e4e7;
      line.metal.alpha = 0.55 * fade;
      line.metal.position.set(left, y - metal / 2);
      line.metal.setSize(width, metal);
      const bar = itemAt(this.barNumber, i),
        previous = itemAt(this.previousBar, i);
      if (previous < 0 || bar % 2 !== 0) continue;
      const mz = ((itemAt(f.beats, previous).t - time) / speed + z) / 2;
      if (mz <= -0.05) continue;
      const ms = depthScale(mz),
        r = g.halfW * 0.045 * ms,
        alpha = 0.3 * Math.min(1, (1 - mz) * 4);
      for (const dx of bar % 8 === 0 ? DOUBLE_INLAY : SINGLE_INLAY) {
        const dot = this.inlays.take();
        dot.position.set(g.x(ms, dx), g.y(ms));
        // the dot tile is 160 px wide around a 77 px radius disc
        dot.setSize((r * 2 * 160) / 154, (r * 160) / 154);
        dot.alpha = alpha;
      }
    }
    this.beats.finish();
    this.inlays.finish();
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
