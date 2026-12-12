import { useEffect, useRef, useState } from "react";
import { type AudioSource, VolumeController } from "../audio/index.ts";
import { isLocale, LOCALE_NAMES, LOCALES, ui } from "../i18n/index.ts";
import {
  ACTIONS,
  type Action,
  DEFAULT_BINDINGS,
  isBindable,
  keyLabel,
  LANE_ACTIONS,
  rebind,
} from "../input/bindings.ts";
import { HIT_SHAKES, type HitShake, type Settings } from "../storage/index.ts";
import { GpuWarning } from "./gpu-warning.tsx";
import { getSettings, updateSettings, useSettings } from "./library.ts";

export function Sidebar({
  accelerated,
  playing,
  track,
  multiplayer,
  audio,
  settings,
  calibrate,
}: {
  accelerated: boolean;
  playing: boolean;
  track:
    | { title: string; artist: string; cover?: string | undefined }
    | null
    | undefined;
  multiplayer: boolean;
  audio: AudioSource | null;
  settings: Settings;
  calibrate: (() => void) | null;
}) {
  const [controller, setController] = useState<VolumeController | null>(null);
  const help = useRef<HTMLDialogElement>(null);
  const prefs = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!audio) return;
    const { volume, muted } = getSettings();
    const values = { volume, muted };
    const control = new VolumeController(
      audio,
      values,
      () => updateSettings({ ...values }),
      () => getSettings().keys,
    );
    control.attach(window);
    setController(control);
    return () => control.detach();
  }, [audio]);
  const v = settings.muted ? 0 : settings.volume;
  return (
    <aside className="side">
      <div className="video" data-cover={!!track?.cover}>
        <div
          id="yt"
          style={
            track?.cover?.startsWith("/songs/")
              ? { backgroundImage: `url("${track.cover}")` }
              : undefined
          }
        />
      </div>
      <div className="utilities">
        <div className="card volume">
          <button
            type="button"
            className="icon"
            title={ui.muteTitle}
            disabled={!controller}
            aria-label={ui.muted}
            onClick={() => controller?.toggleMute()}
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth="1.8"
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M3 9h4l5-4v14l-5-4H3z" />
              <path
                d={
                  v === 0 ? "m16 9 6 6m-6 0 6-6" : "M16 8q4 4 0 8m3-11q7 7 0 14"
                }
              />
            </svg>
          </button>
          <input
            disabled={!controller}
            id="volume"
            aria-label={ui.volume}
            type="range"
            min="0"
            max="100"
            step="1"
            value={v}
            onChange={(e) => controller?.set(e.currentTarget.valueAsNumber)}
          />
        </div>
        {calibrate && (
          <button className="calibrate" type="button" onClick={calibrate}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="8" />
              <path d="M12 1v6m0 10v6M1 12h6m10 0h6" />
            </svg>
            {ui.calibrate}
          </button>
        )}
        {!playing && (
          <button
            type="button"
            id="settingsButton"
            onClick={() => prefs.current?.showModal()}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M3 6h11m4 0h3M3 12h3m4 0h11M3 18h13m4 0h1" />
              <circle cx="16" cy="6" r="2" />
              <circle cx="8" cy="12" r="2" />
              <circle cx="18" cy="18" r="2" />
            </svg>
            {ui.settings}
          </button>
        )}
        {!playing && (
          <button type="button" onClick={() => help.current?.showModal()}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <rect x="1" y="5" width="22" height="14" rx="2" />
              <path d="M4 9h2m2 0h2m2 0h2m2 0h3M4 12h2m2 0h2m2 0h2m2 0h3M7 15h10" />
            </svg>
            {ui.controls}
          </button>
        )}
      </div>
      {playing ? (
        <div className="now-playing">
          <b>{track?.title}</b>
          <span>
            {track?.artist === ui.customArtist ? ui.youtube : track?.artist}
          </span>
          <p>
            <kbd>{keyLabel(settings.keys.power, ui.space)}</kbd> {ui.powerLabel}{" "}
            <kbd>Esc</kbd> {multiplayer ? ui.quit : ui.pause}
          </p>
        </div>
      ) : (
        <dialog ref={help} className="paper" aria-label={ui.controls}>
          <button
            type="button"
            className="close"
            aria-label={ui.close}
            onClick={() => help.current?.close()}
          >
            ×
          </button>
          <Controls />
          {!accelerated && <GpuWarning />}
        </dialog>
      )}
      {!playing && (
        <dialog ref={prefs} className="paper" aria-label={ui.settings}>
          <button
            type="button"
            className="close"
            aria-label={ui.close}
            onClick={() => prefs.current?.close()}
          >
            ×
          </button>
          <div className="card settings">
            <h3>{ui.settings}</h3>
            <div className="field">
              <span>{ui.hitShake}</span>
              <div id="hitShake" className="segmented">
                {HIT_SHAKES.map((level) => (
                  <button
                    type="button"
                    key={level}
                    data-shake={level}
                    aria-pressed={settings.hitShake === level}
                    className={settings.hitShake === level ? "active" : ""}
                    onClick={() =>
                      updateSettings({ hitShake: level as HitShake })
                    }
                  >
                    {ui.hitShakes[level]}
                  </button>
                ))}
              </div>
            </div>
            <label className="field">
              <span>{ui.language}</span>
              <select
                id="language"
                value={settings.language}
                onChange={(e) => {
                  const language = e.currentTarget.value;
                  if (isLocale(language)) updateSettings({ language });
                }}
              >
                {LOCALES.map((language) => (
                  <option key={language} value={language} lang={language}>
                    {LOCALE_NAMES[language]}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </dialog>
      )}
    </aside>
  );
}

/** The key list; click a key, then press the new one (Esc cancels). */
export function Controls() {
  const { keys } = useSettings();
  const [listening, setListening] = useState<Action | null>(null);
  useEffect(() => {
    if (!listening) return;
    // Capture first, so the press never reaches the game or volume keys.
    const down = (event: KeyboardEvent) => {
      if (event.code === "Tab") {
        setListening(null);
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.repeat) return;
      if (isBindable(event.code))
        updateSettings({
          keys: rebind(getSettings().keys, listening, event.code),
        });
      setListening(null);
    };
    window.addEventListener("keydown", down, true);
    return () => window.removeEventListener("keydown", down, true);
  }, [listening]);
  const key = (action: Action) => {
    const active = listening === action;
    const label = keyLabel(keys[action], ui.space);
    return (
      <button
        key={action}
        type="button"
        className="bind"
        title={ui.rebindHint}
        aria-label={`${ui.actions[action]}: ${label}`}
        aria-pressed={active}
        onClick={() => setListening(active ? null : action)}
        onBlur={() => {
          if (active) setListening(null);
        }}
      >
        <kbd>{active ? "…" : label}</kbd>
      </button>
    );
  };
  const changed = ACTIONS.some((a) => keys[a] !== DEFAULT_BINDINGS[a]);
  return (
    <div className="card controls">
      <h3>{ui.controls}</h3>
      <ul className="keys">
        <li>
          {LANE_ACTIONS.map(key)} {ui.keys}
        </li>
        <li>
          {key("volumeDown")}
          {key("volumeUp")} {ui.volumeKey} {key("mute")} {ui.muteKey}
        </li>
        <li>
          {key("power")} {ui.power}
        </li>
        <li>
          <kbd>Esc</kbd> {ui.escape}
        </li>
      </ul>
      <p className="bind-hint" aria-live="polite">
        {listening ? ui.pressKey : ui.rebindHint}
        {changed && !listening && (
          <button
            type="button"
            className="link"
            onClick={() => updateSettings({ keys: DEFAULT_BINDINGS })}
          >
            {ui.resetKeys}
          </button>
        )}
      </p>
    </div>
  );
}
