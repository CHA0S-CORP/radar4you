/**
 * Rain over a loop, from the lowest tilt. Every scan becomes a map of rain rates, so the volume can be let go, and the rates are summed over time.
 * Nothing is added for stretches without scans, or before the first and after the last one.
 */
import { beamHeight, D2R, slantRange } from './geo';
import { LUT_BINS } from './level2';
import { evenLut, type LoopGrid, type Polar, type Span } from './swath';
import type { Volume } from './types';

/** `gap` is the longest time between scans that is still summed, ms. Clear-air patterns take ten minutes, so one missing storm scan is bridged and two are not. */
export const RAIN = { gap: 15 * 60000, min: 15, cap: 53, kdpCap: 200, from: 40, full: 48, cc: 0.8, ccWeak: 0.9, below: 0.3 };
/** Rain rate in mm/h from reflectivity (Z = 300 R^1.4, the usual NEXRAD setting). Stops at 53 dBZ, because above that it is hail. */
export const rateZ = (dbz: number) => (dbz < RAIN.min ? 0 : Math.pow(Math.pow(10, Math.min(dbz, RAIN.cap) / 10) / 300, 1 / 1.4));
/** Rain rate in mm/h from specific phase, which hail hardly changes. */
export const rateKdp = (k: number) => (k > 0 ? Math.min(RAIN.kdpCap, 44 * Math.pow(k, 0.822)) : 0);
/** Echo that is not rain: birds, insects, smoke, debris, ground clutter. Only dual polarization can tell. */
export const notRain = (dbz: number, cc: number) => cc < RAIN.cc || (cc < RAIN.ccWeak && dbz < 25);
/** The rate for one gate. Missing values are NaN. `rain` says the beam is below the melting layer, where phase means rain. */
export function rate(dbz: number, kdp: number, cc: number, rain: boolean): number {
  if (!(dbz >= RAIN.min) || notRain(dbz, cc)) return 0;
  const z = rateZ(dbz); if (!rain || kdp !== kdp || dbz <= RAIN.from) return z;
  const w = Math.min(1, (dbz - RAIN.from) / (RAIN.full - RAIN.from)); return z * (1 - w) + rateKdp(kdp) * w;
}

export interface RainScan { ref: Polar; kdp?: Polar; rho?: Polar; /** Freezing level above the radar, km. */ h0: number }
export interface RainGrid extends LoopGrid {
  from: number; to: number; scans: number; /** Scans that also used phase. */ dual: number;
  /** Minutes that were summed, and stretches that were not because scans are missing. */ minutes: number; gaps: Span[];
  /** Share of the area with less time than that, where a scan had missing directions or a shorter range. 0 to 1. */ short: number;
  /** km from the radar where the middle of the beam reaches the freezing level. Past it the totals say little. */ sure: number;
}
/** Half width of the map in km, and cells per side. One cell is 1 km. */
const H = 230, W = 2 * H + 1, NONE = 65535, SAME = 15000, C = 3, CW = Math.ceil(W / C), FAST = 45;
/** Rates in 0.02 mm/h. NONE marks places the scan did not see. */
interface Layer { id: string; t: number; r: Uint16Array; holes: boolean; dual: boolean; sure: number; h0: number }
interface Pair { a: Layer; b: Layer; d: [number, number] }

function sampleOf(p: Polar | undefined) {
  if (!p) return null; const { g, lut, n } = p;
  /** NaN where empty, undefined where the scan did not look. */
  return (s: number, bin: number): number | undefined => {
    const q = lut[bin], k = Math.round(((p.flat ? s : slantRange(s, p.el)) - g.first) / g.spacing);
    if (!(q >= 0) || k >= g.gates) return undefined; if (k < 0) return NaN;
    const raw = g.data[(Math.round(q) % n) * g.gates + k]; return raw < 2 ? NaN : (raw - g.offset) / g.scale;
  };
}
/** Coarse picture of the rain for finding how it moved. */
function coarse(l: Layer) { const o = new Float32Array(CW * CW); for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) { const v = l.r[y * W + x]; if (v && v !== NONE) o[Math.floor(y / C) * CW + Math.floor(x / C)] += Math.sqrt(v); } return o; }
/** How far the rain as a whole moved from one scan to the next, km east and north. Zero when the two do not match clearly better that way. */
export function shiftOf(a: Float32Array, b: Float32Array, w: number, cell: number, max: number): [number, number] {
  const m = Math.ceil(max / cell), at: number[] = []; let sa = 0, sb = 0; for (let i = 0; i < a.length; i++) { if (a[i]) at.push(i); sa += a[i] * a[i]; sb += b[i] * b[i]; }
  if (at.length < 12 || !sb) return [0, 0];
  const S = 2 * m + 1, f = new Float64Array(S * S), norm = Math.sqrt(sa * sb); let best = -1;
  for (let y = -m; y <= m; y++) for (let x = -m; x <= m; x++) {
    let s = 0; for (const p of at) { const u = (p % w) + x, v = Math.floor(p / w) + y; if (u >= 0 && v >= 0 && u < w && v < w) s += a[p] * b[v * w + u]; }
    const k = (y + m) * S + x + m; f[k] = s / norm; if (best < 0 || f[k] > f[best]) best = k;
  }
  const x = best % S, y = Math.floor(best / S), top = f[best], still = f[m * S + m];
  if (top < 0.5 || (best !== m * S + m && top < still + 0.01) || x === 0 || y === 0 || x === S - 1 || y === S - 1) return [0, 0];
  const sub = (l: number, r: number) => { const q = l + r - 2 * top; return q < -1e-9 ? Math.max(-0.5, Math.min(0.5, (0.5 * (l - r)) / q)) : 0; };
  const d: [number, number] = [(x - m + sub(f[best - 1], f[best + 1])) * cell, -(y - m + sub(f[best - S], f[best + S])) * cell];
  return Math.hypot(...d) > max ? [0, 0] : d;
}

