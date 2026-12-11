import { Container, RendererType } from "pixi.js";
import { makeArt } from "./art.ts";
import { Effects } from "./effects.ts";
import { Hud } from "./hud.ts";
import { Projection } from "./layout.ts";
import { ElectricRails } from "./electric.ts";
import { Lightning } from "./lightning.ts";
import { Notes } from "./notes.ts";
import { selectRenderer } from "./renderer.ts";
import { Track } from "./track.ts";
import type { Highway, HighwayFrame, HighwayOptions } from "./types.ts";

export const createHighway = async ({
  canvas: template,
  maxDpr = 2,
  hitShake = () => 1,
}: HighwayOptions): Promise<Highway & { canvas: HTMLCanvasElement }> => {
  const resolution = () => Math.min(window.devicePixelRatio || 1, 2, maxDpr);
  // The host declares the self-hosted faces. Resolve them before rasterizing.
  await Promise.allSettled([
    ...[400, 500, 600, 700].map((weight) =>
      document.fonts.load(`${weight} 16px Oswald`),
    ),
    document.fonts.load('400 140px "Metal Mania"'),
  ]);
  const { renderer, canvas } = await selectRenderer(template, resolution());
  const art = makeArt(),
    g = new Projection(),
    stage = new Container(),
    lightning = new Lightning(g, art.glow),
    neck = stage.addChild(new Container());
  // The sky lights up behind the neck; the bolts land on its buttons.
  stage.addChildAt(lightning.sky, 0);
  let phraseAt = -Infinity;
  const track = neck.addChild(new Track());
  const rails = new ElectricRails(g);
  neck.addChild(rails.layer);
  const effects = new Effects(art, g),
    notes = new Notes(g, art, renderer.type === RendererType.CANVAS),
    hud = new Hud(art);
  neck.addChild(notes.beatsLayer, effects.buttons, notes.layer, effects.layer);
  stage.addChild(lightning.layer, hud.layer);
  const renderOptions = { container: stage };
  let width = 0,
    height = 0,
    dpr = 0;
  function resize(w: number, h: number) {
    w = Math.max(1, w);
    h = Math.max(1, h);
    const ratio = resolution();
    if (width === w && height === h && dpr === ratio) return;
    width = w;
    height = h;
    dpr = ratio;
    renderer.resize(w, h, ratio);
    g.resize(w, h);
    hud.resize(w, h, g);
    lightning.resize(w, h);
    track.resize(w, h, ratio, g);
  }
  const bounds = canvas.getBoundingClientRect();
  resize(bounds.width, bounds.height);
  let resolutionQuery: MediaQueryList;
  function observeResolution() {
    resolutionQuery = window.matchMedia(
      `(resolution: ${window.devicePixelRatio}dppx)`,
    );
    resolutionQuery.addEventListener("change", onResolutionChange, {
      once: true,
    });
  }
  function onResolutionChange() {
    resize(width, height);
    observeResolution();
  }
  observeResolution();
  return {
    canvas,
    resize,
    render(f) {
      const idle = f.phase === "idle" || f.phase === "ended";
      notes.layer.visible =
        notes.beatsLayer.visible =
        hud.layer.visible =
          !idle;
      track.setPower(!idle && f.stats.powerActive);
      if (!idle) notes.draw(f, effects);
      effects.draw(f, idle);
      if (effects.phraseAt !== phraseAt) {
        phraseAt = effects.phraseAt;
        if (!idle)
          lightning.strike(lastChord(f.notes, effects.phraseIndex), f.nowMs);
      }
      rails.draw(f.nowMs, f.stats.powerActive, idle);
      lightning.draw(f.nowMs, idle);
      // Scale the neck around the strike line so the buttons stay put.
      neck.pivot.set(g.cx, g.strikeY);
      neck.scale.set(effects.punch(f.nowMs, idle, hitShake()));
      neck.position.set(g.cx + effects.shake(f.nowMs, idle), g.strikeY);
      if (!idle)
        hud.draw(f, Math.max(0, 1 - (f.nowMs - effects.powerAt) * 0.0015));
      renderer.render(renderOptions);
    },
    pushEvents: (events, now) => effects.push(events, now),
    pressLane: (lane, now) => effects.press(lane, now),
    destroy() {
      resolutionQuery.removeEventListener("change", onResolutionChange);
      track.release();
      stage.destroy({ children: true });
      art.destroy();
      renderer.destroy();
    },
  };
};

/** Lanes of the final chord of a star phrase, where its lightning lands. */
function lastChord(
  notes: HighwayFrame["notes"],
  phrase: number,
): readonly number[] {
  let lanes: number[] = [],
    t = -Infinity;
  for (const n of notes) {
    if (n.starPhrase !== phrase) continue;
    if (n.t > t) {
      t = n.t;
      lanes = [];
    }
    if (n.t === t) lanes.push(n.lane);
  }
  return lanes;
}

export { HighwayUnsupportedError } from "./renderer.ts";
export type {
  CreateHighway,
  Highway,
  HighwayFrame,
  HighwayOptions,
  HighwayPhase,
  ScoreboardEntry,
} from "./types.ts";
