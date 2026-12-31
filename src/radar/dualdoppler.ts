/**
 * EXPERIMENTAL. Horizontal wind from two radars that look at the same air from different sides. Each radar measures only the part of
 * the wind along its beam; where the beams cross at a good angle, two such parts give the whole horizontal wind.
 *
 * Neglected:
 * - Up and down motion and the fall speed of rain and hail. They leak in with the sine of the beam angle, so steep beams are left out
 *   and `err` counts VERTICAL m/s of them. Strong updrafts and hail cores can exceed that.
 * - Change of the storm between the two looks. It is taken to move as a whole, or to stand still when no motion is given.
 * - Air motion is not forced to conserve mass, so vertical wind cannot be read from the result.
 * A patch of velocity that was unfolded wrongly in one radar gives smooth but wrong arrows, which no local check can find.
 */
import { dealias } from './dealias';
import { beamHeight, D2R, rangeAz, RE, RE43, slantRange } from './geo';
import { azLut, LUT_BINS, passesFor, tiltsOf } from './level2';
import type { Grid, Sweep, Volume } from './types';

export const VERTICAL = 10;
/** Change of wind with height assumed in `err` where only one tilt is near the wanted height, m/s per km. */
const SHEAR = 5;
export const DUAL_NOTE = 'Experimental. Up and down motion, falling rain and changes in the storm between the two scans are ignored.';
interface UV { u: number; v: number }
export interface DualOptions {
  /** Middle of the grid. */
  at: [lat: number, lon: number];
  /** Half the width of the grid and the distance between points, km. */
  half?: number; spacing?: number;
  /** Heights, km above sea level: the two antennas stand at different heights. */
  heights: number[];
  /** Unfolded velocity for a sweep of radar 0 or 1. The engine passes its cached one. */
  vel?: (s: Sweep, radar: 0 | 1) => Grid;
  /** Wind to anchor unfolding when `vel` is not given. */
  wind?: UV;
  /** Storm motion, m/s toward east and north. Both looks are moved to one time with it. */
  motion?: UV;
  /** Time the grid stands for. Default is midway between the two volumes. */
  time?: number;
  /** Most time between the two looks at a point, s. */
  gap?: number;
  /** Beam crossing angles accepted, degrees. */
  cross?: [min: number, max: number];
  /** Steepest beam against the local ground, degrees. */
  steep?: number;
  /** Most scatter of velocity around a point, m/s, and largest estimated error of the result, m/s. */
  scatter?: number; err?: number;
}
export type Lost = 'angle' | 'echo' | 'time' | 'quality';
export interface DualGrid {
  n: number; spacing: number; at: [lat: number, lon: number]; heights: number[]; time: number;
  /** Seconds between the middle of the two volumes. */
  apart: number;
  /** m/s toward east and north, row 0 in the south, one n*n layer per height. NaN where there is no result. */
  u: Float32Array; v: Float32Array;
  /** Estimated error of the vector, m/s: scatter in both radars, the neglected vertical motion and any distance from the wanted height, made worse by a poor crossing angle. */
  err: Float32Array;
  /** Points with a result, and points lost to each check. */
  good: number; lost: Record<Lost, number>;
  /** Why nothing could be computed, in plain words. */
  why?: string;
}
/** Angle between the two beams at a place, degrees. 0 and 180 are along the line through both radars. */
export function crossing(a: { lat: number; lon: number }, b: { lat: number; lon: number }, lat: number, lon: number): number {
  const d = Math.abs(rangeAz(lat, lon, a.lat, a.lon).az - rangeAz(lat, lon, b.lat, b.lon).az) % 360;
  return d > 180 ? 360 - d : d;
}
/** The radars that could pair with `a` over a place, best first: a good crossing angle, and close enough to see the lowest few km. */
export function partners<T extends { lat: number; lon: number }>(a: { lat: number; lon: number }, others: T[], at: [number, number], reach = 150): (T & { angle: number; range: number })[] {
  if (rangeAz(a.lat, a.lon, at[0], at[1]).s > reach) return [];
  return others.map((b) => ({ ...b, angle: crossing(a, b, at[0], at[1]), range: rangeAz(b.lat, b.lon, at[0], at[1]).s })).filter((b) => b.angle >= 30 && b.angle <= 150 && b.range <= reach)
    .sort((x, y) => (x.range + 40) / Math.sin(x.angle * D2R) - (y.range + 40) / Math.sin(y.angle * D2R));
}

