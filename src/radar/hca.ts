/**
 * What the radar is probably seeing at each gate: a fuzzy-logic classifier in the manner of the WSR-88D one
 * (Park et al. 2009, Weather and Forecasting 24, 730-748). Every class scores each measurement between 0 and 1,
 * the scores are averaged with weights, and the best class wins. The melting layer limits which classes may compete.
 * Simplified: no attenuation correction, no confidence factors for noise or blockage, no ZDR calibration.
 */
import { beamHeight } from './geo';
import { azLut, LUT_BINS } from './level2';
import type { Env, Grid, Sweep } from './types';
import type { Palette } from '../render/palettes';

export interface HcaClass { code: number; id: string; name: string; hint: string; color: [number, number, number] }
/** In code order. Colors stay close to those of the National Weather Service product. */
export const HCA_CLASSES: HcaClass[] = [
  { code: 0, id: 'UK', name: 'Unknown', hint: 'No class fits well. Tornado debris and false echoes behind hail can land here.', color: [112, 78, 164] },
  { code: 1, id: 'GC', name: 'Ground clutter', hint: 'Buildings, trees or hills. Debris can look the same.', color: [98, 92, 84] },
  { code: 2, id: 'BI', name: 'Biological', hint: 'Birds, bats or insects.', color: [168, 170, 176] },
  { code: 3, id: 'IC', name: 'Ice crystals', hint: 'Tiny crystals high in the cloud.', color: [250, 196, 214] },
  { code: 4, id: 'DS', name: 'Dry snow', hint: 'Snowflakes in air below freezing. Often high above rain at the ground.', color: [140, 220, 244] },
  { code: 5, id: 'WS', name: 'Wet snow', hint: 'Melting snowflakes, usually near the freezing level.', color: [58, 126, 226] },
  { code: 6, id: 'GR', name: 'Graupel', hint: 'Soft, small ice pellets inside a storm.', color: [206, 104, 218] },
  { code: 7, id: 'RA', name: 'Rain', hint: 'Light to moderate rain.', color: [116, 226, 120] },
  { code: 8, id: 'BD', name: 'Big drops', hint: 'A few large drops, often at the edge of a storm.', color: [236, 208, 92] },
  { code: 9, id: 'HR', name: 'Heavy rain', hint: 'Heavy rain.', color: [24, 142, 58] },
  { code: 10, id: 'HA', name: 'Hail with rain', hint: 'Hail, usually mixed with rain. Says nothing about its size.', color: [238, 52, 48] },
];
const [UK, GC, BI, IC, DS, WS, GR, RA, BD, HR, HA] = HCA_CLASSES.map((c) => c.code);
/** Class for a value read from the grid, or undefined. */
export const hcaClass = (v: number): HcaClass | undefined => HCA_CLASSES[Math.round(v)];
/** Solid bands half a code either side of each class, so the lookup texture never mixes two colors. Draw with smoothing off. */
export const HCA_PALETTE: Palette = {
  name: 'Classes', units: '', factor: 1, rf: [92, 74, 120, 210],
  stops: [...HCA_CLASSES.map((c) => ({ v: c.code - 0.5, c: [...c.color, 255], to: [...c.color, 255] })), { v: HCA_CLASSES.length - 0.5, c: [...HCA_CLASSES[HCA_CLASSES.length - 1].color, 255] }],
};

