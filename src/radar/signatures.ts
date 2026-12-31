/**
 * Storm signatures that need dual polarization or several tilts: ZDR arc, ZDR column, three-body scatter spike and bounded
 * weak echo region. Simple tests on a 1 km grid around each storm, tuned to miss a signature rather than invent one.
 */
import type { Sampler } from './derive';
import { beamHeight, D2R, destination, rangeAz, slantRange } from './geo';
import type { CellScan, Env, Volume } from './types';

export type SignatureKind = 'ZDR_ARC' | 'ZDR_COLUMN' | 'TBSS' | 'BWER';
export interface Signature {
  kind: SignatureKind; lat: number; lon: number;
  /** Place of its storm in the list handed in. */
  cell: number;
  /** 0.5 to 1: how far past the limits the measurements are. Not a probability. */
  strength: number;
  /** Measurements in km, km2, dBZ, dB. Heights are above the radar. Which ones are present depends on the kind. */
  m: Record<string, number>;
  /** Line to draw: along the arc, or from the hail core to the end of the spike. */
  path?: [lat: number, lon: number][];
  /** When the beam that shows it best passed over. */
  t: number;
}
export interface SignatureInput {
  v: Volume; cells: CellScan[]; env: Env;
  /** True only when `env` came from a sounding. The two ZDR signatures depend on the real freezing level. */
  levelsKnown: boolean;
  ref: Sampler; zdr?: Sampler; rho?: Sampler;
}

const R = 25, N = 2 * R + 1, DIRS = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
const up = (x: number, a: number, b: number) => Math.max(0, Math.min(1, (x - a) / (b - a)));
const median = (a: number[]) => (a.length ? a.sort((x, y) => x - y)[a.length >> 1] : NaN);
const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;

type Layer = Sampler['layers'][number];
/** One tilt over the patch around a storm. Each value is a 3 by 3 km mean, NaN where fewer than five of the nine have data. */
interface Plane { /** Beam height at the storm centre, and at each pixel. Close to the radar the two differ by kilometres. */ h: number; H: Float32Array; t: number; z: Float32Array; d: Float32Array; r: Float32Array; /** False where this tilt does not reach. */ seen: boolean; dual: boolean }
interface Patch { x0: number; y0: number; s: number; az: number; /** Distance of each pixel from the radar. */ S: Float64Array; planes: Plane[] }
const twin = (s: Sampler | undefined, l: Layer) => s?.layers.find((q) => Math.abs(q.el - l.el) < 0.12);

