import type { Beat } from "@gh/engine";
import { useEffect, useRef, useState } from "react";
import { SONGS } from "../../../song-catalog.ts";
import type { AudioSource } from "../audio/index.ts";
import { errorText, ui } from "../i18n/index.ts";
import { isKeyboardControl } from "../input/keyboard.ts";
import type { Settings } from "../storage/index.ts";
import { loadOfficial, updateSettings } from "./library.ts";

const PERIOD = 600;
const QUANTUM = 1000 / 60;

/** Inspect both edges of each tap so a regular tapping tempo isn't mistaken for a timer quantum. */
export function coarsened(timestamps: readonly number[]) {
  const deltas = timestamps
    .slice(1)
    .map((t, i) => t - (timestamps[i] ?? t))
    .filter((t) => t > 0);
  return (
    deltas.length >= 8 &&
    new Set(deltas.map((t) => Math.round(t / QUANTUM))).size >= 3 &&
    deltas.filter((t) => Math.abs(t - Math.round(t / QUANTUM) * QUANTUM) < 0.3)
      .length >=
      0.9 * deltas.length
  );
}

function measurement(samples: readonly number[]) {
  const values = [...samples].sort((a, b) => a - b);
  const trim = Math.floor(values.length / 7);
  const middle = values.slice(trim, values.length - trim);
  return {
    offset: Math.round(middle.reduce((sum, t) => sum + t, 0) / middle.length),
    spread: Math.round((middle.at(-1) ?? 0) - (middle[0] ?? 0)),
  };
}

// Return signed time since the nearest MIDI beat and the local beat period.
function beatAt(time: number, beats: readonly Beat[]) {
  let lo = 0,
    hi = beats.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((beats[mid]?.t ?? Infinity) < time) lo = mid + 1;
    else hi = mid;
  }
  const a = beats[lo - 1]?.t,
    b = beats[lo]?.t;
  if (a === undefined || b === undefined || a === b) return null;
  return { delta: time - a < b - time ? time - a : time - b, period: b - a };
}

