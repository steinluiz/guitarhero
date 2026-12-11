# Migration prompt

Historical plan for the migration. See [the final architecture](architecture.md)
and [development setup](../README.md) for the current layout and commands.

Paste everything below the line into a fresh agent session.

---

# Task: Migrate guitarhero to its final stack and architecture

Repo: /home/julio/guitarhero. Create branch `refactor/final-architecture` from `master`.
Commit at the end of each phase using Conventional Commits (e.g. `refactor(engine): ...`).
Do not add any AI attribution to commits.

## Source of truth

Read `docs/research/stack-and-architecture.md` in full before you start. It is the
decision document. Follow its stack (TL;DR table), monorepo layout and dependency rules
(§3.1), engine determinism rules (§3.2), input pipeline (§3.3), multiplayer message flow
and reconnect (§3.4), deployment (§3.6) and the "must be preserved" list (§5). If this
prompt and the document disagree, the document wins. Do not substitute other libraries.
If a decision there turns out to be technically impossible, stop and report.

Also read all of the current code: `src/*.js`, `server/rooms.js`, `index.html`,
`src/style.css` and `vite.config.js`.

Stack summary: TypeScript strict, checked by `tsc` 7, with erasable syntax only ·
React 19 + React Compiler 1.0 (UI only) · PixiJS v8 WebGL on the main thread ·
`@gh/engine`, a pure deterministic TS engine shared by client and server ·
**Bun everywhere** (runtime, workspaces, `bun test`, `Bun.serve` WebSocket server with
rooms as pub/sub topics) · Zod 4 protocol, JSON on the wire · Vite 8 for the web build
(run via Bun) · Biome 2 · one `oven/bun` Docker image. Read the Bun amendment at the top of the
research doc. Do not add Node-only tooling (no pnpm, no Vitest, no `ws`).

## Non-negotiable rules

1. React never runs per frame. The game loop, clock, input and Pixi live outside
   React. React reads a `GameStore` via `useSyncExternalStore` at 4 Hz or less.
2. `packages/engine` has no DOM, no Node APIs, no `Date`, no `Math.random`, and no
   implementation-approximated `Math.*` (sin/cos/exp/pow...). It processes inputs strictly
   in time order. Enforce the dependency rules with Biome `noRestrictedImports` or a CI check.
3. Hits, releases and record-mode notes are timed from `event.timeStamp` mapped through the
   SongClock, never from the frame's song time.
4. The server is authoritative for multiplayer scores. Clients stream `inputs{seq, events[]}`,
   and the server replays them through `@gh/engine`. Client scores are display-only.
5. Every incoming message is validated with the `packages/protocol` Zod schemas and
   carries `PROTOCOL_VERSION`. Invalid messages are dropped. Custom chart uploads have size and shape limits.
6. The hot render loop makes no per-frame allocations: pooled sprites and particles,
   pre-rendered glow textures, no blur filters per sprite, and the static highway rebuilt only on resize.
7. User-facing text stays pt-BR and identical. Add the i18n catalog structure, but don't translate yet.

## Phases (stop and report after each; never continue with failing checks)

0. **Baseline.** Record Chrome Performance traces (frame times, GC) of a full expert song
   on the current app. Build the `?dev` YouTube clock harness from the research doc's §4.1
   (log `performance.now()`, `getCurrentTime()` and state), and save its output to
   `docs/research/yt-clock-measurements.md`.
1. **Scaffold.** Bun workspaces, `tsconfig.base.json`, Biome, `bun test`, the empty packages and
   apps from §3.1, and a Dockerfile. `bun run dev` runs web + server with Vite proxying `/ws`.
   The old app keeps working until it is replaced.
2. **Golden fixtures first.** Use the current JS parsers and game logic to generate fixtures:
   parsed charts for the three bundled `notes.mid` files and a sample `.chart`, and
   scripted input sequences with their expected stats. Commit them before porting.
3. **`packages/charts` + `packages/engine`.** Port the parsers, chart model, judge, scoring,
   star phrases/power, sustains and the replay format. Tests: golden parity, window edges,
   chords, sustain release, star phrase complete/fail, power activate/drain, and a
   determinism test running the same replays under `bun test` and in Chromium, Firefox and
   WebKit via a Playwright script run with Bun.
4. **Browser runtime.** SongClock (time-based damping and snap, starting from osu!'s values
   and then tuned from the Phase 0 data), `AudioSource` + `YouTubeSource` with the exact current
   warmup/ads/autoplay-retry behavior, `WebAudioSource` (minimal, working), KeyboardAdapter
   and GamepadAdapter, separate offsets (chart/audio/input/visual), and a tap-along calibration screen.
5. **`packages/highway`.** Pixi renderer that matches the current look (lane colors
   `#22c55e #ef4444 #facc15 #3b82f6 #f97316`, star power `#67e8f9`, gems, sustains, rings,
   particles, bursts, countdown, HUD, scoreboard, progress bar). Compare before/after screenshots.
   Trace again: a steady frame rate and no GC hitches.
6. **`packages/protocol` + `apps/server`.** `RoomActor` as a pure state machine with timers
   as effects, a transport adapter, sessions/tokens, a 60 s seat hold, resume with acked
   inputs, continuous clock sync on `performance.now()`, and authoritative scoring. Keep the
   current room rules: 4-letter codes from `ABCDEFGHJKLMNPQRSTUVWXYZ`, max 8 players, a 25 s
   load timeout, a 4 s start delay, and the same pt-BR error strings. Integration test:
   two scripted clients play a full match, including a mid-song disconnect and resume,
   and the server scores match the client scores.
7. **React UI.** Menu, song list/details, difficulty/source/offset/speed, import/export,
   record, pause, results, multiplayer join/room/results and calibration. Storage
   layer with versioned keys that migrates the existing `settings` and
   `chart:<videoId>:<diff>` localStorage data. Port `style.css`.
8. **Cleanup.** Delete the old `src/`, `server/`, `index.html` and Vite plugin. Update the
   README (pt-BR) and add CONTRIBUTING.md (package boundaries, determinism rules,
   how to run golden tests). Production check: `docker build` + run, then play a match.

## Must be preserved

**Look and feel:** don't redesign anything deliberately. Keep the UI and the playfield
roughly as they are now (layout, colors, effects). Pixel-exact parity is not required,
and no screenshot/pixel-diff gate is needed; the owner will redesign the UI later.


Everything in §5 of the research doc, plus: all `src/songs.js` entries with their
`offsetMs` values and the comments that explain them; the `?dev` flag; controls
(`A S J K L` / `1–5`, Space for power, Esc pauses or quits in multiplayer, ↑/↓ ±10 ms and
PgUp/PgDn ±250 ms only when the offset is adjustable); clicking the canvas while loading
retries play; the YouTube player stays visible at 200×200 or larger with nothing overlaid.

## Out of scope (do not do without asking)

Removing or replacing the Harmonix charts in `public/songs` (an open legal question,
§4.3), leaderboards or accounts (§2.6, §4.2), and translating the UI.

## Definition of done

`bun run dev`, `bun run build`, `bun test`, `bun run typecheck` and `bun run lint` all pass. All three songs
play start to finish. Record, import and export work. Old localStorage data loads. Two tabs
complete a multiplayer match including a reconnect. The Docker image runs.

Final report: what changed, anything not preserved and why, and before/after frame-time
and GC numbers.
