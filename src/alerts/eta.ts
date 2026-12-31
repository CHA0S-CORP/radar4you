/** When rain or a storm reaches a place, worked out from recent low-tilt scans. Pure: no app state, no clock. */
import { D2R, destination, rangeAz } from '../radar/geo';
import { read, REACH, type Raster, type XY } from './raster';

export interface UV { u: number; v: number }
/** Echo strength that counts as rain worth telling someone about. */
export const RAIN = 30, HORIZON = 60;
const speed = (m: UV) => Math.hypot(m.u, m.v);
export const toXY = (r: { lat: number; lon: number }, lat: number, lon: number): XY => { const { s, az } = rangeAz(r.lat, r.lon, lat, lon); return [s * Math.sin(az * D2R), s * Math.cos(az * D2R)]; };
export const fromXY = (r: { lat: number; lon: number }, x: number, y: number) => destination(r.lat, r.lon, Math.hypot(x, y), Math.atan2(x, y) / D2R);

/* ---------- motion: slide the older picture until it matches the newer one ---------- */
const echo = (z: number) => (z > 20 ? Math.min(35, z - 20) : 0);
/** Movement (m/s) of the echo in a square around a point, or null when there is too little echo or no good match. */
export function shift(a: Raster, b: Raster, [cx, cy]: XY, half: number, guess: UV, spread: number, step = 2): (UV & { score: number }) | null {
  const dt = (b.t - a.t) / 1000; if (dt < 60) return null;
  const pts: [number, number, number][] = []; let bb = 0;
  for (let y = -half; y <= half; y += step) for (let x = -half; x <= half; x += step) { const v = echo(read(b, cx + x, cy + y)); pts.push([cx + x, cy + y, v]); bb += v * v; }
  if (pts.filter((p) => p[2] > 10).length * step * step < 40) return null;
  const score = (dx: number, dy: number) => { let ab = 0, aa = 0; for (const [x, y, v] of pts) { const w = echo(read(a, x - dx, y - dy)); aa += w * w; ab += v * w; } return aa ? ab / Math.sqrt(aa * bb) : 0; };
  let bx = Math.round((guess.u * dt) / 1000), by = Math.round((guess.v * dt) / 1000), best = -1; const x0 = bx, y0 = by, R = Math.ceil((spread * dt) / 1000);
  for (let y = -R; y <= R; y += step) for (let x = -R; x <= R; x += step) { if (x * x + y * y > R * R) continue; const s = score(x0 + x, y0 + y); if (s > best) { best = s; bx = x0 + x; by = y0 + y; } }
  for (let k = step; k >= 1; k = k > 1 ? k >> 1 : 0) { const ox = bx, oy = by; for (const x of [-k, 0, k]) for (const y of [-k, 0, k]) { const s = score(ox + x, oy + y); if (s > best) { best = s; bx = ox + x; by = oy + y; } } }
  if (best < 0.45) return null;
  // Finer than one cell: fit a curve through the neighbors
  const fine = (l: number, r: number) => { const d = l - 2 * best + r; return d < -1e-6 ? Math.max(-0.5, Math.min(0.5, (l - r) / (2 * d))) : 0; };
  const fx = fine(score(bx - 1, by), score(bx + 1, by)), fy = fine(score(bx, by - 1), score(bx, by + 1));
  return { u: ((bx + fx) * 1000) / dt, v: ((by + fy) * 1000) / dt, score: best };
}
/** The older scan nearest to `gap` minutes before the newest. */
const before = (rs: Raster[], gap: number, min: number, max: number) => { const n = rs[rs.length - 1]; let o: Raster | undefined; for (const r of rs) { const d = (n.t - r.t) / 60000; if (d >= min && d <= max && (!o || Math.abs(d - gap) < Math.abs((n.t - o.t) / 60000 - gap))) o = r; } return o; };

