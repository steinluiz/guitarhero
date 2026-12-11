import { useState } from "react";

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
        <b>Aceleração de hardware desligada.</b> Ative a aceleração gráfica no
        navegador para jogar com mais fluidez.
      </span>
      <button
        type="button"
        className="ghost"
        aria-label="Fechar aviso"
        onClick={() => {
          setDismissed(true);
          try {
            localStorage.setItem(dismissKey, "1");
          } catch {
            // O aviso continua fechado nesta página se o armazenamento estiver bloqueado.
          }
        }}
      >
        ×
      </button>
    </div>
  );
}
