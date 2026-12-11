// Run from a temporary Playwright install. See ../yt-clock-measurements.md.
import { chromium, firefox, webkit } from 'playwright';
import { writeFile } from 'node:fs/promises';

const [url, directory, engine, mode = 'headless', song = 'mr-brightside'] = process.argv.slice(2);
const rfp = mode === 'rfp';
const browser = await ({ chromium, firefox, webkit })[engine].launch({
  headless: mode !== 'headed', ...(rfp ? { firefoxUserPrefs: { 'privacy.resistFingerprinting': true } } : {}),
});
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  // Store endpoint paths only. Player request query strings contain session identifiers.
  const network = [];
  const playerResponses = [];
  const relevant = (raw) => {
    const u = new URL(raw);
    if (!u.hostname.endsWith('.youtube.com') && !u.hostname.endsWith('.googlevideo.com')) return;
    if (/iframe_api|www-widgetapi|^\/embed\/|youtubei\/v1\/player|videoplayback/.test(u.pathname)) return u.origin + u.pathname;
  };
  page.on('response', r => {
    const endpoint = relevant(r.url());
    if (endpoint) network.push([endpoint, r.status()]);
    if (endpoint?.endsWith('/youtubei/v1/player')) {
      playerResponses.push(r.json().then(({ playabilityStatus: s }) => {
        const detail = s?.errorScreen?.playerErrorMessageRenderer?.subreason;
        return { status: s?.status, reason: s?.reason, detail: detail?.runs?.map(r => r.text).join('') ?? detail?.simpleText };
      }).catch(() => null));
    }
  });
  page.on('requestfailed', req => {
    const endpoint = relevant(req.url());
    if (endpoint) network.push([endpoint, req.failure()?.errorText]);
  });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(songId => {
    if (window !== window.top || location.protocol !== 'http:') return;
    const settings = songId.startsWith('video:') ? { songId: 'custom', customUrl: songId.slice(6) } : { songId };
    localStorage.setItem('settings', JSON.stringify(settings));
    window.iframeErrorCodes = [];
    window.addEventListener('message', e => {
      if (e.origin !== 'https://www.youtube.com' || typeof e.data !== 'string') return;
      try {
        const message = JSON.parse(e.data);
        if (message.event === 'onError') window.iframeErrorCodes.push(message.info);
      } catch { /* Other iframe messages can be plain text. */ }
    });
    // Start and issue muted autoplay from page timers before any input gesture.
    let start;
    const poll = setInterval(() => {
      if (!window.ytClock) return;
      if (start === undefined) {
        window.ytClock.start({ durationMs: 65000, intervalMs: 10 });
        start = performance.now();
      }
      if (window.ytClock.ready || performance.now() - start > 12000) {
        window.autoplayActivation = navigator.userActivation?.isActive ?? null;
        window.ytClock.playMuted();
        clearInterval(poll);
        console.debug('yt-clock: autoplay attempted');
      }
    }, 20);
  }, song);
  const attempted = page.waitForEvent('console', { predicate: msg => msg.text() === 'yt-clock: autoplay attempted' });
  await page.goto(url + '/?dev', { waitUntil: 'domcontentloaded' });
  await attempted;
  const ready = await page.evaluate(() => window.ytClock.ready);
  // Timer-initiated play, then an actual mouse click if audio time does not advance.
  const progressing = (timeout) => page.waitForFunction(() => {
    const row = window.ytClock.latest;
    return row?.[3] === 1 && row[2] > 0.5;
  }, null, { timeout }).then(() => true, () => false);
  let played = ready && await progressing(7000);
  let retried = false;
  if (!played) {
    await page.evaluate(() => window.addEventListener('click', () => window.ytClock.playMuted(), { once: true }));
    await page.locator('#highway').click({ position: { x: 8, y: 8 }, force: true });
    retried = true;
    played = await progressing(5000);
  }
  // Firefox RFP suppresses standalone modifier events. B is unbound in this game.
  const key = rfp ? 'b' : 'Shift';
  for (let i = 0; i < 64; i++) {
    await page.keyboard.down(key);
    await new Promise(resolve => setTimeout(resolve, (7 * i) % 21 + 1));
    await page.keyboard.up(key);
  }
  if (played) {
    await page.waitForTimeout(12000);
    await page.evaluate(() => window.ytClock.pause());
    await page.waitForTimeout(2000);
    await page.evaluate(() => window.ytClock.seek(35));
    await page.waitForTimeout(2000);
    await page.evaluate(() => window.ytClock.playMuted());
    await page.waitForTimeout(12000);
  }
  const log = await page.evaluate(() => window.ytClock.stop());
  const frameText = [];
  for (const frame of page.frames().filter(f => /youtube\.com\/embed\//.test(f.url()))) {
    frameText.push((await frame.locator('body').innerText({ timeout: 2000 }).catch(() => '')).trim().slice(0, 500));
  }
  const { autoplayActivation, iframeErrorCodes } = await page.evaluate(() => ({
    autoplayActivation: window.autoplayActivation, iframeErrorCodes: window.iframeErrorCodes,
  }));
  const status = await page.locator('#status').textContent();
  // Compact the ordered polling log to microseconds and run-length encode the getter tuple.
  const { samples, ...capture } = log;
  const wallDeltaUs = [], rafIndices = [], valueChanges = [];
  let previousUs = 0, tuple = [];
  for (const [index, [poll, wall, ...values]] of samples.entries()) {
    const us = Math.round(wall * 1000);
    wallDeltaUs.push(us - previousUs);
    previousUs = us;
    if (poll === 'raf') rafIndices.push(index);
    if (!tuple.length || values.some((v, i) => v !== tuple[i])) {
      valueChanges.push([index, ...values]);
      tuple = values;
    }
  }
  const result = { engine, mode, version: browser.version(), song, ready, autoplayActivation, retried, played, status,
    frameText, iframeErrorCodes, network, playerResponses: await Promise.all(playerResponses), errors, ...capture, wallDeltaUs, rafIndices, valueChanges };
  await writeFile(`${directory}/yt-${engine}-${mode}.json`, JSON.stringify(result) + '\n');
  console.log(JSON.stringify({ engine, mode, song, ready, retried, played, status, frameText, rows: samples.length }));
} finally {
  await browser.close();
}
