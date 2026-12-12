# Palco · game direction

Palco is a five-lane rhythm game to play with a keyboard or controller, alone or in a room. The goal is to feel the beat and still be able to read the next note after a miss. The interface speaks English by default and Brazilian Portuguese on request; both languages get the same layout and tone. Update this contract together with changes to interaction, look or frame budget.

## Stage rules

- The music drives the simulation. `SongClock` keeps the chart, audio, input and image offsets apart. The inclusive ±120 ms window already accepts early hits. Don't hold on to a hit outside the window to turn it into a later hit. Replays and the server get the same effective time as the client.
- A/S/J/K/L and 1–5 represent the same five lanes. Pressing gives physical feedback, even for a tap between two frames. Holding keeps the button lit; releasing ends the sustain. Only judgment confirms a hit. The target doesn't move.
- A timing miss erases the note. An empty press breaks the streak and gets a local and audible warning, without shifting the whole highway. The song's audio has priority; don't double each note with an artificial click.
- Completed phrases charge 25% power. At 50%, the charge shows as cyan rails mirrored on the edges of the highway, with a center mark and a spark on top; show Space next to the rail. During power, light up the rails, the center of the highway and the multiplier without recoloring the five lanes. Completing a phrase drops a lightning bolt on each lane of its last chord, with a flash behind the neck and a thunderclap.
- Solo pauses with Esc and resumes with a countdown. Multiplayer confirms leaving and doesn't pause the group. Recording keeps the same input timing. The video stays visible and mounted between screens.

## Visual language

- An amp top in the menu, a guitar neck in the game. Charcoal background, brushed steel panels, ivory for text. Reserve fire for the brand and the main action; orange for selection and focus, gold for score, cyan for power, red for errors. No texture over letters or notes.
- Anton for numbers and impact titles; Permanent Marker for annotations and gestures; Oswald for commands; Inter for instructions. Spacing in multiples of 4 px. Thin borders and short corners. Selection doesn't rely on color alone: underline, outline or side mark. Keyboard focus is always visible.
- Pick song → difficulty → play. Cover and artist identify the selection. Chart tools stay close but secondary. Help, calibration and language don't compete with the stage. In the results, show score, accuracy, longest streak, hits and misses before the rematch.
- In game: first notes and the strike line, then score and streak, then the power charge built into the rails, and last video, volume and shortcuts. Don't use floating cards for score, combo or power. On narrow screens the video sits above the highway and the indicators orbit the highway without covering the targets. System notices never overlap the notes.
- The score is a slanted signature in the negative space left of the neck: handwritten label, big number and a red stroke. Combo and multiplier live on the right as an ink splash; the splash only grows when the multiplier changes, it doesn't pulse for no reason. No circle, ten dots, empty box or the word “turbo”.
- The menu is a paper setlist taped over a concert photo; the selection uses a strip of black ink, the difficulty a light cut-out, and the main button a yellow brushstroke with a red shadow. The results use the same paper as a ticket/setlist sheet, so the screens belong to the same world.
- The strip under the title summarizes the number of notes in 80 slices of the selected chart, not the audio volume. The difficulty must change the drawing along with the note total.
- On the target, a press compresses the button for 58 ms; a hit lights it for 100 ms and gives the neck a short punch (a zoom around the strike line, so the targets stay put). Each player picks the strength of that punch in Settings: off, light, medium or strong. Amber signals a missed note and red an empty press. With reduced motion, keep the contrast without compression, punch, lightning, splashes or particles.
- From 20 hits on, split early, centered (±35 ms) and late hits in the results. This band is feedback only. Suggest an audio adjustment from the median only if the rounded deviation reaches 8 ms and the two extremes don't both exceed 25% of the hits. Never apply it without confirmation.

## Response budget

- One visual update per available frame, without waiting for React, the network or sound. Judge by the original timestamp, not by the frame duration. Phase transitions don't wait for the 250 ms statistics sampling.
- Target on accelerated hardware at 60 Hz: p95 frame interval ≤ 20 ms and visual response on the first available frame. Also measure p99, dispatch, judgment and submit-to-renderer delays. Submitting doesn't measure physical presentation. Repeat at DPR 1/2 and keep software and hardware apart.
- Reuse sprites, textures and counters. Cut decoration and resolution before sacrificing readability, accuracy or simulation rate. Reduced motion keeps the static cues. Still screens don't need a draw loop.
- Validate with `bun run bench:play` and a match on real hardware with audio. The [current screenshots](docs/research/ui-screenshots) are produced by the E2E; the historical comparisons in `highway-screenshots` don't represent the current interface.

## Visual credits

- The crowd photo in `apps/web/src/ui/print/show.webp` derives from a public Unsplash photo, used as a duotone background texture: `https://images.unsplash.com/photo-1524368535928-5b5e00ddc76b?w=2240&q=88`. It isn't used as song cover art or as video content.
- The wordmark, the tape, the paper, the brushstrokes, the multipliers and the highway effects are drawn for Palco; they aren't assets from Guitar Hero, Guitar Flash or Clone Hero.
