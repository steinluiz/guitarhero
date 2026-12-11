import type { Beat, TempoChange } from "@gh/engine";

export interface TickTempo {
  tick: number;
  bpm: number;
}

// Keep the legacy seconds arithmetic, converting at the chart-model boundary.
export function makeTiming(
  tempos: readonly TickTempo[],
  resolution: number,
  offset = 0,
) {
  const sorted = [...tempos].sort((a, b) => a.tick - b.tick);
  if (sorted[0]?.tick !== 0) sorted.unshift({ tick: 0, bpm: 120 });
  let seconds = 0;
  let previous = { tick: 0, bpm: 120 };
  const entries = sorted.map((tempo) => {
    seconds +=
      ((tempo.tick - previous.tick) / resolution) * (60 / previous.bpm);
    previous = tempo;
    return { ...tempo, seconds };
  });
  const tempoMap: TempoChange[] = entries.map(({ bpm, seconds }) => ({
    t: (seconds + offset) * 1000,
    bpm,
  }));

  function toSeconds(tick: number): number {
    let low = 0;
    let high = entries.length;
    while (low + 1 < high) {
      const middle = Math.floor((low + high) / 2);
      if ((entries[middle]?.tick ?? Infinity) <= tick) low = middle;
      else high = middle;
    }
    const tempo = entries[low];
    if (!tempo) throw new Error("mapa de tempo vazio");
    return (
      tempo.seconds +
      ((tick - tempo.tick) / resolution) * (60 / tempo.bpm) +
      offset
    );
  }

  function beatGrid(lastTick: number): Beat[] {
    const count = Math.floor(lastTick / resolution) + 2;
    if (count > 1_000_000) throw new RangeError("o chart tem batidas demais");
    return Array.from({ length: count }, (_, beat) => ({
      t: toSeconds(beat * resolution) * 1000,
      bar: beat % 4 === 0,
    }));
  }

  return { toSeconds, beatGrid, tempoMap };
}
