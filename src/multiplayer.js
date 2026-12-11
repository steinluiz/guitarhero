// Interface e fluxo do multiplayer: sala, lobby, largada sincronizada, placar e ranking.

import { Net } from './net.js';
import { DIFFICULTIES } from './chart.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const diffLabel = (id) => DIFFICULTIES.find((d) => d.id === id)?.label ?? id;

/**
 * deps: {
 *   songs, settings, persist, show(id), getGame(),
 *   ensurePlayer(videoId), loadOfficialCharts(song) -> charts | null,
 *   customSong() -> música personalizada com charts, ou null
 * }
 */
export function initMultiplayer(deps) {
  const net = new Net();
  let myId = null;
  let room = null;
  let matchSong = null;
  let inMatch = false;
  let gameStarted = false; // game.start() já foi chamado nesta partida

  const me = () => room?.players.find((p) => p.id === myId);
  const isHost = () => room && room.hostId === myId;

  function setStatus(id, text, isError = false) {
    $(id).textContent = text;
    $(id).classList.toggle('error', isError);
  }

  // --- Conexão -------------------------------------------------------------
  async function connect() {
    await net.connect();
    net.send('hello', { name: deps.settings.mpName });
  }

  net.on('welcome', (m) => (myId = m.id));
  net.on('error', (m) => setStatus(room ? 'mpStatus' : 'mpJoinStatus', m.message, true));
  net.on('left', () => {
    room = null;
    history.replaceState(null, '', location.pathname);
    render();
  });
  net.on('disconnect', () => {
    room = null;
    if (inMatch) {
      inMatch = false;
      deps.getGame().stop();
      deps.show('mp');
    }
    render();
    setStatus('mpJoinStatus', 'Conexão com o servidor caiu. Tente entrar de novo.', true);
  });

  net.on('room', (m) => {
    const first = !room;
    const prevVideo = room?.song?.videoId;
    room = m.room;
    // Pré-carrega o vídeo assim que o dono escolhe a música, para todo mundo (não só para o dono).
    const video = room.song?.videoId;
    if (video && video !== prevVideo && (room.state === 'lobby' || room.state === 'results')) deps.ensurePlayer(video).catch(() => {});
    if (first) history.replaceState(null, '', `?sala=${room.code}`);
    render();
    renderRanking();
  });

  // --- Partida -------------------------------------------------------------
  net.on('load', async ({ song }) => {
    matchSong = song;
    inMatch = true;
    gameStarted = false;
    setStatus('mpStatus', 'Carregando a música…');
    try {
      const catalog = deps.songs.find((s) => s.id === song.id);
      const charts = song.custom ? song.charts : await deps.loadOfficialCharts(catalog);
      const chart = charts?.[room.difficulty] ?? charts?.[Object.keys(charts ?? {}).pop()];
      if (!chart?.notes?.length) throw new Error('não achei o chart dessa música.');
      const player = await deps.ensurePlayer(song.videoId);
      const game = deps.getGame();
      game.setPlayer(player);
      deps.show(null);
      game.start({
        mode: 'play',
        chart: { notes: chart.notes, beats: chart.beats ?? [], starPhrases: chart.starPhrases },
        difficulty: room.difficulty,
        offsetMs: song.custom ? song.offsetMs : catalog?.offsetMs ?? 0, // fixo: igual para todos
        speed: deps.settings.speed,
        onEnd: (r) => finish({ score: r.score, accuracy: r.accuracy, maxCombo: r.maxCombo }),
        multiplayer: {
          onReady: () => net.send('loaded'),
          onProgress: (s) => net.send('progress', s),
          onQuit: () => {
            if (!confirm('Sair da partida? Sua pontuação fica como está.')) return;
            const g = deps.getGame();
            g.stop();
            finish({ quit: true, score: Math.round(g.score), accuracy: g.accuracy(), maxCombo: g.maxCombo });
          },
          scoreboard,
        },
      });
      gameStarted = true;
      if (pendingGo != null) game.startAt(pendingGo);
      pendingGo = null;
    } catch (err) {
      inMatch = false;
      deps.show('mp');
      setStatus('mpStatus', `Não deu para carregar: ${err.message}`, true);
      net.send('finished', { result: { quit: true } });
    }
  });

  let pendingGo = null;
  net.on('go', ({ startAt }) => {
    const perf = net.serverToPerf(startAt);
    const game = deps.getGame();
    if (inMatch && gameStarted) game.startAt(perf);
    else pendingGo = perf;
  });

  function finish(result) {
    inMatch = false;
    gameStarted = false;
    net.send('finished', { result });
    renderRanking();
    deps.show('mpResults');
  }

  function scoreboard() {
    if (!room) return [];
    return room.players
      .map((p) => ({
        name: p.name,
        score: p.id === myId ? deps.getGame().score : p.score,
        you: p.id === myId,
        finished: p.finished,
        quit: p.result?.quit,
      }))
      .sort((a, b) => b.score - a.score);
  }

  // --- Desenho do lobby ------------------------------------------------------
  function render() {
    $('mpJoin').hidden = !!room;
    $('mpRoom').hidden = !room;
    if (!room) return;
    const host = isHost();
    const self = me();

    $('mpRoomCode').textContent = room.code;
    $('mpPlayers').innerHTML = room.players
      .map(
        (p) => `<li>
          <span class="dot ${p.ready || p.id === room.hostId ? 'on' : ''}"></span>
          <span class="name">${esc(p.name)}${p.id === myId ? ' <small>(você)</small>' : ''}</span>
          ${p.id === room.hostId ? '<span class="tag">dono</span>' : ''}
        </li>`,
      )
      .join('');

    // Música: o dono escolhe numa lista; os outros só veem a escolhida.
    const song = room.song;
    if (host) {
      const options = [...deps.songs];
      const custom = deps.customSong();
      if (custom) options.push(custom);
      $('mpSongArea').innerHTML = `<ul class="songpick">${options
        .map(
          (s) => `<li><button data-song="${esc(s.id)}" class="${song?.id === s.id ? 'active' : ''}">
            ${s.cover ? `<img src="${esc(s.cover)}" alt="" />` : '<span class="plus">♪</span>'}
            <span><b>${esc(s.title)}</b><small>${esc(s.artist)}</small></span>
          </button></li>`,
        )
        .join('')}</ul>`;
    } else {
      $('mpSongArea').innerHTML = song
        ? `<div class="songcard">${song.cover ? `<img src="${esc(song.cover)}" alt="" />` : '<span class="plus">♪</span>'}
             <span><b>${esc(song.title)}</b><small>${esc(song.artist)}</small></span></div>`
        : '<p class="hint">O dono da sala ainda não escolheu a música.</p>';
    }

    // Dificuldade da sala: o dono escolhe, os outros só veem.
    $('mpDiffs').innerHTML = DIFFICULTIES.map(
      (d) =>
        `<button data-diff="${d.id}" class="${room.difficulty === d.id ? 'active' : ''}" ${host ? '' : 'disabled'}>${d.label}</button>`,
    ).join('');

    const others = room.players.filter((p) => p.id !== room.hostId);
    const busy = room.state === 'loading' || room.state === 'playing';
    $('mpReady').hidden = host;
    $('mpReady').textContent = self?.ready ? 'Pronto ✓' : 'Estou pronto';
    $('mpReady').classList.toggle('active', !!self?.ready);
    $('mpReady').disabled = busy || !song;
    $('mpStart').hidden = !host;
    $('mpStart').disabled = busy || !song || others.some((p) => !p.ready);

    let status = '';
    if (busy) status = 'Partida em andamento…';
    else if (!song) status = host ? 'Escolha a música.' : 'Esperando o dono escolher a música.';
    else if (host && !others.length) status = 'Mande o convite para alguém entrar (ou comece sozinho para testar).';
    else if (host && others.some((p) => !p.ready)) status = 'Esperando todo mundo ficar pronto.';
    else if (host) status = 'Tudo pronto. Pode começar!';
    else status = self?.ready ? 'Esperando o dono começar.' : 'Clique em "Estou pronto" quando quiser jogar.';
    setStatus('mpStatus', status);
  }

  function renderRanking() {
    if (!room) return;
    const rows = [...room.players].sort((a, b) => (b.result?.score ?? b.score) - (a.result?.score ?? a.score));
    const waiting = rows.some((p) => !p.finished);
    $('mpRanking').innerHTML = rows
      .map((p, i) => {
        const r = p.result;
        const detail = !p.finished
          ? 'tocando…'
          : r?.quit
            ? 'saiu'
            : `${Math.round((r?.accuracy ?? 0) * 100)}% · combo ${r?.maxCombo ?? 0}`;
        return `<li class="${p.id === myId ? 'you' : ''}">
          <span class="pos">${i + 1}</span>
          <span class="name"><b>${esc(p.name)}</b><small>${detail}</small></span>
          <b class="score">${Math.round(r?.score ?? p.score).toLocaleString('pt-BR')}</b>
        </li>`;
      })
      .join('');
    $('mpResultsHint').textContent = waiting ? 'Esperando os outros terminarem…' : '';
    $('mpResultsTitle').textContent = matchSong ? `${matchSong.title} · ${diffLabel(room.difficulty)}` : 'Resultado';
  }

  // --- Eventos da interface --------------------------------------------------
  $('mpName').value = deps.settings.mpName ?? '';
  $('mpName').addEventListener('change', () => {
    deps.settings.mpName = $('mpName').value.trim().slice(0, 20);
    deps.persist();
    net.send('hello', { name: deps.settings.mpName });
  });

  async function enter(action, data) {
    deps.settings.mpName = $('mpName').value.trim().slice(0, 20);
    deps.persist();
    if (!deps.settings.mpName) return setStatus('mpJoinStatus', 'Escolha um nome primeiro.', true);
    try {
      setStatus('mpJoinStatus', 'Conectando…');
      await connect();
      setStatus('mpJoinStatus', '');
      net.send(action, data);
    } catch (err) {
      setStatus('mpJoinStatus', err.message, true);
    }
  }

  $('mpCreate').addEventListener('click', () => enter('create'));
  $('mpJoinBtn').addEventListener('click', () => enter('join', { code: $('mpCode').value }));
  $('mpCode').addEventListener('keydown', (e) => e.key === 'Enter' && enter('join', { code: $('mpCode').value }));
  $('mpLeave').addEventListener('click', () => net.send('leave'));

  $('mpCopy').addEventListener('click', async () => {
    const link = `${location.origin}${location.pathname}?sala=${room.code}`;
    try {
      await navigator.clipboard.writeText(link);
      $('mpCopy').textContent = 'Link copiado!';
    } catch {
      prompt('Copie o link do convite:', link);
    }
    setTimeout(() => ($('mpCopy').textContent = 'Copiar convite'), 1500);
  });

  $('mpSongArea').addEventListener('click', (e) => {
    const id = e.target.closest('button')?.dataset.song;
    if (!id) return;
    const custom = deps.customSong();
    const s = id === custom?.id ? custom : deps.songs.find((x) => x.id === id);
    if (!s) return;
    net.send('setSong', {
      song: { id: s.id, title: s.title, artist: s.artist, cover: s.cover, videoId: s.videoId, custom: !!s.custom, charts: s.charts, offsetMs: s.offsetMs },
    });
    deps.ensurePlayer(s.videoId).catch(() => {});
  });

  $('mpDiffs').addEventListener('click', (e) => {
    const d = e.target.closest('button')?.dataset.diff;
    if (d) net.send('setDifficulty', { diff: d });
  });

  $('mpReady').addEventListener('click', () => net.send('ready', { ready: !me()?.ready }));
  $('mpStart').addEventListener('click', () => net.send('start'));
  $('mpBack').addEventListener('click', () => {
    if (isHost() && room.state === 'results') net.send('backToLobby');
    deps.show('mp');
  });

  // Convite: ?sala=ABCD abre direto o multiplayer com o código preenchido.
  const invite = new URLSearchParams(location.search).get('sala');
  if (invite) {
    $('mpCode').value = invite.toUpperCase();
    deps.show('mp');
    if (deps.settings.mpName) enter('join', { code: invite });
    else setStatus('mpJoinStatus', `Convite para a sala ${invite.toUpperCase()}. Escolha seu nome e clique em Entrar.`);
  }

  render();
}
