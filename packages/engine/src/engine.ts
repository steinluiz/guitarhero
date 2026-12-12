import type { Chart, Lane } from "./chart-model.ts";
import { type EngineParams, type Input, isInput } from "./input.ts";
import {
  COMBO_PER_MULTIPLIER,
  HIT_WINDOW_MS,
  MAX_MULTIPLIER,
  POINTS_PER_NOTE,
  POWER_FULL_MS,
  POWER_MIN_TO_USE,
  POWER_PER_PHRASE,
  SONG_END_GRACE_MS,
  SUSTAIN_POINTS_PER_SECOND,
} from "./rules.ts";
import {
  assignPhrases,
  type NoteState,
  type PhraseState,
} from "./star-phrases.ts";

export type EngineEvent =
  | {
      readonly type: "hit" | "miss";
      readonly t: number;
      readonly noteIndex: number;
      readonly lane: Lane;
    }
  | { readonly type: "overstrum"; readonly t: number; readonly lane: Lane }
  | {
      readonly type: "phraseComplete" | "phraseFailed";
      readonly t: number;
      readonly phraseIndex: number;
    }
  | { readonly type: "powerActivated" | "powerEnded"; readonly t: number };

export interface Stats {
  readonly score: number;
  readonly combo: number;
  readonly maxCombo: number;
  readonly hits: number;
  readonly misses: number;
  readonly accuracy: number;
  readonly total: number;
  readonly multiplier: number;
  readonly power: number;
  readonly powerActive: boolean;
  readonly powerActivations: number;
  readonly phrasesCompleted: number;
  readonly phrasesFailed: number;
}

const NO_EVENTS: readonly EngineEvent[] = Object.freeze([]);
const DEFAULT_PARAMS: EngineParams = { difficulty: "expert" };

// Score uses thousandths of a point. Only input and rule transitions commit it.
interface Timeline {
  currentTime: number;
  noteCursor: number;
  scoreUnits: number;
  scoreTime: number;
  combo: number;
  misses: number;
  powerEnd: number | null;
}

function initialTimeline(): Timeline {
  return {
    currentTime: -Infinity,
    noteCursor: 0,
    scoreUnits: 0,
    scoreTime: 0,
    combo: 0,
    misses: 0,
    powerEnd: null,
  };
}

export class Engine {
  readonly chart: Chart;
  readonly params: EngineParams;
  readonly lastNoteEnd: number;
  readonly endTime: number;
  /** Reused read-only view for immediate reads, such as a render frame. */
  readonly liveStats: Stats;

  private timeline = initialTimeline();
  private projection: Timeline | undefined;
  private noteStates: NoteState[] = [];
  private phraseStates: PhraseState[] = [];
  private inputs: Input[] = [];
  private inputCursor = 0;
  private events: EngineEvent[] | undefined;
  private held = [false, false, false, false, false];
  private sustains: (NoteState | undefined)[] = [];

  private maxCombo = 0;
  private hits = 0;
  private phrasesCompleted = 0;
  private phrasesFailed = 0;
  private powerActivations = 0;
  private powerMs = 0;

  constructor(chart: Chart, params: EngineParams = DEFAULT_PARAMS) {
    this.chart = chart;
    this.params = params;
    this.lastNoteEnd = chart.notes.reduce(
      (end, note) => Math.max(end, note.t + note.len),
      0,
    );
    this.endTime = this.lastNoteEnd + SONG_END_GRACE_MS;
    const engine = this;
    this.liveStats = Object.freeze({
      get score() {
        return Math.round(engine.scoreAt(engine.timeline.currentTime) / 1000);
      },
      get combo() {
        return engine.timeline.combo;
      },
      get maxCombo() {
        return engine.maxCombo;
      },
      get hits() {
        return engine.hits;
      },
      get misses() {
        return engine.timeline.misses;
      },
      get accuracy() {
        const judged = engine.hits + engine.timeline.misses;
        return judged === 0 ? 0 : engine.hits / judged;
      },
      get total() {
        return engine.noteStates.length;
      },
      get multiplier() {
        return engine.multiplier();
      },
      get power() {
        const fraction =
          (engine.timeline.powerEnd === null
            ? engine.powerMs
            : engine.timeline.powerEnd - engine.timeline.currentTime) /
          POWER_FULL_MS;
        return Math.max(0, Math.min(1, fraction));
      },
      get powerActive() {
        return engine.timeline.powerEnd !== null;
      },
      get powerActivations() {
        return engine.powerActivations;
      },
      get phrasesCompleted() {
        return engine.phrasesCompleted;
      },
      get phrasesFailed() {
        return engine.phrasesFailed;
      },
    });
    this.reset();
  }

  get time(): number {
    return this.timeline.currentTime;
  }

  get notes(): readonly Readonly<NoteState>[] {
    return this.noteStates;
  }

  get phrases(): readonly Readonly<PhraseState>[] {
    return this.phraseStates;
  }

