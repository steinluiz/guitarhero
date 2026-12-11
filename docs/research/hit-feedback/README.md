# Note hit feedback

Open **Efeitos de acerto** in the game sidebar. The profile, decoration switch and pick volume are saved with the existing player settings. Balanced (**Equilibrado**) is the default. The pick volume starts at zero.

Physical input drives compression. A locally confirmed hit starts the core, glow, impulse and sparks in the existing Pixi frame. All five lanes can peak together. A judged gem disappears and its shrinking contact highlight remains on the receptor. The engine has one successful judgment grade. Every accepted hit uses that confirmation. A successful sustain sets a completion flag at the engine's existing tail deadline. Early key-up cuts the channel and fades its glow. On multiplayer restore, the renderer finds any held tails in the replacement chart.

## Tuning

In a development build, edit the live object in the browser console. Preset names are case-sensitive.

```js
__GH_FEEDBACK__.preset("Energetic")
Object.assign(__GH_FEEDBACK__.config, { glowIntensity: 0.5, particleCount: 3 })
__GH_FEEDBACK__.preset("Balanced")
```

| Parameter | Meaning |
| --- | --- |
| impactIntensity, impactDuration | Peak core opacity and contact lifetime in ms |
| impulseDepth, impulseDuration | Extra vertical compression as a fraction of height, and decay in ms |
| receptorCompression, receptorRebound, pressTravel | Held height reduction, recovery in ms and downward travel in receptor radii |
| glowIntensity, glowDuration, glowRadius | Peak opacity, sparse-hit lifetime in ms and diameter multiplier |
| particleCount, particleLifetime, particleVelocity | Sparse-hit spark budget, nominal lifetime in ms and travel multiplier |
| sustainIntensity, sustainParticleInterval | Held glow and inward spark opacity, and spacing between sparks in ms |
| releaseDuration, interruptionDuration, missDuration | Completion pulse, early-release fade and miss dimming in ms |
| adaptiveDensity | Enable the one-second global and per-lane hit windows |
| densityParticles, densityGlowMs, densityStrength | Four tier values, ordered sparse through dense. Replace the whole array when tuning. Glow and count are relative to the Balanced baseline. |
| decorativeEffects | Enable the colored glow and sparks. Mechanical and core confirmation work with this off. System reduced motion also suppresses the extra impulse. |
| hitSoundVolume | Optional pick volume from 0 to 1. The precomputed 24 ms noise transient uses a separate, low-gain path on the existing effects audio context. |

## Development test

Run `bun run --filter @gh/highway demo` and open the printed URL with `?feedback`. Click **Tocar do início** for repeating 12-second sections. Each section includes an isolated yellow tap, a completed green sustain, an interrupted orange sustain, two- and three-lane chords, a 5/s repeated lane, 10/s and 15/s alternating lanes, a 20/s repeated lane and a return to sparse play. Use A/S/J/K/L in the gaps to test empty presses. Without the query, the demo plays its original Mr. Brightside chart.

For frozen views, use `highwayDemo.show("playing", 3900)` for the chord and `highwayDemo.show("playing", 3930)` for its decay. For the isolated CPU benchmark, run `[30,60,144].map(highwayDemo.benchmark)`. Each cadence measures 24,000 frames in 240-frame batches after warm-up, driving 20 accepted hits/s on one lane. The timer includes event ingestion and Pixi object updates. GPU submission, compositing and audio are outside the timed section.

The saved crops show the original and Balanced three-note chord at contact. Both use the same chart, engine and viewport.

## Measurements on the available host

Headless Chromium, AMD EPYC virtual CPU, WebGL2, DPR 1, 850 × 686 canvas. At simulated 30/60/144 Hz the original feedback update averaged 0.0376/0.0292/0.0267 ms per frame. Balanced averaged 0.0042/0.0031/0.0022 ms. The 60 Hz p95 of batch means was 0.0050 ms for Balanced. These figures measure the JavaScript feedback path.

In a separate 12-second animated pattern on this virtual host, the original and Balanced median rAF intervals were 66.6 and 66.8 ms. Their p95 intervals were 116.7 and 183.3 ms. Both runs stalled for over a second. This whole-frame measurement did not establish stable interactive frame delivery. Physical input latency, audio monitoring and long-session comfort still require playtesting on a hardware-accelerated display.
