import { describe, expect, it } from 'vitest';
import { D2R } from '../src/radar/geo';
import { azLut } from '../src/radar/level2';
import { Rain, RAIN, rate, rateKdp, rateZ, shiftOf, type RainGrid } from '../src/radar/rain';
import type { Polar } from '../src/radar/swath';

const SITE = { lat: 35, lon: -97, alt: 300 }, MIN = 60000, T0 = Date.UTC(2023, 3, 19, 23);
type F = (x: number, y: number) => number;
function paint(f: F, { n = 720, scale = 2, offset = 66, gates = 920, skip = (_: number): boolean => false } = {}): Polar {
  const first = 0.5, spacing = 0.25, az = Array.from({ length: n }, (_, i) => ((i + 0.5) * 360) / n).filter((a) => !skip(a)), data = new Uint16Array(az.length * gates);
  az.forEach((a, i) => { for (let k = 0; k < gates; k++) { const r = first + k * spacing, v = f(r * Math.sin(a * D2R), r * Math.cos(a * D2R)); if (v === v) data[i * gates + k] = Math.max(2, Math.round(v * scale + offset)); } });
  return { g: { gates, first, spacing, scale, offset, data }, n: az.length, lut: azLut({ n: az.length, az: Float32Array.from(az) }), el: 0.5, flat: false };
}
const at = (g: RainGrid, x: number, y: number) => { const r = Math.hypot(x, y), a = (Math.atan2(x, y) / D2R + 360) % 360, raw = g.data[Math.floor(a * 2) * g.gates + Math.round(r - 0.5)]; return raw < 2 ? 0 : (raw - g.offset) / g.scale; };
const even = (dbz: number) => ({ ref: paint(() => dbz), h0: 4 });
const fill = (list: [number, number][], r = new Rain(SITE)) => { for (const [t, z] of list) r.add(`v${t}`, T0 + t * MIN, even(z)); return r; };

