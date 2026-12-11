# Stage 1 core handoff

## Run the checks

Install with Bun 1.4.5 on your PATH.

```sh
bun install --frozen-lockfile
bun test
bun run typecheck
bun run lint
bun run build
bun --bun playwright install chromium firefox webkit
bun run test:determinism
```

On Linux, use Playwright's `install-deps` command if a browser reports missing system
libraries. The determinism check compares the Bun golden test result with each
browser's chart IDs, final stats, phrases and event streams.

`npm run dev` launches the legacy game. `bun run dev` launches the Vite 8 and Bun
placeholders. Vite proxies WebSocket upgrades for `/ws` to the Bun server on 8080.
The server serves the web build and `/healthz`, with the room transport scheduled
for a later stage.

Run `bun scripts/generate-golden.js` to regenerate the tracked fixtures from the old
parsers and game. The baseline uses simulated legacy frames and the original input
handlers.

## `@gh/engine`

Chart and input times are float64 milliseconds of song time. Negative times
allow a count-in. `Chart` has sorted `notes`, `beats`, `starPhrases`, `tempoMap`
and `sections`. A `Note` has `t`, `lane` and `len`. Lanes run from 0 to 4.

```ts
new Engine(chart: Chart, params?: EngineParams)
engine.queue(input: Input): Input
engine.update(t: number): readonly EngineEvent[]
engine.processUpTo(t: number, inputs: readonly Input[]): readonly EngineEvent[]
engine.stats: Stats
engine.time: number
engine.lastNoteEnd: number
engine.endTime: number
engine.notes: readonly Readonly<NoteState>[]
engine.phrases: readonly Readonly<PhraseState>[]
engine.heldLanes: readonly boolean[]

createReplay(chartId: string, params: EngineParams, inputs: readonly Input[]): Replay
serializeReplay(replay: Replay): string
parseReplay(json: string): Replay
```

`Input` is `{t, lane, kind: "down" | "up"}` or `{t, kind: "power"}`.
`EngineParams` selects `difficulty`, defaulting to expert. It can record
`offsets: {chart, audio, input, visual}` and an empty `modifiers` object for replay
metadata. The clock adapter maps inputs to song time before queuing them.

Queue inputs before advancing the engine to their time. Equal timestamps use
insertion order. The queue clamps backward inputs to the last queued timestamp or
the current simulation time, whichever is later. Retain the effective input
returned by `queue` when recording a replay. A server that receives delayed
batches should advance to a time through which it has accepted inputs.
`processUpTo` rebuilds from the supplied log and queues its future inputs.

`update` and `processUpTo` return `hit`, `miss`, `overstrum`,
`phraseComplete`, `phraseFailed`, `powerActivated` and `powerEnded` events. A
hit or miss includes `noteIndex` for direct lookup. An overstrum carries no score
or combo penalty. The note, phrase and held-lane arrays are live read-only views.
Scoring uses an inclusive ±120 ms window. Other exported constants include
`COUNTDOWN_MS`, `SONG_END_GRACE_MS` and `RECORD_SUSTAIN_THRESHOLD_MS`.

The replay format is `{formatVersion, engineVersion, chartId, params, inputs}`.
`REPLAY_FORMAT_VERSION` is 1 and `ENGINE_VERSION` is `"1.0.0"`. Read the chart
independently, verify its ID, then call `processUpTo`. `parseReplay` rejects
unsupported versions and invalid inputs.

### Timing changes captured by the golden tests

- A press 121 ms after the note now misses. The legacy fixture hits because its
  last frame was only 110 ms after the note.
- The engine integrates sustains and power over song time. A 990 ms sustain earns
  29.7 points, and the final rounded score is 80. The legacy fixture drops the
  partial last frame and scores 78. Releases and power expiry also take effect
  at their own timestamps.
- The other 16 golden replays match the legacy stats and phrase state exactly.

## `@gh/charts`

```ts
parseMidiFile(input: ArrayBuffer | Uint8Array): ParsedCharts
parseChartFile(text: string): ParsedCharts
parseJsonChart(text: string): ParsedCharts
normalizeLegacyNotes(notes: readonly unknown[]): Note[]
normalizeChart(chart: ChartInput): Chart
chartId(chart: ChartInput): Promise<string>
exportJsonChart(chart: Pick<Chart, "notes">, options: JsonChartOptions): string
```

`ParsedCharts.charts` is a partial record keyed by `Difficulty`, with optional
`name`, `artist`, `videoId` and `offsetMs` metadata on the result.
`DIFFICULTIES` exports the IDs, pt-BR labels and Moonscraper section names.
`ChartInput` requires `notes` and defaults the other chart arrays to empty.

`chartId` hashes canonical chart JSON with SHA-256 and returns lowercase
hexadecimal. It uses Web Crypto, available on localhost and HTTPS in browsers.
The legacy JSON exchange format uses seconds. `normalizeLegacyNotes` adapts
recordings stored under the original localStorage keys. `exportJsonChart` writes
that same note format with `{difficulty, videoId?, offsetMs?}` metadata.

## `@gh/protocol`

```ts
decodeClientMessage(text: string): ClientMessage | null
decodeServerMessage(text: string): ServerMessage | null
clientMessageSchema.safeParse(value: unknown)
serverMessageSchema.safeParse(value: unknown)
messageSchema.safeParse(value: unknown)
```

Each message has a lower-camel-case `<type>Schema` export and a PascalCase
`<Type>Message` inferred type, such as `inputsSchema` and `InputsMessage`.
The aggregate schemas enforce message direction. All messages carry
`protocolVersion: PROTOCOL_VERSION` (1). Validate peer engine versions on
`hello` and `welcome`. `helloHandshakeSchema` also reads an incompatible
protocol version so the server can send an `error` asking the client to reload.

| Message | Payload fields beyond `type` and `protocolVersion` |
| --- | --- |
| `hello` | `name`, `engineVersion`, `token?` |
| `welcome` | `id`, `token`, `engineVersion` |
| `create`, `leave`, `start`, `loaded`, `backToLobby`, `left` | None |
| `join` | `code` |
| `setSong` | `catalogId` or `chart: {title, artist, videoId, offsetMs, charts}` |
| `setDifficulty`, `ready` | `diff` and `ready`, respectively |
| `room` | `room: RoomState` |
| `load` | `song`, `chartId`, `rules: {difficulty}`, `engineVersion`, `chart?` for custom songs |
| `go` | `startAt` on the server's monotonic clock |
| `ping`, `pong` | `t` from the client. Pong adds `receivedAt` and `server` from the server clock |
| `inputs`, `ack` | `seq`. Inputs adds time-ordered `events` |
| `scores` | `players: PlayerScore[]` |
| `finished` | `lastSeq` or `null`, plus `quit?` |
| `results` | `players: PlayerResult[]` with engine stats and optional `replayIds` keyed by player ID |
| `resume` | `room`, nullable `startAt`, nullable `lastAckSeq`, `ackedInputs`, optional `match` with the load fields |
| `error` | `message` |

Player IDs and session tokens are strings. A custom upload maps difficulty IDs to
normalized millisecond charts. The wire decoders enforce a 5 MiB UTF-8 frame limit.
The chart schemas enforce collection and time bounds, including 50,000 notes per
difficulty. Batches allow up to 128 inputs. Resume allows up to 65,536 inputs under
the same frame limit. The server still needs to enforce per-song time bounds,
cross-batch input order, sequence acknowledgements, authorization and chart IDs.
