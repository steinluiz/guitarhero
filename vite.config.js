import { defineConfig } from 'vite';
import { attachRooms } from './server/rooms.js';

// O servidor de salas roda dentro do próprio servidor do Vite, na mesma porta (/ws).
const multiplayer = () => ({
  name: 'multiplayer-rooms',
  configureServer(server) {
    if (server.httpServer) attachRooms(server.httpServer);
  },
  configurePreviewServer(server) {
    if (server.httpServer) attachRooms(server.httpServer);
  },
});

export default defineConfig({
  plugins: [multiplayer()],
  server: {
    host: true, // aceita conexões da rede local
    allowedHosts: true, // aceita acesso por túnel (cloudflared/ngrok) para testar com amigos
  },
  preview: {
    host: true,
    allowedHosts: true,
  },
});
