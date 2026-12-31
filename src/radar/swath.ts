/**
 * Hail and rotation swaths: the highest value each place saw over a loop.
 * Every scan is reduced to a short list of cells, so the volume itself can be let go. Scans may come in any order, twice, or be taken out again.
 */
import { D2R, rangeAz, slantRange } from './geo';
import { azLut, LUT_BINS } from './level2';
import type { FieldGrid, Grid, Sweep, Volume } from './types';

export type SwathKind = 'MEHS' | 'ROT';
/** Ids for the products made from a whole loop. */
export type LoopField = 'HSWATH' | 'RSWATH' | 'RAIN';
/** Like FieldGrid. Becomes assignable to it once these ids are part of Field. */
export interface LoopGrid extends Omit<FieldGrid, 'field'> { field: LoopField }
export interface Span { from: number; to: number }
/** A storm followed from scan to scan. One with a single point is known to be there, but not where it is going. */
export interface SwathTrack { id: string; pts: { t: number; lat: number; lon: number }[] }
/** A polar grid with what is needed to find a place in it. `flat` grids count ground distance, others distance along the beam. */
export interface Polar { g: Grid; n: number; lut: Float32Array; el: number; flat: boolean }
export const polar = (s: Sweep, g: Grid): Polar => ({ g, n: s.n, lut: azLut(s), el: s.el, flat: false });

export interface SwathGrid extends LoopGrid {
  /** 1 where the value was worked out between two scans and not measured in one. */ est: Uint8Array;
  from: number; to: number; scans: number;
  /** Stretches too long to bridge. Nothing is drawn for them. */ gaps: Span[];
  /** Storm steps between scans that were joined, and those left as separate marks because the motion was unknown or the two did not match. */ joined: number; apart: number;
  /** Scans measured with other settings than the latest, such as an older freezing level. */ stale: number;
}
/** Longest time between two scans that is bridged, ms. */
export const SWATH_GAP = 15 * 60000;
const N = 720, SAME = 15000, REACH = 25, SEARCH = 5, FAST = 50, EXTRA = 4 * 60000, MATCH = 0.15;
const KIND = {
  MEHS: { field: 'HSWATH', gates: 460, first: 0.5, spacing: 1, scale: 100, offset: 2, min: 3 },
  ROT: { field: 'RSWATH', gates: 300, first: 0.25, spacing: 0.5, scale: 1000, offset: 30000, min: 0.4 },
} as const;
let flat: Float32Array | undefined;
/** Azimuth table of the fixed half-degree grid. */
export const evenLut = () => (flat ??= azLut({ n: N, az: Float32Array.from({ length: N }, (_, i) => (i + 0.5) / 2) }));

interface Layer { id: string; t: number; tag: string; at: Uint32Array; v: Float32Array }
interface Step { key: string; a: Layer; b: Layer; at: Uint32Array; v: Float32Array; joined: number; apart: number }
interface Mover { x: number; y: number; d: [number, number] | null }
type Line = { t: number; x: number; y: number }[];

/** Where a followed storm was at time t, or null when that is not known. */
function place(p: Line, t: number): [number, number] | null {
  if (p.length < 2 || t < p[0].t - EXTRA || t > p[p.length - 1].t + EXTRA) return null;
  let i = 1; while (i < p.length - 1 && p[i].t < t) i++;
  const a = p[i - 1], b = p[i], f = (t - a.t) / (b.t - a.t);
  return b.t - a.t > SWATH_GAP * 1.5 ? null : [a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f];
}

