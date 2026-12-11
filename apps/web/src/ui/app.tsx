import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { GameResult } from "../game/index.ts";
import { errorText, invalidVideo, ui } from "../i18n/pt-BR.ts";
import { isOffsetAdjustable, offsetsFor } from "../storage/index.ts";
import { Calibration } from "./calibration.tsx";
import {
  changeOffset,
  diffLabel,
  updateSettings,
  useLibrary,
  useSettings,
} from "./library.ts";
import { Menu, type Status } from "./menu.tsx";
import {
  initialScreen,
  Lobby,
  Ranking,
  type Screen,
  useMultiplayer,
} from "./multiplayer.tsx";
import { SoloResults } from "./results.tsx";
import { Sidebar } from "./sidebar.tsx";
import { type Runtime, SessionOverlay, Stage } from "./stage.tsx";
import "./style.css";

export function App() {
  const settings = useSettings();
  const library = useLibrary(settings);
  const [runtime, setRuntime] = useState<Runtime | null>(null);
  const [failure, setFailure] = useState("");
  const [screen, show] = useState<Screen>(initialScreen);
  const [status, setStatus] = useState<Status>({ message: "" });
  const [result, setResult] = useState<GameResult | null>(null);
  const mp = useMultiplayer(runtime, show);
  const { song, chart } = library;
  const preview =
    screen === "menu"
      ? song.videoId
      : screen === "mp"
        ? mp.room?.song?.videoId
        : null;
  const generation = useRef(0);
  useEffect(() => {
    generation.current++;
    if (!runtime || !preview || (screen !== "menu" && screen !== "mp")) return;
    let current = true;
    runtime.audio.load(preview).catch((e) => {
      if (current) setStatus({ message: errorText(e), error: true });
    });
    return () => {
      current = false;
    };
  }, [preview, runtime, screen]);
  useEffect(() => {
    if (!runtime) return;
    const onError = (event: Event) => {
      const message = errorText((event as CustomEvent<Error>).detail);
      setStatus({ message, error: true });
      if (
        runtime.game.phase !== "idle" &&
        runtime.game.phase !== "ended" &&
        mp.net.room?.state !== "playing" &&
        mp.net.room?.state !== "loading"
      ) {
        runtime.game.stop();
        show("menu");
      }
    };
    runtime.audio.events.addEventListener("error", onError);
    return () => runtime.audio.events.removeEventListener("error", onError);
  }, [runtime, mp.net]);
  async function start(mode: "play" | "record") {
    if (!runtime || !song.videoId) {
      setStatus({ message: invalidVideo, error: true });
      return;
    }
    const attempt = ++generation.current;
    try {
      await runtime.audio.load(song.videoId);
      if (attempt !== generation.current) return;
      if (mode === "play" && !chart) throw new Error(ui.noChart);
      const adjustable = isOffsetAdjustable(song.id, location.search);
      const base = chart ?? library.loaded?.data?.charts.expert;
      runtime.game.start({
        mode,
        ...(base ? { chart: base } : {}),
        difficulty: settings.difficulty,
        videoId: song.videoId,
        adjustableOffset: adjustable,
        offsets: offsetsFor(settings, song, adjustable),
        lookaheadMs: settings.speed * 1000,
        onOffsetChange: (value) => changeOffset(song.id, value),
        onEnd: (r) => {
          if (r.mode === "record" && r.recorded.length && song.videoId) {
            library.saveRecorded(song.videoId, settings.difficulty, r.recorded);
            updateSettings({ source: "recorded" });
          }
          setResult(r);
          show("results");
        },
      });
      show("playing");
    } catch (e) {
      setStatus({ message: errorText(e), error: true });
      show("menu");
    }
  }
  useLayoutEffect(() => {
    if (screen === "playing" && window.matchMedia("(max-width: 900px)").matches)
      document.querySelector(".video")?.scrollIntoView({ block: "start" });
  }, [screen]);
  return (
    <div className="layout" data-playing={screen === "playing"}>
      <section className="stage">
        <Stage onReady={setRuntime} onError={setFailure} />
        {runtime && (
          <SessionOverlay
            game={runtime.game}
            active={screen === "playing"}
            onQuit={() => show("menu")}
          />
        )}
        {failure ? (
          <div className="overlay">
            <div className="panel small">
              <p role="alert">{failure}</p>
            </div>
          </div>
        ) : screen === "menu" || screen === "mp" ? (
          <div className="overlay" id={screen}>
            <div className="panel menu">
              <div className="tabs">
                <button
                  type="button"
                  className={screen === "menu" ? "active" : ""}
                  onClick={() => show("menu")}
                >
                  {ui.solo}
                </button>
                <button
                  type="button"
                  className={screen === "mp" ? "active" : ""}
                  onClick={() => show("mp")}
                >
                  {ui.multiplayer}
                </button>
              </div>
              {screen === "menu" ? (
                <Menu
                  settings={settings}
                  library={library}
                  ready={!!runtime}
                  start={start}
                  status={status}
                  setStatus={setStatus}
                />
              ) : (
                <Lobby mp={mp} name={settings.mpName} library={library} />
              )}
            </div>
          </div>
        ) : screen === "results" && result ? (
          <SoloResults
            result={result}
            title={song.title}
            difficulty={diffLabel(settings.difficulty)}
            again={() => start(result.mode)}
            back={() => show("menu")}
          />
        ) : screen === "mpResults" ? (
          <Ranking mp={mp} back={() => show("mp")} />
        ) : screen === "calibration" && runtime ? (
          <Calibration
            audio={runtime.audio}
            settings={settings}
            back={() => show("menu")}
          />
        ) : null}
      </section>
      <Sidebar
        audio={runtime?.audio ?? null}
        settings={settings}
        calibrate={
          screen === "menu" && runtime ? () => show("calibration") : null
        }
      />
    </div>
  );
}
