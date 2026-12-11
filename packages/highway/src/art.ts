import { Rectangle, Texture } from "pixi.js";
import { COLORS, depthScale, POWER } from "./layout.ts";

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
  const ctx = canvas.getContext("2d")!;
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
      frame: new Rectangle(x + 1, y + 1, 158, 158),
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
  const gems = [...COLORS, 0x4b5563].map((color) => gem(color, false));
  const stars = COLORS.map((color) => gem(color, true));
  const buttons = COLORS.map((color, lane) =>
    Array.from({ length: 4 }, (_, state) =>
      paint(() => {
        const held = (state & 1) !== 0;
        const flash = (state & 2) !== 0;
        const press = held ? 3.84 : 0;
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
        ctx.font = "700 20px Inter, system-ui, sans-serif";
        ctx.fillStyle =
          held || flash ? "rgba(10,10,18,.8)" : "rgba(255,255,255,.55)";
        ctx.fillText("ASJKL"[lane]!, 0, press + 1);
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
  const dot = paint(() => ellipse(0, 77, 77, "#fff"));
  const ring = paint(() => {
    ctx.beginPath();
    ctx.arc(0, 0, 73, 0, 2 * Math.PI);
    ctx.lineWidth = 8;
    ctx.strokeStyle = "#fff";
    ctx.stroke();
  });
  const bursts = [...COLORS, POWER].map((color) =>
    paint(() => {
      const grad = ctx.createLinearGradient(0, 79, 0, -79);
      grad.addColorStop(0, css(color) + "bf");
      grad.addColorStop(0.3, "rgba(255,255,255,.35)");
      grad.addColorStop(1, css(color) + "00");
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
  // A perspective-correct mesh maps V in depth, while the original color
  // stops are linear in screen Y. Bake that conversion into the texture.
  const surface = paint(() => {
    for (let i = 0; i < 158; i++) {
      const s = depthScale(1 - (1.12 * i) / 157);
      const f = (s - depthScale(1)) / (depthScale(-0.12) - depthScale(1));
      const a = Math.min(1, f * 4),
        b = Math.max(0, (f - 0.25) / 0.75);
      ctx.fillStyle = `rgba(${20 + 4 * a + 6 * b},${20 + 4 * a + 6 * b},${32 + 8 * a + 12 * b},${0.9 * a + 0.08 * b})`;
      ctx.fillRect(-79, i - 79, 158, 1);
    }
  });
  return {
    gems,
    stars,
    buttons,
    glow,
    dot,
    ring,
    bursts,
    surface,
    destroy() {
      for (const texture of frames) texture.destroy();
      atlas.destroy(true);
    },
  };
}
export type Art = ReturnType<typeof makeArt>;
