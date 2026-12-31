import { azLut, LUT_BINS, passesFor, tiltsOf } from './level2';
import { beamHeight, D2R, destination, rangeAz, slantRange } from './geo';
import type { CellScan, Env, Field, Grid, Moment, Sweep, Volume } from './types';

export const DEFAULT_ENV: Env = { h0: 4, h20: 7, u: 0, v: 0 };

/** Specific differential phase: slope of smoothed PhiDP over a 5 km window, only where CC says "rain or hail". */
export function kdp(s: Sweep): Grid {
  const p = s.grids.PHI!, rho = s.grids.RHO, { gates, spacing } = p, out = new Uint16Array(s.n * gates);
  const half = Math.max(4, Math.round(2.5 / spacing)), RUN = 8;
  const val = new Float64Array(gates), use = new Uint8Array(gates), part = new Int32Array(gates);
  const x = new Float64Array(gates + 1), y = new Float64Array(gates + 1), xx = new Float64Array(gates + 1), xy = new Float64Array(gates + 1), c = new Float64Array(gates + 1);
  for (let r = 0; r < s.n; r++) {
    // Follow the phase gate by gate. A value far off the trend is left out, but a run of far-off values that agree with
    // each other becomes the new trend, so clutter or a spike cannot blank the rest of the radial.
    let last = NaN, run: number[] = [], near = 0;
    const from = [0], follow = (raw: number, to: number) => { const v = (raw - p.offset) / p.scale; return v + 360 * Math.round((to - v) / 360); };
    use.fill(0);
    for (let g = 0; g < gates; g++) {
      const raw = p.data[r * gates + g];
      const rg = rho ? Math.round((p.first + g * spacing - rho.first) / rho.spacing) : -1;
      const rr = rho && rg >= 0 && rg < rho.gates ? (rho.data[r * rho.gates + rg] - rho.offset) / rho.scale : 1;
      if (!(raw > 1 && rr > 0.85)) continue;
      const v = isNaN(last) ? NaN : follow(raw, last);
      if (Math.abs(v - last) <= 60) { val[g] = v; use[g] = 1; last = last * 0.8 + v * 0.2; run = []; continue; }
      let q = run.length ? follow(raw, near) : follow(raw, 180);
      if (run.length && Math.abs(q - near) > 60) { run = []; q = follow(raw, 180); }
      near = run.length ? near * 0.8 + q * 0.2 : q; val[g] = q; run.push(g);
      if (run.length < RUN) continue;
      if (!isNaN(last)) from.push(run[0]);
      for (const k of run) use[k] = 1;
      last = near; run = [];
    }
    for (let g = 0, k = 0; g < gates; g++) {
      while (k + 1 < from.length && g >= from[k + 1]) k++;
      part[g] = k;
      const d = g * spacing, w = use[g], v = w ? val[g] : 0;
      c[g + 1] = c[g] + w; x[g + 1] = x[g] + w * d; y[g + 1] = y[g] + w * v; xx[g + 1] = xx[g] + w * d * d; xy[g + 1] = xy[g] + w * d * v;
    }
    for (let g = 0; g < gates; g++) {
      if (p.data[r * gates + g] < 2) continue;
      const a = Math.max(from[part[g]], g - half), b = Math.min(from[part[g] + 1] ?? gates, g + half + 1), n = c[b] - c[a];
      if (n < half) continue;
      const sx = x[b] - x[a], den = n * (xx[b] - xx[a]) - sx * sx;
      if (den < 1e-6) continue;
      const k = (n * (xy[b] - xy[a]) - sx * (y[b] - y[a])) / den / 2;
      if (k > -5 && k < 20) out[r * gates + g] = Math.round(k * 100 + 1000);
    }
  }
  return { gates, first: p.first, spacing, scale: 100, offset: 1000, data: out };
}

/** Usual spacing of a sweep's radials in degrees. Not 360 / n, which is wrong when radials are missing. */
function azStep(s: Sweep): number {
  const d: number[] = [];
  for (let i = 1; i < s.n; i++) { const x = (s.az[i] - s.az[i - 1] + 360) % 360; if (x > 0.05) d.push(x); }
  return d.sort((a, b) => a - b)[d.length >> 1] || 360 / s.n;
}
/** Degrees from azimuth a to b, -180 to 180. */
const turn = (a: number, b: number) => ((b - a + 540) % 360) - 180;

