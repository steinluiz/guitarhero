// bun docs/research/scripts/highway-screenshots.mjs LEGACY_URL DEMO_URL OUTPUT_DIR
import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";

const [legacyUrl, demoUrl, directory] = process.argv.slice(2);
await mkdir(directory, { recursive: true });
const shots = [
  ["idle", "idle", 0],
  ["playing-stars", "playing", 79280],
  ["playing-chord-sustains", "playing", 217550],
  ["countdown", "countdown", -664],
  ["record", "record", 63000],
  ["scoreboard", "scoreboard", 79280],
];
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(() => {
    // Headless Chromium renders in software; keep the GPU banner out of the captures.
    try { localStorage.setItem("palco.gpuWarningDismissed", "1"); } catch {}
    let state = 49;
    Math.random = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
  });
  await page.route("https://www.youtube.com/iframe_api", route => route.fulfill({
    contentType:"application/javascript",
    body:`window.YT = {Player: class {
      constructor(_, opts) { queueMicrotask(opts.events.onReady); }
      cueVideoById(){} getPlayerState(){return 2} getCurrentTime(){return 0}
      pauseVideo(){} playVideo(){} mute(){} unMute(){} setVolume(){} seekTo(){}
    }}; window.onYouTubeIframeAPIReady();`,
  }));
  await page.goto(legacyUrl);
  await page.evaluate(async () => {
    await Promise.all([500, 600, 700, 800].flatMap(w => [document.fonts.load(`${w} 16px Inter`).catch(() => []), document.fonts.load(`${w} 16px Oswald`).catch(() => []), document.fonts.load(`400 16px "Metal Mania"`).catch(() => [])]));
    const { Game } = await import("/src/game.js");
    const start = Game.prototype.start;
    Game.prototype.start = function(options) {
      start.call(this, options);
      this.pause();
      window.captureGame = this;
    };
  });
  await page.locator('[data-diff="expert"]').click();
  await page.locator("#play").click();
  await page.waitForFunction(() => window.captureGame);
  for (const [file, phase, time] of shots) {
    await page.evaluate(({phase,time}) => {
      const game = window.captureGame;
      const now = performance.now();
      game.phase = phase === "record" || phase === "scoreboard" ? "playing" : phase;
      game.mode = phase === "record" ? "record" : "play";
      game.adjustableOffset = game.mode === "record";
      game.waiting = false;
      game.songTime = time / 1000;
      game.countdownStart = now - 1000;
      game.recorded.length = 18;
      game.multiplayer = phase === "scoreboard" ? {scoreboard: () => [
        {name:"Ana",score:15400,you:true},
        {name:"Rafa",score:12850,finished:true},
        {name:"Bia",score:9600,quit:true},
      ]} : null;
      game.cursor = 0;
      game.score = game.combo = game.power = 0;
      game.powerActive = false;
      game.powerFlash = 0;
      for (const n of game.notes) n.hit = n.missed = n.held = false;
      for (const p of game.phrases) {p.hit = 0;p.failed = false;}
      game.held.fill(false);
      game.flash.fill(0);
      game.bursts.fill(0);
      game.rings.length = game.particles.length = 0;
      const target = game.songTime;
      if (phase === "playing" || phase === "scoreboard") {
        let next = 0;
        const from = time - 4200;
        const release = Array(5).fill(-Infinity);
        while (next < game.notes.length && game.notes[next].t * 1000 < from) next++;
        for (let t = from; t <= time; t += 20) {
          game.songTime = t / 1000;
          game.update(.02);
          for (let lane = 0; lane < 5; lane++) {
            if (t >= release[lane]) game.held[lane] = false;
          }
          while (next < game.notes.length && game.notes[next].t <= game.songTime) {
            const n = game.notes[next++];
            game.held[n.lane] = true;
            game.tryHit(n.lane);
            release[n.lane] = (n.t + Math.max(.04, n.len)) * 1000;
          }
          if (game.power >= .5 && !game.powerActive) game.activatePower();
          game.tickEffects(.02);
        }
      } else {
        game.update(0);
      }
      game.songTime = target;
      game.missFlash.fill(0);
      if (phase === "idle") game.drawIdle();
      else game.draw(now);
    }, {phase,time});
    await page.locator("#highway").screenshot({path:`${directory}/canvas-${file}.png`});
  }
  await page.goto(demoUrl);
  await page.waitForFunction(() => window.highwayDemo);
  for (const [file, phase, time] of shots) {
    // Let hit effects from the preceding preview expire before the next seek.
    await page.waitForTimeout(700);
    await page.evaluate(({phase,time}) => window.highwayDemo.show(phase,time), {phase,time});
    await page.locator("#highway").screenshot({path:`${directory}/pixi-${file}.png`});
  }
  if (errors.length) throw Error(errors.join("\n"));
} finally {
  await browser.close();
}
