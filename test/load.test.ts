import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { gzipSync } from 'node:zlib';
import * as k from './loadkit';
import { app, archive, calls, disk, engine, feed, files, net, pieces, place, volume, wait } from './loadkit';

beforeEach(k.reset); afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
const U = 'https://x.test/a', NOW = Date.UTC(2024, 4, 21, 12), MIN = 60000, run = (ms: number) => vi.advanceTimersByTimeAsync(ms), clock = () => vi.useFakeTimers({ now: NOW });
/** Decoding takes real time, which the test clock does not wait for: let some pass until the scans are as they should be. */
const real = setTimeout, settle = async (done: () => boolean) => { for (let i = 0; i < 2000 && !done(); i++) { await new Promise((r) => real(r, 10)); await run(50); } };
const same = (a: Uint8Array | undefined, b: Uint8Array) => !!a && Buffer.compare(a, b) === 0, tilts = (i?: { tilts: { el: number; passes: number }[] }) => i?.tilts.map((t) => `${t.el.toFixed(1)}x${t.passes}`).join(' ');

test('a paused scan keeps what was on its way, and resumes to the same volume', async () => {
  const f = volume(NOW, 6); files.set(U, f); net.delay = 5; const { api } = await engine();
  expect((await api.open('a', U, place, f.length, 'head', 'VEL', 1)).partial).toBe(true); await wait(60); const first = net.bytes; expect(first).toBeLessThan(f.length); expect(disk.get(U)!.length).toBe(first);
  const a = await api.open('a', U, place, f.length, 'full', 'VEL', 1); expect(net.bytes).toBe(f.length); expect(a.tilts).toEqual((await api.loadBytes('b', f, place)).tilts); expect(same(disk.get(U), f)).toBe(true);
});
test('the scan on screen is offered with its echo first, and again with its wind', async () => {
  const f = volume(NOW, 6, 1800, ['REF', 'ZDR', 'RHO']); files.set(U, f); net.delay = 5; const { api, on } = await engine(), heads: any[] = []; on.event = (d) => { if (d.head) heads.push(d.head); };
  const a = await api.open('a', U, place, f.length, 'full', 'VEL', 0); expect(heads.map((h) => !!h.early)).toEqual([true, false]); expect(a.early).toBeUndefined(); expect(a.tilts.length).toBe(6); expect(net.bytes).toBe(f.length);
  heads.length = 0; disk.clear(); files.set(U + 2, f); await api.open('b', U + 2, place, f.length, 'full', 'VEL', 1.02); expect(heads.map((h) => !!h.early)).toEqual([false]);
});
test('a nearby radar of which only the echo is wanted is read no further than that', async () => {
  await engine(); const n = await import('../src/engine/net'), S = 640 * 1024, b = new Uint8Array(S * 8); files.set(U, b); let got = 0, most = 0; for await (const p of n.download(U, b.length, 0, { p: 4 }, undefined, () => got >= S * 3, () => S * 3, () => true)) { got += p.length; most = net.bytes; } expect(got).toBe(S * 3); expect(most).toBe(S * 3);
  // When more turns out to be needed it still arrives, part by part
  net.bytes = got = 0; files.set(U + 2, b); for await (const p of n.download(U + 2, b.length, 0, { p: 4 }, undefined, () => got >= S * 5, () => S * 3, () => true)) got += p.length; expect(got).toBe(S * 5); expect(net.bytes).toBe(S * 5);
});
test('without a disk cache nothing is downloaded twice', async () => {
  net.disk = false; const f = volume(NOW, 6); files.set(U, f); const { api } = await engine(); await api.open('a', U, place, f.length, 'head', 'VEL', 1); await wait(50);
  const a = await api.open('a', U, place, f.length, 'full', 'VEL', 1); expect(a.tilts.length).toBe(6); expect(net.bytes).toBe(f.length);
});
test('two loads of one file share the download, and one may leave', async () => {
  const f = volume(NOW, 6); files.set(U, f); net.delay = 10; const { api } = await engine(), near = api.open('near', U, place, f.length, 'head', 'REF', 4).catch((e: Error) => e.message), main = api.open('a', U, place, f.length, 'full', 'VEL', 0);
  await wait(5); void api.drop(['near']); expect(await near).toBe('stopped'); expect((await main).tilts.length).toBe(6); expect(net.bytes).toBe(f.length);
});
test('a server that ignores ranges does not double the data', async () => {
  net.wholeFile = true; await engine(); const n = await import('../src/engine/net'), f = volume(NOW, 1); files.set(U, f); const parts = []; for await (const p of n.download(U, f.length, 0, { p: 0 })) parts.push(p); expect(same(n.join(parts), f)).toBe(true);
});
test('tabs share the saved scans, and clearing leaves nothing behind', async () => {
  await engine(); vi.useFakeTimers(); const a = await import('../src/engine/net'); vi.resetModules(); const b = await import('../src/engine/net'); await a.cacheInfo(); await b.cacheInfo();
  await a.keep(U + 1, new Uint8Array(10)); await b.keep(U + 2, new Uint8Array(20)); await run(1000); disk.set(U + 3, new Uint8Array(30)); vi.resetModules(); const c = await import('../src/engine/net');
  expect((await c.cacheInfo()).bytes).toBe(30); await c.reconcile(); expect((await c.cacheInfo()).bytes).toBe(60);
  const done = c.clearCache(); await c.keep(U + 4, new Uint8Array(5)); await done; await run(1000); const left = [...disk.keys()].filter((u) => u.startsWith(U)); expect((await c.cacheInfo()).files).toBe(left.length); expect(left.every((u) => u === U + 4)).toBe(true);
});
test('a full disk makes room and saves the new scan', async () => {
  await engine(); const n = await import('../src/engine/net'); for (let i = 0; i < 5; i++) await n.keep(U + i, new Uint8Array(1000)); net.full = true;
  expect(await n.keep(U + 9, new Uint8Array(1000))).toBe(true); expect(disk.has(U + 9)).toBe(true); expect(disk.has(U + 0)).toBe(false);
});
test('a new sounding does not use up the memory limit', async () => {
  const { api } = await engine(), v = volume(NOW); await api.limit(45e6); for (const id of ['a', 'b']) { await api.loadBytes(id, v, place); await api.cells(id); }
  for (let i = 0; i < 5; i++) { await api.setEnv(null); await api.cells('a'); await api.cells('b'); } await api.loadBytes('c', v, place); expect(k.posts.filter((p) => p.evicted || p.slim)).toEqual([]);
}, 60000);
test('broken or hostile files are refused before they fill memory', async () => {
  const { api } = await engine(), bad = /far larger/; await expect(api.loadBytes('a', new Uint8Array(1.01e8), place)).rejects.toThrow(bad); await expect(api.open('b', U, place, 5e8, 'full', 'VEL', 0)).rejects.toThrow(bad); expect(calls.length).toBe(0);
  // Packed twice: a small gzip file that opens to 120 MB which still claims to be compressed records
  const inner = new Uint8Array(1.2e8); inner.set([65, 82, 50, 86]); new DataView(inner.buffer).setInt32(24, 1.19e8); inner.set([66, 90, 104], 28); await expect(api.loadBytes('c', new Uint8Array(gzipSync(inner, { level: 1 })), place)).rejects.toThrow(bad);
  // Each record opens to 60 MB
  const big = new Uint8Array(6e7), bomb = new Uint8Array(24 + 20 * 12); bomb.set([65, 82, 50, 86]); for (let i = 0; i < 20; i++) { new DataView(bomb.buffer).setInt32(24 + i * 12, 8); bomb.set([66, 90, 104, 1], 28 + i * 12); } k.net.blow = big; await expect(api.loadBytes('d', bomb, place)).rejects.toThrow(bad); k.net.blow = null;
  expect((await api.loadBytes('e', new Uint8Array(gzipSync(volume(NOW, 2))), place)).tilts.length).toBe(2);
});
test('the newest live directory is found wherever the ring stands', async () => {
  // Three days of volumes, thinning out at the old end, as seen on the real feed
  for (const keep of [40, 465, 650]) for (let at = 1; at <= 999; at += 7) {
    const { findNewest } = await import('../src/data/archive'), time = async (d: number) => { const age = (at - d + 999) % 999; return age < keep && (age < keep * 0.8 || age % 3 === 0) ? 1e6 - age : 0; }; expect(await findNewest(time)).toBe(at);
  }
  const { findNewest } = await import('../src/data/archive'); expect(await findNewest(async () => 0)).toBe(0);
});
test('a worker that dies rejects its calls and is started again', async () => {
  const { connect } = await import('../src/engine/client'), made: { onerror?: (e: object) => void; onmessage?: (e: object) => void; posted: { rid: number; fn: string }[] }[] = [], died: boolean[] = [];
  const c = connect<{ hi(): number }>(() => { const w = { posted: [] as { rid: number; fn: string }[], postMessage(m: { rid: number; fn: string }) { w.posted.push(m); }, terminate() {} }; made.push(w); return w as unknown as Worker; }, undefined, (m) => died.push(m));
  const p = c.hi(); made[0].onerror!({}); await expect(p).rejects.toThrow('stopped'); const q = c.hi(); made[1].onmessage!({ data: { rid: made[1].posted[0].rid, r: 7 } }); expect(await q).toBe(7);
  // A working one that only reports an error is asked first
  made[1].onerror!({}); expect(made.length).toBe(2); expect(made[1].posted[1].fn).toBe('ping'); made[1].onmessage!({ data: { rid: made[1].posted[1].rid, r: 1 } });
  vi.useFakeTimers(); made[1].onerror!({}); await run(11000); expect(made.length).toBe(3); made[2].onerror!({}); made[3].onerror!({}); expect(died).toEqual([true, true, true, false]); await expect(c.hi()).rejects.toThrow('Reload');
});

