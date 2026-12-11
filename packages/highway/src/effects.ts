import type { EngineEvent } from "@gh/engine";
import { Container, Particle, ParticleContainer, Sprite } from "pixi.js";
import type { Art } from "./art.ts";
import { COLORS, itemAt, laneX, POWER, type Projection } from "./layout.ts";
import type { HighwayFrame } from "./types.ts";

const FIRE = [0xfde047, 0xfb923c, 0xf97316, 0xef4444] as const;
const BLUE_FIRE = [0xecfeff, 0xa5f3fc, 0x67e8f9, 0x3b82f6] as const;

function sprite(group: Container, texture: Sprite["texture"]) {
  const view = group.addChild(new Sprite(texture));
  view.anchor.set(0.5);
  view.visible = false;
  return view;
}
type Hit = Extract<EngineEvent, { noteIndex: number }>;
export class Effects {
  readonly layer = new Container();
  readonly buttons = new Container();
  private readonly art: Art;
  private readonly g: Projection;
  private readonly lanes;
  private readonly rings;
  private readonly sparks;
  private readonly cloud: ParticleContainer;
  private readonly flames;
  private readonly fire: ParticleContainer;
  private nextSpark = 0;
  private nextFlame = 0;
  private nextRing = 0;
  private pending = 0;
  private readonly hits = Array.from({ length: 400 }, () => ({
    event: null as Hit | null,
    now: 0,
  }));
  private lastNow = 0;
  powerAt = -Infinity;

  constructor(art: Art, g: Projection) {
    this.art = art;
    this.g = g;
    this.lanes = COLORS.map((color, i) => {
      const glow = sprite(this.buttons, art.glow);
      glow.blendMode = "add";
      glow.tint = color;
      const button = sprite(this.buttons, itemAt(itemAt(art.buttons, i), 0));
      const miss = sprite(this.buttons, art.dot);
      miss.tint = 0x7f1d1d;
      const burst = sprite(this.layer, itemAt(art.bursts, i));
      burst.anchor.set(0.5, 1);
      burst.blendMode = "add";
      return {
        glow,
        button,
        miss,
        burst,
        pressAt: -Infinity,
        hitAt: -Infinity,
        missAt: -Infinity,
      };
    });
    this.rings = Array.from({ length: 64 }, () => {
      const view = sprite(this.layer, art.ring);
      view.blendMode = "add";
      return { view, lane: 0, born: -Infinity };
    });
    this.cloud = this.layer.addChild(
      new ParticleContainer({
        texture: art.dot,
        blendMode: "add",
        dynamicProperties: { position: true, vertex: true, color: true },
      }),
    );
    this.sparks = Array.from({ length: 400 }, () => {
      const view = new Particle({
        texture: art.dot,
        anchorX: 0.5,
        anchorY: 0.5,
        scaleX: 0,
        scaleY: 0,
        alpha: 0,
      });
      return {
        view,
        born: -Infinity,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        size: 0,
        decay: 0,
      };
    });
    this.fire = this.layer.addChild(
      new ParticleContainer({
        texture: art.flame,
        blendMode: "add",
        dynamicProperties: { position: true, vertex: true, color: true },
      }),
    );
    this.flames = Array.from({ length: 300 }, () => {
      const view = new Particle({
        texture: art.flame,
        anchorX: 0.5,
        anchorY: 0.5,
        scaleX: 0,
        scaleY: 0,
        alpha: 0,
      });
      return {
        view,
        born: -Infinity,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        size: 0,
        decay: 0,
      };
    });
  }

  press(lane: number, now: number) {
    const state = this.lanes[lane];
    if (state) state.pressAt = now;
  }
  push(events: readonly EngineEvent[], now: number) {
    for (const e of events) {
      if (e.type === "miss") itemAt(this.lanes, e.lane).missAt = now;
      else if (e.type === "hit") {
        itemAt(this.lanes, e.lane).hitAt = now;
        const slot = itemAt(this.hits, this.pending++ % this.hits.length);
        slot.event = e;
        slot.now = now;
      } else if (e.type === "phraseComplete" || e.type === "powerActivated")
        this.powerAt = now;
    }
  }

  private spawn(
    lane: number,
    count: number,
    force: number,
    now: number,
    power: boolean,
  ) {
    const g = this.g;
    for (let i = 0; i < count; i++) {
      const p = itemAt(this.sparks, this.nextSpark++ % this.sparks.length);
      const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 0.9;
      const speed = ((180 + Math.random() * 320) * force * g.halfW) / 300;
      p.x = g.x(1, laneX(lane)) + (Math.random() - 0.5) * g.halfW * 0.12;
      p.y = g.strikeY;
      p.vx = Math.cos(angle) * speed;
      p.vy = Math.sin(angle) * speed;
      p.born = now;
      p.decay = 1.6 + Math.random() * 1.6;
      p.size = ((1.5 + Math.random() * 2.5) * g.halfW) / 300;
      p.view.tint =
        Math.random() < 0.35 ? 0xffffff : power ? POWER : itemAt(COLORS, lane);
    }
  }

  // Flames rising from the button (blue while power is active).
  private flame(lane: number, count: number, now: number, power: boolean) {
    const g = this.g,
      k = g.halfW / 300,
      palette = power ? BLUE_FIRE : FIRE;
    for (let i = 0; i < count; i++) {
      const p = itemAt(this.flames, this.nextFlame++ % this.flames.length);
      p.x = g.x(1, laneX(lane)) + (Math.random() - 0.5) * g.halfW * 0.16;
      p.y = g.strikeY - Math.random() * 6 * k;
      p.vx = (Math.random() - 0.5) * 60 * k;
      p.vy = -(140 + Math.random() * 220) * k;
      p.born = now;
      p.decay = 1.8 + Math.random() * 1.6;
      p.size = (9 + Math.random() * 14) * k;
      p.view.tint = itemAt(palette, Math.floor(Math.random() * palette.length));
    }
  }

