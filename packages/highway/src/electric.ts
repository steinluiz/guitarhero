import { Container, Graphics } from "pixi.js";
import { depthScale, type Projection } from "./layout.ts";
import { bolt, type Point, stroke } from "./lightning.ts";

/** How often the crackle along the rails takes a new shape. */
const RESHAPE_MS = 55;
const FADE_IN_MS = 220;
const FADE_OUT_MS = 300;

/** Arcs of electricity crawling along both rails while power is active. */
export class ElectricRails {
  readonly layer = new Container();
  private readonly glow = new Graphics();
  private readonly core = new Graphics();
  private readonly g: Projection;
  private paths: Point[][] = [];
  private rails = 0;
  private shapedAt = -Infinity;
  private onAt = -Infinity;
  private offAt = -Infinity;
  private active = false;

  constructor(g: Projection) {
    this.g = g;
    this.glow.blendMode = "add";
    this.core.blendMode = "add";
    this.layer.addChild(this.glow, this.core);
    this.layer.visible = false;
  }

  private shape() {
    const g = this.g;
    const far = depthScale(0.92),
      near = depthScale(-0.1);
    const rails: Point[][] = [];
    const sparks: Point[][] = [];
    for (const side of [-1, 1]) {
      // A broken rail of short arcs reads as crackle, not one steady line.
      let s0 = far;
      while (s0 < near) {
        const s1 = Math.min(
          near,
          s0 + (0.1 + Math.random() * 0.18) * (near - far),
        );
        const a = { x: g.x(s0, side), y: g.y(s0) };
        const b = { x: g.x(s1, side), y: g.y(s1) };
        if (Math.random() < 0.8) rails.push(bolt(a, b, 0.22, 4));
        // Now and then an arc leaps outward from the rail.
        if (Math.random() < 0.35) {
          const reach = g.halfW * (0.08 + Math.random() * 0.14) * s1;
          sparks.push(
            bolt(
              b,
              { x: b.x + side * reach, y: b.y - reach * (Math.random() - 0.3) },
              0.5,
              3,
            ),
          );
        }
        s0 = s1;
      }
    }
    this.paths = [...rails, ...sparks];
    this.rails = rails.length;
  }

  draw(now: number, power: boolean, idle: boolean) {
    if (power !== this.active) {
      this.active = power;
      if (power) this.onAt = now;
      else this.offAt = now;
    }
    const level = idle
      ? 0
      : this.active
        ? Math.min(1, (now - this.onAt) / FADE_IN_MS)
        : Math.max(0, 1 - (now - this.offAt) / FADE_OUT_MS);
    this.layer.visible = level > 0;
    if (level <= 0) return;
    if (now - this.shapedAt >= RESHAPE_MS || now < this.shapedAt) {
      this.shapedAt = now;
      this.shape();
    }
    const flicker = 0.7 + 0.3 * Math.random();
    this.glow.clear();
    this.core.clear();
    stroke(
      this.glow,
      this.core,
      this.paths,
      (1.8 * this.g.halfW) / 300,
      level * flicker,
      this.rails,
    );
  }
}
