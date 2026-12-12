// The UI language. Modules import the strings below as live bindings, so a
// call to setLocale() reaches them on their next read; React screens re-render
// through the settings store, which owns the chosen language.
import { en, type Messages } from "./en.ts";
import { es } from "./es.ts";
import { ja } from "./ja.ts";
import { ptBR } from "./pt-BR.ts";
import { ru } from "./ru.ts";

export type { Messages } from "./en.ts";

export const LOCALES = ["en", "pt-BR", "es", "ru", "ja"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "en";
/** Each language's name, written in that language. */
export const LOCALE_NAMES: Record<Locale, string> = {
  en: "English",
  "pt-BR": "Português",
  es: "Español",
  ru: "Русский",
  ja: "日本語",
};
const MESSAGES: Record<Locale, Messages> = {
  en,
  "pt-BR": ptBR,
  es,
  ru,
  ja,
};

export const isLocale = (value: unknown): value is Locale =>
  (LOCALES as readonly unknown[]).includes(value);

let current: Locale = DEFAULT_LOCALE;
export let messages: Messages = en;
export let ui: Messages["ui"] = en.ui;
/** Canvas words. They switch once the faces for their script have loaded. */
export let hud: Messages["hud"] = en.hud;
export let invalidVideo = en.invalidVideo;
export let embedDenied = en.embedDenied;
export let playerError = en.playerError;
export let connectionFailed = en.connectionFailed;
export let confirmQuit = en.confirmQuit;
export let nameRequired = en.nameRequired;
export let inviteStatus = en.inviteStatus;
export let clockUnsynchronized = en.clockUnsynchronized;
export let matchLoadFailed = en.matchLoadFailed;

export const locale = (): Locale => current;

// The faces the highway draws with. A canvas rasterizes text once, so a
// script subset (Cyrillic) must be loaded before the words reach it.
const HUD_FACES = [
  ...[400, 500, 600, 700].map((weight) => `${weight} 16px Oswald`),
  "400 64px Anton",
  '400 24px "Permanent Marker"',
];
function loadHudFaces(words: Messages["hud"]): Promise<unknown> {
  if (typeof document === "undefined" || !document.fonts)
    return Promise.resolve();
  const sample = Object.values(words).join("");
  return Promise.allSettled(
    HUD_FACES.map((face) => document.fonts.load(face, sample)),
  );
}

export function setLocale(next: Locale): void {
  current = isLocale(next) ? next : DEFAULT_LOCALE;
  const target = MESSAGES[current];
  messages = target;
  ({
    ui,
    invalidVideo,
    embedDenied,
    playerError,
    connectionFailed,
    confirmQuit,
    nameRequired,
    inviteStatus,
    clockUnsynchronized,
    matchLoadFailed,
  } = target);
  if (typeof document === "undefined") {
    hud = target.hud;
    return;
  }
  document.documentElement.lang = current;
  void loadHudFaces(target.hud).then(() => {
    if (messages === target) hud = target.hud;
  });
}

type ServerKey = keyof Messages["server"];
const PLACEHOLDER = "\u0000";

/**
 * Show a server message (always English on the wire) in the current
 * language. Unknown text passes through unchanged.
 */
export function localizeServerMessage(text: string): string {
  for (const key of Object.keys(en.server) as ServerKey[]) {
    const source = en.server[key];
    const target = messages.server[key];
    if (typeof source === "string") {
      if (text === source) return target as string;
      continue;
    }
    // Templated messages: match the text around the list of names.
    const [prefix = "", suffix = ""] = source([PLACEHOLDER]).split(PLACEHOLDER);
    if (
      text.length >= prefix.length + suffix.length &&
      text.startsWith(prefix) &&
      text.endsWith(suffix)
    ) {
      const names = text.slice(prefix.length, text.length - suffix.length);
      return (target as typeof source)(names.split(", "));
    }
  }
  return text;
}

export const errorText = (error: unknown) =>
  localizeServerMessage(error instanceof Error ? error.message : String(error));

/** Scores group digits the same way on the page and on the highway. */
export const scoreText = (value: number) =>
  String(Math.max(0, Math.round(value))).replace(
    /\B(?=(\d{3})+(?!\d))/g,
    messages.hud.digitGroup,
  );