export class Rain {
  private layers: Layer[] = []; private pairs: Pair[] = []; private sum = new Float64Array(W * W); private time = new Float64Array(W * W); private made: RainGrid | null = null;
  constructor(public site: Volume['site']) {}
  get ids(): Set<string> { return new Set(this.layers.map((l) => l.id)); }
  /** Freezing level a scan was measured with, or undefined when it has not been. */
  level(id: string) { return this.layers.find((l) => l.id === id)?.h0; }
  get size() { return this.layers.length; }
  get bytes() { return this.layers.length * W * W * 2 + this.sum.byteLength * 2; }
  /** Take in one sweep of the lowest tilt. The same id again replaces it, and so does another sweep within a few seconds unless it knows less. */
  add(id: string, t: number, s: RainScan) {
    if (!Number.isFinite(t)) return;
    const twin = this.layers.find((l) => l.id !== id && Math.abs(l.t - t) < SAME); if (twin?.dual && !s.kdp) return;
    const z = sampleOf(s.ref)!, k = sampleOf(s.kdp), c = sampleOf(s.rho), r = new Uint16Array(W * W).fill(NONE), bad: number[] = [], odd = new Uint8Array(W * W); let holes = false;
    const height = Array.from({ length: H + 2 }, (_, q) => beamHeight(slantRange(q, s.ref.el), s.ref.el)), past = height.findIndex((h) => h > s.h0), sure = past < 0 ? H : past;
    for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
      const dx = x - H, dy = H - y; if (Math.hypot(dx, dy) > H) continue;
      // Rates are averaged, not reflectivity: the average of dBZ is too low
      let sum = 0, n = 0, no = 0;
      for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
        const u = dx + i * 0.5 - 0.25, v = dy + j * 0.5 - 0.25, q = Math.hypot(u, v), bin = Math.min(LUT_BINS - 1, Math.floor(((Math.atan2(u, v) / D2R + 360) % 360) * (LUT_BINS / 360))), dbz = z(q, bin);
        if (dbz === undefined) continue; n++; if (!(dbz >= RAIN.min)) continue;
        const cc = c?.(q, bin) ?? NaN; if (notRain(dbz, cc)) { no++; continue; }
        sum += rate(dbz, k?.(q, bin) ?? NaN, cc, height[Math.round(q)] < s.h0 - RAIN.below);
      }
      if (n) r[y * W + x] = Math.min(NONE - 1, Math.round((sum / n) * 50)); else holes = true;
      if (no) { bad.push(y * W + x); odd[y * W + x] = 1; }
    }
    // A mast or a few bad gates in the middle of rain are not a dry spot: take the rate around them. Where most of the surroundings are not rain either, it stays dry
    for (const p of bad) {
      let v = 0, m = 0, all = 0; for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const u = (p % W) + i, w = Math.floor(p / W) + j; if (u < 0 || w < 0 || u >= W || w >= W || r[w * W + u] === NONE) continue; all++; if (!odd[w * W + u]) { v += r[w * W + u]; m++; } }
      if (m * 2 > all) r[p] = Math.max(r[p], Math.round(v / m));
    }
    this.layers = this.layers.filter((l) => l.id !== id && l !== twin);
    this.layers.push({ id, t, r, holes, dual: !!k, sure, h0: s.h0 }); this.layers.sort((a, b) => a.t - b.t); this.made = null;
  }
  /** Drop scans that left the loop. A scan that was only evicted from memory must stay. */
  retain(keep: (id: string) => boolean) { const l = this.layers.filter((x) => keep(x.id)); if (l.length !== this.layers.length) { this.layers = l; this.made = null; } }
  /** Add (or take back) the rain between two scans. The rates change evenly from one to the other while the pattern moves along. */
  private pour({ a, b, d }: Pair, sign: 1 | -1) {
    const { sum, time } = this, hours = (b.t - a.t) / 3600000, n = Math.max(1, Math.ceil(Math.hypot(...d))), any = a.holes || b.holes, A = a.r, B = b.r;
    // Trapezoid rule over the steps, which is exact where nothing moves
    for (let i = 0; i <= n; i++) {
      const f = i / n, w = (sign * hours * (i === 0 || i === n ? 0.5 : 1)) / n / 50;
      for (const [g, R, dx, dy] of [[1 - f, A, -f * d[0], f * d[1]], [f, B, (1 - f) * d[0], -(1 - f) * d[1]]] as const) {
        if (!g) continue; const x0 = Math.floor(dx), y0 = Math.floor(dy), fx = dx - x0, fy = dy - y0;
        const c00 = w * g * (1 - fx) * (1 - fy), c10 = w * g * fx * (1 - fy), c01 = w * g * (1 - fx) * fy, c11 = w * g * fx * fy, lx = Math.max(0, -x0), hx = Math.min(W, W - 1 - x0), ly = Math.max(0, -y0), hy = Math.min(W, W - 1 - y0);
        for (let y = ly; y < hy; y++) for (let x = lx, p = y * W + lx, q = (y + y0) * W + lx + x0; x < hx; x++, p++, q++) {
          const v00 = R[q], v10 = R[q + 1], v01 = R[q + W], v11 = R[q + W + 1];
          if (!(v00 | v10 | v01 | v11) || (any && (A[p] === NONE || B[p] === NONE))) continue;
          sum[p] += (v00 === NONE ? 0 : v00 * c00) + (v10 === NONE ? 0 : v10 * c10) + (v01 === NONE ? 0 : v01 * c01) + (v11 === NONE ? 0 : v11 * c11);
        }
      }
    }
    for (let p = 0; p < time.length; p++) if (A[p] !== NONE && B[p] !== NONE) time[p] += sign * hours * 60;
  }
  /** Totals so far in mm, or null with fewer than two scans to sum between. Only what changed since last time is worked out again. */
  build(): RainGrid | null {
    const L = this.layers, gaps: Span[] = [], next: Pair[] = []; if (this.made) return this.made;
    let minutes = 0;
    for (let i = 1; i < L.length; i++) {
      const a = L[i - 1], b = L[i], dt = b.t - a.t; if (dt > RAIN.gap) { gaps.push({ from: a.t, to: b.t }); continue; }
      minutes += dt / 60000; next.push(this.pairs.find((p) => p.a === a && p.b === b) ?? { a, b, d: [NaN, NaN] });
    }
    for (const p of this.pairs) if (!next.includes(p)) this.pour(p, -1);
    for (const p of next) if (p.d[0] !== p.d[0]) { p.d = shiftOf(coarse(p.a), coarse(p.b), CW, C, (FAST * (p.b.t - p.a.t)) / 1e6 + C); this.pour(p, 1); }
    this.pairs = next; if (!next.length) { this.sum.fill(0); this.time.fill(0); return null; }
    const n = 720, gates = H, data = new Uint16Array(n * gates), { sum, time } = this; let less = 0, all = 0;
    for (let i = 0; i < n; i++) for (let k = 0; k < gates; k++) {
      const s = k + 0.5, a = (i + 0.5) * 0.5 * D2R, x = H + s * Math.sin(a), y = H - s * Math.cos(a), x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0, p = y0 * W + x0;
      const near = Math.round(y) * W + Math.round(x); all += s; if (time[near] < minutes * 0.95) less += s; if (time[near] < 1e-6) continue;
      const mm = (sum[p] * (1 - fx) + sum[p + 1] * fx) * (1 - fy) + (sum[p + W] * (1 - fx) + sum[p + W + 1] * fx) * fy;
      if (mm >= 0.1) data[i * gates + k] = Math.min(65535, Math.round(mm * 100 + 2));
    }
    const last = L[L.length - 1];
    return (this.made = {
      field: 'RAIN', gates, first: 0.5, spacing: 1, scale: 100, offset: 2, data, n, el: 0, time: last.t, nyq: 0, lut: evenLut(), site: this.site, tilt: -1, pass: 0, passes: 1,
      from: L[0].t, to: last.t, scans: L.length, dual: L.filter((l) => l.dual).length, minutes, gaps, short: less / all, sure: Math.min(...L.map((l) => l.sure)),
    });
  }
}
