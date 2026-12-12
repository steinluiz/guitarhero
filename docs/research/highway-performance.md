# Highway rendering on the baseline VPS

## Palco: real-time input and frame pacing

Run `bun run bench:play` for a 16-second slice of Mr. Brightside Expert in headless Chromium at 1280 × 720, with a simulated media clock and real-time DOM key timers. Use `--headed` on a desktop and check the reported renderer. The current [UI captures](ui-screenshots) come from `bun run test:e2e --screenshots`, not the historical comparison fixtures below.

On this shared host, the instrumented `dd31771` baseline used WebGL on SwiftShader. Median frame intervals were 115.1 ms at DPR 1 and 350.1 ms at DPR 2. That run used an 850 CSS-pixel wide stage and scheduled 60 presses, leaving the last half-second empty. The new software path uses Canvas, a 981 CSS-pixel wide stage and a 1× backing store at both display densities. The final harness schedules the entire slice, including two more notes in that last half-second. These are whole-game observations, not an isolated renderer comparison.

| Display DPR | Hits / scheduled | Frame interval p50 / p95 / p99 (ms) | Press to judgment p50 / p95 (ms) | Press to render submission p50 / p95 (ms) |
|---|---|---|---|---|
| 1 | 62 / 62 | 17.0 / 45.9 / 106.7 | 7.9 / 31.0 | 9.5 / 41.8 |
| 2 | 62 / 62 | 16.8 / 38.5 / 92.0 | 6.9 / 36.0 | 9.4 / 45.7 |

Each row is one run. Long frames remain, and the p95 target in [DESIGN.md](../../DESIGN.md) is not demonstrated here. Synthetic timestamps start when the timer creates each event, so they exclude timer delay before dispatch. Judgment includes both hits and empty presses; the hit count is separate. Submission stops when the render call returns, not when pixels appear. These measurements do not cover a physical keyboard, hardware GPU or live YouTube playback.

The following sections document earlier implementations and benchmark setups. For the current backend order and frame budget see [architecture](../architecture.md).

## Deterministic main-thread cost

Each row covers the same 6,740 playing calls from 0 to 224,633⅓ ms of the bundled Mr. Brightside expert chart. All six runs hit all 1,064 notes. The measured viewport was 1,280 × 720, with an 850 × 686 CSS-pixel highway. Each row used a fresh Chromium 160.0.8195.19 headless shell on the same six-vCPU VPS. The two Pixi runs used WebGL on ANGLE/SwiftShader.

| Renderer / context | DPR | Mean ms | p95 ms | p99 ms | Estimated JS B/call | Minor GC | Major GC |
|---|---:|---:|---:|---:|---:|---:|---:|
| Legacy `Game.draw`, default | 1 | 0.821 | 1.345 | 3.005 | 16,313 | 93 | 13 |
| Pixi `highway.render`, WebGL | 1 | 1.247 | 3.115 | 11.925 | 1,186 | 23 | 0 |
| Legacy `Game.draw`, frequent reads | 1 | 0.915 | 1.565 | 3.815 | 16,454 | 91 | 13 |
| Legacy `Game.draw`, default | 2 | 0.991 | 1.745 | 5.215 | 16,564 | 137 | 21 |
| Pixi `highway.render`, WebGL | 2 | 1.939 | 4.365 | 22.600 | 1,224 | 23 | 0 |
| Legacy `Game.draw`, frequent reads | 2 | 0.997 | 1.705 | 5.435 | 16,131 | 133 | 21 |

Compared with default Canvas, Pixi sampled about 93% fewer JS bytes per draw at both DPRs. Pixi took longer to submit the frame on this host. Its mean was 1.247 versus 0.821 ms at DPR 1 and 1.939 versus 0.991 ms at DPR 2. At DPR 2 its p99 crossed a 16.7 ms frame budget even before the explicit raster drain.

The driver parses the MIDI once per page, converts its milliseconds to seconds for the legacy game, and steps song time by `i × 1000 / 30`. Both implementations receive due notes and sustain releases at the same steps, use a 1,200 ms lookahead and activate power when eligible. Each replay uses a seeded RNG for its own effects. Setup, input, engine updates, `pushEvents`, and legacy effect simulation run outside the timed call. Pixi advances its own visual effects inside `render`. The CPU benchmark page declares no webfonts, so both renderers use the same local font fallback.

After 32 warm-up calls and a forced collection, the driver brackets each synchronous `Game.draw(now)` or `highway.render(frame)` invocation with a cross-origin-isolated `performance.now()`. It records the sample before draining raster work. For WebGL it reads one pixel after each call. For Canvas it downsamples to a separate one-pixel canvas and reads that copy, preserving the original context policy. No rAF pacing, video, presentation wait or explicit GPU fence is inside the timer. These are elapsed main-thread call durations, including synchronous browser work, GC interruptions and scheduling noise. Canvas can draw synchronously or defer raster, depending on Chromium’s backing mode. The production context uses `getContext('2d')` with defaults. The additional legacy rows request `willReadFrequently: true` before constructing `Game`.

