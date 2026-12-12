// Run against the highway demo. Exercise actual Pixi initialization and draw calls.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const browser = await chromium.launch();
try {
  for (const failure of [
    "gpu-unavailable",
    "target-gpu-denied",
    "all-unavailable",
  ]) {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 720 },
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    // Cover negative capability probes and a successful probe followed by
    // failure to create a context on the requested gameplay canvas.
    await page.addInitScript((failure) => {
      Object.defineProperty(navigator, "gpu", { value: undefined });
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
        if (failure === "all-unavailable") return null;
        if (
          kind !== "2d" &&
          (failure === "gpu-unavailable" || this.id === "highway")
        )
          return null;
        return get.call(this, kind, ...args);
      };
    }, failure);
    await page.goto(process.argv[2]);
    if (failure === "all-unavailable") {
      await page.getByRole("alert").waitFor();
      assert.match(
        await page.getByRole("alert").innerText(),
        /Your browser couldn't start the guitar highway/,
      );
    } else {
      await page.waitForFunction(() => window.highwayDemo);
      const pixels = await page.evaluate(() => {
        const canvas = document.querySelector("#highway"),
          ctx = canvas.getContext("2d");
        const snapshot = () =>
          ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        window.highwayDemo.show("idle", 0);
        const idle = snapshot();
        window.highwayDemo.show("playing", 217550);
        const playing = snapshot();
        // Sample the highway interior above the buttons, including its chord tails.
        let different = 0;
        for (let y = 100; y < 540; y++)
          for (let x = 235; x < 615; x++) {
            const i = (y * canvas.width + x) * 4;
            if (Math.abs(idle[i] - playing[i]) > 25) different++;
          }
        return {
          different,
          trackAlpha: idle[(450 * canvas.width + 425) * 4 + 3],
        };
      });
      assert.ok(
        pixels.trackAlpha > 180 && pixels.different > 1000,
        JSON.stringify(pixels),
      );
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log(
    "Canvas fallback drew the track and chord frame. Unsupported initialization displayed the typed error.",
  );
} finally {
  await browser.close();
}
