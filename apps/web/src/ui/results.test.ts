import { expect, test } from "bun:test";
import { ui } from "../i18n/pt-BR.ts";
import { rankingDetail } from "./results.tsx";

test("provisional ranking distinguishes finished peers from peers still playing", () => {
  const live = {
    id: "peer",
    name: "Beto",
    score: 100,
    combo: 1,
    accuracy: 1,
    finished: false,
    quit: false,
  };
  expect(rankingDetail(false, live, null)).toBe(ui.playing);
  expect(rankingDetail(true, live, null)).toBe("✓");
  expect(rankingDetail(false, { ...live, finished: true }, null)).toBe("✓");
  expect(rankingDetail(true, { ...live, quit: true }, null)).toBe(ui.left);
});
