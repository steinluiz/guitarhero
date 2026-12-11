import {
  type Chart,
  COUNTDOWN_MS,
  type Difficulty,
  ENGINE_VERSION,
  type Input,
  SONG_END_GRACE_MS,
  type Stats,
} from "@gh/engine";
import {
  type ClientMessage,
  MAX_PLAYERS,
  MAX_RESUME_EVENTS,
  MAX_SONG_TIME_MS,
  type Match,
  type Player,
  type PlayerResult,
  PROTOCOL_VERSION,
  type RoomState,
  type ServerMessage,
} from "@gh/protocol";
import { selectDifficulty } from "../../../chart-selection.ts";
import {
  matchAlreadyStarted,
  missingChart,
  roomFull,
  waitingForPlayers,
} from "../../../pt-BR.ts";
import type { RoomSong } from "./catalog.ts";

export const LOAD_TIMEOUT_MS = 25_000;
export const START_DELAY_MS = 4_000;
export const SCORE_INTERVAL_MS = 250;
export const SEAT_HOLD_MS = 60_000;

const INPUT_LEAD_TOLERANCE_MS = 750;
const INPUTS_PER_MS = 0.08;
const INPUT_BURST = 48;

interface InputBatch {
  readonly seq: number;
  readonly events: readonly Input[];
  readonly total: number;
  readonly credit: number;
  readonly previous: InputBatch | null;
}

interface Seat extends Player {
  readonly batch: InputBatch | null;
  readonly stats: Stats | null;
  readonly quit: boolean;
}

interface ActiveMatch {
  readonly wire: Match;
  readonly endTime: number;
}

export interface Room {
  readonly code: string;
  readonly hostId: string;
  readonly state: RoomState["state"];
  readonly difficulty: Difficulty;
  readonly song: RoomSong | null;
  readonly players: readonly Seat[];
  readonly match: ActiveMatch | null;
  readonly startAt: number | null;
}

type RoomCommand =
  | Extract<
      ClientMessage,
      {
        type:
          | "setDifficulty"
          | "ready"
          | "start"
          | "loaded"
          | "inputs"
          | "finished"
          | "backToLobby";
      }
    >
  | { readonly type: "setSong"; readonly song: RoomSong };

export type RoomAction =
  | {
      readonly type: "join" | "connect" | "rename";
      readonly id: string;
      readonly name: string;
    }
  | { readonly type: "leave" | "disconnect"; readonly id: string }
  | {
      readonly type: "command";
      readonly id: string;
      readonly message: RoomCommand;
    }
  | { readonly type: "loadTimeout" | "scoreTick" }
  | {
      readonly type: "seatTimeout";
      readonly id: string;
      readonly since: number;
    }
  | {
      readonly type: "scored";
      readonly id: string;
      readonly stats: Stats;
      readonly final: boolean;
    };

type Outgoing<T = ServerMessage> = T extends ServerMessage
  ? Omit<T, "protocolVersion">
  : never;

export type RoomEffect =
  | {
      readonly type: "send";
      readonly id: string;
      readonly message: ServerMessage;
    }
  | { readonly type: "broadcast"; readonly message: ServerMessage }
  | {
      readonly type: "timer";
      readonly key: string;
      readonly delay: number;
      readonly action: RoomAction;
    }
  | { readonly type: "cancelTimer"; readonly key: string }
  | { readonly type: "dropSeat"; readonly id: string }
  | {
      readonly type: "initEngines";
      readonly chart: Chart;
      readonly difficulty: Difficulty;
      readonly ids: readonly string[];
    }
  | {
      readonly type: "score";
      readonly id: string;
      readonly events: readonly Input[];
      readonly through: number;
      readonly final: boolean;
    }
  | { readonly type: "clearEngines" };

export interface RoomTransition {
  readonly room: Room | null;
  readonly effects: readonly RoomEffect[];
}

function send(id: string, message: Outgoing): RoomEffect {
  return {
    type: "send",
    id,
    message: { ...message, protocolVersion: PROTOCOL_VERSION },
  };
}

