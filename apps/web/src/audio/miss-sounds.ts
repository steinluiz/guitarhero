import miss1 from "./sfx/miss-1.mp3?url";
import miss2 from "./sfx/miss-2.mp3?url";
import miss3 from "./sfx/miss-3.mp3?url";
import miss4 from "./sfx/miss-4.mp3?url";
import miss5 from "./sfx/miss-5.mp3?url";
import miss6 from "./sfx/miss-6.mp3?url";

const URLS = [miss1, miss2, miss3, miss4, miss5, miss6];

/** Plays a random "fumbled note" sound on an empty press. */
export class MissSounds {
  private readonly context: AudioContext | null = null;
  private readonly gain: GainNode | null = null;
  private buffers: AudioBuffer[] = [];
  private pickGain?: GainNode;
  private pick: AudioBuffer | undefined;
  private lastPick = -Infinity;
  private last = -1;
  private destroyed = false;
  private resuming = false;
  private readonly volume: () => number;

  /** `volume` returns 0..100, read on every play so it follows the slider. */
  constructor(volume: () => number) {
    this.volume = volume;
    if (typeof AudioContext === "undefined") return;
    try {
      const context = new AudioContext();
      const gain = context.createGain();
      gain.connect(context.destination);
      this.context = context;
      this.gain = gain;
      const pick = context.createBuffer(
        1,
        Math.ceil(context.sampleRate * 0.024),
        context.sampleRate,
      );
      const samples = pick.getChannelData(0);
      let previous = 0;
      for (let i = 0; i < samples.length; i++) {
        const noise = Math.random() - 0.5;
        samples[i] = (noise - previous) * Math.exp((-6 * i) / samples.length);
        previous = noise;
      }
      this.pick = pick;
      this.pickGain = context.createGain();
      this.pickGain.connect(context.destination);
    } catch {
      if (!this.gain) return;
    }
    void Promise.all(URLS.map((url) => this.decode(url))).then((buffers) => {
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

  unlockHit(): void {
    if (this.context?.state === "suspended")
      void this.context.resume().catch(() => {});
  }

  playHit(volume: number): void {
    const ctx = this.context;
    if (
      !ctx ||
      !this.pick ||
      !this.pickGain ||
      this.destroyed ||
      !(volume > 0) ||
      ctx.state !== "running" ||
      ctx.currentTime - this.lastPick < 0.024
    )
      return;
    this.lastPick = ctx.currentTime;
    const voice = ctx.createBufferSource(),
      gain = this.pickGain;
    gain.gain.value = 0.065 * Math.min(1, volume);
    voice.buffer = this.pick;
    voice.connect(gain);
    voice.onended = () => {
      voice.disconnect();
    };
    voice.start();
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
