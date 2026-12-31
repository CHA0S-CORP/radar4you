/**
 * What a passenger wants to know about the storms around them. Pure: no app state, no clock, no requests.
 * Everything here is straight-line geometry. It knows nothing about roads and never says where to go.
 */
import { bySeverity, contains, hazardsAt, inEffect, type Hazard } from './data/hazards';
import { awayFrom } from './data/warningView';
import { fromXY, toXY, type UV } from './alerts/eta';
import { DEBRIS_NEAR, HAIL, SPIN, type LL } from './alerts/outlook';
import { PASS, passOf, type Pass } from './alerts/storms';
import type { XY } from './alerts/raster';
import { D2R, rangeAz } from './radar/geo';
import type { CellScan } from './radar/types';

const MIN = 60000;
/** Minutes. `radarOld`: say so loudly. `radarStale`: no forecasts from it. `radarGone`: no storms from it at all. The same for the position of the person. */
export const CHASE = { radarOld: 8, radarStale: 15, radarGone: 30, hereOld: 2, hereLost: 10, range: 200, show: 3, edge: 16 };

export interface ChaseStorm extends CellScan { id: string; u?: number; v?: number; /** Scans it has been followed. */ seen: number }
export interface ChaseInput {
  now: number; me: LL | null; gps: { acc: number; heading: number | null; speed: number | null; t: number } | null;
  /** The newest scan with storms worked out, whatever is on screen. */
  scan: { time: number; storms: ChaseStorm[] } | null;
  picked: string | null; hazards: Hazard[]; /** The warning list is complete and recent. */ sure: boolean;
  /** The clock of the device is behind the scans, so no age or wait can be worked out. */
  slow: boolean;
}
/** How storm and person come closest if both keep a straight line. */
export interface Closest {
  /** 'later' is beyond the horizon, 'still' hardly changes, 'unsure' has no steady motion yet, 'old' rests on data too old to look ahead. */
  how: 'passing' | 'away' | 'here' | 'later' | 'still' | 'unsure' | 'old';
  /** Minutes from now: early, middle, late. */
  eta?: [number, number, number];
  /** km between the person and the middle of the storm then: least, middle, most. */
  gap?: [number, number, number];
}
export interface StormView {
  id: string; picked: boolean; /** km and degrees from the person to its middle, moved on to now unless `last`. */ dist: number; az: number;
  /** Where it is relative to the way the person is moving. */ side?: 'ahead' | 'right' | 'behind' | 'left';
  /** Where it was last seen, because the data is too old to move it on. */ last: boolean; /** Minutes since the beam passed it. */ age: number;
  /** Degrees it moves toward, and m/s. */ motion?: { toward: number; speed: number }; stay: Closest; /** Only while the person is moving. */ going?: Closest; core: Pass['how'];
  hail: number | null; rotation: { dist: number; az: number; vrot: number } | null; debris: boolean;
}
export interface ChaseView {
  here: 'none' | 'ok' | 'old' | 'lost'; /** Minutes since the position was measured. */ hereAge: number; /** How far off the position may be, km. */ slack: number;
  radar: 'none' | 'ok' | 'old' | 'stale' | 'gone' | 'unknown'; radarAge: number;
  storms: StormView[]; /** Storms in range that are not listed. */ more: number;
  warnings: Hazard[]; /** False means nothing can be said about warnings, never that there are none. */ sure: boolean;
  /** The nearest warning that does not cover the person, when its edge is close. */
  edge: { h: Hazard; dist: number } | null;
  /** Warnings on the list over the person that this device's clock says have ended or not begun. The clock may be wrong, so they are never left out. */ doubt: Hazard[];
  /** Warnings on the list without an outline, so nobody can say whom they cover. */ loose: number;
}
/** Not a warning of immediate danger. */
export const isMinor = (h: Pick<Hazard, 'kind'>) => h.kind === 'watch' || h.kind === 'river' || h.kind === 'other';

