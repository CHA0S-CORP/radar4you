import { get as http } from './http';
import raw from '../stations.json';

const L2 = 'https://unidata-nexrad-level2.s3.amazonaws.com';
const LIVE = 'https://unidata-nexrad-level2-chunks.s3.amazonaws.com';

export interface Station { id: string; name: string; lat: number; lon: number; alt: number; /** Weather radar, airport radar, or closed: old storms only. */ kind: 'W' | 'T' | 'X' }
export const stations: Station[] = (raw as [string, string, number, number, number, 'W' | 'T' | 'X'][]).map(([id, name, lat, lon, alt, kind]) => ({ id, name, lat, lon, alt, kind }));
export const stationById = (id: string) => stations.find((s) => s.id === id);

export interface VolumeRef { id: string; url: string; time: number; size: number }
async function list(base: string, q: string): Promise<Document> {
  const r = await http(`${base}/?list-type=2&${q}`);
  if (!r.ok) throw new Error(`Radar archive answered ${r.status}.`);
  return new DOMParser().parseFromString(await r.text(), 'application/xml');
}
const texts = (d: Document, tag: string) => Array.from(d.getElementsByTagName(tag), (e) => e.textContent ?? '');
const p2 = (n: number) => String(n).padStart(2, '0');

export async function listDay(site: string, day: Date): Promise<VolumeRef[]> {
  const pre = `${day.getUTCFullYear()}/${p2(day.getUTCMonth() + 1)}/${p2(day.getUTCDate())}/${site}/`;
  const doc = await list(L2, `prefix=${encodeURIComponent(pre)}`), keys = texts(doc, 'Key'), sizes = texts(doc, 'Size');
  return keys.flatMap((k, i) => {
    const m = /(\d{4})(\d\d)(\d\d)_(\d\d)(\d\d)(\d\d)(?!.*MDM)/.exec(k);
    return m ? [{ id: k.split('/').pop()!, url: `${L2}/${k}`, size: +sizes[i], time: Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) }] : [];
  });
}
/** Volumes ending at or before `until`, oldest first. */
export async function listBefore(site: string, until: number, count: number): Promise<VolumeRef[]> {
  let out: VolumeRef[] = [];
  for (let d = 0; d < 3 && out.length < count; d++) out = [...(await listDay(site, new Date(until - d * 86400000))).filter((v) => v.time <= until + 1000), ...out];
  return out.slice(-count);
}

export async function listAfter(site: string, from: number, count: number): Promise<VolumeRef[]> {
  let out: VolumeRef[] = [];
  for (let d = 0; d < 3 && out.length < count && from + (d - 1) * 86400000 < Date.now(); d++) out = [...out, ...(await listDay(site, new Date(from + d * 86400000))).filter((v) => v.time >= from)];
  return out.slice(0, count);
}
const days = new Map<string, { at: number; p: Promise<VolumeRef[]> }>();
/** Volume in progress or just finished at time t. Day listings are reused; today's is refreshed every minute. */
export async function volumeAt(site: string, t: number): Promise<VolumeRef | null> {
  const get = (d: number) => { const k = `${site}${Math.floor(d / 86400000)}`, now = Date.now(), settled = (Math.floor(d / 86400000) + 1) * 86400000 + 600000; let e = days.get(k); if (!e || (e.at < settled && now - e.at > 60000)) { e = { at: now, p: listDay(site, new Date(d)) }; days.set(k, e); e.p.catch(() => days.delete(k)); } return e.p; };
  let v = (await get(t)).filter((x) => x.time <= t).pop();
  if (!v && t % 86400000 < 1800000) v = (await get(t - 86400000)).at(-1);
  return v && t - v.time < 1500000 ? v : null;
}

