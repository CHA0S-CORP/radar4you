import { expect, it } from 'vitest';
import { allowedAt, hca, HCA_CLASSES, HCA_PALETTE, hcaClass } from '../src/radar/hca';
import { colorAt, LUT_N, nativeRange, paletteLut, validPalette } from '../src/render/palettes';
import type { Env, Grid, Sweep } from '../src/radar/types';

const env: Env = { h0: 4, h20: 7, u: 10, v: 0 }, GATES = 480, N = 72;
interface Gate { z: number; d: number; r: number; k?: number; /** Jitter of Z in dB and of phase in degrees. */ jz?: number; jp?: number }
const grid = (scale: number, offset: number): Grid => ({ gates: GATES, first: 2, spacing: 0.25, scale, offset, data: new Uint16Array(N * GATES) });
/** A sweep of 5 degree beams filled gate by gate. Null is no echo. */
function sweep(el: number, f: (r: number, i: number) => Gate | null) {
  const REF = grid(10, 1000), ZDR = grid(100, 2000), RHO = grid(1000, 2), PHI = grid(10, 100), K = grid(100, 1000), g = [REF, ZDR, RHO, PHI, K];
  for (let i = 0; i < N; i++) for (let q = 0; q < GATES; q++) {
    const x = f(2 + q * 0.25, i); if (!x) continue;
    const zig = [1, -1, -1, 1][q % 4], v = [x.z + zig * (x.jz ?? 0.3), x.d, x.r, 60 + zig * (x.jp ?? 2), x.k ?? 0.1];
    g.forEach((m, j) => { m.data[i * GATES + q] = Math.round(v[j] * m.scale + m.offset); });
  }
  const s: Sweep = { index: 0, el, n: N, time: 0, end: 0, nyq: 30, complete: true, az: Float32Array.from({ length: N }, (_, i) => i * 5 + 0.5), grids: { REF, ZDR, RHO, PHI } };
  return { s, k: K };
}
const at = (g: Grid, r: number, i = 10) => { const v = g.data[i * GATES + Math.round((r - g.first) / g.spacing)]; return v < 2 ? v : hcaClass((v - g.offset) / g.scale)!.id; };
const one = (el: number, x: Gate, r: number, e = env) => { const { s, k } = sweep(el, () => x); return at(hca(s, k, e)!, r); };

