import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./ui/app.tsx";
import { GpuWarning } from "./ui/gpu-warning.tsx";

const root = document.getElementById("root");
if (root)
  createRoot(root).render(
    <StrictMode>
      <GpuWarning />
      <App />
    </StrictMode>,
  );
