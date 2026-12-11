import { useState } from "react";
import { ui } from "../i18n/pt-BR.ts";
import { browserStorage } from "../storage/index.ts";

// There is no official API to ask whether the browser draws with the GPU, so
// combine two WebGL hints: a context refused under failIfMajorPerformanceCaveat
// and a renderer name that names a software rasterizer.
const SOFTWARE_RENDERERS =
  /swiftshader|llvmpipe|softpipe|basic render|software|mesa offscreen/i;
const DISMISS_KEY = "palco.gpuWarningDismissed";

function webgl(options?: WebGLContextAttributes) {
  try {
    return document.createElement("canvas").getContext("webgl", options);
  } catch {
    return null;
  }
}

function rendererName(gl: WebGLRenderingContext): string | null {
  try {
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    return String(
      gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER),
    );
  } catch {
    return null;
  }
}

export function hardwareAccelerated(): boolean {
  const gl = webgl({ failIfMajorPerformanceCaveat: true });
  if (!gl) {
    const any = webgl();
    console.warn("[gpu] Sem aceleração de hardware:", {
      reason: any ? "software" : "no-webgl",
      renderer: any ? rendererName(any) : null,
    });
    return false;
  }
  const renderer = rendererName(gl);
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  if (renderer && SOFTWARE_RENDERERS.test(renderer)) {
    console.warn("[gpu] Sem aceleração de hardware:", { renderer });
    return false;
  }
  return true;
}

function initiallyVisible() {
  try {
    if (browserStorage("localStorage")?.getItem(DISMISS_KEY) === "1")
      return false;
  } catch {
    // blocked storage: show the warning anyway
  }
  return !hardwareAccelerated();
}

export function GpuWarning() {
  const [visible, setVisible] = useState(initiallyVisible);
  if (!visible) return null;
  return (
    <div className="gpu-warning" role="alert">
      <span>
        <b>{ui.gpuOff}</b> {ui.gpuHelp} <em>{ui.gpuSetting}</em> {ui.gpuRestart}
      </span>
      <button
        type="button"
        className="ghost"
        aria-label={ui.gpuDismiss}
        onClick={() => {
          setVisible(false);
          try {
            browserStorage("localStorage")?.setItem(DISMISS_KEY, "1");
          } catch {
            // ignore
          }
        }}
      >
        ×
      </button>
    </div>
  );
}
