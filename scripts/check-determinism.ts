import { deepStrictEqual } from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium, firefox, webkit } from "playwright";
import { loadGoldenReplays } from "../tests/golden-sources.ts";
import type { ReplayResult } from "../tests/run-replay.ts";

const root = resolve(import.meta.dir, "..");
const temp = await mkdtemp(join(tmpdir(), "gh-determinism-"));

try {
  const snapshot = join(temp, "bun-results.json");
  const baseline = Bun.spawn(
    [process.execPath, "test", "tests/golden-replays.test.ts"],
    {
      cwd: root,
      env: { ...process.env, GH_DETERMINISM_RESULTS: snapshot },
      stdout: "inherit",
      stderr: "inherit",
    },
  );
  if ((await baseline.exited) !== 0)
    throw new Error("Bun golden replay tests failed");
  const expected: ReplayResult[] = await Bun.file(snapshot).json();

  const [cases, bundle] = await Promise.all([
    loadGoldenReplays(),
    Bun.build({
      entrypoints: [join(root, "tests/browser-replays.ts")],
      target: "browser",
      format: "iife",
    }),
  ]);
  const script = bundle.outputs[0];
  if (!bundle.success || !script)
    throw new Error("Browser replay bundle is missing");
  const content = await script.text();

  let failed = false;
  for (const browserType of [chromium, firefox, webkit]) {
    const name = browserType.name();
    try {
      const browser = await browserType.launch();
      try {
        const page = await browser.newPage();
        // An intercepted localhost page gives Web Crypto a secure context without a server.
        const url = "http://localhost/replays";
        await page.route(url, (route) =>
          route.fulfill({
            contentType: "text/html",
            body: "<!doctype html><title>Golden replays</title>",
          }),
        );
        await page.goto(url);
        await page.addScriptTag({ content });
        const actual = await page.evaluate(
          (fixtures) => window.runBrowserReplays(fixtures),
          cases,
        );
        deepStrictEqual(
          actual.map(({ name }) => name),
          expected.map(({ name }) => name),
        );
        for (const [index, result] of actual.entries()) {
          deepStrictEqual(
            result,
            expected[index],
            `${name} differs on ${result.name}`,
          );
        }
        console.log(
          `${name} ${browser.version()}: ${actual.length} replays match Bun exactly`,
        );
      } finally {
        await browser.close();
      }
    } catch (error) {
      console.error(`${name}:`, error);
      failed = true;
    }
  }
  if (failed) process.exitCode = 1;
} finally {
  await rm(temp, { recursive: true, force: true });
}
