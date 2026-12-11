// Servidor de salas multiplayer (protótipo). Tudo em memória.
// Protocolo: mensagens JSON { type, ...dados } por WebSocket em /ws.

import { WebSocketServer } from 'ws';

const DIFFS = ['easy', 'medium', 'hard', 'expert'];
const LOAD_TIMEOUT_MS = 25000; // não espera para sempre quem não carrega o vídeo
const START_DELAY_MS = 4000; // tempo entre o "vai" do servidor e o início da música
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

const rooms = new Map();
let nextId = 1;

function newCode() {
  let code;
  do {
    code = Array.from({ length: 4 }, () => CODE_LETTERS[Math.floor(Math.random() * CODE_LETTERS.length)]).join('');
  } while (rooms.has(code));
  return code;
}

const clean = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

function publicRoom(room) {
  const { charts, ...song } = room.song ?? {};
  return {
    code: room.code,
    hostId: room.hostId,
    state: room.state,
    difficulty: room.difficulty,
    song: room.song ? { ...song, hasCharts: !!charts } : null,
    players: [...room.players.values()].map((p) => ({
      id: p.id,
      name: p.name,
      ready: p.ready,
      loaded: p.loaded,
      score: p.score,
      combo: p.combo,
      accuracy: p.accuracy,
      finished: p.finished,
      result: p.result,
    })),
  };
}

function send(client, msg) {
  if (client.ws.readyState === 1) client.ws.send(JSON.stringify(msg));
}

function broadcast(room, msg) {
  for (const p of room.players.values()) send(p, msg);
}

const sendRoom = (room) => broadcast(room, { type: 'room', room: publicRoom(room) });

function resetForMatch(p) {
  p.loaded = false;
  p.score = 0;
  p.combo = 0;
  p.accuracy = 0;
  p.finished = false;
  p.result = null;
}

function go(room) {
  clearTimeout(room.loadTimer);
  room.state = 'playing';
  room.startAt = Date.now() + START_DELAY_MS;
  broadcast(room, { type: 'go', startAt: room.startAt });
  sendRoom(room);
  room.scoreTimer = setInterval(() => {
    if (room.dirty) {
      room.dirty = false;
      sendRoom(room);
    }
  }, 250);
}

function endMatch(room) {
  clearInterval(room.scoreTimer);
  room.state = 'results';
  sendRoom(room);
}

function checkProgress(room) {
  const players = [...room.players.values()];
  if (room.state === 'loading' && players.every((p) => p.loaded)) go(room);
  else if (room.state === 'playing' && players.every((p) => p.finished)) endMatch(room);
}

function leaveRoom(client) {
  const room = client.room;
  if (!room) return;
  room.players.delete(client.id);
  client.room = null;
  if (!room.players.size) {
    clearTimeout(room.loadTimer);
    clearInterval(room.scoreTimer);
    rooms.delete(room.code);
    return;
  }
  if (room.hostId === client.id) room.hostId = room.players.keys().next().value;
  checkProgress(room);
  sendRoom(room);
}

function joinRoom(client, room) {
  leaveRoom(client);
  client.room = room;
  client.ready = false;
  resetForMatch(client);
  room.players.set(client.id, client);
  sendRoom(room);
}

