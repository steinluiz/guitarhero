# Stack and architecture decision for the guitar rhythm game

Status: research for a one-time, final stack decision. Date: 2026-12-11.
Scope: the browser rhythm game in this repo (`src/`, `server/`, `vite.config.js`, `index.html`).
Bracketed numbers like [12] point to the **Sources** list at the end. Items marked **M1–M3** are measurements made for this document (method described in Sources). Items marked **(unverified)** could not be traced to an owning primary source.

The paths and tool choices in the original research describe the pre-migration game and options considered at the time. See [the implemented architecture](../architecture.md) for the current layout and the Bun amendment below for the final stack decision.

---

## TL;DR

| Layer | Pick |
|---|---|
| Language | TypeScript (strict, ESM, erasable syntax only), type-checked with `tsc` 7 |
| UI (menus, lobby, results) | **React 19 + React Compiler 1.0** |
| Gameplay renderer | **PixiJS v8, WebGL renderer, on the main thread** |
| Game core | Your own **`@gh/engine`**: pure TypeScript, deterministic, no DOM. Holds the clock math, the judge, scoring, star power and the chart model. The same code runs in the browser and on the server |
| Audio source | An `AudioSource` interface. A YouTube IFrame implementation now; a Web Audio implementation later for local or licensed audio files |
| Input | `KeyboardEvent.timeStamp` mapped to song time. Gamepad is polled every frame. WebHID is an optional Chromium-only adapter later |
| Runtime / toolchain | **Bun** (runtime, package manager + workspaces, test runner, server). See the amendment below |
| Multiplayer transport | **Plain WebSocket via `Bun.serve` websockets** (room = pub/sub topic) with a versioned, schema-validated protocol |
| Multiplayer authority | **The server is the authority for scores.** Clients stream timestamped inputs, and the server replays them through `@gh/engine` against the chart |
| Schemas | **Zod 4**, shared between client and server |
| Wire format | **JSON** |
| Build | Vite 8 |
| Monorepo | **Bun workspaces**, no Turborepo or Nx |
| Lint and format | **Biome 2** |
| Tests | **`bun test`**, including golden replay tests for the engine; a Playwright-driven browser run of the same golden replays for cross-engine determinism |
| Persistence and accounts | **None for now.** Leave room for SQLite + Drizzle later |
| Deployment | **One Docker image** (`oven/bun`; Bun serves the static client and `/ws`). Reference deploy on Fly.io; any Docker host works |

**Architecture in one paragraph.** Split the game into a deterministic core and everything else. The core is `@gh/engine`: chart model, judge, scoring and star power. It takes a time-ordered stream of timestamped inputs and produces the same stats on every machine, following the pattern used by YARG.Core's engine and replay verifier [18][20]. Around the core, the browser app has three parts:
- a **song clock** that interpolates a jittery audio source toward wall time, as osu!framework does [13][14];
- an **input pipeline** that stamps every key press with its hardware or OS event time [6][7] instead of the time of the last rendered frame;
- a **PixiJS renderer** that only reads state.

React draws only the screens around the game and never runs per frame. Multiplayer uses one small Node process. It owns rooms, runs NTP-style clock sync, sets a shared start time, and recomputes every player's score from their input streams with the same engine. Clients show their local result straight away, and the server's result is the official one. Rooms live in memory. Room logic is a pure state machine behind a transport adapter, so it could be hosted elsewhere (for example a Durable Object) later without a rewrite.

> **Amendment (2026-12-11, owner decision): full Bun instead of Node + pnpm + Vitest.**
> The original §2.5 rejected Bun on two grounds: a stale benchmark and contributor familiarity. The owner explicitly ruled out familiarity as a criterion. On the remaining merits Bun wins for this project:
> - Runs TypeScript natively, so the Node type-stripping limits (erasable syntax only, no stripping under `node_modules`, the symlink caveat in risk 8) disappear. Keep `erasableSyntaxOnly` anyway so code stays portable.
> - `Bun.serve` has built-in WebSockets with per-socket `data`, backpressure reporting and pub/sub topics. A room maps directly to a topic, so the `ws` dependency and the hand-written broadcast loop go away.
> - One toolchain: `bun install` + workspaces, `bun test`, `bun run`, `bun build` for the server, `bun:sqlite` if persistence arrives (Drizzle supports it).
> - The transport performance difference is still irrelevant at this message volume. That was never the deciding factor.
>
> What stays the same: **Vite** builds the web app (run through Bun) because React Compiler is a Babel plugin wired through `@vitejs/plugin-react`, which Bun's bundler can't run; **Biome** for lint and format; **`tsc` 7** for type checking. Cross-engine determinism: the golden replays run under `bun test` (JavaScriptCore) and in Chromium, Firefox and WebKit via a Playwright script run by Bun. The server's engine therefore runs on JSC, while most players run V8, which makes the §3.2 arithmetic rules mandatory, not optional. Wherever the rest of this document says Node, `ws`, pnpm or Vitest, read Bun, `Bun.serve`, Bun workspaces and `bun test`.

---

## 1. Requirements taken from the current game

These are what actually drive performance, timing and multiplayer, read from the code as it is now.

### 1.1 Timing
- **One hit window of ±120 ms** (`WIN_HIT = 0.12`, `src/game.js`). Notes are judged oldest-first. Pressing when no note is there costs nothing. This window is generous, but hits are timed to the frame, so the timing error is visible to players. Any future accuracy tiers (perfect/great) or tighter windows will need timing error well under 10 ms.
- **Known bug:** `tryHit()` judges against `this.songTime`, which was last computed in the previous rAF frame. Each hit is therefore quantized to the frame. At 60 Hz that adds up to about 16.7 ms of one-sided error, plus whatever the clock filter is off by.
- **Clock filter:** `performance.now()` free-runs and is nudged toward `YT.getCurrentTime()`. It snaps when the difference is over 150 ms; otherwise it moves `diff * 0.05` **per frame**. Because the correction is per frame, convergence depends on frame rate: a 144 Hz display converges about 2.4× faster than a 60 Hz one. osu!framework instead uses time-based damping with a 50 ms half-life and snaps at about 33 ms [13].
- **Audio comes from a cross-origin YouTube iframe.** The API documents `getCurrentTime()` only as "elapsed time in seconds since the video started playing", with no precision guarantee [1]. Developer policies forbid separating, isolating or modifying the audio, and forbid caching or downloading content [2]. The Web Audio API therefore cannot analyse YouTube audio, and audio cannot be pre-decoded. The player must keep a viewport of at least 200×200 px and nothing may overlay it [3]. Autoplay can be blocked (`onAutoplayBlocked`) [1]. Ads may not be blocked or skipped programmatically [2]. Playback rate changes are only "suggested" [1].
- **Per-song offsets are large and calibrated by hand** (−1336 ms, −3921 ms and −4775 ms in `src/songs.js`). Some were off by whole beats. This value describes the chart relative to the video. It is separate from device latency.

### 1.2 Charts
- `.mid` (RB/CH `PART GUITAR`, notes 60/72/84/96 + lane), Moonscraper `.chart`, and JSON exported by record mode. Charts include tempo maps, sustains and star phrases; when a chart has no star phrases the game generates them (`STAR_EVERY`, `STAR_PHRASE`).
- Record mode turns keydown/keyup into notes. Holds over 250 ms become sustains. This mode needs input timestamps just as accurate as play mode.

