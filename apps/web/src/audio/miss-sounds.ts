import miss1 from "./sfx/miss-1.mp3?url";
import miss2 from "./sfx/miss-2.mp3?url";
import miss3 from "./sfx/miss-3.mp3?url";
import miss4 from "./sfx/miss-4.mp3?url";
import miss5 from "./sfx/miss-5.mp3?url";
import miss6 from "./sfx/miss-6.mp3?url";
import thunder from "./sfx/thunder.mp3?url";

const MISS_URLS = [miss1, miss2, miss3, miss4, miss5, miss6];

/** Plays one of a set of short sound effects through its own AudioContext. */
export class SoundBank {
  private readonly context: AudioContext | null = null;
  private readonly gain: GainNode | null = null;
  private buffers: AudioBuffer[] = [];
  private last = -1;
  private destroyed = false;
  private resuming = false;
  private readonly volume: () => number;

  /** `volume` returns 0..100, read on every play so it follows the slider. */
  constructor(urls: readonly string[], volume: () => number) {
    this.volume = volume;
    if (typeof AudioContext === "undefined") return;
    try {
      const context = new AudioContext({ latencyHint: "interactive" });
      const gain = context.createGain();
      gain.connect(context.destination);
      this.context = context;
      this.gain = gain;
    } catch {
      return;
    }
    void Promise.all(urls.map((url) => this.decode(url))).then((buffers) => {
      if (this.destroyed) return;
      this.buffers = buffers.filter((b): b is AudioBuffer => b !== null);
    });
  }

  private async decode(url: string): Promise<AudioBuffer | null> {
    if (this.destroyed || !this.context) return null;
    try {
      const response = await fetch(url);
      if (!response.ok || this.destroyed) return null;
      return await this.context.decodeAudioData(await response.arrayBuffer());
    } catch {
      return null;
    }
  }

  private startBuffer(): void {
    const context = this.context;
    const gain = this.gain;
    const count = this.buffers.length;
    const volume = this.volume();
    if (
      this.destroyed ||
      !context ||
      !gain ||
      context.state !== "running" ||
      count === 0 ||
      !Number.isFinite(volume) ||
      volume <= 0
    )
      return;
    // Never repeat the previous sound back to back.
    let index = Math.floor(Math.random() * count);
    if (count > 1 && index === this.last)
      index = (index + 1 + Math.floor(Math.random() * (count - 1))) % count;
    this.last = index;
    const buffer = this.buffers[index];
    if (!buffer) return;
    gain.gain.value = Math.min(1, volume / 100);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(gain);
    source.onended = () => source.disconnect();
    source.start();
  }

  unlock(): void {
    const context = this.context;
    if (this.destroyed || this.resuming || context?.state !== "suspended")
      return;
    this.resuming = true;
    void context
      .resume()
      .catch(() => {})
      .finally(() => {
        this.resuming = false;
      });
  }

  play(): void {
    const context = this.context;
    const volume = this.volume();
    if (
      this.destroyed ||
      !context ||
      !this.gain ||
      context.state === "closed" ||
      this.buffers.length === 0 ||
      !Number.isFinite(volume) ||
      volume <= 0
    )
      return;
    if (this.resuming) return;
    if (context.state === "running") {
      this.startBuffer();
      return;
    }
    this.resuming = true;
    void context.resume().then(
      () => {
        this.resuming = false;
        this.startBuffer();
      },
      () => {
        this.resuming = false;
      },
    );
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.buffers = [];
    void this.context?.close().catch(() => {});
  }
}

/** Plays a random "fumbled note" sound on an empty press. */
export class MissSounds extends SoundBank {
  constructor(volume: () => number) {
    super(MISS_URLS, volume);
  }
}

/** The thunderclap for a completed star phrase. */
export class Thunder extends SoundBank {
  constructor(volume: () => number) {
    super([thunder], volume);
  }
}
