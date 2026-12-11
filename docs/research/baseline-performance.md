# Canvas 2D full-song baseline

Measured 2026-12-11 on the pre-migration Solo game at `d356269`. Both runs used real time, the same chart and input strategy, and a 1,280 × 720 CSS-pixel viewport. DPR changes the Canvas backing-store size. Each run starts in a fresh Chromium process.

## Method

- Playwright 1.66.0 launched Chromium headless shell 160.0.8195.19 on Ubuntu 24.04.5, Linux 6.8.0-147-generic x86-64, a KVM VPS with 6 AMD EPYC vCPUs and 11 GiB RAM. No GPU device was exposed under `/dev/dri`. The browser used its default headless graphics settings. The clock trials and the two render runs were scheduled separately.
- Vite 6.3.5 served the original revision on loopback. The page loaded without `?dev`. Playwright selected Expert in the menu and clicked Play. The default song was Mr. Brightside, with 1,064 notes, a −1,336 ms chart offset, a 1.2 s highway lookahead and a last sustain ending at 222.106 s chart time. The game applied its normal warmup, countdown and song-end condition.
- The driver fulfilled only the YouTube bootstrap script with a local player stub advancing at 1× wall time. This isolates the renderer, clock filter, note judging, effects and HUD from network stalls, ads and decode. The player stub was used only for these two Canvas runs. Real-iframe tests are in [the clock report](yt-clock-measurements.md).
- At each playing draw the driver sent keydown/up events for notes due at the game's actual song time, released sustains and activated available star power. Missed input windows counted as misses. The original drawing and update routines ran on every game frame. Random particles used the game's normal RNG.
- The primary sample is the elapsed time between successive entries to `Game.draw` in the playing phase. The driver read `performance.now()` before injecting input or calling the original draw, rounded each timestamp to 0.1 ms, then differenced the readings. This includes scheduling, input work and inter-frame stalls. GPU presentation and CPU time inside individual draws were outside this measurement. Countdown, menus and the interval to the results overlay are excluded.
- CDP tracing used `devtools.timeline,v8,blink.user_timing`. The driver retained complete-duration `MinorGC` and `MajorGC` slices on the page renderer's main thread whose start fell between the first playing draw and `Game.finish`. It checked for both marks and trace data loss, and saved each qualifying event's start and duration. Counts cover these slices only, excluding concurrent worker GC and unlabelled incremental work.

## Full-song measurements

| Metric | DPR 1 | DPR 2 |
|---|---:|---:|
| Canvas CSS pixels | 850 × 686 | 850 × 686 |
| Canvas backing pixels | 850 × 686 | 1,700 × 1,372 |
| Playing intervals | 10,443 | 8,031 |
| Sum of intervals | 223.237 s | 223.241 s |
| Mean interval | 21.38 ms | 27.80 ms |
| Median | 16.9 ms | 20.5 ms |
| p95 | 44.3 ms | 56.4 ms |
| p99 | 102.3 ms | 113.2 ms |
| Max | 604.7 ms | 726.5 ms |
| Intervals > 16.7 ms | 5,654 (54.14%) | 6,808 (84.77%) |
| Intervals > 25 ms | 1,527 (14.62%) | 2,649 (32.98%) |
| Notes hit / missed | 1,033 / 31 | 1,029 / 35 |
| Minor / major main-thread GC slices | 291 / 31 | 216 / 23 |
| GC slices > 16.7 ms | 11 | 8 |
| GC slice p95 / max | 12.44 / 182.51 ms | 10.94 / 80.45 ms |

At DPR 2 the mean draw interval increased by 6.42 ms. About one in three intervals exceeded 25 ms, compared with one in seven at DPR 1. The 25 ms count is included because a callback on a nominal 60 Hz display can cross the strict 16.7 ms boundary through small scheduling variations. The long tail also affects the workload itself, since frames that arrive outside the hit window can miss a note and its effects. These are single full-song runs on a shared headless VPS. Compare future renderers under the same conditions before generalizing to desktop or mobile GPUs.

## Reproduction and data format

Start the original game with `npm install && npm run dev -- --host 127.0.0.1 --port 5187`. Run the following from the repository root in another shell. The driver also works on the Phase 0 branch using the URL without `?dev`. On minimal Linux hosts, Playwright's `install-deps` command supplies the browser system libraries.

```sh
bench_dir=$(mktemp -d)
npm install --prefix "$bench_dir" playwright@1.66.0
export PLAYWRIGHT_BROWSERS_PATH="$bench_dir/browsers"
"$bench_dir/node_modules/.bin/playwright" install chromium
cp docs/research/scripts/canvas-baseline.mjs "$bench_dir/"
mkdir "$bench_dir/results"
~/.bun/bin/bun "$bench_dir/canvas-baseline.mjs" http://127.0.0.1:5187 "$bench_dir/results"
```

Each JSON file contains `frames` in tenths of a millisecond and one `gc` row per trace slice as `[type, startMicrosecondsSinceFirstPlayingDraw, durationMicroseconds]`. To reproduce the p95, sort `frames`, take rank `ceil(0.95 × N)` (1-based), and divide by ten. The 16.7 ms count uses the strict integer predicate `ticks > 167`. The two JSON extracts retain the frame intervals and qualifying GC events from the measurement window. [DPR 1 data](data/canvas-dpr1.json) · [DPR 2 data](data/canvas-dpr2.json) · [Playwright driver](scripts/canvas-baseline.mjs)
