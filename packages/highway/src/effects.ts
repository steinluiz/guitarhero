import type { EngineEvent } from "@gh/engine";
import { Container, Particle, ParticleContainer, Sprite } from "pixi.js";
import type { Art } from "./art.ts";
import { COLORS, itemAt, laneX, POWER, type Projection } from "./layout.ts";
import type { HighwayFrame } from "./types.ts";

/** A hit gives the neck a brief zoom toward the strike line. */
const PUNCH_MS = 90;
const PUNCH_SCALE = 0.016;
/** The bar of light along the strike line after a hit. */
const STRIKE_FLASH_MS = 140;

function sprite(group: Container, texture: Sprite["texture"]) {
  const view = group.addChild(new Sprite(texture));
  view.anchor.set(0.5);
  view.visible = false;
  return view;
}
export class Effects {
  readonly layer = new Container();
  readonly buttons = new Container();
  private readonly art: Art;
  private readonly g: Projection;
  private readonly lanes;
  private readonly rings;
  private readonly sparks;
  private readonly flames;
  private nextFlame = 0;
  private readonly cloud: ParticleContainer;
  private nextSpark = 0;
  private readonly simple: boolean;
  reducedMotion = false;
  economy = false;
  private lastNow = 0;
  private readonly strikeFlash: Sprite;
  private punchAt = -Infinity;
  private punchForce = 0;
  private strikeAt = -Infinity;
  powerAt = -Infinity;
  /** When and which star phrase was last completed, for its lightning. */
  phraseAt = -Infinity;
  phraseIndex = -1;

