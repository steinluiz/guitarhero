import { autoDetectRenderer, type RendererPreference } from "pixi.js";

export class HighwayUnsupportedError extends Error {
  override readonly name = "HighwayUnsupportedError";

  constructor(cause?: unknown) {
    super("Seu navegador não conseguiu iniciar a pista de guitarra.", {
      cause,
    });
  }
}

export async function selectRenderer(
  canvas: HTMLCanvasElement,
  resolution: number,
) {
  const preferences: RendererPreference[] = ["webgl", "webgpu", "canvas"];
  let cause: unknown;
  for (const backend of preferences) {
    try {
      // Pixi probes support, then initializes only the first matching backend.
      // Separate attempts also cover a successful probe followed by failed init.
      return await autoDetectRenderer({
        preference: [backend],
        canvas,
        resolution,
        antialias: false,
        backgroundAlpha: 0,
      });
    } catch (error) {
      cause = error;
    }
  }
  throw new HighwayUnsupportedError(cause);
}
