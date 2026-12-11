import miss1 from "./sfx/miss-1.mp3?url";
import miss2 from "./sfx/miss-2.mp3?url";
import miss3 from "./sfx/miss-3.mp3?url";
import miss4 from "./sfx/miss-4.mp3?url";
import miss5 from "./sfx/miss-5.mp3?url";
import miss6 from "./sfx/miss-6.mp3?url";

const URLS = [miss1, miss2, miss3, miss4, miss5, miss6];

/** Plays a random "fumbled note" sound on an empty press. */
export class MissSounds {
  private readonly context: AudioContext;
  private readonly gain: GainNode;
  private buffers: AudioBuffer[] = [];
  private last = -1;
  private readonly volume: () => number;

  /** `volume` returns 0..100, read on every play so it follows the slider. */
  constructor(volume: () => number) {
    this.volume = volume;
    this.context = new AudioContext();
    this.gain = this.context.createGain();
    this.gain.connect(this.context.destination);
    void Promise.all(URLS.map((url) => this.decode(url))).then((buffers) => {
      this.buffers = buffers.filter((b): b is AudioBuffer => b !== null);
    });
  }

  private async decode(url: string): Promise<AudioBuffer | null> {
    try {
      const response = await fetch(url);
      if (!response.ok) return null;
      return await this.context.decodeAudioData(await response.arrayBuffer());
    } catch {
      return null;
    }
  }

  play(): void {
    const count = this.buffers.length;
    const volume = this.volume();
    if (count === 0 || volume <= 0) return;
    // Never repeat the previous sound back to back.
    let index = Math.floor(Math.random() * count);
    if (count > 1 && index === this.last)
      index = (index + 1 + Math.floor(Math.random() * (count - 1))) % count;
    this.last = index;
    if (this.context.state !== "running") void this.context.resume();
    this.gain.gain.value = volume / 100;
    const source = this.context.createBufferSource();
    source.buffer = this.buffers[index] ?? null;
    source.connect(this.gain);
    source.onended = () => source.disconnect();
    source.start();
  }

  destroy(): void {
    void this.context.close();
  }
}
