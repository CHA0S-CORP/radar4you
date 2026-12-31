/** National-scale feeds, kept off the radar worker so decoding a mosaic never stalls the map. */
import * as hdf5 from 'jsfive';
import { cacheInfo, clearCache, fetchCached } from './net';
import { drawGoes, readGoes, type GeoBox, type GoesGrid, type Hdf, type SatPicture } from '../radar/goesgrid';
import { cropMosaic, decodeMrms, FEEDS, fillFrom, type Feed, type Box, type FeedId, type Mosaic } from '../radar/mosaic';

/** Flat [lat, lon, time ms, energy fJ] per flash. */
async function flashes(url: string, start: number, size: number): Promise<Float64Array> {
  const b = await fetchCached(url, { p: 1 }, size), f = new hdf5.File(b.slice().buffer, 'x.nc');
  // The reader cannot see packed attributes in these files, so the product's published packing is the fallback
  const read = (n: string, ds = 1, d0 = 0, du = false) => { const d = f.get(n), at = d.attrs as Record<string, unknown>, one = (k: string, z: number) => { const v = at[k]; return v === undefined ? z : Number(Array.isArray(v) || ArrayBuffer.isView(v) ? (v as number[])[0] : v); }, k = one('scale_factor', ds), o = one('add_offset', d0), u = du || String(at._Unsigned ?? '').startsWith('true'); return Array.from(d.value as ArrayLike<number>, (x) => (u && x < 0 ? x + 65536 : x) * k + o); };
  const lat = read('flash_lat'), lon = read('flash_lon'), e = read('flash_energy', 9.99996e-16, 2.8515e-16, true), t = read('flash_time_offset_of_first_event', 0.0003814756, -5, true), q = Array.from(f.get('flash_quality_flag').value as ArrayLike<number>), out: number[] = [];
  for (let i = 0; i < lat.length; i++) if (!q[i]) out.push(lat[i], lon[i], start + t[i] * 1000, e[i] * 1e15);
  return Float64Array.from(out);
}
let goes: { url: string; grid: GoesGrid } | null = null;
/** Draws one raw satellite file for an area. The last file is kept, because moving the map asks for it again. */
async function satellite(url: string, size: number, box: GeoBox, w: number, h: number, vapor: boolean): Promise<SatPicture> {
  if (goes?.url !== url) { const b = await fetchCached(url, { p: 1 }, size); goes = { url, grid: readGoes(new hdf5.File(b.slice().buffer, 'x.nc') as unknown as Hdf) }; }
  return drawGoes(goes.grid, box, w, h, vapor);
}
/** The last mosaics decoded, one per product on screen, so panning over one scan does not decode them again. */
const last = new Map<string, Mosaic>();
async function whole(url: string, time: number, size: number, f: Feed): Promise<Mosaic> {
  // A height that NOAA skipped leaves a gap; any other failure is tried again later
  const up = (f.heights ?? []).map((h) => fetchCached(url.replaceAll('_00.50', `_${h}`), { p: 0 }).catch((e) => { if ((e as { final?: boolean }).final) return null; throw e; })), all = Promise.all(up); all.catch(() => {});
  const m = await decodeMrms(await fetchCached(url, { p: 0 }, size), time, 0, f); for (const b of await all) if (b) fillFrom(m, await decodeMrms(b, time, 0, f)); return m;
}
async function mosaic(url: string, time: number, size: number, box: Box, level: number, feed: FeedId, keep: number): Promise<Mosaic | null> {
  const m = last.get(url) ?? await whole(url, time, size, FEEDS[feed]); last.delete(url); last.set(url, m); while (last.size > keep) last.delete(last.keys().next().value!);
  return cropMosaic(m, box, level);
}
const api = { mosaic, flashes, satellite, cacheInfo, clearCache, ping: () => 1 };
export type AuxApi = typeof api;
self.onmessage = async (ev: MessageEvent<{ rid: number; fn: keyof AuxApi; args: unknown[] }>) => {
  const { rid, fn, args } = ev.data, post = (m: unknown, t: Transferable[] = []) => (self as unknown as Worker).postMessage(m, t);
  try { const r = await (api[fn] as (...a: unknown[]) => unknown)(...args); post({ rid, r }, r instanceof Float64Array ? [r.buffer] : r && typeof r === 'object' && 'box' in r && 'data' in r ? [(r as SatPicture).data.buffer as ArrayBuffer] : r && typeof r === 'object' && 'levels' in r ? (r as Mosaic).levels.map((l) => l.data.buffer as ArrayBuffer) : []); }
  catch (e) { post({ rid, error: e instanceof Error ? e.message : String(e) }); }
};