### 1.3 Rendering
- A pseudo-3D highway made with a hand-written projection (`project(z, laneX)`, `persp = 2.4`), not true 3D. Glow, particles, rings and bursts use heavy `shadowBlur` and create gradients every frame (`src/game.js` lines ~451–1090). DPR is capped at 2. The target is a steady 60–144 Hz with zero GC hitches.

### 1.4 Multiplayer (`server/rooms.js`, `src/net.js`, `src/multiplayer.js`)
- Up to 8 players per room, 4-letter codes, `?sala=` invite links. The host picks the song and the difficulty for everyone. Offsets are fixed and the same for all players.
- Flow: lobby → `load` → barrier (all players `loaded`, or a 25 s timeout) → `go{startAt}` 4 s later → players self-report score every 250 ms → `finished` → results.
- Clock sync: 8 pings at connect, keeping the sample with the lowest RTT. It uses **`Date.now()`**, which has millisecond resolution and can be stepped by OS time sync. It is converted to the `performance.now()` scale only when `go` arrives, and it never re-syncs.
- **The server trusts client-reported scores**, so any client can send any score. A custom song's `charts` object, up to 5 MB, is accepted without any schema validation.
- The server only runs **inside the Vite dev/preview server**, so there is no real production server.
- **Key point:** each player is judged against their own audio. Synchronizing players with each other only affects fairness and the shared feel (a common start, a live scoreboard). It never affects judgement. Cross-client sync therefore needs to be around 50–100 ms, while per-client clock accuracy needs to be a few ms. This is the most important fact behind the network design.

### 1.5 Platform and project
- Settings and recorded charts live in localStorage (`chart:${videoId}:${diff}`, `settings`).
- The UI text is pt-BR.
- Contributors must be able to run everything with one command. Today that is `npm run dev`, which works only because the room server is attached to Vite.

---

## 2. Decisions by layer

### 2.1 UI framework → **React 19 + React Compiler 1.0**

**Why.** Under this architecture the framework never touches the per-frame path: the game loop, the clock, input and rendering live outside it. Its runtime cost is therefore a one-time load cost, not a timing cost. That makes contributor reach and tooling the deciding factors.

- **Contributor pool.** npm downloads for the week of 2026-12-03 to 12-09: react 290.4 M, vue 28.6 M, solid-js 14.1 M, svelte 11.5 M [29]. Download counts are an imperfect proxy, but a 10–25× gap is decisive.
- **Maturity.** React Compiler 1.0 has been stable since 2025-10-07. It memoizes automatically at build time, which removes most hand-written `useMemo`/`useCallback` [28].
- **Tooling under TypeScript 7.** TypeScript 7.0 (2026-07-08) "does not ship with an API". Microsoft says "projects using Vue, MDX, Astro, Svelte, and others will need to continue using TypeScript 6.0 for now", and typescript-eslint also needs the 6.0 side-by-side package [30]. React's `.tsx` is native TypeScript: `tsc` 7 checks it with no language-service plugin, and Biome lints and formats it fully. Biome's Svelte and Vue support is still **experimental** and opt-in [32]. React is the only candidate where the whole repo runs on one type checker (TS 7) and one linter/formatter (Biome) today.
- **Bundle cost in context (M1).** A minimal menu app built with Vite 8.4.2 (gzip -9): React 19.3.1 + react-dom ≈ 67.8 KB, Vue 3.5.47 ≈ 25.1 KB, Svelte 5.60.2 ≈ 15.4 KB, Solid 2.0.5 ≈ 14.6 KB. The YouTube embed this game must load anyway ships a player `base.js` of ≈ 794 KB gzip (M2). React's extra ≈ 53 KB is about 7% of that, paid once, before gameplay starts.

**Rules that keep React off the hot path:**
- React never stores per-frame state.
- The HUD (score, combo, multiplier, star-power meter) is drawn in Pixi.
- React subscribes to a game store with `useSyncExternalStore`, throttled to ≤ 4 Hz for things like the multiplayer scoreboard.
- During gameplay the React tree is static apart from the pause, results and scoreboard overlays.
- Overlays never cover the YouTube player [3].

**Rejected:**
- **Svelte 5** was the closest runner-up. It is stable since 2024-10-22 [24], now at 5.60.x [25], and has the smallest bundle among mature options (M1). It loses on contributor pool [29] and on tooling: Svelte tooling is held to TypeScript 6 [30] and Biome support is experimental [32], so the repo would need ESLint + Prettier + svelte-check alongside the TypeScript tooling.
- **SolidJS 2.0**: became stable on 2026-11-16 [26], less than a month ago. Its Vite plugin for 2.x is still published under the `next` dist-tag (`vite-plugin-solid@3.0.0-next.27`, while `latest` 2.11.17 peers `solid-js ^1.7.2`) (M3). It has the smallest pool [29] and the same TS 6 constraint for JSX language tooling is unverified. That is too much ecosystem churn for a "never migrate" decision.
- **Vue (Vapor mode)**: 3.6 with Vapor is still pre-release (`v3.6.0-rc.18`, 2026-12-04). `Latest` is 3.5.47 [27]. Vapor is not shipping, and Vue's SFC tooling is held to TS 6 [30].
- **No framework (current imperative DOM)**: lobby, room, results, settings, calibration and chart management will grow, and hand-written DOM rendering is the hardest style for new contributors to extend safely.

### 2.2 Renderer → **PixiJS v8, WebGL renderer, main thread**

**Why.**
- The highway is a 2.5D projection, not a 3D scene. Notes, gems, beat lines, flashes and particles are sprites placed by the existing `project(z, laneX)` math. That is exactly what a batched 2D GPU renderer is good at.
- PixiJS v8 lists the **WebGL renderer as "Recommended"**. WebGPU is "Experimental", and the docs say "Use the WebGL renderer for production applications" [33]. Pin `preference: 'webgl'`.
- The highway surface can be a **`PerspectiveMesh`** (since v8.3). It is a 2D mesh with perspective-correct UVs and no depth buffer, which is what a scrolling fretboard texture needs [34].
- **Particles:** v8's `ParticleContainer` uses lightweight `Particle` objects. The Pixi author's own benchmark claims 1,000,000 particles at 60 fps on an M3 MacBook Pro [35]. That is far beyond what a highway needs, so particles will never be the bottleneck.
- **Glow without `shadowBlur`:** render glow and gradient sprites once into textures, then draw them with additive blending. This removes today's per-frame Canvas2D blur and gradient work. All per-note objects come from pools so the game allocates nothing per frame.
- Maintained and current: v8.23.0 released 2026-11-11 [37], about 2.1 M weekly downloads [29]. A WebGL build that uses mesh, sprite and particle features is ≈ 165 KB gzip across all lazy chunks, including the WebGPU and Canvas renderer chunks that are not loaded on the WebGL path (M1).

**Main thread, not a worker.** Pixi can render into a transferred `OffscreenCanvas` in a worker via `DOMAdapter.set(WebWorkerAdapter)` [36]. It is still the wrong default here:
1. Keyboard events, `navigator.getGamepads()` and the YouTube IFrame API (a cross-origin `postMessage` bridge) are all on the main thread. `getGamepads` is defined on `Navigator`, not `WorkerNavigator`; MDN does not state this explicitly, so it is **(unverified)** [11].
2. Input accuracy comes from `event.timeStamp`, which is fixed when the event is created, not when the handler runs [6][7]. Main-thread jank therefore delays *processing* but does not corrupt *timing*. Moving rendering off-thread does not improve judging.
3. A worker adds a state-copy step every frame and splits debugging across two contexts, which is a real cost for contributors.

