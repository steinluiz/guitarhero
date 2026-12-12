import { chartId, parseChartAsset } from "@gh/charts";
import type { Chart, Input, ReplayOffsets } from "@gh/engine";
import type { Match, RoomState, ScoresMessage } from "@gh/protocol";
import { selectDifficulty } from "../../../chart-selection.ts";
import { missingChart, reloadPage } from "../../../server-messages.ts";
import { SONGS } from "../../../song-catalog.ts";
import { AudioSourceError } from "../audio/source.ts";
import type { GameResult, GameSession } from "../game/index.ts";
import {
  confirmQuit,
  errorText,
  localizeServerMessage,
  matchLoadFailed,
} from "../i18n/index.ts";
import type { NetClient, NetEvents } from "./client.ts";

export interface MultiplayerBinding {
  readonly client: NetClient;
  readonly game: GameSession;
  readonly loadAudio: (videoId: string) => Promise<void>;
  readonly audioEvents?: EventTarget;
  readonly options?: () => {
    offsets?: Partial<Omit<ReplayOffsets, "chart">>;
    lookaheadMs?: number;
  };
  readonly onEnd?: (result: GameResult) => void;
  readonly onError?: (message: string) => void;
  readonly confirmQuit?: (message: string) => boolean;
}

export async function resolveMatchChart(
  match: Match,
  signal?: AbortSignal,
): Promise<Chart> {
  const song = SONGS.find(({ id }) => id === match.song.id);
  let chart = match.chart;
  if (!chart && song && !match.song.custom) {
    const response = await fetch(song.chart, signal ? { signal } : undefined);
    if (!response.ok) throw new Error(missingChart);
    chart = selectDifficulty(
      parseChartAsset(song.chart, await response.arrayBuffer()).charts,
      match.rules.difficulty,
    );
  }
  if (!chart?.notes.length) throw new Error(missingChart);
  if ((await chartId(chart)) !== match.chartId) throw new Error(reloadPage);
  return chart;
}

