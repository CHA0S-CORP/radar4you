/**
 * Wind with height over one radar, from its own velocity (velocity azimuth display). Around a circle at one height a steady wind
 * shows up as a sine wave: its size is the speed, and it peaks where the wind blows straight away from the radar.
 * All tilts are used together, level by level. The wind is taken as even across the circle, so fronts and storms inside it
 * raise the error. Migrating birds move on their own and can pass every check here.
 */
import { dealias } from './dealias';
import { beamHeight, D2R, RE43 } from './geo';
import { passesFor, tiltsOf } from './level2';
import type { Grid, Sweep, Volume } from './types';
import type { Sounding } from '../data/sounding';

export interface UV { u: number; v: number }
/** One height. h is km above ground, u and v are m/s toward east and north. */
export interface VadLevel extends UV {
  h: number;
  /** Root mean square misfit of the sector medians that were kept, m/s. Single gates scatter more. */
  rms: number;
  /** Share of the circle with accepted data, and the widest gap in it in degrees. */
  cover: number; gap: number;
  /** Sector medians kept, and the share of all that is. */
  n: number; kept: number;
}
export interface Layered { srh1: number | null; srh3: number | null; shr1: number | null; shr3: number | null; shr6: number | null }
export interface VadProfile extends Layered {
  /** Middle of the scans used, and their first and last moment. */
  time: number; from: number; to: number;
  /** Ground height used, km above sea level. */
  ground: number;
  levels: VadLevel[];
  /** Same shape as Sounding.hodo: every 250 m above ground, only where a level is close enough. */
  hodo: ({ h: number } & UV)[];
  /** Storm motion used for helicity and where it came from: given by the caller, this profile, or the caller's fallback. */
  motion: UV | null; motionFrom: 'given' | 'radar' | 'fallback' | null;
  /** Bunkers estimates from this profile, when it covers 0 to 6 km. */
  bunkers: { right: UV; left: UV; mean: UV } | null;
  /** Why something is not available, in plain words. */
  notes: string[];
}
export interface VadOptions {
  /** Unfolded velocity of a sweep. The engine passes its cached one. */
  vel?: (s: Sweep) => Grid;
  /** Wind to anchor unfolding when `vel` is not given. Without one, separate patches of echo in fast wind cannot be unfolded and their levels are dropped. */
  wind?: UV;
  /** Ground height at the radar, km above sea level. Default is the antenna height, which is 10 to 30 m too high. */
  ground?: number;
  /** Slant ranges used, km. */
  near?: number; far?: number;
  /** Highest level, km above ground. */
  top?: number;
  /** Least share of the circle with data, and the widest gap allowed in degrees. */
  cover?: number; gap?: number;
  /** Levels that fit worse than this are dropped, m/s. */
  rms?: number;
  /** Storm motion the user set. Used for helicity before anything else. */
  motion?: UV;
  /** Storm motion to use when this profile is too shallow to give one. */
  fallback?: UV;
}
const STEP = 0.25, SECTOR = 3, SECTORS = 360 / SECTOR;
/** Deepest gap between levels that is bridged by a straight line, and how low the lowest level must reach, km. */
export const BRIDGE = 0.75, LOWEST = 0.25;

/** Median velocity of one sector of one tilt at one height, with what the fit needs to know about where it was measured. */
interface Bit { e: number; n: number; d: number; w: number; v: number; h: number; sector: number }

/** Solves a small symmetric system in place. Returns null when it has no clear answer. */
function solve(m: number[][], y: number[]): number[] | null {
  const n = y.length;
  for (let i = 0; i < n; i++) {
    let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(m[r][i]) > Math.abs(m[p][i])) p = r;
    if (!(Math.abs(m[p][i]) > 1e-9)) return null;
    [m[i], m[p]] = [m[p], m[i]]; [y[i], y[p]] = [y[p], y[i]];
    for (let r = i + 1; r < n; r++) { const f = m[r][i] / m[i][i]; for (let c = i; c < n; c++) m[r][c] -= f * m[i][c]; y[r] -= f * y[i]; }
  }
  for (let i = n - 1; i >= 0; i--) { for (let c = i + 1; c < n; c++) y[i] -= m[i][c] * y[c]; y[i] /= m[i][i]; }
  return y;
}
/**
 * Least squares for wind, plus two nuisance terms: spreading or converging air (1/1000 s) and vertical motion with fall speed (m/s).
 * Those two are held near zero (0.2 and 5), because a single tilt cannot tell them apart. The wind itself is not held to anything.
 */
