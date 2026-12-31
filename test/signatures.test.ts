import { expect, it } from 'vitest';
import { Sampler } from '../src/radar/derive';
import { beamHeight, D2R, destination, rangeAz } from '../src/radar/geo';
import { cannotCheck, findSignatures, signatureText, type SignatureInput, type SignatureKind } from '../src/radar/signatures';
import type { CellScan, Env, Grid, Sweep, Volume } from '../src/radar/types';

const site = { lat: 35.33, lon: -97.28, alt: 380 }, env: Env = { h0: 4, h20: 7, u: 15, v: 0 }, GATES = 300, N = 360;
const VCP = [0.5, 0.9, 1.3, 1.8, 2.4, 3.1, 4, 5.1, 6.4, 8, 10, 12.5, 15.6, 19.5];
interface P { z: number; d?: number; r?: number }
/** x east and y north of the storm, h above the radar, s and az as the radar sees it, all in km and degrees. */
type Scene = (x: number, y: number, h: number, s: number, az: number) => P | null;
type Storm = (x: number, y: number, h: number) => P | null;
interface Opt { dist?: number; tilts?: number[]; dual?: boolean; known?: boolean; env?: Env; dbz?: number }
/** Scans a made-up storm due east of the radar. */
function scan(f: Scene, o: Opt = {}): SignatureInput {
  const dist = o.dist ?? 50, dual = o.dual ?? true, mk = (scale: number, offset: number): Grid => ({ gates: GATES, first: 2, spacing: 0.5, scale, offset, data: new Uint16Array(N * GATES) });
  const sweeps = (o.tilts ?? VCP).map((el, index): Sweep => {
    const REF = mk(10, 1000), ZDR = mk(100, 2000), RHO = mk(1000, 2);
    for (let i = 0; i < N; i++) for (let g = 0; g < GATES; g++) {
      const r = 2 + g * 0.5, h = beamHeight(r, el), s = r * Math.cos(el * D2R), az = i + 0.5, x = s * Math.sin(az * D2R) - dist, y = s * Math.cos(az * D2R);
      if (Math.abs(x) > 45 || Math.abs(y) > 45) continue;
      const p = f(x, y, h, s, az); if (!p) continue; const q = i * GATES + g;
      REF.data[q] = p.z * 10 + 1000; ZDR.data[q] = (p.d ?? 0.3) * 100 + 2000; RHO.data[q] = (p.r ?? 0.99) * 1000 + 2;
    }
    return { index, el, n: N, time: index * 20000, end: index * 20000 + 18000, nyq: 30, complete: true, az: Float32Array.from({ length: N }, (_, i) => i + 0.5), grids: dual ? { REF, ZDR, RHO } : { REF } };
  });
  const v: Volume = { id: 'x', vcp: 12, time: 0, site, sweeps }, [lat, lon] = destination(site.lat, site.lon, dist, 90);
  const cell = { lat, lon, dbz: o.dbz ?? 60 } as CellScan;
  return { v, cells: [cell], env: o.env ?? env, levelsKnown: o.known ?? true, ref: new Sampler(v, 'REF', (s) => s.grids.REF!), ...(dual && { zdr: new Sampler(v, 'ZDR', (s) => s.grids.ZDR!), rho: new Sampler(v, 'RHO', (s) => s.grids.RHO!) }) };
}
const kinds = (q: SignatureInput) => findSignatures(q).map((s) => s.kind), only = (q: SignatureInput, k: SignatureKind) => { const h = findSignatures(q); expect(h.map((s) => s.kind)).toEqual([k]); return h[0]; };
/** A round storm with rain below the freezing level and ice above. */
const plain: Storm = (x, y, h) => { const r = Math.hypot(x, y); return r > 18 || h > 13 ? null : { z: 57 - r * 1.8, d: h < 4 ? 1.2 : 0.1 }; };
const away = (s: { lat: number; lon: number }, x: number, y: number) => rangeAz(s.lat, s.lon, ...destination(site.lat, site.lon, Math.hypot(50 + x, y), Math.atan2(50 + x, y) / D2R)).s;

it('finds nothing in an ordinary storm', () => { for (const dist of [18, 30, 50, 80, 105, 140]) expect(kinds(scan(plain, { dist }))).toEqual([]); });
it('finds nothing in widespread rain with a bright band', () => {
  const band: Scene = (_x, _y, h) => (h > 9 ? null : h > 3.4 && h < 4.1 ? { z: 42, d: 1.8, r: 0.93 } : { z: h < 4 ? 32 : 24, d: h < 4 ? 0.8 : 0.2 });
  for (const dist of [30, 60, 100]) expect(kinds(scan(band, { dist }))).toEqual([]);
});

