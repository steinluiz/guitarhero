import type { YouTubePlayer } from "../audio/youtube.ts";

type Poll = "raf" | "interval";
type Row = [Poll, number, number | null, number | null, number | null];
type Command = {
  wallMs: number;
  sampleIndex: number;
  name: string;
  targetS?: number;
  ready: boolean;
};
type Key = [string, number];
interface Capture {
  userAgent: string;
  timeOrigin: number;
  startMs: number;
  durationMs: number;
  intervalMs: number;
  sampleColumns: string[];
  samples: Row[];
  events: [number, string, unknown][];
  commands: Command[];
  keyEvents: Key[];
  endMs?: number;
  summary?: ReturnType<typeof summarize>;
}
const PLAYING = 1;

function distribution(values: number[]) {
  if (!values.length) return null;
  const sorted = values.slice().sort((a, b) => a - b);
  const percentile = (q: number) => sorted[Math.ceil(q * sorted.length) - 1];
  return {
    n: sorted.length,
    p50: percentile(0.5),
    p95: percentile(0.95),
    p99: percentile(0.99),
    min: sorted[0],
    max: sorted.at(-1),
  };
}

function summarizePoll(rows: Row[]) {
  const first = rows[0],
    last = rows.at(-1);
  if (!first || !last) return null;
  const [, start, source, state, rate] = first;
  const [, end, lastSource] = last;
  const result = {
    n: rows.length,
    startMs: start,
    endMs: end,
    firstSourceS: source,
    lastSourceS: lastSource,
  };
  if (
    source === null ||
    rate === null ||
    state !== PLAYING ||
    !Number.isFinite(rate) ||
    rows.some((row) => !Number.isFinite(row[2]))
  )
    return result;

  const steps = [];
  const intervals = [];
  const residuals: number[] = [];
  let previousSource = source;
  let previousChange: number | undefined;
  let sumX = 0,
    sumY = 0;
  for (const [, wall, seconds] of rows) {
    if (seconds === null) continue;
    if (seconds !== previousSource) {
      steps.push((seconds - previousSource) * 1000);
      if (previousChange !== undefined) intervals.push(wall - previousChange);
      previousChange = wall;
      previousSource = seconds;
    }
    const x = wall - start;
    const y = (seconds - source) * 1000 - x * rate;
    residuals.push(y);
    sumX += x;
    sumY += y;
  }
  const meanX = sumX / rows.length;
  const meanY = sumY / rows.length;
  let xx = 0,
    xy = 0;
  rows.forEach((row, i) => {
    const dx = row[1] - start - meanX;
    xx += dx * dx;
    xy += dx * ((residuals[i] ?? meanY) - meanY);
  });
  const slope = xx ? xy / xx : null;
  const noise = residuals.map((y, i) =>
    Math.abs(
      y - meanY - (slope ?? 0) * ((rows[i]?.[1] ?? start) - start - meanX),
    ),
  );
  return {
    ...result,
    cadenceMs: distribution(intervals),
    stepMs: distribution(steps),
    errorMs: distribution(residuals),
    endErrorMs: residuals.at(-1),
    driftMsPerMinute: slope === null ? null : slope * 60000,
    detrendedAbsJitterMs: slope === null ? null : distribution(noise),
  };
}

function summarize(samples: Row[], commands: Command[], keyEvents: Key[]) {
  // A state/rate transition seen by either sampler also delimits the other sampler's run.
  const breaks = new Set(commands.map((c) => c.sampleIndex));
  const segments = [];
  for (let i = 0; i < samples.length; ) {
    const sample = samples[i];
    if (!sample) break;
    const [, , , state, rate] = sample;
    let j = i + 1;
    while (
      j < samples.length &&
      !breaks.has(j) &&
      samples[j]?.[3] === state &&
      samples[j]?.[4] === rate
    )
      j++;
    const rows = samples.slice(i, j);
    const polls: Partial<Record<Poll, ReturnType<typeof summarizePoll>>> = {};
    for (const kind of ["raf", "interval"] as const) {
      const stream = rows.filter((row) => row[0] === kind);
      if (stream.length) polls[kind] = summarizePoll(stream);
    }
    segments.push({ firstSample: i, state, rate, polls });
    i = j;
  }
  const keyDeltaHistogramMs: Record<string, number> = {};
  let previousTime: number | undefined;
  for (const [, time] of keyEvents) {
    const previous = previousTime;
    previousTime = time;
    if (previous === undefined) continue;
    const delta = (time - previous).toFixed(1);
    keyDeltaHistogramMs[delta] = (keyDeltaHistogramMs[delta] ?? 0) + 1;
  }
  return { segments, keyDeltaHistogramMs };
}