function soften(a: Float32Array): Float32Array {
  const o = new Float32Array(N * N).fill(NaN);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let s = 0, c = 0;
    for (let j = Math.max(0, y - 1); j <= Math.min(N - 1, y + 1); j++) for (let i = Math.max(0, x - 1); i <= Math.min(N - 1, x + 1); i++) { const v = a[j * N + i]; if (v === v) { s += v; c++; } }
    if (c >= 5) o[y * N + x] = s / c;
  }
  return o;
}
function patchOf(q: SignatureInput, c: CellScan): Patch {
  const { s, az } = rangeAz(q.v.site.lat, q.v.site.lon, c.lat, c.lon), x0 = s * Math.sin(az * D2R), y0 = s * Math.cos(az * D2R);
  const S = new Float64Array(N * N), A = new Float64Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const e = x0 + x - R, n = y0 + R - y; S[y * N + x] = Math.hypot(e, n); A[y * N + x] = (Math.atan2(e, n) / D2R + 360) % 360; }
  const take = (m: Sampler, l: Layer) => { const o = new Float32Array(N * N); for (let i = 0; i < o.length; i++) o[i] = S[i] < 2 ? NaN : m.at(l, S[i], A[i]); return soften(o); };
  const none = new Float32Array(N * N).fill(NaN);
  return { x0, y0, s, az, S, planes: q.ref.layers.map((l) => {
    const d = twin(q.zdr, l), r = twin(q.rho, l), h = beamHeight(slantRange(s, l.el), l.el), g = (l.far ?? l).g, dual = !!d && !!r;
    return { h, H: Float32Array.from(S, (x) => beamHeight(slantRange(x, l.el), l.el)), t: l.t, z: take(q.ref, l), d: dual ? take(q.zdr!, d!) : none, r: dual ? take(q.rho!, r!) : none, seen: slantRange(s + R, l.el) < g.first + g.gates * g.spacing, dual };
  }) };
}
/** Groups of touching pixels, diagonals included. */
function groups(on: (i: number) => boolean): number[][] {
  const done = new Uint8Array(N * N), out: number[][] = [];
  for (let i = 0; i < N * N; i++) {
    if (done[i] || !on(i)) continue;
    const g = [i]; done[i] = 1;
    for (let k = 0; k < g.length; k++) { const x = g[k] % N, y = (g[k] - x) / N; for (const [a, b] of DIRS) { const u = x + a, w = y + b, j = w * N + u; if (u >= 0 && w >= 0 && u < N && w < N && !done[j] && on(j)) { done[j] = 1; g.push(j); } } }
    out.push(g);
  }
  return out;
}
/** East and north of the storm in km. */
const east = (i: number) => (i % N) - R, north = (i: number) => R - Math.floor(i / N);
const centre = (g: number[]) => ({ x: avg(g.map(east)), y: avg(g.map(north)) });
const place = (q: SignatureInput, p: Patch, x: number, y: number) => destination(q.v.site.lat, q.v.site.lon, Math.hypot(p.x0 + x, p.y0 + y), Math.atan2(p.x0 + x, p.y0 + y) / D2R);

type Hit = Omit<Signature, 'cell'>;
/** Large drops held above the freezing level by a strong updraft. */
function column(q: SignatureInput, p: Patch): Hit | null {
  const { h0 } = q.env, ps = p.planes.filter((l) => l.dual && l.seen);
  if (!q.levelsKnown || h0 < 1.5 || ps.length < 3) return null;
  // Snow and ice around the updraft should be near zero. If not, the radar's ZDR is off or this is not the freezing level
  const calm: number[] = [];
  for (const l of ps) for (let i = 0; i < N * N; i++) if (l.H[i] > h0 + 0.8 && l.H[i] < h0 + 5 && l.z[i] > 20 && l.z[i] < 40 && l.r[i] > 0.96 && l.d[i] === l.d[i]) calm.push(l.d[i]);
  const bg = calm.length >= 30 ? median(calm) : 0;
  if (bg > 0.8) return null;
  const need = Math.max(1, bg + 1), top = new Float32Array(N * N), peak = new Float32Array(N * N), when = new Float64Array(N * N);
  for (let i = 0; i < N * N; i++) {
    if (p.S[i] < 15 || p.S[i] > 110 || Math.hypot(east(i), north(i)) > 18) continue;
    let k = ps.length - 1; while (k >= 0 && ps[k].H[i] > h0) k--;
    if (k < 0 || ps[k].H[i] < h0 - 1.6) continue;
    // Climb from just below the freezing level for as long as big drops go on, never across a gap between tilts too wide to vouch for
    let aloft = 0;
    for (let last = ps[k].H[i]; k < ps.length; k++) {
      const l = ps[k], h = l.H[i]; if (h - last > 1.7 || h > h0 + 5 || !(l.d[i] >= need && l.r[i] >= 0.85 && l.z[i] >= 30)) break;
      last = h; if (h <= h0) continue;
      if (!aloft++) when[i] = l.t; top[i] = h - h0; peak[i] = Math.max(peak[i], l.d[i]);
    }
    if (aloft < 2) top[i] = 0;
  }
  let best: Hit | null = null;
  for (const g of groups((i) => top[i] >= 1)) {
    if (g.length < 4 || g.length > 120) continue;
    const depth = median(g.map((i) => top[i])), zdr = Math.max(...g.map((i) => peak[i])), strength = 0.5 + 0.2 * up(depth, 1, 2.5) + 0.15 * up(g.length, 4, 16) + 0.15 * up(zdr, 1.5, 3);
    if (best && best.strength >= strength) continue;
    const c = centre(g), [lat, lon] = place(q, p, c.x, c.y);
    best = { kind: 'ZDR_COLUMN', lat, lon, strength, t: when[g[0]], m: { depth, top: h0 + depth, freezing: h0, zdr, need, area: g.length } };
  }
  return best;
}

