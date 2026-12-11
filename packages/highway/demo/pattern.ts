import type { Chart, Lane, Note } from "@gh/engine";

// Each 12-second cycle contains all patterns, including abrupt density changes.
export function feedbackChart(base: Chart): Chart {
  const notes: Note[] = [];
  for (let cycle = 0; cycle < 24; cycle++) {
    const start = cycle * 12000;
    const add = (ms: number, lane: Lane, len = 0) =>
      notes.push({ t: start + ms, lane, len });
    add(500, 2);
    add(1300, 0, 800);
    add(2400, 4, 800);
    for (const lane of [1, 3] as const) add(3400, lane);
    for (const lane of [0, 2, 4] as const) add(3900, lane);
    for (const [section, rate] of [5, 10, 15, 20].entries()) {
      for (let i = 0; i < rate; i++)
        add(
          4500 + section * 1400 + (i * 1000) / rate,
          section === 0 || section === 3 ? 2 : ((i % 2) as Lane),
        );
    }
    add(10500, 1);
  }
  return { ...base, notes, starPhrases: [] };
}
