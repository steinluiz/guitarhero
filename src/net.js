// Conexão com o servidor de salas + sincronização de relógio.

export class Net {
  constructor() {
    this.handlers = {};
    this.serverOffset = 0; // relógio do servidor - Date.now() local
    this.connected = null;
  }

  connect() {
    this.connected ??= new Promise((resolve, reject) => {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      const ws = new WebSocket(`${proto}://${location.host}/ws`);
      this.ws = ws;
      ws.onopen = () => {
        this.syncClock();
        resolve();
      };
      ws.onerror = () => reject(new Error('Não consegui conectar no servidor.'));
      ws.onclose = () => {
        this.connected = null;
        this.emit('disconnect', {});
      };
      ws.onmessage = (e) => {
        const msg = JSON.parse(e.data);
        if (msg.type === 'pong') return this.onPong(msg);
        this.emit(msg.type, msg);
      };
    });
    return this.connected;
  }

  on(type, fn) {
    (this.handlers[type] ??= []).push(fn);
  }

  emit(type, msg) {
    for (const fn of this.handlers[type] ?? []) fn(msg);
  }

  send(type, data = {}) {
    if (this.ws?.readyState === 1) this.ws.send(JSON.stringify({ type, ...data }));
  }

  // Estilo NTP: várias medições, fica com a de menor ida-e-volta (a mais confiável).
  syncClock() {
    this.bestRtt = Infinity;
    for (let i = 0; i < 8; i++) setTimeout(() => this.send('ping', { t: Date.now() }), i * 120);
  }

  onPong({ t, server }) {
    const now = Date.now();
    const rtt = now - t;
    if (rtt < this.bestRtt) {
      this.bestRtt = rtt;
      this.serverOffset = server - (t + rtt / 2);
    }
  }

  // Converte um horário do servidor (ms) para a escala do performance.now() local.
  serverToPerf(serverTs) {
    return performance.now() + (serverTs - this.serverOffset - Date.now());
  }
}
