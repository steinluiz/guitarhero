import { useEffect, useState } from "react";
import { type AudioSource, VolumeController } from "../audio/index.ts";
import { ui } from "../i18n/pt-BR.ts";
import { HIT_SHAKES, type HitShake, type Settings } from "../storage/index.ts";
import { getSettings, updateSettings } from "./library.ts";

export function Sidebar({
  audio,
  settings,
  calibrate,
}: {
  audio: AudioSource | null;
  settings: Settings;
  calibrate: (() => void) | null;
}) {
  const [controller, setController] = useState<VolumeController | null>(null);
  useEffect(() => {
    if (!audio) return;
    const { volume, muted } = getSettings();
    const values = { volume, muted };
    const control = new VolumeController(audio, values, () =>
      updateSettings({ ...values }),
    );
    control.attach(window);
    setController(control);
    return () => control.detach();
  }, [audio]);
  const v = settings.muted ? 0 : settings.volume;
  return (
    <aside className="side">
      <div className="video">
        <div id="yt" />
      </div>
      <div className="card volume">
        <button
          type="button"
          className="icon"
          title={ui.muteTitle}
          disabled={!controller}
          aria-label={ui.muted}
          onClick={() => controller?.toggleMute()}
        >
          {v === 0 ? "🔇" : v < 50 ? "🔉" : "🔊"}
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
        <b>{v}%</b>
      </div>
      <div className="card">
        <h3>{ui.controls}</h3>
        <ul className="keys">
          <li>
            {["A", "S", "J", "K", "L"].map((key) => (
              <kbd key={key}>{key}</kbd>
            ))}{" "}
            {ui.keys}
          </li>
          <li>
            <kbd>−</kbd>
            <kbd>+</kbd> {ui.volumeKey} <kbd>M</kbd> {ui.muteKey}
          </li>
          <li>
            <kbd>{ui.space}</kbd> {ui.power}
          </li>
          <li>
            <kbd>Esc</kbd> {ui.escape}
          </li>
          <li>
            <kbd>↑</kbd>
            <kbd>↓</kbd> <kbd>PgUp</kbd>
            <kbd>PgDn</kbd> {ui.offsetKeys}
          </li>
        </ul>
      </div>
      <div className="card">
        <h3>{ui.settings}</h3>
        <label className="field">
          {ui.hitShake}
          <select
            id="hitShake"
            className="select"
            value={settings.hitShake}
            onChange={(e) =>
              updateSettings({
                hitShake: e.currentTarget.value as HitShake,
              })
            }
          >
            {HIT_SHAKES.map((level) => (
              <option key={level} value={level}>
                {ui.hitShakes[level]}
              </option>
            ))}
          </select>
        </label>
        {calibrate && !settings.calibrated && (
          <p className="hint">{ui.calibrateFirst}</p>
        )}
        {calibrate && (
          <button type="button" onClick={calibrate}>
            {ui.calibrate}
          </button>
        )}
      </div>
    </aside>
  );
}
