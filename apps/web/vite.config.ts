import { fileURLToPath } from "node:url";
import babel from "@rolldown/plugin-babel";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), babel({ presets: [reactCompilerPreset()] })],
  server: {
    // Lets friends join the dev server through an ngrok tunnel. The admin API
    // still requires its token, since tunneled requests arrive from localhost.
    allowedHosts: [".ngrok-free.dev", ".ngrok-free.app", ".ngrok.app"],
    proxy: {
      "/ws": { target: `ws://127.0.0.1:${Bun.env.PORT ?? 8080}`, ws: true },
      "/api": `http://127.0.0.1:${Bun.env.PORT ?? 8080}`,
    },
  },
  build: {
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL("index.html", import.meta.url)),
        admin: fileURLToPath(new URL("admin.html", import.meta.url)),
      },
    },
  },
});