/* National feeds */
const MRMS = 'https://noaa-mrms-pds.s3.amazonaws.com', ymd = (d: Date) => `${d.getUTCFullYear()}${p2(d.getUTCMonth() + 1)}${p2(d.getUTCDate())}`, HOUR = 3600000;
export const MOSAIC_FROM = Date.UTC(2020, 9, 14);
/** Areas NOAA makes a composite for, with their edges in degrees. */
export const REGIONS = [
  { id: 'CONUS', west: -130, south: 20, east: -60, north: 55 }, { id: 'ALASKA', west: -176, south: 50, east: -126, north: 72 }, { id: 'HAWAII', west: -164, south: 15, east: -151, north: 26 },
  { id: 'GUAM', west: 140, south: 9, east: 150, north: 18 }, { id: 'CARIB', west: -90, south: 10, east: -60, north: 25 },
] as const;
export type Region = (typeof REGIONS)[number]['id'];
export const wrapLon = (x: number) => ((((x + 180) % 360) + 360) % 360) - 180;
/** The area the middle of the map is in, else the one that takes up most of it. */
export function regionFor(c: { lat: number; lon: number }, b: { west: number; south: number; east: number; north: number }): Region | null {
  const lon = wrapLon(c.lon), d = lon - c.lon, over = (r: (typeof REGIONS)[number]) => Math.max(0, Math.min(b.east + d, r.east) - Math.max(b.west + d, r.west)) * Math.max(0, Math.min(b.north, r.north) - Math.max(b.south, r.south));
  // Areas overlap a little, so take the one whose middle is nearest
  const inside = REGIONS.filter((r) => c.lat > r.south && c.lat < r.north && lon > r.west && lon < r.east).sort((x, y) => Math.abs(c.lat - (x.south + x.north) / 2) / (x.north - x.south) - Math.abs(c.lat - (y.south + y.north) / 2) / (y.north - y.south))[0];
  return (inside ?? REGIONS.filter((r) => over(r) > 0).sort((x, y) => over(y) - over(x))[0])?.id ?? null;
}
const hours = new Map<string, { at: number; p: Promise<VolumeRef[]> }>();
/** One hour of a feed. Listed again until a few minutes after the hour ended, because files keep arriving. */
function hourly(key: string, start: number, every: number, load: () => Promise<VolumeRef[]>): Promise<VolumeRef[]> {
  let e = hours.get(key); if (!e || (e.at < start + HOUR + 300000 && Date.now() - e.at > every)) { e = { at: Date.now(), p: load() }; const mine = e; hours.delete(key); hours.set(key, e); e.p.catch(() => { if (hours.get(key) === mine) hours.delete(key); }); if (hours.size > 200) hours.delete(hours.keys().next().value!); }
  return e.p;
}
/** Newest composite at or before t, unless it is more than ten minutes older. */
export const MOSAIC_AGE = 600000;
export async function mosaicAt(t: number, region: Region = 'CONUS', file = 'MergedReflectivityQCComposite', level = '00.50'): Promise<VolumeRef | null> {
  if (t < MOSAIC_FROM) return null;
  const get = (x: number) => {
    const h = Math.floor(x / HOUR) * HOUR, d = new Date(h), k = `${region}/${file}_${level}/${ymd(d)}/MRMS_${file}_${level}_${ymd(d)}-${p2(d.getUTCHours())}`;
    return hourly(k, h, 45000, () => list(MRMS, `prefix=${k}`).then((doc) => { const s = texts(doc, 'Size'); return texts(doc, 'Key').map((key, i) => { const m = /_(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)/.exec(key)!; return { id: key, url: `${MRMS}/${key}`, size: +s[i], time: Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) }; }); }));
  };
  const v = (await get(t)).filter((x) => x.time <= t).pop() ?? (t % HOUR < MOSAIC_AGE ? (await get(t - HOUR)).at(-1) : undefined);
  return v && t - v.time <= MOSAIC_AGE ? v : null;
}
/** Weather satellite watching a place at time t. GOES-17 only delivered lightning steadily from February 2019. */
export const goesFor = (t: number, west: boolean) => (west && t >= Date.UTC(2019, 1, 12) ? (t < Date.UTC(2023, 0, 4) ? 'goes17' : 'goes18') : t < Date.UTC(2025, 3, 7) ? 'goes16' : 'goes19');
/** GOES lightning mapper files covering the `span` ms before t, newest last. Each holds 20 seconds. */
export async function lightningFiles(t: number, span: number, west: boolean): Promise<VolumeRef[]> {
  if (t < Date.UTC(2018, 1, 13)) return [];
  const from = async (sat: string) => {
    const out: VolumeRef[] = [];
    for (const h of new Set([Math.floor((t - span) / HOUR), Math.floor(t / HOUR)])) {
      const d = new Date(h * HOUR), doy = Math.floor((d.getTime() - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86400000) + 1, k = `GLM-L2-LCFA/${d.getUTCFullYear()}/${String(doy).padStart(3, '0')}/${p2(d.getUTCHours())}/`, base = `https://noaa-${sat}.s3.amazonaws.com`;
      out.push(...(await hourly(`${sat}${k}`, h * HOUR, 18000, () => list(base, `prefix=${k}`).then((doc) => { const s = texts(doc, 'Size'); return texts(doc, 'Key').map((f, i) => { const m = /_s(\d{4})(\d{3})(\d\d)(\d\d)(\d\d)/.exec(f)!; return { id: f, url: `${base}/${f}`, size: +s[i], time: Date.UTC(+m[1], 0, +m[2], +m[3], +m[4], +m[5]) }; }); }))));
    }
    return out.filter((f) => f.time > t - span && f.time <= t);
  };
  const sat = goesFor(t, west), got = await from(sat), other = goesFor(t, false);
  // The eastern satellite sees much of the West too, at a lower angle
  return got.length || other === sat ? got : from(other);
}

/* Realtime feed: volumes cycle through directories 1-999, each holding ~50-100 small chunks. */
export interface LiveVolume { dir: number; stamp: string; time: number; chunks: string[]; done: boolean }
const stampTime = (s: string) => Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8), +s.slice(9, 11), +s.slice(11, 13), +s.slice(13, 15));
async function dirTime(site: string, dir: number) {
  const k = texts(await list(LIVE, `prefix=${site}/${dir}/&max-keys=1`), 'Key')[0];
  return k ? stampTime(k.split('/')[2]) : 0;
}
/**
 * The directory with the newest volume. About half of the 999 are empty, because the feed keeps three days, so a plain
 * bisection can start in a hole. A coarse look around the ring finds the neighbourhood, two finer ones the directory.
 */
