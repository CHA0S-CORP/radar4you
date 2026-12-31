import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const files = new Map<string, Uint8Array>(), disk = new Map<string, Uint8Array>(); let calls: string[] = [], fault: (n: number, url: string) => Response | Error | null = () => null;
const box = { match: async (u: string) => (disk.has(u) ? new Response(disk.get(u)! as BodyInit) : undefined), put: async (u: string, r: Response) => { disk.set(u, new Uint8Array(await r.arrayBuffer())); }, delete: async (u: string) => disk.delete(u) };
let quota = 1e10;
beforeEach(() => {
  vi.resetModules(); files.clear(); disk.clear(); calls = []; fault = () => null; quota = 1e10;
  vi.stubGlobal('self', { name: 'scans' }); vi.stubGlobal('caches', { open: async () => box }); vi.stubGlobal('navigator', { storage: { estimate: async () => ({ quota }) } });
  vi.stubGlobal('fetch', async (u: string, o: { headers?: { Range?: string }; signal?: AbortSignal }) => {
    calls.push(u); const f = fault(calls.length, u); if (f instanceof Error) throw f; if (f) return f; if (o.signal?.aborted) throw new Error('aborted');
    const b = files.get(u); if (!b) return new Response('', { status: 404 }); const m = /bytes=(\d+)-(\d+)/.exec(o.headers?.Range ?? '');
    return m ? new Response(b.slice(+m[1], +m[2] + 1) as BodyInit, { status: 206 }) : new Response(b as BodyInit);
  });
});
afterEach(() => vi.unstubAllGlobals());
const U = 'https://x.test/a', file = (n: number, s = 1) => Uint8Array.from({ length: n }, (_, i) => (i * 31 + s) & 255), same = (a: Uint8Array | null, b: Uint8Array) => !!a && Buffer.from(a).equals(Buffer.from(b));

test('parallel ranges arrive in order and the second read comes from disk', async () => {
  const n = await import('../src/engine/net'), f = file(3_000_000); files.set(U, f);
  expect(same(await n.fetchCached(U, { p: 0 }, f.length), f)).toBe(true); expect(calls.length).toBe(5);
  await vi.waitFor(async () => expect((await n.cacheInfo()).bytes).toBe(f.length));
  expect(same(await n.fetchCached(U, { p: 0 }, f.length), f)).toBe(true); expect(calls.length).toBe(5);
});
test('server errors, dropped connections and short reads are retried', async () => {
  const n = await import('../src/engine/net'), f = file(1000); files.set(U, f);
  for (const bad of [() => new Response('', { status: 503 }), () => new TypeError('Failed to fetch'), () => new Response(f.slice(0, 10) as BodyInit, { status: 206 })]) {
    calls = []; fault = (k) => (k < 3 ? bad() : null);
    const parts = []; for await (const p of n.download(U, f.length, 0, { p: 0 })) parts.push(p);
    expect(same(n.join(parts), f)).toBe(true); expect(calls.length).toBe(3);
  }
});
test('a missing file fails at once, and a dead server gives up after three tries', async () => {
  const n = await import('../src/engine/net');
  await expect(n.fetchCached(U, { p: 0 }, 10)).rejects.toThrow('no longer on the server'); expect(calls.length).toBe(1);
  calls = []; fault = () => new TypeError('Failed to fetch'); await expect(n.fetchCached(U, { p: 0 }, 10)).rejects.toThrow(); expect(calls.length).toBe(3);
});
test('the least recently used file is dropped when space runs out', async () => {
  quota = 5000; const n = await import('../src/engine/net'); // budget is 40%: 2000 bytes
  let t = 1000; const now = vi.spyOn(Date, 'now').mockImplementation(() => (t += 10));
  await n.keep(U + 1, file(900)); await n.keep(U + 2, file(900)); await n.cached(U + 1); await n.keep(U + 3, file(900));
  expect(await n.cached(U + 2)).toBeNull(); expect(same(await n.cached(U + 1), file(900))).toBe(true); expect(same(await n.cached(U + 3), file(900))).toBe(true); now.mockRestore();
});
