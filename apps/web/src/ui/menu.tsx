import { DIFFICULTIES, exportJsonChart } from "@gh/charts";
import type { Difficulty } from "@gh/engine";
import { useRef, useState } from "react";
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
import { SongPicker } from "./song-picker.tsx";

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
/** A song's meta line: artist, album and year, as far as they are known. */
function songMeta(song: SongHeaderProps["song"]) {
  const catalog = song && SONGS.find((s) => s.id === song.id);
  return [
    song?.artist,
    song?.album ?? catalog?.album,
    song?.year ?? catalog?.year,
  ]
    .filter(Boolean)
    .join(" · ");
}

interface SongHeaderProps {
  song: {
    id: string;
    title: string;
    artist?: string | undefined;
    album?: string | undefined;
    year?: number | undefined;
    cover?: string | undefined;
  } | null;
  /** Opens the song picker; without it the header is read-only. */
  open?: (() => void) | undefined;
  /** Shown instead of a title when no song is chosen yet. */
  empty?: string;
}

/** The chosen song, big: a button that opens the picker when allowed. */
export function SongHeader({ song, open, empty = "" }: SongHeaderProps) {
  const content = (
    <>
      <div id="cover" className="cover">
        {song?.cover ? <img alt="" src={song.cover} /> : "♪"}
      </div>
      <div>
        <h1>{song?.title ?? empty}</h1>
        {song && <p className="muted">{songMeta(song)}</p>}
      </div>
    </>
  );
  return open ? (
    <button
      type="button"
      id="songButton"
      className="song songbutton"
      aria-haspopup="dialog"
      title={ui.chooseSong}
      onClick={open}
    >
      {content}
      {/* Two opposing arrows: a quiet hint that the song can be swapped. */}
      <svg
        className="songbutton-icon"
        viewBox="0 0 24 24"
        width="18"
        height="18"
        aria-hidden="true"
      >
        <path
          d="M7 7h11l-3-3M17 17H6l3 3"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  ) : (
    <div id="songButton" className="song songbutton readonly">
      {content}
    </div>
  );
}

export function DifficultySelect({
  id,
  value,
  choose,
}: {
  id: string;
  value: Difficulty;
  /** Without it the select is disabled. */
  choose?: ((diff: Difficulty) => void) | undefined;
}) {
  return (
    <label className="field difficulty">
      <span>{ui.difficulty}</span>
      <select
        id={id}
        className="select"
        value={value}
        disabled={!choose}
        onChange={(e) => choose?.(e.currentTarget.value as Difficulty)}
      >
        {DIFFICULTIES.map((d) => (
          <option key={d.id} value={d.id}>
            {d.label}
          </option>
        ))}
      </select>
    </label>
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
  const [picking, setPicking] = useState(false);
  // Catalog songs only play their official chart; authoring is for custom.
  const custom = song.id === "custom";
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
    <div className="details span centered">
      <SongHeader song={song} open={() => setPicking(true)} />
      <SongPicker
        open={picking}
        current={song.id}
        close={() => setPicking(false)}
        pick={(id) => {
          if (id === song.id) return;
          updateSettings({ songId: id, source: "official" });
          setStatus({ message: "" });
        }}
      />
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
      <DifficultySelect
        id="difficulties"
        value={s.difficulty}
        choose={(difficulty) => updateSettings({ difficulty })}
      />
      {custom ? (
        <div className="field">
          <span>{ui.chart}</span>
          <div id="sources" className="segmented">
            {(["recorded", "imported"] as const).map((id) => (
              <button
                type="button"
                data-source={id}
                key={id}
                className={id === source ? "active" : ""}
                disabled={!library.charts[id]}
                onClick={() => updateSettings({ source: id })}
              >
                {ui.sources[id]}
              </button>
            ))}
          </div>
          <p id="sourceHint" className="hint">
            {hint}
          </p>
        </div>
      ) : (
        // Catalog songs show no chart details, only a failure to load one.
        loaded?.error && (
          <p id="sourceHint" className="hint error">
            {ui.chartError(loaded.error)}
          </p>
        )
      )}
      {adjustable && (
        <div className="row">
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
        </div>
      )}
      <div className="actions">
        <button
          type="button"
          className="primary"
          id="play"
          disabled={!ready || !song.videoId || !chart}
          onClick={() => start("play")}
        >
          {ui.play}
        </button>
        {custom && (
          <>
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
          </>
        )}
      </div>
      <Hint id="status" status={status} />
    </div>
  );
}