describe('rain rate', () => {
  it('follows Z = 300 R^1.4 and stops at the hail cap', () => { expect(rateZ(10 * Math.log10(300 * 10 ** 1.4))).toBeCloseTo(10, 6); expect(rateZ(53)).toBeCloseTo(103.8, 0); expect(rateZ(70)).toBe(rateZ(53)); expect(rateZ(5)).toBe(0); });
  it('trusts phase in hail, and not where the beam is in ice', () => { expect(rate(60, 1, 0.95, true)).toBeCloseTo(44); expect(rate(60, 1, 0.95, false)).toBeCloseTo(103.8, 0); expect(rate(60, NaN, 0.95, true)).toBeCloseTo(103.8, 0); expect(rate(30, 5, 0.99, true)).toBe(rateZ(30)); expect(rateKdp(-1)).toBe(0); expect(rateKdp(50)).toBe(RAIN.kdpCap); });
  it('leaves out targets that are not rain', () => { expect(rate(45, NaN, 0.5, true)).toBe(0); expect(rate(20, NaN, 0.85, true)).toBe(0); expect(rate(NaN, NaN, NaN, true)).toBe(0); expect(rate(20, NaN, NaN, true)).toBeGreaterThan(0); });
});
describe('rain total', () => {
  it('sums steady rain exactly, whatever the spacing of the scans', () => { const g = fill([[0, 40], [2, 40], [9, 40], [13, 40], [20, 40]]).build()!; expect(g.minutes).toBeCloseTo(20); for (const [x, y] of [[50, 0], [-20, 100], [3, -200]]) expect(at(g, x, y)).toBeCloseTo(rateZ(40) / 3, 1); });
  it('weighs uneven spacing by time', () => { const g = fill([[0, 20], [2, 45], [12, 20]]).build()!, a = rateZ(20), b = rateZ(45); expect(at(g, 60, 60)).toBeCloseTo((((a + b) / 2) * 12) / 60, 1); });
  it('adds nothing across missing scans and reports them', () => {
    const g = fill([[0, 40], [5, 40], [45, 40], [50, 40]]).build()!; expect(g.minutes).toBeCloseTo(10); expect(g.gaps).toEqual([{ from: T0 + 5 * MIN, to: T0 + 45 * MIN }]); expect(at(g, 50, 0)).toBeCloseTo(rateZ(40) / 6, 1); expect([g.from, g.to]).toEqual([T0, T0 + 50 * MIN]);
  });
  it('gives the same answer in any order, with repeats, and after building halfway', () => {
    const want = fill([[0, 30], [5, 40], [10, 45], [15, 35]]).build()!, r = fill([[15, 35], [0, 50]]); r.build(); fill([[10, 45], [0, 30]], r); r.build(); fill([[5, 40]], r); r.add('again', T0 + 10 * MIN + 3000, even(45)); r.add('v10', T0 + 10 * MIN, even(45)); const g = r.build()!;
    expect(g.scans).toBe(4); let worst = 0; g.data.forEach((v, i) => { worst = Math.max(worst, Math.abs(v - want.data[i])); }); expect(worst).toBeLessThanOrEqual(1);
  });
  it('takes the rain back out when scans leave the loop', () => { const r = fill([[0, 50], [5, 40], [10, 40]]); r.build(); r.retain((id) => id !== 'v0'); expect(at(r.build()!, 50, 0)).toBeCloseTo(rateZ(40) / 12, 1); r.retain((id) => id === 'v5'); expect(r.build()).toBeNull(); fill([[10, 40]], r); expect(at(r.build()!, 50, 0)).toBeCloseTo(rateZ(40) / 12, 1); });
  it('spreads the rain of a moving storm along its path', () => {
    const cell = (cx: number): F => (x, y) => { const z = 50 - ((x - cx) ** 2 + (y - 60) ** 2) / 2.5; return z > 15 ? z : NaN; }, r = new Rain(SITE);
    for (const t of [0, 5, 10, 15]) r.add(`${t}`, T0 + t * MIN, { ref: paint(cell(-22 + 3 * t)), h0: 4 }); const g = r.build()!, along = []; for (let x = -14; x <= 14; x++) along.push(at(g, x, 60)); // 50 m/s would be too fast; this is 3 km a minute
    expect(Math.min(...along)).toBeGreaterThanOrEqual(0);
    const s = new Rain(SITE); for (const t of [0, 5, 10, 15]) s.add(`${t}`, T0 + t * MIN, { ref: paint(cell(-9 + 1.2 * t)), h0: 4 }); const m = s.build()!, row = []; for (let x = -3; x <= 3; x++) row.push(at(m, x, 60));
    expect(Math.max(...row) / Math.min(...row)).toBeLessThan(1.15);
    // One point under a passing core: the rate integrated over distance, divided by the speed
    let want = 0; for (let x = -12; x <= 12; x += 0.05) want += rateZ(50 - (x * x) / 2.5) * 0.05; want /= 1.2 * 60; expect(at(m, 0, 60) / want).toBeGreaterThan(0.88); expect(at(m, 0, 60) / want).toBeLessThan(1.05);
  });
  it('uses phase where it has it, and prefers the sweep that carries it', () => {
    const r = new Rain(SITE), dual = { ref: paint(() => 60), kdp: paint(() => 1, { scale: 100, offset: 1000 }), rho: paint(() => 0.95, { scale: 300, offset: 2 }), h0: 4 };
    r.add('a', T0, dual); r.add('b', T0 + 6 * MIN, dual); r.add('c', T0 + 6 * MIN + 2000, even(60)); const g = r.build()!; expect(g.dual).toBe(2); expect(at(g, 40, 0)).toBeCloseTo(4.4, 1); expect(at(g, 0, 225)).toBeGreaterThan(4.5); // up there the beam is close to the ice
    expect(g.sure).toBeGreaterThan(180); expect(g.sure).toBeLessThanOrEqual(230);
  });
  it('counts a missing sector as not seen, not as dry', () => {
    const r = new Rain(SITE); r.add('a', T0, even(40)); r.add('b', T0 + 5 * MIN, { ref: paint(() => 40, { n: 360, skip: (a) => a > 80 && a < 120 }), h0: 4 }); r.add('c', T0 + 10 * MIN, even(40)); const g = r.build()!;
    expect(at(g, 60, 0)).toBe(0); expect(at(g, -60, 0)).toBeCloseTo(rateZ(40) / 6, 1); expect(g.short).toBeCloseTo(40 / 360, 1);
  });
  it('does not leave a dry spot where a mast stands in the rain, nor rain where birds are', () => {
    const scan = (cc: F, z: F = () => 40) => ({ ref: paint(z), rho: paint(cc, { scale: 300, offset: 2 }), h0: 4 }), run = (s: ReturnType<typeof scan>) => { const r = new Rain(SITE); r.add('a', T0, s); r.add('b', T0 + 6 * MIN, s); return r.build()!; };
    expect(at(run(scan((x, y) => (Math.hypot(x - 20, y) < 1 ? 0.5 : 0.98))), 20, 0)).toBeCloseTo(rateZ(40) / 10, 1); expect(at(run(scan((x, y) => (Math.hypot(x - 40, y) < 20 ? 0.5 : 0.98))), 40, 0)).toBe(0);
  });
  it('makes nothing out of nothing', () => { const r = new Rain(SITE); expect(r.build()).toBeNull(); r.add('a', NaN, even(40)); fill([[0, 40]], r); expect(r.build()).toBeNull(); const dry = new Rain(SITE); for (const t of [0, 5]) dry.add(`${t}`, T0 + t * MIN, { ref: paint(() => NaN), h0: 4 }); const g = dry.build()!; expect(g.minutes).toBeCloseTo(5); expect(g.data.some((v) => v > 0)).toBe(false); });
});
it('finds a shift, and none where there is nothing to match', () => {
  const w = 40, make = (cx: number, cy: number) => Float32Array.from({ length: w * w }, (_, p) => { const d = ((p % w) - cx) ** 2 + (Math.floor(p / w) - cy) ** 2; return d < 60 ? Math.exp(-d / 12) : 0; });
  const [x, y] = shiftOf(make(18, 20), make(21.4, 18), w, 3, 20); expect(x).toBeCloseTo(10.2, 0); expect(y).toBeCloseTo(6, 0); expect(shiftOf(make(20, 20), new Float32Array(w * w), w, 3, 20)).toEqual([0, 0]); expect(shiftOf(make(5, 5), make(35, 35), w, 3, 12)).toEqual([0, 0]);
});
