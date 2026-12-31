/**
 * What is coming to one place, in words an agent can pass on. Every arrival time is the app's own, from src/alerts, so the two
 * never disagree. Times are ranges, and where there is no answer the reason is given: silence would read as "nothing is coming".
 */
import { toXY, type Rain } from '../alerts/eta';
import { HAIL, outlook, type Outlook, type Scene } from '../alerts/outlook';
import { PASS, passOf, WIND, type Pass } from '../alerts/storms';
import { scene } from '../alerts/watch';
import { span } from '../alerts/words';
import { destination } from '../radar/geo';
import type { Cell, LL, useApp } from '../state';
import { compass, distance, iso, round } from './args';

type S = ReturnType<typeof useApp.getState>;
const MIN = 60000, IN = 25.4, KT = 1.943844, OLD = 15 * MIN;
const range = (now: number, eta: [number, number, number]) => ({ inMinutes: span(eta), earliest: iso(now + eta[0] * MIN), latest: iso(now + eta[2] * MIN) });

const WHY: Record<string, string> = {
  'no scans': 'No recent scans are loaded.', old: 'The newest scan is over 15 minutes old.', far: 'This place is too far from the radar.', few: 'It takes scans about 6 to 20 minutes apart to measure movement, and they have not loaded yet.',
  motion: 'The movement of the rain could not be measured.', fading: 'The rain heading here is fading and may not arrive.',
};
function rainOf(r: Rain, now: number) {
  const why = r.why && (WHY[r.why] ?? r.why);
  if (r.state === 'raining') return { state: 'raining now', ...(r.end && { ends: r.end.more ? 'not within the hour' : `in about ${r.end.from} to ${Math.max(r.end.to, r.end.from + 5)} min` }), ...(why && { note: why }) };
  if (r.state === 'none') return { state: 'none seen heading here within the hour' };
  if (r.state === 'unsure') return { state: 'not known', reason: why ?? 'No time can be given.' };
  return { state: r.state === 'coming' ? 'likely' : 'possible', ...(r.eta && range(now, r.eta)), chancePct: round(r.p * 100), peakDbz: round(r.peak) };
}
const HOW: Record<Pass['how'], string> = { here: 'over the place now', over: 'core expected to cross the place', near: 'expected to pass close by', unsure: 'not known', miss: `not expected here within ${PASS.horizon} minutes` };
export function passView(p: Pass, now: number) {
  return { outcome: HOW[p.how], ...(p.how === 'unsure' && { reason: `It has been followed for fewer than ${PASS.seen} scans, or has no steady movement yet.` }), ...(p.eta && p.how !== 'here' && range(now, p.eta)), distance: distance(p.dist), ...((p.how === 'over' || p.how === 'near') && { closest: distance(p.miss) }) };
}
const ROTATION = 'Position now, moved along with its storm since the scan. No arrival time is given, because forecasts of where rotation goes were within 10 km less than half of the time. It can turn or form suddenly: treat any rotation nearby as a threat.';

