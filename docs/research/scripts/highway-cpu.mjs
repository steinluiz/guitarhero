// Run from the repository root against root Vite. See highway-performance.md.
import { chromium } from "playwright";
import { mkdir, writeFile } from "node:fs/promises";

const [origin, directory, ...cases] = process.argv.slice(2);
await mkdir(directory, { recursive: true });
// Optional short A/B uses the very same scene with and without framebuffer MSAA.
const aaProbe = cases.includes("aa");
const modes = aaProbe
  ? ["texture", "texture-msaa"]
  : ["legacy", "pixi", "legacy-read"];
for (const dpr of [1, 2])
  for (const mode of modes) {
    const id = `${mode}-${dpr}`;
    if (!aaProbe && cases.length && !cases.includes(id)) continue;
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({
        viewport: { width: 1280, height: 720 },
        deviceScaleFactor: dpr,
      });
      await page.route("**/cpu-bench", (route) =>
        route.fulfill({
          contentType: "text/html",
          headers: {
            "Cross-Origin-Opener-Policy": "same-origin",
            "Cross-Origin-Embedder-Policy": "require-corp",
          },
          body: '<canvas style="width:850px;height:686px;display:block"></canvas>',
        }),
      );
      if (mode === "texture-msaa") {
        await page.route(
          "**/packages/highway/src/renderer.ts*",
          async (route) => {
            const response = await route.fetch();
            const original = await response.text();
            const body = original.replace(
              "antialias: false",
              "antialias: true",
            );
            if (original === body) throw Error("Missing MSAA override");
            await route.fulfill({ response, body });
          },
        );
      }
      await page.goto(new URL("/cpu-bench", origin).href);
      const meta = await page.evaluate(async (mode) => {
        if (!crossOriginIsolated)
          throw Error("High-resolution clock unavailable");
        const { parseMidiFile } = await import("/packages/charts/src/index.ts");
        const { Engine } = await import("/packages/engine/src/index.ts");
        const chart = parseMidiFile(
          await (await fetch("/songs/mr-brightside/notes.mid")).arrayBuffer(),
        ).charts.expert;
        const engine = new Engine(chart, { difficulty: "expert" });
        const canvas = document.querySelector("canvas");
        let game, highway, drain;
        const frame = {
          nowMs: 0,
          songTimeMs: 0,
          lookaheadMs: 1200,
          phase: "playing",
          mode: "play",
          notes: engine.notes,
          phrases: engine.phrases,
          beats: chart.beats,
          sections: chart.sections,
          heldLanes: engine.heldLanes,
          stats: engine.stats,
          progress: 0,
          countdownRemainingMs: 0,
          loadingElapsedMs: 0,
          offsetLabelMs: null,
          recordedCount: 0,
          scoreboard: null,
        };
        const probe = mode.startsWith("texture");
        let backend;
        if (mode === "pixi" || probe) {
          const { createHighway } = await import(
            "/packages/highway/src/index.ts"
          );
          highway = await createHighway({ canvas });
          const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
          if (!gl) throw Error("Expected WebGL");
          if (gl.getContextAttributes().antialias !== (mode === "texture-msaa"))
            throw Error("Unexpected context antialias setting");
          const info = gl.getExtension("WEBGL_debug_renderer_info");
          backend = gl.getParameter(
            info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER,
          );
          const pixel = new Uint8Array(4);
          drain = () =>
            gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        } else {
          const { Game } = await import("/src/game.js");
          if (mode === "legacy-read")
            canvas.getContext("2d", { willReadFrequently: true });
          game = new Game(canvas, { mute() {}, seekTo() {}, playVideo() {} });
          // Supply the same normalized chart in legacy seconds, with manual playback.
          game.run = () => {};
          game.start({
            mode: "play",
            difficulty: "expert",
            offsetMs: -1336,
            speed: 1.2,
            chart: {
              notes: chart.notes.map((n) => ({
                ...n,
                t: n.t / 1000,
                len: n.len / 1000,
              })),
              beats: chart.beats.map((b) => ({ ...b, t: b.t / 1000 })),
              sections: chart.sections.map((s) => ({ ...s, t: s.t / 1000 })),
              starPhrases: chart.starPhrases.map((p) => ({
                t0: p.t0 / 1000,
                t1: p.t1 / 1000,
              })),
            },
          });
          game.phase = "playing";
          game.waiting = false;
          backend = game.ctx.getContextAttributes();
          // Force pending raster outside the clock without reading the measured canvas
          // directly (repeated getImageData there can change Chromium's backing mode).
          const copy = document.createElement("canvas");
          copy.width = copy.height = 1;
          const ctx = copy.getContext("2d", { willReadFrequently: true });
          drain = () => {
            ctx.drawImage(canvas, 0, 0, 1, 1);
            ctx.getImageData(0, 0, 1, 1);
          };
        }
        let seed = 49;
        Math.random = () =>
          (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
        const hz = 30,
          frames = probe ? 300 : Math.ceil((engine.endTime * hz) / 1000) + 1;
        const release = new Float64Array(5).fill(Infinity);
        let next = 0;
        function input(t, lane, down) {
          if (game) {
            game.held[lane] = down;
            if (down) game.tryHit(lane);
          } else {
            engine.queue({ t, lane, kind: down ? "down" : "up" });
            if (down) highway.pressLane(lane, t);
          }
        }
        function advance(i) {
          const t = (i * 1000) / hz;
          if (game) {
            game.songTime = t / 1000;
            game.update(i === 0 ? 0 : 1 / hz);
          }
          for (let lane = 0; lane < 5; lane++)
            if (t >= release[lane]) {
              input(t, lane, false);
              release[lane] = Infinity;
            }
          while (next < chart.notes.length && chart.notes[next].t <= t) {
            const n = chart.notes[next++];
            if (release[n.lane] !== Infinity) input(t, n.lane, false);
            input(t, n.lane, true);
            release[n.lane] = n.t + Math.max(40, n.len);
          }
          if (game) {
            game.activatePower();
            game.tickEffects(1 / hz);
          } else {
            if (frame.stats.power >= 0.5 && !frame.stats.powerActive)
              engine.queue({ t, kind: "power" });
            highway.pushEvents(engine.update(t), t);
            frame.stats = engine.stats;
            frame.progress = t / engine.lastNoteEnd;
          }
          frame.nowMs = frame.songTimeMs = t;
        }
        // CDP includes allocations made by native callees with the JS caller on the stack.
        function measuredDraw() {
          if (game) game.draw(frame.nowMs);
          else highway.render(frame);
        }
        for (let i = 0; i < 32; i++) {
          measuredDraw();
          drain();
        }
        const times = new Float64Array(frames);
        window.runSequence = () => {
          performance.mark("song-start");
          for (let i = 0; i < frames; i++) {
            advance(i);
            const start = performance.now();
            measuredDraw();
            times[i] = performance.now() - start;
            drain();
          }
          performance.mark("song-end");
          return {
            times: Array.from(times),
            hits: game ? game.counts.hit : engine.stats.hits,
            misses: game ? game.counts.miss : engine.stats.misses,
          };
        };
        return {
          backend,
          hz,
          frames,
          notes: chart.notes.filter((n) => n.t <= ((frames - 1) * 1000) / hz)
            .length,
          bitmap: [canvas.width, canvas.height],
        };
      }, mode);
      const cdp = await page.context().newCDPSession(page);
      const marks = {},
        collections = [];
      cdp.on("Tracing.dataCollected", ({ value }) => {
        for (const e of value) {
          if (e.name === "song-start" || e.name === "song-end")
            marks[e.name] = e;
          if (e.ph === "X" && ["MinorGC", "MajorGC"].includes(e.name))
            collections.push(e);
        }
      });
      const complete = new Promise((resolve) =>
        cdp.once("Tracing.tracingComplete", resolve),
      );
      await cdp.send("HeapProfiler.collectGarbage");
      await cdp.send("HeapProfiler.startSampling", {
        samplingInterval: 16384,
        includeObjectsCollectedByMinorGC: true,
        includeObjectsCollectedByMajorGC: true,
      });
      await cdp.send("Tracing.start", {
        categories: "-*,v8,blink.user_timing",
        transferMode: "ReportEvents",
        options: "record-as-much-as-possible",
      });
      const result = await page.evaluate(() => window.runSequence());
      await cdp.send("Tracing.end");
      const { profile } = await cdp.send("HeapProfiler.stopSampling");
      const trace = await complete;
      const start = marks["song-start"],
        end = marks["song-end"];
      if (
        !start ||
        !end ||
        trace.dataLossOccurred ||
        result.hits !== meta.notes ||
        result.misses
      )
        throw Error(`Incomplete ${id} run: ${result.hits} hits`);
      const gc = collections.filter(
        (e) =>
          e.pid === start.pid &&
          e.tid === start.tid &&
          e.ts >= start.ts &&
          e.ts < end.ts,
      );
      const stacks = [];
      function visit(node, path) {
        const name = node.callFrame.functionName;
        const stack = path
          ? `${path} > ${name}`
          : name === "measuredDraw"
            ? name
            : "";
        if (stack && node.selfSize)
          stacks.push({ stack, bytes: node.selfSize });
        for (const child of node.children) visit(child, stack);
      }
      visit(profile.head, "");
      if (!stacks.length)
        throw Error("No allocation samples under measuredDraw");
      stacks.sort((a, b) => b.bytes - a.bytes);
      const times = result.times.slice().sort((a, b) => a - b);
      const summary = {
        id,
        ...meta,
        calls: times.length,
        msPerStepIncludingDrain: (end.ts - start.ts) / 1000 / times.length,
        mean: times.reduce((a, b) => a + b) / times.length,
        p95: times[Math.ceil(times.length * 0.95) - 1],
        p99: times[Math.ceil(times.length * 0.99) - 1],
        bytesPerCall: stacks.reduce((n, s) => n + s.bytes, 0) / times.length,
        minor: gc.filter((e) => e.name === "MinorGC").length,
        major: gc.filter((e) => e.name === "MajorGC").length,
      };
      console.log(JSON.stringify(summary));
      await writeFile(
        `${directory}/${id}.json`,
        JSON.stringify({
          browser: browser.version(),
          summary,
          ...result,
          stacks,
          gc,
        }),
      );
    } finally {
      await browser.close();
    }
  }
