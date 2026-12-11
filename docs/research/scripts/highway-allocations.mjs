// Run from the repository root with Bun and Playwright Chromium installed.
import { chromium } from "playwright";
import { createServer } from "vite";

const server = await createServer({
  server: { host: "127.0.0.1", port: 0 },
  logLevel: "error",
  optimizeDeps: { include: ["pixi.js"] },
});
await server.listen();
const browser = await chromium.launch({
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage();
  await page.route("**/allocation-probe", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<canvas style="width:480px;height:320px"></canvas>',
    }),
  );
  await page.goto(
    new URL("allocation-probe", server.resolvedUrls.local[0]).href,
  );
  await page.evaluate(async () => {
    const { createHighway } = await import("/packages/highway/src/index.ts");
    const { Engine } = await import("/packages/engine/src/index.ts");
    const { parseMidiFile } = await import("/packages/charts/src/index.ts");
    const chart = parseMidiFile(
      await (
        await fetch("/apps/web/public/songs/mr-brightside/notes.mid")
      ).arrayBuffer(),
    ).charts.expert;
    const engine = new Engine(chart, { difficulty: "expert" });
    const canvas = document.querySelector("canvas");
    const highway = await createHighway({ canvas });
    if (!canvas.getContext("webgl2")) throw Error("Expected WebGL2");
    const peers = [
      { name: "Lia", you: true, score: 1000 },
      { name: "Beto", you: false, score: 2000 },
    ];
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
      stats: engine.liveStats,
      progress: 0,
      countdownRemainingMs: 0,
      loadingElapsedMs: 0,
      offsetLabelMs: null,
      recordedCount: 0,
      scoreboard: peers,
    };
    function measuredDraw() {
      highway.render(frame);
    }
    window.runFrames = (count) => {
      for (let i = 0; i < count; i++) {
        frame.nowMs += 1000 / 60;
        frame.songTimeMs = frame.nowMs;
        frame.progress = frame.nowMs / 225000;
        for (const peer of peers) peer.score++;
        measuredDraw();
      }
    };
    window.runFrames(60);
  });
  const session = await page.context().newCDPSession(page);
  await session.send("HeapProfiler.collectGarbage");
  await session.send("HeapProfiler.startSampling", {
    samplingInterval: 1024,
    includeObjectsCollectedByMinorGC: true,
    includeObjectsCollectedByMajorGC: true,
  });
  const count = 600;
  await page.evaluate((count) => window.runFrames(count), count);
  const { profile } = await session.send("HeapProfiler.stopSampling");
  const groups = {};
  function visit(node, path) {
    const name = node.callFrame.functionName;
    if (path || name === "measuredDraw") {
      path = path ? path + " > " + name : name;
      if (node.selfSize) groups[path] = (groups[path] ?? 0) + node.selfSize;
    }
    for (const child of node.children) visit(child, path);
  }
  visit(profile.head, "");
  console.log(JSON.stringify({ chromium: browser.version(), count, groups }));
} finally {
  await browser.close();
  await server.close();
}