// At 0.5 degrees and 40 km the beam is 0.4 km up; at 10 degrees and 40 km it is near 7 km
it.each<[string, number, Gate]>([
  ['RA', 0.5, { z: 30, d: 0.8, r: 0.99 }], ['HR', 0.5, { z: 50, d: 2.2, r: 0.98, k: 2 }], ['BD', 0.5, { z: 32, d: 3.6, r: 0.98, k: 0.1 }],
  ['HA', 0.5, { z: 60, d: 0.2, r: 0.93, k: 1 }], ['BI', 0.5, { z: 12, d: 5, r: 0.6, jz: 3, jp: 20 }], ['GC', 0.5, { z: 45, d: -1, r: 0.7, jz: 7, jp: 45 }],
  ['DS', 10, { z: 25, d: 0.1, r: 0.99 }], ['IC', 10, { z: 10, d: 1.5, r: 0.99 }], ['GR', 10, { z: 42, d: 0.2, r: 0.98 }], ['HA', 10, { z: 63, d: 0, r: 0.93 }],
])('calls a textbook case %s at %s degrees', (id, el, x) => { expect(one(el, x, 40)).toBe(id); });
it('finds wet snow only where the beam meets the melting layer', () => {
  const x: Gate = { z: 35, d: 1.6, r: 0.935 };
  expect(one(5, x, 42)).toBe('WS'); expect(one(0.5, x, 40)).not.toBe('WS'); expect(one(10, x, 60)).not.toBe('WS');
});
it('limits classes by height, and keeps clutter and birds when it freezes at the ground', () => {
  const has = (m: number, id: string) => !!(m & (1 << HCA_CLASSES.find((c) => c.id === id)!.code));
  const low = allowedAt(30, 0.5, 4), high = allowedAt(60, 10, 4), cold = allowedAt(30, 0.5, 0);
  expect([has(low, 'RA'), has(low, 'DS'), has(low, 'IC')]).toEqual([true, false, false]);
  expect([has(high, 'RA'), has(high, 'HR'), has(high, 'DS'), has(high, 'BI')]).toEqual([false, false, true, false]);
  expect([has(cold, 'RA'), has(cold, 'DS'), has(cold, 'GC')]).toEqual([false, true, true]);
  // The order of classes along one beam climbing through the layer
  const seq = [20, 40, 45, 70].map((r) => allowedAt(r, 5, 4)); expect(new Set(seq).size).toBeGreaterThanOrEqual(3); expect(has(seq[0], 'RA')).toBe(true); expect(has(seq[3], 'RA')).toBe(false);
});
it('never calls jumbled strong echo rain or hail: debris is unknown unless it stands still', () => {
  const debris: Gate = { z: 50, d: 0.2, r: 0.55, jz: 3, jp: 20 }, { s, k } = sweep(0.5, () => debris);
  expect(['UK', 'GC']).toContain(at(hca(s, k, env)!, 40));
  const g = grid(2, 129), vel = { s, g: { ...g, data: g.data.map(() => 129 + 40) } }; // 20 m/s
  expect(at(hca(s, k, env, { vel })!, 40)).toBe('UK');
  expect(HCA_CLASSES.some((c) => /debris/i.test(c.name))).toBe(false);
});
it('uses velocity to tell clutter from moving echo', () => {
  const { s, k } = sweep(0.5, () => ({ z: 45, d: -1, r: 0.7, jz: 7, jp: 45 })), v = (ms: number) => { const g = grid(2, 129); return { vel: { s, g: { ...g, data: g.data.map(() => 129 + ms * 2) } } }; };
  expect(at(hca(s, k, env, v(0))!, 40)).toBe('GC'); expect(at(hca(s, k, env, v(12))!, 40)).not.toBe('GC');
});
it('returns nothing without dual polarization, and leaves gaps empty', () => {
  const { s, k } = sweep(0.5, (r) => (r > 30 && r < 60 ? { z: 30, d: 0.8, r: 0.99 } : null));
  expect(hca({ ...s, grids: { REF: s.grids.REF } }, k, env)).toBeNull();
  const g = hca(s, undefined, env)!; expect(at(g, 20)).toBe(0); expect(at(g, 45)).toBe('RA'); expect(at(g, 80)).toBe(0);
  const none = sweep(0.5, () => null); expect(hca(none.s, none.k, env)!.data.every((x) => x === 0)).toBe(true);
});
it('shows folded or missing dual-polarization gates as such, not as an unknown target', () => {
  const { s, k } = sweep(0.5, () => ({ z: 30, d: 0.8, r: 0.99 })), gap = (r: number) => r * 4 - 8;
  for (let i = 0; i < N; i++) { s.grids.RHO!.data.fill(1, i * GATES + gap(60), i * GATES + gap(80)); s.grids.RHO!.data.fill(0, i * GATES + gap(80), i * GATES + gap(100)); }
  const g = hca(s, k, env)!; expect([at(g, 50), at(g, 70), at(g, 90)]).toEqual(['RA', 1, 0]);
});
it('removes single odd gates but not across a gap in the scan', () => {
  const odd = sweep(0.5, () => ({ z: 30, d: 0.8, r: 0.99 })); odd.s.az = Float32Array.from({ length: N }, (_, i) => i * 0.5); // beams close enough to be neighbours
  const p = 10 * GATES + 152; odd.s.grids.REF!.data[p] = 1650; const g = hca(odd.s, odd.k, env)!; expect(at(g, 40)).toBe('RA');
});
it('draws every class in its own flat color', () => {
  expect(validPalette(HCA_PALETTE)).toBe(true);
  const lut = paletteLut(HCA_PALETTE), [lo, hi] = nativeRange(HCA_PALETTE), seen = new Set<string>();
  for (const c of HCA_CLASSES) {
    expect(colorAt(HCA_PALETTE, c.code).slice(0, 3)).toEqual(c.color);
    const i = Math.round(((c.code - lo) / (hi - lo)) * (LUT_N - 1)); expect([...lut.slice(i * 4, i * 4 + 3)]).toEqual(c.color); // as the shader looks it up
  }
  for (let i = 0; i < LUT_N; i++) seen.add(lut.slice(i * 4, i * 4 + 4).join()); expect(seen.size).toBe(HCA_CLASSES.length); // no blends at all
  for (const a of HCA_CLASSES) for (const b of HCA_CLASSES) if (a.code < b.code) expect(Math.hypot(...a.color.map((x, i) => x - b.color[i])), `${a.id} and ${b.id}`).toBeGreaterThan(50);
  expect(HCA_CLASSES.map((c) => c.code)).toEqual(HCA_CLASSES.map((_, i) => i));
});
