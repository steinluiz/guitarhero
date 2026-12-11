import { Sprite, Texture } from "pixi.js";
import { depthScale, laneX, type Projection } from "./layout.ts";
import { HighwayUnsupportedError } from "./renderer.ts";

// Wood grain streaks of the fretboard: fixed lane positions (-1..1), seeded once.
const WOOD_GRAIN = (() => {
  let seed = 7;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  return Array.from({ length: 46 }, () => ({
    x: rnd() * 2 - 1,
    a: 0.05 + rnd() * 0.12,
    w: 0.5 + rnd() * 2.5,
    light: rnd() < 0.3,
  }));
})();

// Rasterize the two track states at backing-store resolution on resize. The
// browser supplies the same edge coverage and shadow as legacy Canvas 2D.
export class Track extends Sprite {
  private normal = Texture.EMPTY;
  private powered = Texture.EMPTY;

  resize(w: number, h: number, dpr: number, g: Projection) {
    const far = depthScale(1),
      near = depthScale(-0.12);
    const top = g.y(far),
      bottom = g.y(near);
    const paint = (active: boolean) => {
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new HighwayUnsupportedError();
      ctx.scale(canvas.width / w, canvas.height / h);
      const line = (x: number) => {
        ctx.beginPath();
        ctx.moveTo(g.x(far, x), top);
        ctx.lineTo(g.x(near, x), bottom);
      };
      const outline = () => {
        ctx.beginPath();
        ctx.moveTo(g.x(far, -1), top);
        ctx.lineTo(g.x(far, 1), top);
        ctx.lineTo(g.x(near, 1), bottom);
        ctx.lineTo(g.x(near, -1), bottom);
        ctx.closePath();
      };

      // Guitar neck: dark rosewood fading into the horizon.
      const wood = ctx.createLinearGradient(0, top, 0, bottom);
      wood.addColorStop(0, "rgba(24,12,8,0)");
      wood.addColorStop(0.22, "rgba(40,21,13,0.94)");
      wood.addColorStop(1, "rgba(70,38,22,0.98)");
      ctx.fillStyle = wood;
      outline();
      ctx.fill();

      ctx.save();
      outline();
      ctx.clip();
      for (const v of WOOD_GRAIN) {
        ctx.strokeStyle = v.light
          ? `rgba(255,190,140,${v.a * 0.35})`
          : `rgba(0,0,0,${v.a * 1.6})`;
        ctx.lineWidth = v.w;
        line(v.x);
        ctx.stroke();
      }
      // Stage light hitting the neck near the player.
      const glow = ctx.createRadialGradient(
        g.cx,
        g.strikeY,
        0,
        g.cx,
        g.strikeY,
        g.halfW * 1.4,
      );
      glow.addColorStop(
        0,
        active ? "rgba(103,232,249,0.2)" : "rgba(249,115,22,0.18)",
      );
      glow.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();

      // Subtle lane dividers.
      ctx.lineWidth = 1;
      ctx.strokeStyle = "rgba(0,0,0,0.35)";
      for (let i = 1; i < 5; i++) {
        line(-1 + i * 0.4);
        ctx.stroke();
      }

      // Strings: one per lane, thicker towards the right.
      for (let lane = 0; lane < 5; lane++) {
        const string = ctx.createLinearGradient(0, top, 0, bottom);
        string.addColorStop(0, "rgba(212,212,216,0)");
        string.addColorStop(1, `rgba(228,228,231,${0.25 + lane * 0.05})`);
        ctx.strokeStyle = string;
        ctx.lineWidth = 1 + lane * 0.35;
        line(laneX(lane));
        ctx.stroke();
      }

      // Chrome rails on the edges (blue embers while power is active).
      for (const side of [-1, 1]) {
        ctx.save();
        const rail = ctx.createLinearGradient(0, top, 0, bottom);
        if (active) {
          rail.addColorStop(0, "rgba(103,232,249,0)");
          rail.addColorStop(1, "#67e8f9");
          ctx.shadowColor = "#67e8f9";
          ctx.shadowBlur = 18;
        } else {
          rail.addColorStop(0, "rgba(228,228,231,0)");
          rail.addColorStop(0.6, "rgba(161,161,170,0.8)");
          rail.addColorStop(1, "#f4f4f5");
          ctx.shadowColor = "rgba(249,115,22,0.6)";
          ctx.shadowBlur = 10;
        }
        ctx.strokeStyle = rail;
        ctx.lineWidth = 4;
        line(side);
        ctx.stroke();
        ctx.restore();
      }
      return Texture.from(canvas);
    };
    this.release();
    this.normal = paint(false);
    this.powered = paint(true);
    this.texture = this.normal;
    this.setSize(w, h);
  }

  setPower(active: boolean) {
    this.texture = active ? this.powered : this.normal;
  }

  release() {
    this.texture = Texture.EMPTY;
    if (this.normal !== Texture.EMPTY) this.normal.destroy(true);
    if (this.powered !== Texture.EMPTY) this.powered.destroy(true);
    this.normal = this.powered = Texture.EMPTY;
  }
}
