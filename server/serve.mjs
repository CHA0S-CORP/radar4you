import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { brotliCompress, constants, gzip } from 'node:zlib';
import { promisify } from 'node:util';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { relay } from './relay.mjs';
import { createPush } from './push.mjs';
import { cacheFor } from './cache.mjs';
import { permissions, policy } from './policy.mjs';

const root = fileURLToPath(new URL('../dist', import.meta.url)), port = +(process.env.PORT ?? 4173), host = process.env.HOST ?? '127.0.0.1';
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.woff': 'font/woff', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.md': 'text/plain; charset=utf-8', '.txt': 'text/plain; charset=utf-8' };
const squeeze = promisify(gzip), tight = promisify(brotliCompress), files = new Map();
/** Each file is read once, since a release never changes under a running server. */
async function load(file) {
  let f = files.get(file); if (f) return f;
  const raw = await readFile(file); f = { raw, zip: /\.(html|js|css|json|svg|webmanifest|md|txt)$/.test(file) ? await squeeze(raw) : null }; f.tag = `"${createHash('sha1').update(raw).digest('base64url')}"`; files.set(file, f);
  // Brotli is a fifth smaller but takes seconds for the large files, so gzip goes out until it is ready
  if (f.zip) tight(raw, { params: { [constants.BROTLI_PARAM_SIZE_HINT]: raw.length } }).then((b) => { f.br = b; }, () => {});
  return f;
}
const push = createPush();
const server = http.createServer(async (req, res) => {
  let path; try { path = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.statusCode = 400; return res.end(); }
  res.setHeader('x-content-type-options', 'nosniff'); res.setHeader('referrer-policy', 'strict-origin-when-cross-origin');
  if (path === '/healthz') { try { await load(join(root, 'index.html')); return res.end('ok'); } catch { res.statusCode = 503; return res.end('The site files are missing.'); } }
  if (path === '/relay') return relay(req, res);
  if (path.startsWith('/push/')) return push.handle(req, res);
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.statusCode = 405; return res.end(); }
  res.setHeader('content-security-policy', policy); res.setHeader('permissions-policy', permissions);
  const file = normalize(join(root, path === '/' ? 'index.html' : path));
  if (!file.startsWith(root + sep)) { res.statusCode = 403; return res.end(); }
  try {
    const f = await load(file), ext = extname(file); let b = f.raw;
    const takes = req.headers['accept-encoding'] ?? '';
    if (f.br && /\bbr\b/.test(takes)) { b = f.br; res.setHeader('content-encoding', 'br'); } else if (f.zip && /\bgzip\b/.test(takes)) { b = f.zip; res.setHeader('content-encoding', 'gzip'); }
    if (f.zip) res.setHeader('vary', 'accept-encoding');
    res.setHeader('content-type', types[ext] ?? 'application/octet-stream'); const keep = cacheFor(path); if (keep) res.setHeader('cache-control', keep);
    // A file that did not change is not sent again. The mark is weak because one file goes out in several encodings
    res.setHeader('etag', `W/${f.tag}`); if ((req.headers['if-none-match'] ?? '').includes(f.tag)) { res.statusCode = 304; return res.end(); }
    res.end(b);
  }
  catch { res.statusCode = 404; res.end('Not found'); }
});
server.requestTimeout = 15000; server.headersTimeout = 10000; server.maxConnections = 500;
server.listen(port, host, () => console.log(`Radar4You on http://${host}:${port}`));