  constructor(art: Art, g: Projection, simple: boolean) {
    this.simple = simple;
    this.art = art;
    this.g = g;
    this.strikeFlash = sprite(this.buttons, art.glow);
    this.strikeFlash.blendMode = "add";
    this.lanes = COLORS.map((color, i) => {
      const glow = sprite(this.buttons, art.glow);
      glow.blendMode = "add";
      glow.tint = color;
      const button = sprite(this.buttons, itemAt(itemAt(art.buttons, i), 0));
      const key = sprite(this.buttons, itemAt(art.keys, i));
      const miss = sprite(this.buttons, art.ring);
      miss.tint = 0xff514a;
      const burst = sprite(this.layer, itemAt(art.bursts, 0));
      burst.anchor.set(0.5, 1);
      return {
        glow,
        button,
        key,
        sustaining: false,
        miss,
        burst,
        pressAt: -Infinity,
        pressed: false,
        hitIndex: -1,
        empty: false,
        hitAt: -Infinity,
        missAt: -Infinity,
      };
    });
    this.rings = COLORS.map(() => {
      const view = sprite(this.layer, art.ring);
      view.blendMode = "add";
      return { view, lane: 0, born: -Infinity };
    });
    this.flames = Array.from({ length: simple ? 0 : 80 }, () => {
      const view = sprite(this.layer, itemAt(art.flames, 0));
      view.blendMode = "add";
      return {
        view,
        born: -Infinity,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        decay: 0,
        size: 0,
      };
    });
    this.cloud = this.layer.addChild(
      new ParticleContainer({
        texture: art.dot,
        blendMode: "add",
        dynamicProperties: { position: true, vertex: true, color: true },
      }),
    );
    this.sparks = Array.from({ length: simple ? 0 : 160 }, () => {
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
  }

  press(lane: number, now: number) {
    const state = this.lanes[lane];
    if (!state) return;
    state.pressAt = now;
    state.pressed = true;
  }
  push(events: readonly EngineEvent[], now: number) {
    for (const e of events) {
      if (e.type === "miss" || e.type === "overstrum") {
        const lane = itemAt(this.lanes, e.lane);
        lane.missAt = now;
        lane.empty = e.type === "overstrum";
        lane.hitAt = -Infinity;
        lane.hitIndex = -1;
        itemAt(this.rings, e.lane).born = -Infinity;
      } else if (e.type === "hit") {
        const lane = itemAt(this.lanes, e.lane);
        lane.hitAt = now;
        lane.hitIndex = e.noteIndex;
        lane.missAt = -Infinity;
        // Notes of one chord land together and punch harder than a single.
        this.punchForce =
          this.punchAt === now ? Math.min(1, this.punchForce + 0.25) : 0.6;
        this.punchAt = now;
        this.strikeAt = now;
      } else if (e.type === "phraseComplete") {
        this.powerAt = now;
        this.phraseAt = now;
        this.phraseIndex = e.phraseIndex;
      } else if (e.type === "powerActivated") this.powerAt = now;
    }
  }

  /**
   * Neck scale around the strike line for the latest hit, 1 at rest.
   * `strength` is the player's setting; reduced motion turns it off.
   */
  punch(now: number, idle: boolean, strength = 1): number {
    const age = now - this.punchAt;
    if (
      idle ||
      this.reducedMotion ||
      age < 0 ||
      age >= PUNCH_MS ||
      !(strength > 0)
    )
      return 1;
    const decay = 1 - age / PUNCH_MS;
    return 1 + PUNCH_SCALE * strength * this.punchForce * decay * decay;
  }

  private get particles() {
    return !this.simple && !this.reducedMotion && !this.economy;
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

  private spawnFlames(
    lane: number,
    count: number,
    now: number,
    power: boolean,
  ) {
    const g = this.g,
      k = g.halfW / 300;
    for (let i = 0; i < count; i++) {
      const p = itemAt(this.flames, this.nextFlame++ % this.flames.length);
      p.born = now;
      p.x = g.x(1, laneX(lane)) + (Math.random() - 0.5) * g.halfW * 0.16;
      p.y = g.strikeY - Math.random() * 6 * k;
      p.vx = (Math.random() - 0.5) * 60 * k;
      p.vy = -(140 + Math.random() * 220) * k;
      p.decay = 1.8 + Math.random() * 1.6;
      p.size = (9 + Math.random() * 14) * k;
      p.view.texture = itemAt(
        this.art.flames,
        (power ? 4 : 0) + Math.floor(Math.random() * 4),
      );
      p.view.visible = true;
    }
  }

  sustain(lane: number, frame: HighwayFrame) {
    itemAt(this.lanes, lane).sustaining = true;
    if (!this.particles || frame.phase !== "playing" || frame.waiting) return;
    const dt = Math.min(0.1, (frame.nowMs - this.lastNow) / 1000);
    if (Math.random() < dt * 18)
      this.spawn(lane, 1, 0.6, frame.nowMs, frame.stats.powerActive);
    if (Math.random() < dt * 12)
      this.spawnFlames(lane, 1, frame.nowMs, frame.stats.powerActive);
  }

  draw(f: HighwayFrame, idle: boolean) {
    const g = this.g,
      now = f.nowMs,
      radius = g.halfW * 0.144;
    const strike = idle
      ? 0
      : Math.max(0, 1 - Math.max(0, now - this.strikeAt) / STRIKE_FLASH_MS);
    this.strikeFlash.visible = strike > 0;
    if (strike > 0) {
      this.strikeFlash.position.set(g.cx, g.strikeY);
      this.strikeFlash.setSize(g.halfW * 2.6, radius * (0.9 + 0.5 * strike));
      this.strikeFlash.tint = f.stats.powerActive ? POWER : 0xffffff;
      this.strikeFlash.alpha = 0.55 * strike * strike;
    }
    for (let i = 0; i < 5; i++) {
      const l = itemAt(this.lanes, i),
        x = g.x(1, laneX(i));
      if (l.hitIndex >= 0 && !idle && !this.reducedMotion) {
        const star = f.notes[l.hitIndex]?.starPhrase != null;
        if (this.particles) {
          this.spawn(i, star ? 12 : 7, 0.75, now, f.stats.powerActive);
          this.spawnFlames(i, star ? 7 : 4, now, f.stats.powerActive);
        }
        const ring = itemAt(this.rings, i);
        ring.lane = i;
        ring.born = now;
        ring.view.tint = star ? POWER : itemAt(COLORS, i);
      }
      l.hitIndex = -1;
      const held = !idle && !!f.heldLanes[i];
      const sustaining = held && l.sustaining;
      l.sustaining = false;
      const hitAge = Math.max(0, now - l.hitAt);
      const pressAge = l.pressed ? 0 : Math.max(0, now - l.pressAt);
      l.pressed = false;
      const hitFlash = idle ? 0 : Math.max(0, 1 - hitAge / 100);
      const pressDip = idle ? 0 : Math.max(0, 1 - pressAge / 58);
      const flash = Math.max(
        hitFlash,
        0.55 * pressDip,
        sustaining ? 0.85 : held ? 0.36 : 0,
      );
      l.button.texture = itemAt(
        itemAt(this.art.buttons, i),
        Number(held || pressDip > 0.5) + (hitFlash > 0.56 ? 2 : 0),
      );
      l.button.visible = true;
      l.button.position.set(x, g.strikeY);
      l.key.visible = !idle;
      l.key.position.set(x, g.strikeY + radius * 1.32);
      l.key.scale.set(Math.max(0.52, radius / 54));
      l.key.alpha = held ? 1 : 0.83;
      const compression = this.reducedMotion ? 0 : pressDip * 0.14;
      l.button.scale.set(radius / 48, (radius / 48) * (1 - compression));
      l.glow.visible = flash > 0;
      if (flash > 0) {
        l.glow.position.set(x, g.strikeY);
        l.glow.setSize(radius * 3.4, radius * 2.5);
        l.glow.alpha = flash;
      }
      const miss = idle
        ? 0
        : Math.max(0, 1 - Math.max(0, now - l.missAt) / 160);
      l.miss.visible = miss > 0;
      if (miss > 0) {
        l.miss.position.set(x, g.strikeY + (held ? radius * 0.08 : 0));
        l.miss.setSize(radius * 2.8, radius * 1.7);
        l.miss.tint = l.empty ? 0xff514a : 0xffba70;
        l.miss.alpha = miss;
      }
      const b =
        idle || this.reducedMotion
          ? 0
          : Math.max(sustaining ? 0.74 : 0, 1 - hitAge / 178);
      l.burst.visible = b > 0;
      if (b > 0) {
        const phase = (Math.floor(now / 34) + i * 3) % 8;
        l.burst.texture = itemAt(
          this.art.bursts,
          (f.stats.powerActive ? 8 : 0) + phase,
        );
        l.burst.position.set(x, g.strikeY + radius * 0.28);
        l.burst.setSize(radius * 2.3, radius * (1.45 + 1.35 * b));
        l.burst.alpha = Math.min(0.95, b * 1.35);
      }
    }
    for (let i = 0; i < this.rings.length; i++) {
      const r = itemAt(this.rings, i);
      const life = this.reducedMotion ? 0 : 1 - Math.max(0, now - r.born) / 145;
      r.view.visible = life > 0;
      if (life <= 0) continue;
      const diameter = radius * 2.4 * (1 + (1 - life) * 0.38);
      r.view.setSize(diameter, diameter * 0.55);
      r.view.position.set(g.x(1, laneX(r.lane)), g.strikeY);
      r.view.alpha = life;
    }
    this.layer.visible = !idle;
    this.lastNow = now;
    if (!this.particles) {
      this.cloud.visible = false;
      for (const flame of this.flames) flame.view.visible = false;
      return;
    }
    for (let i = 0; i < this.flames.length; i++) {
      const p = itemAt(this.flames, i);
      if (!p.view.visible) continue;
      const age = Math.max(0, now - p.born) / 1000,
        life = 1 - age * p.decay;
      if (life <= 0) {
        p.view.visible = false;
        continue;
      }
      p.view.position.set(p.x + p.vx * age, p.y + p.vy * age - 60 * age * age);
      p.view.scale.set((p.size * (0.4 + life * 0.8)) / 77);
      p.view.alpha = life;
    }
    let live = 0;
    const particles = this.cloud.particleChildren;
    const previousCount = particles.length;
    for (let i = 0; i < this.sparks.length; i++) {
      const p = itemAt(this.sparks, i);
      if (p.born === -Infinity) continue;
      const age = Math.max(0, now - p.born) / 1000,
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
  }
}
