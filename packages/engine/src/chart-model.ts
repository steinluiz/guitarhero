export type Lane = 0 | 1 | 2 | 3 | 4;
export type Difficulty = "easy" | "medium" | "hard" | "expert";

/** Note onset and sustain length, in song-time milliseconds. */
export interface Note {
  readonly t: number;
  readonly lane: Lane;
  readonly len: number;
}

export interface Beat {
  readonly t: number;
  readonly bar: boolean;
}

export interface StarPhrase {
  readonly t0: number;
  readonly t1: number;
}

export interface TempoChange {
  readonly t: number;
  readonly bpm: number;
}

export interface ChartSection {
  readonly t: number;
  readonly name: string;
}

export interface Chart {
  readonly notes: readonly Note[];
  readonly beats: readonly Beat[];
  readonly starPhrases: readonly StarPhrase[];
  readonly tempoMap: readonly TempoChange[];
  readonly sections: readonly ChartSection[];
}
