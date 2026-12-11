import { DIFFICULTIES, exportJsonChart } from "@gh/charts";
import type { Difficulty } from "@gh/engine";
import { useEffect, useRef } from "react";
import { SONGS } from "../../../song-catalog.ts";
import { errorText, invalidVideo, ui } from "../i18n/pt-BR.ts";
import {
  isOffsetAdjustable,
  offsetsFor,
  type Settings,
} from "../storage/index.ts";
import {
  changeOffset,
  getSettings,
  type Library,
  readChart,
  updateSettings,
} from "./library.ts";

export function SongLabel({
  song,
  symbol = "♪",
}: {
  song: { title: string; artist: string; cover?: string | undefined };
  symbol?: string;
}) {
  return (
    <>
      {song.cover ? (
        <img src={song.cover} alt="" />
      ) : (
        <span className="plus">{symbol}</span>
      )}
      <span>
        <b>{song.title}</b>
        <small>{song.artist}</small>
      </span>
    </>
  );
}
export function Difficulties({
  value,
  choose,
  id,
}: {
  value: Difficulty;
  choose?: (diff: Difficulty) => void;
  id: string;
}) {
  return (
    <div id={id} className="segmented">
      {DIFFICULTIES.map((d) => (
        <button
          type="button"
          key={d.id}
          data-diff={d.id}
          aria-pressed={value === d.id}
          className={value === d.id ? "active" : ""}
          disabled={!choose}
          onClick={() => choose?.(d.id)}
        >
          {d.label}
        </button>
      ))}
    </div>
  );
}

export type Status = { message: string; error?: boolean };
export function Hint({ status, id }: { status: Status; id: string }) {
  return (
    <p id={id} role="status" className={status.error ? "hint error" : "hint"}>
      {status.message}
    </p>
  );
}

const setlist = [
  ...SONGS,
  { id: "custom", title: ui.custom, artist: ui.youtube },
];

function navigate(event: KeyboardEvent) {
  if (
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    document.querySelector("dialog[open]") ||
    (event.target as Element | null)?.closest?.(
      "input, textarea, select, [contenteditable=true]",
    )
  )
    return;
  const vertical = event.key === "ArrowUp" || event.key === "ArrowDown";
  if (vertical || event.key === "ArrowLeft" || event.key === "ArrowRight") {
    const buttons = Array.from(
      document.querySelectorAll<HTMLButtonElement>(
        vertical ? "#songList button" : "#difficulties button",
      ),
    );
    const current = buttons.findIndex((button) =>
      button.classList.contains("active"),
    );
    const delta = event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : 1;
    event.preventDefault();
    const next = buttons[(current + delta + buttons.length) % buttons.length];
    next?.click();
    next?.focus({ preventScroll: true });
  } else if (
    event.key === "Enter" &&
    !event.repeat &&
    (event.target === document.body ||
      (event.target as Element | null)?.closest?.("#songList,#difficulties"))
  ) {
    event.preventDefault();
    document.getElementById("play")?.click();
  }
}

