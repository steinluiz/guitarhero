import { expect, test } from "bun:test";
import {
  actionFor,
  DEFAULT_BINDINGS,
  keyLabel,
  laneFor,
  normalizeBindings,
  rebind,
} from "./bindings.ts";

test("normalizes stored bindings and refuses Esc and duplicates", () => {
  expect(normalizeBindings(undefined)).toEqual(DEFAULT_BINDINGS);
  const stored = normalizeBindings({
    lane0: "KeyM",
    lane1: "Escape",
    lane2: "KeyM",
  });
  expect(stored.lane0).toBe("KeyM");
  expect(stored.lane1).toBe("KeyS");
  expect(stored.lane2).toBe("KeyJ");
  // Mute's default is taken by lane 0, so mute is left unbound.
  expect(stored.mute).toBe("");
});

test("rebinding swaps with the action that held the key", () => {
  const next = rebind(DEFAULT_BINDINGS, "lane0", "KeyS");
  expect(next.lane0).toBe("KeyS");
  expect(next.lane1).toBe("KeyA");
  expect(rebind(DEFAULT_BINDINGS, "power", "Escape")).toBe(DEFAULT_BINDINGS);
});

test("digits stay a lane fallback unless bound to something else", () => {
  expect(laneFor(DEFAULT_BINDINGS, "Digit3")).toBe(2);
  const bound = rebind(DEFAULT_BINDINGS, "power", "Digit3");
  expect(laneFor(bound, "Digit3")).toBeUndefined();
  expect(actionFor(bound, "Digit3")).toBe("power");
  expect(actionFor(bound, "Space")).toBeUndefined();
});

test("labels keys", () => {
  expect(keyLabel("KeyQ")).toBe("Q");
  expect(keyLabel("Digit7")).toBe("7");
  expect(keyLabel("Space", "Espaço")).toBe("Espaço");
  expect(keyLabel("ArrowLeft")).toBe("←");
});