/** Azimuthal shear (10^-2 /s, cyclonic positive) by linear least squares on unfolded velocity. */
export function rotation(s: Sweep, vel: Grid): Grid {
  const { gates, spacing, first, scale, offset, data } = vel, out = new Uint16Array(s.n * gates), n = s.n, step = azStep(s), dAz = step * D2R;
  const kr = Math.max(1, Math.round(0.4 / spacing));
  for (let g = 0; g < gates; g++) {
    const r = first + g * spacing;
    if (r < 3 || r > 175) continue;
    const ka = Math.max(1, Math.min(24, (n - 1) >> 1, Math.round(1.25 / (r * dAz))));
    for (let i = 0; i < n; i++) {
      if (data[i * gates + g] < 2) continue;
      let c = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
      for (let a = -ka; a <= ka; a++) {
        const q = (i + a + n) % n, x = turn(s.az[i], s.az[q]) / step;
        if (Math.abs(x) > ka + 0.5) continue; // the other side of a gap
        for (let k = -kr; k <= kr; k++) {
          const h = g + k;
          if (h < 0 || h >= gates) continue;
          const raw = data[q * gates + h];
          if (raw < 2) continue;
          const v = (raw - offset) / scale; c++; sx += x; sy += v; sxx += x * x; sxy += x * v;
        }
      }
      if (c < (2 * ka + 1) * (2 * kr + 1) * 0.55) continue;
      const den = c * sxx - sx * sx;
      if (den <= 0) continue;
      const shear = ((c * sxy - sx * sy) / den / (r * 1000 * dAz)) * 100;
      out[i * gates + g] = Math.max(2, Math.min(65535, Math.round(shear * 1000 + 30000)));
    }
  }
  return { gates, first, spacing, scale: 1000, offset: 30000, data: out };
}

interface Layer { el: number; g: Grid; lut: Float32Array; n: number; /** Middle of the time this sweep took. */ t: number; /** An earlier scan of this tilt that sees farther, used past the end of this one. */ far?: Layer }
/** Reads any moment at any point in the scanned volume, interpolating linearly between beams. */
export class Sampler {
  layers: Layer[] = [];
  constructor(v: Volume, m: Moment, grid: (s: Sweep) => Grid) {
    for (const t of tiltsOf(v)) {
      const p = passesFor(v, t, m), s = p[p.length - 1], reach = (x: Sweep) => { const g = x.grids[m]!; return g.first + g.gates * g.spacing; };
      if (!s) continue;
      const layer = (x: Sweep): Layer => ({ el: x.el, g: grid(x), lut: azLut(x), n: x.n, t: (x.time + x.end) / 2 }), far = p.reduce((a, x) => (reach(x) > reach(a) ? x : a), s);
      this.layers.push(reach(far) > reach(s) * 1.2 ? { ...layer(s), far: layer(far) } : layer(s));
    }
    this.layers.sort((a, b) => a.el - b.el);
  }
  at(l: Layer, s: number, az: number): number {
    const g = l.g, k = Math.round((slantRange(s, l.el) - g.first) / g.spacing);
    if (l.far && k >= g.gates) return this.at(l.far, s, az);
    if (k < 0 || k >= g.gates) return NaN;
    const p = l.lut[Math.min(LUT_BINS - 1, (az * (LUT_BINS / 360)) | 0)];
    if (p < 0) return NaN;
    const raw = g.data[(Math.round(p) % l.n) * g.gates + k];
    return raw < 2 ? NaN : (raw - g.offset) / g.scale;
  }
  /** Like `at`, but blended between the two nearest radials and gates. Where some neighbours are empty they count as `missing`, or are left out if that is NaN. */
  smooth(l: Layer, s: number, az: number, missing: number): number {
    const g = l.g, x = (slantRange(s, l.el) - g.first) / g.spacing, k = Math.floor(x), fx = x - k, p = l.lut[Math.min(LUT_BINS - 1, (az * (LUT_BINS / 360)) | 0)];
    if (l.far && k >= g.gates) return this.smooth(l.far, s, az, missing);
    if (p < 0 || k < -1 || k >= g.gates) return NaN;
    const a = Math.floor(p), fa = p - a;
    let sum = 0, w = 0, seen = 0;
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
      const q = k + j, c = (i ? fa : 1 - fa) * (j ? fx : 1 - fx);
      if (q < 0 || q >= g.gates || c <= 0) continue;
      const raw = g.data[((a + i) % l.n) * g.gates + q];
      if (raw >= 2) { sum += c * ((raw - g.offset) / g.scale); w += c; seen += c; } else if (missing === missing) { sum += c * missing; w += c; }
    }
    return seen > (missing === missing ? 0 : 0.25) ? sum / w : NaN;
  }
  /** Column of [height km, value] at a ground point. Pass `blend` to sample smoothly, with the value empty gates stand for. */
  column(s: number, az: number, hs: Float64Array, vs: Float64Array, blend?: number): number {
    let n = 0;
    for (const l of this.layers) { hs[n] = beamHeight(slantRange(s, l.el), l.el); vs[n] = blend === undefined ? this.at(l, s, az) : this.smooth(l, s, az, blend); n++; }
    return n;
  }
  static lerp(hs: Float64Array, vs: Float64Array, n: number, h: number, s: number, missing: number): number {
    if (!n) return NaN;
    const half = Math.max(0.15, s * 0.0083);
    if (h <= hs[0]) return hs[0] - h < Math.max(1.6, half * 2) ? vs[0] : NaN;
    if (h >= hs[n - 1]) return h - hs[n - 1] < half ? vs[n - 1] : NaN;
    let i = 1;
    while (hs[i] < h) i++;
    const f = (h - hs[i - 1]) / (hs[i] - hs[i - 1] || 1), a = vs[i - 1], b = vs[i];
    const an = a !== a, bn = b !== b;
    if (an && bn) return NaN;
    if (an || bn) { if (missing !== missing) return an ? (f > 0.5 ? b : NaN) : f < 0.5 ? a : NaN; return (an ? missing : a) * (1 - f) + (bn ? missing : b) * f; }
    return a * (1 - f) + b * f;
  }
}