/** Large drops sorted out along the inflow edge of a storm, close to the ground. */
function arc(q: SignatureInput, p: Patch): Hit | null {
  const { h0, u, v } = q.env, wind = Math.hypot(u, v), l = p.planes.find((x) => x.dual);
  if (!q.levelsKnown || !l || !l.seen || wind < 5 || p.s < 12 || p.s > 90 || l.h > 1.5 || l.h > h0 - 1) return null;
  const core: number[] = []; for (let i = 0; i < N * N; i++) if (l.z[i] >= 48 && Math.hypot(east(i), north(i)) < 15) core.push(i);
  if (core.length < 6) return null;
  const mid = centre(core), next = p.planes[p.planes.indexOf(l) + 1], check = next?.dual && next.h < 3 && next.h < h0 - 0.5 ? next : null;
  let best: Hit | null = null;
  for (const g of groups((i) => l.d[i] >= 3.3 && l.r[i] >= 0.9 && l.z[i] >= 22 && l.z[i] <= 52)) {
    if (g.length < 12) continue;
    const c = centre(g); let xx = 0, yy = 0, xy = 0;
    for (const i of g) { const x = east(i) - c.x, y = north(i) - c.y; xx += x * x; yy += y * y; xy += x * y; }
    const th = Math.atan2(2 * xy, xx - yy) / 2, ax = Math.cos(th), ay = Math.sin(th), along = g.map((i) => (east(i) - c.x) * ax + (north(i) - c.y) * ay), lo = Math.min(...along), length = Math.max(...along) - lo + 1, width = g.length / length;
    if (length < 10 || width > 7 || length / width < 2) continue;
    // Right of the way the storm-steering wind blows, where a northern-hemisphere supercell draws in air
    if ((u * (c.y - mid.y) - v * (c.x - mid.x)) / wind > -1) continue;
    // On the edge: strong echo on one side, little or none on the other
    let edge = 0;
    for (const i of g) {
      let bd = 11, bx = 0, by = 0;
      for (const j of core) { const dx = east(j) - east(i), dy = north(j) - north(i), d = Math.hypot(dx, dy); if (d < bd) { bd = d; bx = dx / d; by = dy / d; } }
      if (bd > 10 || !bd) continue;
      for (let k = 1; k <= 8; k++) { const x = Math.round(east(i) - bx * k) + R, y = R - Math.round(north(i) - by * k); if (x < 0 || y < 0 || x >= N || y >= N) break; if (!(l.z[y * N + x] >= 25)) { edge++; break; } }
    }
    if (edge < g.length * 0.6) continue;
    const mine = new Set(g), rest: number[] = []; for (let i = 0; i < N * N; i++) if (!mine.has(i) && l.z[i] >= 35 && l.d[i] === l.d[i]) rest.push(l.d[i]);
    const zdr = avg(g.map((i) => l.d[i])), rain = median(rest);
    if (!(zdr - rain >= 1)) continue; // high everywhere: a calibration error, or big drops all over
    if (check && g.filter((i) => check.d[i] >= 2).length < g.length * 0.5) continue;
    const strength = (check ? 0.5 : 0.45) + 0.2 * up(length, 10, 20) + 0.15 * up(zdr, 3.5, 4.5) + 0.15 * up(zdr - rain, 1, 2.5);
    if (strength < 0.5 || (best && best.strength >= strength)) continue;
    // The middle of the arc in steps along its long axis
    const path: [number, number][] = [];
    for (let a = lo - 0.5; a < lo + length - 1; a += 3) { const b = g.filter((_, k) => along[k] >= a && along[k] < a + 3); if (b.length) { const w = centre(b); path.push(place(q, p, w.x, w.y)); } }
    const [lat, lon] = place(q, p, c.x, c.y);
    best = { kind: 'ZDR_ARC', lat, lon, strength, t: l.t, path, m: { zdr, rain, length, width, height: avg(g.map((i) => l.H[i])) } };
  }
  return best;
}

