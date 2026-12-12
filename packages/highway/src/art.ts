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
  function polish(top: number, bottom: number, ...colors: string[]) {
    const gradient = ctx.createLinearGradient(0, top, 0, bottom);
    colors.forEach((value, index) => {
      gradient.addColorStop(index / (colors.length - 1), value);
    });
    return gradient;
  }
  function bezel(height: number, width: number, depth: number) {
    ellipse(height + 10, width + 2, depth + 2, "#0009");
    ellipse(
      height + 5,
      width,
      depth,
      polish(-25, 38, "#070809", "#adb0bd", "#272932", "#11131c", "#666573"),
    );
    ellipse(
      height,
      width,
      depth,
      polish(-26, 30, "#f6fcff", "#757787", "#23242b", "#757883", "#ebedf0"),
    );
    ellipse(height, width - 3, depth - 2, "#09090e");
  }
  function gem(color: number, star: boolean) {
    return paint(() => {
      bezel(4, 49, 26);
      ellipse(1, 44, 23, shade(color, -0.58));
      ellipse(
        -5,
        44,
        23,
        polish(
          -29,
          19,
          shade(color, 0.85),
          css(color),
          shade(color, -0.18),
          shade(color, -0.46),
          css(color),
        ),
      );
      ellipse(
        -8,
        37,
        18,
        polish(-25, 9, shade(color, 0.68), css(color), shade(color, -0.18)),
      );
      ellipse(-10, 26, 12, shade(color, -0.42));
      ellipse(
        -12,
        25,
        11,
        polish(-23, 0, "white", "#f4f4fa", shade(color, 0.5)),
      );
      if (star) {
        // A star-phrase note is the normal note with a blue light in its
        // center and a blue rim; the pulsing halo around it is drawn live.
        const power = css(POWER);
        const core = ctx.createRadialGradient(0, -12, 0, 0, -12, 30);
        core.addColorStop(0, "#ffffff");
        core.addColorStop(0.35, power);
        core.addColorStop(1, `${power}00`);
        ctx.save();
        ctx.shadowColor = power;
        ctx.shadowBlur = 16;
        ellipse(-12, 30, 14, core);
        ctx.restore();
        ctx.save();
        ctx.beginPath();
        ctx.ellipse(0, -5, 44, 23, 0, 0, Math.PI * 2);
        ctx.shadowColor = power;
        ctx.shadowBlur = 12;
        ctx.lineWidth = 3;
        ctx.strokeStyle = power;
        ctx.stroke();
        ctx.restore();
      }
    });
  }
  // The Canvas particle adaptor samples a tinted, cropped canvas at the
  // original frame coordinates. Keep the particle tile at the atlas origin.
  const dot = paint(() => ellipse(0, 77, 77, "#fff"));
  const gems = [...COLORS, 0x4b5563].map((color) => gem(color, false));
  const stars = COLORS.map((color) => gem(color, true));
  // While power is active every note is this one: power blue, lit center.
  const powerGem = gem(POWER, true);
  const buttons = COLORS.map((color) =>
    Array.from({ length: 4 }, (_, state) =>
      paint(() => {
        const held = (state & 1) !== 0;
        const flash = (state & 2) !== 0;
        const press = held ? 4 : -2;
        ctx.shadowColor = css(color);
        ctx.shadowBlur = held ? 17 : 5;
        bezel(3, 55, 30);
        ctx.shadowBlur = 0;
        ellipse(4, 49, 27, shade(color, -0.6));
        ellipse(
          press,
          49,
          27,
          polish(
            -29,
            27,
            shade(color, 0.86),
            css(color),
            shade(color, -0.32),
            css(color),
            shade(color, 0.6),
          ),
        );
        ellipse(press, 41, 21, shade(color, -0.6));
        ellipse(
          press + 1,
          39,
          20,
          polish(-22, 24, "#050505", "#1f2027", "#08090e", shade(color, -0.55)),
        );
        if (held || flash) {
          ellipse(
            press,
            39,
            20,
            polish(
              -21,
              24,
              shade(color, -0.3),
              css(color),
              shade(color, flash ? 0.95 : 0.48),
              css(color),
            ),
          );
        } else {
          ellipse(press + 3, 32, 14, "#0c0d12");
          ellipse(
            press + 3,
            22,
            10,
            polish(-12, 15, "#040508", shade(color, -0.8)),
          );
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = shade(color, -0.4);
          ctx.stroke();
        }
        for (const side of [-1, 1]) {
          ctx.fillStyle = "#0e0e13";
          ctx.fillRect(side * 45 - 5, press - 4, 10, 8);
          ctx.fillStyle = shade(color, 0.48);
          ctx.fillRect(side * 45 - 4, press - 1, 8, 2);
        }
      }),
    ),
  );
  const keys = COLORS.map((color, lane) =>
    paint(() => {
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = `600 24px ${HUD_FONT}`;
      ctx.shadowColor = "#000";
      ctx.shadowBlur = 4;
      ctx.fillStyle = shade(color, 0.74);
      ctx.fillText("ASJKL".charAt(lane), 0, 0);
    }),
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
  const bursts = [false, true].flatMap((power) =>
    Array.from({ length: 8 }, (_, frame) =>
      paint(() => {
        const phase = (frame * Math.PI) / 4;
        const outer = power ? "#117dff" : "#ff3900";
        const inner = power ? "#53f5ff" : "#ffb300";
        const haze = ctx.createRadialGradient(0, 45, 0, 0, 45, 74);
        haze.addColorStop(0, inner);
        haze.addColorStop(0.52, `${outer}70`);
        haze.addColorStop(1, `${outer}00`);
        ellipse(45, 76, 76, haze);
        for (let tongue = -2; tongue <= 2; tongue++) {
          const base = tongue * 18;
          const peak =
            -48 + Math.abs(tongue) * 30 + 20 * Math.sin(phase + tongue * 1.7);
          const curl = 13 * Math.cos(phase + tongue * 2);
          for (const size of [1, 0.68, 0.38]) {
            const tip = 60 - (60 - peak) * size;
            ctx.beginPath();
            ctx.moveTo(base - 22 * size, 63);
            ctx.bezierCurveTo(
              base - 39 * size,
              27,
              base + curl * 2,
              tip + 39,
              base - curl,
              tip,
            );
            ctx.bezierCurveTo(
              base + curl + 17,
              tip + 37,
              base + 16 * size,
              33,
              base + 22 * size,
              63,
            );
            ctx.closePath();
            ctx.fillStyle = polish(
              tip,
              65,
              `${outer}38`,
              size === 1 ? outer : inner,
              size < 0.68 ? "#fff" : inner,
            );
            ctx.fill();
          }
        }
        ellipse(60, 40, 9, "#fffce0");
      }),
    ),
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
  const trails = [false, true].flatMap((held) =>
    COLORS.map((color) =>
      surface(64, 2, (brush) => {
        const gradient = brush.createLinearGradient(0, 0, 64, 0);
        const hue = css(color);
        for (const direction of [-1, 1]) {
          gradient.addColorStop(0.5 + direction * 0.5, `${hue}00`);
          gradient.addColorStop(
            0.5 + direction * 0.29,
            held ? `${hue}92` : `${hue}39`,
          );
          gradient.addColorStop(0.5 + direction * 0.22, hue);
          gradient.addColorStop(
            0.5 + direction * 0.08,
            held ? shade(color, 0.67) : shade(color, 0.15),
          );
        }
        gradient.addColorStop(0.5, held ? "white" : shade(color, 0.45));
        brush.fillStyle = gradient;
        brush.fillRect(0, 0, 64, 2);
      }),
    ),
  );
  const streak = surface(240, 26, (brush) => {
    brush.fillStyle = "#ff382d";
    brush.fill(new Path2D("M2 14L152 0 135 9 238 8 95 25 111 15Z"));
    brush.fill(new Path2D("M15 17L90 15 43 19Z M154 4L219 5 148 7Z"));
  });
  const bolt = surface(34, 50, (brush) => {
    brush.fillStyle = "white";
    brush.fill(new Path2D("M16 1H33L19 19 32 16 3 49 12 26 1 29Z"));
  });
  const energy = surface(48, 4, (brush) => {
    const light = brush.createLinearGradient(0, 0, 48, 0);
    for (const side of [-1, 1]) {
      light.addColorStop(0.5 + side * 0.5, "#009dff00");
      light.addColorStop(0.5 + side * 0.23, "#00baff22");
      light.addColorStop(0.5 + side * 0.15, "#00baff66");
      light.addColorStop(0.5 + side * 0.09, "#15dfff");
      light.addColorStop(0.5 + side * 0.04, "#a4ffff");
    }
    light.addColorStop(0.5, "white");
    brush.fillStyle = light;
    brush.fillRect(0, 0, 48, 4);
  });
  const multipliers = [1, 2, 3, 4, 6, 8].map((multiple) =>
    surface(202, 108, (brush) => {
      brush.translate(101, 54);
      brush.transform(1, -0.05, -0.13, 1, 0, 0);
      const ray = new Path2D(
        "M-88 -12L-48 -11 -65 -36 -33 -28 -32 -44 3 -39 37 -48 32 -29 84 -41 53 -16 94 -16 62 3 80 13 40 14 46 35 6 34 -19 44 -30 32 -74 40 -54 18 -95 19 -56 3Z",
      );
      brush.fillStyle = multiple === 1 ? "#b82820" : "#f42f21";
      brush.fill(ray);
      brush.translate(0, -5);
      brush.scale(0.96, 0.88);
      brush.fillStyle = multiple === 1 ? "#fff6dc" : "#ffce32";
      brush.fill(ray);
      brush.save();
      brush.clip(ray);
      brush.fillStyle = "#8e040330";
      for (let column = -92; column < 92; column += 5) {
        if (Math.abs(column) < 36) continue;
        for (let row = -48; row < 48; row += 5) {
          brush.beginPath();
          brush.arc(
            column,
            row + (column % 2) * 2.5,
            (Math.abs(column) - 36) / 28,
            0,
            Math.PI * 2,
          );
          brush.fill();
        }
      }
      brush.restore();
      brush.fillStyle = "#110b0f";
      brush.textBaseline = "middle";
      brush.textAlign = "center";
      brush.font = "400 62px Anton";
      brush.fillText(String(multiple), -11, 9);
      brush.font = '400 40px "Permanent Marker"';
      brush.fillText("x", 18, 12);
    }),
  );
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
      ctx.translate(x, y);
      ctx.transform(1, -0.09, -0.13, 1, 0, 0);
      ctx.font =
        text === "Rock!" ? '400 128px "Permanent Marker"' : "400 160px Anton";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.strokeStyle = "#110c0e";
      ctx.lineWidth = 16;
      ctx.lineJoin = "round";
      ctx.strokeText(text, 0, 8);
      ctx.fillStyle = "#ed2c20";
      ctx.fillText(text, 0, 12);
      ctx.fillStyle = text === "Rock!" ? "#ffce32" : "#fff9e9";
      ctx.fillText(text, 0, 2);
    }),
  );
  return {
    gems,
    powerGem,
    keys,
    trails,
    stars,
    buttons,
    glow,
    dot,
    ring,
    bursts,
    flames,
    streak,
    bolt,
    energy,
    multipliers,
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