export interface Column { cref: number; crefHt: number; top: number; vil: number; mehs: number; posh: number }
/** VIL (Greene & Clark), 18 dBZ echo top and SHI/MEHS/POSH (Witt et al. 1998) for one column. Heights are above radar level. */
export function columnStats(hs: Float64Array, vs: Float64Array, n: number, env: Env, o: Column): Column {
  o.cref = NaN; o.crefHt = 0; o.top = NaN; o.vil = 0; o.mehs = 0; o.posh = 0;
  let shi = 0;
  for (let i = 0; i < n; i++) {
    const z = vs[i];
    if (z !== z) continue;
    if (!(z <= o.cref)) { o.cref = z; o.crefHt = hs[i]; }
    if (z >= 18) {
      const up = i + 1 < n ? (vs[i + 1] === vs[i + 1] ? vs[i + 1] : -10) : NaN;
      o.top = up < 18 ? hs[i] + ((z - 18) / (z - up)) * (hs[i + 1] - hs[i]) : hs[i];
    }
    const below = i ? hs[i - 1] : Math.max(0, hs[0] - (n > 1 ? hs[1] - hs[0] : 1));
    const above = i + 1 < n ? hs[i + 1] : hs[i] + (i ? hs[i] - hs[i - 1] : 1) * 0.5;
    const dh = (above - below) * 500; // layer depth in metres
    const zl = Math.pow(10, Math.min(z, 56) / 10);
    if (z > 0) o.vil += 3.44e-6 * Math.pow(zl, 4 / 7) * dh;
    if (z > 40 && hs[i] > env.h0) {
      const wz = Math.min(1, (z - 40) / 10), wt = Math.min(1, (hs[i] - env.h0) / Math.max(0.5, env.h20 - env.h0));
      shi += 0.1 * wt * 5e-6 * Math.pow(10, 0.084 * z) * wz * dh;
    }
  }
  if (shi > 0) {
    o.mehs = 2.54 * Math.sqrt(shi);
    o.posh = Math.max(0, Math.min(100, 29 * Math.log(shi / Math.max(20, 57.5 * env.h0 - 121)) + 50));
  }
  return o;
}

