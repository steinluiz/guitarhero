import type { Chart, Engine, Lane } from "@gh/engine";
import {
  createHighway,
  type HighwayFrame,
  type HighwayPhase,
} from "../src/index.ts";
import { itemAt } from "../src/layout.ts";
import { benchmark } from "./benchmark.ts";

type View = HighwayPhase | "record" | "scoreboard";
const scoreboard = [
  { name: "Ana", score: 15400, you: true },
  { name: "Rafa", score: 12850, you: false, finished: true },
  { name: "Bia", score: 9600, you: false, quit: true },
];
const codes = ["KeyA", "KeyS", "KeyJ", "KeyK", "KeyL"];
function dispatch(type: string, code: string) {
  window.dispatchEvent(new KeyboardEvent(type, { code, cancelable: true }));
}
type MutableFrame = { -readonly [K in keyof HighwayFrame]: HighwayFrame[K] };

export async function startDemo(
  chart: Chart,
  makeEngine: () => Engine,
  lab = false,
) {
  const template = document.querySelector<HTMLCanvasElement>("#highway");
  const phaseSelect = document.querySelector<HTMLSelectElement>("#phase");
  const start = document.querySelector<HTMLButtonElement>("#start");
  if (!template || !phaseSelect || !start)
    throw new Error("Controles da pista ausentes.");
  const select = phaseSelect;
  const highway = await createHighway({ canvas: template });
  const { canvas } = highway;
  let engine = makeEngine(),
    next = 0,
    origin = 0,
    raf = 0,
    view: View = "idle",
    song = 0;
  let clock = 0,
    now = 0,
    measuring = false,
    previous = -1;
  const intervals: number[] = [];
  const release = new Float64Array(5);
  const held = Array<boolean>(5).fill(false);
  const frame: MutableFrame = {
    nowMs: 0,
    songTimeMs: 0,
    lookaheadMs: 1200,
    phase: "idle",
    mode: "play",
    notes: engine.notes,
    phrases: engine.phrases,
    beats: chart.beats,
    sections: chart.sections,
    heldLanes: held,
    stats: engine.liveStats,
    progress: 0,
    countdownRemainingMs: 0,
    loadingElapsedMs: 0,
    offsetLabelMs: null,
    recordedCount: 0,
    scoreboard: null,
  };
  function keyboard(e: KeyboardEvent) {
    const lane = codes.indexOf(e.code) as Lane;
    if (e.code === "Space" && e.type === "keydown")
      engine.queue({ t: song, kind: "power" });
    if (lane < 0) return;
    if (view === "record" && held[lane] && e.type === "keyup")
      frame.recordedCount++;
    held[lane] = e.type === "keydown";
    if (held[lane]) highway.pressLane(lane, now);
    if (view !== "record")
      engine.queue({ t: song, lane, kind: held[lane] ? "down" : "up" });
  }
  window.addEventListener("keydown", keyboard);
  window.addEventListener("keyup", keyboard);
  function autoplay() {
    for (let i = 0; i < 5; i++)
      if (held[i] && song >= itemAt(release, i))
        dispatch("keyup", itemAt(codes, i));
    while (next < chart.notes.length && itemAt(chart.notes, next).t <= song) {
      const n = itemAt(chart.notes, next++);
      if (held[n.lane]) dispatch("keyup", itemAt(codes, n.lane));
      dispatch("keydown", itemAt(codes, n.lane));
      release[n.lane] =
        n.t + Math.max(32, lab && n.lane === 4 ? n.len / 2 : n.len);
    }
    if (frame.stats.power >= 0.5 && !frame.stats.powerActive)
      dispatch("keydown", "Space");
  }
  function draw() {
    frame.phase = view === "scoreboard" || view === "record" ? "playing" : view;
    frame.mode = view === "record" ? "record" : "play";
    frame.nowMs = now;
    frame.songTimeMs = song;
    frame.notes = engine.notes;
    frame.phrases = engine.phrases;
    frame.progress = song / engine.lastNoteEnd;
    frame.offsetLabelMs = view === "record" ? -1336 : null;
    frame.scoreboard = view === "scoreboard" ? scoreboard : null;
    highway.render(frame);
  }
  function tick(ts: number) {
    now = performance.now();
    const elapsed = Math.max(0, ts - origin);
    if (view === "countdown") {
      frame.countdownRemainingMs = 3000 - elapsed;
      song = 1336 - Math.max(0, frame.countdownRemainingMs);
      if (elapsed >= 3000) {
        view = "playing";
        origin = ts;
        clock = 1336;
        select.value = view;
      }
    } else if (view === "loading") frame.loadingElapsedMs = elapsed;
    if (view === "playing" || view === "record" || view === "scoreboard") {
      song = clock + Math.max(0, ts - origin);
      if (song > engine.endTime) {
        highway.pushEvents(engine.update(song), now);
        if (measuring) {
          performance.mark("baseline-end");
          const stats = engine.stats;
          Object.assign(window, {
            baselineResult: {
              frames: intervals,
              notes: engine.notes.length,
              lastNoteEnd: engine.lastNoteEnd / 1000,
              counts: { hit: stats.hits, miss: stats.misses },
              score: stats.score,
              lastSongTime: song / 1000,
            },
          });
          measuring = false;
        }
        view = "ended";
        draw();
        return;
      }
      if (measuring) {
        const tick = Math.round(performance.now() * 10);
        if (previous < 0) performance.mark("baseline-start");
        else intervals.push(tick - previous);
        previous = tick;
      }
      autoplay();
    }
    const events = engine.update(song);
    if (view !== "record") highway.pushEvents(events, now);
    draw();
    raf = requestAnimationFrame(tick);
  }
  function reset() {
    cancelAnimationFrame(raf);
    engine = makeEngine();
    next = 0;
    release.fill(0);
    held.fill(false);
    frame.stats = engine.liveStats;
    measuring = false;
    previous = -1;
    intervals.length = 0;
  }
  // Frozen states use the real chart and identical HUD inputs in both screenshot drivers.
  function show(state: View, time: number, animate = false) {
    reset();
    view = state;
    select.value = state;
    now = performance.now();
    song = state === "countdown" ? (animate ? -1664 : -664) : time;
    clock = song;
    origin = now;
    const target = song;
    const playPreview =
      state === "playing" || state === "scoreboard" || state === "paused";
    const from = playPreview ? target - 4200 : target;
    while (next < chart.notes.length && itemAt(chart.notes, next).t < from)
      next++;
    if (playPreview) {
      // Rehearse four seconds of the same chart before freezing a preview.
      const displayNow = now;
      for (let t = from; t <= target; t += 20) {
        song = t;
        now = displayNow - (target - t);
        autoplay();
        const events = engine.update(t);
        if (target - t < 600) {
          highway.pushEvents(events, now);
          draw();
        }
      }
      song = target;
      now = displayNow;
    }
    engine.update(target);
    frame.countdownRemainingMs = animate ? 3000 : 2000;
    frame.loadingElapsedMs = 0;
    frame.recordedCount = animate ? 0 : 18;
    draw();
    if (animate && state !== "idle" && state !== "paused")
      raf = requestAnimationFrame(tick);
  }
  function begin() {
    if (lab) show("playing", 0, true);
    else show("countdown", -1664, true);
    measuring = true;
  }
  select.addEventListener("change", () => {
    const target = select.value as View;
    if (target === "paused" && view === "playing") {
      cancelAnimationFrame(raf);
      view = "paused";
      measuring = false;
      draw();
    } else if (target === "playing" && view === "paused") {
      view = "playing";
      origin = performance.now();
      clock = song;
      raf = requestAnimationFrame(tick);
    } else show(target, Math.max(song, 63000), true);
  });
  start.addEventListener("click", begin);
  const observer = new ResizeObserver(() => {
    const r = canvas.getBoundingClientRect();
    highway.resize(r.width, r.height);
    draw();
  });
  observer.observe(canvas);
  window.addEventListener(
    "pagehide",
    () => {
      observer.disconnect();
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", keyboard);
      window.removeEventListener("keyup", keyboard);
      highway.destroy();
    },
    { once: true },
  );
  Object.assign(window, {
    highwayDemo: {
      show,
      begin,
      benchmark: (fps: number) => benchmark(frame, fps),
    },
  });
  show("idle", 0);
  start.disabled = false;
}
