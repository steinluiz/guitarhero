import { expect, test } from "bun:test";
import { AudioSourceError, YouTubeSource } from "./index.ts";

test("a delayed YouTube error carries the failed video ID after another load", async () => {
  const first = "abcdefghijk";
  const second = "lmnopqrstuv";
  const third = "12345678901";
  type PlayerEvents = {
    onReady(event: { target: Player }): void;
    onError(event: { data: number; target: Player }): void;
  };
  let player: Player | undefined;
  class Player {
    videoId: string | undefined;
    constructor(
      _container: string,
      privateOptions: { videoId: string; events: PlayerEvents },
    ) {
      this.events = privateOptions.events;
      this.videoId = privateOptions.videoId;
      player = this;
      queueMicrotask(() => this.events.onReady({ target: this }));
    }

    readonly events: PlayerEvents;
    cueVideoById(id: string) {
      if (id === third) throw new Error("Failed to load.");
      this.videoId = id;
    }
    getVideoData() {
      return { video_id: this.videoId };
    }
    setVolume() {}
    unMute() {}
    destroy() {}
  }
  const original = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { YT: { Player } },
  });
  const source = new YouTubeSource("player");
  const errors: AudioSourceError[] = [];
  source.events.addEventListener("error", (event) => {
    errors.push((event as CustomEvent<AudioSourceError>).detail);
  });
  try {
    await source.load(first);
    await source.load(second);
    if (!player) throw new Error("No YouTube player");
    expect(player.videoId).toBe(second);
    player.videoId = first;
    player.events.onError({ data: 150, target: player });
    expect(errors[0]).toBeInstanceOf(AudioSourceError);
    expect(errors[0]).toMatchObject({ videoId: first, code: 150 });
    player.videoId = undefined;
    player.events.onError({ data: 5, target: player });
    expect(errors[1]).toMatchObject({ videoId: second, code: 5 });
    await expect(source.load(third)).rejects.toBeInstanceOf(AudioSourceError);
    expect(errors[2]).toMatchObject({
      videoId: third,
      message: "Failed to load.",
    });
  } finally {
    source.destroy();
    if (original) Object.defineProperty(globalThis, "window", original);
    else Reflect.deleteProperty(globalThis, "window");
  }
});

test("a decode error mid-song reloads the video where it failed, then gives up", async () => {
  type PlayerEvents = {
    onReady(event: { target: Player }): void;
    onError(event: { data: number; target: Player }): void;
  };
  let player: Player | undefined;
  class Player {
    readonly events: PlayerEvents;
    readonly loads: { videoId: string; startSeconds?: number }[] = [];
    time = 0;
    constructor(_container: string, options: { events: PlayerEvents }) {
      this.events = options.events;
      player = this;
      queueMicrotask(() => this.events.onReady({ target: this }));
    }
    loadVideoById(options: { videoId: string; startSeconds?: number }) {
      this.loads.push(options);
    }
    getPlayerState() {
      return 1;
    }
    getCurrentTime() {
      return this.time;
    }
    getPlaybackRate() {
      return 1;
    }
    playVideo() {}
    pauseVideo() {}
    seekTo() {}
    setVolume() {}
    unMute() {}
    destroy() {}
  }
  const original = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { YT: { Player } },
  });
  const source = new YouTubeSource("player");
  const errors: AudioSourceError[] = [];
  source.events.addEventListener("error", (event) => {
    errors.push((event as CustomEvent<AudioSourceError>).detail);
  });
  try {
    await source.load("abcdefghijk");
    if (!player) throw new Error("No YouTube player");
    source.play();
    player.time = 92;
    source.sampleTime();
    for (let i = 0; i < 3; i++)
      player.events.onError({ data: 5, target: player });
    expect(errors).toHaveLength(0);
    expect(player.loads.map((load) => load.startSeconds)).toEqual([
      92, 92.5, 94.5,
    ]);
    player.events.onError({ data: 5, target: player });
    expect(errors[0]).toMatchObject({ code: 5 });
    source.pause();
    source.seek(0);
    player.events.onError({ data: 5, target: player });
    expect(errors).toHaveLength(2);
  } finally {
    source.destroy();
    if (original) Object.defineProperty(globalThis, "window", original);
    else Reflect.deleteProperty(globalThis, "window");
  }
});
