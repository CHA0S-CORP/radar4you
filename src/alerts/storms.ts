/** What each followed storm, the wind field and the lightning mean for one place. Pure, like eta.ts. */
import { beamHeight, slantRange } from '../radar/geo';
import { read, type Raster, type XY } from './raster';
import type { UV } from './eta';

export interface Storm { id: string; /** Position at time t, which is when the beam passed over it and not when the scan began. */ at: XY; uv?: UV; t: number; /** Scans it has been followed. */ seen: number; area: number; mehs: number; posh: number; vrot: number; rot: number; spin?: XY; /** When the rotation was measured. */ spinT?: number; debris: boolean; dbz: number; /** Hail size in each scan so far, oldest first. */ hail?: number[] }
export interface Pass {
  id: string;
  /** Its core crosses the place, passes close by, or misses. 'here' is over the place now. 'unsure' has no steady motion yet. */
  how: 'here' | 'over' | 'near' | 'miss' | 'unsure';
  /** Minutes from now until its edge arrives, or until it is closest: early, middle, late. */
  eta?: [number, number, number];
  /** km from the place to the storm's middle: now, and at its closest. */
  dist: number; miss: number;
  /** Why a 'miss' says nothing about later: it is heading here but beyond the horizon, or it hardly moves. */
  yet?: 'later' | 'still';
}
export const PASS = { seen: 3, slow: 3, along: 0.25, cross: 0.25, base: 3, horizon: 45 };
const coreRadius = (area: number) => Math.max(3, Math.min(14, Math.sqrt(area / Math.PI)));
/** Where a moving thing of radius r goes past a place. */
export function pass(s: { id: string; at: XY; uv?: UV; t: number; seen: number }, r: number, place: XY, now: number): Pass {
  const dt = (now - s.t) / 1000, u = s.uv?.u ?? 0, v = s.uv?.v ?? 0, x = place[0] - s.at[0] - (u * dt) / 1000, y = place[1] - s.at[1] - (v * dt) / 1000, dist = Math.hypot(x, y), sp = Math.hypot(u, v), none = { id: s.id, dist, miss: dist };
  if (dist < r) return { ...none, how: 'here', eta: [0, 0, 0], miss: 0 };
  if (!s.uv || s.seen < PASS.seen) return { ...none, how: 'unsure' };
  if (sp < PASS.slow) return dist < r + 8 ? { ...none, how: 'near' } : { ...none, how: 'miss', yet: 'still' };
  const far = (x * u + y * v) / sp, miss = Math.abs(x * v - y * u) / sp; if (far <= 0) return { ...none, how: 'miss' };
  const spread = PASS.base + far * PASS.cross, how = miss < r + PASS.base ? 'over' : miss < r + spread ? 'near' : 'miss', in_ = miss < r ? Math.sqrt(r * r - miss * miss) : 0, mid = ((far - in_) * 1000) / sp / 60;
  if (mid > PASS.horizon) return { ...none, how: 'miss', miss, ...(how !== 'miss' && { yet: 'later' }) };
  const w = 2 + mid * PASS.along; return { id: s.id, how, dist, miss, eta: [Math.max(0, mid - w), Math.max(0, mid), mid + w] };
}
export const passOf = (s: Storm, place: XY, now: number) => pass(s, coreRadius(s.area), place, now);

export interface Hit { p: number; eta: [number, number, number]; peak: number; /** Already here. */ here: boolean }
/** Follows a field such as hail size upwind along many slightly different paths. Null when hardly any of them meet it. */
export function crossing(r: Raster | undefined, at: XY, m: (UV & { sigma: number }) | undefined, now: number, min: number, lead = 40): Hit | null {
  if (!r || !m || now - r.t > 15 * 60000) return null;
  const age = (now - r.t) / 60000, sp = Math.hypot(m.u, m.v) || 1, on: number[] = []; let n = 0, peak = 0, here = 0;
  for (let a = -2; a <= 2; a++) for (let c = -2; c <= 2; c++) {
    const u = m.u + (m.sigma * 0.7 * (a * m.u - c * m.v)) / sp, v = m.v + (m.sigma * 0.7 * (a * m.v + c * m.u)) / sp; n++; let first = -1, top = 0;
    for (let k = Math.round(age); k <= age + lead; k++) { const z = read(r, at[0] - (u * k * 60) / 1000, at[1] - (v * k * 60) / 1000); if (z >= min) { if (first < 0) first = k; top = Math.max(top, z); } }
    if (first >= 0) { on.push(first - age); peak += top; if (first <= age + 1) here++; }
  }
  if (on.length < n * 0.2) return null; on.sort((a, b) => a - b); const q = (f: number) => Math.max(0, on[Math.min(on.length - 1, Math.floor(f * on.length))]);
  return { p: on.length / n, peak: peak / on.length, here: here > n / 2, eta: [Math.max(0, q(0.1) - 2), q(0.5), q(0.9) + 2] };
}