/** False echo behind large hail: the beam bounces from hail to ground to hail and comes back late. */
function spike(q: SignatureInput, p: Patch): Hit | null {
  if (!q.rho || p.s < 15 || p.s > 150) return null;
  interface Ray { az: number; from: number; to: number; z: number; rho: number }
  interface Find { az: number; wide: number; from: number; to: number; z: number; rho: number; k: number; h: number; t: number }
  const STEP = 0.5, finds: Find[] = [], ls = q.ref.layers, span = Math.min(40, 14 / p.s / D2R);
  ls.forEach((l, k) => {
    const rl = twin(q.rho, l); if (!rl || beamHeight(slantRange(p.s, l.el), l.el) < 1.5) return;
    const da = l.n > 540 ? 0.5 : 1, false_ = (s: number, az: number) => { const z = q.ref.at(l, s, az); return z > -10 && z < 30 && q.rho!.at(rl, s, az) < 0.8; };
    const ray = (az: number): Ray | null => {
      let run = 0, from = 0, z = 0;
      for (let s = Math.max(3, p.s - 14); s < p.s + 14; s += STEP) { const v = q.ref.at(l, s, az); if (v >= 60) { z = Math.max(z, v); if (++run >= 3) from = s; } else run = 0; }
      if (!from) return null;
      let s = from; while (s < from + 10 && !false_(s, az)) s += STEP;
      const a = s, rho: number[] = []; let miss = 0;
      for (; s < from + 45 && miss < 3; s += STEP) if (false_(s, az)) { miss = 0; rho.push(q.rho!.at(rl, s, az)); } else miss++;
      const to = s - miss * STEP; return to - a >= 5 && rho.length * STEP >= (to - a) * 0.85 && avg(rho) < 0.7 ? { az, from, to, z, rho: avg(rho) } : null;
    };
    let run: Ray[] = [];
    const end = () => {
      const r = run; run = []; if (r.length * da < 1.5 || r.length * da > 15 || r.length < 2) return;
      const from = avg(r.map((x) => x.from)), to = median(r.map((x) => x.to)), a0 = r[0].az, a1 = r[r.length - 1].az;
      // Beside the spike the same ranges must look different, or this is just insects or noise around the storm
      const side = (az: number, dir: number) => { let n = 0, bad = 0; for (let a = 2; a <= 5; a++) for (let s = to - 5; s <= to; s += STEP) { n++; if (false_(s, (az + dir * a + 360) % 360)) bad++; } return bad / n; };
      const left = side(a0, -1), right = side(a1, 1); if (left > 0.5 || right > 0.5 || left + right > 0.6) return;
      const m = (from + to) / 2; finds.push({ az: a0 + (a1 - a0) / 2, wide: r.length * da, from, to, z: Math.max(...r.map((x) => x.z)), rho: avg(r.map((x) => x.rho)), k, h: beamHeight(slantRange(m, l.el), l.el), t: l.t });
    };
    for (let a = -span; a <= span; a += da) { const r = ray((p.az + a + 360) % 360); if (r) run.push({ ...r, az: p.az + a }); else end(); }
    end();
  });
  let best: Find[] = [];
  for (const f of finds) { const chain = [f]; for (;;) { const e = chain[chain.length - 1], n = finds.find((x) => x.k === e.k + 1 && Math.abs(x.az - e.az) < 4 && Math.abs(x.from - e.from) < 8); if (!n) break; chain.push(n); } if (chain.length > best.length) best = chain; }
  if (best.length < 2) return null; // one tilt alone could be anything
  const b = best.reduce((a, x) => (x.to - x.from > a.to - a.from ? x : a)), length = b.to - b.from, dbz = Math.max(...best.map((x) => x.z)), at = (s: number) => destination(q.v.site.lat, q.v.site.lon, s, b.az);
  const [lat, lon] = at((b.from + b.to) / 2);
  return { kind: 'TBSS', lat, lon, t: b.t, path: [at(b.from), at(b.to)], strength: 0.5 + 0.2 * up(best.length, 2, 5) + 0.15 * up(length, 5, 15) + 0.15 * up(dbz, 60, 68), m: { length, dbz, cc: avg(best.map((x) => x.rho)), tilts: best.length, height: b.h } };
}