/** A followed storm: where it is, how it moves, and for how many scans it has been followed. */
export interface Tracked { at: XY; uv: UV; seen: number }
export interface Rain {
  /** 'none' means no rain is headed here that radar can see within the hour. 'unsure' means there is rain about but no time can be given. */
  state: 'raining' | 'coming' | 'possible' | 'none' | 'unsure';
  /** Share of the likely paths that bring rain within the hour. */
  p: number;
  /** Minutes from now: early, middle, late. */
  eta?: [number, number, number];
  /** Minutes from now when it ends. `more` when it outlasts the forecast. */
  end?: { from: number; to: number; more: boolean };
  peak: number; /** Rain in the next hour, mm, before any growth or decay. */ mm: number;
  motion?: UV & { sigma: number }; /** Size of the echo now against about 12 minutes ago. */ growth: number; why?: string; /** Minutes since the newest scan. */ age: number;
}
export const TUNE = { rel: 0.12, floor: 1.6, pad: 2, sure: 0.6, maybe: 0.3, fade: 0.45, hold: 0.6, peak: 35, slow: 4, track: true };
/** Marshall-Palmer style rain rate used by the Weather Service, mm/h. Capped so hail does not count as rain. */
export const rate = (z: number) => (z < 15 ? 0 : Math.pow(Math.pow(10, Math.min(53, z) / 10) / 300, 1 / 1.4));

