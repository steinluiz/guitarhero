import { afterAll, expect, test } from "bun:test";
import { loadGoldenReplays } from "./golden-sources.ts";
import { type ReplayResult, runReplay } from "./run-replay.ts";

const cases = await loadGoldenReplays();
const bunResults: ReplayResult[] = [];

for (const fixture of cases) {
  test(`golden replay: ${fixture.name}`, () => {
    const result = runReplay(fixture);
    const { expected } = fixture;
    expect({ ...result.stats, phrases: result.phrases }).toMatchObject(
      expected,
    );
    expect(result.phrases).toEqual(expected.phrases);
    expect(runReplay(fixture, 1000 / 60)).toEqual(result);
    expect(runReplay(fixture, 1000 / 144)).toEqual(result);
    bunResults.push(result);
  });
}

afterAll(async () => {
  const output = Bun.env.GH_DETERMINISM_RESULTS;
  if (output && bunResults.length === cases.length) {
    await Bun.write(output, JSON.stringify(bunResults));
  }
});