Keep the renderer behind a small `HighwayRenderer` interface (`init(canvas)`, `render(frameState)`). If profiling ever shows main-thread contention, the Pixi worker path [36] can then be adopted without touching the engine.

**Rejected:**
- **Three.js.** `WebGPURenderer` with a WebGL 2 fallback is now the "new alternative of `WebGLRenderer`" [38]. A real 3D scene graph, cameras and depth add weight and concepts the highway does not need, and custom effects would go through its node/TSL material system.
- **Raw WebGL2 or WebGPU.** Highest ceiling and lowest contributor friendliness. You would rebuild batching, texture atlases, text and resize handling that Pixi already provides. WebGPU is not needed for this workload.
- **Canvas2D, including in a worker.** This is the current approach. Its costs, `shadowBlur` and per-frame gradients, are inherent to the API. Doing the same work on another thread doesn't make it cheaper.

### 2.3 Audio and timing → **decoupled song clock + timestamped inputs + an `AudioSource` abstraction**

**What the platform guarantees:**
- `Event.timeStamp` is a `DOMHighResTimeStamp` on the same time origin as `performance.now()`. It has been high-resolution and relative to navigation start since Chrome 49 [9]. Its precision is reduced to 0.1 ms in Chrome, and 1 ms in Firefox and Safari, by default; it is finer when the page is cross-origin isolated [6]. If Firefox's `resistFingerprinting` is on, the floor rises to 16.67 ms [6]. Treat that as a supported-but-degraded configuration.
- For **input events**, Chromium's intent to ship said the timestamp "will represent the underlying OS timestamp for the event" [7]. Chromium engineers later noted that some platforms (Linux, Android, ChromeOS) supply bad hardware timestamps and discussed falling back to browser-process time [8]. In both cases the value is much closer to the physical press than the time of the next rAF. (Both sources are mailing-list threads read through search snippets; the threads themselves were **(unverified)**.)
- **Do not** enable cross-origin isolation to get finer timers. 1 ms is already enough, and COOP/COEP would put the YouTube iframe embed at risk **(unverified; test before ever trying it)**.
- Web Audio exposes `AudioContext.getOutputTimestamp()`. It returns `{contextTime, performanceTime}`, which maps the audio clock onto `performance.now()`, and it is Baseline since April 2021 [4]. It also exposes `baseLatency` and `outputLatency` (an estimate that "can change" and should be re-read often) [5]. **These apply only to audio the game plays through its own AudioContext.** The YouTube iframe's media element is a separate pipeline whose latency the game cannot measure. With YouTube as the source, device latency therefore has to be calibrated by the user.
- **Gamepad** has no button-change events, only `navigator.getGamepads()` snapshots. The spec suggests polling right before animation callbacks [10]. `Gamepad.timestamp` must be updated whenever new data arrives [10], but MDN calls it Baseline and also says "not currently supported anywhere" [11]. Detect it at runtime and fall back to the poll time. Without it, gamepad inputs are quantized to the frame (16.7 ms at 60 Hz, 6.9 ms at 144 Hz).
- **WebHID** reads real guitar controllers at the HID level with event timestamps. It is not Baseline [12]; support is Chromium-only, needs a permission prompt, and is **(unverified for exact browsers)**. Plan it as an optional adapter, not a dependency.

**Patterns taken from open-source rhythm games:**
- **osu!framework, decoupled and interpolating clocks.**
  - `InterpolatingFramedClock` moves time forward with the real-time clock × rate. It damps toward the source (`DampContinuously`, `DriftRecoveryHalfLife = 50` ms), snaps when the error exceeds `AllowableErrorMilliseconds = 1000/60*2` (about 33 ms), and never lets time run backwards (`Math.Max(lastTime, currentTime)`) [13].
  - `DecouplingFramedClock` keeps counting when the source cannot, before the track starts (negative time, used for count-ins) and after it ends [14]. That is the current game's countdown/lead-in, generalized.
  - `FramedOffsetClock` layers user offsets on top [13-dir].
  - osu! harvests input at 1000 Hz on a dedicated input thread [15]. Browsers cannot do that, so `event.timeStamp` plays that role.
- **YARG.Core, deterministic engine and verifiable replays.**
  - Inputs are `GameInput { double Time; int Action; value }` [19].
  - `QueueInput` forces inputs into monotonic order [18].
  - `Update(time)` first processes every queued input *at its own timestamp* (`RunEngineLoop(input.Time)`), then moves on to the frame time [18].
  - `ProcessUpToTime(time, inputs)` resets the engine and replays an input list [18].
  - Replays store profile, engine parameters, stats and the input array [21]. `ReplayAnalyzer` re-runs them and compares every stat field to detect divergence [20].
  - Charts are parsed in the same core library (`.mid` and `.chart`) [17].
- **osu! replays** store a time delta from the previous frame plus key-state bits, LZMA-compressed, plus an RNG seed frame [16]. In short, a replay is just the input stream plus the seed.
- **Bemuse** (open-source web BMS game):
  - Its game clock averages the offset between `performance.now()` and `AudioContext.currentTime` over the last 60 frames, because `currentTime` is imprecise on some platforms [22]. That is the same problem as YouTube's `getCurrentTime()`.
  - Its latency calibration ("auto-synchro") has the player tap along to a beat and takes a **trimmed mean** of the middle 5/7 of the samples [23].
  - It stores the result as a single "audio-input latency" option [22-dir].

**Design (applies these patterns):**

```
time domains
  perf ms  (performance.now / event.timeStamp / rAF ts)  ──SongClock.map──►  song ms (chart time)
  source time (YT getCurrentTime | AudioContext via getOutputTimestamp)  ──samples──►  SongClock

offsets (all in ms, all separate, all persisted separately)
  chartOffset(song)      chart vs. recording; ships with the song (today's offsetMs)
  audioLatency(device)   output path delay; user-calibrated (tap-to-beat, trimmed mean)
  inputLatency(device)   keyboard/controller delay; user-calibrated (tap-to-visual flash)
  visualOffset(device)   optional; display latency

songTime(perfTs) = clock.map(perfTs) − chartOffset − audioLatency
inputSongTime    = songTime(event.timeStamp) − inputLatency
renderSongTime   = songTime(rafTimestamp) + visualOffset
```

- `SongClock` is written to the osu! semantics [13][14]:
  - It holds a linear mapping `song = anchorSong + (perf − anchorPerf) × rate`.
  - On each *new* source sample it damps the anchor toward the sample using a **time-based** half-life. This replaces today's per-frame 5% step.
  - It snaps when the error passes a threshold (after seeks, buffering or ad transitions).
  - It decouples (free-runs) during the countdown, when the source is not playing yet.
  - It is monotonic for rendering.
  - Samples from `getCurrentTime()` are fed in only when the player state is `PLAYING` and the returned value has *changed*. The update cadence of the iframe bridge is undocumented [1], so de-duplication keeps stale values from dragging the clock back.
  - The half-life and snap constants must come from a measurement harness, not from guesses (see Risks).
- **Input pipeline:**
  - `keydown`/`keyup` handlers (and per-frame gamepad polling) only enqueue `{t: inputSongTime, lane, kind: 'down'|'up'}`.
  - The engine consumes the queue in time order at the next update, YARG-style [18]. This fixes the "judged against the last frame's songTime" bug.
  - Record mode uses the same timestamps.
  - Auto-repeat (`e.repeat`) is dropped at the adapter.