function broadcast(message: Outgoing): RoomEffect {
  return {
    type: "broadcast",
    message: { ...message, protocolVersion: PROTOCOL_VERSION },
  };
}

function resetSeat(
  player: Pick<Seat, "id" | "name" | "presence" | "ready">,
): Seat {
  return {
    ...player,
    loaded: false,
    finished: false,
    batch: null,
    stats: null,
    quit: false,
  };
}

function replaceSeat(room: Room, player: Seat): Room {
  return {
    ...room,
    players: room.players.map((seat) =>
      seat.id === player.id ? player : seat,
    ),
  };
}

function publishRoom(room: Room, effects: RoomEffect[] = []): RoomTransition {
  return {
    room,
    effects: [
      ...effects,
      broadcast({ type: "room", room: RoomActor.snapshot(room) }),
    ],
  };
}

function results(room: Room): PlayerResult[] {
  return room.players.flatMap(({ id, name, stats, quit }) =>
    stats ? [{ id, name, stats, quit }] : [],
  );
}

function progress(room: Room, now: number): RoomTransition {
  if (
    room.state === "loading" &&
    room.players.every(({ loaded, finished }) => loaded || finished)
  )
    return go(room, now);
  if (
    room.state === "playing" &&
    room.players.every(({ finished, stats }) => finished && stats !== null)
  ) {
    const next = { ...room, state: "results" } as const;
    return publishRoom(next, [
      { type: "cancelTimer", key: "scores" },
      broadcast({ type: "results", players: results(next) }),
    ]);
  }
  return publishRoom(room);
}

function go(room: Room, now: number): RoomTransition {
  const next = {
    ...room,
    state: "playing",
    startAt: now + START_DELAY_MS,
  } as const;
  const effects: RoomEffect[] = [
    { type: "cancelTimer", key: "load" },
    broadcast({ type: "go", startAt: next.startAt }),
    {
      type: "timer",
      key: "scores",
      delay: SCORE_INTERVAL_MS,
      action: { type: "scoreTick" },
    },
  ];
  if (room.players.every(({ finished }) => finished)) {
    const completed = progress(next, now);
    return {
      room: completed.room,
      effects: [...effects, ...completed.effects],
    };
  }
  return publishRoom(next, effects);
}

function scoreInputs(
  room: Room,
  player: Seat,
  message: Extract<ClientMessage, { type: "inputs" }>,
  now: number,
): RoomTransition {
  if (room.state !== "playing" || !room.match || room.startAt === null)
    return { room, effects: [] };
  const last = player.batch;
  if (last && message.seq <= last.seq)
    return { room, effects: [send(player.id, { type: "ack", seq: last.seq })] };
  if (player.finished || message.seq !== (last?.seq ?? -1) + 1)
    return { room, effects: [] };

  const offset = room.match.wire.song.offsetMs;
  const minTime = -COUNTDOWN_MS - offset - INPUT_LEAD_TOLERANCE_MS;
  const maxTime = Math.min(
    room.match.endTime,
    MAX_SONG_TIME_MS,
    now - room.startAt - offset + INPUT_LEAD_TOLERANCE_MS,
  );
  const total = (last?.total ?? 0) + message.events.length;
  if (total > MAX_RESUME_EVENTS) return { room, effects: [] };
  let previousTime = last?.events.at(-1)?.t ?? minTime;
  let credit = last?.credit ?? INPUT_BURST;
  for (const { t } of message.events) {
    if (t < previousTime || t > maxTime) return { room, effects: [] };
    credit =
      Math.min(INPUT_BURST, credit + (t - previousTime) * INPUTS_PER_MS) - 1;
    if (credit < 0) return { room, effects: [] };
    previousTime = t;
  }

  return {
    room: replaceSeat(room, {
      ...player,
      batch: {
        seq: message.seq,
        events: message.events,
        credit,
        total,
        previous: last,
      },
    }),
    effects: [
      {
        type: "score",
        id: player.id,
        events: message.events,
        through: previousTime,
        final: false,
      },
      send(player.id, { type: "ack", seq: message.seq }),
    ],
  };
}

