// Zero-dependency static server: `node serve.mjs [port]`
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.bin': 'application/octet-stream' };

export const serve = (port = 0) => new Promise((resolve, reject) => {
  const server = createServer(async (req, res) => {
    try {
      const path = normalize(join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
      if (path !== root && !path.startsWith(root.endsWith(sep) ? root : root + sep)) throw 0;
      const file = path.endsWith(sep) ? join(path, 'index.html') : path;
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' }).end(body);
    } catch { res.writeHead(404).end('not found'); }
  });
  server.once('error', reject).listen(port, '127.0.0.1', () => resolve(server));
});

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = await serve(+(process.argv[2] ?? 5173)).catch(e => { console.error(e.code === 'EADDRINUSE' ? 'Port busy: try `node serve.mjs 5174`' : e.message); process.exit(1); });
  console.log(`Please do not touch → http://localhost:${server.address().port}/`);
}
