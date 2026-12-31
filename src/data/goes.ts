/**
 * GOES satellite pictures for a time and place. Three public sources, tried in this order:
 *   nowCOAST (NOAA)  the last hours, every 5 minutes, all three channels, lower 48 states, Hawaii and Puerto Rico
 *   GIBS (NASA)      the last three months, every 10 minutes, visible and infrared, everything the satellites see
 *   file (NOAA)      the imager's own files since 2017, every 5 minutes, decoded in the browser (src/radar/goesgrid.ts)
 */
import type { ImageSourceSpecification, RasterLayerSpecification, RasterSourceSpecification } from 'maplibre-gl';
import { sunPosition } from '../radar/sun';
import { rangeAz, RE } from '../radar/geo';
import type { GeoBox } from '../radar/goesgrid';
import { goesFor, wrapLon } from './archive';
import { get as http } from './http';

export type Band = 'visible' | 'infrared' | 'vapor';
export const BANDS: Record<Band, string> = { visible: 'Visible', infrared: 'Infrared', vapor: 'Water vapor' };
export interface SatImage {
  /** The same for two moments that show the same picture. */
  key: string; from: 'nowcoast' | 'gibs' | 'file'; band: Band;
  /** When the picture was taken, as its source states it. For files, the middle of the scan. */
  time: number; sat: string; credit: string;
  tiles?: string[]; tileSize?: number; maxzoom?: number; bounds?: [number, number, number, number];
  /** Only for `file`: download this, then readGoes and drawGoes in a worker. */
  file?: { url: string; size: number };
}
type At = { lat: number; lon: number };
const MIN = 60000, HOUR = 3600000, DAY = 86400000, p2 = (n: number) => String(n).padStart(2, '0'), iso = (t: number) => `${new Date(t).toISOString().slice(0, 19)}Z`;

/** Same dividing line as the lightning layer. */
export const westOf = (lon: number) => wrapLon(lon) < -112 || wrapLon(lon) > 120;
/** Past about 75 degrees from the point below the satellite, clouds are seen from the side and nothing is where it seems. */
export const inSight = (at: At) => rangeAz(0, westOf(at.lon) ? -137 : -75.2, at.lat, at.lon).s / RE < (75 * Math.PI) / 180;
/** Visible light needs sun. Below about 5 degrees the picture is too dark to use, so infrared stands in. */
export function bandFor(want: Band, t: number, at: At): { band: Band; note: string } {
  return want === 'visible' && sunPosition(t, at.lat, at.lon).el < 5 ? { band: 'infrared', note: 'Too dark for visible light, so this is infrared.' } : { band: want, note: '' };
}

/* ---------- listings ---------- */
const kept = new Map<string, { at: number; p: Promise<string> }>();
function text(url: string, fresh: number): Promise<string> {
  let e = kept.get(url);
  if (!e || Date.now() - e.at > fresh) {
    const mine = { at: Date.now(), p: http(url).then(async (r) => { if (!r.ok) throw new Error(`${new URL(url).host} answered ${r.status}.`); const s = await r.text(); if (s.length > 4e6) throw new Error('The list of satellite images is too long.'); return s; }) };
    kept.set(url, (e = mine)); mine.p.catch(() => { if (kept.get(url) === mine) kept.delete(url); });
    if (kept.size > 100) kept.delete(kept.keys().next().value!);
  }
  return e.p;
}
/** Newest time at or before t. A picture up to a minute later still counts as the same moment. */
const newest = (times: number[], t: number, age: number) => { let best = -Infinity; for (const x of times) if (x <= t + MIN && x > best) best = x; return t - best <= age ? best : null; };

