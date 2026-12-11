import {
  applyFeedbackPreset,
  type FeedbackPreset,
  feedbackConfig,
} from "@gh/highway/feedback";
import { useEffect, useState } from "react";
import { type AudioSource, VolumeController } from "../audio/index.ts";
import { ui } from "../i18n/pt-BR.ts";
import type { Settings } from "../storage/index.ts";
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
  useEffect(() => {
    applyFeedbackPreset(settings.feedbackPreset);
    feedbackConfig.decorativeEffects = settings.decorativeEffects;
    feedbackConfig.hitSoundVolume = settings.hitSoundVolume;
  }, [
    settings.feedbackPreset,
    settings.decorativeEffects,
    settings.hitSoundVolume,
  ]);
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
      <details className="card">
        <summary>Efeitos de acerto</summary>
        <label>
          Perfil{" "}
          <select
            value={settings.feedbackPreset}
            onChange={(e) =>
              updateSettings({
                feedbackPreset: e.currentTarget.value as FeedbackPreset,
              })
            }
          >
            <option value="Minimal">Mínimo</option>
            <option value="Balanced">Equilibrado</option>
            <option value="Energetic">Enérgico</option>
          </select>
        </label>
        <label>
          <input
            type="checkbox"
            checked={settings.decorativeEffects}
            onChange={(e) =>
              updateSettings({ decorativeEffects: e.currentTarget.checked })
            }
          />{" "}
          Brilho e partículas
        </label>
        <label>
          Som de palheta{" "}
          <input
            type="range"
            min="0"
            max="1"
            step=".05"
            value={settings.hitSoundVolume}
            onChange={(e) =>
              updateSettings({ hitSoundVolume: e.currentTarget.valueAsNumber })
            }
          />{" "}
          {Math.round(settings.hitSoundVolume * 100)}%
        </label>
      </details>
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
        <h3>{ui.about}</h3>
        <p className="muted">{ui.offsetHelp}</p>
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
