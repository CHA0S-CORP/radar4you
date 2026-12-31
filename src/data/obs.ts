/** Surface weather observations (METAR) from airports, live and past, from Iowa State's archive. The time asked for is a limit: nothing measured later is returned. */
import { get as http } from './http';

/** Temperatures in °C, wind in knots, pressures in hPa. Null is "not reported", never zero. */
export interface Ob { id: string; lat: number; lon: number; t: number; temp: number | null; dew: number | null; /** Where the wind comes from, degrees from true north. Null with a speed means it was changing direction. */ dir: number | null; kt: number | null; gust: number | null; /** Sea level pressure. */ slp: number | null; /** Altimeter setting. */ alt: number | null; /** METAR weather codes, "+TSRA BR". */ wx: string }
export interface View { w: number; s: number; e: number; n: number }
/** `missing` says what could not be loaded. `wide` means the view is too big to ask for. */
export interface ObsAnswer { list: Ob[]; missing: string[]; wide: boolean; /** No airport network of ours covers this area. */ outside?: boolean }

const MIN = 60000, HOUR = 60 * MIN;
/** Most airports report once an hour, a few minutes before it. Older than this, the report is no longer about the time on screen. */
export const OLD = 75 * MIN;
/** Widest view answered, in degrees, and most states in it. */
const WIDE = 32, MOST = 20, PER = 10;
/** Where the stations of each network are: west, south, east, north. From the archive's own list, with Alaska cut at the date line. */
const NETS: Record<string, [number, number, number, number]> = {
  AK: [-180, 51.2, -130, 71.4], AL: [-88.3, 28.9, -85, 35], AR: [-94.6, 33.1, -89.7, 36.5], AZ: [-114.7, 31.3, -109, 37.1], BS_: [-78.8, 20.9, -71, 26.7], CA: [-124.3, 32.5, -114.5, 41.9], CA_AB: [-119.8, 48.9, -110, 58.9], CA_BC: [-133.2, 48.2, -114.8, 59], CA_MB: [-101.8, 49.1, -94, 58.8], CA_NB: [-68.4, 45, -64.6, 48.1], CA_NS: [-66.4, 43.7, -59.9, 47.3], CA_ON: [-94.5, 41.7, -74.8, 56.1], CA_QC: [-80, 44.8, -57.1, 62.5], CA_SK: [-110.1, 48.9, -102.4, 59.7], CA_YT: [-141, 60, -128.7, 69.7],
  CO: [-108.9, 37.1, -102.1, 40.9], CT: [-73.6, 41.1, -72, 42], CU_: [-82.9, 19.8, -74.4, 23.1], DE: [-75.7, 38.6, -75.3, 39.8], FL: [-87.4, 24.5, -80, 30.9], GA: [-85.4, 30.7, -81, 35], GU: [144.7, 13.4, 166.7, 19.4], HI: [-177.5, 19.6, -154.9, 28.3], IA: [-96.5, 40.4, -90.2, 43.5], ID: [-117.1, 42, -111, 48.8], IL: [-91.3, 37, -87.4, 42.5], IN: [-87.6, 37.9, -84.7, 41.8], KS: [-102, 36.9, -94.6, 40], KY: [-88.9, 36.5, -82.5, 39.1], LA: [-95.2, 26.1, -87.7, 32.9], MA: [-73.4, 41.2, -69.9, 42.8], MD: [-79.4, 38, -75, 39.8],
  ME: [-71, 43.3, -66.9, 47.4], MI: [-90.2, 41.6, -82.4, 47.6], MN: [-97, 43.5, -90.2, 49.4], MO: [-95, 36.1, -89.5, 40.5], MS: [-91.4, 28.1, -88.1, 35.1], MT: [-115.6, 44.5, -104.1, 49.1], MX_: [-117.1, 14.7, -86.8, 32.7], NC: [-84, 33.8, -75.5, 36.6], ND: [-104.1, 45.9, -96.5, 49], NE: [-104.1, 40, -95.5, 43], NH: [-72.4, 42.7, -70.7, 44.7], NJ: [-75.2, 38.9, -74, 41.3], NM: [-109, 31.8, -103, 37], NV: [-120, 35.8, -114.4, 42.1], NY: [-79.4, 40.5, -71.8, 45], OH: [-84.9, 38.7, -80.6, 41.9], OK: [-101.6, 33.8, -94.5, 37], OR: [-124.5, 41.9, -116.9, 46.3],
  PA: [-80.5, 39.6, -74.9, 42.2], PR: [-67.2, 17.9, -65.5, 18.6], RI: [-71.9, 41.1, -71.2, 42], SC: [-83, 32.1, -78.6, 35.1], SD: [-104, 42.7, -96.5, 46], TN: [-90.2, 34.9, -82.1, 36.7], TX: [-106.5, 25.8, -91.9, 36.5], UT: [-114.1, 36.9, -109.2, 41.9], VA: [-83.3, 36.5, -75.4, 39.2], VI: [-65.1, 17.6, -64.7, 18.4], VT: [-73.3, 42.8, -71.9, 45], WA: [-124.7, 45.5, -117, 48.9], WI: [-92.8, 42.5, -86.8, 46.9], WV: [-82.7, 37.2, -77.9, 40.3], WY: [-111.1, 40.9, -104, 45],
};
/** Networks in a view, the one covering most of it first. Null when there are too many to ask for. */
export function networksIn(v: View): string[] | null {
  if (![v.w, v.s, v.e, v.n].every(Number.isFinite) || v.e <= v.w || v.n <= v.s) return []; if (v.e - v.w > WIDE) return null;
  const turn = 360 * Math.round((v.w + v.e) / 720), w = v.w - turn, e = v.e - turn, hit: [string, number][] = [];
  for (const [k, [a, b, c, d]] of Object.entries(NETS)) { const x = Math.min(e, c + 0.05) - Math.max(w, a - 0.05), y = Math.min(v.n, d + 0.05) - Math.max(v.s, b - 0.05); if (x > 0 && y > 0) hit.push([k, x * y]); }
  return hit.length > MOST ? null : hit.sort((p, q) => q[1] - p[1]).map((x) => x[0]);
}