/** `stormsKnown` is false when no whole scan is recent enough, so an empty list proves nothing. */
export function describe(o: Outlook, sc: Scene | null, stormsKnown: boolean) {
  if (o.blind) return { known: false, reason: o.blind, meaning: 'Radar says nothing about this place. Do not say it is clear.' };
  const now = o.t, moving = !!o.rain?.motion, risky = sc!.storms.some((c) => c.mehs >= HAIL), unknown = { expected: null, reason: '' };
  return {
    known: true, asOf: iso(now), newestLowScan: iso(o.scan), rain: o.rain ? rainOf(o.rain, now) : { state: 'not known' },
    storms: stormsKnown ? { passing: o.passes.map((p) => ({ id: p.storm.id, ...passView(p, now) })), others: `Storms not listed are not expected here within ${PASS.horizon} minutes.` } : { passing: null, reason: 'No recent whole scan has loaded yet, so storms are not known.' },
    hail: o.hail ? { expected: true, ...(o.hail.here ? { now: true } : range(now, o.hail.eta)), chancePct: round(o.hail.p * 100), sizeIn: round(o.hail.peak / IN, 1) }
      : !stormsKnown ? { ...unknown, reason: 'Storms are not known yet.' } : !risky ? { expected: false, note: 'No hail of 19 mm (0.75 in) or more is estimated in any storm in range. Smaller hail is possible.' }
      : !sc!.hail ? { ...unknown, reason: 'Storms with hail are in range, but the hail map was not read. It is only read for storms within 130 km, once a whole scan is in.' } : !moving ? { ...unknown, reason: 'The movement of the storms could not be measured.' } : { expected: false, note: 'No hail of 19 mm (0.75 in) or more is estimated on a path to this place. Smaller hail is possible.' },
    wind: o.wind ? { strong: true, ...range(now, o.wind.eta), alongBeamKt: round(o.wind.speed * KT), note: 'Measured along the radar beam, so the true wind can be stronger.' }
      : sc!.speed && moving ? { strong: false, note: `No wind over ${round(WIND.min * KT)} kt seen heading here. Wind across the beam does not show.` } : { strong: null, reason: 'Not measured. It is only checked near a strong storm, and where the radar beam is within 1.2 km of the ground.' },
    rotation: stormsKnown ? { nearby: o.spins.map((r) => ({ storm: r.id, distance: distance(r.dist), direction: compass(r.az), spinKt: round(r.vrot * KT), possibleDebris: r.debris })), note: ROTATION } : { nearby: null, reason: 'Storms are not known yet.' },
  };
}
/** Hail and wind are always asked for: an alert the person switched off must not read as "none". */
export async function look(s: S, at: LL, now: number) {
  const { scene: sc } = await scene(s, now, [at], { hail: true, wind: true }), known = s.frames.some((f) => f.cells && f.info && now - f.info.time < OLD && f.info.time <= now + MIN);
  // The alerts explain a missing scan for someone watching live. An agent may be asking about the past, so it gets its own words
  const why = s.frames.some((f) => f.state === 'loading' || f.state === 'queued') ? 'Scans near this time are still loading. Try again in a few seconds.' : s.mode === 'live' ? `${s.station} has sent no scan in the last 15 minutes.` : `No scan from ${s.station} in the 15 minutes before the time on screen is loaded.`;
  const o = outlook({ key: 'agent', name: 'Place', at, me: false }, now, sc, why, null, [], false);
  const xy = sc && toXY(sc.site, at[0], at[1]), passes = new Map(sc && xy && !o.blind && known ? sc.storms.map((c) => [c.id, passOf(c, xy, now)] as const) : []);
  return { text: describe(o, sc, known), passes, blind: o.blind };
}

/** Where the middle of a storm is headed, no farther than the app stands behind. */
export function path(c: Cell, scans: number, t: number) {
  const sp = Math.hypot(c.u ?? 0, c.v ?? 0);
  if (c.u === undefined || c.v === undefined || scans < PASS.seen) return { points: null, reason: `It has been followed for ${scans} scan${scans === 1 ? '' : 's'}. A path needs ${PASS.seen}.` };
  if (sp < PASS.slow) return { points: null, reason: 'It is nearly still, so it has no clear direction.' };
  const az = ((Math.atan2(c.u, c.v) * 180) / Math.PI + 360) % 360;
  return { of: 'middle of the storm, not its rotation', points: [15, 30, PASS.horizon].map((m) => { const km = (sp * m * 60) / 1000, p = destination(c.lat, c.lon, km, az); return { time: iso(t + m * MIN), lat: round(p[0], 2), lon: round(p[1], 2), giveOrTakeKm: round(PASS.base + km * PASS.cross) }; }), note: 'Straight line at the current movement. Storms turn, grow and die.' };
}
