import { describe, expect, it } from 'vitest';
import { arrows, crossing, dualDoppler, partners, type DualGrid } from '../src/radar/dualdoppler';
import { destination, rangeAz, RE, D2R } from '../src/radar/geo';
import { dice, scan, type Air } from './windkit';

const A = { lat: 36, lon: -98, alt: 400 }, far = destination(A.lat, A.lon, 90, 100), B = { lat: far[0], lon: far[1], alt: 250 }, T = 1.7e12;
const middle = destination(A.lat, A.lon, 45, 100), at = destination(middle[0], middle[1], 45, 10), els = [0.5, 0.9, 1.3, 1.8, 2.4, 3.1, 4, 5.1, 6.4, 8];
const base = { at, half: 30, spacing: 2, heights: [1.5, 3] }, make = (site: typeof A, air: Air, o = {}) => scan({ site, air, els, ...o });
const lat = (g: DualGrid, y: number) => g.at[0] + ((y - (g.n - 1) / 2) * g.spacing) / (RE * D2R), lon = (g: DualGrid, x: number, y: number) => g.at[1] + ((x - (g.n - 1) / 2) * g.spacing) / (RE * D2R * Math.cos(lat(g, y) * D2R));
/** Vector errors against the truth at the time of the grid, sorted. */
function errors(g: DualGrid, air: Air): number[] {
  const out: number[] = [];
  g.heights.forEach((z, k) => { for (let y = 0; y < g.n; y++) for (let x = 0; x < g.n; x++) { const i = (k * g.n + y) * g.n + x; if (g.u[i] === g.u[i]) { const w = air(lat(g, y), lon(g, x, y), z, g.time); out.push(Math.hypot(g.u[i] - w.u, g.v[i] - w.v)); } } });
  return out.sort((a, b) => a - b);
}
const at90 = (e: number[]) => e[Math.floor(e.length * 0.9)];
const steady: Air = (_a, _o, z) => ({ u: 12 + 3 * z, v: 15 - 2 * z });
/** A vortex 8 km across at peak wind, carried along. */
const spin = (c: { u: number; v: number }): Air => (la, lo, z, t) => {
  const dt = (t - T) / 1000, y = (la - at[0]) * RE * D2R - (c.v * dt) / 1000, x = (lo - at[1]) * RE * D2R * Math.cos(at[0] * D2R) - (c.u * dt) / 1000, r = Math.hypot(x, y) || 1e-6, s = 20 * (r / 8) * Math.exp(0.5 * (1 - (r / 8) ** 2));
  return { u: 10 + z - (s * y) / r, v: 5 + (s * x) / r };
};

