import {
  CanvasTextMetrics,
  Container,
  type DestroyOptions,
  Rectangle,
  Sprite,
  Text,
  Texture,
} from "pixi.js";
import { itemAt } from "./layout.ts";
import { HighwayUnsupportedError } from "./renderer.ts";

export const HUD_FONT = "Oswald, Inter, system-ui, sans-serif";
export const ROCK_FONT = '"Metal Mania", Oswald, serif';

// A changing BitmapText rebuilds its internal Graphics and glyph layout. Bake
// the eleven numeric glyphs once, then only move sprites and swap atlas frames.
export function numericAtlas(size: number, weight: string) {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new HighwayUnsupportedError();
  const resolution = 2,
    cell = size * 2,
    chars = "0123456789.";
  canvas.width = cell * chars.length * resolution;
  canvas.height = cell * resolution;
  ctx.scale(resolution, resolution);
  ctx.font = `${weight} ${size}px ${HUD_FONT}`;
  // Distance from the cell middle down to the alphabetic baseline, so text
  // drawn beside the digits can share their baseline.
  ctx.textBaseline = "alphabetic";
  const ascent = ctx.measureText("0").fontBoundingBoxAscent;
  ctx.textBaseline = "middle";
  const baseline = ascent - ctx.measureText("0").fontBoundingBoxAscent;
  ctx.fillStyle = "white";
  const atlas = Texture.from(canvas);
  atlas.source.resolution = resolution;
  const glyphs = Array.from(chars, (char, i) => {
    ctx.fillText(char, i * cell + 1, cell / 2);
    const advance = ctx.measureText(char).width;
    const texture = new Texture({
      source: atlas.source,
      frame: new Rectangle(i * cell, 0, Math.ceil(advance) + 2, cell),
    });
    return { advance, texture };
  });
  return {
    glyphs,
    baseline,
    destroy() {
      for (const glyph of glyphs) glyph.texture.destroy();
      atlas.destroy(true);
    },
  };
}

export class Counter extends Container {
  private readonly digits: Sprite[] = [];
  private readonly separators: Sprite[] = [];
  private readonly prefix: Text;
  private readonly suffix: Text;
  private readonly atlas;
  private readonly grouped: boolean;
  private readonly align: "center" | "left" | "right";
  private readonly ownsAtlas: boolean;
  private value = -1;

  constructor(
    size: number,
    weight: "600" | "700" | "800",
    prefix = "",
    suffix = "",
    grouped = false,
    align: "center" | "left" | "right" = "center",
    atlas?: ReturnType<typeof numericAtlas>,
  ) {
    super();
    this.grouped = grouped;
    this.align = align;
    this.ownsAtlas = !atlas;
    this.atlas = atlas ?? numericAtlas(size, weight);
    const style = {
      fontFamily: HUD_FONT,
      fontWeight: weight,
      fontSize: size,
      fill: 0xffffff,
    };
    this.prefix = this.addChild(new Text({ text: prefix, style }));
    this.suffix = this.addChild(new Text({ text: suffix, style }));
    this.prefix.anchor.y = this.suffix.anchor.y = 0.5;
    // Text is centred on its ascent+descent box; move its baseline onto the
    // atlas glyphs' baseline (tall fonts like Oswald otherwise drift apart).
    const font = CanvasTextMetrics.measureFont(
      `${weight} ${size}px ${HUD_FONT}`,
    );
    this.prefix.y = this.suffix.y =
      this.atlas.baseline - (font.ascent - font.descent) / 2;
    this.prefix.visible = !!prefix;
    this.suffix.visible = !!suffix;
    const make = (index: number) => {
      const sprite = this.addChild(
        new Sprite(itemAt(this.atlas.glyphs, index).texture),
      );
      sprite.anchor.y = 0.5;
      sprite.visible = false;
      return sprite;
    };
    for (let i = 0; i < 16; i++) {
      this.digits.push(make(0));
      if (grouped && i % 3 === 2) this.separators.push(make(10));
    }
  }
  setValue(value: number) {
    value = Math.round(value);
    if (value === this.value) return;
    this.value = value;
    let left = 0,
      used = 0,
      points = 0,
      n = Math.max(0, value);
    do {
      const digit = itemAt(this.digits, used++),
        glyph = itemAt(this.atlas.glyphs, n % 10);
      digit.visible = true;
      digit.texture = glyph.texture;
      left -= glyph.advance;
      digit.x = left - 1;
      n = Math.floor(n / 10);
      if (this.grouped && used % 3 === 0 && n > 0) {
        const dot = itemAt(this.separators, points++);
        dot.visible = true;
        left -= itemAt(this.atlas.glyphs, 10).advance;
        dot.x = left - 1;
      }
    } while (n > 0 && used < this.digits.length);
    for (let i = used; i < this.digits.length; i++)
      itemAt(this.digits, i).visible = false;
    for (let i = points; i < this.separators.length; i++)
      itemAt(this.separators, i).visible = false;
    this.prefix.x = left - (this.prefix.visible ? this.prefix.width : 0);
    this.pivot.x =
      this.align === "center"
        ? (this.prefix.x + (this.suffix.visible ? this.suffix.width : 0)) / 2
        : this.align === "left"
          ? this.prefix.x
          : 0;
  }

  override destroy(options?: DestroyOptions) {
    super.destroy(options);
    if (this.ownsAtlas) this.atlas.destroy();
  }
}