export const WIND = { min: 24, top: 1.2, near: 30, lead: 30 };
export interface Gust { /** m/s toward or away from the radar. The true wind can be stronger. */ speed: number; eta: [number, number, number]; height: number }
/** Strong wind near the ground that is heading here. Null when there is none, or where the beam is too high to tell. */
export function windAt(v: Raster | undefined, z: Raster | undefined, el: number, at: XY, m: (UV & { sigma: number }) | undefined, now: number): Gust | null {
  if (!v || !z || !m || now - v.t > 15 * 60000) return null;
  const age = (now - v.t) / 60000, hits: number[] = []; let top = 0, height = 0;
  for (let k = Math.round(age); k <= age + WIND.lead; k++) {
    const x = at[0] - (m.u * k * 60) / 1000, y = at[1] - (m.v * k * 60) / 1000, s = Math.hypot(x, y), h = beamHeight(slantRange(s, el), el); if (h > WIND.top) continue;
    // Most of a 5 km patch must agree, so one bad gate is not a gust
    let n = 0, c = 0, sum = 0; for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) { const q = read(v, x + a, y + b); if (q !== q || !q) continue; c++; if (q >= WIND.min) { n++; sum += q; } }
    if (n < 10 || n < c * 0.5) continue;
    // Fast air with no storm near it is an ordinary low-level wind, which stays above the ground
    let wet = false; for (let b = -8; b <= 8 && !wet; b += 2) for (let a = -8; a <= 8; a += 2) if (read(z, x + a, y + b) >= WIND.near + 10) { wet = true; break; }
    if (!wet) continue; hits.push(k - age); if (sum / n > top) { top = sum / n; height = h; }
  }
  if (hits.length < 2) return null; const t = Math.max(0, hits[0]), w = 2 + t * 0.2; return { speed: top, height, eta: [Math.max(0, t - w), t, t + w] };
}

export interface Zap { lat: number; lon: number; t: number }
export interface Lightning { /** Flashes within 10 miles in the last 10 minutes. */ close: number; /** Flashes within 25 miles in the last 10 minutes. */ about: number; /** km to the closest one in the last 10 minutes. */ nearest: number | null; trend: 'closer' | 'away' | 'steady'; /** When a flash was last within 10 miles. */ last: number | null }
/** Ten miles is the distance at which lightning can already strike the place. */
export const CLOSE = 16.1, ABOUT = 40;
export function lightningAt(zaps: { d: number; t: number }[], now: number): Lightning {
  const in_ = (a: number, b: number) => zaps.filter((z) => z.t <= now + 60000 && now - z.t >= a * 60000 && now - z.t < b * 60000 && z.d < 80).map((z) => z.d).sort((a, b) => a - b), edge = (d: number[]) => (d.length > 3 ? d[Math.floor(d.length * 0.1)] : NaN);
  const ten = in_(-1, 10), a = edge(in_(-1, 5)), b = edge(in_(5, 10)), last = zaps.filter((z) => z.d < CLOSE).reduce((m, z) => Math.max(m, z.t), 0);
  return { close: ten.filter((d) => d < CLOSE).length, about: ten.filter((d) => d < ABOUT).length, nearest: ten[0] ?? null, trend: a < b - 4 ? 'closer' : a > b + 4 ? 'away' : 'steady', last: last || null };
}
