import { get as http } from './http';
import { rangeAz } from '../radar/geo';
import type { Env } from '../radar/types';

export interface Level { p: number; h: number; t: number; td: number }
export interface Wind { h: number; p: number; u: number; v: number }
export interface Sounding {
  station: string; valid: number; kind: 'balloon' | 'model'; /** How far from the radar the balloon rose, km. */ away?: number; levels: Level[]; winds: Wind[]; env: Env;
  h0: number; h20: number; cape: number; cin: number; shr6: number; shr1: number; srh1: number; srh3: number;
  right: { u: number; v: number }; left: { u: number; v: number }; mean: { u: number; v: number }; parcel: { p: number; t: number }[];
  /** Wind every 250 m above ground, interpolated between reported levels. */
  hodo: { h: number; u: number; v: number }[];
  /** Ground height, km above sea level. h0 and h20 equal it when the whole column is colder, and are NaN when the profile ends too low to tell. */
  ground: number;
  /** Why this is the model and not a balloon, in plain words. */
  note?: string;
}
/** A temperature level for display. */
export const levelText = (h: number, ground: number, imperial: boolean) => (h !== h ? 'not reached' : h <= ground ? 'at surface' : imperial ? `${(h * 3.281).toFixed(1)} kft` : `${h.toFixed(1)} km`);
/** Balloons farther away than this say little about the air over the radar. */
export const REACH = 400;
export class TooFar extends Error {}
const KT = 0.514444;
let network: Promise<{ id: string; lat: number; lon: number }[]> | undefined;
const sites = () => (network ??= http('https://mesonet.agron.iastate.edu/geojson/network/RAOB.geojson', { timeout: 10000, tries: 2 }).then((r) => r.json()).then((d) =>
  (d.features as GeoJSON.Feature<GeoJSON.Point>[]).filter((f) => f.properties!.online && !String(f.id).startsWith('_')).map((f) => ({ id: String(f.id), lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0] })))
  .catch((e) => { network = undefined; throw e; }));

const es = (t: number) => 6.112 * Math.exp((17.67 * t) / (t + 243.5));
const mix = (p: number, td: number) => (0.622 * es(td)) / (p - es(td));
const tv = (t: number, w: number) => (t + 273.15) * (1 + 0.61 * w);
function interp<T>(a: T[], key: (x: T) => number, val: (x: T) => number, k: number): number {
  for (let i = 1; i < a.length; i++) { const x = key(a[i - 1]), y = key(a[i]); if ((k - x) * (k - y) <= 0 && x !== y) return val(a[i - 1]) + ((k - x) / (y - x)) * (val(a[i]) - val(a[i - 1])); }
  return NaN;
}
/** Nearest radiosonde to the site at or before t (balloons fly at 00 and 12 UTC). */
export async function nearestSounding(lat: number, lon: number, t: number, siteAlt: number): Promise<Sounding> {
  const near = (await sites()).map((s) => ({ ...s, d: rangeAz(lat, lon, s.lat, s.lon).s })).filter((s) => s.d <= REACH).sort((a, b) => a.d - b.d).slice(0, 4);
  if (!near.length) throw new TooFar(`No balloon site is within ${REACH} km of this radar.`);
  const cyc = 43200000, t0 = Math.floor((t - 3600000) / cyc) * cyc;
  for (const ts of [t0, t0 - cyc]) {
    const got = await Promise.all(near.map(async (s) => {
      const r = await http(`https://mesonet.agron.iastate.edu/json/raob.py?ts=${new Date(ts).toISOString().slice(0, 16).replace(/[-:T]/g, '')}&station=${s.id}`, { timeout: 10000, tries: 2 }).catch(() => null);
      const p = r?.ok ? (await r.json().catch(() => null))?.profiles?.[0]?.profile : null;
      return p?.length > 15 ? analyse(s.id, ts, p, siteAlt / 1000) : null;
    }));
    const k = got.findIndex(Boolean);
    if (k >= 0) return { ...got[k]!, away: near[k].d };
  }
  throw new Error('No balloon sounding within reach for this time.');
}

