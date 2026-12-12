import type { PlayerResult, PlayerScore, RoomState } from "@gh/protocol";
import {
  type Dispatch,
  type SetStateAction,
  useEffect,
  useRef,
  useState,
} from "react";
import { SONGS } from "../../../song-catalog.ts";
import { errorText, inviteStatus, scoreText, ui } from "../i18n/pt-BR.ts";
import {
  bindMultiplayerGame,
  inviteCode,
  inviteUrl,
  joinInvite,
  NetClient,
} from "../net/index.ts";
import {
  diffLabel,
  getSettings,
  type Library,
  updateSettings,
} from "./library.ts";
import { Difficulties, Hint, SongLabel, type Status } from "./menu.tsx";
import { rankingDetail } from "./results.tsx";
import type { Runtime } from "./stage.tsx";

export type Screen =
  | "menu"
  | "mp"
  | "mpPlaying"
  | "playing"
  | "results"
  | "mpResults"
  | "calibration";
const invitation = inviteCode(location.search);
const initialName = getSettings().mpName;
export const initialScreen = invitation ? "mp" : "menu";
const updateUrl = (code: string | null) => {
  const url = new URL(location.href);
  if (code) url.searchParams.set("sala", code);
  else url.searchParams.delete("sala");
  history.replaceState(null, "", url);
};

export function useMultiplayer(
  runtime: Runtime | null,
  show: Dispatch<SetStateAction<Screen>>,
) {
  const [net] = useState(() => new NetClient({ name: getSettings().mpName }));
  const [room, setRoom] = useState<RoomState | null>(null);
  const [status, setStatus] = useState<Status>({
    message: invitation ? inviteStatus(invitation) : "",
  });
  const [code, setCode] = useState(invitation ?? "");
  const [loadFailure, setLoadFailure] = useState<{
    video: string;
    message: string;
  } | null>(null);
  const [results, setResults] = useState<PlayerResult[]>([]);
  const [live, setLive] = useState<PlayerScore[]>([]);
  const [local, setLocal] = useState<PlayerResult | null>(null);
  useEffect(() => {
    if (!runtime) return;
    let inRoom = false;
    let ranking = false;
    function openRoom(next: RoomState) {
      if (!inRoom) {
        updateUrl(next.code);
        setCode(next.code);
        show("mp");
      }
      inRoom = true;
      setLoadFailure((f) => (f?.video === next.song?.videoId ? f : null));
      setRoom(next);
      if (next.state === "lobby") setStatus({ message: "" });
    }
    const unbind = bindMultiplayerGame({
      client: net,
      game: runtime.game,
      loadAudio: (id) => runtime.audio.load(id),
      audioEvents: runtime.audio.events,
      options: () => {
        const s = getSettings();
        return {
          offsets: {
            audio: s.audioLatencyMs,
            input: s.inputLatencyMs,
            visual: s.visualOffsetMs,
          },
        };
      },
      onEnd(result) {
        ranking = true;
        setLocal({
          id: net.id ?? "",
          name: getSettings().mpName,
          stats: result.stats,
          quit: result.quit,
        });
        show("mpResults");
      },
      onError(message) {
        const video = net.room?.song?.videoId;
        if (video) setLoadFailure({ video, message });
        setStatus({ message, error: true });
        show("mp");
      },
    });
    function begin() {
      ranking = false;
      setResults([]);
      setLive([]);
      setLocal(null);
      show("mpPlaying");
    }
    const off = [
      net.on("welcome", () => {
        if (inRoom && !net.room) {
          inRoom = false;
          setRoom(null);
          show("mp");
        }
      }),
      net.on("room", ({ room }) => {
        openRoom(room);
        if (room.state === "lobby" && ranking) {
          ranking = false;
          show((s) => (s === "mpResults" ? "mp" : s));
        }
      }),
      net.on("load", begin),
      net.on("resume", ({ room }) => {
        openRoom(room);
        const finished = room.players.find((p) => p.id === net.id)?.finished;
        if (room.state === "results" || finished) {
          ranking = true;
          show((s) => (s === "playing" || s === "results" ? s : "mpResults"));
        } else if (room.state !== "lobby") begin();
        else show("mp");
      }),
      net.on("scores", ({ players }) => {
        if (ranking) setLive(players);
      }),
      net.on("results", ({ players }) => {
        ranking = true;
        setResults(players);
        show((s) => (s === "mp" || s === "mpPlaying" ? "mpResults" : s));
      }),
      net.on("error", ({ message }) => setStatus({ message, error: true })),
      net.on("disconnect", () =>
        setStatus({ message: ui.disconnected, error: true }),
      ),
      net.on("left", () => {
        inRoom = false;
        ranking = false;
        setRoom(null);
        setStatus({ message: "" });
        updateUrl(null);
        show("mp");
      }),
    ];
    const checkpoint = () => {
      runtime.game.checkpointInputs();
      net.checkpoint();
    };
    window.addEventListener("pagehide", checkpoint);
    if (invitation)
      void joinInvite(location.search, initialName, net).catch((e) =>
        setStatus({ message: errorText(e), error: true }),
      );
    return () => {
      window.removeEventListener("pagehide", checkpoint);
      for (const unsubscribe of off) unsubscribe();
      unbind();
      net.close();
    };
  }, [runtime, net, show]);
  async function enter(create: boolean) {
    try {
      const name = getSettings().mpName.trim().slice(0, 20);
      updateSettings({ mpName: name });
      net.setName(name);
      setStatus({ message: ui.connecting });
      await net.connect();
      setStatus({ message: "" });
      if (create) net.send({ type: "create" });
      else net.join(code);
    } catch (e) {
      setStatus({ message: errorText(e), error: true });
    }
  }
  return {
    net,
    room,
    status,
    code,
    setCode,
    results,
    loadFailure,
    local,
    live,
    enter,
    ready: !!runtime,
  };
}
type Multiplayer = ReturnType<typeof useMultiplayer>;