export async function findNewest(time: (dir: number) => Promise<number>): Promise<number> {
  let at = 1, best = 0;
  const look = async (dirs: number[]) => { const t = await Promise.all(dirs.map(time)); t.forEach((x, i) => { if (x > best) { best = x; at = dirs[i]; } }); }, ring = (d: number) => ((d - 1) % 999) + 1;
  for (const [step, from] of [[37, 1], [9, 5]]) { if (best) break; await look(Array.from({ length: Math.ceil(999 / step) }, (_, i) => ring(from + i * step))); }
  if (!best) return 0;
  for (const step of [6, 1]) { const a = at; await look(Array.from({ length: step === 6 ? 6 : 5 }, (_, i) => ring(a + (i + 1) * step))); }
  return at;
}
export const newestDir = (site: string) => findNewest((d) => dirTime(site, d));
export const nextDir = (d: number) => (d % 999) + 1;
export async function readDir(site: string, dir: number): Promise<LiveVolume | null> {
  const keys = texts(await list(LIVE, `prefix=${site}/${dir}/`), 'Key');
  if (!keys.length) return null;
  const stamp = keys.map((k) => k.split('/')[2].slice(0, 15)).sort().pop()!;
  const chunks = keys.filter((k) => k.includes(`/${stamp}`)).sort();
  if (!chunks[0].endsWith('-S')) return null;
  return { dir, stamp, time: stampTime(stamp), chunks: chunks.map((k) => `${LIVE}/${k}`), done: chunks[chunks.length - 1].endsWith('-E') };
}
