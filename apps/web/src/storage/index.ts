import { normalizeChart, normalizeLegacyNotes } from "@gh/charts";
import type { Chart, Difficulty, ReplayOffsets } from "@gh/engine";
import { SONGS } from "../../../song-catalog.ts";

export type StoragePort = Pick<Storage, "getItem" | "setItem">;

import type { FeedbackPreset } from "@gh/highway/feedback";

export interface Settings {
  feedbackPreset: FeedbackPreset;
  decorativeEffects: boolean;
  hitSoundVolume: number;
  songId: string;
  difficulty: Difficulty;
  source: "official" | "imported" | "recorded";
  speed: number;
  offsets: Record<string, number>;
  customUrl: string;
  mpName: string;
  volume: number;
  muted: boolean;
  audioLatencyMs: number;
  inputLatencyMs: number;
  visualOffsetMs: number;
  calibrated: boolean;
}

export const DEFAULT_SETTINGS: Readonly<Settings> = {
  songId: SONGS[0]?.id ?? "",
  difficulty: "medium",
  source: "official",
  speed: 1.2,
  offsets: {},
  customUrl: "",
  mpName: "",
  volume: 40,
  feedbackPreset: "Balanced",
  decorativeEffects: true,
  hitSoundVolume: 0,
  muted: false,
  audioLatencyMs: 0,
  inputLatencyMs: 0,
  visualOffsetMs: 0,
  calibrated: false,
};

export function browserStorage(
  kind: "localStorage" | "sessionStorage",
): StoragePort | undefined {
  try {
    return globalThis[kind];
  } catch {
    return undefined;
  }
}

export function offsetsFor(
  settings: Settings,
  song: { id: string; offsetMs: number },
  adjustable: boolean,
): ReplayOffsets {
  return {
    chart: adjustable
      ? (settings.offsets[song.id] ?? song.offsetMs)
      : song.offsetMs,
    audio: settings.audioLatencyMs,
    input: settings.inputLatencyMs,
    visual: settings.visualOffsetMs,
  };
}

export function isOffsetAdjustable(songId: string, search: string): boolean {
  return songId === "custom" || new URLSearchParams(search).has("dev");
}

const VERSION = 1;
const PREFIX = `gh:v${VERSION}:`;
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export class GameStorage {
  private readonly storage: StoragePort | undefined;
  private readonly inMemory = new Map<string, string>();

  constructor(
    storage: StoragePort | undefined = browserStorage("localStorage"),
  ) {
    this.storage = storage;
  }

  loadSettings(): Settings {
    const current = this.readVersioned("settings");
    const legacy = current === undefined ? this.read("settings") : undefined;
    const data = current ?? legacy;
    const settings = {
      ...DEFAULT_SETTINGS,
      offsets: {},
      ...(isRecord(data) ? data : {}),
    };
    if (current === undefined && isRecord(legacy)) this.saveSettings(settings);
    return settings;
  }

  saveSettings(settings: Settings): void {
    this.write("settings", settings);
  }

  loadRecorded(videoId: string, difficulty: Difficulty): Chart | null {
    const key = `chart:${videoId}:${difficulty}`;
    const current = this.readVersioned(key);
    if (isRecord(current) && Array.isArray(current.notes)) {
      try {
        return normalizeChart(current as unknown as Chart);
      } catch {
        // A corrupt saved chart can still fall back to the original recording.
      }
    }
    const legacy = this.read(key);
    if (!Array.isArray(legacy)) return null;
    const chart = normalizeChart({ notes: normalizeLegacyNotes(legacy) });
    this.saveRecorded(videoId, difficulty, chart);
    return chart;
  }

  saveRecorded(videoId: string, difficulty: Difficulty, chart: Chart): void {
    this.write(`chart:${videoId}:${difficulty}`, chart);
  }

  private read(key: string): unknown {
    try {
      const value = this.inMemory.get(key) ?? this.storage?.getItem(key);
      return value == null ? undefined : JSON.parse(value);
    } catch {
      return undefined;
    }
  }

  private readVersioned(key: string): unknown {
    const data = this.read(PREFIX + key);
    return isRecord(data) && data.version === VERSION ? data.value : undefined;
  }

  private write(key: string, value: unknown): void {
    const namespaced = PREFIX + key;
    const text = JSON.stringify({ version: VERSION, value });
    try {
      if (this.storage) {
        this.storage.setItem(namespaced, text);
        this.inMemory.delete(namespaced);
        return;
      }
    } catch {
      // Continue with the same settings for the lifetime of this instance.
    }
    this.inMemory.set(namespaced, text);
  }
}