const HPA = [1000, 975, 950, 925, 900, 850, 800, 700, 600, 500, 400, 300, 250, 200, 150, 100];
/** Model profile (HRRR where it runs, GFS elsewhere) for any point and hour, served by Open-Meteo. */
export async function modelSounding(lat: number, lon: number, t: number, siteAlt: number): Promise<Sounding> {
  const hour = Math.floor(t / 3600000) * 3600000, h = new Date(hour).toISOString().slice(0, 13) + ':00', recent = Date.now() - t < 5 * 86400000;
  const vars = ['temperature_2m', 'dew_point_2m', 'surface_pressure', 'wind_speed_10m', 'wind_direction_10m', ...['temperature', 'dew_point', 'wind_speed', 'wind_direction', 'geopotential_height'].flatMap((v) => HPA.map((p) => `${v}_${p}hPa`))];
  const u = `https://${recent ? 'api' : 'historical-forecast-api'}.open-meteo.com/v1/forecast?latitude=${lat.toFixed(2)}&longitude=${lon.toFixed(2)}&hourly=${vars.join()}&models=gfs_seamless&wind_speed_unit=kn&start_hour=${h}&end_hour=${h}`;
  const r = await http(u, { timeout: 12000 }).catch(() => null);
  if (!r) throw new Error('The model sounding service did not answer.');
  const d = await r.json().catch(() => null);
  if (!r.ok || !d?.hourly) throw new Error(t < Date.UTC(2021, 2, 23) ? 'Model soundings start in 2021 and no balloon was available.' : `Model sounding unavailable${d?.reason ? `: ${d.reason}` : '.'}`);
  const g = (k: string): number | null => d.hourly[k]?.[0] ?? null, ps = g('surface_pressure'), elev = d.elevation ?? 0;
  const rows: Row[] = ps ? [{ pres: ps, hght: elev, tmpc: g('temperature_2m'), dwpc: g('dew_point_2m'), drct: g('wind_direction_10m'), sknt: g('wind_speed_10m') }] : [];
  // Pressure levels below the ground are extrapolated by the model, so they are left out
  for (const p of HPA) if (!ps || p < ps - 4) rows.push({ pres: p, hght: g(`geopotential_height_${p}hPa`), tmpc: g(`temperature_${p}hPa`), dwpc: g(`dew_point_${p}hPa`), drct: g(`wind_direction_${p}hPa`), sknt: g(`wind_speed_${p}hPa`) });
  const s = analyse('model', hour, rows, siteAlt / 1000);
  if (!s) throw new Error('The model has no profile for this place and time.');
  return { ...s, kind: 'model' };
}