- **`AudioSource` interface:**
  - Methods: `load`, `warmUp`, `play`, `pause`, `seek`, `state`, `sampleTime(): {perf, sourceTime} | null`, `events`.
  - `YouTubeSource` wraps today's warmup dance: muted play, seek to 0, retry every second, ad handling.
  - A future `WebAudioSource` (for local files, CC-licensed packs, or a hosted-audio mode) gets near-exact samples from `getOutputTimestamp()` [4].
  - The engine and judge never know which source is in use.
- **Calibration UX:**
  - Run a guided first-launch calibration and allow re-running it from settings, Bemuse-style [23].
  - Step A, audio: tap along with a click track **played through the same path as the songs**. For YouTube, use a dedicated calibration video, because measuring with a Web Audio click would calibrate a different output path [5].
  - Step B, input/visual: tap when a flash crosses the strike line.
  - Use a trimmed mean, and show the spread so the player knows whether the result is reliable.
  - Keep the in-game ↑/↓ nudges, which change `chartOffset` only for custom songs.

### 2.4 Multiplayer → **plain WebSocket, server-authoritative scoring by replaying input streams**

**"Is a plain WebSocket not good?" An honest check.** The weak points of the current multiplayer are not the transport:
- No protocol version, no schema validation, and no session/resume, so a dropped socket means "connection lost, rejoin".
- Clock sync uses `Date.now()`, runs once, and never refreshes.
- Clients report their own scores.
- There is no production server.

WebSocket over TCP has one real weakness: head-of-line blocking when packets are lost. That hurts games streaming *fresh position state* at 60 Hz, where old data can be dropped. This game's traffic is the opposite case:
- The input stream must be **reliable and ordered**, because every press matters for replay-validated scoring.
- The other messages are low-rate (lobby events, a 4 Hz scoreboard).
- Judging is local to each client's audio (§1.4), so a 100–200 ms hiccup on a lost packet delays a scoreboard tick, not a judgement.

A reliable, ordered transport is therefore the correct choice. WebSocket is universally supported, trivial to self-host, and `ws` is mature and widely used (≈ 452 M weekly downloads [29]; passes the Autobahn suite [56]).

**What the game needs, and how it is met:**

