import './style.css';
import { createPlayer, parseVideoId } from './youtube.js';
import {
  DIFFICULTIES,
  parseChartFile,
  parseJsonChart,
  parseMidiFile,
  normalize,
  loadRecorded,
  saveRecorded,
  loadSettings,
  saveSettings,
} from './chart.js';
import { SONGS } from './songs.js';
import { Game } from './game.js';
import { initMultiplayer } from './multiplayer.js';

const $ = (id) => document.getElementById(id);
const CUSTOM = 'custom';

const settings = loadSettings({
  songId: SONGS[0].id,
  difficulty: 'medium',
  source: 'official',
  speed: 1.2,
  offsets: {}, // offset escolhido pelo jogador, por música
  customUrl: '',
  mpName: '',
  volume: 40, // o YouTube abre em 100%; começamos mais baixo
  muted: false,
});
if (settings.songId !== CUSTOM && !SONGS.some((s) => s.id === settings.songId)) settings.songId = SONGS[0].id;

const officialCharts = {}; // songId -> { charts } | { error }
const importedCharts = {}; // songId -> { charts }
let player = null;
let playerVideoId = null;
let game = null;
let lastMode = 'play';

const persist = () => saveSettings(settings);

function currentSong() {
  if (settings.songId === CUSTOM) {
    return { id: CUSTOM, title: 'Outra música', artist: 'Cole um link do YouTube', videoId: parseVideoId(settings.customUrl), offsetMs: 0 };
  }
  return SONGS.find((s) => s.id === settings.songId);
}

// Músicas do catálogo têm offset fixo (definido no chart). Só "Outra música" é ajustável.
// Modo de calibração (abrir com ?dev): libera o ajuste em qualquer música, para quem cuida do catálogo
// achar o valor certo e gravar em songs.js. Jogadores normais nunca veem isso.
const DEV = new URLSearchParams(location.search).has('dev');
if (DEV) import('./dev/ytClockHarness.js').then(({ installClockHarness }) => installClockHarness(() => player));
const canAdjustOffset = (song) => song.id === CUSTOM || DEV;
const offsetFor = (song) =>
  canAdjustOffset(song) ? settings.offsets[song.id] ?? song.offsetMs ?? 0 : song.offsetMs ?? 0;
const diffLabel = () => DIFFICULTIES.find((d) => d.id === settings.difficulty).label;

function setStatus(text, isError = false) {
  $('status').textContent = text;
  $('status').classList.toggle('error', isError);
}

// --- Player -----------------------------------------------------------------
async function ensurePlayer(id = currentSong().videoId) {
  if (!id) throw new Error('Cole um link válido do YouTube.');
  // Só existe um player; chamadas simultâneas esperam a mesma criação.
  playerPromise ??= createPlayer('yt', id, {
    onError: (code) =>
      setStatus(
        code === 101 || code === 150
          ? 'O dono deste vídeo não permite que ele seja incorporado. Tente outro link.'
          : `Erro no player do YouTube (${code}).`,
        true,
      ),
  }).then((p) => {
    player = p;
    applyVolume();
    playerVideoId ??= id;
    return p;
  });
  await playerPromise;
  if (playerVideoId !== id) {
    player.cueVideoById(id);
    playerVideoId = id;
  }
  return player;
}
let playerPromise = null;

// --- Volume -------------------------------------------------------------------
function applyVolume() {
  const v = settings.muted ? 0 : settings.volume;
  player?.setVolume(v);
  $('volume').value = v;
  $('volumeLabel').textContent = `${v}%`;
  $('muteBtn').textContent = v === 0 ? '🔇' : v < 50 ? '🔉' : '🔊';
}

function setVolume(v) {
  settings.volume = Math.max(0, Math.min(100, Math.round(v)));
  settings.muted = settings.volume === 0;
  persist();
  applyVolume();
}

