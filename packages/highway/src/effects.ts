import type { EngineEvent } from "@gh/engine";
import { Container, Particle, ParticleContainer, Sprite } from "pixi.js";
import type { Art } from "./art.ts";
import { COLORS, itemAt, laneX, POWER, type Projection } from "./layout.ts";
import type { HighwayFrame } from "./types.ts";

const SHAKE_MS = 180;
const SHAKE_AMPLITUDE = 0.012;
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
type Hit = Extract<EngineEvent, { noteIndex: number }>;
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
  private nextRing = 0;
  private pending = 0;
  private readonly hits = Array.from({ length: 400 }, () => ({
    event: null as Hit | null,
    now: 0,
  }));
  private lastNow = 0;
  private readonly strikeFlash: Sprite;
  private punchAt = -Infinity;
  private punchForce = 0;
  private strikeAt = -Infinity;
  powerAt = -Infinity;
  phraseAt = -Infinity;
  phraseIndex = -1;
  overstrumAt = -Infinity;

  constructor(art: Art, g: Projection) {
    this.art = art;
    this.g = g;
    this.strikeFlash = sprite(this.buttons, art.glow);
    this.strikeFlash.blendMode = "add";
    this.lanes = COLORS.map((color, i) => {
      const glow = sprite(this.buttons, art.glow);
      glow.blendMode = "add";
      glow.tint = color;
      const button = sprite(this.buttons, itemAt(itemAt(art.buttons, i), 0));
      const miss = sprite(this.buttons, art.dot);
      miss.tint = 0x7f1d1d;
      const burst = sprite(this.layer, itemAt(art.bursts, 0));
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
    this.flames = Array.from({ length: 256 }, () => {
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
  }

  press(lane: number, now: number) {
    const state = this.lanes[lane];
    if (state) state.pressAt = now;
  }
  push(events: readonly EngineEvent[], now: number) {
    for (const e of events) {
      if (e.type === "miss") itemAt(this.lanes, e.lane).missAt = now;
      else if (e.type === "overstrum") {
        itemAt(this.lanes, e.lane).missAt = now;
        this.overstrumAt = now;
      } else if (e.type === "hit") {
        itemAt(this.lanes, e.lane).hitAt = now;
        // Notes of one chord land together and punch harder than a single.
        this.punchForce =
          this.punchAt === now ? Math.min(1, this.punchForce + 0.25) : 0.6;
        this.punchAt = now;
        this.strikeAt = now;
        const slot = itemAt(this.hits, this.pending++ % this.hits.length);
        slot.event = e;
        slot.now = now;
      } else if (e.type === "phraseComplete") {
        this.powerAt = now;
        this.phraseAt = now;
        this.phraseIndex = e.phraseIndex;
      } else if (e.type === "powerActivated") this.powerAt = now;
    }
  }

  /** A short, small sideways wobble of the neck after an empty press. */
  shake(now: number, idle: boolean): number {
    const age = now - this.overstrumAt;
    if (idle || age < 0 || age >= SHAKE_MS) return 0;
    const decay = 1 - age / SHAKE_MS;
    return (
      this.g.halfW * SHAKE_AMPLITUDE * decay * decay * Math.sin(age * 0.09)
    );
  }

  /** Neck scale around the strike line for the latest hit, 1 at rest. */
  punch(now: number, idle: boolean, strength = 1): number {
    const age = now - this.punchAt;
    if (idle || age < 0 || age >= PUNCH_MS || !(strength > 0)) return 1;
    const decay = 1 - age / PUNCH_MS;
    return 1 + PUNCH_SCALE * strength * this.punchForce * decay * decay;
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
    if (frame.phase !== "playing") return;
    const dt = Math.min(0.1, (frame.nowMs - this.lastNow) / 1000);
    if (Math.random() < dt * 40)
      this.spawn(lane, 1, 0.6, frame.nowMs, frame.stats.powerActive);
    if (Math.random() < dt * 30)
      this.spawnFlames(lane, 1, frame.nowMs, frame.stats.powerActive);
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
      this.spawnFlames(e.lane, star ? 22 : 14, hit.now, f.stats.powerActive);
      const ring = itemAt(this.rings, this.nextRing++ % this.rings.length);
      ring.lane = e.lane;
      ring.born = hit.now;
      ring.view.tint = star ? POWER : COLORS[e.lane];
      hit.event = null;
    }
    this.pending = 0;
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
      const held = !idle && !!f.heldLanes[i];
      const hitAge = Math.max(0, now - l.hitAt);
      const pressAge = Math.max(0, now - l.pressAt);
      const hitFlash = idle ? 0 : Math.max(0, 1 - hitAge / 180);
      const pressFlash = idle ? 0 : Math.max(0, 0.45 - pressAge / 220);
      const flash = Math.max(hitFlash, pressFlash);
      const hitKick = idle ? 0 : Math.max(0, 1 - hitAge / 85);
      const pressDip = idle ? 0 : Math.max(0, 1 - pressAge / 70);
      l.button.texture = itemAt(
        itemAt(this.art.buttons, i),
        Number(held) + (hitFlash > 0.62 ? 2 : 0),
      );
      l.button.visible = true;
      l.button.position.set(x, g.strikeY);
      const scalePulse =
        hitKick > 0 ? 1 + 0.14 * hitKick * hitKick : 1 - 0.04 * pressDip;
      l.button.scale.set((radius / 48) * scalePulse);
      l.glow.visible = flash > 0;
      if (flash > 0) {
        l.glow.position.set(x, g.strikeY);
        l.glow.setSize(
          radius * (3.6 + 0.9 * hitKick),
          radius * (2.7 + 0.7 * hitKick),
        );
        l.glow.alpha = flash;
      }
      const miss = idle
        ? 0
        : Math.max(0, 1 - Math.max(0, now - l.missAt) * 0.004);
      l.miss.visible = miss > 0;
      if (miss > 0) {
        l.miss.position.set(x, g.strikeY + (held ? radius * 0.08 : 0));
        l.miss.setSize(radius * 1.44, radius * 0.8);
        l.miss.alpha = miss * 0.7;
      }
      const b = idle ? 0 : Math.max(0, 1 - hitAge / 130);
      l.burst.visible = b > 0;
      if (b > 0) {
        l.burst.texture = itemAt(this.art.bursts, f.stats.powerActive ? 1 : 0);
        l.burst.position.set(x, g.strikeY);
        l.burst.setSize(g.halfW * 0.16, g.halfW * 0.9 * (0.6 + 0.4 * b));
        l.burst.alpha = b;
      }
    }
    for (let i = 0; i < this.rings.length; i++) {
      const r = itemAt(this.rings, i);
      const life = 1 - Math.max(0, now - r.born) * 0.0032;
      r.view.visible = life > 0;
      if (life <= 0) continue;
      const diameter = radius * 2 * (1 + (1 - life) * 1.3);
      r.view.setSize(diameter, diameter * 0.55);
      r.view.position.set(g.x(1, laneX(r.lane)), g.strikeY);
      r.view.alpha = life;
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
    this.layer.visible = !idle;
    this.lastNow = now;
  }
}
