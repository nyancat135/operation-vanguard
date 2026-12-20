/* Tiny offline static server for the desktop wrapper. It only listens on 127.0.0.1
   with an ephemeral port and serves the built game from the local dist folder. */
const http = require('http');
const fs = require('fs');
const path = require('path');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.gltf': 'model/gltf+json',
  '.glb': 'model/gltf-binary',
  '.bin': 'application/octet-stream',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
};

function safeResolve(root, urlPath) {
  let rel;
  try { rel = decodeURIComponent((urlPath || '/').split('?')[0]); } catch { return null; }
  if (rel.endsWith('/')) rel += 'index.html';
  const full = path.normalize(path.join(root, rel));
  const rootNorm = path.normalize(root + path.sep);
  if (full !== path.normalize(root) && !full.startsWith(rootNorm)) return null;
  return full;
}

function startStaticServer(root) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { 'Content-Type': 'text/plain' });
        res.end('Method not allowed');
        return;
      }
      let full = safeResolve(root, req.url);
      if (!full) { res.writeHead(403, { 'Content-Type': 'text/plain' }); res.end('Forbidden'); return; }
      fs.stat(full, (err, st) => {
        if (!err && st.isDirectory()) full = path.join(full, 'index.html');
        fs.stat(full, (err2, st2) => {
          if (err2 || !st2.isFile()) {
            res.writeHead(404, { 'Content-Type': 'text/plain' });
            res.end('Not found');
            return;
          }
          const ext = path.extname(full).toLowerCase();
          const headers = {
            'Content-Type': MIME[ext] || 'application/octet-stream',
            'Content-Length': st2.size,
            'Cache-Control': 'no-cache',
            'X-Content-Type-Options': 'nosniff',
          };
          res.writeHead(200, headers);
          if (req.method === 'HEAD') { res.end(); return; }
          const stream = fs.createReadStream(full);
          stream.on('error', () => { try { res.destroy(); } catch { /* ignore */ } });
          stream.pipe(res);
        });
      });
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      resolve({ server, port, url: `http://127.0.0.1:${port}/` });
    });
  });
}

module.exports = { startStaticServer, safeResolve, MIME };
