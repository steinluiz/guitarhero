import { mkdir } from "node:fs/promises";
import { parseChartFile, parseJsonChart, parseMidiFile } from "../src/chart.js";
import { Game } from "../src/game.js";
import { SONGS } from "../src/songs.js";

const fixtures = new URL("../tests/fixtures/", import.meta.url);
const output = new URL("legacy/", fixtures);
await mkdir(output, { recursive: true });

const writeFixture = (name, value, indent) =>
  Bun.write(
    new URL(`${name}.json`, output),
    `${JSON.stringify(value, null, indent)}\n`,
  );

const charts = {
  moonscraper: parseChartFile(
    await Bun.file(new URL("sample.chart", fixtures)).text(),
  ),
  recorded: parseJsonChart(
    await Bun.file(new URL("sample.json", fixtures)).text(),
  ),
};
for (const song of SONGS) {
  const midi = Bun.file(new URL(`../public${song.chart}`, import.meta.url));
  charts[song.id] = parseMidiFile(await midi.arrayBuffer());
}
for (const [name, chart] of Object.entries(charts))
  await writeFixture(name, chart);

class HeadlessGame extends Game {
  drawIdle() {}
  hitEffect() {}
  spawnSparks() {}
}

globalThis.window = { addEventListener() {} };
globalThis.requestAnimationFrame = () => 0;

const canvas = {
  getContext: () => ({ setTransform() {} }),
  getBoundingClientRect: () => ({ width: 1, height: 1 }),
  addEventListener() {},
};
const player = { mute() {}, seekTo() {}, playVideo() {} };
const keys = ["KeyA", "KeyS", "KeyJ", "KeyK", "KeyL"];

function tap(t, lane) {
  return [
    { t, lane, kind: "down" },
    { t, lane, kind: "up" },
  ];
}

function runLegacy(chart, difficulty, inputs, end) {
  const game = new HeadlessGame(canvas, player);
  game.start({ mode: "play", chart, difficulty, offsetMs: 0, speed: 1 });
  game.waiting = false;
  let clock = -3000;
  let powerActivations = 0;

  // Invoke the old update with its real-frame dt. 62.5 ms is below the 100 ms cap
  // and represents an exact fraction of a second for power-related fixtures.
  function advance(target) {
    while (clock < target) {
      const next = Math.min(clock + 62.5, target);
      game.songTime = next / 1000;
      game.update((next - clock) / 1000);
      clock = next;
    }
  }

  for (const input of inputs) {
    advance(input.frameT ?? input.t);
    const code = input.kind === "power" ? "Space" : keys[input.lane];
    const event = { code, preventDefault() {} };
    const wasActive = game.powerActive;
    if (input.kind === "up") game.onKeyUp(event);
    else game.onKeyDown(event);
    if (!wasActive && game.powerActive) powerActivations++;
  }
  advance(end);
  return {
    score: Math.round(game.score),
    combo: game.combo,
    maxCombo: game.maxCombo,
    hits: game.counts.hit,
    misses: game.counts.miss,
    accuracy: game.accuracy(),
    phrases: game.phrases.map(({ total, hit, failed }) => ({
      total,
      hit,
      failed,
    })),
    power: game.power,
    powerActive: game.powerActive,
    powerActivations,
  };
}

const replays = [];
function add(name, key, difficulty, inputs, end) {
  const chart = charts[key].charts[difficulty];
  replays.push({
    name,
    chart: key,
    difficulty,
    inputs,
    end,
    legacy: runLegacy(chart, difficulty, inputs, end),
  });
}

for (const { id } of SONGS) {
  for (const [difficulty, chart] of Object.entries(charts[id].charts)) {
    const inputs = chart.notes
      .slice(0, 48)
      .flatMap(({ t, lane }) => tap(t * 1000, lane));
    const end =
      Math.max(...chart.notes.map(({ t, len }) => (t + len) * 1000)) + 2500;
    add(`${id} ${difficulty}`, id, difficulty, inputs, end);
  }
}

const authored = [
  ...tap(125, 0),
  ...tap(125, 2),
  ...tap(375, 1),
  ...tap(625, 3),
  { t: 875, lane: 4, kind: "down" },
  { t: 1000, lane: 4, kind: "up" },
  ...tap(1125, 1),
  { t: 1500, kind: "power" },
  ...tap(1525, 0),
  ...tap(1525, 3),
];
add(
  "authored phrases, chord, sustain release and active power",
  "moonscraper",
  "expert",
  authored,
  3500,
);
add(
  "power drains after eight seconds from half a meter",
  "moonscraper",
  "expert",
  authored,
  10000,
);

const generated = charts.recorded.charts.easy.notes;
add(
  "generated phrase complete and chord grouping",
  "recorded",
  "easy",
  generated.flatMap(({ t, lane }) => tap(t * 1000, lane)),
  10000,
);
add(
  "generated phrase fails when one chord lane is missed",
  "recorded",
  "easy",
  generated
    .filter(({ t, lane }) => t !== 5 || lane !== 4)
    .flatMap(({ t, lane }) => tap(t * 1000, lane)),
  10000,
);
add(
  "legacy last frame grants an out-of-window hit",
  "recorded",
  "expert",
  [
    { t: 1121, frameT: 1110, lane: 0, kind: "down" },
    { t: 1130, lane: 0, kind: "up" },
  ],
  3000,
);
add(
  "legacy last sustain frame drops the partial tail",
  "recorded",
  "expert",
  [
    { t: 1000, lane: 0, kind: "down" },
    { t: 2030, lane: 0, kind: "up" },
  ],
  3000,
);

await writeFixture("replays", replays, 2);
console.log(
  `Captured ${Object.keys(charts).length} chart sources and ${replays.length} legacy replays.`,
);
