import {
  CanvasSource,
  Container,
  Graphics,
  Rectangle,
  Sprite,
  Text,
  Texture,
} from "pixi.js";
import { Counter, HUD_FONT, numericAtlas, ROCK_FONT } from "./counter.ts";
import { itemAt, lowerBound, POWER, type Projection } from "./layout.ts";
import { HighwayUnsupportedError } from "./renderer.ts";
import type { HighwayFrame } from "./types.ts";

function canvas2d(width: number, height: number, resolution = 2) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(width * resolution);
  canvas.height = Math.ceil(height * resolution);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new HighwayUnsupportedError();
  ctx.scale(resolution, resolution);
  return { canvas, ctx };
}
// The resolution must be on the source before the texture is created, or the
// frame keeps the backing-store size and the sprite renders at 2x.
function texture(canvas: HTMLCanvasElement, resolution = 2) {
  return new Texture({
    source: new CanvasSource({ resource: canvas, resolution }),
  });
}
// Countdown in Metal Mania with a fire gradient and an orange glow, baked
// once at the largest size and scaled down while it pulses.
const COUNTDOWN_SIZE = 150;
function countdownTexture(text: string) {
  const w = 640,
    h = 320;
  const { canvas, ctx } = canvas2d(w, h);
  const fire = ctx.createLinearGradient(0, h / 2 - 70, 0, h / 2 + 70);
  fire.addColorStop(0, "#fef08a");
  fire.addColorStop(0.5, "#f97316");
  fire.addColorStop(1, "#b91c1c");
  ctx.fillStyle = fire;
  ctx.shadowColor = "#f97316";
  ctx.shadowBlur = 40;
  ctx.font = `400 ${COUNTDOWN_SIZE}px ${ROCK_FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, w / 2, h / 2);
  return texture(canvas);
}

const percents = Array.from({ length: 101 }, (_, i) => `${i}%`);
const multiples = ["", "1x", "2x", "3x", "4x", "", "6x", "", "8x"];
const colors = [POWER, 0xe5e7eb, 0xfacc15, 0x22c55e, 0xa855f7];
function setText(label: Text, value: string) {
  if (label.text !== value) label.text = value;
}
function label(
  group: Container,
  text: string,
  x: number,
  y: number,
  size: number,
  weight: "400" | "500" | "600" | "700" | "800" = "600",
  anchor = 0.5,
  font = HUD_FONT,
) {
  const value = group.addChild(
    new Text({
      text,
      style: {
        fontFamily: font,
        fontSize: size,
        fontWeight: weight,
        fill: 0xffffff,
      },
    }),
  );
  value.anchor.set(anchor, 0.5);
  value.position.set(x, y);
  return value;
}
function rect(
  group: Container,
  x: number,
  y: number,
  w: number,
  h: number,
  tint: number,
  alpha = 1,
) {
  const r = group.addChild(new Sprite(Texture.WHITE));
  r.position.set(x, y);
  r.setSize(w, h);
  r.tint = tint;
  r.alpha = alpha;
  return r;
}
// Brushed-metal box like the page panels. The returned border lights up in
// the power colour, with a soft glow, while power is active.
function panel(group: Container, w: number) {
  const { canvas, ctx } = canvas2d(w + 4, 204);
  ctx.translate(2, 2);
  ctx.beginPath();
  ctx.roundRect(0, 0, w, 200, 6);
  const bg = ctx.createLinearGradient(0, 0, 0, 200);
  bg.addColorStop(0, "rgba(30,28,30,0.92)");
  bg.addColorStop(1, "rgba(10,9,10,0.92)");
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#52525b";
  ctx.stroke();
  const box = group.addChild(new Sprite(texture(canvas)));
  box.position.set(-2, -2);
  return group.addChild(
    new Graphics()
      .roundRect(-3, -3, w + 6, 206, 8)
      .stroke({ width: 6, color: POWER, alpha: 0.25 })
      .roundRect(0, 0, w, 200, 6)
      .stroke({ width: 2, color: POWER }),
  );
}
function placePanel(
  panel: Container,
  g: Projection,
  width: number,
  left: boolean,
) {
  const edge = g.x(1, left ? -1 : 1);
  const room = left ? edge - 40 : g.cx * 2 - edge - 40;
  const scale = Math.max(0.55, Math.min(1, room / width));
  panel.scale.set(scale);
  panel.position.set(
    left
      ? Math.max(12, edge - 28 - width * scale)
      : Math.min(g.cx * 2 - 12 - width * scale, edge + 28),
    g.strikeY - 190 * scale,
  );
}
export class Hud {
  // Particle and gem visibility changes must not rebuild the HUD draw list.
  readonly layer = new Container({ isRenderGroup: true });
  private readonly play = this.layer.addChild(new Container());
  private readonly scorePanel = this.play.addChild(new Container());
  private readonly powerPanel = this.play.addChild(new Container());
  private readonly scoreBorder = panel(this.scorePanel, 190);
  private readonly powerBorder = panel(this.powerPanel, 150);
  private readonly score = this.scorePanel.addChild(
    new Counter(30, "700", "", "", true),
  );

  // Soft halo around the multiplier ring once the multiplier is above 1x.
  private readonly ringGlow = this.scorePanel.addChild(
    new Graphics()
      .circle(95, 100, 38)
      .stroke({ width: 14, color: 0xffffff, alpha: 0.12 })
      .circle(95, 100, 38)
      .stroke({ width: 8, color: 0xffffff, alpha: 0.2 }),
  );
  private readonly outline = this.scorePanel.addChild(
    new Graphics()
      .circle(95, 100, 38)
      .fill({ color: 0, alpha: 0.45 })
      .stroke({ width: 4, color: 0xffffff }),
  );
  private readonly mult = label(
    this.scorePanel,
    "1x",
    95,
    102,
    40,
    "400",
    0.5,
    ROCK_FONT,
  );
  private readonly dots = Array.from({ length: 10 }, (_, i) =>
    this.scorePanel.addChild(
      new Graphics().circle(95 + (i - 4.5) * 15, 162, 4.5).fill(0xffffff),
    ),
  );
  private readonly combo = this.scorePanel.addChild(
    new Counter(12, "600", "COMBO "),
  );
  private readonly meter;
  private readonly power = label(this.powerPanel, "", 75, 178, 12, "700");
  private readonly track = rect(this.play, 0, 0, 1, 3, 0xffffff, 0.08);
  // Fire gradient across the full width; the frame crops it to the progress.
  private readonly progressTexture = (() => {
    const { canvas, ctx } = canvas2d(256, 1, 1);
    const g = ctx.createLinearGradient(0, 0, 256, 0);
    g.addColorStop(0, "#b91c1c");
    g.addColorStop(1, "#fbbf24");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 1);
    const source = texture(canvas, 1).source;
    return new Texture({ source, frame: new Rectangle(0, 0, 256, 1) });
  })();
  private readonly progress = this.play.addChild(
    new Sprite(this.progressTexture),
  );
  private readonly record = this.layer.addChild(new Container());
  private readonly count = this.record.addChild(
    new Counter(18, "700", "GRAVANDO · ", " notas", false, "left"),
  );
  private readonly info = label(this.layer, "", 0, 0, 13);
  private readonly boardAtlas = numericAtlas(13, "600");
  private readonly board = Array.from({ length: 8 }, (_, i) => {
    const row = this.layer.addChild(new Container());
    const name = label(row, "", 0, 75 + i * 42, 14, "600", 1);
    const score = row.addChild(
      new Counter(13, "600", "", "", true, "right", this.boardAtlas),
    );
    score.y = 92 + i * 42;
    score.alpha = 0.5;
    return { row, name, score, lastName: "", status: "" };
  });
  private readonly digits = ["Rock!", "1", "2", "3"].map(countdownTexture);
  private readonly countdown;
  private readonly waiting;
  private readonly ad;
  private readonly retry;

  private section = "";
  private offset: number | null = null;
  private width = 1;
  constructor() {
    this.layer.once("destroyed", () => {
      this.boardAtlas.destroy();
      for (const digit of this.digits) digit.destroy(true);
      this.progressTexture.destroy(true);
    });
    this.combo.alpha = 0.55;
    this.score.tint = 0xfde68a;
    this.score.position.set(95, 30);
    this.combo.position.set(95, 184);
    this.count.position.set(44, 36);
    label(this.powerPanel, "PODER", 75, 20, 12, "700").alpha = 0.7;
    this.meter = Array.from({ length: 4 }, (_, i) => {
      const y = 128 - 30 * i;
      this.powerPanel.addChild(
        new Graphics()
          .roundRect(57, y, 36, 26, 4)
          .fill({ color: 0xffffff, alpha: 0.07 }),
      );
      const fill = this.powerPanel.addChild(
        new Graphics().roundRect(0, -26, 36, 26, 4).fill(POWER),
      );
      fill.position.set(57, y + 26);
      return fill;
    });
    rect(this.powerPanel, 49, 95, 52, 2, 0xffffff, 0.6);
    this.record.addChild(new Graphics().circle(28, 36, 7).fill(0xef4444));
    label(
      this.record,
      "Aperte as teclas no ritmo da guitarra. Segure para nota longa. Esc para terminar.",
      20,
      61,
      13,
      "500",
      0,
    ).alpha = 0.6;
    this.info.alpha = 0.45;
    this.countdown = this.layer.addChild(new Sprite(itemAt(this.digits, 3)));
    this.countdown.anchor.set(0.5);
    this.waiting = label(this.layer, "", 0, 0, 18);
    this.waiting.alpha = 0.85;
    this.ad = label(
      this.layer,
      "(se aparecer um anúncio, a contagem começa depois dele)",
      0,
      0,
      13,
      "500",
    );
    this.ad.alpha = 0.5;
    this.retry = label(
      this.layer,
      "Travou? Clique na pista para iniciar o vídeo.",
      0,
      0,
      14,
    );
    this.retry.tint = 0xfb923c;
  }
  resize(w: number, h: number, g: Projection) {
    this.width = w;
    placePanel(this.scorePanel, g, 190, true);
    placePanel(this.powerPanel, g, 150, false);
    this.info.position.set(w / 2, h - 17);
    this.countdown.position.set(w / 2, h * 0.42);
    this.waiting.position.set(w / 2, h * 0.45 - 6);
    this.ad.position.set(w / 2, h * 0.45 + 19);
    this.retry.position.set(w / 2, h * 0.45 + 49);
    for (const entry of this.board) entry.row.x = w - 20;
    this.track.width = w;
  }
  draw(f: HighwayFrame, flash: number) {
    const s = f.stats;
    this.play.visible = f.mode === "play";
    this.record.visible = !this.play.visible;
    if (this.play.visible) {
      const progress = Math.max(0, Math.min(1, f.progress));
      this.progress.visible = progress > 0;
      if (progress > 0) {
        const crop = Math.max(1, Math.round(256 * progress));
        if (this.progressTexture.frame.width !== crop) {
          this.progressTexture.frame.width = crop;
          this.progressTexture.update();
        }
        this.progress.setSize(this.width * progress, 3);
      }
      this.score.setValue(s.score);
      const color = colors[s.multiplier] ?? POWER;
      setText(this.mult, multiples[s.multiplier] ?? "");
      this.mult.tint = this.outline.tint = this.ringGlow.tint = color;
      this.ringGlow.visible = s.multiplier > 1;
      this.combo.setValue(s.combo);
      for (let i = 0; i < 10; i++) {
        const lit = s.combo >= 30 || i < s.combo % 10;
        const dot = itemAt(this.dots, i);
        dot.tint = lit ? color : 0xffffff;
        dot.alpha = lit ? 1 : 0.12;
      }
      this.scoreBorder.visible = s.powerActive;
      this.powerBorder.alpha = Math.max(Number(s.powerActive), flash);
      for (let i = 0; i < 4; i++)
        itemAt(this.meter, i).scale.y = Math.max(
          0,
          Math.min(1, s.power * 4 - i),
        );
      const ready = !s.powerActive && s.power >= 0.5;
      setText(
        this.power,
        s.powerActive
          ? "ATIVO · 2x"
          : ready
            ? "ESPAÇO p/ usar"
            : itemAt(
                percents,
                Math.max(0, Math.min(100, Math.round(s.power * 100))),
              ),
      );
      this.power.tint = s.powerActive || ready ? POWER : 0xffffff;
      this.power.alpha = s.powerActive
        ? 1
        : ready
          ? 0.6 + 0.4 * Math.sin(f.nowMs / 150)
          : 0.4;
    } else this.count.setValue(f.recordedCount);
    let index = lowerBound(f.sections, f.songTimeMs);
    while (index < f.sections.length && f.sections[index]?.t === f.songTimeMs)
      index++;
    const section = f.sections[index - 1]?.name ?? "";
    if (this.section !== section || this.offset !== f.offsetLabelMs) {
      this.section = section;
      this.offset = f.offsetLabelMs;
      this.info.text =
        this.offset === null
          ? section
          : `${section}${section ? " · " : ""}offset ${Math.round(this.offset)} ms`;
    }
    for (let i = 0; i < this.board.length; i++) {
      const row = itemAt(this.board, i),
        entry = f.scoreboard?.[i];
      row.row.visible = !!entry;
      if (!entry) continue;
      const status = entry.quit ? " (saiu)" : entry.finished ? " ✓" : "";
      if (
        row.lastName !== entry.name ||
        row.status !== status ||
        !row.name.text
      ) {
        row.lastName = entry.name;
        row.status = status;
        row.name.text = `${i + 1}. ${entry.name}${status}`;
      }
      const weight = entry.you ? "700" : "500";
      if (row.name.style.fontWeight !== weight)
        row.name.style.fontWeight = weight;
      row.name.tint = entry.you ? 0xfb923c : 0xffffff;
      row.name.alpha = entry.you ? 1 : 0.75;
      row.score.setValue(entry.score);
    }
    const ready =
      f.phase === "ready" ||
      (f.phase === "countdown" && f.countdownRemainingMs > 3000);
    const loading =
      !ready &&
      f.phase !== "countdown" &&
      (f.phase === "loading" || (f.waiting === true && f.phase !== "starting"));
    this.waiting.visible = ready || loading;
    if (this.waiting.visible)
      setText(
        this.waiting,
        ready ? "Esperando os outros jogadores…" : "Carregando o vídeo…",
      );
    this.ad.visible = loading;
    this.retry.visible = f.phase === "loading" && f.loadingElapsedMs > 6000;
    this.countdown.visible = f.phase === "countdown" && !ready;
    if (this.countdown.visible) {
      const seconds = Math.max(0, f.countdownRemainingMs) / 1000,
        frac = seconds % 1;
      this.countdown.texture = itemAt(
        this.digits,
        seconds <= 0 ? 0 : seconds > 2 ? 3 : seconds > 1 ? 2 : 1,
      );
      this.countdown.scale.set((100 + 50 * frac) / COUNTDOWN_SIZE);
      this.countdown.alpha = 0.35 + 0.65 * frac;
    }
  }
}
