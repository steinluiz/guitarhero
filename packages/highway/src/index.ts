import { Container, RendererType } from "pixi.js";
import { makeArt } from "./art.ts";
import { Effects } from "./effects.ts";
import { Hud } from "./hud.ts";
import { Projection } from "./layout.ts";
import { Notes } from "./notes.ts";
import { selectRenderer } from "./renderer.ts";
import { Track } from "./track.ts";
import type { Highway, HighwayOptions } from "./types.ts";

export const createHighway = async ({
  canvas: template,
  maxDpr = 2,
}: HighwayOptions): Promise<Highway & { canvas: HTMLCanvasElement }> => {
  const resolution = () => Math.min(window.devicePixelRatio || 1, 2, maxDpr);
  // Use any faces declared by the host before baking glyphs into atlases.
  await Promise.all([
    ...[500, 600, 700, 800].flatMap((weight) => [
      document.fonts.load(`${weight} 16px Inter`).catch(() => []),
      document.fonts.load(`${weight} 16px Oswald`).catch(() => []),
    ]),
    document.fonts.load('400 16px "Metal Mania"').catch(() => []),
  ]);
  const { renderer, canvas } = await selectRenderer(template, resolution());
  const art = makeArt(),
    g = new Projection(),
    stage = new Container();
  const track = stage.addChild(new Track());
  const effects = new Effects(art, g),
    notes = new Notes(g, art, renderer.type === RendererType.CANVAS),
    hud = new Hud();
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

export { HighwayUnsupportedError } from "./renderer.ts";
export type {
  CreateHighway,
  Highway,
  HighwayFrame,
  HighwayOptions,
  HighwayPhase,
  ScoreboardEntry,
} from "./types.ts";