export class Swath {
  private k: (typeof KIND)[SwathKind]; private layers: Layer[] = []; private steps: Step[] = []; private lines: Line[] = []; private key = ''; private tag = '';
  private da: Float32Array; private db: Float32Array; private out: Float32Array; private made: SwathGrid | null = null;
  constructor(public kind: SwathKind, public site: Volume['site']) { this.k = KIND[kind]; const size = N * this.k.gates; this.da = new Float32Array(size); this.db = new Float32Array(size); this.out = new Float32Array(size); }
  /** Ids held, with the settings each was measured with. */
  get ids(): Map<string, string> { return new Map(this.layers.map((l) => [l.id, l.tag])); }
  get size() { return this.layers.length; }
  /** Settings now in force, so scans measured with others are counted as stale. */
  current(tag: string) { if (tag !== this.tag) { this.tag = tag; this.made = null; } }
  get bytes() { return [...this.layers, ...this.steps].reduce((a, l) => a + l.at.byteLength + l.v.byteLength, 0) + 3 * this.da.byteLength; }
  /**
   * Take in one scan. The same id again replaces what was there, and so does another id within a few seconds, which is the same scan under a new name.
   * `tag` names the settings behind the values (freezing level, wind). The latest one counts as current.
   */
  add(id: string, t: number, p: Polar, tag = '') {
    if (!Number.isFinite(t)) return;
    const { gates, first, spacing, min } = this.k, { g, lut } = p, at: number[] = [], v: number[] = [], pool = Math.max(1, Math.round(spacing / g.spacing));
    this.tag = tag;
    for (let i = 0; i < N; i++) {
      const q = lut[Math.min(LUT_BINS - 1, Math.floor((i + 0.5) * (LUT_BINS / N)))];
      if (!(q >= 0)) continue;
      const row = (Math.round(q) % p.n) * g.gates;
      for (let k = 0; k < gates; k++) {
        const s = first + k * spacing, c = ((p.flat ? s : slantRange(s, p.el)) - g.first) / g.spacing, lo = Math.round(c - (pool - 1) / 2);
        let m = 0;
        for (let j = Math.max(0, lo); j < Math.min(g.gates, lo + pool); j++) { const raw = g.data[row + j]; if (raw > 1) m = Math.max(m, (raw - g.offset) / g.scale); }
        if (m >= min) { at.push(i * gates + k); v.push(m); }
      }
    }
    this.layers = this.layers.filter((l) => l.id !== id && Math.abs(l.t - t) >= SAME);
    this.layers.push({ id, t, tag, at: Uint32Array.from(at), v: Float32Array.from(v) });
    this.layers.sort((a, b) => a.t - b.t); this.made = null;
  }
  /** Drop scans that left the loop. A scan that was only evicted from memory must stay. */
  retain(keep: (id: string) => boolean) { const l = this.layers.filter((x) => keep(x.id)); if (l.length !== this.layers.length) { this.layers = l; this.made = null; } }
  tracks(list: SwathTrack[]) {
    const lines = list.map((s) => s.pts.filter((p) => [p.t, p.lat, p.lon].every(Number.isFinite)).map((p) => { const r = rangeAz(this.site.lat, this.site.lon, p.lat, p.lon); return { t: p.t, x: r.s * Math.sin(r.az * D2R), y: r.s * Math.cos(r.az * D2R) }; }).sort((a, b) => a.t - b.t).filter((p, i, all) => !i || p.t > all[i - 1].t)).filter((l) => l.length);
    const key = lines.map((l) => l.map((p) => `${p.t},${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')).sort().join('|');
    if (key !== this.key) { this.key = key; this.lines = lines; this.made = null; }
  }
  private xy(p: number): [number, number] { const { gates, first, spacing } = this.k, s = first + (p % gates) * spacing, a = (Math.floor(p / gates) + 0.5) * 0.5 * D2R; return [s * Math.sin(a), s * Math.cos(a)]; }
  /** Value at a point, blended from the four cells around it. Empty cells count as nothing. */
  private read(d: Float32Array, x: number, y: number): number {
    const { gates, first, spacing } = this.k, g = (Math.hypot(x, y) - first) / spacing, k = Math.floor(g), fg = g - k;
    if (k < 0 || k >= gates - 1) return 0;
    const a = ((Math.atan2(x, y) / D2R + 360) % 360) * 2 - 0.5, i = Math.floor(a), fa = a - i, r = ((i + N) % N) * gates + k, q = ((i + 1) % N) * gates + k;
    return (d[r] * (1 - fg) + d[r + 1] * fg) * (1 - fa) + (d[q] * (1 - fg) + d[q + 1] * fg) * fa;
  }
  /** What passed between two scans, for each storm whose motion is known and which looks alike in both. */
  private movers(a: Layer, b: Layer): Mover[] {
    const dt = (b.t - a.t) / 1000, movers: Mover[] = [];
    for (const l of this.lines) {
      const p = place(l, a.t), q = place(l, b.t);
      if (p && q) { const d: [number, number] = [q[0] - p[0], q[1] - p[1]]; movers.push({ x: p[0], y: p[1], d: Math.hypot(...d) * 1000 > FAST * dt ? null : d }); continue; }
      const c = l.reduce((m, w) => (Math.abs(w.t - a.t) < Math.abs(m.t - a.t) ? w : m));
      if (Math.abs(c.t - a.t) < SWATH_GAP) movers.push({ x: c.x, y: c.y, d: null });
    }
    return movers;
  }
  private step(a: Layer, b: Layer, movers: Mover[], key: string): Step {
    const { gates, first, spacing, min } = this.k, { da, db, out } = this, touched: number[] = []; let joined = 0, apart = 0;
    // Each cell follows the storm nearest to it, and stays put when that storm has no known motion
    const split = (l: Layer, end: boolean) => {
      const o: number[][] = movers.map(() => []), rest: number[] = [];
      for (let i = 0; i < l.at.length; i++) {
        const [x, y] = this.xy(l.at[i]); let best = -1, bd = REACH;
        movers.forEach((m, j) => { const d = Math.hypot(m.x + (end && m.d ? m.d[0] : 0) - x, m.y + (end && m.d ? m.d[1] : 0) - y); if (d < bd) { bd = d; best = j; } });
        (best < 0 ? rest : o[best]).push(i);
      }
      return { o, rest };
    };
    const A = split(a, false), B = split(b, true);
    if (A.rest.length || B.rest.length) apart++;
    movers.forEach((m, j) => {
      const la = A.o[j], lb = B.o[j];
      if (!la.length && !lb.length) return;
      if (!m.d || !la.length || !lb.length) { apart++; return; }
      const pa = la.map((i) => this.xy(a.at[i])), pb = lb.map((i) => this.xy(b.at[i]));
      let ma = 0, mb = 0;
      la.forEach((i, n) => { da[a.at[i]] = a.v[i]; ma += a.v[i] * Math.hypot(...pa[n]); }); lb.forEach((i, n) => { db[b.at[i]] = b.v[i]; mb += b.v[i] * Math.hypot(...pb[n]); });
      // The middle of a storm wanders as its shape changes, so the shift is settled by how well the two scans lie on top of each other
      const every = Math.ceil(la.length / 400), fit = (dx: number, dy: number) => { let s = 0; for (let n = 0; n < la.length; n += every) { const [x, y] = pa[n]; s += Math.min(a.v[la[n]], this.read(db, x + dx, y + dy)) * Math.hypot(x, y); } return s * every; };
      let best = 0, d = m.d; const [ox, oy] = m.d;
      for (let y = -SEARCH; y <= SEARCH; y++) for (let x = -SEARCH; x <= SEARCH; x++) { const off = Math.hypot(x, y); if (off > SEARCH) continue; const s = fit(ox + x, oy + y) * (1 - 0.03 * off); if (s > best) { best = s; d = [ox + x, oy + y]; } }
      if (best < MATCH * Math.min(ma, mb)) apart++;
      else {
        joined++;
        const n = Math.max(1, Math.ceil(Math.hypot(...d) / (0.7 * spacing)));
        for (let i = 1; i < n; i++) {
          const f = i / n; let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
          const grow = (p: [number, number][], g: number) => { for (const [x, y] of p) { const u = x + g * d[0], v = y + g * d[1]; if (u < x0) x0 = u; if (u > x1) x1 = u; if (v < y0) y0 = v; if (v > y1) y1 = v; } };
          grow(pa, f); grow(pb, f - 1); x0 -= 1; y0 -= 1; x1 += 1; y1 += 1;
          const over = x0 <= 0 && x1 >= 0 && y0 <= 0 && y1 >= 0, cs = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]], mid = Math.atan2(x0 + x1, y0 + y1);
          const far = Math.max(...cs.map(([x, y]) => Math.hypot(x, y))), near = over ? 0 : Math.hypot(Math.max(x0, 0, -x1), Math.max(y0, 0, -y1));
          const turn = cs.map(([x, y]) => { const w = Math.atan2(x, y) - mid; return w - 2 * Math.PI * Math.round(w / (2 * Math.PI)); });
          const i0 = over ? 0 : Math.floor(((mid + Math.min(...turn)) / D2R) * 2) - 1, i1 = over ? N - 1 : Math.min(i0 + N - 1, Math.ceil(((mid + Math.max(...turn)) / D2R) * 2) + 1);
          const k0 = Math.max(0, Math.floor((near - first) / spacing)), k1 = Math.min(gates - 1, Math.ceil((far - first) / spacing));
          for (let r = i0; r <= i1; r++) {
            const row = ((r % N) + N) % N, th = (row + 0.5) * 0.5 * D2R, sn = Math.sin(th), cs_ = Math.cos(th);
            for (let k = k0; k <= k1; k++) {
              const s = first + k * spacing, x = s * sn, y = s * cs_;
              if (x < x0 || x > x1 || y < y0 || y > y1) continue;
              const v = (1 - f) * this.read(da, x - f * d[0], y - f * d[1]) + f * this.read(db, x + (1 - f) * d[0], y + (1 - f) * d[1]), p = row * gates + k;
              if (v >= min && v > out[p]) { if (!out[p]) touched.push(p); out[p] = v; }
            }
          }
        }
      }
      for (const i of la) da[a.at[i]] = 0; for (const i of lb) db[b.at[i]] = 0;
    });
    const at = Uint32Array.from(touched), v = Float32Array.from(touched, (p) => out[p]);
    for (const p of touched) out[p] = 0;
    return { key, a, b, at, v, joined, apart };
  }
  /** The swath so far, or null before the first scan. Only what changed since last time is worked out again. */
  build(): SwathGrid | null {
    const L = this.layers, { gates, first, spacing, scale, offset, field } = this.k;
    if (!L.length) { this.steps = []; return null; }
    if (this.made) return this.made;
    const gaps: Span[] = [], steps: Step[] = [], max = new Float32Array(N * gates), est = new Uint8Array(N * gates), data = new Uint16Array(N * gates);
    for (let i = 1; i < L.length; i++) {
      const a = L[i - 1], b = L[i];
      if (b.t - a.t > SWATH_GAP) { gaps.push({ from: a.t, to: b.t }); continue; }
      const m = this.movers(a, b), key = m.map((q) => [q.x, q.y, ...(q.d ?? [])].map((n) => n.toFixed(1)).join()).join(' ');
      steps.push(this.steps.find((s) => s.a === a && s.b === b && s.key === key) ?? this.step(a, b, m, key));
    }
    this.steps = steps;
    for (const l of L) for (let i = 0; i < l.at.length; i++) if (l.v[i] > max[l.at[i]]) max[l.at[i]] = l.v[i];
    for (const s of steps) for (let i = 0; i < s.at.length; i++) if (s.v[i] > max[s.at[i]]) { max[s.at[i]] = s.v[i]; est[s.at[i]] = 1; }
    for (let i = 0; i < max.length; i++) if (max[i] > 0) data[i] = Math.max(2, Math.min(65535, Math.round(max[i] * scale + offset)));
    const last = L[L.length - 1];
    return (this.made = {
      field, gates, first, spacing, scale, offset, data, est, n: N, el: 0, time: last.t, nyq: 0, lut: evenLut(), site: this.site, tilt: -1, pass: 0, passes: 1,
      from: L[0].t, to: last.t, scans: L.length, gaps, joined: steps.reduce((a, s) => a + s.joined, 0), apart: steps.reduce((a, s) => a + s.apart, 0), stale: L.filter((l) => l.tag !== this.tag).length,
    });
  }
}

/** Limits for rotation that counts. Closer than `near` km ground clutter wins, and past `far` km the beam is too wide and high. */
export const SPIN = { near: 8, far: 150, echo: 20, storm: 40, about: 8, min: 0.4, max: 8, area: 2, core: 0.6, streak: 12 };
/**
 * Keeps cyclonic shear that belongs to a storm, on the grid it came on. Removes shear without echo or away from any storm, close to the radar,
 * single specks, and the pairs and long radial streaks that wrongly unfolded velocity leaves behind.
 */
export function cleanRotation(rot: Polar, ref: Polar): Grid {
  const { g, n } = rot, { gates, first, spacing, scale, offset } = g, out = new Uint16Array(n * gates), keep = new Uint8Array(n * gates), torn = new Uint8Array(n * gates);
  const done = { gates, first, spacing, scale, offset, data: out }, z = ref.g, C = 4, W = Math.ceil((2 * (SPIN.far + 20)) / C), storm = new Uint8Array(W * W), need = Math.max(4, Math.round(2 / z.spacing));
  // Middle of the azimuth bins that point at each radial
  const angle = new Float32Array(n).fill(NaN), off = new Float32Array(n).fill(9);
  for (let b = 0; b < LUT_BINS; b++) { const p = rot.lut[b]; if (p < 0) continue; const i = Math.round(p) % n, d = Math.abs(p - Math.round(p)); if (d < off[i]) { off[i] = d; angle[i] = ((b + 0.5) * 360) / LUT_BINS; } }
  const zRow = (az: number) => { const p = ref.lut[Math.min(LUT_BINS - 1, Math.floor((az * LUT_BINS) / 360))]; return p < 0 ? -1 : (Math.round(p) % ref.n) * z.gates; };
  // Squares of the map that hold a storm: a run of strong echo, not one gate
  for (let i = 0; i < 720; i++) {
    const az = (i + 0.5) / 2, row = zRow(az); if (row < 0) continue; let run = 0;
    for (let k = 0; k < z.gates; k++) {
      const r = z.first + k * z.spacing; if (r > SPIN.far + 15) break;
      const raw = z.data[row + k]; run = raw > 1 && (raw - z.offset) / z.scale >= SPIN.storm ? run + 1 : 0;
      if (run >= need) storm[Math.floor((r * Math.cos(az * D2R)) / C + W / 2) * W + Math.floor((r * Math.sin(az * D2R)) / C + W / 2)] = 1;
    }
  }
  const wide = Math.ceil(SPIN.about / C), wet = new Uint8Array(W * W);
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) if (storm[y * W + x]) for (let b = -wide; b <= wide; b++) for (let a = -wide; a <= wide; a++) { const u = x + a, v = y + b; if (u >= 0 && v >= 0 && u < W && v < W) wet[v * W + u] = 1; }
  const val = (p: number) => (g.data[p] < 2 ? NaN : (g.data[p] - offset) / scale), step = 360 / Math.max(n, 180);
  for (let i = 0; i < n; i++) {
    const az = angle[i]; if (az !== az) continue; const row = zRow(az), sn = Math.sin(az * D2R), cs = Math.cos(az * D2R); if (row < 0) continue;
    for (let k = 0; k < gates; k++) {
      const r = first + k * spacing; if (r < SPIN.near) continue; if (r > SPIN.far) break;
      const p = i * gates + k, a = val(p); if (!(a >= SPIN.min && a <= SPIN.max)) continue;
      if (!wet[Math.floor((r * cs) / C + W / 2) * W + Math.floor((r * sn) / C + W / 2)]) continue;
      let c = 0, m = 0; const at = Math.round((r - z.first) / z.spacing);
      for (let j = Math.max(0, at - 2); j <= Math.min(z.gates - 1, at + 2); j++) { m++; if (z.data[row + j] > 1 && (z.data[row + j] - z.offset) / z.scale >= SPIN.echo) c++; }
      if (c * 2 <= m) continue;
      // A patch unfolded the wrong way has equal and opposite shear on its two sides. The sides of a real vortex are much weaker than its middle
      const side = Math.min(n >> 2, Math.max(2, Math.round(2.5 / (r * step * D2R)))); let low = 0;
      for (let q = -side; q <= side; q++) { const w = val(((i + q + n) % n) * gates + k); if (w < low) low = w; }
      keep[p] = 1; if (low < -0.8 * a) torn[p] = 1;
    }
  }
  // Connected patches: they need some area and a core, and must not be a thin line pointing at the radar
  const stack: number[] = [], own: number[] = [];
  for (let s = 0; s < keep.length; s++) {
    if (keep[s] !== 1) continue;
    stack.push(s); keep[s] = 2; own.length = 0; let area = 0, peak = 0, two = 0, k0 = gates, k1 = 0;
    while (stack.length) {
      const p = stack.pop()!, k = p % gates, i = (p - k) / gates; own.push(p); two += torn[p];
      area += spacing * (first + k * spacing) * step * D2R; peak = Math.max(peak, val(p)); if (k < k0) k0 = k; if (k > k1) k1 = k;
      for (const q of [k ? p - 1 : -1, k < gates - 1 ? p + 1 : -1, ((i + 1) % n) * gates + k, ((i + n - 1) % n) * gates + k]) if (q >= 0 && keep[q] === 1) { keep[q] = 2; stack.push(q); }
    }
    const long = (k1 - k0 + 1) * spacing;
    if (area < SPIN.area || peak < SPIN.core || two * 3 > own.length || (long > SPIN.streak && area / long < 0.2 * long)) continue;
    for (const p of own) out[p] = g.data[p];
  }
  return done;
}