$('volume').addEventListener('input', () => setVolume(Number($('volume').value)));
$('muteBtn').addEventListener('click', () => {
  settings.muted = !settings.muted;
  if (!settings.muted && settings.volume === 0) settings.volume = 40;
  persist();
  applyVolume();
});
// Atalhos de volume funcionam em qualquer tela (menos enquanto digita num campo).
window.addEventListener('keydown', (e) => {
  if (e.target.matches?.('input[type="text"]')) return;
  if (e.key === '-' || e.code === 'NumpadSubtract') setVolume((settings.muted ? 0 : settings.volume) - 5);
  else if (e.key === '+' || e.key === '=' || e.code === 'NumpadAdd') setVolume((settings.muted ? 0 : settings.volume) + 5);
  else if (e.code === 'KeyM') $('muteBtn').click();
});
applyVolume();

// --- Charts -----------------------------------------------------------------
async function loadOfficial(song) {
  if (!song?.chart) return;
  if (officialCharts[song.id]) return officialCharts[song.id].charts;
  try {
    const res = await fetch(song.chart);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    officialCharts[song.id] = song.chart.endsWith('.mid')
      ? parseMidiFile(await res.arrayBuffer())
      : parseChartFile(await res.text());
  } catch (err) {
    officialCharts[song.id] = { error: err.message, charts: {} };
  }
  return officialCharts[song.id].charts;
}

function chartFor(source) {
  const song = currentSong();
  const d = settings.difficulty;
  if (source === 'official') return officialCharts[song.id]?.charts[d] ?? null;
  if (source === 'imported') return importedCharts[song.id]?.charts[d] ?? null;
  if (source === 'recorded') {
    const notes = song.videoId && loadRecorded(song.videoId, d);
    return notes ? { notes: normalize(notes), beats: [] } : null;
  }
  return null;
}

const currentChart = () => chartFor(settings.source);

// Se a fonte escolhida não tem chart, cai para a primeira que tiver.
function pickSource() {
  if (currentChart()) return;
  settings.source = ['official', 'imported', 'recorded'].find((s) => chartFor(s)) ?? settings.source;
}

// --- Menu ---------------------------------------------------------------------
function renderSongList() {
  const items = SONGS.map(
    (s) => `
    <li><button data-song="${s.id}" class="${s.id === settings.songId ? 'active' : ''}">
      <img src="${s.cover}" alt="" />
      <span><b>${s.title}</b><small>${s.artist}</small></span>
    </button></li>`,
  );
  items.push(`
    <li><button data-song="${CUSTOM}" class="${settings.songId === CUSTOM ? 'active' : ''}">
      <span class="plus">+</span>
      <span><b>Outra música</b><small>Link do YouTube</small></span>
    </button></li>`);
  $('songList').innerHTML = items.join('');
}

function renderMenu() {
  const song = currentSong();
  pickSource();
  renderSongList();

  $('cover').innerHTML = song.cover ? `<img src="${song.cover}" alt="" />` : '♪';
  $('songTitle').textContent = song.title;
  $('songMeta').textContent =
    song.id === CUSTOM ? song.artist : [song.artist, song.album, song.year].filter(Boolean).join(' · ');
  $('videoField').hidden = song.id !== CUSTOM;
  $('videoUrl').value = settings.customUrl;

  $('difficulties').innerHTML = DIFFICULTIES.map(
    (d) => `<button data-diff="${d.id}" class="${d.id === settings.difficulty ? 'active' : ''}">${d.label}</button>`,
  ).join('');

  for (const b of $('sources').querySelectorAll('button')) {
    const s = b.dataset.source;
    b.hidden = s === 'official' && !song.chart;
    b.classList.toggle('active', s === settings.source);
    b.disabled = !chartFor(s);
  }

  const chart = currentChart();
  const official = officialCharts[song.id];
  let hint;
  if (song.chart && !official) hint = 'Carregando chart…';
  else if (official?.error) hint = `Erro ao carregar o chart oficial: ${official.error}`;
  else if (!chart) hint = song.id === CUSTOM ? 'Importe um chart ou grave um tocando junto com o vídeo.' : 'Sem chart para esta dificuldade.';
  else {
    const from = { official: `Chart oficial${song.charter ? ` (${song.charter})` : ''}`, imported: 'Chart importado', recorded: 'Chart gravado por você' }[settings.source];
    hint = `${from} · ${chart.notes.length} notas`;
  }
  $('sourceHint').textContent = hint;

  const off = offsetFor(song);
  $('offsetField').hidden = !canAdjustOffset(song);
  $('offset').value = off;
  $('offsetLabel').textContent = `${off} ms`;
  $('speed').value = settings.speed;
  $('speedLabel').textContent = `${Number(settings.speed).toFixed(1)} s`;
  $('play').disabled = !chart || !song.videoId;
  $('record').disabled = !song.videoId;
  $('export').disabled = !chart;
}

