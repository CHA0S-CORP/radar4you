/** Signatures and winds while scans come and go. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as k from './loadkit';
import { boot, clean, L2, MIN, NOW, spy, until } from './feedkit';
const { volume, wait } = k;
beforeEach(k.reset); afterEach(clean);

describe('signatures', () => {
  it('are searched again when a scan was cut down during the search', async () => {
    const a = await boot(6), log = spy(); await a.api.limit(2.2e7); a.st.setLayer('signatures', true); await a.api.loadBytes('x', volume(NOW), k.place); await wait(1000); await a.api.limit(1.6e9);
    for (const f of a.get().frames) await a.st.loadWhole(f.id); await wait(800); const n = log.filter((x) => x.fn === 'signatures').length; await wait(1200);
    for (const f of a.get().frames) { expect(f.signatures).toBeTruthy(); expect(f.signatures.cannot.join()).not.toMatch(/too few tilts/); } expect(log.filter((x) => x.fn === 'signatures').length).toBe(n);
  }, 20000);
  it('are never kept through a new sounding', async () => {
    const a = await boot(3); a.st.setLayer('signatures', true); await until(() => a.get().frames.every((f: any) => f.signatures)); const f0 = a.get().frames[0], old = f0.signatures;
    a.events.slim({ ...f0.info, partial: true }); await a.st.loadSounding(); await wait(200); await a.st.loadWhole(f0.id); await wait(500); expect(a.get().frames[0].signatures).toBeTruthy(); expect(a.get().frames[0].signatures).not.toBe(old);
  });
});
it('radar wind belongs to the scan on screen after a loop stops', async () => {
  const a = await boot(3); a.set({ index: 0 }); a.st.setRadarWind(true); await until(() => a.get().vad && !a.get().vadBusy); a.set({ playing: true }); a.set({ index: 1 }); a.set({ index: 2 }); expect(a.get().vadOf).not.toBe(a.get().frames[2].id); a.set({ playing: false });
  expect(await until(() => a.get().vadOf === a.get().frames[2].id, 3000)).toBe(true);
});
describe('wind from two radars', () => {
  for (const how of ['clicked twice', 'hidden and asked again', 'asked again where no radar is', 'left for another scan']) it(`lets go of its scans when ${how}`, async () => {
    const a = await boot(3), log = spy(), { stations } = await import('../src/data/archive'); for (const s of stations) if (s.kind === 'W' && s.id !== 'KTLX') { const q = `2024/05/21/${s.id}/${s.id}20240521_115500_V06`, b = volume(NOW - 5 * MIN); k.feed.arch.push({ key: q, size: b.length }); k.files.set(`${L2}/${q}`, b); }
    const f0 = globalThis.fetch; vi.stubGlobal('fetch', async (u: string, o: any) => { if (String(u).includes('_V06')) await wait(500); return f0(u, o); });
    const at = [35.6, -98.2], p = a.st.findDual(at); await until(() => log.some((x) => x.fn === 'pin')); let q: unknown;
    if (how === 'clicked twice') q = a.st.findDual(at); else if (how === 'hidden and asked again') { a.st.hideDual(); q = a.st.findDual(at); } else if (how === 'asked again where no radar is') q = a.st.findDual([10, -150]); else a.st.step(-1);
    await p; await q; await wait(300); const pins = log.filter((x) => x.fn === 'pin'); expect(pins[pins.length - 1].a[0]).toEqual([]); expect(a.get().dualNote).not.toMatch(/not loaded/);
    await expect(a.api.vad(pins[0].a[0][1], {})).rejects.toThrow();
  });
});
