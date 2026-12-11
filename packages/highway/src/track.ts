import { Sprite, Texture } from "pixi.js";
import { depthScale, type Projection } from "./layout.ts";
import { HighwayUnsupportedError } from "./renderer.ts";

// Rasterize the two rail states at backing-store resolution on resize. The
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
      const gradient = ctx.createLinearGradient(0, top, 0, bottom);
      gradient.addColorStop(0, "rgba(20,20,32,0)");
      gradient.addColorStop(0.25, "rgba(24,24,40,0.9)");
      gradient.addColorStop(1, "rgba(30,30,52,0.98)");
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.moveTo(g.x(far, -1), top);
      ctx.lineTo(g.x(far, 1), top);
      ctx.lineTo(g.x(near, 1), bottom);
      ctx.lineTo(g.x(near, -1), bottom);
      ctx.fill();
      for (let i = 0; i <= 5; i++) {
        const x = -1 + 0.4 * i,
          edge = i === 0 || i === 5;
        ctx.save();
        ctx.lineWidth = active && edge ? 3 : 1;
        ctx.strokeStyle =
          active && edge
            ? "#67e8f9"
            : edge
              ? "rgba(255,255,255,.35)"
              : "rgba(255,255,255,.08)";
        if (active && edge) {
          ctx.shadowColor = "#67e8f9";
          ctx.shadowBlur = 18;
        }
        ctx.beginPath();
        ctx.moveTo(g.x(far, x), top);
        ctx.lineTo(g.x(near, x), bottom);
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
