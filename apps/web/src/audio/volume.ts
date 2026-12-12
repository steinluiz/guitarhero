import {
  actionFor,
  DEFAULT_BINDINGS,
  type KeyBindings,
} from "../input/bindings.ts";
import type { Settings } from "../storage/index.ts";
import type { AudioSource } from "./source.ts";

export type VolumeSettings = Pick<Settings, "volume" | "muted">;

export class VolumeController {
  private readonly audio: Pick<AudioSource, "setVolume">;
  private readonly settings: VolumeSettings;
  private readonly onChange: (() => void) | undefined;
  private readonly bindings: () => KeyBindings;
  private target: EventTarget | null = null;

  constructor(
    audio: Pick<AudioSource, "setVolume">,
    settings: VolumeSettings,
    onChange?: () => void,
    bindings: () => KeyBindings = () => DEFAULT_BINDINGS,
  ) {
    this.audio = audio;
    this.settings = settings;
    this.onChange = onChange;
    this.bindings = bindings;
    this.audio.setVolume(this.volume);
  }

  get volume(): number {
    return this.settings.muted ? 0 : this.settings.volume;
  }

  set(volume: number): void {
    this.settings.volume = Math.max(0, Math.min(100, Math.round(volume)));
    this.settings.muted = this.settings.volume === 0;
    this.apply();
  }

  toggleMute(): void {
    this.settings.muted = !this.settings.muted;
    if (!this.settings.muted && this.settings.volume === 0)
      this.settings.volume = 40;
    this.apply();
  }

  attach(target: EventTarget): void {
    this.detach();
    this.target = target;
    target.addEventListener("keydown", this.onKey);
  }

  detach(): void {
    this.target?.removeEventListener("keydown", this.onKey);
    this.target = null;
  }

  private apply(): void {
    this.audio.setVolume(this.volume);
    this.onChange?.();
  }

  private readonly onKey = (event: Event): void => {
    const key = event as KeyboardEvent;
    if ((key.target as Element | null)?.matches?.('input[type="text"]')) return;
    const action = actionFor(this.bindings(), key.code);
    if (action === "volumeDown") this.set(this.volume - 5);
    else if (action === "volumeUp") this.set(this.volume + 5);
    else if (action === "mute") this.toggleMute();
  };
}