/** Connect the transport's match messages to a headless GameSession. */
export function bindMultiplayerGame(binding: MultiplayerBinding): () => void {
  const { client, game } = binding;
  let matchLoad: AbortController | null = null;
  let chartKey: string | null = null;
  let matchVideoId: string | null = null;
  let room: RoomState | null = null;
  let scoreboard:
    | {
        name: string;
        score: number;
        you: boolean;
        quit: boolean;
        finished: boolean;
      }[]
    | null = null;
  let go: number | null = null;
  let resume: {
    message: NetEvents["resume"];
    pending: readonly Input[];
  } | null = null;
  let localResult: GameResult | null = null;
  let relinquished: {
    chartId: string | null;
    roomCode: string | undefined;
    startAt: number | null;
  } | null = null;
  let started = false;

  function reset(): void {
    matchLoad?.abort();
    matchLoad = null;
    chartKey = null;
    matchVideoId = null;
    go = null;
    resume = null;
    scoreboard = null;
    localResult = null;
    if (started && game.phase !== "ended") game.stop();
    started = false;
  }

  function applyStart(): void {
    if (!started || !client.clock.synchronized) return;
    if (resume?.message.startAt != null) {
      game.restore({
        startAt: client.serverToPerf(resume.message.startAt),
        ackedInputs: resume.message.ackedInputs,
        pendingInputs: resume.pending,
      });
      resume = null;
    } else if (
      go !== null &&
      (game.phase === "loading" ||
        game.phase === "ready" ||
        game.phase === "countdown")
    ) {
      game.startAt(client.serverToPerf(go));
    }
  }

  function fail(error: unknown): void {
    reset();
    binding.onError?.(matchLoadFailed(errorText(error)));
    client.finish(true);
  }

  function playbackError(event: Event): void {
    const error = (event as CustomEvent<Error>).detail;
    if (
      error instanceof AudioSourceError &&
      error.videoId &&
      error.videoId !== matchVideoId
    )
      return;
    if (matchLoad && !localResult) fail(error);
  }
  binding.audioEvents?.addEventListener("error", playbackError);

  async function load(
    match: Match,
    controller: AbortController,
  ): Promise<void> {
    try {
      const chart = await resolveMatchChart(match, controller.signal);
      if (controller.signal.aborted) return;
      await binding.loadAudio(match.song.videoId);
      if (controller.signal.aborted) return;
      const options = binding.options?.();
      game.start({
        mode: "play",
        chart,
        difficulty: match.rules.difficulty,
        offsets: { ...options?.offsets, chart: match.song.offsetMs },
        ...(options?.lookaheadMs !== undefined
          ? { lookaheadMs: options.lookaheadMs }
          : {}),
        videoId: match.song.videoId,
        videoRate: match.song.custom
          ? 1
          : (SONGS.find(({ id }) => id === match.song.id)?.videoRate ?? 1),
        onEnd(result) {
          localResult = result;
          relinquished = {
            chartId: chartKey,
            roomCode: room?.code,
            startAt: go,
          };
          started = false;
          matchLoad = null;
          resume = null;
          client.finish(result.quit, result.quitAt ?? undefined);
          binding.onEnd?.(result);
        },
        multiplayer: {
          onReady: () => client.markLoaded(),
          onInput: (input) => client.queueInput(input),
          onQuit: () =>
            binding.confirmQuit
              ? binding.confirmQuit(confirmQuit)
              : typeof window === "undefined" || window.confirm(confirmQuit),
          scoreboard: ({ score }) => {
            const local = scoreboard?.find(isLocal);
            if (local && local.score !== score) {
              local.score = score;
              scoreboard?.sort(byScore);
            }
            return scoreboard;
          },
        },
      });
      started = true;
      applyStart();
    } catch (error) {
      if (controller.signal.aborted) return;
      fail(error);
    }
  }

  function begin(match: Match): void {
    matchLoad?.abort();
    matchLoad = new AbortController();
    chartKey = match.chartId;
    matchVideoId = match.song.videoId;
    void load(match, matchLoad);
  }

  function scores({ players }: ScoresMessage): void {
    scoreboard = players
      .map(({ id, name, score, finished, quit }) => ({
        name,
        score,
        finished,
        quit,
        you: id === client.id,
      }))
      .sort(byScore);
  }

  const unsubscribe = [
    client.on("welcome", () => {
      if (!client.room && room) {
        reset();
        room = null;
      }
    }),
    client.on("room", (message) => {
      room = message.room;
      if (room.state === "lobby") reset();
      else if (
        started &&
        room.players.some(({ id, finished }) => id === client.id && finished)
      )
        reset();
    }),
    client.on("load", (match) => {
      reset();
      relinquished = null;
      begin(match);
    }),
    client.on("go", (message) => {
      go = message.startAt;
      applyStart();
    }),
    client.on("resume", (message) => {
      const sameMatch =
        message.match?.chartId === chartKey &&
        room?.code === message.room.code &&
        (go === null || go === message.startAt);
      room = message.room;
      const self = room.players.find(({ id }) => id === client.id);
      if (
        !message.match ||
        self?.finished ||
        room.state === "results" ||
        room.state === "lobby"
      ) {
        if (game.phase !== "ended") reset();
        return;
      }
      if (
        relinquished?.chartId === message.match.chartId &&
        relinquished.roomCode === message.room.code &&
        relinquished.startAt === message.startAt
      )
        return;
      if (!sameMatch) reset();
      resume = { message, pending: client.pendingInputs() };
      go = message.startAt;
      if (!sameMatch || !matchLoad) begin(message.match);
      else applyStart();
    }),
    client.on("pong", applyStart),
    client.on("scores", scores),
    client.on("inputsRejected", (message) => {
      if (message.retryAfterMs !== null || !started) return;
      relinquished = { chartId: chartKey, roomCode: room?.code, startAt: go };
      reset();
      binding.onError?.(localizeServerMessage(message.message));
    }),
    client.on("results", ({ players }) => {
      const official = players.find(({ id }) => id === client.id);
      if (
        localResult &&
        official &&
        JSON.stringify(localResult.stats) !== JSON.stringify(official.stats)
      ) {
        console.warn("Multiplayer score mismatch.", {
          local: localResult.stats,
          servidor: official.stats,
        });
      }
    }),
    client.on("left", () => {
      room = null;
      reset();
    }),
  ];

  return () => {
    binding.audioEvents?.removeEventListener("error", playbackError);
    for (const remove of unsubscribe) remove();
    reset();
  };
}

const isLocal = (entry: { you: boolean }) => entry.you;
const byScore = (a: { score: number }, b: { score: number }) =>
  b.score - a.score;
