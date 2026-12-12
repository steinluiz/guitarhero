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
        ? `rgba(220,215,223,${alpha * 0.17})`
        : `rgba(0,0,0,${alpha * 1.6})`;
    return { x, width, color };
  });
})();

// Rasterize the two rail states at backing-store resolution on resize. The
// browser supplies the same edge coverage and shadow as legacy Canvas 2D.
export class Track extends Sprite {
  private normal = Texture.EMPTY;
  private powered = Texture.EMPTY;
  private readonly backdrop: CanvasRenderingContext2D | null;

  constructor(canvas?: HTMLCanvasElement) {
    super();
    this.backdrop = canvas?.getContext("2d") ?? null;
    this.visible = !this.backdrop;
  }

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
      gradient.addColorStop(0, "rgba(6,5,11,0)");
      gradient.addColorStop(0.16, "rgba(9,8,13,0.98)");
      gradient.addColorStop(0.62, "#141318");
      gradient.addColorStop(1, "#050508");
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
        active ? "rgba(103,232,249,.23)" : "rgba(176,159,192,.1)",
      );
      glow.addColorStop(1, "transparent");
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
      ctx.fillStyle = "#050506";
      ctx.fillRect(g.cx - g.halfW, g.strikeY - 5, g.halfW * 2, 11);
      ctx.fillStyle = active ? "#67e8f9" : "#d8d2c7";
      ctx.fillRect(g.cx - g.halfW, g.strikeY - 1, g.halfW * 2, 2);
      for (let i = 1; i < 5; i++) line(-1 + 0.4 * i, 1, "rgba(0,0,0,.35)");
      for (let lane = 0; lane < 5; lane++) {
        const string = ctx.createLinearGradient(0, top, 0, bottom);
        string.addColorStop(0, "rgba(212,212,216,0)");
        string.addColorStop(1, `rgba(228,228,231,${0.21 + lane * 0.02})`);
        line(laneX(lane), 1 + lane * 0.35, string);
      }
      const chrome = ctx.createLinearGradient(0, top, 0, bottom);
      chrome.addColorStop(
        0,
        active ? "rgba(103,232,249,0)" : "rgba(228,228,231,0)",
      );
      if (!active) chrome.addColorStop(0.6, "rgba(161,161,170,.8)");
      chrome.addColorStop(1, active ? "#67e8f9" : "#f4f4f5");
      for (const side of [-1, 1]) {
        line(side * 1.024, 14, "#09080b");
        line(side * 1.026, 10, chrome);
        line(side * 1.026, 7, "#28242a");
        ctx.shadowColor = active ? "#67e8f9" : "#f02623";
        ctx.shadowBlur = (active ? 18 : 7) * dpr;
        line(side * 1.026, active ? 4 : 2, active ? "#a3faff" : "#e3422f");
        ctx.shadowBlur = 0;
        line(side * 0.997, 1.5, chrome);
      }
      return Texture.from(canvas);
    };
    this.release();
    this.normal = paint(false);
    this.powered = paint(true);
    this.setPower(false);
    this.setSize(w, h);
  }

  setPower(active: boolean) {
    const texture = active ? this.powered : this.normal;
    if (this.texture === texture) return;
    this.texture = texture;
    if (this.backdrop) {
      const source = texture.source.resource as HTMLCanvasElement;
      const { canvas } = this.backdrop;
      if (canvas.width !== source.width) canvas.width = source.width;
      if (canvas.height !== source.height) canvas.height = source.height;
      this.backdrop.globalCompositeOperation = "copy";
      this.backdrop.drawImage(source, 0, 0);
    }
  }

  release() {
    this.texture = Texture.EMPTY;
    if (this.normal !== Texture.EMPTY) this.normal.destroy(true);
    if (this.powered !== Texture.EMPTY) this.powered.destroy(true);
    this.normal = this.powered = Texture.EMPTY;
  }
}