const col = (top: number, half = 2.5): Storm => (x, y, h) => { const p = plain(x, y, h); return p && h < top && Math.hypot(x - 5, y + 5) < half ? { z: 48, d: 3, r: 0.95 } : p; };
it('finds a ZDR column and measures how tall it is', () => {
  const s = only(scan(col(6.5)), 'ZDR_COLUMN'); expect(away(s, 5, -5)).toBeLessThan(1.5); expect(s.m.depth).toBeGreaterThan(1.2); expect(s.m.depth).toBeLessThan(2.6); expect(s.cell).toBe(0); expect(s.strength).toBeGreaterThanOrEqual(0.5); expect(s.strength).toBeLessThanOrEqual(1);
});
it('does not call a ZDR column when it is short, thin, broken, off calibration or unsupported', () => {
  expect(kinds(scan(col(4.6)))).toEqual([]); expect(kinds(scan(col(6.5, 0.6)))).toEqual([]);
  const cut: Scene = (x, y, h) => (h > 3.6 && h < 5 ? plain(x, y, h) : col(6.5)(x, y, h)); expect(kinds(scan(cut))).toEqual([]);
  const off: Scene = (x, y, h) => { const p = plain(x, y, h); return p && { ...p, d: 1.5 }; }; expect(kinds(scan(off))).toEqual([]);
  expect(kinds(scan(col(6.5), { known: false }))).toEqual([]); expect(kinds(scan(col(6.5), { dual: false }))).toEqual([]);
  expect(kinds(scan(col(6.5), { tilts: [0.5, 4, 10] }))).toEqual([]); expect(kinds(scan(col(6.5), { dist: 135 }))).toEqual([]);
});
it('uses the height of the beam over the column, not over the storm centre', () => {
  // Close in, the 10 degree beam is 4 km up at the storm but only 1.8 km up over this warm rain nearer the radar
  const near: Scene = (x, y, h) => { const p = plain(x, y, h); return p && Math.hypot(x + 10, y) < 3 && h < 3.5 ? { z: 48, d: 3, r: 0.97 } : p; };
  expect(kinds(scan(near, { dist: 26 }))).toEqual([]);
});

/** Big drops along one side of the storm: +1 north, -1 south. */
const edge = (side: number, len = 9, warm = 1.2): Scene => (x, y, h) => { const p = plain(x, y, h), r = Math.hypot(x, y); return p && h < 3 && r > 9 && r < 15 && y * side > 0 && Math.abs(x) < len ? { z: 36, d: 4.3, r: 0.97 } : p && { ...p, d: h < 4 ? warm : 0.1 }; };
it('finds a ZDR arc on the inflow side', () => {
  const s = only(scan(edge(-1), { dist: 45 }), 'ZDR_ARC'); expect(s.m.zdr).toBeGreaterThan(3.5); expect(s.m.length).toBeGreaterThan(10); expect(s.lat).toBeLessThan(site.lat); expect(s.path!.length).toBeGreaterThanOrEqual(3);
});
it('does not call a ZDR arc on the other side, when short, when all rain is alike, too high or unsupported', () => {
  expect(kinds(scan(edge(1), { dist: 45 }))).toEqual([]); expect(kinds(scan(edge(-1, 2), { dist: 45 }))).toEqual([]); expect(kinds(scan(edge(-1, 9, 4), { dist: 45 }))).toEqual([]);
  expect(kinds(scan(edge(-1), { dist: 105 }))).toEqual([]); expect(kinds(scan(edge(-1), { dist: 45, known: false }))).toEqual([]);
  expect(kinds(scan(edge(-1), { dist: 45, env: { ...env, u: 1 } }))).toEqual([]); // no steering wind, no way to tell the side
});