interface Turn { el: number; t: number; g: Grid; lut: Float32Array; n: number }
/** For each tilt the finished pass closest to the wanted time. */
function turnsOf(v: Volume, time: number, vel: (s: Sweep) => Grid): Turn[] {
  const mid = (s: Sweep) => (s.time + s.end) / 2;
  return tiltsOf(v).flatMap((t) => {
    const p = passesFor(v, t, 'VEL').filter((s) => s.complete); if (!p.length) return [];
    const s = p.reduce((a, b) => (Math.abs(mid(b) - time) < Math.abs(mid(a) - time) ? b : a));
    return [{ el: s.el, t: mid(s), g: vel(s), lut: azLut(s), n: s.n }];
  }).sort((a, b) => a.el - b.el);
}
const span = (v: Volume) => { const s = v.sweeps.filter((x) => x.grids.VEL && x.complete); return s.length ? (Math.min(...s.map((x) => x.time)) + Math.max(...s.map((x) => x.end))) / 2 : NaN; };
const box = { v: 0, sd: 0 };
/** Mean and scatter of velocity within `rad` km of a point. False when fewer than half of the gates there hold a value. */
function patch(l: Turn, r: number, s: number, az: number, rad: number): boolean {
  const { g } = l, k = Math.round((r - g.first) / g.spacing), p = l.lut[Math.min(LUT_BINS - 1, Math.floor(az * (LUT_BINS / 360)))];
  if (k < 0 || k >= g.gates || p < 0) return false;
  const dk = Math.max(1, Math.round(rad / g.spacing)), dp = Math.min(Math.floor(l.n / 60), Math.max(1, Math.round((rad / s / D2R) * (l.n / 360)))), c = Math.round(p);
  let m = 0, sum = 0, sq = 0, all = 0;
  for (let i = -dp; i <= dp; i++) { const row = ((c + i + l.n) % l.n) * g.gates; for (let j = Math.max(0, k - dk); j <= Math.min(g.gates - 1, k + dk); j++) { all++; const raw = g.data[row + j]; if (raw < 2) continue; const x = (raw - g.offset) / g.scale; m++; sum += x; sq += x * x; } }
  if (m * 2 < all) return false;
  box.v = sum / m; box.sd = Math.sqrt(Math.max(0, sq / m - box.v * box.v));
  return true;
}
/** What one radar sees over a grid point on each tilt: height above sea level, velocity, scatter, beam direction (east, north, up) and time. NaN height where the tilt is out of reach. */
const PARTS = 7;
function look(turns: Turn[], site: Volume['site'], lat: number, lon: number, time: number, motion: UV | undefined, rad: number, out: Float64Array) {
  const c = Math.cos(lat * D2R) * RE * D2R;
  turns.forEach((l, i) => {
    const o = i * PARTS, dt = motion ? (l.t - time) / 1000 : 0, y = lat + (motion ? (motion.v * dt) / 1000 / (RE * D2R) : 0), x = lon + (motion ? (motion.u * dt) / 1000 / c : 0);
    const { s, az } = rangeAz(site.lat, site.lon, y, x), r = slantRange(s, l.el);
    out[o] = NaN; out[o + 1] = NaN;
    if (s < 5 || !(r > 0)) return;
    out[o] = beamHeight(r, l.el) + site.alt / 1000; out[o + 6] = l.t;
    if (!patch(l, r, s, az, rad)) return;
    // Direction of the beam where it is, not where it left: north turns along the way
    const to = (rangeAz(y, x, site.lat, site.lon).az + 180) * D2R, up = l.el * D2R + s / RE43, h = Math.cos(up);
    out[o + 1] = box.v; out[o + 2] = box.sd; out[o + 3] = h * Math.sin(to); out[o + 4] = h * Math.cos(to); out[o + 5] = Math.sin(up);
  });
}
/** Values at height h between the two tilts around it, or one tilt when h is within half a beam of it. 0 = nothing there. */
function between(a: Float64Array, tilts: number, h: number, s: number, out: Float64Array): boolean {
  const half = Math.max(0.15, s * 0.0083); let lo = -1, hi = -1;
  for (let i = 0; i < tilts; i++) { const z = a[i * PARTS]; if (z !== z) continue; if (z <= h) lo = i; else if (hi < 0) hi = i; }
  const has = (i: number) => i >= 0 && a[i * PARTS + 1] === a[i * PARTS + 1], z = (i: number) => a[i * PARTS];
  let f = -1;
  if (has(lo) && has(hi) && z(hi) - z(lo) < Math.max(1.5, half * 4)) f = (h - z(lo)) / (z(hi) - z(lo));
  else { const near = has(lo) && h - z(lo) < half ? lo : has(hi) && z(hi) - h < half ? hi : -1; if (near < 0) return false; lo = hi = near; f = 0; }
  for (let k = 0; k < PARTS; k++) out[k] = a[lo * PARTS + k] * (1 - f) + a[hi * PARTS + k] * f;
  out[0] = Math.abs(h - out[0]); // how far off the wanted height the value is
  return true;
}

