import {
  isWebGLSupported,
  isWebGPUSupported,
  type Renderer,
  WebGLRenderer,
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
  software = false,
) {
  let canvas = template;
  let cause: unknown;
  const backends = software
    ? (["canvas", "webgl", "webgpu"] as const)
    : (["webgl", "webgpu", "canvas"] as const);
  for (const backend of backends) {
    let renderer: Renderer | undefined;
    try {
      if (backend === "webgl" && !isWebGLSupported()) continue;
      if (backend === "webgpu" && !(await isWebGPUSupported())) continue;
      // Keep fallback implementations out of the default WebGL download.
      const Backend =
        backend === "webgl"
          ? WebGLRenderer
          : backend === "webgpu"
            ? (await import("./backends/webgpu.ts")).WebGPURenderer
            : (await import("./backends/canvas.ts")).CanvasRenderer;
      renderer = new Backend();
      await renderer.init({
        canvas,
        resolution,
        antialias: false,
        backgroundAlpha: 0,
      });
      if (canvas !== template) template.replaceWith(canvas);
      canvas.dataset.backend = backend;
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