const hail = (from: number, to: number, hot = 65): Scene => (x, y, h, s, az) => {
  const p = plain(x, y, h); if (h > from && h < to) { if (Math.hypot(x, y) < 3) return { z: hot, d: 0, r: 0.95 }; if (Math.abs(az - 90) < 2 && s > 50) { if (x < 9) return { z: 60 - x * 5, d: 1, r: 0.9 }; if (x < 24) return { z: 12 - x * 0.5, d: 3, r: 0.5 }; } if (x > 9) return null; }
  return p && (h > from && h < to && x > 9 ? null : p);
};
it('finds a three-body scatter spike pointing away from the radar', () => {
  const s = only(scan(hail(3, 8)), 'TBSS'); expect(s.m.dbz).toBeGreaterThanOrEqual(65); expect(s.m.length).toBeGreaterThan(12); expect(s.m.cc).toBeLessThan(0.7); expect(s.m.tilts).toBeGreaterThanOrEqual(2);
  const [a, b] = s.path!.map((p) => rangeAz(site.lat, site.lon, ...p)); expect(b.s - a.s).toBeGreaterThan(12); expect(Math.abs(a.az - b.az)).toBeLessThan(0.5); expect(Math.abs(a.az - 90)).toBeLessThan(2);
});
it('does not call a spike without a hail core, on one tilt, or among insects', () => {
  expect(kinds(scan(hail(3, 8, 54)))).toEqual([]); expect(kinds(scan(hail(4.2, 4.6)))).toEqual([]);
  const bugs: Scene = (x, y, h, s, az) => hail(3, 8)(x, y, h, s, az) ?? { z: 8, d: 4, r: 0.5 }; expect(kinds(scan(bugs))).toEqual([]);
  expect(kinds(scan(hail(3, 8), { dual: false }))).toEqual([]);
});

const pocket = (cap: boolean, open = false, inside = 20): Scene => (x, y, h) => {
  const r = Math.hypot(x, y); if (r > 18 || h > 13) return null;
  if (h > 2 && h < 7 && (r < 3 || (open && y < 0 && Math.abs(x) < 5))) return { z: inside };
  return !cap && h >= 7 ? { z: 25 } : { z: r < 10 ? 52 : 52 - (r - 10) * 3, d: h < 4 ? 1 : 0.1 };
};
it('finds a bounded weak echo region, with or without dual polarization', () => {
  for (const dual of [true, false]) { const s = only(scan(pocket(true), { dual }), 'BWER'); expect(away(s, 0, 0)).toBeLessThan(1.5); expect(s.m.rim - s.m.inside).toBeGreaterThan(15); expect(s.m.top).toBeGreaterThan(s.m.bottom); }
});
it('does not call a weak echo region that is open, uncapped, shallow or out of reach', () => {
  expect(kinds(scan(pocket(true, true)))).toEqual([]); expect(kinds(scan(pocket(false)))).toEqual([]); expect(kinds(scan(pocket(true, false, 46)))).toEqual([]);
  expect(kinds(scan(pocket(true), { dist: 130 }))).toEqual([]); expect(kinds(scan(pocket(true), { tilts: [0.5, 4] }))).toEqual([]);
});

it('copes with no storms, no sweeps and weak storms, and says what it could not check', () => {
  const q = scan(col(6.5)); expect(findSignatures({ ...q, cells: [] })).toEqual([]); expect(kinds(scan(col(6.5), { dbz: 40 }))).toEqual([]);
  const v = { ...q.v, sweeps: [] }, none = new Sampler(v, 'REF', (s) => s.grids.REF!); expect(findSignatures({ ...q, v, ref: none, zdr: none, rho: none })).toEqual([]);
  expect(cannotCheck(q)).toEqual([]); expect(cannotCheck({ ...q, levelsKnown: false })[0]).toMatch(/freezing level/); expect(cannotCheck(scan(plain, { dual: false }))[0]).toMatch(/dual-polarization/); expect(cannotCheck({ ref: none, levelsKnown: true })[0]).toMatch(/tilts/);
});
it('explains each kind in plain words, in either unit system', () => {
  for (const [q, k] of [[scan(col(6.5)), 'ZDR_COLUMN'], [scan(edge(-1), { dist: 45 }), 'ZDR_ARC'], [scan(hail(3, 8)), 'TBSS'], [scan(pocket(true)), 'BWER']] as const) for (const mi of [true, false]) {
    const t = signatureText(only(q, k), mi), all = `${t.title} ${t.what} ${t.why}`; expect(all).not.toMatch(/NaN|undefined|—|–/); expect(t.why).toMatch(/^Flagged because .*\d.*\.$/); expect(`${t.what} ${t.why}`.split(/\. |\.$/).filter(Boolean).length).toBeLessThanOrEqual(3);
  }
});