export function Calibration({
  audio,
  settings,
  back,
}: {
  audio: AudioSource<string>;
  settings: Settings;
  back: () => void;
}) {
  const [mode, setMode] = useState<"input" | "audio">("input");
  const [input, setInput] = useState(settings.inputLatencyMs);
  const [visual, setVisual] = useState(settings.visualOffsetMs);
  const [audioOffset, setAudioOffset] = useState(settings.audioLatencyMs);
  const [samples, setSamples] = useState<number[]>([]);
  const [coarse, setCoarse] = useState(false);
  const [error, setError] = useState("");
  const tapButton = useRef<HTMLButtonElement>(null);
  const marker = useRef<HTMLSpanElement>(null);
  const clock = useRef<
    (ts: number) => { delta: number; period: number } | null
  >(() => null);
  const timestamps = useRef<number[]>([]);
  const offsets = useRef({ visual, audioOffset });
  useEffect(() => {
    offsets.current = { visual, audioOffset };
  }, [visual, audioOffset]);
  useEffect(() => {
    let active = true;
    let frame = 0;
    const origin = performance.now() + PERIOD;
    const song = SONGS[0];
    const onError = (event: Event) =>
      setError(errorText((event as CustomEvent<Error>).detail));
    audio.events.addEventListener("error", onError);
    clock.current = (ts) => ({
      delta: ts - origin - Math.round((ts - origin) / PERIOD) * PERIOD,
      period: PERIOD,
    });
    if (mode === "audio" && song) {
      clock.current = () => null;
      // Use the calibrated catalog recording and its beat map so taps travel through the song's actual output path.
      void Promise.all([audio.load(song.videoId), loadOfficial(song)])
        .then(([, data]) => {
          if (!active) return;
          const beats = data?.charts.expert?.beats;
          if (!beats?.length) throw new Error(ui.noChart);
          audio.seek(16000);
          audio.play();
          clock.current = (ts) => {
            const sample = audio.sampleTime();
            if (!sample) return null;
            return beatAt(
              (sample.sourceTime +
                (ts - sample.perf) * sample.rate -
                song.offsetMs) /
                (song.videoRate ?? 1),
              beats,
            );
          };
        })
        .catch((e) => {
          if (active) setError(errorText(e));
        });
    }
    function draw(ts: number) {
      const beat = clock.current(
        ts +
          (mode === "audio"
            ? offsets.current.visual - offsets.current.audioOffset
            : 0),
      );
      if (marker.current) {
        marker.current.hidden = !beat;
        if (beat)
          marker.current.style.left = `${50 + (100 * beat.delta) / beat.period}%`;
      }
      frame = requestAnimationFrame(draw);
    }
    frame = requestAnimationFrame(draw);
    return () => {
      active = false;
      audio.events.removeEventListener("error", onError);
      cancelAnimationFrame(frame);
      if (mode === "audio") audio.pause();
    };
  }, [mode, audio]);
  function edge(ts: number) {
    timestamps.current.push(ts);
    if (timestamps.current.length > 80) timestamps.current.shift();
    if (coarsened(timestamps.current)) setCoarse(true);
  }
  function tap(ts: number) {
    edge(ts);
    const beat = clock.current(ts);
    if (!beat) return;
    const delta = beat.delta - (mode === "audio" ? input : 0);
    const next = [...samples.slice(-41), delta];
    setSamples(next);
    const result = measurement(next);
    if (mode === "input") setInput(result.offset);
    else setAudioOffset(result.offset);
  }
  useEffect(() => {
    const capturesSpace = (e: KeyboardEvent) =>
      e.code === "Space" &&
      (e.target === tapButton.current || !isKeyboardControl(e.target));
    const down = (e: KeyboardEvent) => {
      if (capturesSpace(e)) {
        e.preventDefault();
        if (!e.repeat) tap(e.timeStamp);
      }
    };
    const up = (e: KeyboardEvent) => {
      if (capturesSpace(e)) edge(e.timeStamp);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  });
  const switchMode = (next: typeof mode) => {
    setMode(next);
    setSamples([]);
    setError("");
  };
  return (
    <div id="calibration" className="overlay">
      <div className="panel small paper">
        <h2>{ui.calibration}</h2>
        <div className="segmented">
          <button
            type="button"
            className={mode === "input" ? "active" : ""}
            aria-pressed={mode === "input"}
            onClick={() => switchMode("input")}
          >
            {ui.tapVisual}
          </button>
          <button
            type="button"
            className={mode === "audio" ? "active" : ""}
            aria-pressed={mode === "audio"}
            onClick={() => switchMode("audio")}
          >
            {ui.tapAudio}
          </button>
        </div>
        <p className="muted">
          {mode === "input" ? ui.inputHelp : ui.audioHelp}
        </p>
        <div className="calibration-line">
          <span ref={marker} className="calibration-marker" />
        </div>
        <button
          type="button"
          ref={tapButton}
          onPointerDown={(e) => tap(e.timeStamp)}
          onPointerUp={(e) => edge(e.timeStamp)}
          onClick={(e) => {
            if (e.detail === 0) tap(e.timeStamp);
          }}
        >
          {ui.tap}
        </button>
        <p className="hint">
          {ui.inputLatency} {input} ms · {ui.audioLatency} {audioOffset} ms
        </p>
        {!!samples.length && (
          <p className="hint">
            {ui.spread(samples.length, measurement(samples).spread)}
          </p>
        )}
        {coarse && (
          <p role="status" className="hint error">
            {ui.coarse}
          </p>
        )}
        {error && (
          <p role="alert" className="hint error">
            {error}
          </p>
        )}
        <label className="field">
          {ui.visualOffset} {visual} ms
          <input
            type="range"
            min="-300"
            max="300"
            step="1"
            value={visual}
            onChange={(e) => setVisual(e.currentTarget.valueAsNumber)}
          />
        </label>
        {mode === "audio" && <p className="hint">{ui.visualHelp}</p>}
        <div className="actions column">
          <button
            className="primary"
            type="button"
            onClick={() => {
              updateSettings({
                inputLatencyMs: input,
                audioLatencyMs: audioOffset,
                visualOffsetMs: visual,
                calibrated: true,
              });
              back();
            }}
          >
            {ui.save}
          </button>
          <button type="button" onClick={back}>
            {ui.cancel}
          </button>
        </div>
      </div>
    </div>
  );
}
