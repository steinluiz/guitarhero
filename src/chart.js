// Charts: lista de notas { t: segundos, lane: 0..4, len: segundos de sustain }.
// Tempo "t" é relativo ao início da música; o offset (ms) desloca tudo em relação ao vídeo.

export const DIFFICULTIES = [
  { id: 'easy', label: 'Fácil', chartSection: 'EasySingle' },
  { id: 'medium', label: 'Médio', chartSection: 'MediumSingle' },
  { id: 'hard', label: 'Difícil', chartSection: 'HardSingle' },
  { id: 'expert', label: 'Expert', chartSection: 'ExpertSingle' },
];

// Converte ticks em segundos usando o mapa de tempo (mudanças de BPM).
function makeTickToSec(tempos, resolution, offsetSec = 0) {
  tempos = [...tempos].sort((a, b) => a.tick - b.tick);
  if (!tempos.length || tempos[0].tick !== 0) tempos.unshift({ tick: 0, bpm: 120 });
  let acc = 0;
  for (let i = 0; i < tempos.length; i++) {
    if (i > 0) {
      const prev = tempos[i - 1];
      acc += ((tempos[i].tick - prev.tick) / resolution) * (60 / prev.bpm);
    }
    tempos[i].sec = acc;
  }
  return (tick) => {
    let i = tempos.length - 1;
    while (i > 0 && tempos[i].tick > tick) i--;
    const tp = tempos[i];
    return tp.sec + ((tick - tp.tick) / resolution) * (60 / tp.bpm) + offsetSec;
  };
}

function beatGrid(tickToSec, resolution, lastTick) {
  const beats = [];
  for (let tick = 0; tick <= lastTick + resolution; tick += resolution) {
    beats.push({ t: tickToSec(tick), bar: (tick / resolution) % 4 === 0 });
  }
  return beats;
}

// ---------------------------------------------------------------------------
// Parser de notes.mid (formato Rock Band / Clone Hero)
// Trilha "PART GUITAR": Fácil 60-64, Médio 72-76, Difícil 84-88, Expert 96-100.
// ---------------------------------------------------------------------------

const MIDI_BASE = { easy: 60, medium: 72, hard: 84, expert: 96 };

function readMidi(buffer) {
  const data = new DataView(buffer);
  let pos = 0;
  const str = (n) => {
    let s = '';
    for (let i = 0; i < n; i++) s += String.fromCharCode(data.getUint8(pos + i));
    pos += n;
    return s;
  };
  const u32 = () => ((pos += 4), data.getUint32(pos - 4));
  const u16 = () => ((pos += 2), data.getUint16(pos - 2));
  const u8 = () => data.getUint8(pos++);
  const vlq = () => {
    let v = 0;
    let b;
    do {
      b = u8();
      v = (v << 7) | (b & 0x7f);
    } while (b & 0x80);
    return v;
  };

  if (str(4) !== 'MThd') throw new Error('não é um arquivo MIDI');
  const headerLen = u32();
  u16(); // formato
  const nTracks = u16();
  const division = u16();
  if (division & 0x8000) throw new Error('MIDI com divisão SMPTE não suportado');
  pos = 8 + headerLen;

  const tracks = [];
  for (let t = 0; t < nTracks && pos < data.byteLength; t++) {
    const id = str(4);
    const len = u32();
    const end = pos + len;
    if (id !== 'MTrk') {
      pos = end;
      continue;
    }
    const track = { name: '', events: [] };
    let tick = 0;
    let status = 0;
    while (pos < end) {
      tick += vlq();
      let b = data.getUint8(pos);
      if (b & 0x80) {
        status = b;
        pos++;
      }
      // senão: running status, reaproveita o status anterior
      if (status === 0xff) {
        const type = u8();
        const l = vlq();
        if (type === 0x03) track.name = str(l);
        else if (type === 0x51) {
          const uspq = (data.getUint8(pos) << 16) | (data.getUint8(pos + 1) << 8) | data.getUint8(pos + 2);
          track.events.push({ tick, type: 'tempo', bpm: 60e6 / uspq });
          pos += l;
        } else pos += l;
        status = 0; // meta não vale para running status
      } else if (status === 0xf0 || status === 0xf7) {
        pos += vlq();
        status = 0;
      } else {
        const kind = status & 0xf0;
        const a = u8();
        const b2 = kind === 0xc0 || kind === 0xd0 ? 0 : u8();
        if (kind === 0x90 && b2 > 0) track.events.push({ tick, type: 'on', note: a });
        else if (kind === 0x80 || (kind === 0x90 && b2 === 0)) track.events.push({ tick, type: 'off', note: a });
      }
    }
    pos = end;
    tracks.push(track);
  }
  return { division, tracks };
}

