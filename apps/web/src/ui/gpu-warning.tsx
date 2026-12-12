import { useState } from "react";
import { ui } from "../i18n/index.ts";

const dismissKey = "palco.gpuWarningDismissed";

export function GpuWarning() {
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(dismissKey) === "1";
    } catch {
      return false;
    }
  });
  if (dismissed) return null;
  return (
    <div className="gpu-warning" role="alert">
      <span>
        <b>{ui.gpuOff}</b> {ui.gpuHint}
      </span>
      <button
        type="button"
        className="ghost"
        aria-label={ui.dismissWarning}
        onClick={() => {
          setDismissed(true);
          try {
            localStorage.setItem(dismissKey, "1");
          } catch {
            // The warning stays dismissed on this page if storage is blocked.
          }
        }}
      >
        ×
      </button>
    </div>
  );
}