CDP `HeapProfiler.startSampling` uses a 16 KiB sampling interval and includes objects collected by both minor and major GC. Allocation estimates sum sampled `selfSize` under the `measuredDraw` caller and divide by the number of calls. Native graphics buffers and texture storage are outside the JS heap. The GC columns count completed `MinorGC` and `MajorGC` trace slices on the page main thread between song markers, including simulation, synchronization and driver work. The initial forced GC is outside those markers. Timing and allocation sampling run together. Percentiles use nearest rank. Each row is a single shared-host run. Other browser jobs were active during parts of the replay, which limits comparisons of tail latencies.

The normal and powered track textures are rebuilt only when CSS size or effective DPR changes. A power transition selects an existing texture. There are no per-frame rail paths or Graphics clears. At 1,700 × 1,372 the two RGBA images hold about 17.8 MiB of pixels before backend copies. The score, combo and record counters change pooled sprite frames from a small numeric atlas. Other HUD labels update their text only when the displayed value changes.

An initial DPR 1 pass after the track and font changes averaged 1.297 ms per call and sampled 2,115 B per call. The heap profile showed allocation in the visual-effects update, particle upload and instruction rebuilding. The final implementation uploads only living sparks from the 400-slot pool, marks only visible sustain meshes dirty, and gives the HUD its own render group so note and effect visibility changes can reuse the HUD’s draw list. At DPR 1 these changes reduced the allocation estimate to 1,186 B per call and the GC count from 31 minor / 0 major to 23 / 0. The mean changed from 1.297 to 1.247 ms, while p99 increased from 9.460 to 11.925 ms.

### Antialiasing cost

A separate A/B replay used the first 300 positions (26 hits) with the same cached track in both variants. It toggled only Pixi’s framebuffer `antialias` option and verified the WebGL context attribute. The synchronized step includes simulation, draw and the one-pixel readback. The draw column uses the main-thread timer from the full-song test.

| DPR | Cached rails, draw ms | With MSAA, draw ms | Cached rails, synchronized step ms | With MSAA, synchronized step ms |
|---|---:|---:|---:|---:|
| 1 | 2.849 | 1.701 | 108.32 | 133.58 |
| 2 | 3.246 | 1.767 | 232.82 | 240.68 |

MSAA had lower mean submission times in this short run. It increased the mean synchronized step by 25.25 ms at DPR 1 and 7.86 ms at DPR 2 on SwiftShader. The renderer uses the cached antialiased rails because their textures already contain the stroke edge coverage and they avoid that extra framebuffer cost. These single runs include shared-host noise, and the short sequence weights startup more heavily than the full song.

### Reproduce the CPU and allocation runs

Serve revision `e03b57f` in a separate checkout. Both benchmark targets load from this origin because that revision includes both the legacy game and Pixi renderer. The driver writes call times, allocation stacks, GC slices and browser metadata into the supplied directory.

```sh
git worktree add --detach /tmp/guitarhero-highway e03b57f
cd /tmp/guitarhero-highway
bun install --frozen-lockfile
bun --bun vite --host 127.0.0.1 --port 5329 --strictPort
```

In another terminal, use the current checkout to run the full songs and the short antialias comparison sequentially.

```sh
bun install --frozen-lockfile
bun --bun playwright install chromium
bun docs/research/scripts/highway-cpu.mjs http://127.0.0.1:5329 /tmp/highway-cpu
bun docs/research/scripts/highway-cpu.mjs http://127.0.0.1:5329 /tmp/highway-cpu aa
```

### Backend selection

