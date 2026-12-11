import type { AudioSample, AudioSource, AudioState } from "./source.ts";

export type WebAudioMedia = AudioBuffer | ArrayBuffer | URL;

export class WebAudioSource implements AudioSource<WebAudioMedia> {
  readonly events = new EventTarget();
  private readonly context: AudioContext;
  private readonly ownsContext: boolean;
  private readonly gain: GainNode;
  private readonly sample = { perf: 0, sourceTime: 0, rate: 1 };
  private buffer: AudioBuffer | null = null;
  private node: AudioBufferSourceNode | null = null;
  private sourceState: AudioState = "unstarted";
  private position = 0;
  private startedAt = 0;
  private volume = 40;
  private muted = false;
  private loadVersion = 0;

  constructor(context?: AudioContext) {
    this.ownsContext = context === undefined;
    this.context = context ?? new AudioContext();
    this.gain = this.context.createGain();
    this.gain.connect(this.context.destination);
    this.applyGain();
  }

  async load(media: WebAudioMedia): Promise<void> {
    const version = ++this.loadVersion;
    this.pause();
    this.buffer = null;
    this.position = 0;
    this.setState("unstarted");
    let buffer: AudioBuffer;
    if (media instanceof AudioBuffer) buffer = media;
    else {
      let bytes: ArrayBuffer;
      if (media instanceof URL) {
        const response = await fetch(media);
        if (!response.ok) throw new Error(String(response.status));
        bytes = await response.arrayBuffer();
      } else {
        bytes = media.slice(0);
      }
      buffer = await this.context.decodeAudioData(bytes);
    }
    if (version !== this.loadVersion) return;
    this.buffer = buffer;
    this.setState("cued");
  }

  warmUp(): void {
    this.setMuted(true);
    this.seek(0);
    this.play();
  }

  play(): void {
    const buffer = this.buffer;
    if (!buffer) return;
    if (this.node) {
      if (this.context.state !== "running") this.resumeContext(this.node);
      return;
    }
    if (this.position >= buffer.duration) {
      this.setState("ended");
      return;
    }
    const source = this.context.createBufferSource();
    this.node = source;
    source.buffer = buffer;
    source.connect(this.gain);
    source.onended = () => {
      if (this.node !== source) return;
      source.disconnect();
      this.node = null;
      this.position = buffer.duration;
      this.setState("ended");
    };
    if (this.context.state === "running") this.startNode(source);
    else {
      this.setState("buffering");
      this.resumeContext(source);
    }
  }

  private startNode(source: AudioBufferSourceNode): void {
    if (this.node !== source || this.sourceState === "playing") return;
    this.startedAt = this.context.currentTime;
    source.start(this.startedAt, this.position);
    this.setState("playing");
  }

  private resumeContext(source: AudioBufferSourceNode): void {
    void this.context
      .resume()
      .then(() => this.startNode(source))
      .catch((error: unknown) => {
        if (this.node !== source) return;
        this.pause();
        this.events.dispatchEvent(new CustomEvent("error", { detail: error }));
      });
  }

  private stopNode(): void {
    const node = this.node;
    if (!node) return;
    this.node = null;
    node.onended = null;
    if (this.sourceState === "playing") node.stop();
    node.disconnect();
  }

  pause(): void {
    if (!this.node) return;
    this.position =
      (this.sampleTime()?.sourceTime ?? this.position * 1000) / 1000;
    this.stopNode();
    this.setState("paused");
  }

  seek(sourceTimeMs: number): void {
    const wasPlaying = this.node !== null;
    this.pause();
    this.position = Math.min(
      this.buffer?.duration ?? 0,
      Math.max(0, sourceTimeMs / 1000),
    );
    if (this.buffer && this.position === this.buffer.duration)
      this.setState("ended");
    else if (wasPlaying) this.play();
    else if (this.buffer) this.setState("paused");
  }

  state(): AudioState {
    return this.sourceState === "playing" && this.context.state !== "running"
      ? "buffering"
      : this.sourceState;
  }

  sampleTime(): AudioSample | null {
    if (this.state() !== "playing" || !this.buffer) return null;
    const now = performance.now();
    const timestamp = this.context.getOutputTimestamp?.();
    const output =
      timestamp?.performanceTime && timestamp.contextTime !== undefined
        ? timestamp.contextTime + (now - timestamp.performanceTime) / 1000
        : this.context.currentTime - (this.context.outputLatency || 0);
    this.sample.perf = now;
    this.sample.sourceTime =
      Math.min(
        this.buffer.duration,
        Math.max(this.position, this.position + output - this.startedAt),
      ) * 1000;
    return this.sample;
  }

  setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(100, volume));
    this.applyGain();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyGain();
  }

  private applyGain(): void {
    this.gain.gain.value = this.muted ? 0 : this.volume / 100;
  }

  private setState(state: AudioState): void {
    if (state === this.sourceState) return;
    this.sourceState = state;
    this.events.dispatchEvent(new Event("statechange"));
  }

  destroy(): void {
    ++this.loadVersion;
    this.stopNode();
    this.buffer = null;
    this.gain.disconnect();
    if (this.ownsContext && this.context.state !== "closed")
      void this.context.close().catch(() => undefined);
    this.setState("unstarted");
  }
}
