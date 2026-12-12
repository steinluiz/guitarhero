import type { Lane } from "@gh/engine";

/** Everything the player can rebind. Esc (pause/leave) is fixed on purpose. */
export const ACTIONS = [
  "lane0",
  "lane1",
  "lane2",
  "lane3",
  "lane4",
  "power",
  "volumeDown",
  "volumeUp",
  "mute",
] as const;
export type Action = (typeof ACTIONS)[number];
/** KeyboardEvent.code for each action. */
export type KeyBindings = Readonly<Record<Action, string>>;

export const LANE_ACTIONS = [
  "lane0",
  "lane1",
  "lane2",
  "lane3",
  "lane4",
] as const satisfies readonly Action[];

export const DEFAULT_BINDINGS: KeyBindings = {
  lane0: "KeyA",
  lane1: "KeyS",
  lane2: "KeyJ",
  lane3: "KeyK",
  lane4: "KeyL",
  power: "Space",
  volumeDown: "Minus",
  volumeUp: "Equal",
  mute: "KeyM",
};

/** Keys that can never be bound. */
export const RESERVED_KEYS: ReadonlySet<string> = new Set([
  "Escape",
  "Tab",
  "MetaLeft",
  "MetaRight",
  "ContextMenu",
]);

/** Extra keys that keep working while nothing else is bound to them. */
const FALLBACKS: Readonly<Record<string, Action>> = {
  Digit1: "lane0",
  Digit2: "lane1",
  Digit3: "lane2",
  Digit4: "lane3",
  Digit5: "lane4",
  NumpadSubtract: "volumeDown",
  NumpadAdd: "volumeUp",
};

export const isBindable = (code: string): boolean =>
  !!code && !RESERVED_KEYS.has(code);

/** Fill in missing or invalid entries from the defaults. */
export function normalizeBindings(value: unknown): KeyBindings {
  const source =
    typeof value === "object" && value !== null
      ? (value as Record<string, unknown>)
      : {};
  const result = {} as Record<Action, string>;
  const used = new Set<string>();
  for (const action of ACTIONS) {
    const code = source[action];
    if (typeof code === "string" && isBindable(code) && !used.has(code)) {
      result[action] = code;
      used.add(code);
    }
  }
  // Missing entries take their default unless a custom key already holds it.
  for (const action of ACTIONS) {
    if (result[action] !== undefined) continue;
    const fallback = DEFAULT_BINDINGS[action];
    result[action] = used.has(fallback) ? "" : fallback;
    used.add(fallback);
  }
  return result;
}

/** Bind a key, swapping it with whatever action held it before. */
export function rebind(
  bindings: KeyBindings,
  action: Action,
  code: string,
): KeyBindings {
  if (!isBindable(code)) return bindings;
  const next = { ...bindings } as Record<Action, string>;
  for (const other of ACTIONS)
    if (other !== action && next[other] === code)
      next[other] = bindings[action];
  next[action] = code;
  return next;
}

export function actionFor(
  bindings: KeyBindings,
  code: string,
): Action | undefined {
  for (const action of ACTIONS) if (bindings[action] === code) return action;
  return FALLBACKS[code];
}

export function laneFor(bindings: KeyBindings, code: string): Lane | undefined {
  const action = actionFor(bindings, code);
  const lane = LANE_ACTIONS.indexOf(action as (typeof LANE_ACTIONS)[number]);
  return lane < 0 ? undefined : (lane as Lane);
}

const LABELS: Readonly<Record<string, string>> = {
  Minus: "−",
  Equal: "+",
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\",
  IntlBackslash: "\\",
  Semicolon: ";",
  Quote: "'",
  Backquote: "`",
  Comma: ",",
  Period: ".",
  Slash: "/",
  IntlRo: "/",
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  Enter: "Enter",
  Backspace: "⌫",
  ShiftLeft: "Shift",
  ShiftRight: "Shift ▸",
  ControlLeft: "Ctrl",
  ControlRight: "Ctrl ▸",
  AltLeft: "Alt",
  AltRight: "Alt Gr",
  CapsLock: "Caps",
  NumpadAdd: "Num +",
  NumpadSubtract: "Num −",
  NumpadMultiply: "Num *",
  NumpadDivide: "Num /",
  NumpadDecimal: "Num .",
  NumpadEnter: "Num ↵",
};

/** A short, readable name for a KeyboardEvent.code. */
export function keyLabel(code: string, spaceLabel = "Space"): string {
  if (!code) return "—";
  if (code === "Space") return spaceLabel;
  const label = LABELS[code];
  if (label) return label;
  let match = /^Key([A-Z])$/.exec(code);
  if (match) return match[1] ?? code;
  match = /^Digit(\d)$/.exec(code);
  if (match) return match[1] ?? code;
  match = /^Numpad(\d)$/.exec(code);
  if (match) return `Num ${match[1]}`;
  return code;
}