export function Lobby({
  mp,
  library,
  previewError,
  name,
}: {
  mp: Multiplayer;
  previewError: string;
  library: Library;
  name: string;
}) {
  const { net, room, status } = mp;
  const [copied, setCopied] = useState(false);
  // A new room starts on a random catalog song, like the solo menu, so the
  // host is one click from playing. Once per room: never override a choice.
  const seeded = useRef<string | null>(null);
  const isHost = !!room && room.hostId === net.id;
  useEffect(() => {
    if (!room || !isHost || room.song || room.state !== "lobby") return;
    if (seeded.current === room.code) return;
    seeded.current = room.code;
    const song = SONGS[Math.floor(Math.random() * SONGS.length)];
    if (song) net.send({ type: "setSong", catalogId: song.id });
  }, [room, isHost, net]);
  useEffect(() => {
    if (copied) {
      const id = setTimeout(() => setCopied(false), 1500);
      return () => clearTimeout(id);
    }
  }, [copied]);
  if (!room)
    return (
      <div id="mpJoin" className="span details narrow">
        <div>
          <h1>{ui.friends}</h1>
          <p className="muted">{ui.inviteFriends}</p>
        </div>
        <label className="field">
          {ui.name}
          <input
            type="text"
            maxLength={20}
            spellCheck={false}
            placeholder={ui.namePlaceholder}
            value={name}
            onChange={(e) => updateSettings({ mpName: e.currentTarget.value })}
          />
        </label>
        <button
          className="primary"
          type="button"
          disabled={!mp.ready}
          onClick={() => mp.enter(true)}
        >
          {ui.create}
        </button>
        <div className="divider">
          <span>{ui.orJoin}</span>
        </div>
        <form
          className="joinrow"
          onSubmit={(e) => {
            e.preventDefault();
            void mp.enter(false);
          }}
        >
          <input
            type="text"
            maxLength={4}
            spellCheck={false}
            aria-label={ui.code}
            placeholder={ui.code}
            value={mp.code}
            onChange={(e) => mp.setCode(e.currentTarget.value.toUpperCase())}
          />
          <button type="submit" disabled={!mp.ready}>
            {ui.enter}
          </button>
        </form>
        <Hint id="mpJoinStatus" status={status} />
      </div>
    );
  const host = room.hostId === net.id;
  const self = room.players.find((p) => p.id === net.id);
  const others = room.players.filter((p) => p.id !== room.hostId);
  const busy = room.state === "playing" || room.state === "loading";
  const loadError =
    previewError ||
    (mp.loadFailure?.video === room.song?.videoId
      ? mp.loadFailure?.message
      : "");
  const waiting = others.some((p) => !p.ready);
  const hint = busy
    ? ui.busy
    : !room.song
      ? host
        ? ui.choose
        : ui.waitChoose
      : host
        ? !others.length
          ? ui.inviteOthers
          : waiting
            ? ui.waitReady
            : ui.allReady
        : self?.ready
          ? ui.waitHost
          : ui.clickReady;
  const custom = host ? library.customUpload() : null;
  async function copy(code: string) {
    const link = inviteUrl(location, code);
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      window.prompt(ui.promptCopy, link);
    }
  }
  return (
    <div id="mpRoom" className="span room">
      <aside className="songlist">
        <h2>{ui.room}</h2>
        <div className="roomcode">{room.code}</div>
        <button
          type="button"
          className="copy-invite"
          onClick={() => copy(room.code)}
        >
          {copied ? ui.copied : ui.copy}
        </button>
        <h2 className="spaced">{ui.players}</h2>
        <ul className="players">
          {room.players.map((p) => (
            <li key={p.id}>
              <span
                className={p.ready || p.id === room.hostId ? "dot on" : "dot"}
              />
              <span className="name">
                {p.name} {p.id === net.id && <small>{ui.you}</small>}
              </span>
              {p.id === room.hostId && <span className="tag">{ui.host}</span>}
            </li>
          ))}
        </ul>
        <button
          type="button"
          className="ghost"
          onClick={() => net.send({ type: "leave" })}
        >
          {ui.leave}
        </button>
      </aside>
      <div className="details">
        <div className="field">
          <span>{ui.song}</span>
          {host ? (
            <ul className="songpick">
              {[...SONGS, ...(custom ? [{ ...custom, id: "custom" }] : [])].map(
                (s) => (
                  <li key={s.id}>
                    <button
                      type="button"
                      data-song={s.id}
                      aria-pressed={room.song?.id === s.id}
                      disabled={busy}
                      className={room.song?.id === s.id ? "active" : ""}
                      onClick={() =>
                        net.send(
                          s.id === "custom" && custom
                            ? { type: "setSong", chart: custom }
                            : { type: "setSong", catalogId: s.id },
                        )
                      }
                    >
                      <SongLabel song={s} />
                    </button>
                  </li>
                ),
              )}
            </ul>
          ) : room.song ? (
            <div className="songcard">
              <SongLabel song={room.song} />
            </div>
          ) : (
            <p className="hint">{ui.noSong}</p>
          )}
        </div>
        <div className="field">
          <span>{ui.difficulty}</span>
          <Difficulties
            id="mpDiffs"
            value={room.difficulty}
            {...(host && !busy
              ? { choose: (diff) => net.send({ type: "setDifficulty", diff }) }
              : {})}
          />
        </div>
        <div className="actions">
          {host ? (
            <button
              type="button"
              className="primary"
              disabled={busy || !room.song || waiting || !!loadError}
              onClick={() => net.send({ type: "start" })}
            >
              {ui.start}
            </button>
          ) : (
            <button
              type="button"
              className={self?.ready ? "primary active" : "primary"}
              disabled={busy || !room.song || !!loadError}
              onClick={() => net.send({ type: "ready", ready: !self?.ready })}
            >
              {self?.ready ? ui.isReady : ui.ready}
            </button>
          )}
        </div>
        <Hint
          id="mpStatus"
          status={
            loadError
              ? { message: loadError, error: true }
              : status.message
                ? status
                : { message: hint }
          }
        />
      </div>
    </div>
  );
}

