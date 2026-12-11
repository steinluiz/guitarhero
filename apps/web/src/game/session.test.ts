import { expect, test } from "bun:test";
import { normalizeChart, parseJsonChart } from "@gh/charts";
import type { EngineEvent } from "@gh/engine";
import type { Highway, HighwayFrame } from "@gh/highway";
import type { AudioSource, AudioState } from "../audio/source.ts";
import {
  type FrameScheduler,
  type GameResult,
  GameSession,
} from "./session.ts";

class FakeFrames implements FrameScheduler {
  time = 0;
  private nextHandle = 0;
  private readonly callbacks = new Map<number, FrameRequestCallback>();

  now = () => this.time;

  request(callback: FrameRequestCallback): number {
    this.callbacks.set(++this.nextHandle, callback);
    return this.nextHandle;
  }

  cancel(handle: number): void {
    this.callbacks.delete(handle);
  }

  step(perfMs: number): void {
    this.time = perfMs;
    const queued = [...this.callbacks.values()];
    this.callbacks.clear();
    for (const callback of queued) callback(perfMs);
  }
}

class FakeAudio implements AudioSource {
  readonly events = new EventTarget();
  readonly calls: (string | number)[] = [];
  audioState: AudioState = "cued";
  sourceTime = 0;
  private readonly frames: FakeFrames;

  constructor(frames: FakeFrames) {
    this.frames = frames;
  }

  async load(): Promise<void> {}
  warmUp(): void {
    this.setMuted(true);
    this.seek(0);
    this.play();
  }
  play(): void {
    this.calls.push("play");
  }
  pause(): void {
    this.calls.push("pause");
    this.audioState = "paused";
  }
  seek(time: number): void {
    this.calls.push(time);
  }
  state(): AudioState {
    return this.audioState;
  }
  sampleTime() {
    return { perf: this.frames.time, sourceTime: this.sourceTime, rate: 1 };
  }
  setVolume(): void {}
  setMuted(muted: boolean): void {
    this.calls.push(muted ? "mute" : "unmute");
  }
  destroy(): void {}
}

function testSession() {
  const frames = new FakeFrames();
  const audio = new FakeAudio(frames);
  const keys = new EventTarget();
  const canvas = new EventTarget();
  const renders: HighwayFrame[] = [];
  const events: EngineEvent[] = [];
  const presses: number[] = [];
  const highway: Highway = {
    resize() {},
    render: (frame) => {
      renders.push({ ...frame });
    },
    pressLane: (lane) => {
      presses.push(lane);
    },
    pushEvents: (batch) => {
      events.push(...batch);
    },
    destroy() {},
  };
  const game = new GameSession({
    audio,
    highway,
    frames,
    keyboardTarget: keys,
    canvas: canvas as HTMLCanvasElement,
  });
  const key = (type: "keydown" | "keyup", code: string, time: number) => {
    const event = new Event(type, { cancelable: true });
    Object.defineProperties(event, {
      code: { value: code },
      timeStamp: { value: time },
    });
    keys.dispatchEvent(event);
  };
  return { frames, audio, game, canvas, renders, events, presses, key };
}

const CHART = normalizeChart({ notes: [{ t: 120, len: 1000, lane: 0 }] });

