import { STATE } from './youtube.js';

export const LANE_COLORS = ['#22c55e', '#ef4444', '#facc15', '#3b82f6', '#f97316'];
export const KEY_LABELS = ['A', 'S', 'J', 'K', 'L'];
const KEY_TO_LANE = {
  KeyA: 0, KeyS: 1, KeyJ: 2, KeyK: 3, KeyL: 4,
  Digit1: 0, Digit2: 1, Digit3: 2, Digit4: 3, Digit5: 4,
};

const WIN_HIT = 0.12; // ±120 ms: dentro disso acertou, fora errou

// Poder: a cada 50 notas vem uma frase de notas-estrela. Acertar a frase inteira enche 25% do medidor.
// Com 50% ou mais dá para ativar (Espaço): o multiplicador dobra (máx. 8x) até o medidor esvaziar.
// Se o chart não marca as frases de estrela, geramos: a cada N notas (acordes contam como uma),
// uma frase de STAR_PHRASE notas. Dificuldades fáceis têm menos notas, então o intervalo é menor.
const STAR_EVERY = { easy: 20, medium: 30, hard: 40, expert: 50 };
const STAR_PHRASE = 8;
const POWER_PER_PHRASE = 0.25;
const POWER_MIN_TO_USE = 0.5;
const POWER_FULL_SECONDS = 16; // medidor cheio dura 16 s (50% = 8 s)
const POWER_COLOR = '#67e8f9';
const MIN_RECORD_SUSTAIN = 0.25; // segurar > 250 ms vira nota longa no modo Gravar
const COUNTDOWN = 3; // segundos de contagem antes da música
const FONT_UI = 'Oswald, Inter, system-ui, sans-serif';
const FONT_ROCK = '"Metal Mania", Oswald, serif';
const FIRE = ['#fde047', '#fb923c', '#f97316', '#ef4444'];
const BLUE_FIRE = ['#ecfeff', '#a5f3fc', '#67e8f9', '#3b82f6'];

// Veios da madeira do braço: posições fixas (laneX -1..1), geradas uma vez.
const WOOD_GRAIN = (() => {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  return Array.from({ length: 46 }, () => ({ x: rnd() * 2 - 1, a: 0.05 + rnd() * 0.12, w: 0.5 + rnd() * 2.5, light: rnd() < 0.3 }));
})();

