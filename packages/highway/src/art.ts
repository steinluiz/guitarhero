import { CanvasSource, Rectangle, Texture } from "pixi.js";
import { HUD_FONT } from "./counter.ts";
import { COLORS, POWER } from "./layout.ts";
import { HighwayUnsupportedError } from "./renderer.ts";

const css = (color: number) => `#${color.toString(16).padStart(6, "0")}`;
const shade = (color: number, amount: number) => {
  const values = [16, 8, 0].map((shift) => {
    const c = (color >> shift) & 255;
    return Math.round(amount < 0 ? c * (1 + amount) : c + (255 - c) * amount);
  });
  return `rgb(${values.join(",")})`;
};
type Brush = CanvasRenderingContext2D;

// One canvas upload. Padding around each frame keeps adjacent colors out of
// the minification footprint. All subsequent draws sample this atlas.
export function makeArt() {
  const canvas = document.createElement("canvas");
  const tile = 160;
  canvas.width = tile * 8;
  canvas.height = tile * 8;
  const context = canvas.getContext("2d");
  if (!context) throw new HighwayUnsupportedError();
  const ctx: Brush = context;
  const atlas = Texture.from(canvas);
  const frames: Texture[] = [];
  function paint(draw: (ctx: Brush) => void) {
    const i = frames.length;
    const x = (i % 8) * tile;
    const y = Math.floor(i / 8) * tile;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x + 1, y + 1, tile - 2, tile - 2);
    ctx.clip();
    ctx.translate(x + 80, y + 80);
    draw(ctx);
    ctx.restore();
    const tex = new Texture({
      source: atlas.source,
      frame:
        i === 0
          ? new Rectangle(0, 0, tile, tile)
          : new Rectangle(x + 1, y + 1, 158, 158),
    });
    frames.push(tex);
    return tex;
  }

  function ellipse(
    y: number,
    rx: number,
    ry: number,
    fill: string | CanvasGradient,
  ) {
    ctx.beginPath();
    ctx.ellipse(0, y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
  }
  function gem(color: number, star: boolean) {
    return paint(() => {
      ellipse(14.4, 49, 24, "rgba(0,0,0,.4)");
      ellipse(7.7, 48, 25, shade(color, star ? -0.35 : -0.5));
      const gradient = ctx.createLinearGradient(0, -24, 0, 24);
      gradient.addColorStop(0, star ? "#fff" : shade(color, 0.35));
      gradient.addColorStop(1, star ? "#a5f3fc" : shade(color, -0.05));
      ellipse(0, 48, 25, gradient);
      ctx.strokeStyle = star ? css(color) : "rgba(255,255,255,.45)";
      ctx.lineWidth = star ? 7.7 : 2.9;
      ctx.stroke();
      if (star) {
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const a = (i * Math.PI) / 4;
          const radius = i % 2 ? 6.55 : 29.76;
          ctx.lineTo(Math.cos(a) * radius, Math.sin(a) * radius * 0.62);
        }
        ctx.closePath();
        ctx.fillStyle = "#fff";
        ctx.shadowColor = css(POWER);
        ctx.shadowBlur = 12;
        ctx.fill();
      } else {
        ellipse(-1, 16.3, 8.2, "rgba(255,255,255,.9)");
        ctx.strokeStyle = shade(color, -0.4);
        ctx.lineWidth = 2.4;
        ctx.stroke();
      }
    });
  }
  // The Canvas particle adaptor samples a tinted, cropped canvas at the
  // original frame coordinates. Keep the particle tile at the atlas origin.
  const dot = paint(() => ellipse(0, 77, 77, "#fff"));
  const gems = [...COLORS, 0x4b5563].map((color) => gem(color, false));
  const stars = COLORS.map((color) => gem(color, true));
  const buttons = COLORS.map((color, lane) =>
    Array.from({ length: 4 }, (_, state) =>
      paint(() => {
        const held = (state & 1) !== 0;
        const flash = (state & 2) !== 0;
        const press = held ? 3.84 : 0;
        const chrome = ctx.createLinearGradient(0, -33.6, 0, 38.4);
        chrome.addColorStop(0, "#fafafa");
        chrome.addColorStop(0.45, "#71717a");
        chrome.addColorStop(0.55, "#3f3f46");
        chrome.addColorStop(1, "#d4d4d8");
        ellipse(4.8, 54.72, 31.68, chrome);
        ellipse(6.72, 48, 26.4, shade(color, -0.55));
        ellipse(press, 48, 26.4, css(color));
        const gradient = ctx.createRadialGradient(0, press, 0, 0, press, 34.56);
        gradient.addColorStop(
          0,
          flash ? "#fff" : held ? shade(color, 0.45) : "#1e1e2c",
        );
        gradient.addColorStop(
          1,
          flash ? shade(color, 0.5) : held ? shade(color, -0.1) : "#08080e",
        );
        ellipse(press, 34.56, 19.2, gradient);
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.font = `700 20px ${HUD_FONT}`;
        ctx.fillStyle =
          held || flash ? "rgba(10,10,18,.8)" : "rgba(255,255,255,.55)";
        ctx.fillText("ASJKL".charAt(lane), 0, press + 1);
      }),
    ),
  );
  const glow = paint(() => {
    const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, 78);
    grad.addColorStop(0, "#fff");
    grad.addColorStop(0.4, "rgba(255,255,255,.52)");
    grad.addColorStop(0.75, "rgba(255,255,255,.12)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    ellipse(0, 78, 78, grad);
  });
  const ring = paint(() => {
    ctx.beginPath();
    ctx.arc(0, 0, 73, 0, 2 * Math.PI);
    ctx.lineWidth = 8;
    ctx.strokeStyle = "#fff";
    ctx.stroke();
  });
  const bursts = [0xf97316, POWER].map((color) =>
    paint(() => {
      const grad = ctx.createLinearGradient(0, 79, 0, -79);
      grad.addColorStop(0, `${css(color)}bf`);
      grad.addColorStop(0.3, "rgba(255,255,255,.35)");
      grad.addColorStop(1, `${css(color)}00`);
      ctx.beginPath();
      ctx.moveTo(-79, 79);
      ctx.lineTo(-24, -79);
      ctx.lineTo(24, -79);
      ctx.lineTo(79, 79);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();
    }),
  );
  const flames = [
    0xfde047,
    0xfb923c,
    0xf97316,
    0xef4444,
    0xecfeff,
    0xa5f3fc,
    POWER,
    0x3b82f6,
  ].map((color) =>
    paint(() => {
      const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, 77);
      grad.addColorStop(0, "rgba(255,247,237,.5)");
      grad.addColorStop(0.35, `${css(color)}99`);
      grad.addColorStop(1, `${css(color)}00`);
      ellipse(0, 53.9, 77, grad);
    }),
  );
  // HUD artwork uses its natural aspect ratio instead of square atlas cells.
  const surfaces: Texture[] = [];
  function surface(w: number, h: number, draw: (ctx: Brush) => void) {
    const canvas = document.createElement("canvas");
    canvas.width = w * 2;
    canvas.height = h * 2;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new HighwayUnsupportedError();
    ctx.scale(2, 2);
    draw(ctx);
    const texture = new Texture({
      source: new CanvasSource({ resource: canvas, resolution: 2 }),
    });
    surfaces.push(texture);
    return texture;
  }
  function panel(w: number) {
    return surface(w + 2, 202, (ctx) => {
      const grad = ctx.createLinearGradient(0, 1, 0, 201);
      grad.addColorStop(0, "rgba(30,28,30,.92)");
      grad.addColorStop(1, "rgba(10,9,10,.92)");
      ctx.beginPath();
      ctx.roundRect(1, 1, w, 200, 6);
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#52525b";
      ctx.stroke();
    });
  }
  const scorePanel = panel(190);
  const powerPanel = panel(150);
  const progress = surface(256, 3, (ctx) => {
    const grad = ctx.createLinearGradient(0, 0, 256, 0);
    grad.addColorStop(0, "#b91c1c");
    grad.addColorStop(1, "#fbbf24");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 3);
  });
  const countdown = ["Rock!", "1", "2", "3"].map((text) =>
    surface(text === "Rock!" ? 480 : 200, 240, (ctx) => {
      const x = ctx.canvas.width / 4,
        y = 120;
      const grad = ctx.createLinearGradient(0, y - 70, 0, y + 70);
      grad.addColorStop(0, "#fef08a");
      grad.addColorStop(0.5, "#f97316");
      grad.addColorStop(1, "#b91c1c");
      ctx.font = '400 140px "Metal Mania", Oswald, serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.shadowColor = "#f97316";
      ctx.shadowBlur = 80;
      ctx.fillStyle = grad;
      ctx.fillText(text, x, y);
    }),
  );
  return {
    gems,
    stars,
    buttons,
    glow,
    dot,
    ring,
    bursts,
    flames,
    scorePanel,
    powerPanel,
    progress,
    countdown,
    destroy() {
      for (const texture of frames) texture.destroy();
      atlas.destroy(true);
      for (const texture of surfaces) texture.destroy(true);
    },
  };
}
export type Art = ReturnType<typeof makeArt>;