function fit(bits: Bit[], weight: ArrayLike<number>): number[] | null {
  const m = [0, 1, 2, 3].map(() => [0, 0, 0, 0]), y = [0, 0, 0, 0];
  bits.forEach((b, i) => { const x = [b.e, b.n, b.d, b.w], k = weight[i]; for (let r = 0; r < 4; r++) { y[r] += k * x[r] * b.v; for (let c = 0; c < 4; c++) m[r][c] += k * x[r] * x[c]; } });
  m[2][2] += 100; m[3][3] += 0.16;
  return solve(m, y);
}
const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y), n = s.length; return n % 2 ? s[n >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2; };
/** Share of the circle covered and the widest gap, from which sectors hold data. */
function around(has: Uint8Array): { cover: number; gap: number } {
  let c = 0, run = 0, gap = 0;
  for (let i = 0; i < has.length * 2; i++) if (has[i % has.length]) { if (i < has.length) c++; run = 0; } else gap = Math.max(gap, ++run);
  return { cover: c / has.length, gap: Math.min(has.length, gap) * SECTOR };
}
function level(bits: Bit[], o: { cover: number; gap: number; rms: number }): VadLevel | null {
  const wide = (keep: Bit[]) => { const has = new Uint8Array(SECTORS); for (const b of keep) has[b.sector] = 1; return around(has); }, fits = (a: { cover: number; gap: number }) => a.cover >= o.cover && a.gap <= o.gap;
  if (bits.length < 20 || !fits(wide(bits))) return null;
  const miss = (x: number[]) => bits.map((b) => b.v - (x[0] * b.e + x[1] * b.n + x[2] * b.d + x[3] * b.w));
  // Least absolute misfit first: a wrongly unfolded or moving-clutter sector pulls much less on it than on least squares
  let x = fit(bits, new Float64Array(bits.length).fill(1));
  for (let i = 0; i < 25 && x; i++) x = fit(bits, miss(x).map((r) => 1 / Math.max(0.5, Math.abs(r))));
  if (!x) return null;
  let keep: Bit[] = [], sum = 0;
  for (let i = 0; i < 6; i++) {
    const r = miss(x), max = Math.max(2.5, 3 * 1.4826 * median(r.map(Math.abs))), on = r.map((q) => +(Math.abs(q) <= max)), n = on.reduce((a, b) => a + b, 0);
    const next = n >= 20 ? fit(bits, on) : null; if (!next) return null;
    const same = Math.hypot(next[0] - x[0], next[1] - x[1]) < 0.01; x = next; keep = bits.filter((_, k) => on[k]);
    sum = miss(x).reduce((a, q, k) => a + on[k] * q * q, 0);
    if (same) break;
  }
  const a = wide(keep), rms = Math.sqrt(sum / keep.length), kept = keep.length / bits.length;
  if (!fits(a) || rms > o.rms || kept < 0.6 || !(Math.hypot(x[0], x[1]) < 120)) return null;
  return { h: keep.reduce((s, b) => s + b.h, 0) / keep.length, u: x[0], v: x[1], rms, ...a, n: keep.length, kept };
}