export function dualDoppler(a: Volume, b: Volume, o: DualOptions): DualGrid {
  const spacing = Math.max(0.25, o.spacing ?? 1), half = Math.min(200, o.half ?? 60), n = Math.min(401, 2 * Math.floor(half / spacing) + 1), mid = (n - 1) / 2, heights = o.heights.slice(0, 20), size = n * n * heights.length;
  const [lat0, lon0] = o.at, ta = span(a), tb = span(b), time = o.time ?? (ta + tb) / 2, gap = o.gap ?? 240, [least, most] = o.cross ?? [30, 150], steep = Math.sin((o.steep ?? 12) * D2R), scatter = o.scatter ?? 5, worst = o.err ?? 8;
  const res: DualGrid = { n, spacing, at: o.at, heights, time, apart: Math.abs(ta - tb) / 1000, u: new Float32Array(size).fill(NaN), v: new Float32Array(size).fill(NaN), err: new Float32Array(size).fill(NaN), good: 0, lost: { angle: 0, echo: 0, time: 0, quality: 0 } };
  const no = (why: string) => ({ ...res, why });
  if (ta !== ta || tb !== tb) return no('One of the two scans has no finished velocity tilt.');
  if (rangeAz(a.site.lat, a.site.lon, b.site.lat, b.site.lon).s < 10) return no('The two radars are too close together.');
  const vel = o.vel ?? ((s: Sweep) => dealias(s, o.wind)), A = turnsOf(a, time, (s) => vel(s, 0)), B = turnsOf(b, time, (s) => vel(s, 1));
  // No two tilts close enough in time: nothing to work out point by point
  if (!A.some((x) => B.some((y) => Math.abs(x.t - y.t) <= gap * 1000))) return no(`The two scans are ${Math.round(res.apart / 60)} minutes apart, which is too long.`);
  const la = new Float64Array(A.length * PARTS), lb = new Float64Array(B.length * PARTS), p = new Float64Array(PARTS), q = new Float64Array(PARTS), rad = spacing * 0.6;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const lat = lat0 + ((y - mid) * spacing) / (RE * D2R), lon = lon0 + ((x - mid) * spacing) / (RE * D2R * Math.cos(lat * D2R)), angle = crossing(a.site, b.site, lat, lon);
    if (!(angle >= least && angle <= most)) { res.lost.angle += heights.length; continue; }
    const sa = rangeAz(a.site.lat, a.site.lon, lat, lon).s, sb = rangeAz(b.site.lat, b.site.lon, lat, lon).s;
    look(A, a.site, lat, lon, time, o.motion, rad, la); look(B, b.site, lat, lon, time, o.motion, rad, lb);
    for (let z = 0; z < heights.length; z++) {
      if (!between(la, A.length, heights[z], sa, p) || !between(lb, B.length, heights[z], sb, q)) { res.lost.echo++; continue; }
      if (Math.abs(p[6] - q[6]) > gap * 1000) { res.lost.time++; continue; }
      const det = p[3] * q[4] - p[4] * q[3], u = (p[1] * q[4] - q[1] * p[4]) / det, v = (p[3] * q[1] - q[3] * p[1]) / det;
      const e = Math.sqrt(Math.max(1, p[2]) ** 2 + Math.max(1, q[2]) ** 2 + (VERTICAL * p[5]) ** 2 + (VERTICAL * q[5]) ** 2 + (SHEAR * p[0]) ** 2 + (SHEAR * q[0]) ** 2) / Math.abs(det);
      if (p[2] > scatter || q[2] > scatter || p[5] > steep || q[5] > steep || !(e <= worst) || !(Math.hypot(u, v) < 120)) { res.lost.quality++; continue; }
      const i = (z * n + y) * n + x; res.u[i] = u; res.v[i] = v; res.err[i] = e; res.good++;
    }
  }
  if (!res.good) res.why = 'No place where both radars see the storm at a good angle.';
  return res;
}
/** Arrows for one height, every `step` points, for the map. */
export function arrows(g: DualGrid, height: number, step = 1): { lat: number; lon: number; u: number; v: number; err: number }[] {
  const out: ReturnType<typeof arrows> = [], mid = (g.n - 1) / 2; if (!(height >= 0 && height < g.heights.length)) return out;
  for (let y = 0; y < g.n; y += Math.max(1, step)) for (let x = 0; x < g.n; x += Math.max(1, step)) {
    const i = (height * g.n + y) * g.n + x; if (g.u[i] !== g.u[i]) continue;
    const lat = g.at[0] + ((y - mid) * g.spacing) / (RE * D2R); out.push({ lat, lon: g.at[1] + ((x - mid) * g.spacing) / (RE * D2R * Math.cos(lat * D2R)), u: g.u[i], v: g.v[i], err: g.err[i] });
  }
  return out;
}
