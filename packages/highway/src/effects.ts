import type { EngineEvent } from "@gh/engine";
import { Container, Particle, ParticleContainer, Sprite } from "pixi.js";
import type { Art } from "./art.ts";
import { feedbackConfig as config } from "./feedback-config.ts";
import { COLORS, itemAt, laneX, type Projection } from "./layout.ts";
import type { HighwayFrame } from "./types.ts";

function sprite(group: Container, texture: Sprite["texture"]) {
  const view = group.addChild(new Sprite(texture));
  view.anchor.set(0.5);
  view.visible = false;
  return view;
}

// The densest tier begins at 14/s. Older samples beyond this buffer cannot
// affect that tier. Soften expiry over the last 200 ms of the rolling second.
class HitWindow {
  private times = new Float64Array(24).fill(-Infinity);
  private cursor = 0;
  add(now: number) {
    this.times[this.cursor++ % this.times.length] = now;
  }
  rate(now: number) {
    let count = 0;
    for (const t of this.times)
      count += Math.max(0, Math.min(1, (1000 - now + t) / 200));
    return count;
  }
}

function decay(age: number, duration: number) {
  const remaining = Math.max(0, 1 - age / Math.max(1, duration));
  return remaining * remaining;
}

function densityValue(
  rate: number,
  [sparse, medium, fast, dense]: readonly [number, number, number, number],
) {
  // Crossfade across each tier boundary.
  return (
    sparse +
    (medium - sparse) * Math.max(0, Math.min(1, (rate - 4) / 2)) +
    (fast - medium) * Math.max(0, Math.min(1, (rate - 8) / 2)) +
    (dense - fast) * Math.max(0, Math.min(1, (rate - 12) / 2))
  );
}

export class Effects {
  readonly layer = new Container();
  readonly buttons = new Container();
  private chart: HighwayFrame["notes"] | undefined;
  private readonly globalHits = new HitWindow();
  private readonly lanes;
  private readonly sparks;
  private readonly cloud;
  private cursor = 0;
  private chordSize = 0;
  powerAt = -Infinity;
  reducedMotion = false;

  private readonly art: Art;
  private readonly g: Projection;
  constructor(art: Art, g: Projection) {
    this.art = art;
    this.g = g;
    this.lanes = COLORS.map((color, lane) => {
      const button = sprite(this.buttons, itemAt(itemAt(art.buttons, lane), 0));
      const glow = sprite(this.buttons, art.glow);
      glow.tint = color;
      const core = sprite(this.buttons, art.dot);
      core.tint = 0xfff8ea;
      return {
        button,
        glow,
        core,
        hits: new HitWindow(),
        pending: -1,
        note: undefined as HighwayFrame["notes"][number] | undefined,
        hitAt: -Infinity,
        missAt: -Infinity,
        releaseAt: -Infinity,
        interruptedAt: -Infinity,
        completedAt: -Infinity,
        nextFeed: 0,
        held: false,
        duration: 140,
        strength: 1,
        fraction: 0,
      };
    });
    this.cloud = this.layer.addChild(
      new ParticleContainer({
        texture: art.dot,
        dynamicProperties: { position: true, vertex: true, color: true },
      }),
    );
    this.sparks = Array.from({ length: 48 }, () => ({
      view: new Particle({ texture: art.dot, anchorX: 0.5, anchorY: 0.5 }),
      lane: 0,
      born: -Infinity,
      dx: 0,
      dy: 0,
      size: 0,
      life: 1,
      alpha: 0,
      inward: false,
    }));
  }

  press(lane: number, now: number) {
    itemAt(this.lanes, lane).releaseAt = now;
  }

  push(events: readonly EngineEvent[], now: number) {
    for (const e of events) {
      if (e.type === "hit") {
        const l = itemAt(this.lanes, e.lane);
        if (l.pending < 0) this.chordSize++;
        l.pending = e.noteIndex;
        l.hits.add(now);
        this.globalHits.add(now);
      } else if (e.type === "miss" || e.type === "overstrum")
        itemAt(this.lanes, e.lane).missAt = now;
      else if (e.type === "phraseComplete" || e.type === "powerActivated")
        this.powerAt = now;
    }
  }

  private spawn(
    lane: number,
    now: number,
    count: number,
    alpha: number,
    inward = false,
  ) {
    for (let i = 0; i < Math.min(count, this.sparks.length); i++) {
      const p = itemAt(this.sparks, this.cursor++ % this.sparks.length);
      p.lane = lane;
      p.born = now;
      p.life = Math.max(
        1,
        config.particleLifetime * (0.75 + 0.5 * Math.random()),
      );
      p.inward = inward;
      const side = this.cursor % 2 ? 1 : -1;
      p.dx = side * (0.35 + 0.55 * Math.random()) * config.particleVelocity;
      p.dy = (0.15 + 0.55 * Math.random()) * config.particleVelocity;
      if (inward) {
        p.dx *= 0.22;
        p.dy *= -1;
      }
      p.size = 0.045 + 0.035 * Math.random();
      p.alpha = alpha;
      p.view.tint = i === 1 ? 0xfff4de : itemAt(COLORS, lane);
    }
  }

