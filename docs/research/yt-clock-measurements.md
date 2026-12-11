# YouTube iframe clock measurements

## Capture method

Measured 2026-12-11 on Ubuntu 24.04.5 x86-64 under Playwright 1.66.0, using Bun 1.4.5 as the driver runtime and Vite 6.3.5 on loopback. Each browser context started with fresh storage. The existing app created its visible YouTube IFrame API player with the selected catalog video. The clock driver used the real public API with normal browser security settings.

The dev harness records a tuple of poll type, `performance.now()` (ms from navigation), `getCurrentTime()` (s), `getPlayerState()` and `getPlaybackRate()` on every rAF callback and on an independent 10 ms interval by default. Null getter fields mean the app had no ready player. It also records delivered player events, issued commands with their sample indices, and trusted keydown/keyup timestamps without key identities.

The summary splits at sampled state/rate changes and explicit harness commands. It calculates the following statistics separately for each sampler.

- **Cadence** measures wall milliseconds between successive observations of a changed getter value. The first partly observed interval is excluded. **Step** measures the signed difference in source milliseconds at each change. These characterize what the caller sees. An iframe implementation that extrapolates locally may change its getter more often than it publishes media updates.
- **Error** is `1000 × (source − firstSource) − rate × (wall − firstWall)`. Its endpoint gives accumulated drift. An ordinary least-squares fit against elapsed wall time gives drift in ms/min. **Jitter** reports the distribution of absolute residuals after removing that fit. Percentiles use nearest rank. Short segments or segments containing delayed seek acknowledgements need inspection before tuning a filter.
- **Transitions** retain first/last source and wall times even while paused, buffering or unready. Match command indices with raw samples and player events to inspect time-to-state-change, a seek jump or resumed motion. The initial reference is the first source sample. Acoustic output latency requires separate device calibration.
- **Keyboard timer granularity** uses the histogram of successive trusted event timestamps rounded to 0.1 ms, including zero deltas. The driver sends 64 press/release pairs with varying delays. Automation characterizes the timers exposed to browser input handlers.

## Playback attempts

The timer issued `mute()` and `playVideo()` after the player was ready, with user activation false in every saved run. After seven seconds without progressing playback, Playwright retried from an actual click and waited another five seconds. The API script, widget script and embed document all returned HTTP 200. Every capture received IFrame API error **150**. The first two songs displayed “This video is unavailable / Watch on YouTube” in English or German. The game displayed its pt-BR embedding-permission error.

Headless runs used Mr. Brightside (`gGdGFtwCNBE`). Headed runs under Xvfb used Scar Tissue (`mzJj5-lubeM`). All six reached player ready and reported `(source=0 s, state=−1 UNSTARTED, rate=1)` throughout the ready portion of the capture. None supplied a changed playing sample. The poll counts show coverage of the attempted playback window.

| Browser | Headless polls, rAF / interval | Headed polls, rAF / interval | Playing cadence / step / jitter / drift | Raw captures |
|---|---:|---:|---|---|
| Chromium 160.0.8195.19 | 779 / 1,217 | 760 / 1,288 | Unavailable | [Headless](data/yt-chromium-headless.json) · [Headed](data/yt-chromium-headed.json) |
| Firefox 162.0 | 825 / 1,256 | 818 / 1,293 | Unavailable | [Headless](data/yt-firefox-headless.json) · [Headed](data/yt-firefox-headed.json) |
| WebKit 27.2 | 696 / 978 | 739 / 1,003 | Unavailable | [Headless](data/yt-webkit-headless.json) · [Headed](data/yt-webkit-headed.json) |

Two additional Chromium trials produced more specific messages.

- **Toxicity** (`iywaBOMvYLI`), the third bundled song, reported that its uploader had made the video unavailable in this country. Its ready tuple also stayed at zero, UNSTARTED, 1×. [Raw capture](data/toxicity/yt-chromium-headless.json)
- **YouTube's IFrame API example** (`M7lc1UVf-VE`), entered through the existing custom-song setting, displayed a sign-in challenge to confirm the viewer was human. The getter went from CUED to BUFFERING, spent about 1.05 s there with source time fixed at zero, then returned to UNSTARTED with error 150. It never entered PLAYING. This establishes that error 150 alone does not distinguish the displayed causes on this host. [Raw capture](data/api-example/yt-chromium-headless.json)

