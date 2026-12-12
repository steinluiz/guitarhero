# Architecture

The monorepo uses Bun to run TypeScript, install dependencies, run tests, build the server and serve the application. Vite 8 builds the React 19 application with the React Compiler. TypeScript runs in strict mode, and Biome checks formatting, lint and import restrictions.

## One engine for browser and server

`@gh/engine` holds the chart model, judgment, combos, sustains, power and the replay format. A `Chart` gathers notes, beats, power phrases, the tempo map and sections. Each note has `t`, `lane` (0 to 4) and `len`, with the time fields in milliseconds.

`Engine.queue(input)` takes `down`, `up` and `power` events in song time. `Engine.update(t)` advances the state and emits events for hits, misses, presses without a note, phrase changes and power changes. The hit window includes the ±120 ms bounds. `Engine.processUpTo(t, inputs)` restarts the simulation, replays the log up to `t` and leaves future events in the queue. The replay stores the format and engine versions, the chart ID, the parameters and the commands.

Rendering reads `engine.liveStats`, a read-only view the engine reuses. `engine.stats` returns an independent snapshot that can be kept in results, test replays and React snapshots. Engine 3.0.0 raises the multiplier every 15 notes of combo instead of 10 (2x at 15, 3x at 30, 4x at 45). An empty press also fails a star phrase in progress (or one whose first note is already in the hit window), and a phrase whose first note arrives while power is active turns into normal notes that charge nothing. Engine 2.0.0 broke the combo on presses without a note (without counting a miss against accuracy), clamps the public power fraction to [0, 1] and assigns phrases in one pass over the intervals and the notes.

## Browser

`GameSession` coordinates the animation loop, the `SongClock`, the audio, the controls, the engine and the highway. The `SongClock` interpolates audio samples against the monotonic clock and keeps the chart, audio, input and presentation offsets apart. Extrapolation stops after 500 ms without a position change, and judgment waits for the next sample. Judgment uses the same calibrated time as the commands, including on restore and during the countdown. The keyboard uses `event.timeStamp`. The gamepad uses the device timestamp when available and the polling instant otherwise. Recording uses these same timestamps.

`AudioSource` isolates the audio source. The game interface uses `YouTubeSource` with a visible embedded player. YouTube failures include the video ID when available. The session tries to start the audio again after the countdown and allows the same retry with a click. The runtime also offers `WebAudioSource` for local buffers. `?dev` mode loads, on demand, a diagnostic that records the monotonic clock, position, state and playback rate of the YouTube player.

`GameSession` forwards the physical press to the highway without waiting for judgment. If the last frame was at least 500 ms late and the clock is stale, a new audio sample can unlock it before converting the timestamp. A truly frozen position doesn't release new hits. The queue is only sorted if times arrive out of order. `requestAnimationFrame` stops in the menu, on pause and at the end; resizing requests a frame, and starting or resuming reactivates the loop.

`@gh/highway` draws the highway, notes, effects and HUD with PixiJS. On accelerated hardware it tries WebGL, WebGPU and Canvas 2D, in that order. Without detected acceleration, it tries Canvas first, with a maximum DPR of 1 and no particles. On Canvas, the highway background lives on a separate layer, updated only on resize or when the power state changes. The adaptive budget lowers resolution and effects if at least 24 of 60 valid gameplay intervals exceed 25 ms. The reduction lasts until the renderer unmounts. It doesn't change judgment. The words drawn on the canvas come from the host through the `text` option, so they follow the chosen language.

React builds the menus, room, overlays and results. The interface reads session snapshots through `useSyncExternalStore`: phases change without waiting for the 4 Hz statistics sampling. The highway reads engine data directly. The storage layer uses versioned keys in `localStorage` and migrates existing settings and recordings.

## Languages

The web interface ships in English (default) and Brazilian Portuguese. `apps/web/src/i18n/en.ts` defines every string and `pt-BR.ts` translates it with the same shape. `i18n/index.ts` exports the current strings as live bindings and switches them when the language setting changes; React re-renders through the settings store, and the page's `lang` attribute follows. The server only speaks English: its messages live in `apps/server-messages.ts`, and the client maps each known message to the current language before showing it.

## Charts and public files

`@gh/charts` converts MIDI, Moonscraper and JSON into normalized charts, grouped by difficulty. Power phrases must arrive in order, with disjoint intervals. The Moonscraper parser checks the 16 MiB limit and reads the sections in one pass. A chart's ID is the SHA-256 of its canonical JSON, computed in TypeScript when Web Crypto is unavailable. JSON import and export stay compatible with the times in seconds used by the original recordings. The shared catalog lives in `apps/song-catalog.ts`, with the covers, the MIDI files and the Inter license in `apps/web/public`.

## Multiplayer and deployment

`Bun.serve` handles `/ws`. Version 2 of the `@gh/protocol` protocol validates JSON messages with Zod in each direction. The connection also checks the engine version and asks to reload the page on a mismatch. The server keeps rooms and sessions in memory. The `RoomActor` decides the transitions, and the transport layer runs effects such as timers and sending messages. Each room has a Bun publish topic.

The host picks song and difficulty. The server waits for the players to load the chart and announces a start time on the monotonic clock. The client syncs clocks with ping/pong and sends one numbered batch at a time. The server acknowledges the batch or tells the client to resend it. A final rejection ends participation at the last accepted command. The server clock limits how far ahead commands may be and advances each player's history bound, with a 30 s tolerance. Reconnecting opens a 5 s window to resend the suffix since the disconnect, with the same history tolerance. Acknowledged commands come back in frames of up to 2,048 events, with up to 131,072 events in the replay. The client also keeps commands and releases made during the countdown when leaving the page.

The scoreboard projects sustains and misses on the server clock without advancing the state used to judge late commands. Reaching the end of the chart and the instant reported when leaving the match are checked against that clock before the score is finalized. The final deadline ends 85 s after the chart's closing margin and finishes pending players at their last accepted command. Official results use `@gh/engine`, and invalid player inputs are discarded individually when reading the frame.

The server limits in-memory resources and pauses reading a socket while it prepares a chart. Messages already received go into a bounded queue before decoding.

| Environment variable | Default |
| --- | --- |
| `GH_MAX_SESSIONS` | 256 sessions |
| `GH_MAX_ROOMS` | 64 rooms |
| `GH_MAX_CUSTOM_CHART_BYTES` | 64 MiB of retained chart JSON |
| `GH_MAX_SOCKET_QUEUE_MESSAGES` | 32 messages per socket, including the message being processed |
| `GH_MAX_SOCKET_QUEUE_BYTES` | 10 MiB per socket, including the message being processed |

In development Vite serves the interface and forwards `/ws` to Bun, which loads the charts from `apps/web/public`. In production, `apps/server/dist/main.js` serves `apps/web/dist`, uses the built charts and answers `/healthz` and `/ws` on the same port. The Docker image contains both build directories.

[Contributing and running the tests](../CONTRIBUTING.md) · [Migration research and measurements](research/stack-and-architecture.md)