const COAST = 'https://nowcoast.noaa.gov/geoserver/satellite/wms?service=WMS&version=1.3.0', COAST_LAYER: Record<Band, string> = { visible: 'goes_visible_imagery', infrared: 'goes_longwave_imagery', vapor: 'goes_water_vapor_imagery' };
/** Times on offer for a layer of a WMS capabilities document. */
export function wmsTimes(xml: string, layer: string): number[] {
  const a = xml.indexOf(`<Name>${layer}</Name>`); if (a < 0) return [];
  const end = xml.indexOf('</Layer>', a), m = /<Dimension name="time"[^>]*>([^<]*)</.exec(xml.slice(a, end < 0 ? undefined : end));
  return m ? m[1].split(',').map((s) => Date.parse(s.trim())).filter(Number.isFinite) : [];
}
/** The composite is a trapezium: its sides follow the edges of the two satellites' sectors. */
const inCoast = ({ lat, lon }: At) => { const x = wrapLon(lon), f = (lat - 11) / 39.3; return f > 0.02 && f < 1 && x > -162 - 17 * f && x < -62 + 11 * f; };
async function coast(t: number, band: Band, at: At): Promise<SatImage | null> {
  if (!inCoast(at) || Date.now() - t > 9 * HOUR) return null;
  const layer = COAST_LAYER[band], time = newest(wmsTimes(await text(`${COAST}&request=GetCapabilities`, 90000), layer), t, 20 * MIN); if (time === null) return null;
  return {
    key: `nowcoast|${band}|${time}`, from: 'nowcoast', band, time, sat: 'GOES East and West', credit: 'NOAA nowCOAST', tileSize: 512, maxzoom: band === 'visible' ? 8 : 6, bounds: [-179.5, 10.9, -50.7, 50.56],
    tiles: [`${COAST}&request=GetMap&layers=${layer}&styles=&format=image/png&transparent=true&crs=EPSG:3857&width=512&height=512&bbox={bbox-epsg-3857}&time=${new Date(time).toISOString()}`],
  };
}

const GIBS = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best', GIBS_LAYER = { visible: ['Band2_Red_Visible_1km', 7], infrared: ['Band13_Clean_Infrared', 6] } as const;
/** Moments in a GIBS time list: single times, or start/end/step. */
export function domainTimes(xml: string, from: number, to: number): number[] {
  const out: number[] = [], m = /<Domain>([^<]*)</.exec(xml); if (!m) return out;
  for (const part of m[1].split(',')) {
    const [a, b, step] = part.trim().split('/'), s = Date.parse(a), e = b ? Date.parse(b) : s, k = /^PT(\d+)M$/.exec(step ?? ''), every = k ? +k[1] * MIN : 10 * MIN;
    if (!Number.isFinite(s) || !Number.isFinite(e) || !(every > 0)) continue;
    for (let x = s + Math.max(0, Math.ceil((from - s) / every)) * every; x <= Math.min(e, to) && out.length < 500; x += every) out.push(x);
  }
  return out;
}
/** GIBS still lists older times, but answers 404 for them. The oldest that worked was 101 days old. */
const GIBS_KEEPS = 90 * DAY;
async function gibs(t: number, band: Band, at: At): Promise<SatImage | null> {
  if (band === 'vapor' || Date.now() - t > GIBS_KEEPS) return null;
  const [name, maxzoom] = GIBS_LAYER[band], sat = westOf(at.lon) ? 'West' : 'East', layer = `GOES-${sat}_ABI_${name}`, live = Date.now() - t < 2 * HOUR, age = live ? 90 * MIN : 20 * MIN, h = Math.floor(t / HOUR) * HOUR, a = h - 2 * HOUR, b = h + HOUR - 1000;
  const time = newest(domainTimes(await text(`${GIBS}/1.0.0/${layer}/default/GoogleMapsCompatible_Level${maxzoom}/all/${iso(a)}--${iso(b)}.xml`, live ? 2 * MIN : HOUR), a, b), t, age); if (time === null) return null;
  return {
    key: `gibs|${sat}|${band}|${time}`, from: 'gibs', band, time, sat: `GOES ${sat}`, credit: 'NASA GIBS (ESDIS), NOAA GOES', tileSize: 256, maxzoom,
    tiles: [`${GIBS}/${layer}/default/${iso(time)}/GoogleMapsCompatible_Level${maxzoom}/{z}/{y}/{x}.png`],
  };
}