The driver issues pause, seek to 35 s and resume only after seeing PLAYING and an advancing source. No run reached that condition, so pause drift, seek acknowledgement latency and recovery from buffering remain unmeasured.

## Keyboard timestamp results

Each saved run contains 128 trusted events and 127 successive deltas. Chromium's default headless capture had 117 deltas with fractional milliseconds. Firefox and WebKit's default headless captures had 127 whole-millisecond deltas each. With Firefox `privacy.resistFingerprinting=true`, standalone Shift did not reach a top-level key listener in a preliminary check. Repeating with the unbound B key yielded the following distribution, consistent with a 16.67 ms timer quantum. For a calibration UI, count repeated zero deltas and concentration of positive deltas on integer multiples of the candidate quantum. The varied press/release spacing matters when distinguishing timer precision from the player's tapping tempo. [Firefox RFP capture](data/yt-firefox-rfp.json)

| Delta bin (ms, rounded to 0.1) | 0.0 | 16.7 | 33.3 | 50.0 | 66.7 | 116.7 | 133.3 | 250.0 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Count | 48 | 52 | 15 | 7 | 2 | 1 | 1 | 1 |

## SongClock constants

Use **50 ms damping half-life** and **33.33 ms snap threshold** as provisional migration defaults from §2.3. Apply the time-based gain `1 − 2^(−Δt / 50 ms)` to each fresh, changed PLAYING sample. All catalog runs returned an unchanged zero through the failed start, and the control stayed at zero while buffering. Feeding these readings into the playing filter would pull an extrapolated anchor toward a stopped source.

There are zero usable playing segments from which to fit either numeric constant. Keep the §2.3 starting values configurable. To tune them on a browser that can play the track, capture continuous 1× playback plus labelled pauses and seeks, then replay the fresh samples through candidate filters. Compare steady-state residuals and unintended snap counts against reacquisition time after the labelled transitions. Neither browser key-event quantization nor Canvas frame intervals establish YouTube source jitter. [Architecture decision, §2.3 and §4](stack-and-architecture.md)

## Repeating a capture

Open the Solo menu with `?dev`, select a song and keep the tab visible. Use DevTools to start capture even if the player is still loading. Once `ytClock.ready` is true, the controls act on the game's existing player. Use them during confirmed song playback and leave any ads to run normally.

```js
ytClock.start({ durationMs: 60000, intervalMs: 10 })
ytClock.playMuted()
// During the run, press/release keys at irregular intervals.
ytClock.pause()
ytClock.seek(35)
ytClock.playMuted()
```

After the configured duration, inspect `ytClock.result.summary`. Call `ytClock.download()` to save the complete JSON, or `ytClock.stop()` to finish early. Only `start()` arms callbacks and listeners. Without the `dev` query parameter the app does not import the harness.

For automated runs, start the Phase 0 Vite server on port 5187. Run the driver from a separate shell.

```sh
bench_dir=$(mktemp -d)
npm install --prefix "$bench_dir" playwright@1.66.0
export PLAYWRIGHT_BROWSERS_PATH="$bench_dir/browsers"
"$bench_dir/node_modules/.bin/playwright" install chromium firefox webkit
cp docs/research/scripts/yt-baseline.mjs "$bench_dir/"
mkdir "$bench_dir/results"
~/.bun/bin/bun "$bench_dir/yt-baseline.mjs" http://127.0.0.1:5187 "$bench_dir/results" chromium headless
xvfb-run -a ~/.bun/bin/bun "$bench_dir/yt-baseline.mjs" http://127.0.0.1:5187 "$bench_dir/results" firefox headed scar-tissue
~/.bun/bin/bun "$bench_dir/yt-baseline.mjs" http://127.0.0.1:5187 "$bench_dir/results" firefox rfp
```

The automated JSON files compact samples in acquisition order. Cumulatively sum `wallDeltaUs` and divide by 1,000 to recover the wall timestamps in ms (rounded to the nearest µs). Indices in `rafIndices` identify rAF polls, and the rest are interval polls. Each `valueChanges` row supplies `[firstIndex, sourceSeconds, state, rate]` through the next change. Player events, command indices, raw key timestamps and the original summaries are preserved. [Playwright driver](scripts/yt-baseline.mjs)
