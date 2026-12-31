import { afterAll, beforeAll, expect, it } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
/* The real server over a small stand-in for the built site. */
const dir = mkdtempSync(join(tmpdir(), 'r4y-')), page = '<!doctype html>' + 'storm '.repeat(5000), port = 20000 + (process.pid % 20000); let run: ChildProcess;
const ask = (path: string, headers: Record<string, string> = {}) => new Promise<{ code: number; head: Record<string, string>; body: Buffer }>((ok, bad) => { request({ host: '127.0.0.1', port, path, headers }, (r) => { const b: Buffer[] = []; r.on('data', (x) => b.push(x)); r.on('end', () => ok({ code: r.statusCode!, head: r.headers as Record<string, string>, body: Buffer.concat(b) })); }).on('error', bad).end(); });
beforeAll(async () => {
  cpSync(new URL('../server', import.meta.url).pathname, join(dir, 'server'), { recursive: true }); mkdirSync(join(dir, 'dist/learn'), { recursive: true }); writeFileSync(join(dir, 'package.json'), '{"type":"module"}'); writeFileSync(join(dir, 'dist/index.html'), page); writeFileSync(join(dir, 'dist/learn/a.webp'), Buffer.from([1, 2, 3]));
  run = spawn(process.execPath, [join(dir, 'server/serve.mjs')], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1' }, stdio: 'ignore' });
  for (let i = 0; i < 200; i++) { try { await ask('/healthz'); return; } catch { await new Promise((r) => setTimeout(r, 50)); } }
}, 20000);
afterAll(() => { run.kill(); rmSync(dir, { recursive: true, force: true }); });
it('sends each browser the smallest form it can read', async () => {
  const zip = await ask('/', { 'accept-encoding': 'gzip' }); expect(zip.head['content-encoding']).toBe('gzip'); expect(gunzipSync(zip.body).toString()).toBe(page);
  let br = zip; for (let i = 0; i < 100 && br.head['content-encoding'] !== 'br'; i++) { br = await ask('/', { 'accept-encoding': 'gzip, deflate, br' }); await new Promise((r) => setTimeout(r, 20)); } expect(brotliDecompressSync(br.body).toString()).toBe(page);
  const raw = await ask('/'); expect(raw.head['content-encoding']).toBeUndefined(); expect(raw.body.toString()).toBe(page);
});
it('does not send a file again that did not change', async () => {
  for (const p of ['/', '/learn/a.webp']) { const a = await ask(p), b = await ask(p, { 'if-none-match': a.head.etag }), c = await ask(p, { 'if-none-match': 'W/"other"' }); expect(a.head.etag).toMatch(/^W\/"/); expect([b.code, b.body.length, c.code]).toEqual([304, 0, 200]); }
});
