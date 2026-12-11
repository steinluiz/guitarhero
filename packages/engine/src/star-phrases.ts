import type { Difficulty, Note, StarPhrase } from "./chart-model.ts";
import { CHORD_TOLERANCE_MS, STAR_EVERY, STAR_PHRASE } from "./rules.ts";

export interface PhraseState {
  total: number;
  hit: number;
  failed: boolean;
}

export interface NoteState extends Note {
  starPhrase: number | null;
  status: "pending" | "hit" | "missed";
  held: boolean;
  sustainCompleted?: boolean;
}

export function assignPhrases(
  chartNotes: readonly Note[],
  ranges: readonly StarPhrase[],
  difficulty: Difficulty,
): { notes: NoteState[]; phrases: PhraseState[] } {
  const notes = chartNotes.map(
    (note): NoteState => ({
      ...note,
      starPhrase: null,
      status: "pending",
      held: false,
    }),
  );
  const phrases: PhraseState[] = [];

  if (ranges.length > 0) {
    // Match the legacy authored-phrase tolerance at both boundaries.
    let first = 0;
    for (const { t0, t1 } of ranges) {
      while ((notes[first]?.t ?? Infinity) < t0 - CHORD_TOLERANCE_MS) first++;
      const start = first;
      for (
        let note = notes[first];
        note && note.t < t1 - CHORD_TOLERANCE_MS;
        note = notes[++first]
      ) {
        note.starPhrase = phrases.length;
      }
      if (first > start)
        phrases.push({ total: first - start, hit: 0, failed: false });
    }
  } else {
    let count = 0;
    let groupTime = -Infinity;
    let phraseGroups = 0;
    let phrase: PhraseState | undefined;
    for (const note of notes) {
      if (note.t - groupTime > CHORD_TOLERANCE_MS) {
        groupTime = note.t;
        if (phraseGroups === STAR_PHRASE) phrase = undefined;
        if (phrase) phraseGroups++;
        else if (++count > STAR_EVERY[difficulty]) {
          phrase = { total: 0, hit: 0, failed: false };
          phrases.push(phrase);
          count = 0;
          phraseGroups = 1;
        }
      }
      if (phrase) {
        note.starPhrase = phrases.length - 1;
        phrase.total++;
      }
    }
  }

  return { notes, phrases };
}