PixiJS 8.23.0 includes `CanvasRenderer`. Its `autoDetectRenderer` probes WebGL and WebGPU, then imports the selected backend and calls its `init`. Passing a one-entry preference array for each attempt lets `createHighway` also recover when the probe succeeds but initialization on the supplied canvas fails. It tries WebGL, WebGPU and Canvas 2D in that order. If all three fail, it rejects with the exported `HighwayUnsupportedError`, preserving the last cause. The demo displays “Seu navegador não conseguiu iniciar a pista de guitarra.” [Pixi 8.23 autoDetectRenderer docs](https://pixijs.download/v8.23.0/docs/rendering.autoDetectRenderer.html) · [CanvasRenderer docs](https://pixijs.download/v8.23.0/docs/rendering.CanvasRenderer.html) · [versioned selection source](https://unpkg.com/pixi.js@8.23.0/lib/rendering/renderers/autoDetectRenderer.mjs)

Pixi’s `MeshPipe` registers only for WebGL and WebGPU. All three backends have a sprite pipe for the cached track. Canvas sustain tails use the four vertices from the same projection as the GPU mesh in a pooled Canvas `RenderContainer`. The browser test renders and checks idle and chord pixels with GPU contexts disabled globally, then repeats with GPU probes permitted but the target canvas denied. A third page blocks all contexts and checks that the demo catches the typed rejection. [Versioned MeshPipe source](https://unpkg.com/pixi.js@8.23.0/lib/scene/mesh/shared/MeshPipe.mjs) · [Fallback test](scripts/highway-fallback.mjs)

With WebGL disabled and otherwise default Chromium flags, this VPS returned no WebGPU adapter and the demo rendered through Canvas. A separate experimental `--enable-unsafe-webgpu` probe selected WebGPU, then lost the software device during rendering. Hardware WebGPU rendering and frame pacing remain unverified.

```sh
# With the highway demo running on port 5328
bun docs/research/scripts/highway-fallback.mjs http://127.0.0.1:5328
```

## Historical real-time frame pacing

These earlier captures describe the original Pixi implementation at `2105265`. Different delivered frame counts changed the workload. Keep them as a record of software presentation behavior on this host.

### Full Mr. Brightside expert run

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

### Frame pacing method

The baseline and the new runs used Playwright 1.66.0 and headless-shell Chromium 160.0.8195.19 on the same six-vCPU AMD EPYC KVM host running Ubuntu 24.04.5, Linux 6.8.0-147-generic. There was no GPU under `/dev/dri`. Chromium reported ANGLE using the Vulkan SwiftShader software device. Each DPR ran in a fresh browser, with default graphics flags, a 1,280 × 720 viewport and an 850 × 686 CSS-pixel canvas. The backing buffer was 850 × 686 or 1,700 × 1,372. The two measured runs were sequential.

The Vite demo parsed the bundled MIDI with `@gh/charts`. A 1× wall clock simulated video playback through countdown, the −1,336 ms offset, the 1,200 ms lookahead and the 2,500 ms end grace. The original test used a stub YouTube player inside the legacy app. The demo drives the renderer directly, without video, audio decode, the server, or React. Each frame dispatches DOM key events for notes due at the sampled song time, releases held notes and activates available power. Engine events feed the normal highway effects. Inputs that arrive outside the window miss. The chart ends at 222.106 s and all 1,064 notes must be judged.

Both drivers read `performance.now()` immediately before the autoplay input and draw work, round to tenths of a millisecond and record differences between successive playing frames. This captures scheduling and inter-frame stalls. CDP used `devtools.timeline,v8,blink.user_timing` and the same marker, thread, complete-duration GC slice and trace-loss filters. Percentiles use nearest rank. GC counts include the page's engine, driver and Pixi internals. Timing samples measure delivered frame callbacks, not the CPU duration of a renderer invocation. A single shared-host run per DPR cannot establish hardware-accelerated browser performance.

### Reproduce the historical runs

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


The track and lane strokes now use Canvas edge coverage baked at the backing resolution. The HUD uses the legacy Inter, system-ui, sans-serif stack with weights 500–800, including weight 700 for the local scoreboard name and 500 for peers. Numeric sprites share glyphs baked at 2× resolution. Both pages request the same Inter faces before capture, with the system font as fallback. Particle trajectories, ring decay and the panel glow still differ between implementations.

Serve the legacy checkout described above on port 5329 and the highway demo on port 5328. Then run the capture script from the current checkout.

```sh
bun docs/research/scripts/highway-screenshots.mjs http://127.0.0.1:5329 http://127.0.0.1:5328 docs/research/highway-screenshots
```

## Multiplayer score allocations

The allocation probe advances the Mr. Brightside expert chart by 1/60 s per draw on a 480 × 320 WebGL2 canvas at DPR 1. Two visible player scores change on every frame. After 60 warm-up draws and an explicit GC, the probe samples 600 further draws in Chromium 160.0.8195.19 with PixiJS 8.23.0. CDP samples the JS heap every 1 KiB and includes collected objects. The table gives sampled bytes below each call stack divided by 600. Nested rows overlap. These are allocation estimates from one run per version, with no GPU-memory or frame-pacing measurement.

| Sampled stack | Pixi Text scoreboard, B/draw | Numeric atlas scoreboard, B/draw |
|---|---:|---:|
| Entire highway draw | 6,938 | 3,793 |
| Pixi GPU text update | 3,150 | 0 |
| Render-group instruction rebuild, including text | 4,581 | 223 |
| Root render-target push, including bind | 325 | 393 |
| Global uniforms at render start, including bind | 267 | 416 |
| Updating an existing batch element | 0 sampled | 93 |

Each scoreboard row reuses its digit and separator sprites. All eight rows share the same 13 px glyph atlas and preserve right alignment and pt-BR grouping. Changes to a player's name or finish status still update the corresponding text label.

The highway reuses the object passed to `renderer.render`. Inside Pixi, `RenderTargetSystem.renderStart` pushes a binding record onto its own stack for each root draw. `GlobalUniformSystem.bind` constructs global uniform data for the current transform. Moving notes and changing digit UVs also dirty batch elements. `Batcher.updateElement` repacks their quad attributes into the existing attribute buffer. The public renderer API exposes these operations as part of drawing the scene. The remaining samples also include projection math, property setters and scene updates in the highway itself.

Run `bun docs/research/scripts/highway-allocations.mjs` from the repository root for the inclusive allocation stacks. The E2E multiplayer replay also checks that changing scores do not rasterize new numeric strings.