/** Sector the files cover, roughly, from the point below each satellite. */
const inSector = ({ lat, lon }: At, west: boolean) => { const x = wrapLon(lon); return lat > 16 && lat < 49.5 && (west ? x > -165 && x < -108 : x > -118 && x < -62); };
/** The red channel is 60 MB a picture, so visible light comes from the blue one: 1 km, 10 to 17 MB, a little hazier. */
const CHANNEL: Record<Band, string> = { visible: '01', infrared: '13', vapor: '08' };
export interface FileRef { url: string; size: number; time: number }
export function fileRefs(xml: string, base: string, channel: string): FileRef[] {
  const stamp = (s: string) => Date.UTC(+s.slice(0, 4), 0, +s.slice(4, 7), +s.slice(7, 9), +s.slice(9, 11), +s.slice(11, 13), +s.slice(13) * 100), out: FileRef[] = [];
  for (const c of xml.split('<Contents>').slice(1)) {
    const key = /<Key>([\w./-]+)<\/Key>/.exec(c)?.[1], size = Number(/<Size>(\d+)</.exec(c)?.[1]), m = key && /-M\dC(\d\d)_G\d\d_s(\d{14})_e(\d{14})_/.exec(key);
    if (m && m[1] === channel && size > 0 && size < 4e7) out.push({ url: `${base}/${key}`, size, time: (stamp(m[2]) + stamp(m[3])) / 2 });
  }
  return out;
}
async function file(t: number, band: Band, at: At): Promise<SatImage | null> {
  const west = westOf(at.lon), sat = goesFor(t, west);
  // Before GOES-West had this imager, the eastern one is asked, which sees part of the West
  if (!inSector(at, west && sat !== 'goes16') || t < Date.UTC(2017, 2, 1)) return null;
  const base = `https://noaa-${sat}.s3.amazonaws.com`, ch = CHANNEL[band], hours = t % HOUR < 20 * MIN ? [t - HOUR, t] : [t], refs: FileRef[] = [];
  for (const x of hours) {
    const d = new Date(x), doy = Math.floor((x - Date.UTC(d.getUTCFullYear(), 0, 1)) / DAY) + 1, dir = `${base}/?list-type=2&prefix=ABI-L2-CMIPC/${d.getUTCFullYear()}/${String(doy).padStart(3, '0')}/${p2(d.getUTCHours())}/OR_ABI-L2-CMIPC-M`;
    // The scan pattern, part of the name, changed on 2 April 2019
    const modes = t < Date.UTC(2019, 3, 2, 16) ? ['3', '6'] : ['6', '3']; let got: FileRef[] = [];
    for (const m of modes) if (!got.length) got = fileRefs(await text(`${dir}${m}C${ch}_`, Date.now() - x < 2 * HOUR ? MIN : HOUR), base, ch);
    refs.push(...got);
  }
  const time = newest(refs.map((r) => r.time), t, 20 * MIN), r = refs.find((x) => x.time === time); if (!r) return null;
  return { key: `file|${r.url}`, from: 'file', band, time: r.time, sat: sat.replace('goes', 'GOES-'), credit: `NOAA ${sat.replace('goes', 'GOES-')}`, file: { url: r.url, size: r.size } };
}

/** The picture to show for time t with the map centred at `at`, or why there is none. Throws only when every source that could have it failed. */
export async function satelliteAt(t: number, want: Band, at: At): Promise<{ image: SatImage | null; note: string }> {
  if (!Number.isFinite(t) || !inSight(at)) return { image: null, note: 'No GOES satellite sees this area well.' };
  const { band, note } = bandFor(want, t, at); let fault: unknown;
  for (const source of [coast, gibs, file]) { try { const image = await source(t, band, at); if (image) return { image, note }; } catch (e) { fault = e; } }
  if (fault) throw fault;
  return { image: null, note: t < Date.UTC(2017, 2, 1) ? 'GOES images start in 2017.' : `There is no ${BANDS[band].toLowerCase()} satellite image for this time and place.` };
}

/* ---------- MapLibre ---------- */
export const SAT_ID = 'satellite';
export const satSource = (i: SatImage): RasterSourceSpecification | null => (i.tiles ? { type: 'raster', tiles: i.tiles, tileSize: i.tileSize, maxzoom: i.maxzoom, attribution: i.credit, ...(i.bounds && { bounds: i.bounds }) } : null);
/** For a picture drawn from a file. `url` is a blob address of the picture; release it when the next one is shown. */
export const pictureSource = (url: string, b: GeoBox): ImageSourceSpecification => ({ type: 'image', url, coordinates: [[b.west, b.north], [b.east, b.north], [b.east, b.south], [b.west, b.south]] });
export const satLayer = (opacity = 0.8, id = SAT_ID): RasterLayerSpecification => ({ id, source: id, type: 'raster', paint: { 'raster-opacity': Math.max(0, Math.min(1, opacity)), 'raster-fade-duration': 0 } });
