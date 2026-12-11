import { Container, Graphics, Sprite, type Texture } from "pixi.js";
import { laneX, POWER, type Projection } from "./layout.ts";

/** Total life of one strike, including the fade. */
const STRIKE_MS = 520;
/** The bolt goes dark briefly, then re-strikes on a slightly new path. */
const RESTRIKE_AT_MS = 95;
const DARK_MS = 35;
const SKY_MS = 260;

export type Point = { x: number; y: number };

/** Jagged path from `a` to `b` by recursive midpoint displacement. */
export function bolt(
  a: Point,
  b: Point,
  roughness: number,
  depth: number,
): Point[] {
  if (depth === 0) return [a, b];
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  // Displace perpendicular to the segment so the bolt keeps its direction.
  const offset = (Math.random() - 0.5) * length * roughness;
  const nx = -(b.y - a.y) / (length || 1),
    ny = (b.x - a.x) / (length || 1);
  const mid = {
    x: (a.x + b.x) / 2 + nx * offset,
    y: (a.y + b.y) / 2 + ny * offset,
  };
  const left = bolt(a, mid, roughness, depth - 1);
  return [...left.slice(0, -1), ...bolt(mid, b, roughness, depth - 1)];
}

/** Strokes each path twice: a wide colored glow, then a thin white core. */
export function stroke(
  glow: Graphics,
  core: Graphics,
  paths: readonly (readonly Point[])[],
  width: number,
  alpha: number,
  forkFrom = 1,
) {
  for (const [index, path] of paths.entries()) {
    const fork = index >= forkFrom ? 0.45 : 1;
    for (const [target, w, a, color] of [
      [glow, width * 5.5, alpha * 0.35, POWER],
      [core, width, alpha, 0xffffff],
    ] as const) {
      const first = path[0];
      if (!first) continue;
      target.moveTo(first.x, first.y);
      for (let i = 1; i < path.length; i++) {
        const p = path[i] as Point;
        target.lineTo(p.x, p.y);
      }
      target.stroke({
        width: w * fork,
        color,
        alpha: a * fork,
        cap: "round",
        join: "round",
      });
    }
  }
}

/**
 * Lightning that strikes the buttons of the chord completing a star phrase,
 * one bolt per lane. `sky` lights up behind the neck; `layer` sits on top.
 */
export class Lightning {
  readonly sky = new Graphics();
  readonly layer = new Container();
  private readonly glow = new Graphics();
  private readonly core = new Graphics();
  private readonly impacts: Sprite[];
  private readonly g: Projection;
  private width = 1;
  private height = 1;
  private bornAt = -Infinity;
  private shapedAt = -Infinity;
  private lanes: readonly number[] = [];
  private paths: Point[][] = [];
  private trunks = 0;

  constructor(g: Projection, glow: Texture) {
    this.g = g;
    this.sky.blendMode = "add";
    this.glow.blendMode = "add";
    this.core.blendMode = "add";
    this.impacts = Array.from({ length: 5 }, () => {
      const impact = new Sprite(glow);
      impact.anchor.set(0.5);
      impact.blendMode = "add";
      impact.tint = POWER;
      return impact;
    });
    this.layer.addChild(this.glow, ...this.impacts, this.core);
    this.layer.visible = this.sky.visible = false;
  }

  resize(width: number, height: number) {
    this.width = width;
    this.height = height;
  }

  strike(lanes: readonly number[], now: number) {
    if (lanes.length === 0) return;
    this.lanes = lanes;
    this.bornAt = now;
    this.shapedAt = -Infinity;
    this.shape();
  }

  private ground(lane: number): Point {
    return { x: this.g.x(1, laneX(lane)), y: this.g.strikeY };
  }

  private shape() {
    const g = this.g;
    const trunks: Point[][] = [];
    const forks: Point[][] = [];
    for (const lane of this.lanes) {
      const ground = this.ground(lane);
      const top = {
        x: ground.x + (Math.random() - 0.5) * g.halfW * 0.5,
        y: -12,
      };
      const trunk = bolt(top, ground, 0.3, 6);
      trunks.push(trunk);
      // Fewer forks per bolt when a whole chord strikes at once.
      const count =
        Math.max(1, 3 - this.lanes.length) + (Math.random() < 0.5 ? 1 : 0);
      for (let i = 0; i < count; i++) {
        const from = trunk[
          Math.floor(trunk.length * (0.15 + Math.random() * 0.5))
        ] as Point;
        const spread = (Math.random() < 0.5 ? -1 : 1) * g.halfW;
        const to = {
          x: from.x + spread * (0.12 + Math.random() * 0.25),
          y: from.y + (ground.y - from.y) * (0.2 + Math.random() * 0.3),
        };
        forks.push(bolt(from, to, 0.4, 4));
      }
    }
    this.paths = [...trunks, ...forks];
    this.trunks = trunks.length;
  }

  draw(now: number, idle: boolean) {
    const age = now - this.bornAt;
    const alive = !idle && age >= 0 && age < STRIKE_MS;
    this.layer.visible = this.sky.visible = alive;
    if (!alive) return;
    if (age >= RESTRIKE_AT_MS && this.shapedAt < RESTRIKE_AT_MS) this.shape();
    this.shapedAt = age;
    const dark = age >= RESTRIKE_AT_MS - DARK_MS && age < RESTRIKE_AT_MS;
    const fade =
      age < RESTRIKE_AT_MS
        ? 1
        : 1 - (age - RESTRIKE_AT_MS) / (STRIKE_MS - RESTRIKE_AT_MS);
    // Rapid flicker while it fades, like a real discharge.
    const flicker = 0.75 + 0.25 * Math.sin(age * 0.35);
    const strength = dark ? 0.18 : fade * fade * flicker;
    const k = this.g.halfW / 300;

    this.glow.clear();
    this.core.clear();
    stroke(this.glow, this.core, this.paths, 3.2 * k, strength, this.trunks);

    const sky = Math.max(0, 1 - age / SKY_MS);
    this.sky.clear();
    if (sky > 0 && !dark)
      this.sky
        .rect(0, 0, this.width, this.height)
        .fill({ color: POWER, alpha: 0.16 * sky * sky });

    for (const [i, impact] of this.impacts.entries()) {
      const lane = this.lanes[i];
      impact.visible = lane !== undefined;
      if (lane === undefined) continue;
      const ground = this.ground(lane);
      impact.position.set(ground.x, ground.y);
      impact.setSize(
        this.g.halfW * (0.45 + 0.25 * strength),
        this.g.halfW * (0.3 + 0.15 * strength),
      );
      impact.alpha = strength;
    }
  }
}