export type VolumeProducts = Partial<Record<Field, Grid>>;
export function volumeProducts(ref: Sampler, env: Env): VolumeProducts {
  const n = 720, gates = 460, spacing = 1, first = 0.5;
  const mk = (scale: number, offset: number): Grid => ({ gates, first, spacing, scale, offset, data: new Uint16Array(n * gates) });
  const g = { CREF: mk(10, 1000), ET: mk(100, 2), VIL: mk(100, 2), VILD: mk(1000, 2), MEHS: mk(100, 2), POSH: mk(10, 2) };
  const hs = new Float64Array(40), vs = new Float64Array(40);
  const c: Column = { cref: 0, crefHt: 0, top: 0, vil: 0, mehs: 0, posh: 0 };
  for (let i = 0; i < n; i++) for (let k = 0; k < gates; k++) {
    const s = first + k, m = ref.column(s, (i + 0.5) / 2, hs, vs);
    columnStats(hs, vs, m, env, c);
    if (c.cref !== c.cref) continue;
    const p = i * gates + k, put = (q: Grid, v: number) => { q.data[p] = Math.max(2, Math.round(v * q.scale + q.offset)); };
    put(g.CREF, c.cref);
    if (c.top > 0) put(g.ET, c.top);
    if (c.vil > 0.1) { put(g.VIL, c.vil); if (c.top > 1) put(g.VILD, c.vil / c.top); }
    if (c.mehs > 0.2) put(g.MEHS, c.mehs);
    if (c.posh > 5) put(g.POSH, c.posh);
  }
  return g;
}