type T4 = [number, number, number, number];
/** Trapezoid: 0 outside x1..x4, 1 between x2 and x3. */
const trap = (x: number, a: number, b: number, c: number, d: number) => (x <= a || x >= d ? 0 : x < b ? (x - a) / (b - a) : x > c ? (d - x) / (d - c) : 1);
const f1 = (z: number) => -0.5 + 2.5e-3 * z + 7.5e-4 * z * z, f2 = (z: number) => 0.68 - 4.81e-2 * z + 2.92e-3 * z * z, f3 = (z: number) => 1.42 + 6.67e-2 * z + 4.85e-4 * z * z;
const g1 = (z: number) => -44 + 0.8 * z, g2 = (z: number) => -22 + 0.5 * z;
/** Limits for Z, ZDR (given Z), RHO, 10 log KDP (given Z), and the texture of Z and phase, then the weights in that order. */
interface Rule { c: number; z: T4; d: (z: number) => T4; r: T4; k: (z: number) => T4; sz: T4; sp: T4; w: [number, number, number, number, number, number] }
const anyK = (): T4 => [-31, -30.5, 10, 20], calmZ: T4 = [-1, 0, 3, 6], calmP: T4 = [-1, 0, 15, 30];
const RULES: Rule[] = [
  { c: GC, z: [15, 20, 70, 80], d: () => [-4, -2, 1, 2], r: [0.5, 0.6, 0.9, 0.95], k: anyK, sz: [2, 4, 10, 15], sp: [30, 40, 50, 60], w: [0.2, 0.4, 1, 0, 0.6, 0.8] },
  { c: BI, z: [5, 10, 20, 30], d: () => [0, 2, 10, 12], r: [0.3, 0.5, 0.8, 0.83], k: anyK, sz: [1, 2, 4, 7], sp: [8, 10, 40, 60], w: [0.4, 0.6, 1, 0, 0.8, 0.8] },
  { c: DS, z: [5, 10, 35, 40], d: () => [-0.3, 0, 0.3, 0.6], r: [0.95, 0.98, 1, 1.06], k: anyK, sz: calmZ, sp: calmP, w: [1, 0.8, 0.6, 0, 0.2, 0.2] },
  { c: WS, z: [25, 30, 40, 50], d: () => [0.5, 1, 2, 3], r: [0.88, 0.92, 0.95, 0.985], k: anyK, sz: calmZ, sp: calmP, w: [0.6, 0.8, 1, 0, 0.2, 0.2] },
  { c: IC, z: [0, 5, 20, 25], d: () => [0.1, 0.4, 3, 3.3], r: [0.95, 0.98, 1, 1.06], k: () => [-5, 0, 10, 15], sz: calmZ, sp: calmP, w: [1, 0.6, 0.4, 0.5, 0.2, 0.2] },
  { c: GR, z: [25, 35, 50, 55], d: (z) => [-0.3, 0, f1(z), f1(z) + 0.3], r: [0.9, 0.97, 1, 1.06], k: anyK, sz: calmZ, sp: calmP, w: [0.8, 1, 0.4, 0, 0.2, 0.2] },
  { c: BD, z: [20, 25, 45, 50], d: (z) => [f2(z) - 0.3, f2(z), f3(z), f3(z) + 1], r: [0.92, 0.95, 1, 1.06], k: (z) => [g1(z) - 1, g1(z), g2(z), g2(z) + 1], sz: calmZ, sp: calmP, w: [0.8, 1, 0.6, 0, 0.2, 0.2] },
  { c: RA, z: [5, 10, 45, 50], d: (z) => [f1(z) - 0.3, f1(z), f2(z), f2(z) + 0.5], r: [0.95, 0.97, 1, 1.06], k: (z) => [g1(z) - 1, g1(z), g2(z), g2(z) + 1], sz: calmZ, sp: calmP, w: [1, 0.8, 0.6, 0, 0.2, 0.2] },
  { c: HR, z: [40, 45, 55, 60], d: (z) => [f1(z) - 0.3, f1(z), f2(z), f2(z) + 0.5], r: [0.92, 0.95, 1, 1.06], k: (z) => [g1(z) - 1, g1(z), g2(z), g2(z) + 1], sz: calmZ, sp: calmP, w: [1, 0.8, 0.6, 1, 0.2, 0.2] },
  { c: HA, z: [45, 50, 75, 80], d: (z) => [-0.3, 0, f1(z), f1(z) + 0.5], r: [0.85, 0.9, 1, 1.06], k: (z) => [-31, -30.5, g1(z), g1(z) + 1], sz: calmZ, sp: calmP, w: [1, 0.8, 0.6, 1, 0.2, 0.2] },
];
const bits = (...c: number[]) => c.reduce((a, x) => a | (1 << x), 0);
const BELOW = bits(GC, BI, BD, RA, HR, HA), ENTER = bits(GC, BI, WS, GR, BD, RA, HR, HA), INSIDE = bits(DS, WS, GR, BD, HA), LEAVE = bits(DS, WS, IC, GR, BD, HA), ABOVE = bits(DS, IC, GR, HA);
/** Half the width of the beam in degrees, and the usual depth of the melting layer in km. */
const HALF = 0.475, MELT = 0.5;
/** Classes that can exist where the beam is: below, entering, inside, leaving or above the melting layer. h0 is km above the radar. */
export function allowedAt(r: number, el: number, h0: number): number {
  // Freezing down to the ground: nothing melts, but the ground and birds are still there
  if (h0 <= 0.05) return ABOVE | bits(GC, BI);
  const top = h0, bottom = Math.max(0, h0 - MELT), h = beamHeight(r, el);
  if (beamHeight(r, el + HALF) < bottom) return BELOW;
  if (h < bottom) return ENTER;
  if (h < top) return INSIDE;
  return beamHeight(r, el - HALF) < top ? LEAVE : ABOVE;
}
/** Thresholds past which a class makes no physical sense, whatever its score. */
function ruledOut(c: number, z: number, d: number, r: number, moving: boolean): boolean {
  // Added here: no kind of rain, snow or hail is this mixed up. Without it tornado debris comes out as hail with rain
  if (r < 0.8 && c !== GC && c !== BI) return true;
  switch (c) {
    case GC: return moving;
    case BI: return r > 0.97 || z > 35;
    case DS: return d > 2;
    case WS: return z < 20 || d < 0;
    case IC: return z > 40;
    case GR: return z < 10 || z > 60;
    case BD: return d < f2(z) - 0.3;
    case RA: return z > 50;
    case HR: return z < 30;
    case HA: return z < 40;
  }
  return false;
}

