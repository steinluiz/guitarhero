<img src="apps/web/src/ui/icon.svg" width="64" height="64" alt="">

# Rock Hero

A guitar rhythm game for the browser. Hit the notes on five lanes to a YouTube track, play alone or create a room with friends. The catalog includes Mr. Brightside, Scar Tissue and Toxicity.

The site is in English by default. Switch to Portuguese under **Settings → Language**; the choice is saved in the browser.

## Development

The only development tool you need is [Bun](https://bun.sh/) 1.4.5.

```sh
bun install
bun run dev
```

Open http://localhost:5173. The command starts Vite and the Bun server. Vite forwards multiplayer connections to the server.

## Production

```sh
bun install --frozen-lockfile
bun run build
bun apps/server/dist/main.js
```

Open http://localhost:8080. The server serves the site, handles the WebSocket at `/ws` and answers `GET /healthz`. Set the `PORT` variable to change the port.

### Docker

```sh
docker build -t guitarhero .
docker run --rm -p 8080:8080 guitarhero
```

## Controls

| Key | Action |
| --- | --- |
| `↑` / `↓`, `←` / `→`, `Enter` | In the setlist, pick the song, pick the difficulty and play. |
| `A S J K L` or `1 2 3 4 5` | Play the five lanes from left to right. Hold the key on long notes. |
| Space | Activate power when the cyan light reaches the center mark on the edges of the highway. Each completed star phrase is worth 25%. |
| `Esc` | Pause, or resume with a countdown, in Solo. In Multiplayer, confirm leaving. |
| `M`, `−` / `+` | Mute or restore the volume, or turn it down or up. |
| `↑` / `↓` | Raise or lower the offset by 10 ms when it is editable. |
| `PgUp` / `PgDn` | Raise or lower the offset by 250 ms when it is editable. |

The lane, power, volume and mute keys can be changed: open **Controls**, click a key and press the new one. `Esc` cannot be rebound.

If the song keeps loading, click the highway to try starting the video again.

## Charts

In **Song options**, adjust the highway speed and choose the official chart, an imported chart or your own recording. In **Other song**, paste a YouTube link and use those options to import a `.mid`, `.midi` (guitar track), `.chart` (Moonscraper/Clone Hero) or `.json` file exported by the game. With **Record chart**, play along with the video to create the notes. The recording is saved in the browser and can be exported as JSON.

The chart offset lines the notes up with the video. When it is editable, raise the value if the notes arrive before the sound and lower it if they arrive after.

## Multiplayer

In **Multiplayer**, pick a name, create a room for up to eight people and share the invite link or the four-letter code. The host picks the song and the difficulty. Once everyone is ready, the host starts the match. The server computes the official score from each player's inputs and holds a player's seat for up to 60 seconds after a disconnect.

## Calibration and diagnostics

In **Calibrate**, use Space or the tap button to follow the line or the beat of the music. Calibrating with the line estimates the input delay, and calibrating with the music estimates the audio offset. Adjust the visual offset to line the highway up with what you hear and save the settings in the browser.

Open the game with `?dev` to unlock offset adjustment for catalog charts in Solo and load the YouTube clock diagnostics. Select a song and, in the browser console, use `ytClock.start()` to collect samples and `ytClock.stop()` to finish. See the summary in `ytClock.result.summary` or export the JSON with `ytClock.download()`.

### Smoothness and responsiveness

In Vite, open `/?perf`, play and check `window.palcoPerf.summary()` in the console. Reload to reset the collection. `frameMs` measures the interval between callbacks; `renderMs`, the duration of the draw call. `dispatchMs`, `judgmentMs` and `submitMs` measure from the key timestamp to receipt, judgment (hit or empty press) and the end of drawing, respectively. Submitting to the browser does not measure when the image appeared on the monitor.

With Playwright's Chromium installed, run `bun run bench:play` or `bun run bench:play --headed`. The test plays 16 seconds of Mr. Brightside on Expert with a simulated clock and synthetic keys, at 1280 × 720, at DPR 1 and 2. Compare p50, p95 and p99 over several runs and check the reported renderer. To isolate a path in Vite, add `&graphics=software` or `&graphics=gpu` to `/?perf`. The latter prefers WebGL but does not guarantee hardware acceleration.

`bun run test:e2e --screenshots` updates the [interface screenshots](docs/research/ui-screenshots) with the local game and simulated audio.

[Design](DESIGN.md) · [Architecture](docs/architecture.md) · [Contributing](CONTRIBUTING.md)