type Row = { pres: number | null; hght: number | null; tmpc: number | null; dwpc: number | null; drct: number | null; sknt: number | null };
export function analyse(station: string, valid: number, rows: Row[], radarKm: number): Sounding | null {
  const levels: Level[] = [], winds: Wind[] = [];
  // Balloons report some levels by pressure only and some by height only. Height is close to linear in log pressure between levels that have both.
  const both = rows.filter((r) => r.pres != null && r.hght != null).map((r) => ({ z: r.hght! / 1000, q: Math.log(r.pres!) })).sort((a, b) => b.q - a.q), low = both[0], high = both[both.length - 1];
  const height = (p: number) => { const q = Math.log(p); return !low ? NaN : q > low.q ? low.z - 8 * (q - low.q) : interp(both, (x) => x.q, (x) => x.z, q); };
  const pressure = (z: number) => (!low || z > high.z ? NaN : z < low.z ? Math.exp(low.q + (low.z - z) / 8) : Math.exp(interp(both, (x) => x.z, (x) => x.q, z)));
  for (const r of rows) {
    const h = r.hght != null ? r.hght / 1000 : r.pres != null ? height(r.pres) : NaN, p = r.pres ?? (r.hght != null ? pressure(h) : NaN);
    if (h !== h || p !== p) continue;
    if (r.pres != null && r.tmpc != null && r.dwpc != null) levels.push({ p, h, t: r.tmpc, td: r.dwpc });
    if (r.drct != null && r.sknt != null) { const a = (r.drct * Math.PI) / 180, s = r.sknt * KT; winds.push({ h, p, u: -s * Math.sin(a), v: -s * Math.cos(a) }); }
  }
  if (levels.length < 8 || winds.length < 4) return null;
  levels.sort((a, b) => b.p - a.p); winds.sort((a, b) => a.h - b.h);
  while (winds.length > 4 && winds[0].h < levels[0].h - 0.02) winds.shift(); // heights without pressure are rounded and can fall below the ground
  const g = Math.max(levels[0].h, winds[0].h), W = (h: number) => ({ u: interp(winds, (w) => w.h, (w) => w.u, g + h), v: interp(winds, (w) => w.h, (w) => w.v, g + h) });
  const layerMean = (a: number, b: number) => { let u = 0, v = 0, n = 0; for (let h = a; h <= b + 1e-6; h += 0.25) { const w = W(h); if (w.u === w.u) { u += w.u; v += w.v; n++; } } return { u: u / n, v: v / n }; };
  const mean = layerMean(0, 6), lo = layerMean(0, 0.5), hi = layerMean(5.5, 6), su = hi.u - lo.u, sv = hi.v - lo.v, m = Math.hypot(su, sv) || 1, D = 7.5;
  const right = { u: mean.u + (D * sv) / m, v: mean.v - (D * su) / m }, left = { u: mean.u - (D * sv) / m, v: mean.v + (D * su) / m };
  const srh = (top: number) => { let s = 0; for (let h = 0; h < top - 1e-6; h += 0.1) { const a = W(h), b = W(h + 0.1), x = (b.u - right.u) * (a.v - right.v) - (a.u - right.u) * (b.v - right.v); if (x === x) s += x; } return s; };
  const shear = (h: number) => { const a = W(0), b = W(h); return Math.hypot(b.u - a.u, b.v - a.v); };
  // Highest place where the air turns colder than t going up, so a cold layer at the ground under warm air does not count.
  // Below 100 hPa only: the stratosphere has its own warm and cold layers.
  const ground = levels[0].h, air = levels.filter((l) => l.p >= 100);
  const cross = (t: number) => { for (let i = air.length - 1; i > 0; i--) { const a = air[i - 1], b = air[i]; if (a.t >= t && b.t < t) return a.h + ((a.t - t) / (a.t - b.t)) * (b.h - a.h); } return air.length && air[air.length - 1].t < t ? ground : NaN; };
  // Lowest-100 mb mixed-layer parcel, lifted with virtual temperature correction
  const p0 = levels[0].p, ml = Array.from({ length: 21 }, (_, i) => p0 - i * 5).map((p) => ({ p, t: interp(levels, (l) => l.p, (l) => l.t, p), td: interp(levels, (l) => l.p, (l) => l.td, p) })).filter((l) => l.t === l.t);
  const th = ml.reduce((a, l) => a + (l.t + 273.15) * Math.pow(1000 / l.p, 0.2857), 0) / ml.length, w0 = ml.reduce((a, l) => a + mix(l.p, l.td), 0) / ml.length;
  let T = th * Math.pow(p0 / 1000, 0.2857) - 273.15, sat = false, cape = 0, cin = 0, neg = 0;
  const parcel: { p: number; t: number }[] = [];
  for (let p = p0; p > 110; p -= 5) {
    parcel.push({ p, t: T });
    const te = interp(levels, (l) => l.p, (l) => l.t, p), de = interp(levels, (l) => l.p, (l) => l.td, p);
    if (te === te) {
      const b = tv(T, sat ? mix(p, T) : w0) - tv(te, mix(p, de)), e = (287.04 * b * 5) / p;
      // Warmth below cloud base is not storm energy. Counting it would also hide the lid above it
      if (!sat) { if (b < 0) neg += e; } else if (b > 0) { cape += e; if (neg && cape > 25) { cin += neg; neg = 0; } } else if (cape < 25) { neg += e; }
    }
    if (!sat && mix(p, T) <= w0) sat = true;
    const K = T + 273.15;
    if (sat) { const ws = mix(p, T), L = 2.501e6; T += (((-5 / p) * (287.04 * K + L * ws)) / (1004 + (L * L * ws * 0.622) / (287.04 * K * K))) * 1; }
    else T -= (0.2857 * K * 5) / p;
  }
  const h0 = cross(0), h20 = cross(-20);
  const hodo = Array.from({ length: 41 }, (_, i) => ({ h: i / 4, ...W(i / 4) })).filter((x) => x.u === x.u);
  // A profile that ends early is carried on at 6.5 degrees per km for the hail products
  const end = levels[levels.length - 1], guess = (h: number, t: number) => (h === h ? h : end.h + Math.max(0, end.t - t) / 6.5);
  const env = { sea: h0 === ground ? ground + Math.min(0, levels[0].t) / 6.5 : guess(h0, 0), h0: Math.max(0, guess(h0, 0) - radarKm), h20: Math.max(0.5, guess(h20, -20) - radarKm), u: mean.u, v: mean.v };
  return { station, valid, kind: 'balloon', levels, winds: winds.filter((w) => w.h - g < 12), env, h0, h20, cape, cin, shr6: shear(6), shr1: shear(1), srh1: srh(1), srh3: srh(3), right, left, mean, parcel, hodo, ground };
}
