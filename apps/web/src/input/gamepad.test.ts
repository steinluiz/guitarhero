import { expect, test } from "bun:test";
import type { Input } from "@gh/engine";
import { GamepadAdapter } from "./gamepad.ts";

test("uses the hardware timestamp when reported and the poll time otherwise", () => {
  const events: Input[] = [];
  const pad = (timestamp: number, pressed: boolean) => ({
    connected: true,
    timestamp,
    buttons: [{ pressed }],
  });
  const adapter = new GamepadAdapter(
    (perf) => perf - 100,
    (input) => events.push(input),
  );
  adapter.poll([pad(112, true)], 120);
  adapter.poll([pad(0, false)], 150);
  adapter.poll([pad(162, true)], 160);
  adapter.poll([], 180);
  expect(events).toEqual([
    { kind: "down", lane: 0, t: 12 },
    { kind: "up", lane: 0, t: 50 },
    { kind: "down", lane: 0, t: 62 },
    { kind: "up", lane: 0, t: 80 },
  ]);
});