  draw(f: HighwayFrame, idle: boolean) {
    if (this.chart !== f.notes) {
      this.chart = f.notes;
      for (const lane of this.lanes) {
        lane.interruptedAt = -Infinity;
        lane.note = undefined;
        lane.hitAt = lane.completedAt = -Infinity;
      }
      for (const p of this.sparks) p.born = -Infinity;
      // Multiplayer restore rebuilds the note objects without replaying hit FX.
      for (const note of f.notes)
        if (note.held) itemAt(this.lanes, note.lane).note = note;
    }
    const now = f.nowMs,
      radius = this.g.halfW * 0.13;
    const decorate = !idle && config.decorativeEffects && !this.reducedMotion;
    const globalRate =
      this.chordSize && config.adaptiveDensity ? this.globalHits.rate(now) : 0;
    for (let lane = 0; lane < this.lanes.length; lane++) {
      const l = itemAt(this.lanes, lane),
        x = this.g.x(1, laneX(lane));
      const held = !idle && !!f.heldLanes[lane];
      if (!held && l.held) l.releaseAt = now;
      l.held = held;
      if (l.pending >= 0) {
        const note = f.notes[l.pending];
        l.note = note && note.len > 0 ? note : undefined;
        l.pending = -1;
        l.hitAt = now;
        l.nextFeed = now + 120;
        const rate = config.adaptiveDensity
          ? Math.max(globalRate, l.hits.rate(now) * 1.25)
          : 0;
        const chord = Math.sqrt(this.chordSize);
        l.strength = densityValue(rate, config.densityStrength) / chord;
        l.duration =
          (config.glowDuration * densityValue(rate, config.densityGlowMs)) /
          140;
        const budget =
          (config.particleCount * densityValue(rate, config.densityParticles)) /
          (5 * chord);
        l.fraction += Math.max(0, budget);
        const count = Math.floor(l.fraction);
        l.fraction -= count;
        if (decorate) this.spawn(lane, now, count, l.strength);
      }
      if (l.note && !l.note.held) {
        if (l.note.sustainCompleted) l.completedAt = now;
        else l.interruptedAt = now;
        l.note = undefined;
      }
      const channel = !!l.note?.held && !idle;
      if (
        channel &&
        decorate &&
        f.phase === "playing" &&
        !f.waiting &&
        now >= l.nextFeed
      ) {
        this.spawn(lane, now, 1, config.sustainIntensity, true);
        l.nextFeed = now + config.sustainParticleInterval;
      }
      const press = idle
        ? 0
        : held
          ? 1
          : decay(Math.max(0, now - l.releaseAt), config.receptorRebound);
      const age = Math.max(0, now - l.hitAt);
      const impulse =
        idle || this.reducedMotion
          ? 0
          : config.impulseDepth * decay(age, config.impulseDuration);
      const y = this.g.strikeY + radius * config.pressTravel * press;
      l.button.visible = true;
      l.button.position.set(x, y);
      l.button.scale.set(
        radius / 48,
        (radius / 48) * (1 - config.receptorCompression * press - impulse),
      );
      l.button.texture = itemAt(itemAt(this.art.buttons, lane), Number(held));
      l.button.alpha = idle
        ? 1
        : 1 - 0.34 * decay(now - l.missAt, config.missDuration);
      const attack = decay(age, config.impactDuration);
      const release = decay(now - l.completedAt, config.releaseDuration);
      l.core.visible = !idle && (attack > 0 || release > 0);
      if (l.core.visible) {
        l.core.position.set(x, y - radius * 0.14);
        l.core.setSize(
          radius * (0.14 + 0.52 * attack),
          radius * (0.07 + 0.12 * attack),
        );
        l.core.alpha = Math.min(
          1,
          Math.max(attack * config.impactIntensity, release * 0.55),
        );
      }
      const glow = decay(age, l.duration);
      const feed = channel
        ? 1
        : decay(now - l.interruptedAt, config.interruptionDuration);
      l.glow.visible = decorate && (glow > 0 || feed > 0 || release > 0);
      if (l.glow.visible) {
        const size = radius * 2.35 * config.glowRadius * (1.25 - 0.4 * glow);
        l.glow.position.set(x, y);
        l.glow.setSize(size, size * 0.59);
        l.glow.alpha = Math.min(
          0.75,
          Math.max(
            glow * config.glowIntensity * l.strength,
            feed * config.sustainIntensity * 0.55,
            release * 0.42,
          ),
        );
      }
    }
    this.chordSize = 0;
    let live = 0;
    const particles = this.cloud.particleChildren,
      previous = particles.length;
    for (const p of this.sparks) {
      if (p.born === -Infinity) continue;
      const t = (now - p.born) / p.life;
      if (!decorate || t >= 1) {
        p.born = -Infinity;
        continue;
      }
      particles[live++] = p.view;
      const travel = p.inward ? 1 - t : 0.38 + t;
      p.view.x = this.g.x(1, laneX(p.lane)) + radius * p.dx * travel;
      p.view.y = this.g.strikeY + radius * p.dy * travel;
      p.view.scaleX = (radius * p.size * (1 - 0.65 * t)) / 77;
      p.view.scaleY = p.view.scaleX * 0.68;
      p.view.alpha = p.alpha * (1 - t * t);
    }
    particles.length = live;
    if (live > previous) this.cloud.update();
    this.cloud.visible = live > 0;
  }
}
