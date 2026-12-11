import { useEffect, useRef, useSyncExternalStore } from "react";
import { type AudioSource, MissSounds, YouTubeSource } from "../audio/index.ts";
import { GameSession } from "../game/index.ts";
import { ui } from "../i18n/pt-BR.ts";
import { getSettings } from "./library.ts";

export interface Runtime {
  game: GameSession;
  audio: AudioSource<string>;
}

// Only one stage is active. A replacement waits for any pending init to
// finish cleaning up its canvas before it creates the next runtime.
let initializing = Promise.resolve();

export function Stage({
  onReady,
  onError,
}: {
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
    let removeUnlock: (() => void) | undefined;
    let missSounds: MissSounds | undefined;
    async function initialize(host: HTMLDivElement) {
      const { createHighway, HighwayUnsupportedError, feedbackConfig } =
        await import("@gh/highway");
      if (disposed) return;
      const template = document.createElement("canvas");
      template.id = "highway";
      const highway = await createHighway({ canvas: template }).catch(
        (error: unknown) => {
          if (error instanceof HighwayUnsupportedError) {
            if (!disposed) onError(error.message);
            return null;
          }
          throw error;
        },
      );
      if (!highway) return;
      if (disposed) {
        highway.destroy();
        return;
      }
      const { canvas } = highway;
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
        const sounds = new MissSounds(() => {
          const { volume, muted } = getSettings();
          return muted ? 0 : volume;
        });
        missSounds = sounds;
        const unlock = () => {
          if (feedbackConfig.hitSoundVolume > 0) sounds.unlockHit();
        };
        window.addEventListener("keydown", unlock);
        window.addEventListener("pointerdown", unlock);
        removeUnlock = () => {
          window.removeEventListener("keydown", unlock);
          window.removeEventListener("pointerdown", unlock);
        };

        runtime = {
          audio,
          game: new GameSession({
            audio,
            highway,
            canvas,
            onHit: () => {
              if (feedbackConfig.hitSoundVolume > 0 && !getSettings().muted)
                sounds.playHit(feedbackConfig.hitSoundVolume);
            },
            onOverstrum: () => sounds.play(),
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
        removeUnlock?.();
        missSounds?.destroy();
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
      removeUnlock?.();
      runtime?.game.destroy();
      missSounds?.destroy();
      host.replaceChildren();
    };
  }, [onReady, onError]);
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
    >
      {active && phase === "paused" && (
        <div className="overlay" id="pause">
          <div className="panel small">
            <h2>{ui.paused}</h2>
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
