import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { attachRoomServer, buildLanInfo } from './server/roomServer.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distDir = path.join(__dirname, 'dist');
const PORT = Number(process.env.PORT) || 3001;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

let cachedLanInfo = null;
let cachedAt = 0;

const server = http.createServer(async (req, res) => {
  const reqPath = (req.url || '/').split('?')[0];

  if (reqPath === '/api/lan-info') {
    if (!cachedLanInfo || Date.now() - cachedAt > 15000) {
      cachedLanInfo = await buildLanInfo(PORT);
      cachedAt = Date.now();
    }
    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    res.end(JSON.stringify(cachedLanInfo));
    return;
  }

  let filePath = path.join(distDir, reqPath === '/' ? 'index.html' : reqPath);
  if (!filePath.startsWith(distDir)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(distDir, 'index.html');
  }

  if (!fs.existsSync(filePath)) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Build not found. Run "npm run build" first.');
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
  fs.createReadStream(filePath).pipe(res);
});

attachRoomServer(server, { wsPath: '/ws' });

server.listen(PORT, '0.0.0.0', async () => {
  const info = await buildLanInfo(PORT);
  console.log('\n=================================================');
  console.log('  DUSTLINE // TACTICAL FPS HOTSPOT & LAN SERVER');
  console.log('=================================================');
  console.log(`  Local:   http://localhost:${PORT}`);
  for (const u of info.urls) {
    console.log(`  ${u.label.padEnd(18)} ${u.url}`);
  }
  console.log('-------------------------------------------------');
  console.log('  Connect friends to your Hotspot / Wi-Fi, open');
  console.log('  the URL above, and share your 4-digit passcode!');
  console.log('=================================================\n');
});