export function parseMidiFile(buffer) {
  const { division, tracks } = readMidi(buffer);
  const tempos = tracks.flatMap((t) => t.events.filter((e) => e.type === 'tempo'));
  const tickToSec = makeTickToSec(tempos, division);
  const guitar = tracks.find((t) => /^PART GUITAR$/i.test(t.name.trim())) ?? tracks.find((t) => /GUITAR/i.test(t.name));
  if (!guitar) throw new Error('trilha PART GUITAR não encontrada no .mid');

  // Sustains muito curtos não contam (mesma ideia do Clone Hero).
  const sustainCutoff = division / 3;

  // Nota 116 marca as frases de estrela que os charters escolheram (valem para todas as dificuldades).
  const starPhrases = [];
  let starOpen = null;
  for (const e of guitar.events) {
    if (e.note !== 116) continue;
    if (e.type === 'on') starOpen = e.tick;
    else if (starOpen != null) {
      starPhrases.push({ t0: tickToSec(starOpen), t1: tickToSec(e.tick) });
      starOpen = null;
    }
  }

  const charts = {};
  let lastTick = 0;
  for (const d of DIFFICULTIES) {
    const base = MIDI_BASE[d.id];
    const open = new Map();
    const notes = [];
    for (const e of guitar.events) {
      if (e.type !== 'on' && e.type !== 'off') continue;
      const lane = e.note - base;
      if (lane < 0 || lane > 4) continue;
      if (e.type === 'on') open.set(lane, e.tick);
      else if (open.has(lane)) {
        const start = open.get(lane);
        open.delete(lane);
        const t = tickToSec(start);
        const lenTicks = e.tick - start;
        notes.push({ t, lane, len: lenTicks > sustainCutoff ? tickToSec(e.tick) - t : 0 });
        lastTick = Math.max(lastTick, e.tick);
      }
    }
    if (notes.length) charts[d.id] = { notes: notes.sort((a, b) => a.t - b.t || a.lane - b.lane), source: 'imported' };
  }
  const beats = beatGrid(tickToSec, division, lastTick);
  for (const id in charts) {
    charts[id].beats = beats;
    if (starPhrases.length) charts[id].starPhrases = starPhrases;
  }
  return { charts };
}

// ---------------------------------------------------------------------------
// Parser do formato .chart (Moonscraper / Clone Hero)
// ---------------------------------------------------------------------------

export function parseChartFile(text) {
  const sections = {};
  const re = /\[([^\]]+)\]\s*\{([^}]*)\}/g;
  let m;
  while ((m = re.exec(text))) {
    sections[m[1].trim()] = m[2]
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
  }
  const song = {};
  for (const line of sections.Song ?? []) {
    const [k, ...rest] = line.split('=');
    song[k.trim()] = rest.join('=').trim().replace(/^"|"$/g, '');
  }
  const resolution = Number(song.Resolution) || 192;
  const songOffset = Number(song.Offset) || 0;

  const tempos = [];
  for (const line of sections.SyncTrack ?? []) {
    const mm = line.match(/^(\d+)\s*=\s*B\s+(\d+)/);
    if (mm) tempos.push({ tick: Number(mm[1]), bpm: Number(mm[2]) / 1000 });
  }
  const tickToSec = makeTickToSec(tempos, resolution, songOffset);

  const result = {};
  let lastTick = 0;
  for (const d of DIFFICULTIES) {
    const lines = sections[d.chartSection];
    if (!lines) continue;
    const notes = [];
    const starPhrases = [];
    for (const line of lines) {
      const sp = line.match(/^(\d+)\s*=\s*S\s+2\s+(\d+)/);
      if (sp) {
        const tick = Number(sp[1]);
        starPhrases.push({ t0: tickToSec(tick), t1: tickToSec(tick + Number(sp[2])) });
        continue;
      }
      const mm = line.match(/^(\d+)\s*=\s*N\s+(\d+)\s+(\d+)/);
      if (!mm) continue;
      const tick = Number(mm[1]);
      const fret = Number(mm[2]);
      const lenTicks = Number(mm[3]);
      if (fret > 4) continue; // 5 = forçada, 6 = tap, 7 = aberta: ignorados no MVP
      const t = tickToSec(tick);
      notes.push({ t, lane: fret, len: lenTicks > 0 ? tickToSec(tick + lenTicks) - t : 0 });
      lastTick = Math.max(lastTick, tick + lenTicks);
    }
    notes.sort((a, b) => a.t - b.t || a.lane - b.lane);
    result[d.id] = { notes, source: 'imported', ...(starPhrases.length && { starPhrases }) };
  }
  const beats = beatGrid(tickToSec, resolution, lastTick);
  for (const id in result) result[id].beats = beats;
  return { charts: result, name: song.Name, artist: song.Artist };
}

// Charts em JSON (exportados pelo modo Gravar)
export function parseJsonChart(text) {
  const data = JSON.parse(text);
  const charts = {};
  for (const d of DIFFICULTIES) {
    if (Array.isArray(data[d.id])) charts[d.id] = { notes: normalize(data[d.id]), beats: [], source: 'imported' };
  }
  if (Array.isArray(data.notes)) charts[data.difficulty ?? 'expert'] = { notes: normalize(data.notes), beats: [], source: 'imported' };
  return { charts };
}

export function normalize(notes) {
  return notes
    .filter((n) => Number.isFinite(n.t) && n.lane >= 0 && n.lane <= 4)
    .map((n) => ({ t: n.t, lane: n.lane | 0, len: n.len > 0 ? n.len : 0 }))
    .sort((a, b) => a.t - b.t || a.lane - b.lane);
}

// ---------------------------------------------------------------------------
// Persistência local (charts gravados e configurações)
// ---------------------------------------------------------------------------

const store = {
  get(key, fallback) {
    try {
      const v = localStorage.getItem(key);
      return v == null ? fallback : JSON.parse(v);
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* armazenamento indisponível: segue só em memória */
    }
  },
};

export const loadRecorded = (videoId, diff) => store.get(`chart:${videoId}:${diff}`, null);
export const saveRecorded = (videoId, diff, notes) => store.set(`chart:${videoId}:${diff}`, notes);
export const loadSettings = (defaults) => ({ ...defaults, ...store.get('settings', {}) });
export const saveSettings = (s) => store.set('settings', s);