const handlers = {
  ping(c, m) {
    send(c, { type: 'pong', t: m.t, server: Date.now() });
  },
  hello(c, m) {
    c.name = clean(m.name, 20) || `Jogador ${c.id}`;
    if (c.room) sendRoom(c.room);
  },
  create(c) {
    const room = { code: newCode(), hostId: c.id, players: new Map(), song: null, difficulty: 'medium', state: 'lobby' };
    rooms.set(room.code, room);
    joinRoom(c, room);
  },
  join(c, m) {
    const room = rooms.get(clean(m.code, 4).toUpperCase());
    if (!room) return send(c, { type: 'error', message: 'Sala não encontrada.' });
    if (room.state !== 'lobby' && room.state !== 'results') {
      return send(c, { type: 'error', message: 'A partida já começou nessa sala. Espere acabar.' });
    }
    if (room.players.size >= 8) return send(c, { type: 'error', message: 'A sala está cheia (máx. 8).' });
    joinRoom(c, room);
  },
  leave(c) {
    leaveRoom(c);
    send(c, { type: 'left' });
  },
  setSong(c, m) {
    const room = c.room;
    if (!room || room.hostId !== c.id || room.state === 'loading' || room.state === 'playing') return;
    const s = m.song ?? {};
    room.song = {
      id: clean(s.id, 64),
      title: clean(s.title, 80),
      artist: clean(s.artist, 80),
      cover: clean(s.cover, 200),
      videoId: clean(s.videoId, 11),
      offsetMs: Math.max(-30000, Math.min(30000, Number(s.offsetMs) || 0)), // fixo, igual para todos
      custom: !!s.custom,
      charts: s.custom && s.charts && typeof s.charts === 'object' ? s.charts : undefined,
    };
    for (const p of room.players.values()) p.ready = false;
    sendRoom(room);
  },
  // A dificuldade é da sala: só o dono escolhe, e vale para todos.
  setDifficulty(c, m) {
    const room = c.room;
    if (!room || room.hostId !== c.id || !DIFFS.includes(m.diff)) return;
    if (room.state === 'loading' || room.state === 'playing') return;
    room.difficulty = m.diff;
    for (const p of room.players.values()) p.ready = false;
    sendRoom(room);
  },
  ready(c, m) {
    if (!c.room) return;
    c.ready = !!m.ready;
    sendRoom(c.room);
  },
  start(c) {
    const room = c.room;
    if (!room || room.hostId !== c.id || !room.song) return;
    if (room.state !== 'lobby' && room.state !== 'results') return;
    const notReady = [...room.players.values()].filter((p) => p.id !== c.id && !p.ready);
    if (notReady.length) return send(c, { type: 'error', message: `Esperando: ${notReady.map((p) => p.name).join(', ')}.` });
    room.state = 'loading';
    for (const p of room.players.values()) resetForMatch(p);
    broadcast(room, { type: 'load', song: room.song });
    sendRoom(room);
    room.loadTimer = setTimeout(() => room.state === 'loading' && go(room), LOAD_TIMEOUT_MS);
  },
  loaded(c) {
    if (!c.room) return;
    c.loaded = true;
    sendRoom(c.room);
    checkProgress(c.room);
  },
  progress(c, m) {
    if (!c.room || c.room.state !== 'playing') return;
    c.score = Math.max(0, Number(m.score) || 0);
    c.combo = Math.max(0, Number(m.combo) || 0);
    c.accuracy = Math.max(0, Math.min(1, Number(m.accuracy) || 0));
    c.room.dirty = true;
  },
  finished(c, m) {
    const room = c.room;
    if (!room || room.state !== 'playing' || c.finished) return;
    c.finished = true;
    const r = m.result ?? {};
    c.result = {
      quit: !!r.quit,
      score: Math.max(0, Number(r.score) || 0),
      accuracy: Math.max(0, Math.min(1, Number(r.accuracy) || 0)),
      maxCombo: Math.max(0, Number(r.maxCombo) || 0),
    };
    c.score = c.result.score;
    sendRoom(room);
    checkProgress(room);
  },
  backToLobby(c) {
    const room = c.room;
    if (!room || room.hostId !== c.id || room.state !== 'results') return;
    room.state = 'lobby';
    for (const p of room.players.values()) {
      p.ready = false;
      resetForMatch(p);
    }
    sendRoom(room);
  },
};

export function attachRooms(httpServer) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 5 * 1024 * 1024 });
  httpServer.on('upgrade', (req, socket, head) => {
    if (new URL(req.url, 'http://localhost').pathname !== '/ws') return; // o resto (HMR do Vite) segue normal
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  });

  wss.on('connection', (ws) => {
    const client = { id: nextId++, ws, name: '', ready: false, room: null };
    resetForMatch(client);
    send(client, { type: 'welcome', id: client.id });
    ws.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw);
      } catch {
        return;
      }
      handlers[msg?.type]?.(client, msg);
    });
    ws.on('close', () => leaveRoom(client));
  });
  return wss;
}