| Need | Decision |
|---|---|
| Rooms and matchmaking | Keep 4-letter codes plus an invite link. No public matchmaking. The room registry is an in-process map |
| Reconnection and resume | A session token (in `sessionStorage`) is sent in `hello`. The server holds a disconnected player's seat for 60 s. Client→server input batches carry `seq` and the server acks them. Unacked batches stay buffered on the client and are resent after reconnecting. On resume the server sends the room state plus the player's acked input log, and the client rebuilds its engine with `processUpTo(now, inputs)` (YARG's `ProcessUpToTime` [18]) before seeking the video |
| Host migration | Trivial because the **server** is the authority: "host" is only the role allowed to pick the song and start. When the host leaves, the next player gets it (as today) |
| Presence | Part of room state: `connected` / `disconnected(since)` / `loaded` / `ready` / `finished` |
| Server-authoritative scoring | Clients send `inputs{seq, events:[{t, lane, kind}]}` every 100 ms. The server runs `@gh/engine` incrementally per player against the same chart (identified by a content hash) and broadcasts authoritative score, combo and accuracy at 4 Hz. Clients show their own local engine result straight away; the server's result is final |
| Clock sync | Continuous NTP-style sync: ping every 2 s in the lobby and during loading, and every 10 s in play. Keep the minimum-RTT sample from a sliding window. Use `performance.timeOrigin + performance.now()` on the client and a monotonic clock on the server. Expected error ≤ RTT/2 (path asymmetry); for a shared start that only needs to be within about 50 ms, this is enough |
| Anti-cheat (honest) | Server scoring removes trivial cheats (sending any score; editing local state). Plausibility checks: inputs must be monotonic and inside the song's bounds, the rate must be humanly possible, and an input stamped at song time *t* must not arrive at the server before `startAt + t − tolerance` (stops "pre-recorded" streams sent ahead of the music). **A bot that synthesizes plausible inputs in real time cannot be stopped in an open-source browser game.** For friend rooms that is acceptable. It is one more reason to defer public leaderboards (§2.6) |
| Horizontal scaling | One Node process handles many rooms: at most 8 players × ~10–20 messages/s, and engine replay costs microseconds per input. To scale out, shard by room code: the code encodes the shard, and the edge routes the WebSocket upgrade to that instance. On Fly.io, `fly-replay` with `instance=<machine>` works for WebSocket upgrades as long as the replaying app doesn't complete the upgrade itself [66]. **No Redis.** |
| Self-hosting | `pnpm dev` runs Vite and the server. `docker run` runs production. No database, no cloud account |
| Cost | One small VM or container |

**Rejected:**
- **Colyseus (0.18).** It is a capable framework with MIT license, rooms, seat reservation, `allowReconnection`, metadata-based matchmaking, and both decorator and `schema()` APIs, and ws/uWebSockets/WebTransport/Bun transports [43][45][46][47]. Its main value doesn't fit this game:
  - Its core model is **delta-synced shared state** (`patchRate` defaults to 50 ms) [43]. Here the authoritative data is an append-only input log plus derived scores.
  - Scaling **requires Redis** plus a public address per process and a regex reverse proxy [44].
  - It is a niche dependency (≈ 51 K weekly downloads vs `ws` ≈ 452 M [29]) whose minor versions have been breaking (0.15 → 0.18) **(unverified per-version changelog review)**.
  - The roughly 400 lines it would save are not worth the lock-in.
- **Cloudflare Durable Objects / PartyKit / PartyServer.**
  - On the plus side, one DO per room is an elegant fit. The WebSocket Hibernation API keeps clients connected while duration billing stops [48]. Incoming WS messages are billed at 20:1 [49]. PartyServer is "PartyKit, for Workers" [50][51].
  - It is rejected as the *primary* target because it ties self-hosters and contributors to the Workers toolchain and platform, and per-object memory is billed at 128 MB regardless of use [49]. PartyServer describes itself as "a Work in Progress" and is built entirely around Workers [50].
  - In-memory state resets when the object wakes from hibernation [48], and any `setInterval` (the 4 Hz scoreboard) keeps the object awake and billed [48].
  - Hedge: the room logic is written as a pure `RoomActor` (state + message → state + effects), so a DO adapter can be added later without rewriting the game.
- **Nakama.** Needs a Go server plus Postgres via Docker Compose to run locally [52], and its server logic runs in its own embedded TS/Lua/Go runtimes. That is too heavy for "contributors run it with one command", and the shared engine would have to run inside Nakama's JS VM **(compatibility unverified)**.
- **Socket.IO.** Its own protocol over WS. Connection-state recovery works only with some adapters (in-memory, Redis Streams, Mongo; *not* the classic Redis adapter) and "will not always be successful" [53]. The game needs app-level resume anyway (input `seq` acks across arbitrary gaps), so Socket.IO adds weight without removing that work.
- **WebTransport.**
  - It became Baseline with Safari 26.4 (March 2026), which supports streams and datagrams and can fall back to HTTP/2 [39]. web.dev also reports it as Baseline as of September 2026 [40] (search snippet, **unverified**).
  - A third-party report says datagrams are missing on iOS (WebKit bug 322201) [41] **(unverified at WebKit)**.
  - Server side, Node has only an experimental, flag-gated QUIC (`--experimental-quic`) [42].
  - Its main advantages (unreliable datagrams, no head-of-line blocking across streams) don't help a reliable, ordered input log. It can be revisited later behind the transport adapter.
- **WebRTC data channels / geckos.io.** Unreliable-by-default UDP for real-time state. Hosts must open `1025-65535/udp` (or a configured range) plus TURN/STUN for production [54]. That is the opposite of easy self-hosting, for a benefit this game doesn't use.
- **Sync engines / CRDTs (Yjs, Liveblocks).** Yjs is a CRDT for shared data structures that "merge without conflicts" [55]. Room state here has a single writer (the server), so there is nothing to merge. Liveblocks is a hosted service and was not evaluated further **(unverified)**.

**Authority model, summarized:** each client renders and judges locally against its own audio clock, so feedback has zero latency. The server owns the room lifecycle, the start time, and the **official** score, which it recomputes by deterministic replay of each client's timestamped input stream. Disagreements are logged; a mismatch on an honest client means a determinism bug.

### 2.5 Runtime and tooling

- **Server runtime → Node.js 26 LTS.**
  - It entered LTS on 2026-10-28, moves to maintenance on 2027-10-20, and reaches EOL on 2029-04-30 [59]. It is listed as the latest LTS [58].
  - Type stripping is **stable** (v25.2/v24.12) and on by default, so `node apps/server/src/main.ts` runs TypeScript without a build step, provided the code uses erasable syntax only (no enums, runtime namespaces or parameter properties; `import type` is required) [60]. This is ideal for contributors.
  - Caveat: Node refuses to strip types under `node_modules` [60]. pnpm workspace packages are symlinked there; Node resolves symlinks to their real paths by default, so it *should* work **(unverified; check it in the first spike)**. The fallback is a `tsdown`/esbuild build of the server.
  - **Bun rejected.** Its published WebSocket benchmark (7× Node+`ws`) used Bun v0.2.1 against Node 18.10 [57]. At this game's message volume the transport is never the bottleneck, and Node is the runtime every contributor already has.
- **Monorepo → pnpm workspaces** (`pnpm-workspace.yaml`, `workspace:*`) [63]. **No Turborepo or Nx.** About six packages with obvious build order are handled by `pnpm -r` / `--filter`. Add a task runner only if CI time becomes a problem.
- **Lint and format → Biome 2.**
  - One fast tool. Its type-aware rules (for example `noFloatingPromises`) don't depend on the TypeScript compiler [31], so the TS 7 API gap doesn't block it [30].
  - It fully covers TS, TSX, JSON and CSS [32].
  - ESLint + typescript-eslint rejected: typescript-eslint must run against the TS 6 compatibility package [30].
- **Type checking → TypeScript 7 `tsc`** (current `latest` 7.0.2, M3).
  - Settings: `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax`, `erasableSyntaxOnly`, `isolatedModules`, `noEmit`.
  - If a tool ever needs the compiler API, alias `typescript` to `@typescript/typescript6` as Microsoft recommends [30].
- **Tests → Vitest** (5.1.2, M3).
  - Unit tests for parsers and the engine.
  - **Golden replay tests** following YARG's analyzer pattern [20]: recorded input streams + chart → expected stats, compared field by field.
  - Run the golden replays under Node *and* in a real browser (Vitest browser mode) to catch determinism drift between engines.
- **Schemas → Zod 4** (4.6.x).
  - It is the schema library contributors are most likely to know (≈ 476 M weekly downloads vs valibot ≈ 39 M [29]).
  - It has first-party JSON Schema export (`z.toJSONSchema`) for documenting the protocol and chart format [64].
  - Bundle size doesn't matter at this scale: 5.36 KB gzip core, 1.88 KB with `zod/mini` [64].
  - Valibot is smaller still (1.4 KB vs 4.96–5.05 KB for Zod Mini on a login form [65]) but has the smaller pool. TypeBox has no advantage that this volume of messages would use.
- **Wire format → JSON.**
  - Worst case per room: 8 players × (≤ ~30 input events/s on dense expert sections, batched every 100 ms) ≈ 80 inbound messages/s of a few hundred bytes. Outbound is a 4 Hz scoreboard.
  - MessagePack or protobuf would save bytes nobody pays for and cost debuggability (browser devtools show JSON frames as text).
  - Leave `permessage-deflate` off; `ws` warns of significant overhead [56].
  - Every message carries `type`. `hello` carries `protocolVersion` and `engineVersion`; on a mismatch the server rejects with a clear "please reload" message.

### 2.6 Persistence, accounts and leaderboards → **defer, but leave the seams**

**Defer.** Accounts and global leaderboards bring auth, moderation, GDPR exposure and anti-cheat expectations that an open-source browser game cannot meet (§2.4). There is also an open policy question: YouTube's developer policies forbid offering "incentives, rewards, or other compensation to users for engaging with YouTube Applications" [2]. Get a legal read on whether public score rankings on YouTube-backed songs fall under this before building them.

**Leave room now, at zero cost:**
- **Content-addressed charts:** `chartId = sha256(canonical JSON of the normalized chart)`. Multiplayer already needs it (§2.4), and it later becomes the leaderboard key.
- **A versioned replay format** from day one: `{formatVersion, engineVersion, chartId, difficulty, modifiers, offsets, inputs[]}` (osu!/YARG-style [16][21]). Results screens can export it and the server can log it. A leaderboard later is just "store verified replays".
- **A `Storage` port in the server** (`saveResult`, `getRoomHistory`, …) with an in-memory implementation.
- **A client storage module** that wraps localStorage behind a versioned schema, with a migration from the current keys. Recorded charts may outgrow localStorage, so move them to IndexedDB **(size limits not researched)**.
- **When persistence is needed:** use SQLite in the same container (single file, matches the single-process server), accessed through **Drizzle**, which supports `libsql`, `node:sqlite` and `better-sqlite3` [62]. `node:sqlite` is only a release candidate (stability 1.2) in Node 26 [61], so start with `better-sqlite3` or libSQL. Choose Postgres only if the server ever needs several instances that write to the same data.
- **Auth, when needed:** start with anonymous device identities (a signed token issued by the server, held in localStorage) for nickname and history. Add OAuth only alongside real leaderboards. No pick here; it is out of scope until then.

### 2.7 Deployment → **one Docker image; Fly.io as the reference deploy; any Docker host works**

- **Image:** multi-stage. pnpm install → `vite build` → runtime `node:26-slim` running `node apps/server/src/main.ts`. That one process serves `apps/web/dist` (static, hashed assets, long cache), `GET /healthz` and `/ws`. One port, so TLS can terminate at any proxy.
- **Dev:** `pnpm i && pnpm dev` starts Vite and the server together (`node --watch`). Vite proxies `/ws` to the server, so the server no longer lives inside Vite, and dev matches production.
- **Fly.io** is the reference: one Machine to start. To scale out, shard rooms with `fly-replay` [66].
- **Deploys:** on SIGTERM the server stops creating rooms and lets running matches finish within a grace period, because rooms live in memory.
- **Any VPS or home server:** `docker run -p 8080:8080`.
- **Cloudflare:** the *static* client can be served from any CDN. The *server* needs a long-lived process. It does not fit Workers unless the `RoomActor` is ported to Durable Objects (§2.4). The transport decision is what makes a plain container the natural home.

---

## 3. Architecture

### 3.1 Monorepo layout

```
guitarhero/
├─ apps/
│  ├─ web/                    Vite + React app (menus, lobby, results, calibration)
│  │  └─ src/
│  │     ├─ ui/               React screens; read game store via useSyncExternalStore (≤4 Hz)
│  │     ├─ game/             browser runtime: GameSession, loop (rAF), SongClock, offsets
│  │     ├─ audio/            AudioSource: YouTubeSource (now), WebAudioSource (later)
│  │     ├─ input/            KeyboardAdapter, GamepadAdapter, (WebHIDAdapter later)
│  │     ├─ net/              WS client: reconnect, seq/ack buffer, clock sync
│  │     ├─ storage/          versioned localStorage/IndexedDB + migration of current keys
│  │     └─ i18n/             pt-BR (default) + en message catalogs
│  └─ server/                 Node 26, ws; serves web/dist in prod
│     └─ src/
│        ├─ transport/        ws adapter (upgrade, heartbeat, backpressure)
│        ├─ rooms/            RoomActor (pure state machine), registry, codes, timers
│        ├─ scoring/          per-player engine instances fed by input batches
│        └─ storage/          Storage port (in-memory now)
├─ packages/
│  ├─ engine/                 PURE TS, no DOM, no Node APIs, deterministic
│  │  └─ src/  chart-model, judge, scoring, star-power, sustain, engine.ts, replay.ts
│  ├─ charts/                 parsers .mid/.chart/.json → normalized Chart; chartId hashing
│  ├─ protocol/               zod schemas, message types, PROTOCOL_VERSION
│  └─ highway/                Pixi renderer: projection, pools, glow textures, particles
├─ docs/
├─ biome.json  pnpm-workspace.yaml  tsconfig.base.json  Dockerfile
```

Dependency rules, which can be enforced with Biome's `noRestrictedImports` or with path checks in CI:
- `engine` depends on nothing.
- `charts` depends on `engine` types.
- `protocol` depends on `engine` types and Zod.
- `highway` depends on `engine` types and Pixi.
- `server` never imports `highway` or React.

### 3.2 The deterministic core (`@gh/engine`)

```
             ┌──────────────── @gh/engine (pure, deterministic) ─────────────────┐
 Chart ────► │ ChartModel (notes, sustains, star phrases, tempo map)              │
 Params ───► │ Judge (windows, oldest-note-first, chords)                          │
             │ Scoring (multiplier, combo, star power activation/drain)            │
 inputs ───► │ Engine.queue(input)  → Engine.update(t)  → Stats + Events           │
 (t, lane,   │ Engine.processUpTo(t, inputs[])   (reset + replay)                  │
  kind)      │ Replay { formatVersion, engineVersion, chartId, params, inputs[] }   │
             └──────────────────────────────────────────────────────────────────────┘
                    ▲ same code                                   ▲ same code
              browser GameSession                            server scoring/
```

**Determinism rules:**
- All times are float64 milliseconds of song time. Inputs are processed strictly in time order: a later input is clamped forward, as YARG does [18].
- Only use `+ − × ÷`, comparisons and integer math. ECMAScript marks `Math.exp`, `sin`, `cos`, `pow`-family and others as *implementation-approximated*, so results can differ between engines [67]. Star-power drain and multipliers must be rational or integer arithmetic.
- No `Date`, no `Math.random` (pass a seed if randomness is ever needed, as in osu!'s seed frame [16]), and no iteration over unordered collections.
- Engine events (hit, miss, overstrum, star-phrase complete) are *emitted*. The presentation layer reacts to them with effects; the engine never knows about rendering.

### 3.3 Browser runtime and input pipeline

```
 keydown/keyup (event.timeStamp) ─┐
 gamepad poll in rAF (gp.timestamp|now) ─┤  InputAdapter → {t: clock.toSong(ts) − inputLatency, lane, kind}
 (WebHID inputreport.timeStamp, later) ─┘                │
                                                         ▼
 AudioSource.sampleTime() ──► SongClock (interpolate, damp, snap, decouple)        Engine.queue()
                                   │                                                     │
                     rAF(ts) ──► renderSongTime ──► Engine.update(renderSongTime) ◄──────┘
                                   │                     │ events/stats
                                   ▼                     ▼
                         Highway.render(frameState)   GameStore (≤4 Hz to React; 10 Hz input batches to net)
```

### 3.4 Multiplayer message flow

```
Client A (host)            Server                         Client B
   │ hello{v, name, token?} ─►│◄─ hello{v, name, token?}     │
   │◄─ welcome{id, token}     │     welcome{id, token} ─────►│
   │ create ─────────────────►│                               │
   │◄──────── room{state}  ───┼──── room{state} ────────────►│ (join{code})
   │ setSong{catalogId|chart} ►│ validate (zod), chartId=hash │
   │ start ──────────────────►│ state=loading                 │
   │◄── load{song, chartId, rules, engineVersion} ──────────►│
   │  (YT warmup, ads, hash check)                            │
   │ loaded ─────────────────►│◄──────────────────── loaded  │   barrier: all loaded | 25 s timeout
   │◄────────── go{startAt(server ms)} ─────────────────────►│   startAt = now + 4 s
   │  ping/pong continue (clock sync)                         │
   │ inputs{seq, events[]} ──►│ engine.queue+update per player│◄── inputs{seq, events[]}
   │◄── ack{seq}              │                               │── ack{seq} ─►
   │◄───── scores{players[]} @4 Hz (authoritative) ─────────►│
   │ finished{lastSeq} ──────►│ finalize at song end          │◄── finished{lastSeq}
   │◄──── results{players[], stats, replayIds?} ────────────►│
   │ backToLobby ────────────►│ state=lobby                   │

Reconnect (B drops mid-song):
   B ✕ ──────────────────────►│ mark disconnected(since); seat held 60 s
   B hello{token} ───────────►│
   │◄── resume{room, startAt, ackedInputs[]} ─────────────────│
   B: engine.processUpTo(now, ackedInputs); resend unacked; YT seek to (now − startAt)
```

Room states: `lobby → loading → playing → results → lobby`. Every transition is a pure function inside `RoomActor`. Timers (load timeout, scoreboard tick, seat expiry) are *effects* that the host adapter executes. That separation is what makes the actor portable.

### 3.5 Data and persistence (now)
- **Client:** `settings` (including the device offsets) and recorded charts, versioned, with a migration from the current localStorage keys.
- **Server:** nothing is persisted. Replays can optionally be logged to stdout or files for debugging determinism.
- **Content:** a song catalog with metadata (`videoId`, `chartOffset`, `chartId`). Charts are hashed. See the risk about copyrighted charts.

### 3.6 Deployment
```
[browser] ──HTTPS──► [proxy/TLS (Fly edge | Caddy | nginx)] ──► [node:26 container]
                                                             ├─ GET /*      → apps/web/dist
                                                             ├─ GET /healthz
                                                             └─ WS  /ws     → rooms (in-memory)
scale-out (later): room code → shard; edge routes upgrade via fly-replay(instance=…) [66]
```

---

## 4. Risks and open questions

1. **YouTube clock quality is undocumented.** `getCurrentTime()` has no stated precision or update cadence [1]. *Action:* before tuning `SongClock`, build a `?dev` harness that logs `(performance.now(), getCurrentTime(), playerState)` on several browsers and OSes and records the step size, jitter and lag. Pick the half-life and snap threshold from that data. osu!'s 50 ms and 33 ms [13] are only starting points.
2. **YouTube policy.** No audio extraction or analysis [2]. The player must stay visible, at least 200×200, with no overlays [3]. Ads must play out [2]. Incentives or rewards for engaging with YouTube are prohibited [2]. That last rule could affect leaderboards; get a legal opinion first. The `WebAudioSource` path (licensed or local audio) is the strategic escape hatch and should be planned from the start.
3. **Copyrighted charts in the repo.** `public/songs/*/notes.mid` are credited to `charter: 'Harmonix'` for commercial songs (`src/songs.js`). Redistributing them in a public open-source repo is a likely copyright problem. *Recommendation:* move them out of the repo and load song packs from user-supplied files or URLs; ship only original or CC-licensed charts.
4. **Device latency on the YouTube path can't be measured.** `outputLatency` describes the game's own AudioContext, not the iframe's media element [5]. Manual calibration is required, and its UX quality matters.
5. **Gamepad timing.** Inputs are quantized to the frame unless `Gamepad.timestamp` is supported, and MDN contradicts itself on that [11]. WebHID is Chromium-only [12] **(browser list unverified)**. Real guitar controllers need per-device mapping research (YARG credits the PlasticBand project for controller info [17]).
6. **Engine determinism across JS engines.** Mitigated by the arithmetic rules [67] and by running golden replays in Node and in a browser (§2.5). A server/client score mismatch on an honest client is a bug that must be logged.
7. **TypeScript 7 API gap** [30]. The stack avoids it (React/TSX + Biome). Re-check when TS 7.1 ships its new API.
8. **Node type stripping across workspace symlinks** [60]. Verify it in the first spike. If it fails, build the server with tsdown.
9. **Firefox `resistFingerprinting`** coarsens `event.timeStamp` to 16.67 ms [6]. Detect it (a timestamp histogram during calibration) and warn the user.
10. **Bot cheating can't be prevented** (§2.4). Keep the product framing to friend rooms until that changes.
11. **iOS Safari:** autoplay/user-gesture rules [1] and `playsinline` must be tested. The reported WebTransport datagram bug on iOS [41] doesn't affect a WebSocket design.

## 5. What must be preserved from the current game

- 5 lanes; keys `A S J K L` and `1–5`; Space for star power (≥ 50%); Esc to pause, or to quit in multiplayer; ↑/↓ and PgUp/PgDn offset nudges for custom songs; `−`/`+`/`M` volume.
- Chart support: the `.mid` `PART GUITAR` note mapping per difficulty, `.chart` sections (`EasySingle`…`ExpertSingle`), tempo-map tick→seconds conversion, `.json` import/export, normalization.
- Star-phrase generation when the chart has none (`STAR_EVERY` per difficulty, `STAR_PHRASE = 8`), and the power rules: 25% per phrase, 16 s for a full meter, multiplier doubled up to 8×.
- Record mode, including the 250 ms threshold for sustains.
- The YouTube warmup: muted play until really playing (gets through ads and buffering), then pause, seek to 0, unmute. Retry `playVideo` every 1 s during loading. Click-to-play fallback. The player config (`controls:0, disablekb:1, fs:0, rel:0, iv_load_policy:3, playsinline:1`). The embed error messages for codes 101/150.
- The per-song calibrated offsets and the method recorded in comments (calibrate on the first note; beware whole-beat errors).
- Multiplayer behavior: 4-letter codes without I and O, max 8 players, the host's difficulty and a fixed offset apply to everyone, the load barrier with a 25 s timeout, a 4 s start delay, late joiners seek to the shared position, `?sala=` invites, "waiting for: …" readiness errors, return to lobby after results.
- localStorage contents (`settings`, `chart:${videoId}:${diff}`), migrated rather than dropped.
- pt-BR as the default UI language.

---

## Sources

**Measurements made for this document (2026-12-11):**
- **M1** Minimal apps (a 20-item menu list, a selection and a toggle) built with Vite 8.4.2 and `vite build`, sizes taken with `gzip -9`. Packages: React 19.3.1 + react-dom + babel-plugin-react-compiler 1.0 (whether the compiler transform was actually applied under `@vitejs/plugin-react` 6.3.1 was not verified), Vue 3.5.47, Svelte 5.60.2, Solid 2.0.5 + `@solidjs/web` + `vite-plugin-solid@3.0.0-next.27`. Pixi: pixi.js 8.23.0 with Application, PerspectiveMesh, Sprite and ParticleContainer, summing all emitted chunks.
- **M2** `curl` of `https://www.youtube.com/embed/gGdGFtwCNBE`, then its `/s/player/b6fad11a/player_embed_tcl.vflset/de_DE/base.js`: 2,280,834 bytes raw, 794,027 bytes after `gzip -9`. The size varies with YouTube's deploys and locale.
- **M3** `npm view <pkg> version` and dist-tags on 2026-12-11: typescript 7.0.2, vitest 5.1.2, @biomejs/biome 2.6.10, zod 4.6.7, valibot 1.6.0, ws 8.23.2, pnpm 12.29.0, colyseus 0.18.12, pixi.js 8.23.0, three 0.187.0, solid-js `latest` 2.0.5, vite-plugin-solid `latest` 2.11.17 (peer `solid-js ^1.7.2`) and `next` 3.0.0-next.27.

**Numbered sources:**
1. YouTube IFrame Player API reference: https://developers.google.com/youtube/iframe_api_reference
2. YouTube API Services Developer Policies (III.E.1, III.F.3, III.I): https://developers.google.com/youtube/terms/developer-policies
3. YouTube Required Minimum Functionality (player size, overlays, autoplay): https://developers.google.com/youtube/terms/required-minimum-functionality
4. MDN, `AudioContext.getOutputTimestamp()`: https://developer.mozilla.org/en-US/docs/Web/API/AudioContext/getOutputTimestamp
5. W3C Web Audio API, `baseLatency` / `outputLatency`: https://webaudio.github.io/web-audio-api/#dom-audiocontext-outputlatency
6. MDN, `Event.timeStamp` (origin, reduced precision per browser): https://developer.mozilla.org/en-US/docs/Web/API/Event/timeStamp
7. blink-dev, "Intent to Implement and Ship: High Resolution Time for Event.timeStamp" (read through a search snippet): https://groups.google.com/a/chromium.org/g/blink-dev/c/hfkkQiuMgkQ/m/IC4EY3KUBQAJ
8. Chromium input-dev, "Input Event Timestamps" (read through a search snippet): https://groups.google.com/a/chromium.org/g/input-dev/c/1ez9ojul490
9. Chrome for Developers, "High Resolution Timestamps for Events": https://developer.chrome.com/blog/high-res-timestamps
10. W3C Gamepad specification: https://w3c.github.io/gamepad/
11. MDN, `Gamepad.timestamp`: https://developer.mozilla.org/en-US/docs/Web/API/Gamepad/timestamp (and `getGamepads`: https://developer.mozilla.org/en-US/docs/Web/API/Navigator/getGamepads)
12. MDN, WebHID API: https://developer.mozilla.org/en-US/docs/Web/API/WebHID_API
13. osu-framework `InterpolatingFramedClock.cs` @fe47c27: https://github.com/ppy/osu-framework/blob/fe47c276c0e980b9e5eee2ac27bcf2a33ee281b3/osu.Framework/Timing/InterpolatingFramedClock.cs ([13-dir] Timing directory, including `FramedOffsetClock.cs`: https://github.com/ppy/osu-framework/tree/fe47c276c0e980b9e5eee2ac27bcf2a33ee281b3/osu.Framework/Timing)
14. osu-framework `DecouplingFramedClock.cs` @fe47c27: https://github.com/ppy/osu-framework/blob/fe47c276c0e980b9e5eee2ac27bcf2a33ee281b3/osu.Framework/Timing/DecouplingFramedClock.cs
15. osu-framework `GameHost.cs` ("We only harvest input at 1000hz") @fe47c27: https://github.com/ppy/osu-framework/blob/fe47c276c0e980b9e5eee2ac27bcf2a33ee281b3/osu.Framework/Platform/GameHost.cs
16. osu! wiki, `.osr` replay file format: https://osu.ppy.sh/wiki/en/Client/File_formats/osr_(file_format)
17. YARG.Core README (engine, chart parser, replay verification; LGPL-3.0; PlasticBand credit): https://github.com/YARC-Official/YARG.Core
18. YARG.Core `BaseEngine.cs` (`QueueInput`, `Update`, `ProcessInputs`, `ProcessUpToTime`) @0ddc666: https://github.com/YARC-Official/YARG.Core/blob/0ddc66675b13b7abe514ab0e8c966407390d971f/YARG.Core/Engine/BaseEngine.cs
19. YARG.Core `GameInput.cs`: https://github.com/YARC-Official/YARG.Core/blob/0ddc66675b13b7abe514ab0e8c966407390d971f/YARG.Core/Input/GameInput.cs
20. YARG.Core `ReplayAnalyzer.cs`: https://github.com/YARC-Official/YARG.Core/blob/0ddc66675b13b7abe514ab0e8c966407390d971f/YARG.Core/Replays/Analyzer/ReplayAnalyzer.cs
21. YARG.Core `ReplayFrame.cs`: https://github.com/YARC-Official/YARG.Core/blob/0ddc66675b13b7abe514ab0e8c966407390d971f/YARG.Core/Replays/ReplayFrame.cs
22. Bemuse `game/clock.js` @4bf3e7d: https://github.com/bemusic/bemuse/blob/4bf3e7d98a44841b323741cc403ecb7b41618ade/bemuse/src/game/clock.js ([22-dir] audio-input latency option: https://github.com/bemusic/bemuse/blob/4bf3e7d98a44841b323741cc403ecb7b41618ade/bemuse/src/app/entities/Options.ts)
23. Bemuse `auto-synchro/index.tsx` (tap calibration, trimmed mean): https://github.com/bemusic/bemuse/blob/4bf3e7d98a44841b323741cc403ecb7b41618ade/bemuse/src/auto-synchro/index.tsx
24. Svelte blog, "Svelte 5 is alive": https://svelte.dev/blog/svelte-5-is-alive
25. Svelte releases: https://github.com/sveltejs/svelte/releases
26. Solid blog ("Solid 2.0 – The Long Hold", 2026-11-16): https://www.solidjs.com/blog/
27. vuejs/core releases (3.6.0-rc.18 pre-release; 3.5.47 Latest): https://github.com/vuejs/core/releases
28. React blog, "React Compiler v1.0": https://react.dev/blog/2025/10/07/react-compiler-1
29. npm downloads API, last week (2026-12-03 to 12-09), e.g. https://api.npmjs.org/downloads/point/last-week/react (same endpoint for svelte, vue, solid-js, pixi.js, colyseus, ws, zod, valibot, socket.io)
30. TypeScript blog, "Announcing TypeScript 7.0": https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/
31. Biome blog, "Biome v2": https://biomejs.dev/blog/biome-v2/
32. Biome language support: https://biomejs.dev/internals/language-support/
33. PixiJS v8 guide, Renderers: https://pixijs.com/8.x/guides/components/renderers
34. PixiJS v8 `PerspectiveMesh` API: https://pixijs.download/v8.10.1/docs/scene.PerspectiveMesh.html (the source comment "not a full 3D mesh" was read through a search snippet)
35. PixiJS blog, ParticleContainer v8: https://pixijs.com/blog/particlecontainer-v8
36. PixiJS v8 guide, Environments (WebWorkerAdapter, OffscreenCanvas): https://pixijs.com/8.x/guides/concepts/environments
37. PixiJS releases (v8.23.0, 2026-11-11): https://github.com/pixijs/pixijs/releases
38. three.js docs, `WebGPURenderer`: https://threejs.org/docs/pages/WebGPURenderer.html
39. WebKit blog, "WebKit features for Safari 26.4" (WebTransport): https://webkit.org/blog/17862/webkit-features-for-safari-26-4/
40. web.dev, "New to the web platform in September 2026" (read through a search snippet): https://web.dev/blog/web-platform-09-2026
41. Third-party issue on iOS WebTransport datagrams (WebKit bug 322201; secondary): https://github.com/djosh34/t3-optimizations/issues/2
42. Node.js CLI docs (`--experimental-quic`): https://nodejs.org/api/cli.html
43. Colyseus docs, Room: https://docs.colyseus.io/room
44. Colyseus docs, Scalability: https://docs.colyseus.io/scalability
45. Colyseus docs, Transport: https://docs.colyseus.io/server/transport
46. Colyseus docs, Schema: https://docs.colyseus.io/state/schema
47. Colyseus repository: https://github.com/colyseus/colyseus
48. Cloudflare docs, Durable Objects WebSockets (hibernation): https://developers.cloudflare.com/durable-objects/best-practices/websockets/
49. Cloudflare docs, Durable Objects pricing: https://developers.cloudflare.com/durable-objects/platform/pricing/
50. cloudflare/partykit (PartyServer) README: https://github.com/cloudflare/partykit
51. Cloudflare blog, "Cloudflare acquires PartyKit": https://blog.cloudflare.com/cloudflare-acquires-partykit/
52. Heroic Labs, Nakama Docker install: https://heroiclabs.com/docs/nakama/getting-started/install/docker/
53. Socket.IO, Connection state recovery: https://socket.io/docs/v4/connection-state-recovery
54. geckos.io README: https://github.com/geckosio/geckos.io
55. Yjs README: https://github.com/yjs/yjs
56. `ws` README: https://github.com/websockets/ws
57. Bun docs, WebSockets: https://bun.com/docs/runtime/http/websockets
58. Node.js previous releases: https://nodejs.org/en/about/previous-releases
59. Node.js release schedule: https://github.com/nodejs/Release/blob/main/schedule.json
60. Node.js docs, Modules: TypeScript (type stripping): https://nodejs.org/api/typescript.html
61. Node.js docs, `node:sqlite`: https://nodejs.org/api/sqlite.html
62. Drizzle ORM, Get started with SQLite: https://orm.drizzle.team/docs/get-started-sqlite
63. pnpm, Workspaces: https://pnpm.io/workspaces
64. Zod v4 release notes: https://zod.dev/v4
65. Valibot, Comparison: https://valibot.dev/guides/comparison/
66. Fly.io docs, Dynamic request routing (`fly-replay`, WebSocket considerations): https://docs.fly.io/networking/dynamic-request-routing
67. ECMA-262, Math functions as "implementation-approximated": https://tc39.es/ecma262/
68. State of JS 2025, front-end frameworks (context only): https://2025.stateofjs.com/en-US/libraries/front-end-frameworks/