test("warms up, retries play, moves notes during count-in, freezes on resume and ends at chart cutoff", () => {
  const { frames, audio, game, canvas, renders, events, presses, key } =
    testSession();
  const ended: GameResult[] = [];
  game.start({
    mode: "play",
    chart: CHART,
    onEnd: (result) => ended.push(result),
  });
  expect(audio.calls).toEqual(["mute", 0, "play"]);
  frames.step(999);
  expect(audio.calls).toHaveLength(3);
  frames.step(1000);
  expect(audio.calls.slice(-2)).toEqual(["mute", "play"]);
  canvas.dispatchEvent(new Event("click"));
  expect(audio.calls.slice(-2)).toEqual(["mute", "play"]);
  audio.audioState = "buffering";
  frames.step(2100);
  expect(audio.calls).toHaveLength(7);
  audio.audioState = "playing";
  frames.step(2200);
  expect(audio.calls.slice(-3)).toEqual(["pause", 0, "unmute"]);
  expect(game.phase).toBe("countdown");
  expect(renders.at(-1)?.songTimeMs).toBe(-3000);
  frames.step(3200);
  expect(renders.at(-1)?.songTimeMs).toBe(-2000);
  expect(renders.at(-1)?.countdownRemainingMs).toBe(2000);
  frames.step(5200);
  expect(game.phase).toBe("starting");
  audio.audioState = "playing";
  audio.sourceTime = 20;
  frames.step(5220);
  key("keydown", "KeyA", 5320);
  audio.sourceTime = 160;
  frames.step(5360);
  expect(events).toContainEqual({ type: "hit", t: 120, noteIndex: 0, lane: 0 });
  expect(presses).toEqual([0]);
  key("keydown", "Escape", 5360);
  expect(game.phase).toBe("paused");
  const frozen = game.clock.map(5360);
  frames.step(6300);
  game.resume();
  frames.step(9000);
  expect(game.phase).toBe("countdown");
  expect(renders.at(-1)?.songTimeMs).toBe(frozen);
  frames.step(9300);
  audio.audioState = "playing";
  audio.sourceTime = frozen;
  frames.step(9316);
  audio.sourceTime = 3621;
  frames.step(13000);
  expect(game.phase).toBe("ended");
  expect(ended[0]?.stats.hits).toBe(1);
  game.destroy();
});

test("uses the legacy recording threshold and exports an importable chart with offset changes", () => {
  const { frames, audio, game, key, renders } = testSession();
  const offsets: number[] = [];
  game.start({
    mode: "record",
    difficulty: "medium",
    videoId: "abcdefghijk",
    adjustableOffset: true,
    onOffsetChange: (offset) => offsets.push(offset),
  });
  audio.audioState = "playing";
  frames.step(1);
  frames.step(3001);
  audio.audioState = "playing";
  audio.sourceTime = 1;
  frames.step(3002);
  key("keydown", "ArrowUp", 3020);
  key("keydown", "PageDown", 3030);
  key("keydown", "Digit1", 3101);
  key("keyup", "Digit1", 3351);
  key("keydown", "Digit2", 3401);
  audio.sourceTime = 500;
  frames.step(3501);
  key("keyup", "Digit2", 3652);
  audio.sourceTime = 700;
  frames.step(3701);
  expect(offsets).toEqual([10, -240]);
  expect(renders.at(-1)?.recordedCount).toBe(2);
  expect(renders.at(-1)?.offsetLabelMs).toBe(-240);
  audio.audioState = "ended";
  frames.step(3710);
  expect(game.phase).toBe("ended");
  const parsed = parseJsonChart(game.exportRecording());
  expect(parsed.videoId).toBe("abcdefghijk");
  expect(parsed.offsetMs).toBe(-240);
  expect(parsed.charts.medium?.notes).toEqual([
    { t: 340, lane: 0, len: 0 },
    { t: 640, lane: 1, len: 251 },
  ]);
  game.destroy();
});

test("seeks after a late multiplayer warmup, restores the replay and quits with Esc", () => {
  const { frames, audio, game, key } = testSession();
  const ended: GameResult[] = [];
  let ready = 0;
  game.start({
    mode: "play",
    chart: CHART,
    multiplayer: {
      onReady: () => {
        ready++;
      },
      onInput() {},
    },
    onEnd: (result) => ended.push(result),
  });
  game.startAt(3500);
  audio.audioState = "playing";
  frames.step(3800);
  expect(ready).toBe(1);
  expect(game.phase).toBe("countdown");
  frames.step(3801);
  expect(audio.calls.slice(-2)).toEqual([301, "play"]);
  audio.audioState = "playing";
  audio.sourceTime = 320;
  frames.step(3820);
  game.restore({
    startAt: 3500,
    ackedInputs: [{ kind: "down", lane: 0, t: 120 }],
  });
  expect(game.stats.hits).toBe(1);
  expect(audio.calls.slice(-3)).toEqual(["pause", 320, "play"]);
  key("keydown", "Escape", 3820);
  expect(game.phase).toBe("ended");
  expect(ended[0]?.quit).toBe(true);
  expect(ended[0]?.quitAt).toBe(320);
  expect(ended[0]?.stats.score).toBe(56);
  game.destroy();
});

