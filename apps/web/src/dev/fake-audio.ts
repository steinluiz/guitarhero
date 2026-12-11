import type { AudioSource, AudioState } from "../audio/source.ts";

/** Silent media clock used by browser automation. Only imported by dev builds. */
export class FakeAudioSource implements AudioSource<string> {
  readonly events = new EventTarget();
  private position = 0;
  private since = 0;
  private status: AudioState = "unstarted";
  private media: string | null = null;
  private sample = { perf: 0, sourceTime: 0, rate: 1 };

  async load(media: string) {
    if (media === this.media) return;
    this.media = media;
    this.position = 0;
    this.transition("cued");
  }
  warmUp() {
    this.seek(0);
    this.play();
  }
  play() {
    if (this.status === "playing") return;
    this.since = performance.now();
    this.transition("playing");
  }
  pause() {
    if (this.status === "playing")
      this.position += performance.now() - this.since;
    this.transition("paused");
  }
  seek(ms: number) {
    this.position = ms;
    this.since = performance.now();
  }
  state() {
    return this.status;
  }
  sampleTime() {
    if (this.status !== "playing") return null;
    this.sample.perf = performance.now();
    this.sample.sourceTime = this.position + this.sample.perf - this.since;
    return this.sample;
  }
  setVolume(_volume: number) {}
  setMuted(_muted: boolean) {}
  destroy() {
    this.pause();
  }
  private transition(state: AudioState) {
    this.status = state;
    // Automation schedules real DOM key events against the same media start/seek as a player.
    if (state === "playing") {
      window.dispatchEvent(
        new CustomEvent("gh:fake-play", { detail: this.since - this.position }),
      );
    }
    this.events.dispatchEvent(new Event("statechange"));
  }
}
