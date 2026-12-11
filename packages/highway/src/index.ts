import { Container, RendererType } from "pixi.js";
import { makeArt } from "./art.ts";
import { Effects } from "./effects.ts";
import { Hud } from "./hud.ts";
import { FrameBudget, Projection } from "./layout.ts";
import { Notes } from "./notes.ts";
import { selectRenderer } from "./renderer.ts";
import { Track } from "./track.ts";
import type { Highway, HighwayOptions } from "./types.ts";

export const createHighway = async ({
  canvas: template,
  software = false,
  backdrop,
  maxDpr = 2,
}: HighwayOptions): Promise<Highway & { canvas: HTMLCanvasElement }> => {
  const budget = new FrameBudget();
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const resolution = () =>
    Math.min(
      window.devicePixelRatio || 1,
      software || budget.economy ? 1 : 2,
      maxDpr,
    );
  // The host declares the self-hosted faces. Resolve them before rasterizing.
  await Promise.allSettled([
    ...[400, 500, 600, 700].map((weight) =>
      document.fonts.load(`${weight} 16px Oswald`),
    ),
    document.fonts.load("400 64px Anton"),
    document.fonts.load('400 24px "Permanent Marker"'),
  ]);
  const { renderer, canvas } = await selectRenderer(
    template,
    resolution(),
    software,
  );
  const art = makeArt(),
    g = new Projection(),
    stage = new Container();
  const canvasBackend = renderer.type === RendererType.CANVAS;
  const track = stage.addChild(new Track(canvasBackend ? backdrop : undefined));
  const effects = new Effects(art, g, software || canvasBackend),
    notes = new Notes(g, art, canvasBackend),
    hud = new Hud(art);
  stage.addChild(
    notes.beatsLayer,
    notes.tails,
    effects.buttons,
    notes.layer,
    effects.layer,
  );
  stage.addChild(hud.layer);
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
    renderer.render(renderOptions);
    observeResolution();
  }
  observeResolution();
  return {
    canvas,
    resize,
    render(f) {
      const idle = f.phase === "idle" || f.phase === "ended";
      effects.reducedMotion = motion.matches;
      if (!software && !budget.economy) {
        budget.observe(f.nowMs, f.phase === "playing" && !f.waiting);
        if (budget.economy) {
          effects.economy = true;
          resize(width, height);
        }
      }
      notes.tails.visible =
        notes.layer.visible =
        notes.beatsLayer.visible =
        hud.layer.visible =
          !idle;
      track.setPower(!idle && f.stats.powerActive);
      if (!idle) notes.draw(f, effects);
      effects.draw(f, idle);
      if (!idle)
        hud.draw(
          f,
          Math.max(0, 1 - (f.nowMs - effects.powerAt) * 0.0015),
          effects.reducedMotion,
        );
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
