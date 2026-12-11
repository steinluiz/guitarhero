// Run against the pre-migration checkout described in ../baseline-performance.md.
import { chromium } from 'playwright';
import { writeFile } from 'node:fs/promises';

const [url, directory] = process.argv.slice(2);
for (const dpr of [1, 2]) {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: dpr });
    // Isolate Canvas from network, ads and decode. Exercise the app's normal Solo flow.
    await page.route('https://www.youtube.com/iframe_api', (route) => route.fulfill({
      contentType: 'application/javascript',
      body: `window.YT = { Player: class {
        constructor(id, options) {
          this.position = 0;
          this.state = 5;
          queueMicrotask(options.events.onReady);
        }
        getCurrentTime() { return this.position + (this.state === 1 ? (performance.now() - this.anchor) / 1000 : 0); }
        getPlayerState() { return this.state; }
        playVideo() { if (this.state !== 1) { this.anchor = performance.now(); this.state = 1; } }
        pauseVideo() { this.position = this.getCurrentTime(); this.state = 2; }
        seekTo(t) { this.position = t; this.anchor = performance.now(); }
        setVolume() {} mute() {} unMute() {}
      }};
      window.onYouTubeIframeAPIReady();`,
    }));
    await page.goto(url);
    await page.locator('[data-diff="expert"]').click();
    const meta = await page.evaluate(async () => {
      const { Game } = await import('/src/game.js');
      const draw = Game.prototype.draw;
      const finish = Game.prototype.finish;
      const codes = ['KeyA', 'KeyS', 'KeyJ', 'KeyK', 'KeyL'];
      const release = Array(5).fill(-Infinity);
      const events = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code, cancelable: true }));
      const frames = [];
      let previous;
      let next = 0;
      Game.prototype.draw = function (now) {
        if (this.phase === 'playing') {
          const tick = Math.round(performance.now() * 10);
          if (previous === undefined) performance.mark('baseline-start');
          else frames.push(tick - previous);
          previous = tick;
          for (let lane = 0; lane < 5; lane++) {
            if (this.held[lane] && this.songTime >= release[lane]) events('keyup', codes[lane]);
          }
          while (next < this.notes.length && this.notes[next].t <= this.songTime) {
            const note = this.notes[next++];
            const code = codes[note.lane];
            if (this.held[note.lane]) events('keyup', code);
            events('keydown', code);
            release[note.lane] = note.t + Math.max(0.04, note.len);
          }
          if (this.power >= 0.5 && !this.powerActive) events('keydown', 'Space');
        }
        return draw.call(this, now);
      };
      Game.prototype.finish = function () {
        performance.mark('baseline-end');
        window.baselineResult = { frames, lastNoteEnd: this.lastNoteEnd, notes: this.notes.length, counts: this.counts,
          score: Math.round(this.score), lastSongTime: this.songTime };
        return finish.call(this);
      };
      const canvas = document.querySelector('#highway');
      return { userAgent: navigator.userAgent, dpr: devicePixelRatio, bitmap: [canvas.width, canvas.height] };
    });
    const cdp = await page.context().newCDPSession(page);
    const markers = {};
    const collections = [];
    cdp.on('Tracing.dataCollected', ({ value }) => {
      for (const e of value) {
        if (e.name === 'baseline-start' || e.name === 'baseline-end') markers[e.name] = e;
        if (e.ph === 'X' && (e.name === 'MinorGC' || e.name === 'MajorGC')) collections.push(e);
      }
    });
    const complete = new Promise((resolve) => cdp.once('Tracing.tracingComplete', resolve));
    await cdp.send('Tracing.start', { categories: 'devtools.timeline,v8,blink.user_timing',
      transferMode: 'ReportEvents', options: 'record-as-much-as-possible' });
    await page.locator('#play').click();
    await page.waitForSelector('#results:not(.hidden)', { timeout: 360_000 });
    await cdp.send('Tracing.end');
    const trace = await complete;
    const start = markers['baseline-start'];
    const end = markers['baseline-end'];
    if (!start || !end || trace.dataLossOccurred) throw Error('Incomplete renderer trace');
    const gc = collections.filter(e => e.pid === start.pid && e.tid === start.tid && e.ts >= start.ts && e.ts < end.ts)
      .map(e => [e.name, e.ts - start.ts, e.dur]);
    const result = await page.evaluate(() => window.baselineResult);
    if (result.notes !== result.counts.hit + result.counts.miss) throw Error('Chart did not finish');
    const data = { browser: browser.version(), song: 'mr-brightside', difficulty: 'expert', ...meta,
      ...result, traceSpanUs: end.ts - start.ts, gcColumns: ['type', 'sinceStartUs', 'durationUs'], gc };
    await writeFile(`${directory}/canvas-dpr${dpr}.json`, JSON.stringify(data) + '\n');
    console.log(`DPR ${dpr}: ${result.frames.length} intervals, ${gc.length} GC events, ${result.counts.hit} hits`);
  } finally {
    await browser.close();
  }
}