describe('two radars', () => {
  it('gives back an even wind that changes with height, with each antenna at its own height', () => {
    const g = dualDoppler(make(A, steady), make(B, steady), base), e = errors(g, steady);
    expect(g.good).toBeGreaterThan(1000); expect(at90(e)).toBeLessThan(0.6);
    // Where only one tilt is near the height the wind there is a little off, and the estimate must say so
    for (const k of [0, 1]) for (const w of arrows(g, k)) { const t = steady(0, 0, g.heights[k], 0); expect(Math.hypot(w.u - t.u, w.v - t.v)).toBeLessThan(w.err); }
  });
  it('shows a vortex through folding and noise, and which way it turns', () => {
    const air = spin({ u: 0, v: 0 }), g = dualDoppler(make(A, air, { nyq: 16, noise: 1.5 }), make(B, air, { nyq: 20, noise: 1.5 }), base), e = errors(g, air);
    expect(g.good).toBeGreaterThan(1000); expect(at90(e)).toBeLessThan(2.5);
    const m = (g.n - 1) / 2, i = m * g.n + m; expect(g.v[i + 4] - g.v[i - 4]).toBeGreaterThan(30); expect(g.u[i + 4 * g.n] - g.u[i - 4 * g.n]).toBeLessThan(-30);
  });
  it('moves both looks to one time when it knows the storm motion', () => {
    const c = { u: 22, v: 12 }, air = spin(c), a = make(A, air, { t0: T - 100000 }), b = make(B, air, { t0: T + 100000 });
    const still = dualDoppler(a, b, base), moved = dualDoppler(a, b, { ...base, motion: c });
    expect(moved.apart).toBe(200); expect(at90(errors(moved, air))).toBeLessThan(1.5); expect(at90(errors(still, air))).toBeGreaterThan(3 * at90(errors(moved, air)));
  });
  it('leaves out points where the beams nearly line up', () => {
    const g = dualDoppler(make(A, steady), make(B, steady), { ...base, at: middle, half: 60 }); let seen = 0;
    for (let y = 0; y < g.n; y++) for (let x = 0; x < g.n; x++) if (g.u[y * g.n + x] === g.u[y * g.n + x]) { seen++; const q = crossing(A, B, lat(g, y), lon(g, x, y)); expect(q).toBeGreaterThanOrEqual(30); expect(q).toBeLessThanOrEqual(150); }
    expect(seen).toBeGreaterThan(500); expect(g.lost.angle).toBeGreaterThan(500); expect(g.u[((g.n - 1) / 2) * (g.n + 1)]).toBeNaN();
  });
  it('refuses scans too far apart in time', () => {
    const g = dualDoppler(make(A, steady), make(B, steady, { t0: T + 900000 }), base); expect(g.good).toBe(0); expect(g.why).toMatch(/15 minutes apart/);
    // Whole scans overlap here, but single tilts still have to match in time
    const p = dualDoppler(make(A, steady), make(B, steady, { t0: T + 200000 }), { ...base, gap: 150 }); expect(p.lost.time).toBeGreaterThan(0);
  });
  it('leaves gaps empty and does not smear into them', () => {
    const hole = (az: number, r: number) => !(r > 40 && r < 60 && az > 40 && az < 70), g = dualDoppler(make(A, steady, { echo: hole }), make(B, steady), base), full = dualDoppler(make(A, steady), make(B, steady), base);
    expect(g.good).toBeLessThan(full.good); expect(g.lost.echo).toBeGreaterThan(full.lost.echo); expect(errors(g, steady).at(-1)).toBeLessThanOrEqual(errors(full, steady).at(-1)! + 0.3);
    for (const w of arrows(g, 0)) { const p = rangeAz(A.lat, A.lon, w.lat, w.lon); expect(p.s > 43 && p.s < 57 && p.az > 43 && p.az < 67).toBe(false); }
  });
  it('masks noise', () => { const rnd = dice(9), g = dualDoppler(make(A, steady), make(B, steady, { bend: () => 40 * rnd() }), base); expect(g.good / (g.good + g.lost.quality)).toBeLessThan(0.02); });
  it('keeps its error estimate honest when air rises', () => {
    const up: Air = (a, o, z, t) => ({ ...steady(a, o, z, t), w: 10 }), g = dualDoppler(make(A, up), make(B, up), { ...base, heights: [4] }); let over = 0;
    for (const w of arrows(g, 0)) if (Math.hypot(w.u - 24, w.v - 7) > w.err * 1.05) over++;
    expect(g.good).toBeGreaterThan(300); expect(over / g.good).toBeLessThan(0.05);
  });
  it('explains an empty answer', () => {
    const a = make(A, steady); expect(dualDoppler({ ...a, sweeps: [] }, a, base).why).toMatch(/no finished velocity/); expect(dualDoppler(a, a, base).why).toMatch(/too close/);
    const g = dualDoppler(a, make(B, steady, { echo: () => false }), base); expect(g.good).toBe(0); expect(g.why).toMatch(/No place/); expect(arrows(g, 0)).toEqual([]); expect(arrows(g, 9)).toEqual([]);
  });
  it('picks a partner by angle and distance', () => {
    const C = { id: 'line', lat: destination(A.lat, A.lon, 250, 45)[0], lon: destination(A.lat, A.lon, 250, 45)[1] }, spot = destination(A.lat, A.lon, 60, 60);
    expect(partners(A, [C, { id: 'b', ...B }], spot).map((x) => x.id)).toEqual(['b']); expect(partners(A, [{ id: 'b', ...B }], destination(A.lat, A.lon, 200, 60))).toEqual([]);
  });
});
