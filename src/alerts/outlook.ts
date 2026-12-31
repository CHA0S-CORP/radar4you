/** Everything known about one watched place at one moment. Pure: the watcher gathers the data. */
import { hazardsAt, type Hazard } from '../data/hazards';
import { rangeAz } from '../radar/geo';
import { rainAt, toXY, type Rain, type Tracked } from './eta';
import type { Raster } from './raster';
import { crossing, lightningAt, passOf, windAt, type Gust, type Hit, type Lightning, type Pass, type Storm, type Zap } from './storms';

export type LL = [lat: number, lon: number];
export interface Place { key: string; name: string; at: LL; me: boolean }
export interface Spin { id: string; dist: number; az: number; vrot: number; debris: boolean }
export interface Outlook {
  place: Place; t: number; /** Time of the newest low-tilt scan used. */ scan?: number;
  /** Why radar alerts are off for this place, in plain words. Warnings may still be on. */ blind?: string;
  rain?: Rain; hail?: Hit | null; wind?: Gust | null; spins: Spin[]; passes: (Pass & { storm: Storm })[]; /** Null when the satellite data did not arrive. */ light: Lightning | null;
  warnings: Hazard[]; /** False when the warning list is missing or old, which must never read as "no warnings". */ sure: boolean;
}
export interface Scene { rasters: Raster[]; hail?: Raster; speed?: { v: Raster; el: number }; storms: Storm[]; site: { lat: number; lon: number }; blind: (at: LL) => string | undefined }
/** Beyond this the lowest beam is about 2 miles up, too high to say what reaches the ground. */
export const COVERS = 180, SPIN = 15, SPIN_NEAR = 16, DEBRIS_NEAR = 40, HAIL = 19;

export function outlook(place: Place, now: number, scene: Scene | null, why: string | undefined, zaps: Zap[] | null, hazards: Hazard[], sure: boolean): Outlook {
  const [lat, lon] = place.at, warnings = sure ? hazardsAt(hazards, now, lat, lon) : [], light = zaps ? lightningAt(zaps.map((z) => ({ d: rangeAz(lat, lon, z.lat, z.lon).s, t: z.t })), now) : null;
  const base: Outlook = { place, t: now, spins: [], passes: [], light, warnings, sure }, blind = scene ? scene.blind(place.at) : why ?? 'Waiting for the first scans.';
  if (!scene || blind) return { ...base, blind };
  const rs = scene.rasters, R = rs[rs.length - 1], at = toXY(scene.site, lat, lon);
  const followed = scene.storms.filter((s) => s.uv).map((s): Tracked => { const d = (R.t - s.t) / 1e6; return { at: [s.at[0] + s.uv!.u * d, s.at[1] + s.uv!.v * d], uv: s.uv!, seen: s.seen }; });
  const rain = rainAt(rs, at, now, followed), passes = scene.storms.filter((s) => now - s.t < 18 * 60000).map((s) => ({ ...passOf(s, at, now), storm: s })).filter((p) => p.how !== 'miss').sort((a, b) => (a.eta?.[1] ?? 99) - (b.eta?.[1] ?? 99) || a.dist - b.dist);
  const spins = scene.storms.filter((s) => s.spin && s.vrot >= SPIN && now - s.t < 15 * 60000).map((s): Spin => { const d = (now - (s.spinT ?? s.t)) / 1e6, x = s.spin![0] + (s.uv?.u ?? 0) * d - at[0], y = s.spin![1] + (s.uv?.v ?? 0) * d - at[1]; return { id: s.id, dist: Math.hypot(x, y), az: ((Math.atan2(x, y) * 180) / Math.PI + 360) % 360, vrot: s.vrot, debris: s.debris }; }).filter((s) => s.dist < DEBRIS_NEAR).sort((a, b) => a.dist - b.dist);
  return { ...base, scan: R.t, rain, passes, spins, hail: crossing(scene.hail, at, rain.motion, now, HAIL), wind: scene.speed ? windAt(scene.speed.v, R, scene.speed.el, at, rain.motion, now) : null };
}