/** Running mean over 2 * half + 1 gates, leaving out empty ones. NaN where the gate itself is empty. */
function mean(x: Float64Array, half: number, out: Float64Array, s: Float64Array, c: Float64Array) {
  const n = x.length;
  for (let g = 0; g < n; g++) { const ok = x[g] === x[g]; s[g + 1] = s[g] + (ok ? x[g] : 0); c[g + 1] = c[g] + (ok ? 1 : 0); }
  for (let g = 0; g < n; g++) { const a = Math.max(0, g - half), b = Math.min(n, g + half + 1); out[g] = x[g] === x[g] ? (s[b] - s[a]) / (c[b] - c[a]) : NaN; }
}

export interface HcaOptions {
  /** Any velocity scan of the same tilt. Moving echo cannot be ground clutter. */
  vel?: { s: Sweep; g: Grid };
  /** Known ZDR error of this radar in dB, subtracted first. */
  zdrBias?: number;
}
/**
 * Class code for each gate of one sweep, or null if the sweep has no dual-polarization data. The grid is laid out like REF:
 * raw 0 is no echo or no dual-polarization data, raw 1 is range folded, otherwise raw = code + 2, so readGrid and the shader work unchanged. Codes are labels: never average them.
 */
export function hca(s: Sweep, kdp: Grid | undefined, env: Env, o: HcaOptions = {}): Grid | null {
  const zg = s.grids.REF, dg = s.grids.ZDR, rg = s.grids.RHO, pg = s.grids.PHI;
  if (!zg || !dg || !rg) return null;
  const { gates, first, spacing } = zg, raw = new Uint8Array(s.n * gates), km = (d: number) => Math.max(1, Math.round(d / 2 / spacing));
  const buf = () => new Float64Array(gates), z = buf(), d = buf(), r = buf(), p = buf(), k = buf(), zm = buf(), dm = buf(), rm = buf(), t = buf(), sz = buf(), sp = buf(), S = new Float64Array(gates + 1), C = new Float64Array(gates + 1);
  const index = (g?: Grid) => (g ? Int32Array.from({ length: gates }, (_, i) => { const q = Math.round((first + i * spacing - g.first) / g.spacing); return q >= 0 && q < g.gates ? q : -1; }) : null);
  const di = index(dg)!, ri = index(rg)!, pi = index(pg), ki = index(kdp), vi = index(o.vel?.g), vl = o.vel && azLut(o.vel.s), bias = o.zdrBias ?? 0;
  const read = (g: Grid, i: number, q: number) => { const v = q < 0 ? 0 : g.data[i * g.gates + q]; return v < 2 ? NaN : (v - g.offset) / g.scale; };
  const can = Int32Array.from({ length: gates }, (_, g) => allowedAt(first + g * spacing, s.el, env.h0));
  /** Spread about a running mean, over the same window. */
  const texture = (x: Float64Array, half: number, out: Float64Array) => { mean(x, half, t, S, C); for (let g = 0; g < gates; g++) t[g] = (x[g] - t[g]) ** 2; mean(t, half, out, S, C); for (let g = 0; g < gates; g++) out[g] = Math.sqrt(out[g]); };
  for (let i = 0; i < s.n; i++) {
    let last = NaN, any = false;
    for (let g = 0; g < gates; g++) {
      z[g] = read(zg, i, g); d[g] = read(dg, i, di[g]) - bias; r[g] = read(rg, i, ri[g]); if (z[g] === z[g]) any = true;
      let v = pg ? read(pg, i, pi![g]) : NaN; if (v === v) { if (last === last) v += 360 * Math.round((last - v) / 360); last = v; } p[g] = v;
      k[g] = kdp ? read(kdp, i, ki![g]) : NaN;
    }
    if (!any) continue;
    texture(z, km(1), sz); texture(p, km(2), sp); mean(z, km(1), zm, S, C); mean(d, km(2), dm, S, C); mean(r, km(2), rm, S, C);
    const vr = vl ? vl[Math.min(LUT_BINS - 1, Math.floor((((s.az[i] % 360) + 360) % 360) * (LUT_BINS / 360)))] : -1, vrow = vr < 0 ? -1 : Math.round(vr) % o.vel!.s.n;
    for (let g = 0; g < gates; g++) {
      const Z = zm[g], D = dm[g], R = rm[g];
      if (Z !== Z || ri[g] < 0 || di[g] < 0) continue; // no echo, or past the reach of dual polarization
      const at = i * gates + g;
      // On middle tilts reflectivity reaches farther than the rest. That is missing data, not an unknown target
      if (D !== D || R !== R) { if (rg.data[i * rg.gates + ri[g]] === 1 || dg.data[i * dg.gates + di[g]] === 1) raw[at] = 1; continue; }
      raw[at] = UK + 2;
      const lk = k[g] !== k[g] ? NaN : k[g] > 1e-3 ? 10 * Math.log10(k[g]) : -30, v = vrow < 0 ? NaN : read(o.vel!.g, vrow, vi![g]), moving = Math.abs(v) > 1;
      let best = 0.5, code = UK;
      for (const q of RULES) {
        if (!(can[g] & (1 << q.c)) || ruledOut(q.c, Z, D, R, moving)) continue;
        const w = q.w; let sum = 0, tot = 0;
        const add = (x: number, l: T4, n: number) => { if (n && x === x) { sum += n * trap(x, l[0], l[1], l[2], l[3]); tot += n; } };
        add(Z, q.z, w[0]); add(D, q.d(Z), w[1]); add(R, q.r, w[2]); add(lk, q.k(Z), w[3]); add(sz[g], q.sz, w[4]); add(sp[g], q.sp, w[5]);
        const a = tot ? sum / tot : 0;
        if (a > best) { best = a; code = q.c; }
      }
      raw[at] = code + 2;
    }
  }
  return { gates, first, spacing, scale: 1, offset: 2, data: mode(raw, s.az, s.n, gates) };
}
/** Each gate takes the commonest class among itself and its eight neighbours. A tie keeps what was there. */
function mode(raw: Uint8Array, az: Float32Array, n: number, gates: number): Uint8Array {
  const out = new Uint8Array(raw.length), c = new Uint8Array(HCA_CLASSES.length + 2);
  for (let i = 0; i < n; i++) {
    const rows = [i]; for (const j of [(i + n - 1) % n, (i + 1) % n]) if (j !== i && Math.abs(((az[j] - az[i] + 540) % 360) - 180) < 2) rows.push(j);
    for (let g = 0; g < gates; g++) {
      const own = raw[i * gates + g]; if (own < 2) { out[i * gates + g] = own; continue; }
      c.fill(0); for (const j of rows) for (let q = Math.max(0, g - 1); q <= Math.min(gates - 1, g + 1); q++) c[raw[j * gates + q]]++;
      let b = own; for (let q = 2; q < c.length; q++) if (c[q] > c[b]) b = q;
      out[i * gates + g] = b;
    }
  }
  return out;
}