const NODES = [-1.6, -0.8, 0, 0.8, 1.6], WEIGHT = [0.11, 0.24, 0.3, 0.24, 0.11];
export function rainAt(rs: Raster[], at: XY, now: number, storms: Tracked[] = []): Rain {
  const R = rs[rs.length - 1], none = { p: 0, peak: 0, mm: 0, growth: 1, age: R ? (now - R.t) / 60000 : Infinity };
  if (!R) return { ...none, state: 'unsure', why: 'no scans' };
  if (none.age > 15) return { ...none, state: 'unsure', why: 'old' };
  if (Math.hypot(...at) > REACH) return { ...none, state: 'unsure', why: 'far' };
  const here = read(R, ...at), wet = here >= RAIN;
  // Is there any rain near enough to matter?
  let any = false; for (let y = -120; y <= 120 && !any; y += 2) for (let x = -120; x <= 120; x += 2) if (read(R, at[0] + x, at[1] + y) >= RAIN) { any = true; break; }
  if (!any) return { ...none, state: 'none' };
  const A = before(rs, 12, 6, 20), B = before(rs, 6, 3.5, 9); if (!A) return { ...none, state: wet ? 'raining' : 'unsure', peak: wet ? here : 0, why: 'few' };
  const wide = shift(A, R, at, 120, { u: 0, v: 0 }, 42, 5); if (!wide) return { ...none, state: wet ? 'raining' : 'unsure', peak: wet ? here : 0, why: 'motion' };
  // Motion of what is upwind, looking farther back for later arrivals
  let rough = 0;
  const legs = [8, 28, 48].map((m) => {
    let v: UV = wide, ok = false;
    for (let k = 0; k < 2; k++) {
      const c: XY = [at[0] - (v.u * m * 60) / 1000, at[1] - (v.v * m * 60) / 1000], a = shift(A, R, c, 26 + m * 0.35, v, k ? 6 : 12); if (!a) break;
      v = a; ok = true;
      if (k && B && B !== A) { const b = shift(B, R, c, 26 + m * 0.35, v, 12); if (b) rough = Math.max(rough, Math.hypot(a.u - b.u, a.v - b.v) * 0.35); }
      if (TUNE.track) { const near = storms.filter((s) => s.seen > 2 && Math.hypot(s.at[0] - c[0], s.at[1] - c[1]) < 22 + m * 0.3).sort((p, q) => Math.hypot(p.at[0] - c[0], p.at[1] - c[1]) - Math.hypot(q.at[0] - c[0], q.at[1] - c[1]))[0]; if (k && near) { const d = Math.hypot(near.uv.u - v.u, near.uv.v - v.v); if (d < 8) v = { u: (v.u * 2 + near.uv.u) / 3, v: (v.v * 2 + near.uv.v) / 3 }; } }
    }
    return { m, v, ok };
  });
  const along = (m: number): UV => { if (m <= 8) return legs[0].v; const i = m < 28 ? 0 : 1, f = Math.min(1, (m - legs[i].m) / 20), a = legs[i].v, b = legs[i + 1].v; return { u: a.u + (b.u - a.u) * f, v: a.v + (b.v - a.v) * f }; };
  const mid = along(15), sigma = Math.hypot(Math.max(TUNE.floor, speed(mid) * TUNE.rel), rough), last = Math.round(none.age) + HORIZON;
  if (sigma > 9) return { ...none, state: wet ? 'raining' : 'unsure', peak: wet ? here : 0, why: 'motion' };
  // Many slightly different paths, each read back upwind through the newest scan
  const runs: { w: number; on: number; off: number; mm: number; peak: number; wet: boolean }[] = [];
  NODES.forEach((a, i) => NODES.forEach((c, j) => {
    let on = -1, off = -1, dry = 0, mm = 0, peak = 0, now_ = false;
    for (let m = Math.max(0, Math.round(none.age)); m <= last; m++) {
      const v = along(m), s = speed(v) || 1, ax = v.u / s, ay = v.v / s, u = v.u + sigma * (a * ax - c * ay), w = v.v + sigma * (a * ay + c * ax), z = read(R, at[0] - (u * m * 60) / 1000, at[1] - (w * m * 60) / 1000);
      if (z !== z) { if (on >= 0) off = last; break; }
      mm += rate(z) / 60; if (m === Math.round(none.age)) now_ = z >= RAIN;
      if (z >= RAIN) { if (on < 0) on = m; if (off < 0) { dry = 0; peak = Math.max(peak, z); } } else if (on >= 0 && off < 0 && z < 25 && ++dry >= 8) off = m - 7;
    }
    runs.push({ w: WEIGHT[i] * WEIGHT[j], on, off: on >= 0 && off < 0 ? last : off, mm, peak, wet: now_ });
  }));
  const sum = (f: (r: (typeof runs)[number]) => number) => runs.reduce((t, r) => t + r.w * f(r), 0), all = sum(() => 1);
  const part = (f: (r: (typeof runs)[number]) => number, q: number) => { const h = runs.filter((r) => r.on >= 0).sort((a, b) => f(a) - f(b)), t = h.reduce((x, r) => x + r.w, 0); let c = 0; for (const r of h) if ((c += r.w) >= q * t) return f(r); return NaN; };
  const p = sum((r) => (r.on >= 0 ? 1 : 0)) / all, onMid = part((r) => r.on, 0.5);
  // Is that echo holding together? Compare it with the same piece of storm earlier
  let growth = 1; if (p > 0) { const v = along(onMid), c: XY = [at[0] - (v.u * onMid * 60) / 1000, at[1] - (v.v * onMid * 60) / 1000], d = (R.t - A.t) / 1e6; let n = 0, o = 0; for (let y = -14; y <= 14; y += 1) for (let x = -14; x <= 14; x += 1) { if (read(R, c[0] + x, c[1] + y) >= RAIN) n++; if (read(A, c[0] + x - v.u * d, c[1] + y - v.v * d) >= RAIN) o++; } growth = o < 12 ? 2 : n / o; }
  const age = none.age, out = { p, peak: sum((r) => r.peak) / Math.max(1e-6, sum((r) => (r.on >= 0 ? 1 : 0))), mm: sum((r) => r.mm) / all, growth, age, motion: { ...mid, sigma } };
  const end = () => ({ from: Math.max(0, Math.round(part((r) => r.off, 0.2) - age)), to: Math.round(part((r) => r.off, 0.8) - age), more: part((r) => r.off, 0.5) >= last - 1 });
  if (sum((r) => +r.wet) / all > 0.5 || (wet && age < 4)) return { ...out, state: 'raining', p: 1, eta: [0, 0, 0], peak: Math.max(out.peak, wet ? here : 0), ...(p > 0 && { end: end() }) };
  if (p < TUNE.maybe) return { ...out, state: 'none' };
  const lo = part((r) => r.on, 0.1) - age, m = onMid - age, hi = part((r) => r.on, 0.9) - age, eta: [number, number, number] = [Math.max(0, lo - TUNE.pad), Math.max(1, m), hi + TUNE.pad];
  if (growth < TUNE.fade) return { ...out, state: 'unsure', why: 'fading' };
  // Weak, shrinking or nearly still echo missed more often than not in the replays, so it never counts as certain
  const firm = p >= TUNE.sure && out.peak >= TUNE.peak && growth >= TUNE.hold && speed(mid) >= TUNE.slow;
  return { ...out, state: firm ? 'coming' : 'possible', eta, end: end() };
}
