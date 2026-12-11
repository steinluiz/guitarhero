import { Container, RendererType } from "pixi.js";
import { makeArt } from "./art.ts";
import { Effects } from "./effects.ts";
import { Hud } from "./hud.ts";
import { Projection } from "./layout.ts";
import { Notes } from "./notes.ts";
import { selectRenderer } from "./renderer.ts";
import { Track } from "./track.ts";
import type { CreateHighway } from "./types.ts";

export const createHighway: CreateHighway = async ({ canvas, maxDpr = 2 }) => {
  const resolution = () => Math.min(window.devicePixelRatio || 1, 2, maxDpr);
  // Use any Inter faces declared by the host before baking glyphs into atlases.
  await Promise.all(
    [500, 600, 700, 800].map((weight) =>
      document.fonts.load(`${weight} 16px Inter`).catch(() => []),
    ),
  );
  const renderer = await selectRenderer(canvas, resolution());
  const art = makeArt(),
    g = new Projection(),
    stage = new Container();
  const track = stage.addChild(new Track());
  const effects = new Effects(art, g),
    notes = new Notes(g, art, renderer.type === RendererType.CANVAS),
    hud = new Hud(art);
  stage.addChild(
    notes.beatsLayer,
    effects.buttons,
    notes.layer,
    effects.layer,
    hud.layer,
  );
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
    track.resize(w, h, ratio, g);
  }
  const bounds = canvas.getBoundingClientRect();
  resize(bounds.width, bounds.height);
  return {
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
      if (!idle)
        hud.draw(f, Math.max(0, 1 - (f.nowMs - effects.powerAt) * 0.0015));
      renderer.render(renderOptions);
    },
    pushEvents: (events, now) => effects.push(events, now),
    pressLane: (lane, now) => effects.press(lane, now),
    destroy() {
      track.release();
      stage.destroy({ children: true });
      art.destroy();
      renderer.destroy();
    },
  };
};

export { HighwayUnsupportedError } from "./renderer.ts";
export type {
  CreateHighway,
  Highway,
  HighwayFrame,
  HighwayOptions,
  HighwayPhase,
  ScoreboardEntry,
} from "./types.ts";
