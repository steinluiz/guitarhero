import { expect, test } from "bun:test";
import type { Input } from "@gh/engine";
import { SongClock } from "../game/song-clock.ts";
import { KeyboardAdapter } from "./keyboard.ts";

function keyEvent(
  type: string,
  code: string,
  timeStamp: number,
  repeat = false,
): Event {
  const event = new Event(type, { cancelable: true });
  Object.defineProperties(event, {
    code: { value: code },
    timeStamp: { value: timeStamp },
    repeat: { value: repeat },
  });
  return event;
}

test("blur releases shared lanes once and accepts fresh presses on focus", () => {
  const inputs: Input[] = [];
  const keyboard = new KeyboardAdapter(
    (time) => time,
    (input) => inputs.push(input),
  );
  const target = new EventTarget();
  keyboard.attach(target);
  target.dispatchEvent(keyEvent("keydown", "KeyA", 1));
  target.dispatchEvent(keyEvent("keydown", "Digit1", 2));
  target.dispatchEvent(keyEvent("blur", "", 3));
  target.dispatchEvent(keyEvent("keyup", "KeyA", 4));
  target.dispatchEvent(keyEvent("keydown", "KeyA", 5));
  expect(inputs).toEqual([
    { kind: "down", lane: 0, t: 1 },
    { kind: "up", lane: 0, t: 3 },
    { kind: "down", lane: 0, t: 5 },
  ]);
  keyboard.detach();
});

test("maps keydown and keyup from event timestamps and filters auto-repeat", () => {
  const inputs: Input[] = [];
  const clock = new SongClock({
    offsets: { chart: -20, audio: 15, input: 5, visual: 300 },
  });
  clock.sample({ perf: 1000, sourceTime: 200, rate: 1 });
  const keyboard = new KeyboardAdapter(
    (ts) => clock.inputTime(ts),
    (input) => inputs.push(input),
  );
  const target = new EventTarget();
  keyboard.attach(target);
  clock.renderTime(1500);
  target.dispatchEvent(keyEvent("keydown", "KeyA", 1110));
  target.dispatchEvent(keyEvent("keydown", "KeyA", 1190, true));
  target.dispatchEvent(keyEvent("keydown", "Digit1", 1200));
  target.dispatchEvent(keyEvent("keyup", "KeyA", 1250));
  target.dispatchEvent(keyEvent("keyup", "Digit1", 1370));
  target.dispatchEvent(keyEvent("keydown", "Space", 1400));
  target.dispatchEvent(keyEvent("keydown", "Space", 1410, true));
  expect(inputs).toEqual([
    { kind: "down", lane: 0, t: 310 },
    { kind: "up", lane: 0, t: 570 },
    { kind: "power", t: 600 },
  ]);
  keyboard.detach();
  target.dispatchEvent(keyEvent("keydown", "KeyS", 1450));
  expect(inputs).toHaveLength(3);
});
