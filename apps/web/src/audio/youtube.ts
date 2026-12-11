import { embedDenied, invalidVideo, playerError } from "../i18n/pt-BR.ts";
import {
  type AudioSample,
  type AudioSource,
  AudioSourceError,
  type AudioState,
} from "./source.ts";

export interface YouTubePlayer {
  addEventListener(
    name: string,
    handler: (event: { data?: unknown }) => void,
  ): void;
  removeEventListener(
    name: string,
    handler: (event: { data?: unknown }) => void,
  ): void;
  cueVideoById(id: string): void;
  playVideo(): void;
  pauseVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  getCurrentTime(): number;
  getPlaybackRate(): number;
  getPlayerState(): number;
  getVideoData?(): { video_id?: string } | undefined;
  mute(): void;
  unMute(): void;
  setVolume(volume: number): void;
  destroy(): void;
}

interface YouTubeApi {
  Player: new (
    container: HTMLElement | string,
    options: {
      videoId: string;
      width: string;
      height: string;
      playerVars: Record<string, number>;
      events: {
        onReady: (event: { target: YouTubePlayer }) => void;
        onStateChange: () => void;
        onError: (event: { data: number; target: YouTubePlayer }) => void;
      };
    },
  ) => YouTubePlayer;
}

type YouTubeWindow = Window & {
  YT?: YouTubeApi;
  onYouTubeIframeAPIReady?: () => void;
};

let apiPromise: Promise<YouTubeApi> | undefined;

function loadApi(): Promise<YouTubeApi> {
  const page = window as YouTubeWindow;
  if (page.YT?.Player) return Promise.resolve(page.YT);
  apiPromise ??= new Promise<YouTubeApi>((resolve, reject) => {
    const previous = page.onYouTubeIframeAPIReady;
    page.onYouTubeIframeAPIReady = () => {
      previous?.();
      if (page.YT?.Player) resolve(page.YT);
      else reject(new Error(playerError(0)));
    };
    const script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    script.addEventListener(
      "error",
      () => {
        script.remove();
        reject(new Error(playerError(0)));
      },
      { once: true },
    );
    document.head.appendChild(script);
  }).catch((error: unknown) => {
    apiPromise = undefined;
    throw error;
  });
  return apiPromise;
}

export function parseVideoId(input?: string | null): string | null {
  const text = (input ?? "").trim();
  if (/^[\w-]{11}$/.test(text)) return text;
  try {
    const url = new URL(text);
    if (url.hostname.includes("youtu.be"))
      return url.pathname.slice(1, 12) || null;
    return (
      url.searchParams.get("v") ||
      url.pathname.match(/\/(?:embed|shorts|live)\/([\w-]{11})/)?.[1] ||
      null
    );
  } catch {
    return null;
  }
}

const STATES: Readonly<Record<number, AudioState>> = {
  [-1]: "unstarted",
  0: "ended",
  1: "playing",
  2: "paused",
  3: "buffering",
  5: "cued",
};

export class YouTubeSource implements AudioSource<string> {
  readonly events = new EventTarget();
  private readonly container: HTMLElement | string;
  private readonly sample = { perf: 0, sourceTime: 0, rate: 1 };
  private player: YouTubePlayer | null = null;
  private creating: Promise<void> | null = null;
  private videoId: string | null = null;
  private volume = 40;
  private muted = false;
  private destroyed = false;

  /** The UI supplies a visible container with no overlay. */
  constructor(container: HTMLElement | string) {
    this.container = container;
  }

  /** Raw IFrame API getters are sampled by the opt-in clock measurement harness. */
  get diagnosticPlayer() {
    return this.player;
  }

  async load(input: string): Promise<void> {
    const id = parseVideoId(input);
    if (this.destroyed) return;
    try {
      if (!id) throw new AudioSourceError(invalidVideo);
      this.creating ??= this.createPlayer(id).catch((error: unknown) => {
        this.creating = null;
        throw error;
      });
      await this.creating;
      if (this.player && this.videoId !== id) {
        const previous = this.videoId;
        this.videoId = id;
        try {
          this.player.cueVideoById(id);
        } catch (error) {
          this.videoId = previous;
          throw error;
        }
      }
    } catch (cause) {
      const error =
        cause instanceof AudioSourceError
          ? cause
          : new AudioSourceError(
              cause instanceof Error ? cause.message : playerError(0),
              id ?? undefined,
            );
      this.emitError(error);
      throw error;
    }
  }

  private emitError(error: AudioSourceError): void {
    if (!this.destroyed)
      this.events.dispatchEvent(new CustomEvent("error", { detail: error }));
  }

  private async createPlayer(id: string): Promise<void> {
    const api = await loadApi();
    if (this.destroyed) return;
    await new Promise<void>((resolve, reject) => {
      const player = new api.Player(this.container, {
        videoId: id,
        width: "200",
        height: "200",
        playerVars: {
          controls: 0,
          disablekb: 1,
          fs: 0,
          rel: 0,
          iv_load_policy: 3,
          cc_load_policy: 0,
          playsinline: 1,
        },
        events: {
          onReady: ({ target }) => {
            if (this.destroyed) target.destroy();
            else {
              this.player = target;
              this.videoId = id;
              this.setVolume(this.volume);
              this.setMuted(this.muted);
            }
            resolve();
          },
          onStateChange: () =>
            this.events.dispatchEvent(new Event("statechange")),
          onError: ({ data, target }) => {
            if (this.destroyed) return;
            const error = new AudioSourceError(
              data === 101 || data === 150 ? embedDenied : playerError(data),
              target?.getVideoData?.()?.video_id || this.videoId || id,
              data,
            );
            if (!this.player) {
              player.destroy();
              reject(error);
            } else this.emitError(error);
          },
        },
      });
    });
  }

  warmUp(): void {
    this.setMuted(true);
    this.seek(0);
    this.play();
  }

  play(): void {
    this.player?.playVideo();
  }

  pause(): void {
    this.player?.pauseVideo();
  }

  seek(sourceTimeMs: number): void {
    this.player?.seekTo(sourceTimeMs / 1000, true);
  }

  state(): AudioState {
    return STATES[this.player?.getPlayerState() ?? -1] ?? "unstarted";
  }

  sampleTime(): AudioSample | null {
    if (!this.player || this.state() !== "playing") return null;
    this.sample.perf = performance.now();
    this.sample.sourceTime = this.player.getCurrentTime() * 1000;
    this.sample.rate = this.player.getPlaybackRate() || 1;
    return this.sample;
  }

  setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(100, volume));
    this.player?.setVolume(this.volume);
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) this.player?.mute();
    else this.player?.unMute();
  }

  destroy(): void {
    this.destroyed = true;
    this.player?.destroy();
    this.player = null;
  }
}