  get heldLanes(): readonly boolean[] {
    return this.held;
  }

  /** Snapshot for consumers that retain stats across simulation updates. */
  get stats(): Stats {
    return { ...this.liveStats };
  }

  /** Queue an input, returning the effective timestamp to retain in a replay. */
  queue(input: Input): Input {
    if (!isInput(input)) throw new TypeError("Invalid game input");
    const previous = this.inputs.at(-1)?.t ?? this.timeline.currentTime;
    const queued = {
      ...input,
      t: Math.max(input.t, previous, this.timeline.currentTime),
    };
    this.inputs.push(queued);
    return queued;
  }

  /** Advance the simulation and return the events produced by this call. */
  update(t: number): readonly EngineEvent[] {
    if (!Number.isFinite(t) || t < this.timeline.currentTime)
      throw new RangeError("Invalid update time");
    this.events = undefined;
    this.projection = undefined;
    while (this.inputCursor < this.inputs.length) {
      const input = this.inputs[this.inputCursor];
      if (!input || input.t > t) break;
      this.advance(input.t);
      this.apply(input);
      this.inputCursor++;
    }
    if (this.inputCursor === this.inputs.length) {
      this.inputs.length = 0;
      this.inputCursor = 0;
    } else if (
      this.inputCursor > 1024 &&
      this.inputCursor * 2 >= this.inputs.length
    ) {
      this.inputs = this.inputs.slice(this.inputCursor);
      this.inputCursor = 0;
    }
    this.advance(t);
    return this.events ?? NO_EVENTS;
  }

  /** Reset, replay inputs through t and retain any future inputs in the queue. */
  processUpTo(t: number, inputs: readonly Input[]): readonly EngineEvent[] {
    if (!Number.isFinite(t)) throw new RangeError("Invalid replay time");
    if (!inputs.every(isInput)) throw new TypeError("Invalid game input");
    this.reset();
    for (const input of inputs) this.queue(input);
    return this.update(t);
  }

  private reset(): void {
    const { notes, phrases } = assignPhrases(
      this.chart.notes,
      this.chart.starPhrases,
      this.params.difficulty,
    );
    this.timeline = initialTimeline();
    this.projection = undefined;
    this.noteStates = notes;
    this.phraseStates = phrases;
    this.inputs.length = 0;
    this.inputCursor = 0;
    this.held.fill(false);
    this.sustains.length = 0;
    this.maxCombo = 0;
    this.hits = 0;
    this.phrasesCompleted = 0;
    this.phrasesFailed = 0;
    this.powerActivations = 0;
    this.powerMs = 0;
  }

  /** Project the scoreboard without queuing inputs, mutating judgment, or emitting events. */
  projectScore(t: number): Pick<Stats, "score" | "combo" | "accuracy"> {
    if (!Number.isFinite(t) || t < this.timeline.currentTime)
      throw new RangeError("Invalid projection time");
    if (!this.projection || t < this.projection.currentTime)
      this.projection = { ...this.timeline };
    const state = this.projection;
    this.advanceTimeline(t, state);
    const judged = this.hits + state.misses;
    return {
      score: Math.round(this.scoreAt(t, state) / 1000),
      combo: state.combo,
      accuracy: judged === 0 ? 0 : this.hits / judged,
    };
  }

  private advance(t: number): void {
    this.advanceTimeline(t, this.timeline);
    // Expired tails still contribute to the anchored score until the next
    // checkpoint. Only their renderer-facing held state changes here.
    for (const note of this.sustains) {
      if (note && note.t + note.len <= t) note.held = false;
    }
  }

  private advanceTimeline(t: number, state: Timeline): void {
    const authoritative = state === this.timeline;
    while (true) {
      const note = this.noteStates[state.noteCursor];
      if (note && note.status !== "pending") {
        state.noteCursor++;
        continue;
      }

      const deadline = note ? note.t + HIT_WINDOW_MS : Infinity;
      const powerEnd = state.powerEnd;
      if (powerEnd !== null && powerEnd <= t && powerEnd <= deadline) {
        this.commitScore(powerEnd, state);
        state.powerEnd = null;
        if (authoritative) this.emit({ type: "powerEnded", t: powerEnd });
        continue;
      }

      // The late edge is inclusive. At the exact deadline a press can still hit.
      if (!note || deadline >= t) break;
      this.commitScore(deadline, state);
      state.misses++;
      state.combo = 0;
      if (authoritative) this.miss(note, deadline, state.noteCursor);
      state.noteCursor++;
    }
    state.currentTime = t;
  }

  private miss(note: NoteState, t: number, noteIndex: number): void {
    note.status = "missed";
    this.emit({ type: "miss", t, noteIndex, lane: note.lane });
    if (note.starPhrase === null || this.voidPhraseUnderPower(note.starPhrase))
      return;
    this.failPhrase(t, note.starPhrase);
  }

