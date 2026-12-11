import { chartId } from "@gh/charts";
import { parseReplay, serializeReplay } from "@gh/engine";
import { type ReplayCase, runReplay } from "./run-replay.ts";

export async function runBrowserReplays(cases: readonly ReplayCase[]) {
  return Promise.all(
    cases.map(async (fixture) => {
      const replay = parseReplay(serializeReplay(fixture.replay));
      if ((await chartId(fixture.chart)) !== replay.chartId)
        throw new Error(`Chart ID differs for ${fixture.name}`);
      return runReplay({ ...fixture, replay }, 1000 / 60);
    }),
  );
}

declare global {
  interface Window {
    runBrowserReplays: typeof runBrowserReplays;
  }
}

window.runBrowserReplays = runBrowserReplays;