test("a stale PLAYING sample freezes judgment until the audio position changes", () => {
  const { frames, audio, game, renders, key } = testSession();
  game.start({
    mode: "play",
    chart: normalizeChart({
      notes: [{ t: 850, lane: 0, len: 0 }],
    }),
  });
  audio.audioState = "playing";
  frames.step(0);
  frames.step(3000);
  audio.audioState = "playing";
  frames.step(3001);
  frames.step(3600);
  expect(renders.at(-1)).toMatchObject({ waiting: true, songTimeMs: 500 });
  key("keydown", "KeyA", 3600);
  key("keyup", "KeyA", 3601);
  frames.step(4000);
  expect(renders.at(-1)).toMatchObject({ waiting: true, songTimeMs: 500 });
  expect(game.stats.misses).toBe(0);
  audio.sourceTime = 850;
  frames.step(4100);
  expect(renders.at(-1)).toMatchObject({ waiting: false, songTimeMs: 850 });
  key("keydown", "KeyA", 4100);
  frames.step(4101);
  expect(game.stats.hits).toBe(1);
  game.destroy();
});

test("blocked countdown playback retries and the canvas seeks to the shared start position", () => {
  const { frames, audio, game, canvas } = testSession();
  game.start({
    mode: "play",
    chart: CHART,
    multiplayer: { onReady() {}, onInput() {} },
  });
  game.startAt(3500);
  audio.audioState = "playing";
  frames.step(600);
  frames.step(3500);
  expect(game.phase).toBe("starting");
  frames.step(4500);
  expect(audio.calls.slice(-2)).toEqual([1000, "play"]);
  frames.step(4700);
  canvas.dispatchEvent(new Event("click"));
  expect(audio.calls.slice(-2)).toEqual([1200, "play"]);
  audio.sourceTime = 1216;
  audio.audioState = "playing";
  frames.step(4716);
  expect(game.phase).toBe("playing");
  game.destroy();
});

test("negative calibration judges hits on the same timeline on frames and restore", () => {
  const { frames, audio, game, key, events } = testSession();
  game.start({
    mode: "play",
    chart: CHART,
    offsets: { input: -150 },
    multiplayer: { onReady() {}, onInput() {} },
  });
  game.startAt(3100);
  audio.audioState = "playing";
  frames.step(200);
  key("keydown", "KeyA", 3045);
  frames.step(3045);
  expect(events).toContainEqual({ type: "hit", t: 95, noteIndex: 0, lane: 0 });
  game.restore({
    startAt: 3100,
    ackedInputs: [{ kind: "down", t: 95, lane: 0 }],
  });
  expect(game.stats.hits).toBe(1);
  game.destroy();
});

test("checkpoint drains pending countdown presses and releases held lanes", () => {
  const { frames, audio, game, key } = testSession();
  const inputs: unknown[] = [];
  game.start({
    mode: "play",
    chart: CHART,
    multiplayer: { onReady() {}, onInput: (input) => inputs.push(input) },
  });
  game.startAt(3100);
  audio.audioState = "playing";
  frames.step(200);
  frames.step(3000);
  key("keydown", "KeyA", 3000);
  game.checkpointInputs();
  expect(inputs).toEqual([
    { kind: "down", lane: 0, t: -100 },
    { kind: "up", lane: 0, t: -100 },
  ]);
  game.destroy();
});
