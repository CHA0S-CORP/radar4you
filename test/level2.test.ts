import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { bunzip2 } from '../src/radar/bzip2';
import { dealias } from '../src/radar/dealias';
import { Sampler } from '../src/radar/derive';
import { assemble, passesFor, tiltsOf } from '../src/radar/level2';
import type { Moment, Volume } from '../src/radar/types';

const SITE = { lat: 35, lon: -97, alt: 300 };
interface Cut { el: number; cmd?: number; m: Partial<Record<'REF' | 'VEL', number>>; n?: number; nyq?: number; empty?: number }
/** One radial, type 31, with a volume block, a radial block and 8 bit moments. */
function radial(num: number, c: Cut, i: number, n: number, vcp: number, heights: [number, number]) {
  const ms = Object.entries(c.m), size = 28 + 32 + 4 * (2 + ms.length) + 44 + 20 + ms.reduce((a, [, g]) => a + 28 + g + (g & 1), 0), b = new Uint8Array(size + (size & 1)), d = new DataView(b.buffer), q = 28;
  d.setUint16(12, (b.length - 12) / 2); b[15] = 31; b.set([75, 84, 83, 84], q);
  d.setUint32(q + 4, (num * 400 + i) * 100); d.setUint16(q + 8, 20000); d.setFloat32(q + 12, ((i + 0.5) * 360) / n); b[q + 21] = i === 0 ? 0 : i === n - 1 ? 2 : 1; b[q + 22] = num; d.setFloat32(q + 24, c.el);
  d.setUint16(q + 30, 2 + ms.length);
  let p = 32 + 4 * (2 + ms.length), k = 0;
  const block = (name: string, len: number) => { d.setUint32(q + 32 + 4 * k++, p); for (let j = 0; j < 4; j++) b[q + p + j] = name.charCodeAt(j); const at = q + p; p += len; return at; };
  let at = block('RVOL', 44); d.setFloat32(at + 8, 35); d.setFloat32(at + 12, -97); d.setInt16(at + 16, heights[0]); d.setUint16(at + 18, heights[1]); d.setUint16(at + 40, vcp);
  at = block('RRAD', 20); d.setInt16(at + 16, (c.nyq ?? 25) * 100);
  for (const [name, g] of ms) { at = block('D' + name, 28 + g + (g & 1)); d.setUint16(at + 8, g); d.setInt16(at + 10, 500); d.setUint16(at + 12, 1000); b[at + 19] = 8; d.setFloat32(at + 20, 2); d.setFloat32(at + 24, 66); b.fill(100, at + 28, at + 28 + g - (c.empty ?? 0)); }
  return b;
}
function table(cuts: Cut[]) {
  const b = new Uint8Array(2432), d = new DataView(b.buffer); b[15] = 5; d.setUint16(28 + 6, cuts.length);
  cuts.forEach((c, i) => d.setUint16(28 + 22 + i * 46, Math.round((((c.cmd ?? c.el) + 360) % 360) * 32768 / 180)));
  return b;
}
const cat = (a: Uint8Array[]) => new Uint8Array(Buffer.concat(a));
/** First buffer is the scan table, then one buffer for each cut. */
const file = (cuts: Cut[], { vcp = 212, heights = [300, 20] as [number, number], withTable = true } = {}) =>
  [withTable ? table(cuts) : new Uint8Array(2432), ...cuts.map((c, k) => cat(Array.from({ length: c.n ?? 360 }, (_, i) => radial(k + 1, c, i, c.n ?? 360, vcp, heights))))];
const vol = (b: Uint8Array[]) => assemble('x', b, SITE);
const picks = (v: Volume, k: number, m: Moment) => passesFor(v, tiltsOf(v)[k], m).map((s) => s.index);
const split = (el: number, cmd = el): Cut[] => [{ el, cmd, m: { REF: 460 } }, { el: el + 0.04, cmd, m: { REF: 230, VEL: 230 } }];

