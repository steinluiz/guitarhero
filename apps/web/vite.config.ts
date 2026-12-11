import babel from "@rolldown/plugin-babel";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), babel({ presets: [reactCompilerPreset()] })],
  publicDir: "../../public",
  server: {
    proxy: {
      "/ws": { target: `ws://127.0.0.1:${Bun.env.PORT ?? 8080}`, ws: true },
    },
  },
});
