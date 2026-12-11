import type { Lane } from "@gh/engine";
import type { InputSink } from "./keyboard.ts";

const LANES = [0, 1, 2, 3, 4] as const;
const POWER_BUTTON = 5;

interface GamepadState extends Pick<Gamepad, "connected" | "timestamp"> {
  readonly buttons: readonly Pick<GamepadButton, "pressed">[];
}

export class GamepadAdapter {
  private readonly mapTime: (perfMs: number) => number;
  private readonly onInput: InputSink;
  private readonly pressed = [false, false, false, false, false];
  private index: number | null = null;
  private power = false;

  constructor(mapTime: (perfMs: number) => number, onInput: InputSink) {
    this.mapTime = mapTime;
    this.onInput = onInput;
  }

  poll(gamepads: ArrayLike<GamepadState | null>, now: number): void {
    let pad = this.index === null ? null : gamepads[this.index];
    if (!pad?.connected && this.index !== null) {
      for (const lane of LANES) this.setLane(lane, false, now);
      this.index = null;
      this.power = false;
    }
    if (!pad?.connected) {
      for (let i = 0; i < gamepads.length; i++) {
        const candidate = gamepads[i];
        if (candidate?.connected) {
          pad = candidate;
          this.index = i;
          break;
        }
      }
    }
    if (!pad?.connected) return;
    const timestamp =
      Number.isFinite(pad.timestamp) && pad.timestamp > 0 ? pad.timestamp : now;
    for (const lane of LANES)
      this.setLane(lane, pad.buttons[lane]?.pressed ?? false, timestamp);
    const power = pad.buttons[POWER_BUTTON]?.pressed ?? false;
    if (power && !this.power)
      this.onInput({ kind: "power", t: this.mapTime(timestamp) }, timestamp);
    this.power = power;
  }

  reset(): void {
    this.index = null;
    this.power = false;
    this.pressed.fill(false);
  }

  private setLane(lane: Lane, pressed: boolean, timestamp: number): void {
    if (this.pressed[lane] === pressed) return;
    this.pressed[lane] = pressed;
    this.onInput(
      { kind: pressed ? "down" : "up", lane, t: this.mapTime(timestamp) },
      timestamp,
    );
  }
}
