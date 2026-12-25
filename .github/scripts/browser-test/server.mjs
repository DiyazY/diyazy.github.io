// Tiny static server for the built site, shaped like GitHub Pages:
// /dir/ -> /dir/index.html, /dir -> 301 to /dir/, /page -> /page.html,
// unknown -> 404.html (404).
// Listens on 127.0.0.1 only. Usage: node server.mjs <site dir> <port>
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';

const root = resolve(process.argv[2] || '_site');
const port = Number(process.argv[3] || 4173);
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.mp4': 'video/mp4', '.pdf': 'application/pdf',
};

async function isFile(p) {
  try { return (await stat(p)).isFile(); } catch { return false; }
}

async function find(urlPath) {
  const rel = normalize(decodeURIComponent(urlPath)).replace(/^([/\\])+/, '');
  const base = join(root, rel);
  if (base !== root && !base.startsWith(root + sep)) return null; // no ../ escapes
  for (const p of [base, join(base, 'index.html'), base + '.html']) {
    if (await isFile(p)) return p;
  }
  return null;
}

createServer(async (req, res) => {
  try {
    const { pathname, search } = new URL(req.url, 'http://localhost');
    let file = await find(pathname);
    if (file && !pathname.endsWith('/') && file.endsWith(sep + 'index.html') && !pathname.endsWith('/index.html')) {
      res.writeHead(301, { location: `${pathname}/${search}` });
      res.end();
      return;
    }
    let status = 200;
    if (!file) { file = join(root, '404.html'); status = 404; }
    const body = await readFile(file);
    res.writeHead(status, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(body);
  } catch (err) {
    res.writeHead(500, { 'content-type': 'text/plain' });
    res.end(String(err));
  }
}).listen(port, '127.0.0.1', () => console.log(`serving ${root} on http://127.0.0.1:${port}`));
