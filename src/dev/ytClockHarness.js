// DevTools API installed by main.js on ?dev. No sampling until start().
const PLAYING = 1;

function distribution(values) {
  if (!values.length) return null;
  const sorted = values.slice().sort((a, b) => a - b);
  const percentile = (q) => sorted[Math.ceil(q * sorted.length) - 1];
  return { n: sorted.length, p50: percentile(0.5), p95: percentile(0.95), p99: percentile(0.99),
    min: sorted[0], max: sorted.at(-1) };
}

function summarizePoll(rows) {
  const [, start, source, state, rate] = rows[0];
  const [, end, lastSource] = rows.at(-1);
  const result = { n: rows.length, startMs: start, endMs: end, firstSourceS: source, lastSourceS: lastSource };
  if (state !== PLAYING || !Number.isFinite(rate) || rows.some(row => !Number.isFinite(row[2]))) return result;

  const steps = [];
  const intervals = [];
  const residuals = [];
  let previousSource = source;
  let previousChange;
  let sumX = 0, sumY = 0;
  for (const [, wall, seconds] of rows) {
    if (seconds !== previousSource) {
      steps.push((seconds - previousSource) * 1000);
      if (previousChange !== undefined) intervals.push(wall - previousChange);
      previousChange = wall;
      previousSource = seconds;
    }
    const x = wall - start;
    const y = (seconds - source) * 1000 - x * rate;
    residuals.push(y);
    sumX += x;
    sumY += y;
  }
  const meanX = sumX / rows.length;
  const meanY = sumY / rows.length;
  let xx = 0, xy = 0;
  rows.forEach((row, i) => {
    const dx = row[1] - start - meanX;
    xx += dx * dx;
    xy += dx * (residuals[i] - meanY);
  });
  const slope = xx ? xy / xx : null;
  const noise = residuals.map((y, i) => Math.abs(y - meanY - (slope ?? 0) * (rows[i][1] - start - meanX)));
  return { ...result, cadenceMs: distribution(intervals), stepMs: distribution(steps),
    errorMs: distribution(residuals), endErrorMs: residuals.at(-1),
    driftMsPerMinute: slope === null ? null : slope * 60000,
    detrendedAbsJitterMs: slope === null ? null : distribution(noise) };
}

function summarize(samples, commands, keyEvents) {
  // A state/rate transition seen by either sampler also delimits the other sampler's run.
  const breaks = new Set(commands.map(c => c.sampleIndex));
  const segments = [];
  for (let i = 0; i < samples.length;) {
    const [, , , state, rate] = samples[i];
    let j = i + 1;
    while (j < samples.length && !breaks.has(j) && samples[j][3] === state && samples[j][4] === rate) j++;
    const rows = samples.slice(i, j);
    const polls = {};
    for (const kind of ['raf', 'interval']) {
      const stream = rows.filter(row => row[0] === kind);
      if (stream.length) polls[kind] = summarizePoll(stream);
    }
    segments.push({ firstSample: i, state, rate, polls });
    i = j;
  }
  const keyDeltaHistogramMs = {};
  for (let i = 1; i < keyEvents.length; i++) {
    const delta = (keyEvents[i][1] - keyEvents[i - 1][1]).toFixed(1);
    keyDeltaHistogramMs[delta] = (keyDeltaHistogramMs[delta] ?? 0) + 1;
  }
  return { segments, keyDeltaHistogramMs };
}

export function installClockHarness(getPlayer) {
  let capture;
  let last;
  let timer, interval, frame;
  let observed;
  const listeners = {};
  const eventNames = ['onStateChange', 'onPlaybackRateChange', 'onError', 'onAutoplayBlocked'];

  function sample(kind) {
    const p = getPlayer();
    const wall = performance.now();
    capture.samples.push([kind, wall, p?.getCurrentTime() ?? null, p?.getPlayerState() ?? null, p?.getPlaybackRate() ?? null]);
    if (p && !observed) {
      observed = p;
      for (const name of eventNames) {
        listeners[name] = (e) => capture?.events.push([performance.now(), name, e.data ?? null]);
        p.addEventListener(name, listeners[name]);
      }
    }
  }

  function onFrame() {
    sample('raf');
    frame = requestAnimationFrame(onFrame);
  }

  function onKey(e) {
    if (e.isTrusted) capture.keyEvents.push([e.type, e.timeStamp]);
  }

  function stop() {
    if (!capture) return last;
    clearTimeout(timer);
    clearInterval(interval);
    cancelAnimationFrame(frame);
    for (const type of ['keydown', 'keyup']) window.removeEventListener(type, onKey, true);
    for (const name of eventNames) observed?.removeEventListener(name, listeners[name]);
    observed = null;
    capture.endMs = performance.now();
    capture.summary = summarize(capture.samples, capture.commands, capture.keyEvents);
    last = capture;
    capture = null;
    return last;
  }

  function start({ durationMs = 30000, intervalMs = 10 } = {}) {
    if (capture) throw Error('A capture is already running');
    for (const ms of [durationMs, intervalMs]) {
      if (!Number.isInteger(ms) || ms < 1 || ms > 2147483647) throw RangeError('Use positive integer milliseconds');
    }
    capture = { userAgent: navigator.userAgent, timeOrigin: performance.timeOrigin,
      startMs: performance.now(), durationMs, intervalMs, sampleColumns: ['poll', 'wallMs', 'sourceS', 'state', 'rate'],
      samples: [], events: [], commands: [], keyEvents: [] };
    for (const type of ['keydown', 'keyup']) window.addEventListener(type, onKey, true);
    frame = requestAnimationFrame(onFrame);
    interval = setInterval(() => sample('interval'), intervalMs);
    timer = setTimeout(stop, durationMs);
  }

  function command(name, apply, targetS) {
    const p = getPlayer();
    capture?.commands.push({ wallMs: performance.now(), sampleIndex: capture.samples.length, name, targetS, ready: !!p });
    if (p) apply(p);
    return !!p;
  }

  window.ytClock = {
    start, stop,
    get ready() { return !!getPlayer(); },
    get running() { return !!capture; },
    get latest() { return capture?.samples.at(-1); },
    get result() { return last; },
    playMuted: () => command('playMuted', p => { p.mute(); p.playVideo(); }),
    pause: () => command('pause', p => p.pauseVideo()),
    seek: seconds => command('seek', p => p.seekTo(seconds, true), seconds),
    download() {
      const result = stop();
      if (!result) throw Error('Start a capture first');
      const url = URL.createObjectURL(new Blob([JSON.stringify(result)], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = 'yt-clock.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
  };
}