export function installClockHarness(getPlayer: () => YouTubePlayer | null) {
  let capture: Capture | undefined;
  let last: Capture | undefined;
  let timer: number, interval: number, frame: number;
  let observed: YouTubePlayer | null = null;
  const listeners: Record<string, (e: { data?: unknown }) => void> = {};
  const eventNames = [
    "onStateChange",
    "onPlaybackRateChange",
    "onError",
    "onAutoplayBlocked",
  ];

  function sample(kind: Poll) {
    const p = getPlayer();
    if (!capture) return;
    const wall = performance.now();
    capture.samples.push([
      kind,
      wall,
      p?.getCurrentTime() ?? null,
      p?.getPlayerState() ?? null,
      p?.getPlaybackRate() ?? null,
    ]);
    if (p && !observed) {
      observed = p;
      for (const name of eventNames) {
        const listener = (e: { data?: unknown }) =>
          capture?.events.push([performance.now(), name, e.data ?? null]);
        listeners[name] = listener;
        p.addEventListener(name, listener);
      }
    }
  }

  function onFrame() {
    sample("raf");
    frame = requestAnimationFrame(onFrame);
  }

  function onKey(e: KeyboardEvent) {
    if (e.isTrusted) capture?.keyEvents.push([e.type, e.timeStamp]);
  }

  function stop() {
    if (!capture) return last;
    clearTimeout(timer);
    clearInterval(interval);
    cancelAnimationFrame(frame);
    for (const type of ["keydown", "keyup"] as const)
      window.removeEventListener(type, onKey, true);
    for (const [name, listener] of Object.entries(listeners))
      observed?.removeEventListener(name, listener);
    observed = null;
    capture.endMs = performance.now();
    capture.summary = summarize(
      capture.samples,
      capture.commands,
      capture.keyEvents,
    );
    last = capture;
    capture = undefined;
    return last;
  }

  function start({ durationMs = 30000, intervalMs = 10 } = {}) {
    if (capture) throw Error("A capture is already running");
    for (const ms of [durationMs, intervalMs]) {
      if (!Number.isInteger(ms) || ms < 1 || ms > 2147483647)
        throw RangeError("Use positive integer milliseconds");
    }
    capture = {
      userAgent: navigator.userAgent,
      timeOrigin: performance.timeOrigin,
      startMs: performance.now(),
      durationMs,
      intervalMs,
      sampleColumns: ["poll", "wallMs", "sourceS", "state", "rate"],
      samples: [],
      events: [],
      commands: [],
      keyEvents: [],
    };
    for (const type of ["keydown", "keyup"] as const)
      window.addEventListener(type, onKey, true);
    frame = requestAnimationFrame(onFrame);
    interval = window.setInterval(() => sample("interval"), intervalMs);
    timer = window.setTimeout(stop, durationMs);
  }

  function command(
    name: string,
    apply: (player: YouTubePlayer) => void,
    targetS?: number,
  ) {
    const p = getPlayer();
    capture?.commands.push({
      wallMs: performance.now(),
      sampleIndex: capture.samples.length,
      name,
      ...(targetS !== undefined ? { targetS } : {}),
      ready: !!p,
    });
    if (p) apply(p);
    return !!p;
  }

  const harness = {
    start,
    stop,
    get ready() {
      return !!getPlayer();
    },
    get running() {
      return !!capture;
    },
    get latest() {
      return capture?.samples.at(-1);
    },
    get result() {
      return last;
    },
    playMuted: () =>
      command("playMuted", (p) => {
        p.mute();
        p.playVideo();
      }),
    pause: () => command("pause", (p) => p.pauseVideo()),
    seek: (seconds: number) =>
      command("seek", (p) => p.seekTo(seconds, true), seconds),
    download() {
      const result = stop();
      if (!result) throw Error("Start a capture first");
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(result)], { type: "application/json" }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = "yt-clock.json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
  };
  const page = window as Window & { ytClock?: typeof harness };
  page.ytClock = harness;
  return () => {
    stop();
    if (page.ytClock === harness) delete page.ytClock;
  };
}