/* ---------- reading ---------- */
const num = (v: string | undefined, lo: number, hi: number) => { if (!v?.trim()) return null; const n = Number(v); return Number.isFinite(n) && n >= lo && n <= hi ? n : null; };
const celsius = (f: number | null) => (f === null ? null : ((f - 32) * 5) / 9);
/** Reads the archive's table by column name. Values no real station could measure are dropped one by one, and a report with neither temperature nor wind is dropped whole. */
export function parseObs(csv: string): Ob[] {
  const rows = csv.split(/\r?\n/), head = (rows[0] ?? '').split(','), at = (k: string) => head.indexOf(k), C = { id: at('station'), t: at('valid'), lon: at('lon'), lat: at('lat'), temp: at('tmpf'), dew: at('dwpf'), dir: at('drct'), kt: at('sknt'), gust: at('gust'), slp: at('mslp'), alt: at('alti'), wx: at('wxcodes') };
  if (Object.values(C).some((i) => i < 0)) throw new Error('The observation archive sent an answer that cannot be read.');
  const out: Ob[] = [];
  for (const row of rows.slice(1, 60001)) {
    const q = row.split(','), id = q[C.id] ?? '', when = q[C.t] ?? '', lat = num(q[C.lat], -90, 90), lon = num(q[C.lon], -180, 180); if (q.length !== head.length || !/^[A-Z0-9]{2,8}$/i.test(id) || !/^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(when) || lat === null || lon === null || (!lat && !lon)) continue;
    const t = Date.parse(`${when.replace(' ', 'T')}:00Z`); if (!isFinite(t)) continue;
    const temp = celsius(num(q[C.temp], -80, 135)), kt = num(q[C.kt], 0, 175), way = num(q[C.dir], 0, 360); let dew = celsius(num(q[C.dew], -100, 95)), gust = num(q[C.gust], 1, 220), alt = num(q[C.alt], 25.5, 32);
    // Rounding can put the dewpoint a little above the temperature. More than that is a bad sensor
    if (dew !== null && temp !== null) dew = dew > temp + 1.2 ? null : Math.min(dew, temp);
    if (kt === null || (gust !== null && gust <= kt)) gust = null; if (alt !== null) alt *= 33.8639;
    if (temp === null && kt === null) continue; const wx = (q[C.wx] ?? '').trim();
    // North is 360. The archive writes 0 for calm
    out.push({ id, lat, lon, t, temp, dew, dir: kt && way ? way % 360 : null, kt, gust, slp: num(q[C.slp], 870, 1090), alt, wx: /^[-+A-Z/ ]{1,40}$/.test(wx) ? wx : '' });
  }
  return out;
}
/** The newest report of each station at a moment, leaving out what came later or is too old. */
export function newestObs(all: Iterable<Ob>, t: number, old = OLD): Ob[] {
  const best = new Map<string, Ob>(); for (const o of all) if (o.t <= t && t - o.t <= old && o.t > (best.get(o.id)?.t ?? -Infinity)) best.set(o.id, o);
  return [...best.values()];
}