/** Wind at a height, on a straight line between levels no more than BRIDGE apart. Null outside the profile and in deeper gaps. */
export function windAt(levels: ({ h: number } & UV)[], h: number): UV | null {
  for (let i = 1; i < levels.length; i++) {
    const a = levels[i - 1], b = levels[i];
    if (h < a.h || h > b.h || b.h - a.h > BRIDGE) continue;
    const f = (h - a.h) / (b.h - a.h); return { u: a.u + f * (b.u - a.u), v: a.v + f * (b.v - a.v) };
  }
  // Levels sit at the mean height of their data, a little off the round number, so the end of a stretch may just miss
  for (const l of levels) if (Math.abs(l.h - h) < 0.05) return { u: l.u, v: l.v };
  return null;
}
/** What keeps the layer from the ground to `top` from being complete, or null when nothing does. */
export function lacking(levels: { h: number }[], top: number): string | null {
  const l = levels.filter((x) => x.h < top + BRIDGE), km = (h: number) => h.toFixed(1);
  if (!l.length) return 'no usable wind';
  if (l[0].h > LOWEST) return `the lowest wind is at ${km(l[0].h)} km`;
  for (let i = 1; i < l.length && l[i - 1].h < top - 0.05; i++) if (l[i].h - l[i - 1].h > BRIDGE) return `no wind from ${km(l[i - 1].h)} to ${km(l[i].h)} km`;
  return l[l.length - 1].h < top - 0.05 ? `the wind stops at ${km(l[l.length - 1].h)} km` : null;
}
/** Storm motion by Bunkers et al. (2000), the same recipe as the sounding panel. Null unless the wind is known from near the ground to 6 km. The lowest level stands for the shallow layer below it. */
export function bunkers(levels: ({ h: number } & UV)[]): VadProfile['bunkers'] {
  if (lacking(levels, 6)) return null;
  const mean = (a: number, b: number): UV => { let u = 0, v = 0, n = 0; for (let h = a; h <= b + 1e-6; h += 0.25) { const w = h < levels[0].h ? levels[0] : windAt(levels, h); if (w) { u += w.u; v += w.v; n++; } } return { u: u / n, v: v / n }; };
  const m = mean(0, 6), lo = mean(0, 0.5), hi = mean(5.5, 6), su = hi.u - lo.u, sv = hi.v - lo.v, k = 7.5 / (Math.hypot(su, sv) || 1);
  return { mean: m, right: { u: m.u + k * sv, v: m.v - k * su }, left: { u: m.u - k * sv, v: m.v + k * su } };
}
/** Storm-relative helicity (m²/s²) and bulk shear (m/s). Both start at the lowest level, so the shallow layer below it adds nothing. */
export function layers(levels: ({ h: number } & UV)[], motion: UV | null): Layered {
  const srh = (top: number) => {
    if (!motion || lacking(levels, top)) return null;
    const end = windAt(levels, top)!, pts = [...levels.filter((l) => l.h < top), end]; let s = 0;
    for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i]; s += (b.u - motion.u) * (a.v - motion.v) - (a.u - motion.u) * (b.v - motion.v); }
    return s;
  };
  const shear = (top: number) => { if (lacking(levels, top)) return null; const w = windAt(levels, top)!; return Math.hypot(w.u - levels[0].u, w.v - levels[0].v); };
  return { srh1: srh(1), srh3: srh(3), shr1: shear(1), shr3: shear(3), shr6: shear(6) };
}

