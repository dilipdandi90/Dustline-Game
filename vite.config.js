import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { attachRoomServer, buildLanInfo } from './server/roomServer.js';

function dustlineMultiplayerPlugin() {
  return {
    name: 'dustline-multiplayer-ws',
    configureServer(server) {
      if (!server.httpServer) return;
      attachRoomServer(server.httpServer, { wsPath: '/ws' });
      let cachedInfo = null;
      let cachedAt = 0;
      server.middlewares.use('/api/lan-info', async (req, res) => {
        try {
          if (!cachedInfo || Date.now() - cachedAt > 15000) {
            const addr = server.httpServer.address();
            const port = typeof addr === 'object' && addr ? addr.port : 5173;
            cachedInfo = await buildLanInfo(port);
            cachedAt = Date.now();
          }
          res.setHeader('Content-Type', 'application/json');
          res.setHeader('Access-Control-Allow-Origin', '*');
          res.end(JSON.stringify(cachedInfo));
        } catch {
          res.statusCode = 500;
          res.end(JSON.stringify({ error: 'lan_info_failed' }));
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), dustlineMultiplayerPlugin()],
  server: {
    host: '0.0.0.0',
    port: 5173,
  },
  preview: {
    host: '0.0.0.0',
    port: 4173,
  },
});