export function Ranking({ mp, back }: { mp: Multiplayer; back: () => void }) {
  if (!mp.room) return null;
  const { room, net } = mp;
  const rows = room.players
    .map((p) => {
      const final =
        mp.results.find((r) => r.id === p.id) ??
        (mp.local?.id === p.id ? mp.local : null);
      const live = mp.live.find((r) => r.id === p.id);
      return {
        id: p.id,
        name: p.name,
        score: final?.stats.score ?? live?.score ?? 0,
        detail: rankingDetail(p.finished, live, final),
      };
    })
    .sort((a, b) => b.score - a.score);
  return (
    <div id="mpResults" className="overlay">
      <div className="panel small" data-local-score={mp.local?.stats.score}>
        <h2>
          {room.song
            ? `${room.song.title} · ${diffLabel(room.difficulty)}`
            : ui.results}
        </h2>
        <ol className="ranking">
          {rows.map((p, i) => (
            <li key={p.id} className={p.id === net.id ? "you" : ""}>
              <span className="pos">{i + 1}</span>
              <span className="name">
                <b>{p.name}</b>
                <small>{p.detail}</small>
              </span>
              <b className="score">{scoreText(p.score)}</b>
            </li>
          ))}
        </ol>
        <p className="hint">{!mp.results.length && ui.waitEnd}</p>
        <div className="actions column">
          <button
            className="primary"
            type="button"
            onClick={() => {
              if (room.hostId === net.id && room.state === "results")
                net.send({ type: "backToLobby" });
              back();
            }}
          >
            {ui.backRoom}
          </button>
        </div>
      </div>
    </div>
  );
}
