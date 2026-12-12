import type { Input, Lane } from "@gh/engine";
import {
  actionFor,
  DEFAULT_BINDINGS,
  type KeyBindings,
  laneFor,
} from "./bindings.ts";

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
  private readonly bindings: () => KeyBindings;
  /** Held keys and the lane each one pressed, so a rebind can't strand one. */
  private readonly pressed = new Map<string, Lane>();
  private readonly counts = [0, 0, 0, 0, 0];
  private target: EventTarget | null = null;

  constructor(
    mapTime: (perfMs: number) => number,
    onInput: InputSink,
    bindings: () => KeyBindings = () => DEFAULT_BINDINGS,
  ) {
    this.mapTime = mapTime;
    this.onInput = onInput;
    this.bindings = bindings;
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
    for (const lane of new Set(this.pressed.values())) {
      if (!this.counts[lane]) continue;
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
    const bindings = this.bindings();
    if (actionFor(bindings, event.code) === "power") {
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
    let lane: Lane | undefined;
    if (kind === "down") {
      lane = laneFor(bindings, event.code);
      if (lane === undefined) return;
      event.preventDefault();
      if (event.repeat || this.pressed.has(event.code)) return;
      this.pressed.set(event.code, lane);
      const count = this.counts[lane] ?? 0;
      this.counts[lane] = count + 1;
      if (count > 0) return;
    } else {
      lane = this.pressed.get(event.code);
      if (lane === undefined) return;
      this.pressed.delete(event.code);
      const count = this.counts[lane] ?? 0;
      this.counts[lane] = count - 1;
      if (count > 1) return;
    }
    this.onInput(
      { kind, lane, t: this.mapTime(event.timeStamp) },
      event.timeStamp,
    );
  }
}
