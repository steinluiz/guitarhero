import type { Chart, Lane } from "./chart-model.ts";
import { type EngineParams, type Input, isInput } from "./input.ts";
import {
  HIT_WINDOW_MS,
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

export class Engine {
  readonly chart: Chart;
  readonly params: EngineParams;
  readonly lastNoteEnd: number;
  readonly endTime: number;
  /** Reused read-only view for immediate reads, such as a render frame. */
  readonly liveStats: Stats;

  private noteStates: NoteState[] = [];
  private phraseStates: PhraseState[] = [];
  private currentTime = -Infinity;
  private inputs: Input[] = [];
  private inputCursor = 0;
  private noteCursor = 0;
  private events: EngineEvent[] | undefined;
  private held = [false, false, false, false, false];
  private sustains: (NoteState | undefined)[] = [];

  // Score is accumulated in thousandths of a point. Only inputs and rules
  // transitions commit score, so update/frame boundaries cannot change rounding.
  private scoreUnits = 0;
  private scoreTime = 0;
  private combo = 0;
  private maxCombo = 0;
  private hits = 0;
  private misses = 0;
  private phrasesCompleted = 0;
  private phrasesFailed = 0;
  private powerActivations = 0;
  private powerMs = 0;
  private powerEnd: number | null = null;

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
        return Math.round(engine.scoreAt(engine.currentTime) / 1000);
      },
      get combo() {
        return engine.combo;
      },
      get maxCombo() {
        return engine.maxCombo;
      },
      get hits() {
        return engine.hits;
      },
      get misses() {
        return engine.misses;
      },
      get accuracy() {
        const judged = engine.hits + engine.misses;
        return judged === 0 ? 0 : engine.hits / judged;
      },
      get total() {
        return engine.noteStates.length;
      },
      get multiplier() {
        return engine.multiplier();
      },
      get power() {
        return (
          (engine.powerEnd === null
            ? engine.powerMs
            : engine.powerEnd - engine.currentTime) / POWER_FULL_MS
        );
      },
      get powerActive() {
        return engine.powerEnd !== null;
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
    return this.currentTime;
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
    const previous = this.inputs.at(-1)?.t ?? this.currentTime;
    const queued = {
      ...input,
      t: Math.max(input.t, previous, this.currentTime),
    };
    this.inputs.push(queued);
    return queued;
  }

  /** Advance the simulation and return the events produced by this call. */
  update(t: number): readonly EngineEvent[] {
    if (!Number.isFinite(t) || t < this.currentTime)
      throw new RangeError("Invalid update time");
    this.events = undefined;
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
    this.noteStates = notes;
    this.phraseStates = phrases;
    this.currentTime = -Infinity;
    this.inputs.length = 0;
    this.inputCursor = 0;
    this.noteCursor = 0;
    this.held.fill(false);
    this.sustains.length = 0;
    this.scoreUnits = 0;
    this.scoreTime = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.hits = 0;
    this.misses = 0;
    this.phrasesCompleted = 0;
    this.phrasesFailed = 0;
    this.powerActivations = 0;
    this.powerMs = 0;
    this.powerEnd = null;
  }

  private advance(t: number): void {
    while (true) {
      const note = this.noteStates[this.noteCursor];
      if (note && note.status !== "pending") {
        this.noteCursor++;
        continue;
      }

      const deadline = note ? note.t + HIT_WINDOW_MS : Infinity;
      const powerEnd = this.powerEnd;
      if (powerEnd !== null && powerEnd <= t && powerEnd <= deadline) {
        this.commitScore(powerEnd);
        this.powerEnd = null;
        this.emit({ type: "powerEnded", t: powerEnd });
        continue;
      }

      // The late edge is inclusive. At the exact deadline a press can still hit.
      if (!note || deadline >= t) break;
      this.commitScore(deadline);
      note.status = "missed";
      this.misses++;
      this.combo = 0;
      this.emit({
        type: "miss",
        t: deadline,
        noteIndex: this.noteCursor,
        lane: note.lane,
      });
      if (note.starPhrase !== null) {
        const phrase = this.phraseStates[note.starPhrase];
        if (phrase && !phrase.failed) {
          phrase.failed = true;
          this.phrasesFailed++;
          this.emit({
            type: "phraseFailed",
            t: deadline,
            phraseIndex: note.starPhrase,
          });
        }
      }
      this.noteCursor++;
    }

    // Expired tails still contribute to the anchored score until the next
    // checkpoint. Only their renderer-facing held state changes here.
    for (const note of this.sustains) {
      if (note && note.t + note.len <= t) note.held = false;
    }
    this.currentTime = t;
  }

  private apply(input: Input): void {
    const { t } = input;
    if (input.kind === "power") {
      if (
        this.powerEnd === null &&
        this.powerMs >= POWER_MIN_TO_USE * POWER_FULL_MS
      ) {
        this.commitScore(t);
        this.powerEnd = t + this.powerMs;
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
    for (let index = this.noteCursor; index < this.noteStates.length; index++) {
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
      this.combo++;
      this.maxCombo = Math.max(this.combo, this.maxCombo);
      this.scoreUnits += POINTS_PER_NOTE * 1000 * this.multiplier();
      this.emit({ type: "hit", t, noteIndex: index, lane });
      if (note.starPhrase !== null) this.hitPhrase(t, note.starPhrase);
      return;
    }
    // Empty presses are reported for presentation and carry no combo penalty.
    this.emit({ type: "overstrum", t, lane });
  }

  private hitPhrase(t: number, phraseIndex: number): void {
    const phrase = this.phraseStates[phraseIndex];
    if (!phrase) return;
    phrase.hit++;
    if (phrase.failed || phrase.hit !== phrase.total) return;

    this.phrasesCompleted++;
    const gainedMs = POWER_FULL_MS * POWER_PER_PHRASE;
    if (this.powerEnd === null)
      this.powerMs = Math.min(POWER_FULL_MS, this.powerMs + gainedMs);
    else this.powerEnd = Math.min(t + POWER_FULL_MS, this.powerEnd + gainedMs);
    this.emit({ type: "phraseComplete", t, phraseIndex });
  }

  private multiplier(): number {
    const base = Math.min(4, 1 + Math.floor(this.combo / 10));
    return this.powerEnd === null ? base : base * 2;
  }

  private scoreAt(t: number): number {
    let score = this.scoreUnits;
    const points = SUSTAIN_POINTS_PER_SECOND * this.multiplier();
    for (const note of this.sustains) {
      if (note) {
        const start = Math.max(this.scoreTime, note.t);
        const end = Math.min(t, note.t + note.len);
        if (end > start) score += (end - start) * points;
      }
    }
    return score;
  }

  private commitScore(t: number): void {
    this.scoreUnits = this.scoreAt(t);
    this.scoreTime = t;
  }

  private emit(event: EngineEvent): void {
    this.events ??= [];
    this.events.push(event);
  }
}