function show(id) {
  for (const o of ['menu', 'mp', 'mpResults', 'pause', 'results']) $(o).classList.toggle('hidden', o !== id);
}

async function selectSong(id) {
  settings.songId = id;
  persist();
  setStatus('');
  renderMenu();
  const song = currentSong();
  if (song.videoId) ensurePlayer().catch((err) => setStatus(err.message, true));
  if (song.chart && !officialCharts[song.id]) {
    await loadOfficial(song);
    if (settings.songId === song.id) {
      settings.source = 'official';
      renderMenu();
    }
  }
}

$('songList').addEventListener('click', (e) => {
  const id = e.target.closest('button')?.dataset.song;
  if (id && id !== settings.songId) selectSong(id);
});

$('difficulties').addEventListener('click', (e) => {
  const d = e.target.closest('button')?.dataset.diff;
  if (!d) return;
  settings.difficulty = d;
  persist();
  renderMenu();
});

$('sources').addEventListener('click', (e) => {
  const s = e.target.closest('button')?.dataset.source;
  if (!s) return;
  settings.source = s;
  persist();
  renderMenu();
});

$('videoUrl').addEventListener('change', () => {
  settings.customUrl = $('videoUrl').value.trim();
  persist();
  setStatus('');
  ensurePlayer().catch((err) => setStatus(err.message, true));
  renderMenu();
});

$('offset').addEventListener('input', () => {
  settings.offsets[currentSong().id] = Number($('offset').value);
  persist();
  renderMenu();
});

$('speed').addEventListener('input', () => {
  settings.speed = Number($('speed').value);
  persist();
  renderMenu();
});

$('importFile').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const name = file.name.toLowerCase();
    const parsed = /\.midi?$/.test(name)
      ? parseMidiFile(await file.arrayBuffer())
      : name.endsWith('.json')
        ? parseJsonChart(await file.text())
        : parseChartFile(await file.text());
    const found = Object.keys(parsed.charts);
    if (!found.length) throw new Error('nenhuma dificuldade de guitarra encontrada no arquivo.');
    importedCharts[currentSong().id] = parsed;
    if (!parsed.charts[settings.difficulty]) settings.difficulty = found[found.length - 1];
    settings.source = 'imported';
    persist();
    setStatus(`Importado: ${found.map((id) => DIFFICULTIES.find((d) => d.id === id).label).join(', ')}.`);
  } catch (err) {
    setStatus(`Não consegui ler o arquivo: ${err.message}`, true);
  }
  renderMenu();
});