/* ---------- requests ---------- */
let down = 0, last: Promise<unknown> = Promise.resolve();
const kept = new Map<string, { at: number; p: Promise<Ob[]> }>();
export const askObsAgain = () => { down = 0; kept.clear(); };
/** The archive allows one request a second from each address, so they go one at a time with a gap. */
const GAP = 1100;
function turn<T>(f: () => Promise<T>): Promise<T> { const p = last.then(f), rest = () => new Promise((r) => setTimeout(r, GAP)); last = p.then(rest, rest); return p; }
const COLUMNS = ['tmpf', 'dwpf', 'drct', 'sknt', 'gust', 'mslp', 'alti', 'wxcodes'].map((k) => `data=${k}`).join('&'), iso = (t: number) => new Date(t).toISOString().slice(0, 19) + 'Z';
async function load(nets: string[], from: number, to: number): Promise<Ob[]> {
  if (Date.now() < down) throw new Error('mesonet.agron.iastate.edu did not answer');
  let r: Response; try { r = await http(`https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?network=${nets.map((n) => `${n}_ASOS`).join(',')}&report_type=3,4&sts=${iso(from)}&ets=${iso(to)}&${COLUMNS}&latlon=yes&missing=empty&tz=UTC&format=onlycomma`, { timeout: 25000, tries: 2 }); } catch (e) { down = Date.now() + 9000; throw e; }
  if (!r.ok) { if (r.status >= 500 || r.status === 429) down = Date.now() + 9000; throw new Error(`mesonet.agron.iastate.edu answered ${r.status}`); }
  const s = await r.text(); if (s.length > 8e6) throw new Error('The observation file is too large.'); return parseObs(s);
}
/** Observations in a view at a moment. One request covers an hour of a loop, and states already loaded are not asked for again. */
export async function obsIn(v: View, t: number): Promise<ObsAnswer> {
  const now = Date.now(), nets = networksIn(v); if (!nets) return { list: [], missing: [], wide: true }; if (!nets.length) return { list: [], missing: [], wide: false, outside: true }; if (!isFinite(t) || t > now + 5 * MIN) return { list: [], missing: [], wide: false };
  const from = Math.floor(t / HOUR) * HOUR, to = from + HOUR, settled = to + 15 * MIN, key = (n: string) => `${n}${from}`;
  const want = nets.filter((n) => { const e = kept.get(key(n)); return !e || (e.at < settled && now - e.at > 3 * MIN); });
  for (let i = 0; i < want.length; i += PER) {
    const some = want.slice(i, i + PER), e = { at: now, p: turn(() => load(some, from - OLD, to)) };
    for (const n of some) { kept.delete(key(n)); kept.set(key(n), e); } e.p.catch(() => { for (const n of some) if (kept.get(key(n)) === e) kept.delete(key(n)); });
  }
  const parts = [...new Set(nets.map((n) => kept.get(key(n))!.p))]; while (kept.size > 240) kept.delete(kept.keys().next().value!);
  const got = await Promise.allSettled(parts), ok = got.flatMap((g) => (g.status === 'fulfilled' ? [g.value] : []));
  if (!ok.length) throw (got[0] as PromiseRejectedResult).reason;
  const list = newestObs(ok.flat(), t).filter((o) => { const x = o.lon + 360 * Math.round((v.w + v.e) / 720 - o.lon / 360); return o.lat >= v.s && o.lat <= v.n && x >= v.w && x <= v.e; });
  return { list, missing: ok.length < got.length ? ['observations from some states'] : [], wide: false };
}

/* ---------- words ---------- */
const WX: [RegExp, string][] = [[/FC/, 'funnel cloud or tornado'], [/TS/, 'thunderstorm'], [/SQ/, 'squall'], [/GR/, 'hail'], [/GS/, 'small hail'], [/FZRA/, 'freezing rain'], [/FZDZ/, 'freezing drizzle'], [/(?<!FZ)RA/, 'rain'], [/(?<!FZ)DZ/, 'drizzle'], [/SN/, 'snow'], [/SG/, 'snow grains'], [/PL/, 'sleet'], [/UP/, 'precipitation'], [/FG/, 'fog'], [/BR/, 'mist'], [/HZ/, 'haze'], [/FU/, 'smoke'], [/DU|SA|DS|SS/, 'dust or sand']];
/** "+TSRA BR" as "Heavy thunderstorm, rain, mist". Codes it does not know are left out. */
export function weatherWords(wx: string): string {
  const out = wx.split(' ').flatMap((k) => { const near = k.includes('VC'), w = WX.filter(([r]) => r.test(k.replace('VC', ''))).map((x) => x[1]); return w.length ? [`${k[0] === '+' ? 'heavy ' : k[0] === '-' ? 'light ' : ''}${w.join(', ')}${near ? ' nearby' : ''}`] : []; }).join(', ');
  return out.replace(/^./, (x) => x.toUpperCase());
}
