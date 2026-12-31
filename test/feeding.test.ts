/** Loop products while scans come and go. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as k from './loadkit';
import { boot, clean, MIN, NOW, P, until } from './feedkit';
const { volume, wait } = k;
beforeEach(k.reset); afterEach(clean);
it('echo type is withheld without a freezing level, and says why', async () => { const a = await boot(1), r = await a.st.gridFor(a.get(), { product: 'HCA', el: 0.5, pass: -1 }); expect(r.grid).toBeNull(); expect(r.why).toMatch(/freezing level/); });
it('a rain total from one scan says what it needs', async () => { const a = await boot(1), r = await a.st.gridFor(a.get(), { product: 'RAIN', el: 0.5, pass: -1 }); expect(r.grid).toBeNull(); expect(r.why).toMatch(/two scans/); });
it('feeds every loop product on screen', async () => {
  const a: any = await k.app(), n = 14; for (let i = 0; i < n; i++) k.archive(NOW - i * 5 * MIN, volume(NOW - i * 5 * MIN)); a.set({ panes: P('RAIN', 'HSWATH'), layout: 2 }); await a.st.open({ station: 'KTLX', mode: 'archive', until: NOW, count: n });
  const ask = () => Promise.all(a.get().panes.slice(0, 2).map((p: any) => a.st.gridFor(a.get(), p).catch(() => null))); let g: any[] = [];
  for (let i = 0; i < 60; i++) { g = await ask(); if (g.every((x) => x?.grid?.scans === n)) break; await wait(200); } expect(g.map((x) => x?.grid?.scans)).toEqual([n, n]);
}, 20000);
it('does not flood an archive that refuses, whether the loop plays or is stepped', async () => {
  const a: any = await k.app(), n = 14; for (let i = 0; i < n; i++) k.archive(NOW - i * 5 * MIN, volume(NOW - i * 5 * MIN)); const f0 = globalThis.fetch; let refuse = false, asked = 0;
  vi.stubGlobal('fetch', async (u: string, o: any) => { if (String(u).includes('_V06')) { if (refuse) { asked++; return new Response('', { status: 403 }); } if (!o?.headers?.Range && !o?.headers?.range) await wait(5); } return f0(u, o); });
  await a.st.open({ station: 'KTLX', mode: 'archive', until: NOW, count: n }); await until(() => a.get().frames.length === n && a.get().frames.every((f: any) => f.state === 'ready')); refuse = true;
  a.set((s: any) => ({ frames: s.frames.map((f: any) => ({ ...f, full: false })) })); for (let i = 0; i < 24; i++) { a.st.step(i % 14 < 7 ? -1 : 1); await wait(250); } expect(asked).toBeLessThan(200);
}, 20000);
it('fills a loop of whole-storm products and higher tilts that does not fit in memory', async () => {
  const a: any = await k.app(), n = 14; for (let i = 0; i < n; i++) k.archive(NOW - i * 5 * MIN, volume(NOW - i * 5 * MIN, 4, 400)); await a.api.limit(4e7);
  a.set({ panes: [{ product: 'VIL', el: 0.5, pass: -1 }, { product: 'REF', el: 2.5, pass: -1 }], layout: 2 }); await a.st.open({ station: 'KTLX', mode: 'archive', until: NOW, count: n });
  expect(await until(() => a.get().frames.length === n && a.get().frames.every((f: any) => a.st.drawable(a.get(), f)), 40000)).toBe(true); expect(a.get().frames.some((f: any) => f.info.partial)).toBe(true);
  // What was kept is what the whole scan gives
  const i = a.get().frames.findIndex((f: any) => f.info.partial), kept = await Promise.all(a.get().panes.slice(0, 2).map((p: any) => a.st.gridFor({ ...a.get(), index: i }, p))); expect(kept[1].grid.el).toBeCloseTo(2.5);
  const id = a.get().frames[i].id, info = await a.api.loadBytes('again', k.files.get(a.get().frames[i].url)!, k.place); expect(id).toBeTruthy(); const vil = await a.api.grid('again', 'VIL', 0, -1), ref = await a.api.grid('again', 'REF', info.tilts.findIndex((t: any) => Math.abs(t.el - 2.5) < 0.1), -1);
  expect(Buffer.compare(new Uint8Array(kept[0].grid.data.buffer), new Uint8Array(vil.data.buffer))).toBe(0); expect(Buffer.compare(new Uint8Array(kept[1].grid.data.buffer), new Uint8Array(ref.data.buffer))).toBe(0);
}, 60000);