describe('tilts', () => {
  const low = [...split(0.4, 0.4), ...split(0.42, 0.48), ...split(0.88)];
  it('keeps tilts apart that were commanded apart, however close they measure', () => {
    const v = vol(file(low)); expect(tiltsOf(v).map((t) => t.sweeps)).toEqual([[0, 1], [2, 3], [4, 5]]); expect(tiltsOf(v)[1].el).toBeCloseTo(0.48, 1);
  });
  it('groups a volume that is still arriving the same way', () => {
    const f = file(low), all = tiltsOf(vol(f)).map((t) => t.el);
    for (let k = 2; k <= f.length; k++) { const t = tiltsOf(vol(f.slice(0, k))); expect(t.map((x) => x.el)).toEqual(all.slice(0, t.length)); }
  });
  it('falls back to measured angles without a scan table', () => expect(tiltsOf(vol(file([...split(0.45), ...split(0.88)], { withTable: false }))).map((t) => t.sweeps)).toEqual([[0, 1], [2, 3]]));
  it('reads angles below the horizon', () => expect(tiltsOf(vol(file([...split(-0.2), ...split(0.48)])))[0].el).toBeCloseTo(-0.2, 1));
});
describe('repeat scans', () => {
  it('counts one for each return to the tilt', () => { const v = vol(file([...split(0.5), ...split(0.9), ...split(0.5)])); expect(picks(v, 0, 'REF')).toEqual([0, 4]); expect(picks(v, 0, 'VEL')).toEqual([1, 5]); });
  it('counts back-to-back split cuts separately', () => { const v = vol(file([...split(0.5), ...split(0.5)])); expect(picks(v, 0, 'REF')).toEqual([0, 2]); expect(picks(v, 0, 'VEL')).toEqual([1, 3]); });
  it('takes the fullest of several pulse rates, as one scan', () => {
    const v = vol(file([{ el: 2.3, m: { REF: 356, VEL: 230 }, empty: 100 }, { el: 2.3, m: { REF: 137, VEL: 137 } }, { el: 2.3, m: { REF: 175, VEL: 175 } }], { vcp: 121 }));
    expect(picks(v, 0, 'REF')).toEqual([0]); expect(picks(v, 0, 'VEL')).toEqual([2]);
  });
  it('offers every terminal radar rescan, and looks past its short range', () => {
    const hi = (el: number): Cut => ({ el, m: { REF: 89, VEL: 89 } }), v = vol(file([{ el: 0.5, m: { REF: 417 } }, hi(0.5), hi(1), hi(0.5), hi(2.5), hi(0.5)], { vcp: 80 }));
    expect(picks(v, 0, 'REF')).toEqual([0, 3, 5]); expect(picks(v, 0, 'VEL')).toEqual([1, 3, 5]);
    const s = new Sampler(v, 'REF', (x) => x.grids.REF!), l = s.layers[0]; expect(l.g).toBe(v.sweeps[5].grids.REF); expect(s.at(l, 200, 10)).toBe(17); expect(s.smooth(l, 200, 10, -10)).toBeCloseTo(17); expect(s.at(l, 440, 10)).toBeNaN();
  });
});
describe('damage', () => {
  const f = file(split(0.5)), one = f[1].length / 360;
  it('does not call a sweep with a hole complete', () => {
    const cut = cat([f[1].subarray(0, one * 100), f[1].subarray(one * 160)]), s = vol([f[0], cut]).sweeps[0];
    expect(s.n).toBe(300); expect(s.complete).toBe(false); expect(vol(f).sweeps[0].complete).toBe(true);
  });
  it('loses one beam, not the rest, to a bad size or type', () => {
    for (const [at, to] of [[12, 0], [15, 77]]) { const b = f[1].slice(); b[one * 50 + at] = to; b[one * 50 + 13] = 0; expect(vol([f[0], b]).sweeps[0].n).toBe(359); }
  });
  it('ignores moments with an impossible number of gates', () => { const v = vol(file([{ el: 0.5, m: { REF: 2400, VEL: 100 }, n: 40 }])); expect(Object.keys(v.sweeps[0].grids)).toEqual(['VEL']); });
  it('survives noise', () => { let x = 1; const b = Uint8Array.from({ length: 60000 }, () => (x = (x * 48271) % 2147483647) & 255); expect(vol([b]).sweeps.length).toBe(0); });
});
it('takes the antenna height of a terminal radar once', () => {
  expect(vol(file(split(0.5), { vcp: 80, heights: [398, 398] })).site.alt).toBe(398); expect(vol(file(split(0.5), { heights: [370, 19] })).site.alt).toBe(389);
});
it('unfolds each part of a sweep by its own Nyquist velocity', () => {
  const n = 360, gates = 200, az = Float32Array.from({ length: n }, (_, i) => i + 0.5), nyqs = az.map((a) => (a > 30 && a < 210 ? 22 : 26)), data = new Uint8Array(n * gates), truth = az.map((a) => 40 * Math.cos(((a - 100) * Math.PI) / 180));
  for (let i = 0; i < n; i++) data.fill(Math.round((truth[i] - 2 * nyqs[i] * Math.round(truth[i] / (2 * nyqs[i]))) * 2 + 129), i * gates, (i + 1) * gates);
  const s = { index: 0, el: 0.5, n, time: 0, end: 0, nyq: 26, nyqs, complete: true, az, grids: { VEL: { gates, first: 2, spacing: 0.25, scale: 2, offset: 129, data } } };
  for (const wind of [undefined, { u: 38, v: -7 }]) { const d = dealias(s, wind); let worst = 0; for (let i = 0; i < d.data.length; i++) worst = Math.max(worst, Math.abs((d.data[i] - d.offset) / d.scale - truth[(i / gates) | 0])); expect(worst).toBeLessThan(0.5); }
});
describe('bzip2 safety', () => {
  const bz = (b: Uint8Array) => new Uint8Array(execFileSync('bzip2', ['-c'], { input: b, maxBuffer: 1e8 }));
  it('notices a flipped bit', () => { const c = bz(Uint8Array.from({ length: 50000 }, (_, i) => (i * i) >> 3)); for (let k = 200; k < c.length - 20; k += 997) { const d = c.slice(); d[k] ^= 4; expect(() => bunzip2(d)).toThrow(); } });
  it('refuses to inflate without limit', () => expect(() => bunzip2(bz(new Uint8Array(40 << 20)))).toThrow(/too large/));
});
