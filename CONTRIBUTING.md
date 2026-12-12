# Contributing

Use Bun 1.4.5 and install the dependencies with `bun install --frozen-lockfile`.

## Monorepo layout

| Workspace | Responsibility and dependencies |
| --- | --- |
| `packages/engine` (`@gh/engine`) | Chart model, judgment, scoring and replays in plain TypeScript, with no dependencies. |
| `packages/charts` (`@gh/charts`) | MIDI, Moonscraper and JSON parsers, normalization and chart IDs. Uses only engine types. |
| `packages/protocol` (`@gh/protocol`) | Types and Zod schemas for the WebSocket messages. Uses Zod and engine types. |
| `packages/highway` (`@gh/highway`) | Rendering of the highway and the HUD. Uses PixiJS and engine types. The demo may use the parsers. |
| `apps/server` (`@gh/server`) | Bun server, rooms and official scoring. Uses engine, charts and protocol, with no React or highway dependencies. |
| `apps/web` (`@gh/web`) | React interface, game session, clock, audio, input and multiplayer client. Integrates the four packages. |

Use the `@gh/*` entry points when importing from another workspace. Data shared by web and server, such as the catalog and the server messages, lives in `apps/`. Biome and `scripts/check-boundaries.ts` check the package boundaries.

## Languages

The repository is written in English. The website speaks English by default and Portuguese on request:

- Put every visible string in `apps/web/src/i18n/en.ts` and its translation in `apps/web/src/i18n/pt-BR.ts`. TypeScript rejects a translation that misses a key.
- Import strings from `apps/web/src/i18n/index.ts`. Its exports are live bindings that follow the chosen language, so read them when rendering, not once at module load.
- The server sends messages in English (`apps/server-messages.ts`). Add each new one to the `server` section of both translation files so the client can show it in Portuguese.
- Words drawn on the highway canvas come in through the `text` option of `createHighway`.

## Determinism

- Use song milliseconds as double-precision numbers. The caller supplies the time, including during the countdown.
- Queue commands in time order. Ties keep insertion order. Record the effective command returned by `Engine.queue` to keep the timestamp the engine adjusted.
- Keep the DOM, runtime APIs, the system clock, `Date`, `Math.random` and unstable-order iteration out of the engine. Use exact arithmetic where possible and avoid the functions ECMAScript allows to approximate, such as `Math.sin`, `Math.exp` and `Math.pow`.
- Preserve frame-rate independence. The engine integrates sustains and power in song time and anchors scoring on rule transitions.
- Make visual effects react to engine events. Use `engine.liveStats` for immediate reads while rendering and `engine.stats` to keep results and snapshots for React.

## Checks

```sh
bun test
bun test tests/charts.test.ts tests/golden-replays.test.ts
bun run typecheck
bun run lint
bun run build
bun --bun playwright install chromium firefox webkit
bun run test:determinism
bun run test:e2e
```

On Linux, use `bun --bun playwright install-deps chromium firefox webkit` if the browsers are missing system libraries. The fixtures in `tests/fixtures/legacy/` are the frozen reference for the original parsers and replays. The suite documents two intentional timing differences in code. The determinism test compares chart IDs, statistics, phrases and events across Bun, Chromium, Firefox and WebKit. The E2E test starts Vite and Bun and uses simulated audio in Chromium to cover Solo play, recording, import, export, the language switch and reconnecting in Multiplayer.

## Commits and PRs

Use Conventional Commits, for example `fix(charts): preserve sustain lengths` or `docs: document calibration`. Never redesign the interface in a refactoring PR. Preserve the behavior, the look and the text in both languages while refactoring.

[Architecture](docs/architecture.md)
