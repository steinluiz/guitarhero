import type { Chart, Difficulty, Lane, Note, StarPhrase } from "@gh/engine";
import { DIFFICULTIES, normalizeChart, type ParsedCharts } from "./model.ts";
import { makeTiming, type TickTempo } from "./timing.ts";

// Rock Band and Clone Hero PART GUITAR note ranges, easy through expert.
const MIDI_BASE = { easy: 60, medium: 72, hard: 84, expert: 96 };
const STAR_POWER_NOTE = 116;

type MidiEvent =
  | { type: "tempo"; tick: number; bpm: number }
  | { type: "on" | "off"; tick: number; note: number };
interface MidiTrack {
  name: string;
  events: MidiEvent[];
}

function readMidi(input: ArrayBuffer | Uint8Array): {
  division: number;
  tracks: MidiTrack[];
} {
  const data =
    input instanceof Uint8Array
      ? new DataView(input.buffer, input.byteOffset, input.byteLength)
      : new DataView(input);
  let position = 0;
  let limit = data.byteLength;
  const skip = (count: number) => {
    position += count;
    if (position > limit) throw new RangeError("arquivo MIDI truncado");
  };
  const u8 = () => {
    const start = position;
    skip(1);
    return data.getUint8(start);
  };
  const u16 = () => {
    const start = position;
    skip(2);
    return data.getUint16(start);
  };
  const u32 = () => {
    const start = position;
    skip(4);
    return data.getUint32(start);
  };
  const string = (length: number) => {
    const start = position;
    skip(length);
    let value = "";
    for (let i = start; i < position; i++)
      value += String.fromCharCode(data.getUint8(i));
    return value;
  };
  const vlq = () => {
    let value = 0;
    for (let i = 0; i < 4; i++) {
      const byte = u8();
      value = (value << 7) | (byte & 0x7f);
      if (byte < 0x80) return value;
    }
    throw new Error("valor MIDI inválido");
  };

  if (string(4) !== "MThd") throw new Error("não é um arquivo MIDI");
  const headerLength = u32();
  if (headerLength < 6) throw new Error("cabeçalho MIDI inválido");
  u16(); // format
  const trackCount = u16();
  const division = u16();
  if (division & 0x8000)
    throw new Error("MIDI com divisão SMPTE não suportado");
  if (division === 0) throw new Error("divisão MIDI inválida");
  skip(headerLength - 6);

  const tracks: MidiTrack[] = [];
  for (let i = 0; i < trackCount; i++) {
    const id = string(4);
    const length = u32();
    const end = position + length;
    if (end > data.byteLength) throw new RangeError("trilha MIDI truncada");
    if (id !== "MTrk") {
      skip(length);
      continue;
    }

    limit = end;
    const track: MidiTrack = { name: "", events: [] };
    let tick = 0;
    let status = 0;
    while (position < end) {
      tick += vlq();
      if (position === end) throw new RangeError("evento MIDI truncado");
      const next = data.getUint8(position);
      if (next >= 0x80) status = u8();

      if (status === 0xff) {
        const type = u8();
        const length = vlq();
        if (type === 0x03) track.name = string(length);
        else if (type === 0x51) {
          if (length !== 3) throw new Error("tempo MIDI inválido");
          const microseconds = (u8() << 16) | (u8() << 8) | u8();
          if (microseconds === 0) throw new Error("tempo MIDI inválido");
          track.events.push({ tick, type: "tempo", bpm: 60e6 / microseconds });
        } else skip(length);
        status = 0;
      } else if (status === 0xf0 || status === 0xf7) {
        skip(vlq());
        status = 0;
      } else {
        if (status < 0x80 || status >= 0xf0)
          throw new Error("status MIDI inválido");
        const kind = status & 0xf0;
        const note = u8();
        const velocity = kind === 0xc0 || kind === 0xd0 ? 0 : u8();
        if (kind === 0x90 && velocity > 0)
          track.events.push({ tick, type: "on", note });
        else if (kind === 0x80 || kind === 0x90)
          track.events.push({ tick, type: "off", note });
      }
    }
    limit = data.byteLength;
    tracks.push(track);
  }
  return { division, tracks };
}

export function parseMidiFile(input: ArrayBuffer | Uint8Array): ParsedCharts {
  const { division, tracks } = readMidi(input);
  const tempos: TickTempo[] = tracks.flatMap((track) =>
    track.events.filter((event) => event.type === "tempo"),
  );
  const { toSeconds, beatGrid, tempoMap } = makeTiming(tempos, division);
  const guitar =
    tracks.find((track) => /^PART GUITAR$/i.test(track.name.trim())) ??
    tracks.find((track) => /GUITAR/i.test(track.name));
  if (!guitar) throw new Error("trilha PART GUITAR não encontrada no .mid");

  const starPhrases: StarPhrase[] = [];
  let starOpen: number | undefined;
  for (const event of guitar.events) {
    if (event.type === "tempo" || event.note !== STAR_POWER_NOTE) continue;
    if (event.type === "on") starOpen = event.tick;
    else if (starOpen !== undefined) {
      starPhrases.push({
        t0: toSeconds(starOpen) * 1000,
        t1: toSeconds(event.tick) * 1000,
      });
      starOpen = undefined;
    }
  }

  const notesByDifficulty = new Map<Difficulty, Note[]>();
  let lastTick = 0;
  for (const { id } of DIFFICULTIES) {
    const open: (number | undefined)[] = [];
    const notes: Note[] = [];
    for (const event of guitar.events) {
      if (event.type === "tempo") continue;
      const lane = event.note - MIDI_BASE[id];
      if (lane < 0 || lane > 4) continue;
      if (event.type === "on") open[lane] = event.tick;
      else {
        const start = open[lane];
        if (start === undefined) continue;
        open[lane] = undefined;
        const t = toSeconds(start);
        const len =
          event.tick - start > division / 3 ? toSeconds(event.tick) - t : 0;
        notes.push({ t: t * 1000, lane: lane as Lane, len: len * 1000 });
        lastTick = Math.max(lastTick, event.tick);
      }
    }
    if (notes.length > 0) notesByDifficulty.set(id, notes);
  }

  const beats = beatGrid(lastTick);
  const charts: Partial<Record<Difficulty, Chart>> = {};
  for (const [id, notes] of notesByDifficulty) {
    charts[id] = normalizeChart({ notes, beats, starPhrases, tempoMap });
  }
  return { charts };
}
