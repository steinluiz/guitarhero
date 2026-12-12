import {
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
/** Digit-group separators baked after the ten digits, in atlas order. */
const SEPARATORS = ".,\u00a0";

// A changing BitmapText rebuilds its internal Graphics and glyph layout. Bake
// the numeric glyphs once, then only move sprites and swap atlas frames.
export function numericAtlas(size: number, weight: string, family = HUD_FONT) {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new HighwayUnsupportedError();
  const resolution = 2,
    cell = size * 2,
    chars = "0123456789.,\u00a0";
  canvas.width = cell * chars.length * resolution;
  canvas.height = cell * resolution;
  ctx.scale(resolution, resolution);
  ctx.font = `${weight} ${size}px ${family}`;
  ctx.textBaseline = "middle";
  const metrics = ctx.measureText("0");
  const baseline =
    (cell +
      metrics.actualBoundingBoxAscent -
      metrics.actualBoundingBoxDescent) /
    2;
  ctx.fillStyle = "white";
  const atlas = Texture.from(canvas);
  atlas.source.resolution = resolution;
  const glyphs = Array.from(chars, (char, i) => {
    ctx.fillText(char, i * cell + 1, baseline);
    const advance = ctx.measureText(char).width;
    const texture = new Texture({
      source: atlas.source,
      frame: new Rectangle(i * cell, 0, Math.ceil(advance) + 2, cell),
    });
    return { advance, texture };
  });
  return {
    glyphs,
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
  /** Atlas index of the digit-group separator: 10 is ".", 11 ",", 12 a no-break space. */
  private separator = 10;

  constructor(
    size: number,
    weight: "400" | "600" | "700" | "800",
    prefix = "",
    suffix = "",
    grouped = false,
    align: "center" | "left" | "right" = "center",
    atlas?: ReturnType<typeof numericAtlas>,
    fontFamily = HUD_FONT,
  ) {
    super();
    this.grouped = grouped;
    this.align = align;
    this.ownsAtlas = !atlas;
    this.atlas = atlas ?? numericAtlas(size, weight, fontFamily);
    const style = {
      fontFamily,
      fontWeight: weight,
      fontSize: size,
      fill: 0xffffff,
    };
    this.prefix = this.addChild(
      new Text({ text: prefix, style, resolution: 2 }),
    );
    this.suffix = this.addChild(
      new Text({ text: suffix, style, resolution: 2 }),
    );
    this.prefix.anchor.y = this.suffix.anchor.y = 0.5;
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
  setSeparator(separator: "." | "," | "\u00a0") {
    const index = SEPARATORS.indexOf(separator) + 10;
    if (index === this.separator) return;
    this.separator = index;
    const texture = itemAt(this.atlas.glyphs, index).texture;
    for (const sprite of this.separators) sprite.texture = texture;
    this.relayout();
  }
  setAffixes(prefix: string, suffix: string) {
    if (this.prefix.text === prefix && this.suffix.text === suffix) return;
    this.prefix.text = prefix;
    this.suffix.text = suffix;
    this.prefix.visible = !!prefix;
    this.suffix.visible = !!suffix;
    this.relayout();
  }
  /** Lay the counter out again, for new words or a new separator. */
  private relayout() {
    const value = this.value;
    this.value = -1;
    this.setValue(Math.max(0, value));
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
        left -= itemAt(this.atlas.glyphs, this.separator).advance;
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