const level = <T>(age: number, steps: [number, T][], or: T): T => steps.find(([m]) => age > m)?.[1] ?? or;
const azOf = ([x, y]: XY) => (Math.atan2(x, y) / D2R + 360) % 360;
/** `rel` is the storm seen from the person in km, `v` its movement relative to them in m/s. */
export function closest(rel: XY, v: UV, seen: number, slack = 0): Closest {
  const sp = Math.hypot(v.u, v.v); if (seen < PASS.seen) return { how: 'unsure' }; if (sp < PASS.slow) return { how: 'still' };
  const ahead = -(rel[0] * v.u + rel[1] * v.v) / sp; if (ahead <= 0) return { how: 'away' };
  const mid = (ahead * 1000) / sp / 60; if (mid > PASS.horizon) return { how: 'later' };
  // The same spread the arrival times use, plus how far off the person's own position may be
  const miss = Math.abs(rel[0] * v.v - rel[1] * v.u) / sp, w = PASS.base + ahead * PASS.cross + slack, t = 2 + mid * PASS.along + (slack * 1000) / sp / 60;
  return { how: 'passing', eta: [Math.max(0, mid - t), mid, mid + t], gap: [Math.max(0, miss - w), miss, miss + w] };
}

export function chase(i: ChaseInput): ChaseView {
  const { now, me, gps, scan, slow } = i, hereAge = gps ? Math.max(0, (now - gps.t) / MIN) : Infinity, radarAge = scan ? Math.max(0, (now - scan.time) / MIN) : Infinity;
  const here: ChaseView['here'] = !me ? 'none' : level(hereAge, [[CHASE.hereLost, 'lost'], [CHASE.hereOld, 'old']] as [number, ChaseView['here']][], 'ok');
  const radar: ChaseView['radar'] = !scan ? 'none' : slow ? 'unknown' : level(radarAge, [[CHASE.radarGone, 'gone'], [CHASE.radarStale, 'stale'], [CHASE.radarOld, 'old']] as [number, ChaseView['radar']][], 'ok');
  // Someone who was moving when last heard from has gone on moving
  const slack = gps && me ? (Math.max(0, gps.acc) + ((gps.speed ?? 0) > 1 && hereAge > 0.5 ? gps.speed! * hereAge * 60 : 0)) / 1000 : 0;
  const out: ChaseView = { here, hereAge, slack, radar, radarAge, storms: [], more: 0, warnings: [], sure: i.sure, edge: null, doubt: [], loose: 0 }; if (!me) return out;
  if (i.sure) {
    const real = i.hazards.filter((h) => !isMinor(h)); out.loose = real.filter((h) => !h.rings.length).length;
    out.doubt = real.filter((h) => !inEffect(h, now) && h.rings.length && (contains(h.rings, ...me) || awayFrom(h.rings, ...me) <= slack)).sort(bySeverity);
    out.warnings = hazardsAt(i.hazards, now, ...me); const on = new Set(out.warnings.map((h) => h.id));
    // Where the position is too rough to tell, the most dangerous one counts. Otherwise the nearest
    for (const h of real) if (h.rings.length && !on.has(h.id) && inEffect(h, now)) { const dist = awayFrom(h.rings, ...me); if (dist <= CHASE.edge + slack && (!out.edge || (dist <= slack && out.edge.dist <= slack ? bySeverity(h, out.edge.h) < 0 : dist < out.edge.dist))) out.edge = { h, dist }; }
  }
  if (!scan || radar === 'gone') return out;
  const last = radar === 'stale' || radar === 'unknown', from = { lat: me[0], lon: me[1] }, heading = gps && hereAge < 1 && (gps.speed ?? 0) > 3 ? gps.heading : null, my: UV | null = heading === null ? null : { u: gps!.speed! * Math.sin(heading * D2R), v: gps!.speed! * Math.cos(heading * D2R) };
  const all = scan.storms.filter((c) => Number.isFinite(c.lat) && Number.isFinite(c.lon)).map((c): StormView => {
    const uv = c.u !== undefined && c.v !== undefined && Number.isFinite(c.u + c.v) ? { u: c.u, v: c.v } : undefined, t = c.t ?? scan.time, spun = c.rot > 0.7 && c.vrot >= SPIN;
    const moved = (lat: number, lon: number, at: number): XY => { const p = toXY(from, lat, lon), d = last || !uv ? 0 : (now - at) / 1e6; return [p[0] + (uv?.u ?? 0) * d, p[1] + (uv?.v ?? 0) * d]; };
    const at = moved(c.lat, c.lon, t), dist = Math.hypot(...at), az = azOf(at), spin = spun ? moved(c.rotLat, c.rotLon, c.rotT ?? t) : null, old = last || here === 'lost';
    const core = old ? 'unsure' : passOf({ ...c, uv, t, at: toXY(from, c.lat, c.lon) }, [0, 0], now).how, look = (v: UV): Closest => (core === 'here' ? { how: 'here' } : old ? { how: 'old' } : !uv ? { how: 'unsure' } : closest(at, v, c.seen, slack));
    const turn = heading === null ? 0 : (az - heading + 540) % 360 - 180;
    return { id: c.id, picked: !!c.id && c.id === i.picked, dist, az, last, age: slow ? NaN : Math.max(0, (now - t) / MIN), core, ...(heading !== null && { side: Math.abs(turn) <= 45 ? 'ahead' as const : Math.abs(turn) >= 135 ? 'behind' as const : turn > 0 ? 'right' as const : 'left' as const }),
      ...(uv && { motion: { toward: azOf([uv.u, uv.v]), speed: Math.hypot(uv.u, uv.v) } }), stay: look(uv ?? { u: 0, v: 0 }), ...(my && uv && !old && core !== 'here' && { going: look({ u: uv.u - my.u, v: uv.v - my.v }) }),
      hail: c.mehs >= HAIL ? c.mehs : null, rotation: spin && { dist: Math.hypot(...spin), az: azOf(spin), vrot: c.vrot }, debris: c.debris };
  }).filter((s) => s.picked || s.dist <= CHASE.range).sort((a, b) => a.dist - b.dist);
  // The chosen storm, then the nearest. One with rotation close by is never left off the list
  const risky = (s: StormView) => (s.rotation || s.debris) && Math.min(s.dist, s.rotation?.dist ?? Infinity) < DEBRIS_NEAR, near = all.filter((s) => !s.picked), pick = all.filter((s) => s.picked), first = near.slice(0, CHASE.show - pick.length);
  out.storms = [...pick, ...near.filter((s) => first.includes(s) || risky(s))]; out.more = all.length - out.storms.length; return out;
}
/** Where a storm is now, for a map. */
export const spotOf = (me: LL, s: Pick<StormView, 'dist' | 'az'>): LL => fromXY({ lat: me[0], lon: me[1] }, s.dist * Math.sin(s.az * D2R), s.dist * Math.cos(s.az * D2R)) as LL;
export const farFrom = (me: LL, site: { lat: number; lon: number }) => rangeAz(site.lat, site.lon, ...me).s;

/* ---------- words ---------- */
/** An honest span of distance. Never finer than whole miles, and in fives beyond ten. */
export function gapText([lo, , hi]: [number, number, number], mi: boolean): string {
  const k = mi ? 1 / 1.609344 : 1, step = (n: number, up: boolean) => { const s = n > 10 ? 5 : 1; return (up ? Math.ceil(n / s - 1e-9) : Math.floor(n / s + 1e-9)) * s; }, a = step(lo * k, false), b = Math.max(1, step(hi * k, true)), u = mi ? (b === 1 ? 'mile' : 'miles') : 'km';
  return a < 1 ? `within ${b} ${u}` : `${a} to ${Math.max(b, a + 1)} ${u} away`;
}
export const ageText = (min: number) => (!Number.isFinite(min) ? 'age unknown' : min < 1 ? 'under 1 min old' : min < 90 ? `${Math.floor(min)} min old` : `${Math.floor(min / 60)} hr old`);