/** Wind profile above the radar of one volume. Works on an unfinished volume with the tilts that are in. */
export function vad(v: Volume, o: VadOptions = {}): VadProfile {
  const near = o.near ?? 3, far = o.far ?? 50, top = o.top ?? 12, ground = o.ground ?? v.site.alt / 1000, lift = v.site.alt / 1000 - ground, count = Math.round(top / STEP) + 1;
  const need = { cover: o.cover ?? 0.5, gap: o.gap ?? 135, rms: o.rms ?? 4 }, vel = o.vel ?? ((s: Sweep) => dealias(s, o.wind));
  const bins: Bit[][] = Array.from({ length: count }, () => []), used: Sweep[] = [];
  for (const t of tiltsOf(v)) {
    const s = passesFor(v, t, 'VEL').filter((x) => x.complete).pop();
    if (!s || s.el > 60) continue;
    const g = vel(s), rows: number[][] = Array.from({ length: SECTORS }, () => []); used.push(s);
    for (let i = 0; i < s.n; i++) rows[Math.floor((((s.az[i] % 360) + 360) % 360) / SECTOR) % SECTORS].push(i);
    const k0 = Math.max(0, Math.ceil((near - g.first) / g.spacing)), k1 = Math.min(g.gates - 1, Math.floor((far - g.first) / g.spacing)), at = (k: number) => Math.round((beamHeight(g.first + k * g.spacing, s.el) + lift) / STEP);
    for (let a = k0; a <= k1;) {
      const l = at(a); let b = a; while (b < k1 && at(b + 1) === l) b++;
      if (l >= 0 && l < count) for (let j = 0; j < SECTORS; j++) {
        const vs: number[] = []; let e = 0, n = 0, d = 0, w = 0, h = 0;
        for (const i of rows[j]) {
          const az = s.az[i] * D2R, sa = Math.sin(az), ca = Math.cos(az);
          for (let k = a; k <= b; k++) {
            const raw = g.data[i * g.gates + k]; if (raw < 2) continue;
            const r = g.first + k * g.spacing, z = beamHeight(r, s.el);
            // The beam climbs more steeply against the local ground the farther it goes
            if (z + lift < 0.03) continue;
            const el = s.el * D2R + (r * Math.cos(s.el * D2R)) / (RE43 + z), c = Math.cos(el);
            vs.push((raw - g.offset) / g.scale); e += sa * c; n += ca * c; d += (r * c * c) / 2; w += Math.sin(el); h += z + lift;
          }
        }
        const m = vs.length; if (m < Math.max(3, 0.25 * rows[j].length * (b - a + 1))) continue;
        bins[l].push({ e: e / m, n: n / m, d: d / m, w: w / m, h: h / m, v: median(vs), sector: j });
      }
      a = b + 1;
    }
  }
  const levels = bins.map((b) => level(b, need)).filter((l): l is VadLevel => !!l).sort((a, b) => a.h - b.h), own = bunkers(levels);
  const motion = o.motion ?? own?.right ?? o.fallback ?? null, motionFrom = o.motion ? 'given' : own ? 'radar' : o.fallback ? 'fallback' : null, notes: string[] = [];
  if (!used.length) notes.push('This scan has no finished velocity tilt.');
  else if (!levels.length) notes.push('Too little echo around the radar to measure the wind.');
  else {
    for (const h of [1, 3]) { const why = lacking(levels, h); if (why) notes.push(`0–${h} km not available: ${why}.`); }
    if (!motion) notes.push(`Helicity not available: no storm motion, since ${lacking(levels, 6)}.`);
  }
  const from = used.length ? Math.min(...used.map((s) => s.time)) : v.time, to = used.length ? Math.max(...used.map((s) => s.end)) : v.time;
  const hodo = Array.from({ length: count }, (_, i) => ({ h: i * STEP, w: windAt(levels, i * STEP) })).filter((x) => x.w).map(({ h, w }) => ({ h, ...w! }));
  return { time: (from + to) / 2, from, to, ground, levels, hodo, motion, motionFrom, bunkers: own, ...layers(levels, motion), notes };
}

/**
 * The sounding with its wind replaced by the radar's, so the existing hodograph and numbers draw it unchanged. Temperatures, and the
 * wind used for unfolding (`env`), stay as they were. Above the radar's profile there is no wind. Values that cannot be computed are NaN: show them as "not available".
 */
/** Stretches of a wind profile without a missing level in between, so a line never crosses a gap. */
export function runs<T extends { h: number }>(hodo: T[], step = 0.3): T[][] { const out: T[][] = []; for (const w of hodo) { const r = out[out.length - 1], p = r?.[r.length - 1]; if (p && w.h - p.h <= step) r.push(w); else out.push([w]); } return out; }
export function withRadarWind(s: Sounding, p: VadProfile): Sounding {
  if (!p.levels.length) return s;
  const n = (x: number | null) => x ?? NaN, own = p.bunkers, pressure = (z: number) => { const l = s.levels; for (let i = 1; i < l.length; i++) if (z <= l[i].h || i === l.length - 1) { const f = (z - l[i - 1].h) / (l[i].h - l[i - 1].h || 1); return l[i - 1].p * Math.pow(l[i].p / l[i - 1].p, f); } return NaN; };
  const motion = p.motion ?? s.right, l = p.motion ? p : layers(p.levels, motion);
  return {
    ...s, hodo: p.hodo, winds: p.levels.map((w) => ({ h: w.h + p.ground, p: pressure(w.h + p.ground), u: w.u, v: w.v })),
    shr6: n(l.shr6), shr1: n(l.shr1), srh1: n(l.srh1), srh3: n(l.srh3), right: motion, left: own?.left ?? s.left, mean: own?.mean ?? s.mean,
    note: [s.note, 'Wind is measured by the radar. Temperature and moisture are not.', ...p.notes].filter(Boolean).join(' '),
  };
}
