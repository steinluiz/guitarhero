import { expect, test } from "bun:test";
import { MissSounds } from "./miss-sounds.ts";

interface PlayedClip {
  buffer: AudioBuffer | null;
  gain: number;
  disconnected: boolean;
}

function withFakeAudio(options: {
  initialState?: AudioContextState;
  resumeResult?: "running" | "suspended" | "reject";
  throwOnConstruct?: boolean;
}) {
  const played: PlayedClip[] = [];
  let resumeCalls = 0;
  let closeCalls = 0;
  let nextBufferId = 0;
  const originalAudioContext = Object.getOwnPropertyDescriptor(
    globalThis,
    "AudioContext",
  );
  const originalFetch = Object.getOwnPropertyDescriptor(globalThis, "fetch");

  class FakeAudioContext {
    state: AudioContextState = options.initialState ?? "running";
    destination = {};
    currentTime = 1;
    sampleRate = 48000;
    createBuffer(_channels: number, length: number) {
      return { getChannelData: () => new Float32Array(length) };
    }

    gainNode = {
      gain: { value: 1 },
      connect() {},
    };
    constructor() {
      if (options.throwOnConstruct) throw new Error("No audio device");
    }
    createGain() {
      return this.gainNode;
    }
    createBufferSource() {
      const gain = this.gainNode;
      const source = {
        buffer: null as AudioBuffer | null,
        onended: null as (() => void) | null,
        connect() {},
        disconnect() {
          if (record) record.disconnected = true;
        },
        start() {
          record = {
            buffer: source.buffer,
            gain: gain.gain.value,
            disconnected: false,
          };
          played.push(record);
          source.onended?.();
        },
      };
      let record: PlayedClip | undefined;
      return source;
    }
    async decodeAudioData() {
      return { id: ++nextBufferId } as unknown as AudioBuffer;
    }
    async resume() {
      resumeCalls++;
      await Promise.resolve();
      if (options.resumeResult === "reject") throw new Error("NotAllowedError");
      if (options.resumeResult !== "suspended") this.state = "running";
    }
    async close() {
      closeCalls++;
      this.state = "closed";
    }
  }

  Object.defineProperty(globalThis, "AudioContext", {
    configurable: true,
    value: FakeAudioContext,
  });
  Object.defineProperty(globalThis, "fetch", {
    configurable: true,
    value: async () =>
      ({
        ok: true,
        arrayBuffer: async () => new ArrayBuffer(8),
      }) as Response,
  });

  return {
    played,
    get resumeCalls() {
      return resumeCalls;
    },
    get closeCalls() {
      return closeCalls;
    },
    restore() {
      if (originalAudioContext)
        Object.defineProperty(globalThis, "AudioContext", originalAudioContext);
      else Reflect.deleteProperty(globalThis, "AudioContext");
      if (originalFetch)
        Object.defineProperty(globalThis, "fetch", originalFetch);
      else Reflect.deleteProperty(globalThis, "fetch");
    },
  };
}

async function flush() {
  for (let i = 0; i < 6; i++) await Promise.resolve();
}

test("MissSounds follows volume, avoids consecutive repeats and degrades when AudioContext fails", async () => {
  const broken = withFakeAudio({ throwOnConstruct: true });
  try {
    const silent = new MissSounds(() => 80);
    silent.play();
    silent.destroy();
    expect(broken.played).toHaveLength(0);
  } finally {
    broken.restore();
  }

  let volume = 80;
  const env = withFakeAudio({ initialState: "running" });
  const sounds = new MissSounds(() => volume);
  try {
    await flush();
    for (let i = 0; i < 20; i++) sounds.play();
    expect(env.played).toHaveLength(20);
    for (let i = 1; i < env.played.length; i++) {
      expect(env.played[i]?.buffer).not.toBe(env.played[i - 1]?.buffer);
    }
    expect(env.played[0]?.gain).toBeCloseTo(0.8);
    expect(env.played[0]?.disconnected).toBe(true);

    volume = 0;
    sounds.play();
    volume = Number.NaN;
    sounds.play();
    expect(env.played).toHaveLength(20);

    volume = 150;
    sounds.play();
    expect(env.played.at(-1)?.gain).toBe(1);

    sounds.destroy();
    sounds.play();
    expect(env.played).toHaveLength(21);
    expect(env.closeCalls).toBe(1);
  } finally {
    sounds.destroy();
    env.restore();
  }
});

test("MissSounds resumes once before starting and never queues sounds while blocked", async () => {
  const blocked = withFakeAudio({
    initialState: "suspended",
    resumeResult: "reject",
  });
  const blockedSounds = new MissSounds(() => 100);
  try {
    await flush();
    blockedSounds.play();
    blockedSounds.play();
    await flush();
    expect(blocked.resumeCalls).toBe(1);
    expect(blocked.played).toHaveLength(0);
  } finally {
    blockedSounds.destroy();
    blocked.restore();
  }

  const resumable = withFakeAudio({
    initialState: "suspended",
    resumeResult: "running",
  });
  const sounds = new MissSounds(() => 60);
  try {
    await flush();
    // Repeated presses while resume is pending coalesce into a single play.
    sounds.play();
    sounds.play();
    expect(resumable.played).toHaveLength(0);
    await flush();
    expect(resumable.resumeCalls).toBe(1);
    expect(resumable.played).toHaveLength(1);
    expect(resumable.played[0]?.gain).toBeCloseTo(0.6);
    // Once running, subsequent presses start synchronously.
    sounds.play();
    expect(resumable.played).toHaveLength(2);
  } finally {
    sounds.destroy();
    resumable.restore();
  }
});

test("muted pick stays silent and a chord shares one low-gain transient", () => {
  const env = withFakeAudio({ initialState: "running" });
  const sounds = new MissSounds(() => 100);
  try {
    sounds.playHit(0);
    expect(env.played).toHaveLength(0);
    sounds.playHit(1);
    sounds.playHit(1);
    expect(env.played).toHaveLength(1);
    expect(env.played[0]?.gain).toBeCloseTo(0.065);
  } finally {
    sounds.destroy();
    env.restore();
  }
});
