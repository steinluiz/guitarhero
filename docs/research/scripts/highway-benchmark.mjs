// Run with Bun from the repo root. See ../highway-performance.md.
import { chromium } from 'playwright';
import { writeFile } from 'node:fs/promises';

const [url, directory] = process.argv.slice(2);
for (const dpr of [1, 2]) {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: dpr });
    page.on('pageerror', error => console.error(error));
    await page.goto(url);
    await page.waitForFunction(() => window.highwayDemo);
    const meta = await page.evaluate(() => {
      const canvas = document.querySelector('#highway');
      const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
      if (!gl) throw Error('WebGL renderer unavailable');
      const extension = gl.getExtension('WEBGL_debug_renderer_info');
      return { userAgent: navigator.userAgent, dpr: devicePixelRatio,
        css: [canvas.clientWidth, canvas.clientHeight], bitmap: [canvas.width, canvas.height],
        renderer: extension ? gl.getParameter(extension.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER) };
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
    await page.locator('#start').click();
    await page.waitForFunction(() => !!window.baselineResult, undefined, {timeout: 360_000, polling: 1000});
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
    await writeFile(`${directory}/pixi-dpr${dpr}.json`, JSON.stringify(data) + '\n');
    console.log(`DPR ${dpr}: ${result.frames.length} intervals, ${gc.length} GC events, ${result.counts.hit} hits`);
  } finally {
    await browser.close();
  }
}
