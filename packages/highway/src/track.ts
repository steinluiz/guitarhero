import { Sprite, Texture } from "pixi.js";
import { depthScale, laneX, type Projection } from "./layout.ts";
import { HighwayUnsupportedError } from "./renderer.ts";

const grain = (() => {
  let seed = 7;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  return Array.from({ length: 46 }, () => {
    const x = random() * 2 - 1;
    const alpha = 0.05 + random() * 0.12;
    const width = 0.5 + random() * 2.5;
    const color =
      random() < 0.3
        ? `rgba(255,190,140,${alpha * 0.35})`
        : `rgba(0,0,0,${alpha * 1.6})`;
    return { x, width, color };
  });
})();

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
      gradient.addColorStop(0, "rgba(24,12,8,0)");
      gradient.addColorStop(0.22, "rgba(40,21,13,0.94)");
      gradient.addColorStop(1, "rgba(70,38,22,0.98)");
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.moveTo(g.x(far, -1), top);
      ctx.lineTo(g.x(far, 1), top);
      ctx.lineTo(g.x(near, 1), bottom);
      ctx.lineTo(g.x(near, -1), bottom);
      ctx.fill();
      ctx.save();
      ctx.clip();
      const line = (
        x: number,
        width: number,
        color: string | CanvasGradient,
      ) => {
        ctx.lineWidth = width;
        ctx.strokeStyle = color;
        ctx.beginPath();
        ctx.moveTo(g.x(far, x), top);
        ctx.lineTo(g.x(near, x), bottom);
        ctx.stroke();
      };
      for (const vein of grain) line(vein.x, vein.width, vein.color);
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
        active ? "rgba(103,232,249,.2)" : "rgba(249,115,22,.18)",
      );
      glow.addColorStop(1, "transparent");
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
      for (let i = 1; i < 5; i++) line(-1 + 0.4 * i, 1, "rgba(0,0,0,.35)");
      for (let lane = 0; lane < 5; lane++) {
        const string = ctx.createLinearGradient(0, top, 0, bottom);
        string.addColorStop(0, "rgba(212,212,216,0)");
        string.addColorStop(1, `rgba(228,228,231,${0.25 + lane * 0.05})`);
        line(laneX(lane), 1 + lane * 0.35, string);
      }
      const chrome = ctx.createLinearGradient(0, top, 0, bottom);
      chrome.addColorStop(
        0,
        active ? "rgba(103,232,249,0)" : "rgba(228,228,231,0)",
      );
      if (!active) chrome.addColorStop(0.6, "rgba(161,161,170,.8)");
      chrome.addColorStop(1, active ? "#67e8f9" : "#f4f4f5");
      ctx.shadowColor = active ? "#67e8f9" : "rgba(249,115,22,.6)";
      ctx.shadowBlur = (active ? 18 : 10) * dpr;
      line(-1, 4, chrome);
      line(1, 4, chrome);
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