function start(room: Room, id: string): RoomTransition {
  if (!room.song) return { room, effects: [] };
  const waiting = room.players.filter((p) => p.id !== id && !p.ready);
  if (waiting.length)
    return {
      room,
      effects: [
        send(id, {
          type: "error",
          message: waitingForPlayers(waiting.map((p) => p.name)),
        }),
      ],
    };
  const { song, charts } = room.song;
  const selected = selectDifficulty(charts, room.difficulty);
  if (!selected)
    return {
      room,
      effects: [send(id, { type: "error", message: missingChart })],
    };

  const { chart, chartId } = selected;
  const wire: Match = {
    song,
    chartId,
    rules: { difficulty: room.difficulty },
    engineVersion: ENGINE_VERSION,
    ...(song.custom ? { chart } : {}),
  };
  const endTime =
    chart.notes.reduce((end, note) => Math.max(end, note.t + note.len), 0) +
    SONG_END_GRACE_MS;
  return publishRoom(
    {
      ...room,
      state: "loading",
      startAt: null,
      match: { wire, endTime },
      players: room.players.map(resetSeat),
    },
    [
      {
        type: "initEngines",
        chart,
        difficulty: room.difficulty,
        ids: room.players.map(({ id }) => id),
      },
      broadcast({ ...wire, type: "load" }),
      {
        type: "timer",
        key: "load",
        delay: LOAD_TIMEOUT_MS,
        action: { type: "loadTimeout" },
      },
    ],
  );
}

function command(
  room: Room,
  player: Seat,
  message: RoomCommand,
  now: number,
): RoomTransition {
  const open = room.state === "lobby" || room.state === "results";
  const host = room.hostId === player.id;
  switch (message.type) {
    case "setSong":
    case "setDifficulty":
      if (host && open)
        return publishRoom({
          ...room,
          ...(message.type === "setSong"
            ? { song: message.song }
            : { difficulty: message.diff }),
          players: room.players.map((seat) => ({ ...seat, ready: false })),
        });
      break;
    case "ready":
      return publishRoom(
        replaceSeat(room, { ...player, ready: message.ready }),
      );
    case "start":
      if (host && open) return start(room, player.id);
      break;
    case "loaded":
      if (room.state === "loading" || room.state === "playing")
        return progress(replaceSeat(room, { ...player, loaded: true }), now);
      break;
    case "inputs":
      return scoreInputs(room, player, message, now);
    case "finished":
      if (
        room.match &&
        !player.finished &&
        (room.state === "playing" ||
          (room.state === "loading" && message.quit)) &&
        message.lastSeq === (player.batch?.seq ?? null)
      ) {
        const quit = message.quit ?? false;
        return {
          room: replaceSeat(room, { ...player, finished: true, quit }),
          effects: [
            {
              type: "score",
              id: player.id,
              events: [],
              final: true,
              through: quit
                ? (player.batch?.events.at(-1)?.t ??
                  -COUNTDOWN_MS - room.match.wire.song.offsetMs)
                : room.match.endTime,
            },
          ],
        };
      }
      break;
    case "backToLobby":
      if (host && room.state === "results")
        return publishRoom(
          {
            ...room,
            state: "lobby",
            startAt: null,
            match: null,
            players: room.players.map((seat) =>
              resetSeat({ ...seat, ready: false }),
            ),
          },
          [{ type: "clearEngines" }],
        );
      break;
  }
  return { room, effects: [] };
}