  private failPhrase(t: number, phraseIndex: number): void {
    const phrase = this.phraseStates[phraseIndex];
    if (phrase && !phrase.failed) {
      phrase.failed = true;
      this.phrasesFailed++;
      this.emit({ type: "phraseFailed", t, phraseIndex });
    }
  }

  /**
   * A phrase whose first note arrives while power is active cannot charge
   * power: all of its notes become normal notes.
   */
  private voidPhraseUnderPower(phraseIndex: number): boolean {
    const phrase = this.phraseStates[phraseIndex];
    if (
      this.timeline.powerEnd === null ||
      !phrase ||
      phrase.hit > 0 ||
      phrase.failed
    )
      return false;
    for (const note of this.noteStates)
      if (note.starPhrase === phraseIndex) note.starPhrase = null;
    return true;
  }

  private apply(input: Input): void {
    const { t } = input;
    if (input.kind === "power") {
      if (
        this.timeline.powerEnd === null &&
        this.powerMs >= POWER_MIN_TO_USE * POWER_FULL_MS
      ) {
        this.commitScore(t);
        this.timeline.powerEnd = t + this.powerMs;
        this.powerMs = 0;
        this.powerActivations++;
        this.emit({ type: "powerActivated", t });
      }
      return;
    }

    const { lane } = input;
    if (input.kind === "up") {
      this.held[lane] = false;
      const sustain = this.sustains[lane];
      if (sustain) {
        this.commitScore(t);
        sustain.held = false;
        this.sustains[lane] = undefined;
      }
    } else if (!this.held[lane]) {
      this.held[lane] = true;
      this.hit(t, lane);
    }
  }

  private hit(t: number, lane: Lane): void {
    for (
      let index = this.timeline.noteCursor;
      index < this.noteStates.length;
      index++
    ) {
      const note = this.noteStates[index];
      if (!note || t < note.t - HIT_WINDOW_MS) break;
      if (note.lane !== lane || note.status !== "pending") continue;

      this.commitScore(t);
      note.status = "hit";
      if (note.len > 0 && t < note.t + note.len) {
        note.held = true;
        this.sustains[lane] = note;
      }
      this.hits++;
      this.timeline.combo++;
      this.maxCombo = Math.max(this.timeline.combo, this.maxCombo);
      this.timeline.scoreUnits += POINTS_PER_NOTE * 1000 * this.multiplier();
      this.emit({ type: "hit", t, noteIndex: index, lane });
      if (
        note.starPhrase !== null &&
        !this.voidPhraseUnderPower(note.starPhrase)
      )
        this.hitPhrase(t, note.starPhrase);
      return;
    }
    // An empty press breaks the combo, so mashing every lane cannot keep a
    // streak alive. It is not a missed note: accuracy and misses stay as is.
    this.commitScore(t);
    this.timeline.combo = 0;
    this.emit({ type: "overstrum", t, lane });
    // It also breaks a star phrase in progress, or one whose first note is
    // already inside the hit window.
    const next = this.noteStates[this.timeline.noteCursor];
    if (next?.starPhrase == null) return;
    const phrase = this.phraseStates[next.starPhrase];
    if (phrase && (phrase.hit > 0 || t >= next.t - HIT_WINDOW_MS))
      this.failPhrase(t, next.starPhrase);
  }

  private hitPhrase(t: number, phraseIndex: number): void {
    const phrase = this.phraseStates[phraseIndex];
    if (!phrase) return;
    phrase.hit++;
    if (phrase.failed || phrase.hit !== phrase.total) return;

    this.phrasesCompleted++;
    const gainedMs = POWER_FULL_MS * POWER_PER_PHRASE;
    if (this.timeline.powerEnd === null)
      this.powerMs = Math.min(POWER_FULL_MS, this.powerMs + gainedMs);
    else
      this.timeline.powerEnd = Math.min(
        t + POWER_FULL_MS,
        this.timeline.powerEnd + gainedMs,
      );
    this.emit({ type: "phraseComplete", t, phraseIndex });
  }

  private multiplier(state = this.timeline): number {
    const base = Math.min(
      MAX_MULTIPLIER,
      1 + Math.floor(state.combo / COMBO_PER_MULTIPLIER),
    );
    return state.powerEnd === null ? base : base * 2;
  }

  private scoreAt(t: number, state = this.timeline): number {
    let score = state.scoreUnits;
    const points = SUSTAIN_POINTS_PER_SECOND * this.multiplier(state);
    for (const note of this.sustains) {
      if (note) {
        const start = Math.max(state.scoreTime, note.t);
        const end = Math.min(t, note.t + note.len);
        if (end > start) score += (end - start) * points;
      }
    }
    return score;
  }

  private commitScore(t: number, state = this.timeline): void {
    state.scoreUnits = this.scoreAt(t, state);
    state.scoreTime = t;
  }

  private emit(event: EngineEvent): void {
    this.events ??= [];
    this.events.push(event);
  }
}
