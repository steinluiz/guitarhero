import { Container, Graphics, PerspectiveMesh, WebGLRenderer } from "pixi.js";
import { makeArt } from "./art.ts";
import { Effects } from "./effects.ts";
import { Hud } from "./hud.ts";
import { depthScale, POWER, Projection } from "./layout.ts";
import { Notes } from "./notes.ts";
import type { CreateHighway } from "./types.ts";

export const createHighway: CreateHighway = async ({ canvas, maxDpr = 2 }) => {
  const resolution = () => Math.min(window.devicePixelRatio || 1, 2, maxDpr);
  const renderer = new WebGLRenderer();
  await renderer.init({
    canvas,
    resolution: resolution(),
    backgroundAlpha: 0,
    antialias: false,
  });
  const art = makeArt(),
    g = new Projection(),
    stage = new Container();
  const surface = stage.addChild(
    new PerspectiveMesh({ texture: art.surface, verticesX: 2, verticesY: 24 }),
  );
  const dividers = stage.addChild(new Graphics());
  const powered = stage.addChild(new Graphics());
  const effects = new Effects(art, g),
    notes = new Notes(g, art),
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
    const far = depthScale(1),
      near = depthScale(-0.12),
      top = g.y(far),
      bottom = g.y(near);
    surface.setCorners(
      g.x(far, -1),
      top,
      g.x(far, 1),
      top,
      g.x(near, 1),
      bottom,
      g.x(near, -1),
      bottom,
    );
    dividers.clear();
    powered.clear();
    for (let i = 0; i <= 5; i++) {
      const x = -1 + 0.4 * i,
        rail = i === 0 || i === 5;
      dividers
        .moveTo(g.x(far, x), top)
        .lineTo(g.x(near, x), bottom)
        .stroke({ color: 0xffffff, width: 1, alpha: rail ? 0.35 : 0.08 });
      if (rail) {
        for (const [size, alpha] of [
          [15, 0.035],
          [9, 0.055],
          [5, 0.13],
          [3, 1],
        ] as const)
          powered
            .moveTo(g.x(far, x), top)
            .lineTo(g.x(near, x), bottom)
            .stroke({ color: POWER, width: size, alpha });
      }
    }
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
      powered.visible = !idle && f.stats.powerActive;
      if (!idle) notes.draw(f, effects);
      effects.draw(f, idle);
      if (!idle)
        hud.draw(f, Math.max(0, 1 - (f.nowMs - effects.powerAt) * 0.0015));
      renderer.render(renderOptions);
    },
    pushEvents: (events, now) => effects.push(events, now),
    pressLane: (lane, now) => effects.press(lane, now),
    destroy() {
      stage.destroy({ children: true });
      art.destroy();
      renderer.destroy();
    },
  };
};
export type {
  CreateHighway,
  Highway,
  HighwayFrame,
  HighwayOptions,
  HighwayPhase,
  ScoreboardEntry,
} from "./types.ts";