export function Menu({
  settings: s,
  library,
  start,
  ready,
  status,
  setStatus,
}: {
  settings: Settings;
  library: Library;
  start: (mode: "record" | "play") => void;
  ready: boolean;
  status: Status;
  setStatus: (s: Status) => void;
}) {
  const { song, chart, source, loaded } = library;
  const adjustable = isOffsetAdjustable(song.id, location.search);
  const offset = offsetsFor(s, song, adjustable).chart;
  const fileInput = useRef<HTMLInputElement>(null);
  const editor = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    window.addEventListener("keydown", navigate);
    return () => window.removeEventListener("keydown", navigate);
  }, []);
  async function importChart(file: File) {
    try {
      const parsed = await readChart(file);
      const found = DIFFICULTIES.filter(({ id }) => parsed.charts[id]);
      const fallback = found.at(-1);
      if (!fallback) throw new Error(ui.noDifficulties);
      library.addImport(song.id, parsed);
      const current = getSettings();
      if (current.songId !== song.id) return;
      updateSettings({
        source: "imported",
        difficulty: parsed.charts[current.difficulty]
          ? current.difficulty
          : fallback.id,
      });
      setStatus({ message: ui.imported(found.map((d) => d.label)) });
      editor.current?.close();
    } catch (e) {
      setStatus({ message: ui.importError(errorText(e)), error: true });
    }
  }
  function exportChart() {
    if (!chart) return;
    const blob = new Blob(
      [
        exportJsonChart(chart, {
          difficulty: s.difficulty,
          offsetMs: offset,
          ...(song.videoId ? { videoId: song.videoId } : {}),
        }),
      ],
      { type: "application/json" },
    );
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `${song.id}-${s.difficulty}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  const from =
    source === "official" ? ui.from.official(song.charter) : ui.from[source];
  const hint =
    song.chart && !loaded
      ? ui.loadingChart
      : loaded?.error
        ? ui.chartError(loaded.error)
        : chart
          ? `${from} · ${ui.notes(chart.notes.length)}`
          : song.id === "custom"
            ? ui.customHint
            : ui.noChart;
  return (
    <>
      <nav className="songlist sheet" aria-label={ui.songs}>
        <h2>
          {ui.setlist}
          <svg aria-hidden="true" viewBox="0 0 100 90">
            <path d="M13 44 66 40 86 83 52 6 24 83 91 28 8 38 60 59" />
          </svg>
        </h2>
        <ul id="songList">
          {setlist.map((item, index) => (
            <li key={item.id}>
              <button
                type="button"
                data-song={item.id}
                aria-pressed={song.id === item.id}
                className={song.id === item.id ? "active" : ""}
                onClick={() => {
                  if (item.id !== song.id) {
                    updateSettings({ songId: item.id, source: "official" });
                    setStatus({ message: "" });
                  }
                }}
              >
                <em aria-hidden="true">{String(index + 1).padStart(2, "0")}</em>
                <SongLabel song={item} symbol="+" />
                {song.id === item.id && (
                  <i className="levels" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                    <i />
                    <i />
                  </i>
                )}
              </button>
            </li>
          ))}
        </ul>
        <div className="guide">
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd> {ui.chooseSong}
          </span>
          <span>
            <kbd>←</kbd>
            <kbd>→</kbd> {ui.difficulty}
          </span>
        </div>
      </nav>
      <div className="details song-details">
        {song.id !== "custom" && (
          <div key={song.id} className="track-title" aria-live="polite">
            <h1>{song.title}</h1>
            <p>{song.artist}</p>
          </div>
        )}
        {song.id === "custom" && (
          <label className="field">
            {ui.youtube}
            <input
              id="videoUrl"
              type="text"
              spellCheck={false}
              placeholder="https://www.youtube.com/watch?v=…"
              value={s.customUrl}
              onBlur={() => {
                if (!song.videoId)
                  setStatus({ message: invalidVideo, error: true });
              }}
              onChange={(e) => {
                updateSettings({ customUrl: e.currentTarget.value });
                setStatus({ message: "" });
              }}
            />
          </label>
        )}
        <div className="field choose-level">
          <span>
            {ui.difficulty}
            {chart && ` · ${ui.notes(chart.notes.length)}`}
          </span>
          <Difficulties
            id="difficulties"
            value={s.difficulty}
            choose={(difficulty) => updateSettings({ difficulty })}
          />
        </div>
        <button
          type="button"
          className="primary"
          id="play"
          aria-label={ui.play}
          disabled={!ready || !song.videoId || !chart}
          onClick={() => start("play")}
        >
          <svg width="23" height="23" viewBox="0 0 16 16" aria-hidden="true">
            <path fill="currentColor" d="M3 1v14l12-7z" />
          </svg>
          {ui.play}
          <kbd>Enter</kbd>
        </button>
        <button
          type="button"
          id="options"
          onClick={() => editor.current?.showModal()}
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth="2"
            fill="none"
            aria-hidden="true"
          >
            <path d="M2 7h6m5 0h9M2 17h10m5 0h5" />
            <circle cx="10" cy="7" r="3" />
            <circle cx="15" cy="17" r="3" />
          </svg>
          {ui.trackSettings}
        </button>
        <p
          id="sourceHint"
          className="hint"
          hidden={source === "official" && !!chart}
        >
          {hint}
        </p>
        <Hint id="status" status={status} />
        <dialog ref={editor} aria-labelledby="tools-title">
          <button
            type="button"
            className="close"
            aria-label={ui.close}
            onClick={() => editor.current?.close()}
          >
            ×
          </button>
          <h2 id="tools-title">{ui.trackSettings}</h2>
          <p className="muted">
            {[song.title, song.album, song.year].filter(Boolean).join(" · ")}
          </p>
          <div className="field">
            <span>{ui.chart}</span>
            <div id="sources" className="segmented">
              {(["official", "recorded", "imported"] as const).map(
                (id) =>
                  (id !== "official" || song.chart) && (
                    <button
                      type="button"
                      data-source={id}
                      aria-pressed={id === source}
                      key={id}
                      className={id === source ? "active" : ""}
                      disabled={!library.charts[id]}
                      onClick={() => updateSettings({ source: id })}
                    >
                      {ui.sources[id]}
                    </button>
                  ),
              )}
            </div>
            <p className="hint">{hint}</p>
          </div>
          <div className="row">
            {adjustable && (
              <label id="offsetField" className="field grow">
                <span>
                  {ui.offset} <b>{offset} ms</b>
                </span>
                <input
                  id="offset"
                  type="range"
                  min="-5000"
                  max="15000"
                  step="10"
                  value={offset}
                  onChange={(e) =>
                    changeOffset(song.id, e.currentTarget.valueAsNumber)
                  }
                />
              </label>
            )}
            <label className="field grow">
              <span>
                {ui.speed} <b>{s.speed.toFixed(1)} s</b>
              </span>
              <input
                id="speed"
                type="range"
                min="0.5"
                max="2.5"
                step="0.1"
                value={s.speed}
                onChange={(e) =>
                  updateSettings({ speed: e.currentTarget.valueAsNumber })
                }
              />
            </label>
          </div>
          <div className="actions song-actions">
            <button
              type="button"
              id="record"
              disabled={!ready || !song.videoId}
              onClick={() => start("record")}
            >
              {ui.record}
            </button>
            <button type="button" onClick={() => fileInput.current?.click()}>
              {ui.import}
            </button>
            <input
              id="importFile"
              ref={fileInput}
              type="file"
              accept=".mid,.midi,.chart,.json"
              hidden
              onChange={(e) => {
                const file = e.currentTarget.files?.[0];
                e.currentTarget.value = "";
                if (file) void importChart(file);
              }}
            />
            <button
              type="button"
              id="export"
              disabled={!chart}
              onClick={exportChart}
            >
              {ui.export}
            </button>
          </div>
          {status.error && <Hint id="editor-status" status={status} />}
        </dialog>
      </div>
    </>
  );
}
