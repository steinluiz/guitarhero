import type { Input, Lane } from "@gh/engine";

const KEY_TO_LANE: Readonly<Record<string, Lane>> = {
  KeyA: 0,
  KeyS: 1,
  KeyJ: 2,
  KeyK: 3,
  KeyL: 4,
  Digit1: 0,
  Digit2: 1,
  Digit3: 2,
  Digit4: 3,
  Digit5: 4,
};

export type InputSink = (input: Input, timestamp: number) => void;

/** Native controls keep their own key activation and editing behavior. */
function isEditing(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null;
  return !!(
    element?.isContentEditable || element?.closest?.("input, select, textarea")
  );
}
export function isKeyboardControl(target: EventTarget | null): boolean {
  return (
    isEditing(target) ||
    !!(target as Element | null)?.closest?.("button, a[href]")
  );
}

export class KeyboardAdapter {
  private readonly mapTime: (perfMs: number) => number;
  private readonly onInput: InputSink;
  private readonly pressed = new Set<string>();
  private readonly counts = [0, 0, 0, 0, 0];
  private target: EventTarget | null = null;

  constructor(mapTime: (perfMs: number) => number, onInput: InputSink) {
    this.mapTime = mapTime;
    this.onInput = onInput;
  }

  attach(target: EventTarget): void {
    this.detach();
    this.target = target;
    target.addEventListener("keydown", this.down);
    target.addEventListener("keyup", this.up);
    target.addEventListener("blur", this.blur);
  }

  detach(): void {
    this.target?.removeEventListener("keydown", this.down);
    this.target?.removeEventListener("keyup", this.up);
    this.target?.removeEventListener("blur", this.blur);
    this.target = null;
    this.reset();
  }

  reset(): void {
    this.pressed.clear();
    this.counts.fill(0);
  }

  private readonly down = (event: Event): void =>
    this.handle(event as KeyboardEvent, "down");
  private readonly up = (event: Event): void =>
    this.handle(event as KeyboardEvent, "up");

  private readonly blur = (event: Event): void => {
    for (const code of this.pressed) {
      const lane = KEY_TO_LANE[code];
      if (lane === undefined || !this.counts[lane]) continue;
      this.counts[lane] = 0;
      this.onInput(
        { kind: "up", lane, t: this.mapTime(event.timeStamp) },
        event.timeStamp,
      );
    }
    this.reset();
  };

  private handle(event: KeyboardEvent, kind: "down" | "up"): void {
    const slider = (event.target as Element | null)?.matches?.(
      'input[type="range"]',
    );
    if (kind === "down" && !slider && isEditing(event.target)) return;
    if (event.code === "Space") {
      if (kind === "down" && (slider || !isKeyboardControl(event.target))) {
        event.preventDefault();
        if (!event.repeat)
          this.onInput(
            { kind: "power", t: this.mapTime(event.timeStamp) },
            event.timeStamp,
          );
      }
      return;
    }
    const lane = KEY_TO_LANE[event.code];
    if (lane === undefined) return;
    const count = this.counts[lane] ?? 0;
    if (kind === "down") {
      event.preventDefault();
      if (event.repeat || this.pressed.has(event.code)) return;
      this.pressed.add(event.code);
      this.counts[lane] = count + 1;
      if (count > 0) return;
    } else {
      if (!this.pressed.delete(event.code)) return;
      this.counts[lane] = count - 1;
      if (count > 1) return;
    }
    this.onInput(
      { kind, lane, t: this.mapTime(event.timeStamp) },
      event.timeStamp,
    );
  }
}