test('an early scan shows on echo maps only, and is not taken for loaded', async () => {
  const a = await app(), f = (o: object) => ({ id: 'x', time: NOW, url: U, state: 'loading', got: 0, total: 1, rev: 0, ...o }), info = { id: 'x', time: NOW, end: NOW, tilts: [], partial: true }, pane = (product: string) => ({ product, el: 0.5, pass: -1 });
  a.set({ frames: [f({})], index: 0, layout: 1, panes: [pane('SRV')] } as never); a.events.head({ ...info, early: true }); expect(a.get().frames[0].state).toBe('loading');
  a.set({ panes: [pane('REF')] } as never); a.events.head({ ...info, early: true }); expect(a.get().frames[0]).toMatchObject({ state: 'ready', rev: 1 }); a.events.head({ ...info, end: NOW + 1 }); expect(a.get().frames[0]).toMatchObject({ rev: 2, info: { end: NOW + 1 } }); a.events.head(info); expect(a.get().frames[0].rev).toBe(2);
});
test('when memory runs out every scan keeps its low tilt', async () => {
  const a = await app(), v = volume(NOW); for (let i = 0; i < 40; i++) archive(NOW - i * 5 * MIN, v); await a.api.limit(190e6);
  await a.st.open({ station: 'KTLX', mode: 'archive', until: NOW, count: 40 }); for (const index of [0, 20]) { a.set({ index }); await a.st.fill(); await wait(300); }
  await vi.waitFor(() => expect(k.posts.some((p) => p.slim)).toBe(true), 5000); await vi.waitFor(() => expect(a.mark().slice(17, 24)).toBe('FFFFFFF'), 3000); expect(a.mark()).toMatch(/^[Fh]{40}$/); expect((await a.api.grid(a.get().frames[39].id, 'REF', 0, -1)).el).toBe(0.5);
  // Pausing a loop somewhere else loads that scan whole
  a.set({ playing: true }); a.set({ index: 31 }); await wait(300); expect(a.mark()[31]).toBe('h'); a.set({ playing: false }); await vi.waitFor(() => expect(a.mark()[31]).toBe('F'), 3000);
}, 20000); // 40 scans of real work, about 4 s on a busy computer
test('live goes on while the archive list is down, and the list is added later', async () => {
  clock(); const a = await app(), v = volume(NOW, 2); for (let i = 1; i < 9; i++) archive(NOW - 4 * MIN - i * 5 * MIN, v); feed.live.push(...pieces(5, NOW - 4 * MIN).slice(0, 3)); feed.down = true; let blank = 0, seen = false;
  a.st.useApp.subscribe((s) => { if (s.frames.length) seen = true; else if (seen) blank++; }); void a.st.open({ station: 'KTLX', mode: 'live' }); await run(60000); await settle(() => a.mark() === 'h'); expect(a.mark()).toBe('h'); feed.down = false; await run(60000); await settle(() => a.mark() === 'FFFFFFh');
  expect(blank).toBe(0); expect(a.mark()).toBe('FFFFFFh'); expect(a.get().index).toBe(6); expect(a.get().problem).toBeNull();
}, 60000);
test('opening live again during its first load loses no tilt', async () => {
  clock(); const a = await app(), all = pieces(5, NOW - 4 * MIN); feed.live.push(...all.slice(0, 2)); let slow = true; const get = globalThis.fetch;
  vi.stubGlobal('fetch', async (u: string, o: object) => { if (slow && /-001-S$/.test(u)) { slow = false; await wait(3000); } return get(u, o as RequestInit); });
  void a.st.open({ station: 'KTLX', mode: 'live' }); await run(2000); void a.st.open({ count: 8 }); await run(8000); feed.live.push(all[2]); await run(12000); expect(tilts(a.get().frames[0].info)).toBe('0.5x1 1.5x1 2.5x1');
});
test('live: scans added by hand stay, finished ones can be loaded again, and nothing is fetched twice', async () => {
  clock(); const a = await app(), v = volume(NOW, 2); for (let i = 1; i <= 30; i++) archive(NOW - 4 * MIN - i * 5 * MIN, v); const one = pieces(5, NOW - 4 * MIN); feed.live.push(...one.slice(0, 2));
  void a.st.open({ station: 'KTLX', mode: 'live' }); await run(15000); expect(a.get().frames.length).toBe(6);
  const two = pieces(6, NOW + MIN), whole = volume(NOW - 4 * MIN, 3); archive(NOW - 4 * MIN, whole); feed.live.push(...one.slice(2), ...two.slice(0, 2)); await run(30000); expect(a.get().frames.length).toBe(6); expect(a.get().frames[4].url).toMatch(/KTLX20240521_115600_V06$/);
  void a.st.loadMore(10); await run(10000); a.set({ index: 3 }); const on = a.get().frames[3].id; feed.live.push(...two.slice(2)); await run(15000); calls.length = 0; await run(200000); expect(calls.filter((c) => /-[SIE]$/.test(c.u)).length).toBe(0);
  feed.live.push(...pieces(7, NOW + 6 * MIN).slice(0, 2)); await run(30000); expect(a.get().frames.length).toBe(17); expect(a.get().frames[a.get().index].id).toBe(on);
}, 20000);
test('a live volume that never ends does not hold up the next one', async () => {
  clock(); const a = await app(); feed.live.push(...pieces(5, NOW - 4 * MIN).slice(0, 2)); void a.st.open({ station: 'KTLX', mode: 'live' }); await run(20000); feed.live.push(...pieces(6, NOW + MIN).slice(0, 2)); await run(5 * MIN); expect(a.mark()).toBe('Fh');
});