$('export').addEventListener('click', () => {
  const chart = currentChart();
  if (!chart) return;
  const song = currentSong();
  const data = { videoId: song.videoId, difficulty: settings.difficulty, offsetMs: offsetFor(song), notes: chart.notes };
  const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${song.id}-${settings.difficulty}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

// --- Partida ----------------------------------------------------------------
async function startGame(mode) {
  lastMode = mode;
  let p;
  try {
    p = await ensurePlayer();
  } catch (err) {
    return setStatus(err.message, true);
  }
  const song = currentSong();
  const chart = currentChart();
  if (mode === 'play' && !chart) return setStatus('Sem chart para esta dificuldade.', true);
  const beats = (chart ?? officialCharts[song.id]?.charts.expert)?.beats ?? [];
  game.setPlayer(p);
  show(null);
  game.start({
    mode,
    chart: mode === 'play' ? chart : { notes: [], beats },
    difficulty: settings.difficulty,
    offsetMs: offsetFor(song),
    adjustableOffset: canAdjustOffset(song),
    speed: settings.speed,
    onPause: () => show('pause'),
    onOffsetChange: (ms) => {
      settings.offsets[song.id] = ms;
      persist();
    },
    onEnd: showResults,
  });
}

function showResults(r) {
  const song = currentSong();
  if (r.mode === 'record') {
    if (r.recorded.length) {
      saveRecorded(song.videoId, settings.difficulty, r.recorded);
      settings.source = 'recorded';
      persist();
    }
    $('resultsTitle').textContent = 'Gravação salva';
    $('resultsBody').innerHTML = r.recorded.length
      ? `<p class="big">${r.recorded.length} notas</p><p class="muted">Salvas como chart <b>${diffLabel()}</b> “Gravado por mim”.</p>`
      : `<p class="muted">Nenhuma nota gravada.</p>`;
  } else {
    $('resultsTitle').textContent = `${song.title} · ${diffLabel()}`;
    const pct = Math.round(r.accuracy * 100);
    $('resultsBody').innerHTML = `
      <p class="big">${r.score.toLocaleString('pt-BR')}</p>
      <div class="stats">
        <div><b>${pct}%</b><span>precisão</span></div>
        <div><b>${r.maxCombo}</b><span>maior combo</span></div>
        <div><b>${r.counts.hit}</b><span>acertos</span></div>
        <div><b>${r.counts.miss}</b><span>erros</span></div>
      </div>`;
  }
  $('again').textContent = r.mode === 'record' ? 'Gravar de novo' : 'Jogar de novo';
  renderMenu();
  show('results');
}

$('play').addEventListener('click', () => startGame('play'));
$('record').addEventListener('click', () => startGame('record'));
$('again').addEventListener('click', () => startGame(lastMode));
$('backToMenu').addEventListener('click', () => show('menu'));
$('resume').addEventListener('click', () => {
  show(null);
  game.resume();
});
$('quit').addEventListener('click', () => {
  if (game.mode === 'record') return game.finish();
  game.stop();
  renderMenu();
  show('menu');
});

// Abas Solo / Multiplayer
document.addEventListener('click', (e) => {
  const tab = e.target.closest('[data-tab]')?.dataset.tab;
  if (tab) show(tab);
});

// Música personalizada (aba Solo) que o dono da sala pode levar para o multiplayer.
function customSong() {
  const videoId = parseVideoId(settings.customUrl);
  if (!videoId) return null;
  const charts = {};
  for (const d of DIFFICULTIES) {
    const imported = importedCharts[CUSTOM]?.charts[d.id];
    const recorded = loadRecorded(videoId, d.id);
    if (imported) charts[d.id] = { notes: imported.notes, beats: imported.beats ?? [], starPhrases: imported.starPhrases };
    else if (recorded) charts[d.id] = { notes: normalize(recorded), beats: [] };
  }
  if (!Object.keys(charts).length) return null;
  return { id: CUSTOM, title: 'Outra música', artist: 'YouTube', videoId, custom: true, charts, offsetMs: offsetFor({ id: CUSTOM }) };
}

game = new Game($('highway'), null);
selectSong(settings.songId);

initMultiplayer({
  songs: SONGS,
  settings,
  persist,
  show,
  getGame: () => game,
  ensurePlayer,
  loadOfficialCharts: loadOfficial,
  customSong,
});
