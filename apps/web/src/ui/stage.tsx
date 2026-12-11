import { useEffect, useRef, useSyncExternalStore } from "react";
import { type AudioSource, YouTubeSource } from "../audio/index.ts";
import { GameSession } from "../game/index.ts";
import { ui } from "../i18n/pt-BR.ts";

export interface Runtime {
  game: GameSession;
  audio: AudioSource<string>;
}

export function Stage({
  onReady,
  onError,
}: {
  onReady: (runtime: Runtime) => void;
  onError: (message: string) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    let disposed = false;
    let runtime: Runtime | undefined;
    let removeHarness: (() => void) | undefined;
    async function initialize(canvas: HTMLCanvasElement) {
      const { createHighway, HighwayUnsupportedError } = await import(
        "@gh/highway"
      );
      const highway = await createHighway({ canvas }).catch(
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
      try {
        const fake =
          import.meta.env.DEV &&
          new URLSearchParams(location.search).get("audio") === "fake";
        const audio = fake
          ? new (await import("../dev/fake-audio.ts")).FakeAudioSource()
          : new YouTubeSource("yt");
        if (disposed) {
          audio.destroy();
          highway.destroy();
          return;
        }
        runtime = { audio, game: new GameSession({ audio, highway, canvas }) };
        onReady(runtime);
        if (
          new URLSearchParams(location.search).has("dev") &&
          audio instanceof YouTubeSource
        ) {
          void import("../dev/clock-harness.ts").then(
            ({ installClockHarness }) => {
              if (!disposed)
                removeHarness = installClockHarness(
                  () => audio.diagnosticPlayer,
                );
            },
          );
        }
      } catch (error) {
        highway.destroy();
        throw error;
      }
    }
    void initialize(canvas).catch(() => {
      if (!disposed) onError(ui.noWebGL);
    });
    return () => {
      disposed = true;
      removeHarness?.();
      runtime?.game.destroy();
    };
  }, [onReady, onError]);
  return <canvas id="highway" ref={ref} />;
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
