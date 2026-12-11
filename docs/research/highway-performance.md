# Highway frame pacing on the baseline VPS

## Full Mr. Brightside expert run

| Metric | Canvas DPR 1 | Pixi DPR 1 | Canvas DPR 2 | Pixi DPR 2 |
|---|---:|---:|---:|---:|
| Playing intervals | 10,443 | 3,279 | 8,031 | 1,167 |
| Sum of intervals (s) | 223.237 | 223.182 | 223.241 | 223.009 |
| Mean (ms) | 21.38 | 68.06 | 27.80 | 191.10 |
| Median (ms) | 16.9 | 47.5 | 20.5 | 152.7 |
| p95 (ms) | 44.3 | 170.1 | 56.4 | 405.8 |
| p99 (ms) | 102.3 | 345.6 | 113.2 | 657.6 |
| Maximum (ms) | 604.7 | 1011.2 | 726.5 | 1028.6 |
| Intervals > 16.7 ms | 5,654 (54.14%) | 3,279 (100.00%) | 6,808 (84.77%) | 1,167 (100.00%) |
| Intervals > 25 ms | 1,527 (14.62%) | 3,267 (99.63%) | 2,649 (32.98%) | 1,167 (100.00%) |
| Notes hit / missed | 1,033 / 31 | 906 / 158 | 1,029 / 35 | 668 / 396 |
| Main-thread minor / major GC | 291 / 31 | 34 / 2 | 216 / 23 | 19 / 2 |
| GC slices > 16.7 ms | 11 | 2 | 8 | 2 |
| GC p95 / max (ms) | 12.44 / 182.51 | 95.13 / 180.76 | 10.94 / 80.45 | 17.84 / 29.81 |

The software-rendered Pixi runs missed the 16.7 ms target on every measured interval. Both runs had fewer GC slices over 16.7 ms than Canvas, although Pixi also delivered fewer frames and triggered fewer successful-hit effects. Two GC slices in each Pixi run exceeded the frame budget. This test does not establish a GC-free or steady 60 Hz render path.

As a diagnostic after the full songs, Chromium ran the same canvas with only a changing WebGL clear color for 4.8 s per DPR, discarding the first 0.8 s. The mean interval was 19.79 ms at DPR 1 and 53.47 ms at DPR 2. A callback with no draw averaged 17.69 ms and 16.81 ms respectively. Software presentation has a measurable cost even before drawing the highway. The full scene adds further cost. Hardware GPU performance remains unmeasured.

## Method

The baseline and the new runs used Playwright 1.66.0 and headless-shell Chromium 160.0.8195.19 on the same six-vCPU AMD EPYC KVM host running Ubuntu 24.04.5, Linux 6.8.0-147-generic. There was no GPU under `/dev/dri`. Chromium reported ANGLE using the Vulkan SwiftShader software device. Each DPR ran in a fresh browser, with default graphics flags, a 1,280 × 720 viewport and an 850 × 686 CSS-pixel canvas. The backing buffer was 850 × 686 or 1,700 × 1,372. The two measured runs were sequential.

The Vite demo parsed the bundled MIDI with `@gh/charts`. A 1× wall clock simulated video playback through countdown, the −1,336 ms offset, the 1,200 ms lookahead and the 2,500 ms end grace. The original test used a stub YouTube player inside the legacy app. The demo drives the renderer directly, without video, audio decode, the server, or React. Each frame dispatches DOM key events for notes due at the sampled song time, releases held notes and activates available power. Engine events feed the normal highway effects. Inputs that arrive outside the window miss. The chart ends at 222.106 s and all 1,064 notes must be judged.

Both drivers read `performance.now()` immediately before the autoplay input and draw work, round to tenths of a millisecond and record differences between successive playing frames. This captures scheduling and inter-frame stalls. CDP used `devtools.timeline,v8,blink.user_timing` and the same marker, thread, complete-duration GC slice and trace-loss filters. Percentiles use nearest rank. GC counts include the page's engine, driver and Pixi internals. Timing samples measure delivered frame callbacks, not the CPU duration of a renderer invocation. A single shared-host run per DPR cannot establish hardware-accelerated browser performance.

## Reproduction

From the repository root, start the demo in one terminal.

```sh
bun install --frozen-lockfile
bun run --filter @gh/highway demo --host 127.0.0.1 --port 5328 --strictPort
```

With the matching Playwright Chromium installed, run the driver in another terminal. Allow about eight minutes for both real-time songs.

```sh
bun --bun playwright install chromium
bun docs/research/scripts/highway-benchmark.mjs http://127.0.0.1:5328 docs/research/data
```

[Original methodology](baseline-performance.md) · [Pixi driver](scripts/highway-benchmark.mjs) · [DPR 1 samples and GC slices](data/pixi-dpr1.json) · [DPR 2 samples and GC slices](data/pixi-dpr2.json)

## Matched captures

Capture the legacy and Pixi canvases at DPR 1 with the same chart, time, dimensions and scoreboard fixtures. The star frame is at 79.280 s. The only authored chords in this difficulty are at the end of the song, so a second playing frame at 217.550 s shows their sustain geometry.

| State | Legacy Canvas | Pixi WebGL |
|---|---|---|
| Idle | [Canvas](highway-screenshots/canvas-idle.png) | [Pixi](highway-screenshots/pixi-idle.png) |
| Playing · star phrase | [Canvas](highway-screenshots/canvas-playing-stars.png) | [Pixi](highway-screenshots/pixi-playing-stars.png) |
| Playing · chord sustains | [Canvas](highway-screenshots/canvas-playing-chord-sustains.png) | [Pixi](highway-screenshots/pixi-playing-chord-sustains.png) |
| Countdown | [Canvas](highway-screenshots/canvas-countdown.png) | [Pixi](highway-screenshots/pixi-countdown.png) |
| Record | [Canvas](highway-screenshots/canvas-record.png) | [Pixi](highway-screenshots/pixi-record.png) |
| Scoreboard | [Canvas](highway-screenshots/canvas-scoreboard.png) | [Pixi](highway-screenshots/pixi-scoreboard.png) |


The projection, panel placement, note timing, and lane colors align in the captures. Bitmap glyphs change the text edges and baselines slightly. Additive halo sprites, approximate power-rail bloom, and independently randomized sparks give different glow profiles and particle positions. The paused frame sits under the runtime's pause overlay.

Run the legacy Vite entry on a separate port, then capture the images.

```sh
bun --bun vite --host 127.0.0.1 --port 5329 --strictPort
bun docs/research/scripts/highway-screenshots.mjs http://127.0.0.1:5329 http://127.0.0.1:5328 docs/research/highway-screenshots
```
