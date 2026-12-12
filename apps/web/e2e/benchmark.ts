import { parseMidiFile } from "@gh/charts";
import { chromium } from "playwright";
import { createServer } from "vite";
import { SONGS } from "../../song-catalog.ts";

const song = SONGS[0];
if (!song) throw new Error("Missing benchmark song");
const midi = await Bun.file(
  new URL(`../public${song.chart}`, import.meta.url),
).arrayBuffer();
const chart = parseMidiFile(midi).charts.expert;
if (!chart) throw new Error("Missing Expert chart");
const duration = 16000;
const events = chart.notes
  .flatMap((note) => {
    const at = note.t + song.offsetMs;
    if (at < 0 || at >= duration) return [];
    const code = `Key${"ASJKL".charAt(note.lane)}`;
    return [
      { at, code, type: "keydown" },
      { at: at + (note.len || 35), code, type: "keyup" },
    ];
  })
  .sort((first, second) => first.at - second.at);

const vite = await createServer({
  root: new URL("../", import.meta.url).pathname,
  server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
  logLevel: "error",
});
try {
  await vite.listen();
  const address = vite.httpServer?.address();
  if (!address || typeof address === "string")
    throw new Error("Missing server address");
  for (const deviceScaleFactor of [1, 2]) {
    const browser = await chromium.launch({
      headless: !Bun.argv.includes("--headed"),
    });
    try {
      const page = await browser.newPage({
        viewport: { width: 1280, height: 720 },
        deviceScaleFactor,
      });
      page.on("pageerror", (error) => console.error(error));
      await page.goto(`http://127.0.0.1:${address.port}/?audio=fake&perf`);
      await page.locator('#difficulties [data-diff="expert"]').click();
      const measurement = page.evaluate(
        ({ events, duration }) => {
          return new Promise<
            ReturnType<NonNullable<typeof window.palcoPerf>["summary"]>
          >((resolve, reject) => {
            const timeout = setTimeout(
              () => reject(new Error("Benchmark timed out")),
              45000,
            );
            let warmup = true;
            window.addEventListener("gh:fake-play", () => {
              if (warmup) {
                warmup = false;
                return;
              }
              for (const { type, code, at } of events) {
                setTimeout(
                  () => window.dispatchEvent(new KeyboardEvent(type, { code })),
                  at,
                );
              }
              setTimeout(() => {
                clearTimeout(timeout);
                if (!window.palcoPerf)
                  return reject(new Error("Missing benchmark probe"));
                resolve(window.palcoPerf.summary());
              }, duration);
            });
          });
        },
        { events, duration },
      );
      await page.locator("#play").click();
      const summary = await measurement;
      console.log(
        JSON.stringify({
          scheduled: events.length / 2,
          ...summary,
          ...(await page.evaluate(() => {
            const canvas =
              document.querySelector<HTMLCanvasElement>("#highway");
            const gl =
              canvas?.dataset.backend === "webgl"
                ? canvas.getContext("webgl2")
                : null;
            const debug = gl?.getExtension("WEBGL_debug_renderer_info");
            if (!canvas) throw new Error("Missing highway canvas");
            return {
              dpr: devicePixelRatio,
              width: canvas.width,
              cssWidth: canvas.clientWidth,
              renderer:
                debug && gl
                  ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)
                  : canvas.dataset.backend,
            };
          })),
        }),
      );
    } finally {
      await browser.close();
    }
  }
} finally {
  await vite.close();
}