  sustain(lane: number, frame: HighwayFrame) {
    if (frame.phase !== "playing") return;
    const dt = Math.min(0.1, (frame.nowMs - this.lastNow) / 1000);
    if (Math.random() < dt * 40)
      this.spawn(lane, 1, 0.6, frame.nowMs, frame.stats.powerActive);
    if (Math.random() < dt * 30)
      this.flame(lane, 1, frame.nowMs, frame.stats.powerActive);
  }

  draw(f: HighwayFrame, idle: boolean) {
    const g = this.g,
      now = f.nowMs,
      radius = g.halfW * 0.13;
    for (
      let i = Math.max(0, this.pending - this.hits.length);
      i < this.pending;
      i++
    ) {
      const hit = itemAt(this.hits, i % this.hits.length),
        e = hit.event;
      if (!e) continue;
      const star = f.notes[e.noteIndex]?.starPhrase != null;
      this.spawn(e.lane, star ? 26 : 16, 1, hit.now, f.stats.powerActive);
      this.flame(e.lane, star ? 22 : 14, hit.now, f.stats.powerActive);
      const ring = itemAt(this.rings, this.nextRing++ % this.rings.length);
      ring.lane = e.lane;
      ring.born = hit.now;
      ring.view.tint = star ? POWER : COLORS[e.lane];
      hit.event = null;
    }
    this.pending = 0;
    for (let i = 0; i < 5; i++) {
      const l = itemAt(this.lanes, i),
        x = g.x(1, laneX(i));
      const held = !idle && !!f.heldLanes[i];
      const flash = idle
        ? 0
        : Math.max(
            0,
            1 - (now - l.hitAt) * 0.004,
            0.6 - (now - l.pressAt) * 0.004,
          );
      l.button.texture = itemAt(
        itemAt(this.art.buttons, i),
        Number(held) + (flash > 0.5 ? 2 : 0),
      );
      l.button.visible = true;
      l.button.position.set(x, g.strikeY);
      l.button.scale.set(radius / 48);
      l.glow.visible = flash > 0;
      if (flash > 0) {
        l.glow.position.set(x, g.strikeY);
        l.glow.setSize(radius * 4, radius * 3);
        l.glow.alpha = flash;
      }
      const miss = idle ? 0 : Math.max(0, 1 - (now - l.missAt) * 0.004);
      l.miss.visible = miss > 0;
      if (miss > 0) {
        l.miss.position.set(x, g.strikeY + (held ? radius * 0.08 : 0));
        l.miss.setSize(radius * 1.44, radius * 0.8);
        l.miss.alpha = miss * 0.7;
      }
      const b = 1 - (now - l.hitAt) * 0.006;
      l.burst.visible = b > 0;
      if (b > 0) {
        l.burst.texture = itemAt(this.art.bursts, f.stats.powerActive ? 5 : 4);
        l.burst.position.set(x, g.strikeY);
        l.burst.setSize(g.halfW * 0.16, g.halfW * 0.9 * (0.6 + 0.4 * b));
        l.burst.alpha = b;
      }
    }
    for (let i = 0; i < this.rings.length; i++) {
      const r = itemAt(this.rings, i);
      const life = 1 - (now - r.born) * 0.0032;
      r.view.visible = life > 0;
      if (life <= 0) continue;
      const diameter = radius * 2 * (1 + (1 - life) * 1.3);
      r.view.setSize(diameter, diameter * 0.55);
      r.view.position.set(g.x(1, laneX(r.lane)), g.strikeY);
      r.view.alpha = life;
    }
    let live = 0;
    const particles = this.cloud.particleChildren;
    const previousCount = particles.length;
    for (let i = 0; i < this.sparks.length; i++) {
      const p = itemAt(this.sparks, i);
      if (p.born === -Infinity) continue;
      const age = (now - p.born) / 1000,
        life = 1 - age * p.decay;
      if (life <= 0) {
        p.born = -Infinity;
        continue;
      }
      particles[live++] = p.view;
      p.view.x = p.x + p.vx * age;
      p.view.y = p.y + p.vy * age + 450 * age * age;
      p.view.scaleX = p.view.scaleY = (p.size * (1 + life)) / 154;
      p.view.alpha = Math.min(1, life * 1.5);
    }
    particles.length = live;
    // All slots share the same static UVs and rotation. Only an increase in
    // count needs new static vertices; positions, sizes and colors are dynamic.
    if (live > previousCount) this.cloud.update();
    this.cloud.visible = live > 0;
    let burning = 0;
    const flames = this.fire.particleChildren;
    const previousFlames = flames.length;
    for (let i = 0; i < this.flames.length; i++) {
      const p = itemAt(this.flames, i);
      if (p.born === -Infinity) continue;
      const age = (now - p.born) / 1000,
        life = 1 - age * p.decay;
      if (life <= 0) {
        p.born = -Infinity;
        continue;
      }
      flames[burning++] = p.view;
      p.view.x = p.x + p.vx * age;
      // fire rises (-120 px/s^2) where sparks fall
      p.view.y = p.y + p.vy * age - 60 * age * age;
      const rad = p.size * (0.4 + life * 0.8);
      p.view.scaleX = (rad * 0.7) / 32;
      p.view.scaleY = rad / 32;
      p.view.alpha = life * 0.7;
    }
    flames.length = burning;
    if (burning > previousFlames) this.fire.update();
    this.fire.visible = burning > 0;
    this.layer.visible = !idle;
    this.lastNow = now;
  }
}