/** A pure room reducer. The caller supplies time and executes the returned effects. */
export const RoomActor = {
  create(code: string, id: string, name: string): Room {
    return {
      code,
      hostId: id,
      state: "lobby",
      difficulty: "medium",
      song: null,
      match: null,
      startAt: null,
      players: [
        resetSeat({ id, name, presence: { kind: "connected" }, ready: false }),
      ],
    };
  },

  snapshot(room: Room): RoomState {
    return {
      code: room.code,
      hostId: room.hostId,
      state: room.state,
      difficulty: room.difficulty,
      song: room.song?.song ?? null,
      players: room.players.map(
        ({ id, name, presence, ready, loaded, finished }) => ({
          id,
          name,
          presence,
          ready,
          loaded,
          finished,
        }),
      ),
    };
  },

  joinError(room: Room, id: string): string | undefined {
    if (room.players.some((player) => player.id === id)) return undefined;
    if (room.state !== "lobby" && room.state !== "results")
      return matchAlreadyStarted;
    if (room.players.length >= MAX_PLAYERS) return roomFull;
  },

  reduce(room: Room, action: RoomAction, now: number): RoomTransition {
    if (action.type === "loadTimeout" && room.state === "loading")
      return go(room, now);
    if (action.type === "scoreTick" && room.state === "playing") {
      return {
        room,
        effects: [
          broadcast({
            type: "scores",
            players: room.players.map(
              ({ id, name, stats, finished, quit }) => ({
                id,
                name,
                score: stats?.score ?? 0,
                combo: stats?.combo ?? 0,
                accuracy: stats?.accuracy ?? 0,
                finished,
                quit,
              }),
            ),
          }),
          {
            type: "timer",
            key: "scores",
            delay: SCORE_INTERVAL_MS,
            action: { type: "scoreTick" },
          },
        ],
      };
    }
    if (!("id" in action)) return { room, effects: [] };
    const { id } = action;
    const player = room.players.find((seat) => seat.id === id);
    if (action.type === "join") {
      const error = RoomActor.joinError(room, id);
      if (error)
        return { room, effects: [send(id, { type: "error", message: error })] };
      const next = player
        ? room
        : {
            ...room,
            players: [
              ...room.players,
              resetSeat({
                id,
                name: action.name,
                presence: { kind: "connected" },
                ready: false,
              }),
            ],
          };
      return publishRoom(
        next,
        next.state === "results"
          ? [send(id, { type: "results", players: results(next) })]
          : [],
      );
    }
    if (!player) return { room, effects: [] };

    switch (action.type) {
      case "rename":
        return publishRoom(replaceSeat(room, { ...player, name: action.name }));
      case "connect": {
        const next = replaceSeat(room, {
          ...player,
          name: action.name,
          presence: { kind: "connected" },
        });
        const batches: (readonly Input[])[] = [];
        for (let batch = player.batch; batch; batch = batch.previous)
          batches.push(batch.events);
        return publishRoom(next, [
          { type: "cancelTimer", key: id },
          send(id, {
            type: "resume",
            room: RoomActor.snapshot(next),
            startAt: next.startAt,
            lastAckSeq: player.batch?.seq ?? null,
            ackedInputs: batches.reverse().flat(),
            ...(next.match ? { match: next.match.wire } : {}),
          }),
          ...(next.state === "results"
            ? [send(id, { type: "results", players: results(next) })]
            : []),
        ]);
      }
      case "disconnect":
        return publishRoom(
          replaceSeat(room, {
            ...player,
            presence: { kind: "disconnected", since: now },
          }),
          [
            {
              type: "timer",
              key: id,
              delay: SEAT_HOLD_MS,
              action: { type: "seatTimeout", id, since: now },
            },
          ],
        );
      case "seatTimeout":
      case "leave": {
        if (
          action.type === "seatTimeout" &&
          (player.presence.kind !== "disconnected" ||
            player.presence.since !== action.since)
        )
          break;
        const players = room.players.filter((seat) => seat.id !== id);
        const first = players[0];
        const effects: RoomEffect[] = [
          { type: "cancelTimer", key: id },
          { type: "dropSeat", id },
        ];
        if (!first) return { room: null, effects };
        const next = progress(
          {
            ...room,
            hostId: room.hostId === id ? first.id : room.hostId,
            players,
          },
          now,
        );
        return { room: next.room, effects: [...effects, ...next.effects] };
      }
      case "command":
        if (player.presence.kind === "connected")
          return command(room, player, action.message, now);
        break;
      case "scored": {
        const next = replaceSeat(room, { ...player, stats: action.stats });
        return action.final ? progress(next, now) : { room: next, effects: [] };
      }
    }
    return { room, effects: [] };
  },
};
