import {
  CanvasRenderer,
  isWebGLSupported,
  isWebGPUSupported,
  type Renderer,
  WebGLRenderer,
  WebGPURenderer,
} from "pixi.js";

export class HighwayUnsupportedError extends Error {
  override readonly name = "HighwayUnsupportedError";

  constructor(cause?: unknown) {
    super("Seu navegador não conseguiu iniciar a pista de guitarra.", {
      cause,
    });
  }
}

export async function selectRenderer(
  template: HTMLCanvasElement,
  resolution: number,
) {
  let canvas = template;
  let cause: unknown;
  for (const backend of ["webgl", "webgpu", "canvas"] as const) {
    let renderer: Renderer | undefined;
    try {
      if (backend === "webgl" && !isWebGLSupported()) continue;
      if (backend === "webgpu" && !(await isWebGPUSupported())) continue;
      renderer =
        backend === "webgl"
          ? new WebGLRenderer()
          : backend === "webgpu"
            ? new WebGPURenderer()
            : new CanvasRenderer();
      await renderer.init({
        canvas,
        resolution,
        antialias: false,
        backgroundAlpha: 0,
      });
      if (canvas !== template) template.replaceWith(canvas);
      return { renderer, canvas };
    } catch (error) {
      cause = error;
      // A partially initialized Pixi system may itself throw on destroy. Give
      // the other systems (including events and context) their teardown too.
      if (renderer) {
        for (const system of [...renderer.runners.destroy.items].reverse()) {
          try {
            system.destroy(false);
          } catch {
            /* init did not complete */
          }
        }
        renderer.runners.destroy.removeAll();
        renderer.destroy();
      }
      canvas = template.cloneNode(false) as HTMLCanvasElement;
    }
  }
  throw new HighwayUnsupportedError(cause);
}