/** A pocket of weak echo inside a storm with strong echo all around and above: the updraft is too fast for rain to form. */
function vault(q: SignatureInput, p: Patch): Hit | null {
  const ps = p.planes.filter((l) => l.seen), fill = ps.map((l) => l.z.map((z) => (z === z ? z : -10)));
  interface Hole { k: number; h: number; g: number[]; x: number; y: number; low: number; rim: number }
  const holes: Hole[] = [];
  ps.forEach((l, k) => {
    const z = fill[k], rim = new Float32Array(N * N), roof = new Uint8Array(N * N);
    for (let y = 7; y < N - 7; y++) for (let x = 7; x < N - 7; x++) {
      const i = y * N + x, h = l.H[i]; if (h < 2.5 || h > 10 || p.S[i] < 20 || p.S[i] > 100 || z[i] > 40 || Math.hypot(east(i), north(i)) > 16) continue;
      let least = 99; for (const [a, b] of DIRS) { let m = -99; const far = a && b ? 5 : 7; for (let d = 1; d <= far; d++) m = Math.max(m, z[(y + b * d) * N + x + a * d]); least = Math.min(least, m); if (least < 40) break; }
      if (least < 40 || least - z[i] < 10) continue;
      let cap = -99; for (let j = k + 1; j < ps.length; j++) if (ps[j].H[i] > h + 0.5 && ps[j].H[i] < h + 6) cap = Math.max(cap, fill[j][i]);
      rim[i] = least; roof[i] = +(cap >= 45);
    }
    for (const g of groups((i) => rim[i] > 0)) if (g.length >= 3 && g.length <= 80 && g.filter((i) => roof[i]).length >= g.length * 0.6) { // strong echo right above it, not just the wall beside it
      const c = centre(g), deep = g.reduce((a, i) => (rim[i] - z[i] > rim[a] - z[a] ? i : a)); holes.push({ k, h: avg(g.map((i) => l.H[i])), g, ...c, low: z[deep], rim: rim[deep] }); }
  });
  let best: Hole[] = [];
  for (const f of holes) { const chain = [f]; for (;;) { const e = chain[chain.length - 1], n = holes.find((x) => x.k === e.k + 1 && Math.hypot(x.x - e.x, x.y - e.y) < 3.5); if (!n) break; chain.push(n); } if (chain.length > best.length) best = chain; }
  if (best.length < 2) return null;
  const bottom = best[0].h, top = best[best.length - 1].h; if (top - bottom < 0.8) return null;
  const b = best.reduce((a, x) => (x.rim - x.low > a.rim - a.low ? x : a)), depth = b.rim - b.low, [lat, lon] = place(q, p, b.x, b.y);
  return { kind: 'BWER', lat, lon, t: ps[b.k].t, strength: 0.5 + 0.2 * up(best.length, 2, 5) + 0.2 * up(depth, 10, 25) + 0.1 * up(b.rim, 40, 50), m: { inside: b.low, rim: b.rim, bottom, top, area: Math.max(...best.map((x) => x.g.length)), tilts: best.length } };
}

