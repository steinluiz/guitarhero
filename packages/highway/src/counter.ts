import { BitmapText, Container } from "pixi.js";

// Lay out decimal glyphs directly so a scoring sustain never formats a new
// string or asks Pixi to shape a different line of text each animation frame.
export class Counter extends Container {
  private readonly digits: BitmapText[] = [];
  private readonly separators: BitmapText[] = [];
  private readonly prefix: BitmapText;
  private readonly suffix: BitmapText;
  private readonly grouped: boolean;
  private readonly centered: boolean;
  private value = -1;
  constructor(
    size: number,
    weight: "600" | "700" | "800",
    prefix = "",
    suffix = "",
    grouped = false,
    centered = true,
  ) {
    super();
    this.grouped = grouped;
    this.centered = centered;
    const style = {
      fontFamily: ["Inter", "system-ui", "sans-serif"],
      fontSize: size,
      fontWeight: weight,
      fill: 0xffffff,
    };
    const make = (text: string) => {
      const glyph = this.addChild(new BitmapText({ text, style }));
      glyph.anchor.set(0, 0.5);
      return glyph;
    };
    this.prefix = make(prefix);
    this.suffix = make(suffix);
    for (let i = 0; i < 16; i++) {
      const glyph = make("0");
      glyph.visible = false;
      this.digits.push(glyph);
      if (grouped && i % 3 === 2) {
        const dot = make(".");
        dot.visible = false;
        this.separators.push(dot);
      }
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
      const digit = this.digits[used]!;
      digit.visible = true;
      digit.text = "0123456789"[n % 10]!;
      left -= digit.width;
      digit.x = left;
      used++;
      n = Math.floor(n / 10);
      if (this.grouped && used % 3 === 0 && n > 0) {
        const dot = this.separators[points++]!;
        dot.visible = true;
        left -= dot.width;
        dot.x = left;
      }
    } while (n > 0 && used < this.digits.length);
    for (let i = used; i < this.digits.length; i++)
      this.digits[i]!.visible = false;
    for (let i = points; i < this.separators.length; i++)
      this.separators[i]!.visible = false;
    this.prefix.x = left - this.prefix.width;
    this.pivot.x = this.centered
      ? (this.prefix.x + this.suffix.width) / 2
      : this.prefix.x;
  }
}
