import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { detectGpu } from "./gpu.ts";
import { App } from "./ui/app.tsx";

const root = document.getElementById("root");
const gpu = detectGpu();
if (!gpu.accelerated) console.warn("[gpu] Sem aceleração de hardware:", gpu);
if (root)
  createRoot(root).render(
    <StrictMode>
      <App accelerated={gpu.accelerated} />
    </StrictMode>,
  );
