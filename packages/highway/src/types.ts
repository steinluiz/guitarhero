// Optional legacy display data: HighwayFrame.waiting shows video buffering during play.
// ScoreboardEntry.quit and .finished append the original multiplayer status markers.
// Contract between the browser runtime (apps/web/src/game) and the Pixi renderer.
// The runtime builds one HighwayFrame per rAF and calls highway.render(frame).
// The renderer only reads; it never mutates engine state. Fields may be added
// (additively) by the renderer owner; never rename or remove without updating both sides.
import type {
  Beat,
  ChartSection,
  EngineEvent,
  NoteState,
  PhraseState,
  Stats,
} from "@gh/engine";

export type HighwayPhase =
  | "idle" // menu behind: draw the empty highway only
  | "loading" // waiting for the video (ads, buffering)
  | "ready" // multiplayer: loaded, waiting for the others / for startAt
  | "countdown"
  | "starting"
  | "playing"
  | "paused"
  | "ended";

export interface ScoreboardEntry {
  readonly name: string;
  readonly score: number;
  readonly you: boolean;
  /** Optional multiplayer status shown in the legacy scoreboard. */
  readonly finished?: boolean;
  readonly quit?: boolean;
}

export interface HighwayFrame {
  /** performance.now() of this frame, for effect animation (pulses, decay). */
  readonly nowMs: number;
  /** Render song time in ms (SongClock output, visual offset applied). */
  readonly songTimeMs: number;
  /** How many ms of chart are visible ahead of the strike line (speed setting). */
  readonly lookaheadMs: number;
  readonly phase: HighwayPhase;
  readonly mode: "play" | "record";

  readonly notes: readonly Readonly<NoteState>[];
  readonly phrases: readonly Readonly<PhraseState>[];
  readonly beats: readonly Beat[];
  readonly sections: readonly ChartSection[];
  /** Physical key state per lane (pressed buttons), independent of judging. */
  readonly heldLanes: readonly boolean[];
  readonly stats: Stats;
  /** 0..1 song progress for the top bar. */
  readonly progress: number;

  /** Countdown: ms remaining (>0) or <=0 on the "Rock!" downbeat. */
  readonly countdownRemainingMs: number;
  /** ms since loading started; used for the "Stuck? Click the highway" hint after 6 s. */
  readonly loadingElapsedMs: number;
  /** Shown as "offset N ms" in the info line when not null (adjustable offset). */
  readonly offsetLabelMs: number | null;
  /** Record mode: number of recorded notes for "RECORDING · N notes". */
  readonly recordedCount: number;
  readonly scoreboard: readonly ScoreboardEntry[] | null;
  /** Optional loading/buffering hint supplied by the runtime. */
  readonly waiting?: boolean;
}

/** Words the highway draws on the canvas, so the host can translate them. */
export interface HudText {
  readonly points: string;
  /** Prefix of the combo counter, with its trailing space. */
  readonly combo: string;
  /** Prefix and suffix of the recorded-note counter in record mode. */
  readonly recording: string;
  readonly recordedNotes: string;
  readonly recordHelp: string;
  readonly ad: string;
  readonly retry: string;
  readonly powerActive: string;
  readonly powerReady: string;
  readonly waitingPlayers: string;
  readonly loadingVideo: string;
  /** Appended to the name of a player who left the match. */
  readonly quit: string;
  /** Groups the digits of scores, as in 12,345, 12.345 or 12 345 (no-break space). */
  readonly digitGroup: "." | "," | "\u00a0";
}

export interface HighwayOptions {
  readonly canvas: HTMLCanvasElement;
  readonly software?: boolean;
  readonly backdrop?: HTMLCanvasElement;
  /** Device pixel ratio cap, default 2 (same as the legacy game). */
  readonly maxDpr?: number;
  /**
   * Multiplier for the neck's punch on a hit, read every frame: 0 turns it
   * off, 1 is the default strength. Defaults to 1.
   */
  readonly hitShake?: () => number;
  /** HUD words, read every frame so a language change applies at once. Defaults to English. */
  readonly text?: () => HudText;
}

export interface Highway {
  /** Active canvas when the renderer supplies one, including after backend fallback. */
  readonly canvas?: HTMLCanvasElement;
  /** CSS-pixel size of the canvas; the renderer applies min(devicePixelRatio, maxDpr). */
  resize(width: number, height: number): void;
  render(frame: HighwayFrame): void;
  /** Engine events of this frame (hit/miss/phrase/power) drive rings, particles, bursts, flashes. */
  pushEvents(events: readonly EngineEvent[], nowMs: number): void;
  /** Key-press feedback independent of judging (button press flash). */
  pressLane(lane: number, nowMs: number): void;
  destroy(): void;
}

export type CreateHighway = (options: HighwayOptions) => Promise<Highway>;