/** Signatures near the given storms, strongest first. Empty when nothing passes, or when the scan cannot support the tests: see `cannotCheck`. */
export function findSignatures(q: SignatureInput): Signature[] {
  const all: Signature[] = [], tilts = q.ref.layers.length;
  if (tilts < 3) return all;
  let looked = 0;
  q.cells.forEach((c, cell) => {
    if (c.dbz < 50 || looked >= 20) return;
    if (rangeAz(q.v.site.lat, q.v.site.lon, c.lat, c.lon).s > 150) return;
    looked++;
    const p = patchOf(q, c);
    for (const h of [arc(q, p), column(q, p), spike(q, p), vault(q, p)]) if (h) all.push({ ...h, cell });
  });
  all.sort((a, b) => b.strength - a.strength);
  // Neighbouring storms share ground, so the same thing can turn up twice
  return all.filter((a, i) => !all.slice(0, i).some((b) => b.kind === a.kind && rangeAz(a.lat, a.lon, b.lat, b.lon).s < 12));
}
/** Which signatures this scan cannot show at all, and why, in words for people. Keeps "none found" apart from "could not look". */
export function cannotCheck(q: Pick<SignatureInput, 'levelsKnown' | 'ref' | 'zdr' | 'rho'>): string[] {
  if (q.ref.layers.length < 3) return ['This scan has too few tilts to look for storm signatures.'];
  if (!q.zdr?.layers.length || !q.rho?.layers.length) return ['This scan has no dual-polarization data, so only weak echo regions can be checked.'];
  return q.levelsKnown ? [] : ['The freezing level is not known, so ZDR arcs and columns are not checked.'];
}

const NAMES: Record<SignatureKind, string> = { ZDR_ARC: 'ZDR arc', ZDR_COLUMN: 'ZDR column', TBSS: 'Hail spike', BWER: 'Weak echo vault' };
/** Title and two short texts for newcomers: what it is, and what was measured here. */
export function signatureText(s: Pick<Signature, 'kind' | 'm'>, imperial: boolean): { title: string; what: string; why: string } {
  const { m } = s, dist = (x: number) => (imperial ? `${Math.round(x / 1.609344)} mi` : `${Math.round(x)} km`), high = (x: number) => (imperial ? `${(Math.round(x * 32.8084) * 100).toLocaleString('en-US')} ft` : `${x.toFixed(1)} km`);
  const title = NAMES[s.kind];
  switch (s.kind) {
    case 'ZDR_ARC': return { title, what: 'A band of big drops along the edge where the storm draws in air. Winds that change with height sort the drops this way, which is common in rotating storms.', why: `Flagged because ZDR averages ${m.zdr.toFixed(1)} dB along ${dist(m.length)} of the storm edge, against ${m.rain.toFixed(1)} dB in the rest of its rain.` };
    case 'ZDR_COLUMN': return { title, what: 'Raindrops carried above the freezing level by a strong updraft. A taller column usually means a stronger updraft.', why: `Flagged because ZDR of ${m.need.toFixed(1)} dB or more goes on without a break to ${high(m.depth)} above the freezing level.` };
    case 'TBSS': return { title, what: 'A false echo behind the storm, also called a three-body scatter spike. The beam bounces between large hail and the ground, so there is probably large hail in front of it, though not always at the ground.', why: `Flagged because weak, jumbled echo stretches ${dist(m.length)} straight behind a ${Math.round(m.dbz)} dBZ core on ${m.tilts} tilts in a row.` };
    case 'BWER': return { title, what: 'A pocket of weak echo inside the storm, also called a bounded weak echo region. The updraft there is so fast that rain has no time to form.', why: `Flagged because echo drops ${Math.round(m.rim - m.inside)} dBZ below its surroundings on ${m.tilts} tilts in a row, with strong echo above.` };
  }
}