/** Storm cells: watershed on column-max reflectivity, then per-cell hail, top, VIL, rotation and debris checks. */
export function findCells(v: Volume, ref: Sampler, env: Env, lowRot: { s: Sweep; rot: Grid; vel: Grid }[], lowDual?: { ref: Sweep; rho: Sweep }): CellScan[] {
  const H = 200, W = 2 * H + 1, z = new Float32Array(W * W).fill(-99);
  const stats: Column[] = new Array(W * W), when = new Float64Array(W * W);
  const hs = new Float64Array(40), vs = new Float64Array(40);
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const dx = x - H, dy = H - y, s = Math.hypot(dx, dy);
    if (s < 5 || s > H) continue;
    const az = (Math.atan2(dx, dy) / D2R + 360) % 360, m = ref.column(s, az, hs, vs);
    let mx = -99, top = 0;
    for (let i = 0; i < m; i++) if (vs[i] > mx) { mx = vs[i]; top = i; }
    if (mx < 35) continue;
    z[y * W + x] = mx; when[y * W + x] = ref.layers[top].t;
    stats[y * W + x] = columnStats(hs, vs, m, env, {} as Column);
  }
  const sm = new Float32Array(W * W);
  for (let y = 1; y < W - 1; y++) for (let x = 1; x < W - 1; x++) {
    let a = 0;
    for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) a += Math.max(20, z[(y + j) * W + x + i]);
    sm[y * W + x] = a / 9;
  }
  const px: number[] = [];
  for (let i = 0; i < W * W; i++) if (sm[i] >= 42) px.push(i);
  px.sort((a, b) => sm[b] - sm[a]);
  const lab = new Int32Array(W * W).fill(-1), par: number[] = [], peak: number[] = [], at: number[] = [], count: number[] = [];
  const find = (a: number): number => { while (par[a] !== a) a = par[a] = par[par[a]]; return a; };
  for (const p of px) {
    let own = -1;
    for (const d of [-1, 1, -W, W, -W - 1, -W + 1, W - 1, W + 1]) {
      const l = lab[p + d];
      if (l < 0) continue;
      const r = find(l);
      if (own < 0 || r === own) { own = r; continue; }
      const [hiL, loL] = peak[own] >= peak[r] ? [own, r] : [r, own];
      const dist = Math.hypot((at[hiL] % W) - (at[loL] % W), Math.floor(at[hiL] / W) - Math.floor(at[loL] / W));
      if (peak[loL] - sm[p] < 6 || dist < 9 || count[loL] < 12) { par[loL] = hiL; count[hiL] += count[loL]; own = hiL; }
    }
    if (own < 0) { own = par.length; par.push(own); peak.push(sm[p]); at.push(p); count.push(0); }
    lab[p] = own; count[own]++;
  }
  const acc = new Map<number, CellScan & { w: number; x: number; y: number; tw: number; ts: number }>();
  for (const p of px) {
    const r = find(lab[p]);
    if (count[r] < 14) continue;
    let c = acc.get(r);
    if (!c) acc.set(r, (c = { lat: 0, lon: 0, dbz: 0, dbzHt: 0, top: 0, vil: 0, vild: 0, mehs: 0, posh: 0, rot: 0, rotLat: 0, rotLon: 0, vrot: 0, debris: false, area: 0, w: 0, x: 0, y: 0, tw: 0, ts: 0 }));
    const w = Math.pow(sm[p] - 38, 2), q = stats[p];
    c.w += w; c.x += w * ((p % W) - H); c.y += w * (H - Math.floor(p / W)); c.area++;
    if (!q) continue;
    c.tw += w; c.ts += w * (when[p] - v.time);
    if (q.cref > c.dbz) { c.dbz = q.cref; c.dbzHt = q.crefHt; }
    if (q.top > c.top) c.top = q.top;
    if (q.vil > c.vil) c.vil = q.vil;
    if (q.top > 1) c.vild = Math.max(c.vild, q.vil / q.top);
    if (q.mehs > c.mehs) c.mehs = q.mehs;
    if (q.posh > c.posh) c.posh = q.posh;
  }
  const cells = [...acc.values()];
  for (const c of cells) { c.x /= c.w; c.y /= c.w; }

  // Strongest cyclonic shear near each cell, required to have echo and to persist over neighbouring gates
  for (const { s, rot, vel } of lowRot) for (let i = 0, step = azStep(s); i < s.n; i++) for (let k = 1; k < rot.gates - 1; k++) {
    const p = i * rot.gates + k, a = (rot.data[p] - rot.offset) / rot.scale;
    if (rot.data[p] < 2 || a < 0.5 || a > 8) continue;
    if (Math.min(rot.data[p - 1], rot.data[p + 1]) < 2 || (rot.data[p - 1] + rot.data[p + 1]) / 2 < rot.offset + 400) continue;
    const r = rot.first + k * rot.spacing;
    if (r > 150) break;
    const x = r * Math.sin(s.az[i] * D2R), y = r * Math.cos(s.az[i] * D2R);
    let best: (typeof cells)[number] | null = null, bd = 18;
    for (const c of cells) { const d = Math.hypot(c.x - x, c.y - y) - Math.sqrt(c.area) * 0.3; if (d < bd) { bd = d; best = c; } }
    if (!best || a <= best.rot) continue;
    let lo = 1e9, hi = -1e9;
    const span = Math.min((s.n - 1) >> 1, Math.ceil(2.5 / (r * step * D2R)));
    for (let q = -span; q <= span; q++) { const j = (i + q + s.n) % s.n; if (Math.abs(turn(s.az[i], s.az[j])) > (span + 0.5) * step) continue; const d = vel.data[j * vel.gates + k]; if (d > 1) { const u = (d - vel.offset) / vel.scale; if (u < lo) lo = u; if (u > hi) hi = u; } }
    if (hi - lo < 20) continue;
    best.rot = a; best.vrot = (hi - lo) / 2; best.rotT = (s.time + s.end) / 2;
    [best.rotLat, best.rotLon] = destination(v.site.lat, v.site.lon, r, s.az[i]);
  }
  // Debris: low correlation inside strong echo, collocated with tight rotation near the ground
  if (lowDual) for (const c of cells) {
    if (c.rot < 0.9 || c.vrot < 15) continue;
    const { s: d, az } = rangeAz(v.site.lat, v.site.lon, c.rotLat, c.rotLon), rho = lowDual.rho.grids.RHO!, zg = lowDual.ref.grids.REF!;
    if (d > 110) continue;
    let hit = 0;
    const lr = azLut(lowDual.rho), lz = azLut(lowDual.ref), spanAz = Math.min(8, (2 / d) / D2R);
    for (let a = -spanAz; a <= spanAz; a += 0.5) for (let r = d - 2; r <= d + 2; r += 0.25) {
      const b = Math.floor((((az + a + 360) % 360) * LUT_BINS) / 360), p1 = lr[b], p2 = lz[b];
      if (p1 < 0 || p2 < 0) continue;
      const cc = rho.data[(Math.round(p1) % lowDual.rho.n) * rho.gates + Math.round((r - rho.first) / rho.spacing)];
      const zz = zg.data[(Math.round(p2) % lowDual.ref.n) * zg.gates + Math.round((r - zg.first) / zg.spacing)];
      if (cc > 1 && zz > 1 && (cc - rho.offset) / rho.scale < 0.8 && (zz - zg.offset) / zg.scale > 35) hit++;
    }
    c.debris = hit >= 12;
  }
  return cells
    .map(({ w: _w, x, y, tw, ts, ...c }) => { const [lat, lon] = destination(v.site.lat, v.site.lon, Math.hypot(x, y), Math.atan2(x, y) / D2R); return { ...c, lat, lon, t: v.time + (tw ? ts / tw : 0) }; })
    .sort((a, b) => b.vil + b.rot * 30 - (a.vil + a.rot * 30)).slice(0, 40);
}