export class Game {
  constructor(canvas, player) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.player = player;
    this.running = false;
    this.onKeyDown = this.onKeyDown.bind(this);
    this.onKeyUp = this.onKeyUp.bind(this);
    this.frame = this.frame.bind(this);
    this.resize = this.resize.bind(this);
    window.addEventListener('resize', this.resize);
    // Último recurso se o navegador segurar o play: clicar na pista manda tocar de novo.
    canvas.addEventListener('click', () => {
      if (this.running && this.phase === 'loading') this.player.playVideo();
    });
    this.resize();
    this.drawIdle();
  }

  setPlayer(player) {
    this.player = player;
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const r = this.canvas.getBoundingClientRect();
    this.canvas.width = Math.max(1, Math.round(r.width * dpr));
    this.canvas.height = Math.max(1, Math.round(r.height * dpr));
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.w = r.width;
    this.h = r.height;
    if (!this.running) this.drawIdle();
  }

  /**
   * mode: 'play' | 'record'
   * chart: { notes, beats, sections }
   */
  // adjustableOffset: só quando o jogador está fazendo o próprio chart; músicas prontas têm offset fixo.
  start({ mode, chart, difficulty = 'expert', offsetMs, speed, onEnd, onPause, onOffsetChange, adjustableOffset = false, multiplayer = null }) {
    this.adjustableOffset = adjustableOffset;
    // multiplayer: { onReady, onQuit, onProgress, scoreboard: () => [{ name, score, you }] }
    this.multiplayer = multiplayer;
    this.lastProgress = 0;
    this.pendingStart = null;
    this.mode = mode;
    this.notes = mode === 'play' ? chart.notes.map((n) => ({ ...n, hit: false, missed: false, held: false })) : [];
    this.beats = chart?.beats ?? [];
    this.sections = chart?.sections ?? [];
    this.offset = offsetMs / 1000;
    this.lookahead = speed;
    this.onEnd = onEnd;
    this.onPause = onPause;
    this.onOffsetChange = onOffsetChange;
    this.lastNoteEnd = this.notes.reduce((m, n) => Math.max(m, n.t + n.len), 0);

    this.cursor = 0;
    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.counts = { hit: 0, miss: 0 };
    this.power = 0;
    this.powerActive = false;
    this.powerFlash = 0;
    this.phrases = chart?.starPhrases?.length
      ? markChartPhrases(this.notes, chart.starPhrases)
      : markStarPhrases(this.notes, STAR_EVERY[difficulty] ?? 50);
    this.held = [false, false, false, false, false];
    this.flash = [0, 0, 0, 0, 0];
    this.missFlash = [0, 0, 0, 0, 0];
    this.particles = [];
    this.rings = [];
    this.bursts = [0, 0, 0, 0, 0]; // clarão vertical acima do botão
    this.recordStarts = [null, null, null, null, null];
    this.recorded = [];

    this.clockStarted = false;
    this.songTime = -COUNTDOWN - this.offset;
    this.beginWarmup();
    this.run();
  }

  // Fase 1: toca o vídeo mudo até ele realmente começar (passa anúncio, enche o buffer),
  // depois pausa no início e parte para a contagem.
  beginWarmup() {
    this.phase = 'loading';
    this.waiting = true;
    this.loadingSince = performance.now();
    this.lastPlayAttempt = performance.now();
    this.player.mute();
    this.player.seekTo(0, true);
    this.player.playVideo();
  }

  // Fase 2: contagem 3-2-1. No começo da música o tempo corre (as notas já vão descendo);
  // ao voltar da pausa o tempo fica parado.
  beginCountdown(leadIn) {
    this.phase = 'countdown';
    this.leadIn = leadIn;
    this.countdownStart = performance.now();
    this.waiting = !leadIn || this.mode === 'record';
  }

  run() {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    this.running = true;
    this.lastFrame = performance.now();
    requestAnimationFrame(this.frame);
  }

  // Multiplayer: todos começam no mesmo instante (já convertido para performance.now()).
  startAt(perfTs) {
    this.pendingStart = perfTs;
    if (this.phase === 'ready') this.applyStart();
  }

  applyStart() {
    this.beginCountdown(true);
    this.countdownStart = this.pendingStart - COUNTDOWN * 1000;
  }

  accuracy() {
    const judged = this.counts.hit + this.counts.miss;
    return judged ? this.counts.hit / judged : 0;
  }

  resume() {
    if (this.phase === 'loading') this.beginWarmup();
    else this.beginCountdown(false);
    this.run();
  }

  pause() {
    this.running = false;
    this.held.fill(false);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    this.player.pauseVideo();
    this.player.unMute();
  }

  stop() {
    this.pause();
    this.drawIdle();
  }

  finish() {
    if (this.mode === 'record') this.flushRecording();
    this.stop();
    const accuracy = this.accuracy();
    this.onEnd?.({
      mode: this.mode,
      score: Math.round(this.score),
      maxCombo: this.maxCombo,
      counts: { ...this.counts },
      accuracy,
      total: this.notes.length,
      recorded: this.recorded.sort((a, b) => a.t - b.t || a.lane - b.lane),
    });
  }

  // --- Relógio ----------------------------------------------------------
  // O getCurrentTime() do YouTube é impreciso; mantemos um relógio próprio
  // (performance.now) e o puxamos suavemente para o tempo do player.
  syncClock(now) {
    const state = this.player.getPlayerState();
    if (state === STATE.ENDED) return 'ended';
    if (state !== STATE.PLAYING) {
      this.clockStarted = false;
      this.waiting = true;
      return 'waiting';
    }
    const pt = this.player.getCurrentTime();
    if (!this.clockStarted) {
      this.base = pt;
      this.baseWall = now;
      this.clockStarted = true;
      this.waiting = false;
    }
    let t = this.base + (now - this.baseWall) / 1000;
    const diff = pt - t;
    if (Math.abs(diff) > 0.15) {
      this.base = pt;
      this.baseWall = now;
      t = pt;
    } else {
      this.base += diff * 0.05;
      t += diff * 0.05;
    }
    this.songTime = t - this.offset;
    return 'playing';
  }

  frame(now) {
    if (!this.running) return;
    const dt = Math.min(0.1, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    const p = this.player;
    const state = p.getPlayerState();

    // O YouTube ignora o play se o vídeo ainda está sendo trocado (cueVideoById é assíncrono).
    // Enquanto não começar, insiste a cada segundo.
    if (this.phase === 'loading' && state !== STATE.PLAYING && state !== STATE.BUFFERING && now - this.lastPlayAttempt > 1000) {
      this.lastPlayAttempt = now;
      p.mute();
      p.playVideo();
    }
    if (this.phase === 'loading' && state === STATE.PLAYING) {
      p.pauseVideo();
      p.seekTo(0, true);
      p.unMute(); // o volume escolhido pelo jogador continua valendo (setVolume)
      if (!this.multiplayer) this.beginCountdown(true);
      else {
        this.phase = 'ready';
        this.multiplayer.onReady?.();
        if (this.pendingStart != null) this.applyStart();
      }
    }
    if (this.phase === 'countdown') {
      const elapsed = (now - this.countdownStart) / 1000;
      if (this.leadIn) {
        this.songTime = -this.offset - COUNTDOWN + Math.max(0, Math.min(elapsed, COUNTDOWN));
        this.update(dt);
      }
      if (elapsed >= COUNTDOWN) {
        this.phase = 'starting';
        this.clockStarted = false;
        // Chegou atrasado (ex.: vídeo demorou a carregar)? Pula para onde os outros estão.
        const late = elapsed - COUNTDOWN;
        if (this.multiplayer && late > 0.2) p.seekTo(late, true);
        p.playVideo();
      }
    }
    if (this.multiplayer && this.phase === 'playing' && now - this.lastProgress > 250) {
      this.lastProgress = now;
      this.multiplayer.onProgress?.({ score: Math.round(this.score), combo: this.combo, accuracy: this.accuracy() });
    }
    if (this.phase === 'starting' && state === STATE.PLAYING) this.phase = 'playing';
    if (this.phase === 'playing') {
      const status = this.syncClock(now);
      if (status === 'ended') return this.finish();
      if (status === 'playing') {
        this.update(dt);
        if (this.mode === 'play' && this.songTime > this.lastNoteEnd + 2.5) return this.finish();
      }
    }
    this.tickEffects(dt);
    this.draw(now);
    requestAnimationFrame(this.frame);
  }

  update(dt) {
    const t = this.songTime;
    // notas que passaram da janela viram erro
    while (this.cursor < this.notes.length && this.notes[this.cursor].t < t - WIN_HIT) {
      const n = this.notes[this.cursor];
      if (!n.hit && !n.missed) this.registerMiss(n);
      this.cursor++;
    }
    // sustains: pontos enquanto segura
    for (let i = Math.max(0, this.cursor - 64); i < this.notes.length; i++) {
      const n = this.notes[i];
      if (n.t > t) break;
      if (!n.held) continue;
      if (!this.held[n.lane] || t > n.t + n.len) {
        n.held = false;
        continue;
      }
      this.score += dt * 30 * this.multiplier();
      if (Math.random() < dt * 40) this.spawnSparks(n.lane, 1, 0.6);
      if (Math.random() < dt * 30) this.spawnFlames(n.lane, 1);
    }
    for (let i = 0; i < 5; i++) this.flash[i] = Math.max(0, this.flash[i] - dt * 4);
    this.powerFlash = Math.max(0, this.powerFlash - dt * 1.5);
    if (this.powerActive) {
      this.power -= dt / POWER_FULL_SECONDS;
      if (this.power <= 0) {
        this.power = 0;
        this.powerActive = false;
      }
    }
  }

  baseMultiplier() {
    return Math.min(4, 1 + Math.floor(this.combo / 10));
  }

  multiplier() {
    return this.baseMultiplier() * (this.powerActive ? 2 : 1);
  }

  activatePower() {
    if (this.powerActive || this.power < POWER_MIN_TO_USE || this.waiting) return;
    this.powerActive = true;
    this.powerFlash = 1;
  }

  registerMiss(n) {
    n.missed = true;
    this.missFlash[n.lane] = 1;
    this.counts.miss++;
    this.combo = 0;
    if (n.star != null) this.phrases[n.star].failed = true;
  }

  registerStarHit(n) {
    const ph = this.phrases[n.star];
    ph.hit++;
    if (!ph.failed && ph.hit === ph.total) {
      this.power = Math.min(1, this.power + POWER_PER_PHRASE);
      this.powerFlash = 1;
    }
  }

  // --- Entrada ------------------------------------------------------------
  onKeyDown(e) {
    if (e.code === 'Space') {
      e.preventDefault();
      if (!e.repeat && this.mode === 'play') this.activatePower();
      return;
    }
    if (e.code === 'Escape') {
      e.preventDefault();
      if (e.repeat) return;
      if (this.multiplayer) return this.multiplayer.onQuit?.(); // sem pausa no multiplayer
      this.pause();
      this.onPause?.();
      return;
    }
    if (e.code === 'ArrowUp' || e.code === 'ArrowDown' || e.code === 'PageUp' || e.code === 'PageDown') {
      e.preventDefault();
      if (!this.adjustableOffset) return;
      const step = e.code.startsWith('Page') ? 0.25 : 0.01;
      const sign = e.code === 'ArrowUp' || e.code === 'PageUp' ? 1 : -1;
      this.offset = Math.round((this.offset + sign * step) * 1000) / 1000;
      this.onOffsetChange?.(Math.round(this.offset * 1000));
      return;
    }
    const lane = KEY_TO_LANE[e.code];
    if (lane === undefined) return;
    e.preventDefault();
    if (e.repeat || this.held[lane]) return;
    this.held[lane] = true;
    this.flash[lane] = 0.6;
    if (this.waiting) return;
    if (this.mode === 'record') {
      this.recordStarts[lane] = this.songTime;
      return;
    }
    this.tryHit(lane);
  }

  onKeyUp(e) {
    const lane = KEY_TO_LANE[e.code];
    if (lane === undefined) return;
    this.held[lane] = false;
    if (this.mode === 'record' && this.recordStarts[lane] != null) {
      const start = this.recordStarts[lane];
      const dur = this.songTime - start;
      this.recorded.push({ t: start, lane, len: dur > MIN_RECORD_SUSTAIN ? dur : 0 });
      this.recordStarts[lane] = null;
    }
  }

  flushRecording() {
    for (let lane = 0; lane < 5; lane++) {
      if (this.recordStarts[lane] != null) {
        this.recorded.push({ t: this.recordStarts[lane], lane, len: 0 });
        this.recordStarts[lane] = null;
      }
    }
  }

  tryHit(lane) {
    const t = this.songTime;
    let best = null;
    for (let i = this.cursor; i < this.notes.length; i++) {
      const n = this.notes[i];
      if (n.t > t + WIN_HIT) break;
      if (n.lane !== lane || n.hit || n.missed) continue;
      if (Math.abs(n.t - t) <= WIN_HIT) {
        best = n;
        break; // a mais antiga dentro da janela
      }
    }
    if (!best) return; // sem penalidade por apertar no vazio
    best.hit = true;
    best.held = best.len > 0;
    this.combo++;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    this.counts.hit++;
    this.score += 50 * this.multiplier();
    if (best.star != null) this.registerStarHit(best);
    this.flash[lane] = 1;
    this.hitEffect(lane, best.star != null);
  }

  // --- Desenho ------------------------------------------------------------
  geometry() {
    const { w, h } = this;
    const strikeY = h * 0.86;
    const topY = h * 0.06;
    const halfW = Math.min(w * 0.3, h * 0.42);
    return { cx: w / 2, strikeY, topY, halfW, persp: 2.4 };
  }

  project(z, laneX) {
    // z: 0 na linha de batida, 1 no horizonte. laneX: -1..1
    const g = this.geometry();
    const s = 1 / (1 + z * g.persp);
    const s1 = 1 / (1 + g.persp);
    const y = g.strikeY - (g.strikeY - g.topY) * ((1 - s) / (1 - s1));
    return { x: g.cx + laneX * g.halfW * s, y, s };
  }

  laneX(lane) {
    return -0.8 + lane * 0.4;
  }

  drawHighway() {
    const ctx = this.ctx;
    const { w, h } = this;
    ctx.clearRect(0, 0, w, h);

    const zMin = -0.12;
    const corners = [this.project(1, -1), this.project(1, 1), this.project(zMin, 1), this.project(zMin, -1)];
    const outline = () => {
      ctx.beginPath();
      corners.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
    };

    // braço da guitarra: jacarandá escuro que some no horizonte
    const grad = ctx.createLinearGradient(0, corners[0].y, 0, corners[2].y);
    grad.addColorStop(0, 'rgba(24,12,8,0)');
    grad.addColorStop(0.22, 'rgba(40,21,13,0.94)');
    grad.addColorStop(1, 'rgba(70,38,22,0.98)');
    ctx.fillStyle = grad;
    outline();
    ctx.fill();

    ctx.save();
    outline();
    ctx.clip();
    // veios da madeira
    for (const v of WOOD_GRAIN) {
      const a = this.project(1, v.x);
      const b = this.project(zMin, v.x);
      ctx.strokeStyle = v.light ? `rgba(255,190,140,${v.a * 0.35})` : `rgba(0,0,0,${v.a * 1.6})`;
      ctx.lineWidth = v.w;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    // luz de palco batendo perto do jogador
    const g = this.geometry();
    const glow = ctx.createRadialGradient(g.cx, g.strikeY, 0, g.cx, g.strikeY, g.halfW * 1.4);
    glow.addColorStop(0, this.powerActive ? 'rgba(103,232,249,0.2)' : 'rgba(249,115,22,0.18)');
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();

    // divisórias discretas entre as pistas
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    for (let i = 1; i < 5; i++) {
      const lx = -1 + i * 0.4;
      const a = this.project(1, lx);
      const b = this.project(zMin, lx);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }

    // cordas: uma no meio de cada pista, mais grossas para a direita
    for (let lane = 0; lane < 5; lane++) {
      const x = this.laneX(lane);
      const a = this.project(1, x);
      const b = this.project(zMin, x);
      const sg = ctx.createLinearGradient(0, a.y, 0, b.y);
      sg.addColorStop(0, 'rgba(212,212,216,0)');
      sg.addColorStop(1, `rgba(228,228,231,${0.25 + lane * 0.05})`);
      ctx.strokeStyle = sg;
      ctx.lineWidth = 1 + lane * 0.35;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }

    // trilhos cromados nas bordas (no poder, ficam em brasa azul)
    for (const side of [-1, 1]) {
      const a = this.project(1, side);
      const b = this.project(zMin, side);
      ctx.save();
      const rg = ctx.createLinearGradient(0, a.y, 0, b.y);
      if (this.powerActive) {
        rg.addColorStop(0, 'rgba(103,232,249,0)');
        rg.addColorStop(1, POWER_COLOR);
        ctx.shadowColor = POWER_COLOR;
        ctx.shadowBlur = 18;
      } else {
        rg.addColorStop(0, 'rgba(228,228,231,0)');
        rg.addColorStop(0.6, 'rgba(161,161,170,0.8)');
        rg.addColorStop(1, '#f4f4f5');
        ctx.shadowColor = 'rgba(249,115,22,0.6)';
        ctx.shadowBlur = 10;
      }
      ctx.strokeStyle = rg;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.restore();
    }
  }

  drawBeats(t) {
    const ctx = this.ctx;
    const g = this.geometry();
    let bar = 0;
    let prevBarZ = null;
    for (const b of this.beats) {
      const z = (b.t - t) / this.lookahead;
      if (z > 1) break;
      if (b.bar) bar++;
      const lastBarZ = prevBarZ;
      if (b.bar) prevBarZ = z;
      if (z < -0.05) continue;
      const l = this.project(z, -1);
      const r = this.project(z, 1);
      const fade = Math.min(1, (1 - z) * 4); // some no horizonte
      if (!b.bar) {
        ctx.strokeStyle = `rgba(255,220,190,${0.06 * fade})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(l.x, l.y);
        ctx.lineTo(r.x, r.y);
        ctx.stroke();
        continue;
      }
      // traste: sombra embaixo, metal em cima
      ctx.strokeStyle = `rgba(0,0,0,${0.5 * fade})`;
      ctx.lineWidth = 3 * l.s + 1;
      ctx.beginPath();
      ctx.moveTo(l.x, l.y + 1.5 * l.s);
      ctx.lineTo(r.x, r.y + 1.5 * l.s);
      ctx.stroke();
      ctx.strokeStyle = `rgba(228,228,231,${0.55 * fade})`;
      ctx.lineWidth = 2.2 * l.s + 0.5;
      ctx.beginPath();
      ctx.moveTo(l.x, l.y);
      ctx.lineTo(r.x, r.y);
      ctx.stroke();
      // marcação entre este traste e o anterior: a cada 2 compassos, dupla a cada 8
      if (lastBarZ !== null && bar % 2 === 0) {
        const mz = (lastBarZ + z) / 2;
        if (mz > -0.05) {
          const xs = bar % 8 === 0 ? [-0.2, 0.2] : [0];
          ctx.fillStyle = `rgba(250,245,235,${0.3 * Math.min(1, (1 - mz) * 4)})`;
          for (const dx of xs) {
            const q = this.project(mz, dx);
            const rr = g.halfW * 0.045 * q.s;
            ctx.beginPath();
            ctx.ellipse(q.x, q.y, rr, rr * 0.5, 0, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }
  }

  drawStrikeLine() {
    const ctx = this.ctx;
    const g = this.geometry();
    const missFlash = this.missFlash ?? [0, 0, 0, 0, 0];
    for (let lane = 0; lane < 5; lane++) {
      const p = this.project(0, this.laneX(lane));
      const r = g.halfW * 0.13;
      const color = LANE_COLORS[lane];
      const held = this.held[lane];
      const flash = this.flash[lane];
      const press = held ? r * 0.08 : 0; // botão "afunda" quando apertado
      ctx.save();
      // aro cromado
      const chrome = ctx.createLinearGradient(0, p.y - r * 0.7, 0, p.y + r * 0.8);
      chrome.addColorStop(0, '#fafafa');
      chrome.addColorStop(0.45, '#71717a');
      chrome.addColorStop(0.55, '#3f3f46');
      chrome.addColorStop(1, '#d4d4d8');
      ctx.fillStyle = chrome;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y + r * 0.1, r * 1.14, r * 0.66, 0, 0, Math.PI * 2);
      ctx.fill();
      // base (parede do botão)
      ctx.fillStyle = shade(color, -0.55);
      ctx.beginPath();
      ctx.ellipse(p.x, p.y + r * 0.14, r, r * 0.55, 0, 0, Math.PI * 2);
      ctx.fill();
      // anel colorido
      if (flash > 0) {
        ctx.shadowColor = color;
        ctx.shadowBlur = 40 * flash;
      }
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y + press, r, r * 0.55, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      // miolo: escuro solto, aceso apertado, branco no acerto
      const inner = ctx.createRadialGradient(p.x, p.y + press, 0, p.x, p.y + press, r * 0.72);
      if (flash > 0.5) {
        inner.addColorStop(0, '#ffffff');
        inner.addColorStop(1, shade(color, 0.5));
      } else if (held) {
        inner.addColorStop(0, shade(color, 0.45));
        inner.addColorStop(1, shade(color, -0.1));
      } else {
        inner.addColorStop(0, 'rgba(30,30,44,0.95)');
        inner.addColorStop(1, 'rgba(8,8,14,0.95)');
      }
      ctx.fillStyle = inner;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y + press, r * 0.72, r * 0.4, 0, 0, Math.PI * 2);
      ctx.fill();
      // erro: pisca vermelho escuro
      if (missFlash[lane] > 0) {
        ctx.globalAlpha = missFlash[lane] * 0.7;
        ctx.fillStyle = '#7f1d1d';
        ctx.beginPath();
        ctx.ellipse(p.x, p.y + press, r * 0.72, r * 0.4, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      ctx.restore();
      ctx.fillStyle = held || flash > 0.5 ? 'rgba(10,10,18,0.8)' : 'rgba(255,255,255,0.55)';
      ctx.font = `700 ${Math.round(r * 0.42)}px ${FONT_UI}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(KEY_LABELS[lane], p.x, p.y + press + 1);
    }
  }

  // --- Efeitos de acerto ----------------------------------------------------
  hitEffect(lane, star) {
    this.rings.push({ lane, life: 1, star });
    this.bursts[lane] = 1;
    this.spawnSparks(lane, star ? 26 : 16, 1);
    this.spawnFlames(lane, star ? 22 : 14);
  }

  // Labaredas que sobem do botão (azuis durante o poder).
  spawnFlames(lane, count) {
    const g = this.geometry();
    const p = this.project(0, this.laneX(lane));
    const k = g.halfW / 300;
    const palette = this.powerActive ? BLUE_FIRE : FIRE;
    for (let i = 0; i < count; i++) {
      this.particles.push({
        flame: true,
        x: p.x + (Math.random() - 0.5) * g.halfW * 0.16,
        y: p.y - Math.random() * 6 * k,
        vx: (Math.random() - 0.5) * 60 * k,
        vy: -(140 + Math.random() * 220) * k,
        life: 1,
        decay: 1.8 + Math.random() * 1.6,
        size: (9 + Math.random() * 14) * k,
        color: palette[Math.floor(Math.random() * palette.length)],
      });
    }
  }

  spawnSparks(lane, count, power) {
    const g = this.geometry();
    const p = this.project(0, this.laneX(lane));
    const color = this.powerActive ? POWER_COLOR : LANE_COLORS[lane];
    for (let i = 0; i < count; i++) {
      const ang = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 0.9;
      const speed = (180 + Math.random() * 320) * power * (g.halfW / 300);
      this.particles.push({
        x: p.x + (Math.random() - 0.5) * g.halfW * 0.12,
        y: p.y,
        vx: Math.cos(ang) * speed,
        vy: Math.sin(ang) * speed,
        life: 1,
        decay: 1.6 + Math.random() * 1.6,
        size: (1.5 + Math.random() * 2.5) * (g.halfW / 300),
        color: Math.random() < 0.35 ? '#ffffff' : color,
      });
    }
  }

  tickEffects(dt) {
    if (!this.particles) return;
    for (const pt of this.particles) {
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vy += (pt.flame ? -120 : 900) * dt; // fogo sobe, faísca cai
      pt.life -= pt.decay * dt;
    }
    this.particles = this.particles.filter((pt) => pt.life > 0);
    if (this.particles.length > 400) this.particles.splice(0, this.particles.length - 400);
    for (const r of this.rings) r.life -= dt * 3.2;
    this.rings = this.rings.filter((r) => r.life > 0);
    for (let i = 0; i < 5; i++) {
      this.bursts[i] = Math.max(0, this.bursts[i] - dt * 6);
      this.missFlash[i] = Math.max(0, this.missFlash[i] - dt * 4);
    }
  }

  drawEffects() {
    if (!this.particles) return;
    const ctx = this.ctx;
    const g = this.geometry();
    ctx.save();
    ctx.globalCompositeOperation = 'lighter'; // brilho somado: parece luz
    // clarão vertical acima do botão
    for (let lane = 0; lane < 5; lane++) {
      const b = this.bursts[lane];
      if (b <= 0) continue;
      const p = this.project(0, this.laneX(lane));
      const color = this.powerActive ? POWER_COLOR : '#f97316';
      const w = g.halfW * 0.16;
      const h = g.halfW * 0.9 * (0.6 + 0.4 * b);
      const grad = ctx.createLinearGradient(0, p.y, 0, p.y - h);
      grad.addColorStop(0, hexA(color, 0.75 * b));
      grad.addColorStop(0.3, hexA('#ffffff', 0.35 * b));
      grad.addColorStop(1, hexA(color, 0));
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(p.x - w / 2, p.y);
      ctx.lineTo(p.x - w * 0.15, p.y - h);
      ctx.lineTo(p.x + w * 0.15, p.y - h);
      ctx.lineTo(p.x + w / 2, p.y);
      ctx.closePath();
      ctx.fill();
    }
    // anel de impacto
    for (const r of this.rings) {
      const p = this.project(0, this.laneX(r.lane));
      const k = 1 - r.life;
      const rad = g.halfW * 0.13 * (1 + k * 1.3);
      ctx.strokeStyle = hexA(r.star ? POWER_COLOR : LANE_COLORS[r.lane], r.life);
      ctx.lineWidth = Math.max(1, 6 * r.life);
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, rad, rad * 0.55, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    // fogo e faíscas
    for (const pt of this.particles) {
      if (pt.flame) {
        const rad = pt.size * (0.4 + pt.life * 0.8);
        const fg = ctx.createRadialGradient(pt.x, pt.y, 0, pt.x, pt.y, rad);
        fg.addColorStop(0, hexA('#fff7ed', 0.5 * pt.life));
        fg.addColorStop(0.35, hexA(pt.color, 0.6 * pt.life));
        fg.addColorStop(1, hexA(pt.color, 0));
        ctx.fillStyle = fg;
        ctx.beginPath();
        ctx.ellipse(pt.x, pt.y, rad * 0.7, rad, 0, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }
      ctx.fillStyle = hexA(pt.color, Math.min(1, pt.life * 1.5));
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size * (0.5 + pt.life * 0.5), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  drawNotes(t, now = performance.now()) {
    const ctx = this.ctx;
    const g = this.geometry();
    const start = Math.max(0, this.cursor - 64);
    // sustains primeiro (ficam por baixo das gemas)
    for (let i = start; i < this.notes.length; i++) {
      const n = this.notes[i];
      if (n.t - t > this.lookahead) break;
      if (!n.len || n.missed) continue;
      const end = n.t + n.len;
      if (end < t) continue;
      const z0 = Math.max(0, (n.t - t) / this.lookahead);
      const z1 = Math.min(1, (end - t) / this.lookahead);
      if (n.hit && !n.held) continue;
      const x = this.laneX(n.lane);
      const a = this.project(z0, x);
      const b = this.project(z1, x);
      const wA = g.halfW * 0.035 * a.s;
      const wB = g.halfW * 0.035 * b.s;
      ctx.fillStyle = LANE_COLORS[n.lane] + (n.held ? 'ff' : 'aa');
      ctx.beginPath();
      ctx.moveTo(a.x - wA, a.y);
      ctx.lineTo(b.x - wB, b.y);
      ctx.lineTo(b.x + wB, b.y);
      ctx.lineTo(a.x + wA, a.y);
      ctx.closePath();
      ctx.fill();
    }
    // gemas, de trás para frente
    const visible = [];
    for (let i = start; i < this.notes.length; i++) {
      const n = this.notes[i];
      const z = (n.t - t) / this.lookahead;
      if (z > 1) break;
      if (n.hit || z < -0.12) continue;
      visible.push([n, z]);
    }
    for (let k = visible.length - 1; k >= 0; k--) {
      const [n, z] = visible[k];
      const p = this.project(z, this.laneX(n.lane));
      const r = g.halfW * 0.11 * p.s;
      const color = n.missed ? '#4b5563' : LANE_COLORS[n.lane];
      const star = n.star != null && !n.missed && !this.phrases[n.star].failed;
      drawGem(ctx, p.x, p.y, r, color, star, now);
    }
  }

  drawHud(t, now) {
    const ctx = this.ctx;
    const { w } = this;
    const g = this.geometry();
    ctx.textBaseline = 'alphabetic';

    if (this.mode === 'play') {
      this.drawScorePanel();
      this.drawPowerPanel();

      // progresso
      const prog = Math.max(0, Math.min(1, t / (this.lastNoteEnd || 1)));
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fillRect(0, 0, w, 3);
      const pg = ctx.createLinearGradient(0, 0, w, 0);
      pg.addColorStop(0, '#b91c1c');
      pg.addColorStop(1, '#fbbf24');
      ctx.fillStyle = pg;
      ctx.fillRect(0, 0, w * prog, 3);
    } else {
      ctx.textAlign = 'left';
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(28, 36, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = '700 18px ' + FONT_UI;
      ctx.fillText(`GRAVANDO · ${this.recorded.length} notas`, 44, 42);
      ctx.font = '500 13px ' + FONT_UI;
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      ctx.fillText('Aperte as teclas no ritmo da guitarra. Segure para nota longa. Esc para terminar.', 20, 66);
    }

    // seção atual
    let section = null;
    for (const s of this.sections) if (s.t <= t) section = s.name;
    ctx.textAlign = 'center';
    ctx.font = '600 13px ' + FONT_UI;
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    const info = [section, this.adjustableOffset && `offset ${Math.round(this.offset * 1000)} ms`].filter(Boolean).join(' · ');
    ctx.fillText(info, w / 2, this.h - 12);

    if (this.multiplayer?.scoreboard) this.drawScoreboard(this.multiplayer.scoreboard());

    if (this.phase === 'ready' || (this.phase === 'countdown' && now < this.countdownStart)) {
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.font = '600 18px ' + FONT_UI;
      ctx.fillText('Esperando os outros jogadores…', w / 2, this.h * 0.45);
    } else if (this.phase === 'countdown') {
      const left = COUNTDOWN - (now - this.countdownStart) / 1000;
      const n = Math.ceil(left);
      const frac = left - Math.floor(left);
      ctx.save();
      ctx.globalAlpha = 0.35 + 0.65 * frac;
      ctx.fillStyle = fireText(ctx, this.h * 0.42, 140);
      ctx.shadowColor = '#f97316';
      ctx.shadowBlur = 40;
      ctx.font = `400 ${Math.round(100 + 50 * frac)}px ${FONT_ROCK}`;
      ctx.textBaseline = 'middle';
      ctx.fillText(n > 0 ? String(n) : 'Rock!', w / 2, this.h * 0.42);
      ctx.restore();
    } else if (this.waiting && this.phase !== 'starting') {
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.font = '600 18px ' + FONT_UI;
      ctx.fillText('Carregando o vídeo…', w / 2, this.h * 0.45);
      ctx.font = '500 13px ' + FONT_UI;
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.fillText('(se aparecer um anúncio, a contagem começa depois dele)', w / 2, this.h * 0.45 + 24);
      if (this.phase === 'loading' && now - this.loadingSince > 6000) {
        ctx.fillStyle = '#fb923c';
        ctx.font = '600 14px ' + FONT_UI;
        ctx.fillText('Travou? Clique na pista para iniciar o vídeo.', w / 2, this.h * 0.45 + 54);
      }
    }
  }

  // Lugar dos painéis laterais, alinhados à linha de batida (à esquerda e à direita da pista).
  sidePanel(side, width, height) {
    const g = this.geometry();
    const edge = this.project(0, side === 'left' ? -1 : 1).x;
    const gap = 28;
    const room = side === 'left' ? edge - gap - 12 : this.w - 12 - (edge + gap);
    const scale = Math.max(0.55, Math.min(1, room / width));
    const pw = width * scale;
    const ph = height * scale;
    const x = side === 'left' ? Math.max(12, edge - gap - pw) : Math.min(this.w - 12 - pw, edge + gap);
    const y = g.strikeY - ph + 10 * scale;
    return { x, y, w: pw, h: ph, s: scale };
  }

  drawScorePanel() {
    const ctx = this.ctx;
    const P = this.sidePanel('left', 190, 200);
    const { x, y, s } = P;
    panelBox(ctx, P, this.powerActive ? POWER_COLOR : null);

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const cx = x + P.w / 2;
    // pontuação
    ctx.fillStyle = '#fde68a';
    ctx.font = `700 ${Math.round(30 * s)}px ${FONT_UI}`;
    ctx.fillText(Math.round(this.score).toLocaleString('pt-BR'), cx, y + 30 * s);

    // multiplicador
    const mult = this.multiplier();
    const colors = { 1: '#e5e7eb', 2: '#facc15', 3: '#22c55e', 4: '#a855f7', 6: POWER_COLOR, 8: POWER_COLOR };
    const col = colors[mult] ?? POWER_COLOR;
    const cy = y + 100 * s;
    const R = 38 * s;
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fill();
    ctx.lineWidth = 4 * s;
    ctx.strokeStyle = col;
    ctx.shadowColor = col;
    ctx.shadowBlur = mult > 1 ? 16 : 0;
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.fillStyle = col;
    ctx.font = `400 ${Math.round(40 * s)}px ${FONT_ROCK}`;
    ctx.fillText(`${mult}x`, cx, cy + 2 * s);

    // 10 luzes: progresso até o próximo multiplicador
    const base = this.baseMultiplier();
    const lit = base >= 4 ? 10 : this.combo % 10;
    const dotY = y + 162 * s;
    for (let i = 0; i < 10; i++) {
      const dx = cx + (i - 4.5) * 15 * s;
      ctx.beginPath();
      ctx.arc(dx, dotY, 4.5 * s, 0, Math.PI * 2);
      ctx.fillStyle = i < lit ? col : 'rgba(255,255,255,0.12)';
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.font = `600 ${Math.round(12 * s)}px ${FONT_UI}`;
    ctx.fillText(`COMBO ${this.combo}`, cx, y + 184 * s);
    ctx.restore();
  }

  drawPowerPanel() {
    const ctx = this.ctx;
    const P = this.sidePanel('right', 150, 200);
    const { x, y, s } = P;
    panelBox(ctx, P, this.powerActive || this.powerFlash > 0 ? POWER_COLOR : null, this.powerFlash);

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const cx = x + P.w / 2;
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.font = `700 ${Math.round(12 * s)}px ${FONT_UI}`;
    ctx.fillText('PODER', cx, y + 20 * s);

    // medidor vertical em 4 blocos de 25%
    const bw = 36 * s;
    const bh = 120 * s;
    const bx = cx - bw / 2;
    const by = y + 36 * s;
    const seg = bh / 4;
    for (let i = 0; i < 4; i++) {
      const sy = by + bh - (i + 1) * seg;
      const fill = Math.max(0, Math.min(1, (this.power - i * 0.25) / 0.25));
      ctx.fillStyle = 'rgba(255,255,255,0.07)';
      roundRect(ctx, bx, sy + 2 * s, bw, seg - 4 * s, 4 * s);
      ctx.fill();
      if (fill > 0) {
        ctx.save();
        ctx.fillStyle = POWER_COLOR;
        ctx.shadowColor = POWER_COLOR;
        ctx.shadowBlur = this.powerActive ? 14 : 6;
        const h = (seg - 4 * s) * fill;
        roundRect(ctx, bx, sy + 2 * s + (seg - 4 * s - h), bw, h, 4 * s);
        ctx.fill();
        ctx.restore();
      }
    }
    // marca dos 50%
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.lineWidth = 2 * s;
    ctx.beginPath();
    ctx.moveTo(bx - 8 * s, by + bh / 2);
    ctx.lineTo(bx + bw + 8 * s, by + bh / 2);
    ctx.stroke();

    const ready = !this.powerActive && this.power >= POWER_MIN_TO_USE;
    ctx.font = `700 ${Math.round(12 * s)}px ${FONT_UI}`;
    if (this.powerActive) {
      ctx.fillStyle = POWER_COLOR;
      ctx.fillText('ATIVO · 2x', cx, y + 178 * s);
    } else if (ready) {
      const pulse = 0.6 + 0.4 * Math.sin(performance.now() / 150);
      ctx.fillStyle = `rgba(103,232,249,${pulse})`;
      ctx.fillText('ESPAÇO p/ usar', cx, y + 178 * s);
    } else {
      ctx.fillStyle = 'rgba(255,255,255,0.4)';
      ctx.fillText(`${Math.round(this.power * 100)}%`, cx, y + 178 * s);
    }
    ctx.restore();
  }

  drawScoreboard(entries) {
    const ctx = this.ctx;
    const x = this.w - 20;
    let y = 80;
    ctx.save();
    ctx.textAlign = 'right';
    ctx.textBaseline = 'alphabetic';
    entries.forEach((e, i) => {
      ctx.font = `${e.you ? 700 : 500} 14px ${FONT_UI}`;
      ctx.fillStyle = e.you ? '#fb923c' : 'rgba(255,255,255,0.75)';
      const status = e.quit ? ' (saiu)' : e.finished ? ' ✓' : '';
      ctx.fillText(`${i + 1}. ${e.name}${status}`, x, y);
      ctx.font = '600 13px ' + FONT_UI;
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.fillText(Math.round(e.score).toLocaleString('pt-BR'), x, y + 17);
      y += 42;
    });
    ctx.restore();
  }

  draw(now = performance.now()) {
    const t = this.songTime;
    this.drawHighway();
    this.drawBeats(t);
    this.drawStrikeLine();
    if (this.mode === 'play') this.drawNotes(t, now);
    this.drawEffects();
    this.drawHud(t, now);
  }

  drawIdle() {
    if (!this.ctx) return;
    this.drawHighway();
    this.flash = this.flash ?? [0, 0, 0, 0, 0];
    this.held = this.held ?? [false, false, false, false, false];
    this.drawStrikeLine();
  }
}

// --- Funções auxiliares -------------------------------------------------------

// Marca frases de estrela: depois de cada STAR_EVERY notas, as próximas STAR_PHRASE viram estrelas.
// Notas no mesmo instante (acorde) contam como uma só e ficam na mesma frase.
function markStarPhrases(notes, every) {
  const phrases = [];
  let count = 0;
  let current = null;
  let lastT = null;
  for (const n of notes) {
    const newEvent = lastT === null || Math.abs(n.t - lastT) > 0.001;
    if (newEvent) {
      lastT = n.t;
      if (current && current.events >= STAR_PHRASE) current = null;
      if (current) current.events++;
      else if (++count > every) {
        current = { total: 0, hit: 0, failed: false, events: 1 };
        phrases.push(current);
        count = 0;
      }
    }
    if (current) {
      n.star = phrases.length - 1;
      current.total++;
    }
  }
  return phrases;
}

// Usa as frases marcadas no próprio chart (intervalos de tempo). Frases sem notas nesta dificuldade são ignoradas.
function markChartPhrases(notes, ranges) {
  const phrases = [];
  let i = 0;
  for (const { t0, t1 } of ranges) {
    while (i < notes.length && notes[i].t < t0 - 0.001) i++;
    const ph = { total: 0, hit: 0, failed: false };
    for (let j = i; j < notes.length && notes[j].t < t1 - 0.001; j++) {
      notes[j].star = phrases.length;
      ph.total++;
    }
    if (ph.total) phrases.push(ph);
  }
  return phrases;
}

function roundRect(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function panelBox(ctx, P, glow = null, flash = 0) {
  ctx.save();
  roundRect(ctx, P.x, P.y, P.w, P.h, 6 * P.s);
  const bg = ctx.createLinearGradient(0, P.y, 0, P.y + P.h);
  bg.addColorStop(0, 'rgba(30,28,30,0.92)');
  bg.addColorStop(1, 'rgba(10,9,10,0.92)');
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = glow ?? '#52525b';
  if (glow) {
    ctx.shadowColor = glow;
    ctx.shadowBlur = 12 + 20 * flash;
  }
  ctx.stroke();
  ctx.restore();
}

// Clareia (amt > 0) ou escurece (amt < 0) uma cor #rrggbb.
function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) =>
    Math.round(amt >= 0 ? c + (255 - c) * amt : c * (1 + amt)),
  );
  return `rgb(${ch.join(',')})`;
}

function hexA(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${Math.max(0, Math.min(1, a))})`;
}

// Brilho de 4 pontas (usado no centro da nota-estrela).
function sparkle(ctx, x, y, r) {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const rr = i % 2 === 0 ? r : r * 0.22;
    const px = x + Math.cos(a) * rr;
    const py = y + Math.sin(a) * rr * 0.62;
    i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
  }
  ctx.closePath();
}

// Gema com volume: parede escura, topo em degradê, borda clara e miolo.
// Nota-estrela: topo branco-ciano brilhante, borda na cor da tecla, brilho no centro e halo pulsando.
function drawGem(ctx, x, y, r, color, star, now) {
  ctx.save();
  // sombra
  ctx.fillStyle = 'rgba(0,0,0,0.4)';
  ctx.beginPath();
  ctx.ellipse(x, y + r * 0.3, r * 1.02, r * 0.5, 0, 0, Math.PI * 2);
  ctx.fill();

  if (star) {
    const pulse = 0.5 + 0.5 * Math.sin(now / 120);
    ctx.shadowColor = POWER_COLOR;
    ctx.shadowBlur = r * (0.8 + 0.6 * pulse);
  }
  // parede
  ctx.fillStyle = star ? shade(color, -0.35) : shade(color, -0.5);
  ctx.beginPath();
  ctx.ellipse(x, y + r * 0.16, r, r * 0.52, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;

  // topo
  const top = ctx.createLinearGradient(x, y - r * 0.5, x, y + r * 0.5);
  if (star) {
    top.addColorStop(0, '#ffffff');
    top.addColorStop(1, '#a5f3fc');
  } else {
    top.addColorStop(0, shade(color, 0.35));
    top.addColorStop(1, shade(color, -0.05));
  }
  ctx.fillStyle = top;
  ctx.beginPath();
  ctx.ellipse(x, y, r, r * 0.52, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = star ? Math.max(2, r * 0.16) : Math.max(1, r * 0.06);
  ctx.strokeStyle = star ? color : 'rgba(255,255,255,0.45)';
  ctx.stroke();

  if (star) {
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = POWER_COLOR;
    ctx.shadowBlur = r * 0.6;
    sparkle(ctx, x, y, r * 0.62);
    ctx.fill();
  } else {
    // miolo
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.beginPath();
    ctx.ellipse(x, y - r * 0.02, r * 0.34, r * 0.17, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = shade(color, -0.4);
    ctx.lineWidth = Math.max(1, r * 0.05);
    ctx.stroke();
  }
  ctx.restore();
}

// Degradê de fogo vertical para texto centrado em y com altura ~size.
function fireText(ctx, y, size) {
  const g = ctx.createLinearGradient(0, y - size / 2, 0, y + size / 2);
  g.addColorStop(0, '#fef08a');
  g.addColorStop(0.5, '#f97316');
  g.addColorStop(1, '#b91c1c');
  return g;
}
