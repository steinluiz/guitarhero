const softwareRenderers =
  /swiftshader|llvmpipe|softpipe|basic render|software|mesa offscreen/i;

function context(failIfMajorPerformanceCaveat: boolean) {
  try {
    return document.createElement("canvas").getContext("webgl", {
      failIfMajorPerformanceCaveat,
    });
  } catch {
    return null;
  }
}

export function detectGpu() {
  const preferred = context(true);
  const gl = preferred ?? context(false);
  if (!gl) return { accelerated: false, reason: "no-webgl", renderer: null };

  let renderer: string | null = null;
  try {
    const debug = gl.getExtension("WEBGL_debug_renderer_info");
    renderer = gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
  } catch {
    // O navegador pode restringir a identificação da GPU.
  } finally {
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
  const accelerated = !!preferred && !softwareRenderers.test(renderer ?? "");
  return { accelerated, reason: accelerated ? null : "software", renderer };
}
