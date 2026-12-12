import { useEffect, useRef, useSyncExternalStore } from "react";
import {
  type AudioSource,
  MissSounds,
  Thunder,
  YouTubeSource,
} from "../audio/index.ts";
import { GameplayProbe } from "../dev/performance.ts";
import { GameSession } from "../game/index.ts";
import { hud, messages, ui } from "../i18n/index.ts";
import { keyLabel } from "../input/bindings.ts";
import { HIT_SHAKE_SCALE } from "../storage/index.ts";
import { getSettings } from "./library.ts";
import { Controls } from "./sidebar.tsx";

export interface Runtime {
  game: GameSession;
  audio: AudioSource<string>;
}

// The highway re-lays its text only when the object changes, so keep one
// object per (language, power key) pair.
let hudCache: { base: typeof hud; key: string; text: typeof hud } | null = null;
function hudWithKeys(base: typeof hud, powerKey: string): typeof hud {
  if (hudCache?.base === base && hudCache.key === powerKey)
    return hudCache.text;
  const text =
    powerKey === "Space"
      ? base
      : { ...base, powerReady: keyLabel(powerKey).toUpperCase() };
  hudCache = { base, key: powerKey, text };
  return text;
}

// Only one stage is active. A replacement waits for any pending init to
// finish cleaning up its canvas before it creates the next runtime.
let initializing = Promise.resolve();

export function Stage({
  accelerated,
  onReady,
  onError,
}: {
  accelerated: boolean;
  onReady: (runtime: Runtime) => void;
  onError: (message: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = ref.current;
    if (!host) return;
    let disposed = false;
    let runtime: Runtime | undefined;
    let removeHarness: (() => void) | undefined;
    let missSounds: MissSounds | undefined;
    let thunder: Thunder | undefined;
    // Browsers start audio contexts suspended until the first gesture.
    const unlock = () => {
      missSounds?.unlock();
      thunder?.unlock();
    };
    async function initialize(host: HTMLDivElement) {
      const { createHighway, HighwayUnsupportedError } = await import(
        "@gh/highway"
      );
      if (disposed) return;
      const template = document.createElement("canvas");
      template.id = "highway";
      const graphics = import.meta.env.DEV
        ? new URLSearchParams(location.search).get("graphics")
        : null;
      const software =
        graphics === "software" || (!accelerated && graphics !== "gpu");
      const backdrop = document.createElement("canvas");
      backdrop.className = "backdrop";
      const highway = await createHighway({
        canvas: template,
        software,
        backdrop,
        // Read every frame, so a settings change applies mid-song.
        hitShake: () => HIT_SHAKE_SCALE[getSettings().hitShake] ?? 1,
        text: () => hudWithKeys(hud, getSettings().keys.power),
      }).catch((error: unknown) => {
        if (error instanceof HighwayUnsupportedError) {
          if (!disposed) onError(messages.highwayUnsupported);
          return null;
        }
        throw error;
      });
      if (!highway) return;
      if (disposed) {
        highway.destroy();
        return;
      }
      const { canvas } = highway;
      if (canvas.dataset.backend === "canvas") host.appendChild(backdrop);
      host.appendChild(canvas);
      let audio: AudioSource<string> | undefined;
      try {
        const fake =
          import.meta.env.DEV &&
          new URLSearchParams(location.search).get("audio") === "fake";
        audio = fake
          ? new (await import("../dev/fake-audio.ts")).FakeAudioSource()
          : new YouTubeSource("yt");
        if (disposed) {
          audio.destroy();
          highway.destroy();
          return;
        }
        const sfxVolume = () => {
          const { volume, muted } = getSettings();
          return muted ? 0 : volume;
        };
        const sounds = new MissSounds(sfxVolume);
        missSounds = sounds;
        const clap = new Thunder(sfxVolume);
        thunder = clap;
        window.addEventListener("pointerdown", unlock);
        window.addEventListener("keydown", unlock);
        const probe =
          import.meta.env.DEV &&
          new URLSearchParams(location.search).has("perf")
            ? new GameplayProbe()
            : null;
        if (probe) window.palcoPerf = probe;
        runtime = {
          audio,
          game: new GameSession({
            ...(probe ? { probe } : {}),
            audio,
            highway,
            canvas,
            bindings: () => getSettings().keys,
            onOverstrum: () => sounds.play(),
            onPhraseComplete: () => clap.play(),
          }),
        };
        onReady(runtime);
        if (
          new URLSearchParams(location.search).has("dev") &&
          audio instanceof YouTubeSource
        ) {
          const youtube = audio;
          void import("../dev/clock-harness.ts").then(
            ({ installClockHarness }) => {
              if (!disposed)
                removeHarness = installClockHarness(
                  () => youtube.diagnosticPlayer,
                );
            },
          );
        }
      } catch (error) {
        missSounds?.destroy();
        thunder?.destroy();
        audio?.destroy();
        highway.destroy();
        throw error;
      }
    }
    initializing = initializing
      .then(() => (disposed ? undefined : initialize(host)))
      .catch(() => {
        if (!disposed) onError(ui.noWebGL);
      });
    return () => {
      disposed = true;
      removeHarness?.();
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
      delete window.palcoPerf;
      runtime?.game.destroy();
      missSounds?.destroy();
      thunder?.destroy();
      host.replaceChildren();
    };
  }, [onReady, onError, accelerated]);
  return <div className="highway-host" ref={ref} />;
}

/** Only this leaf subscribes to the session's 250 ms snapshots. */
export function SessionOverlay({
  game,
  active,
  onQuit,
}: {
  game: GameSession;
  active: boolean;
  onQuit: () => void;
}) {
  const { phase, mode, stats } = useSyncExternalStore(
    game.subscribe,
    game.getSnapshot,
  );
  return (
    <div
      id="sessionState"
      data-phase={phase}
      data-mode={mode}
      data-score={stats.score}
      data-power={
        stats.powerActive ? "active" : stats.power >= 0.5 ? "ready" : "charging"
      }
    >
      {active && phase === "paused" && (
        <div className="overlay" id="pause">
          <div className="panel small">
            <h2>{ui.paused}</h2>
            <Controls />
            <div className="actions column">
              <button
                type="button"
                className="primary"
                onClick={() => game.resume()}
              >
                {ui.resume}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (mode === "record") game.finish();
                  else {
                    game.stop();
                    onQuit();
                  }
                }}
              >
                {ui.quit}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
