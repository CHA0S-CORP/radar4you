/**
 * Links that open a whole view. The part before the first slash is the address the app always had, so old links read the
 * same: `#KTLX` is live, `#KTLX-201305202021` is archive (UTC). A full view adds a version and named parts:
 *
 *     #KTLX-201305202021/v1/m35.33,-97.5,9.5/pREF_0.5,SRV_0.5_2
 *
 * `m` is latitude, longitude and zoom. `p` has one entry for each map on screen (1, 2 or 4): product, tilt in degrees and,
 * unless it is the newest, the pass over that tilt. The time is that of the scan on screen, rounded up to the minute.
 *
 * A link never holds the person's location, saved markers or placefile addresses. The middle of the map can give the first
 * two away, so `viewFrom` leaves it out while the map follows the person or rests close to a private place.
 */
import { stationById } from './data/archive';
import { rangeAz } from './radar/geo';
import { PRODUCTS, type ProductId } from './render/palettes';

export interface PaneView { product: ProductId; el: number; /** -1 is the newest. */ pass: number }
export interface MapView { lat: number; lon: number; zoom: number }
export interface View { station: string; mode: 'live' | 'archive'; until?: number; map?: MapView; /** 1, 2 or 4 of them, which is also the layout. */ panes?: PaneView[] }
export type Link = { learn: true } | ({ learn?: false } & View);

const MAX = 300, FIRST = Date.UTC(1991, 5, 1), MINUTE = 60000, LAYOUTS = [1, 2, 4];
const NUM = '-?\\d{1,3}(?:\\.\\d{1,6})?', MAP = new RegExp(`^(${NUM}),(${NUM}),(\\d{1,2}(?:\\.\\d{1,3})?)$`), PANE = /^([A-Z]{2,6})_(-?\d{1,2}(?:\.\d{1,3})?)(?:_(\d{1,2}))?$/;
const within = (x: number, a: number, b: number) => Number.isFinite(x) && x >= a && x <= b;
const goodMap = (m: MapView) => within(m.lat, -85, 85) && within(m.lon, -180, 180) && within(m.zoom, 3, 15);
const goodPane = (p: PaneView) => PRODUCTS.some((x) => x.id === p.product) && within(p.el, -2, 90) && Number.isInteger(p.pass) && within(p.pass, -1, 30);
/** As few digits as say the same: 9.50 is 9.5, and never "-0" or "1e-7". */
const short = (x: number, digits: number) => String(+x.toFixed(digits) || 0);
const stamp = (t: number) => new Date(t).toISOString().slice(0, 16).replace(/[-:T]/g, '');

/** A time that exists, from the first radar data to now. A day of slack covers a clock that is wrong. */
function readStamp(d: string, now: number): number | null {
  const t = Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8), +d.slice(8, 10), +d.slice(10, 12));
  return within(t, FIRST, now + 86400000) && stamp(t) === d ? t : null;
}
function readMap(s: string): MapView | null {
  const m = MAP.exec(s), v = m && { lat: +m[1], lon: +m[2], zoom: +m[3] };
  return v && goodMap(v) ? v : null;
}
function readPanes(s: string): PaneView[] | null {
  const list = s.split(','); if (!LAYOUTS.includes(list.length)) return null;
  const out = list.map((x) => { const m = PANE.exec(x), p = m && { product: m[1] as ProductId, el: +m[2], pass: m[3] === undefined ? -1 : +m[3] }; return p && goodPane(p) ? p : null; });
  return out.every((p) => p !== null) ? out : null;
}
/**
 * What an address asks for, or null when it names no radar or time that exists. Never throws. A part that is broken, out of
 * range, repeated or from a later version is left out, and the rest still opens.
 */
export function decodeLink(hash: unknown, now = Date.now()): Link | null {
  if (typeof hash !== 'string' || hash.length > MAX) return null;
  if (/^#learn\b/.test(hash)) return { learn: true };
  // Some apps write the commas as %2C when a link passes through them
  let h = hash; if (h.includes('%')) { try { h = decodeURIComponent(h); } catch { return null; } }
  const [base, version, ...parts] = h.split('/'), m = /^#([A-Z]{4})(?:-(\d{12}))?$/.exec(base.toUpperCase()); if (!m || !stationById(m[1])) return null;
  const out: View = { station: m[1], mode: 'live' };
  if (m[2]) { const t = readStamp(m[2], now); if (t === null) return null; out.mode = 'archive'; out.until = t; }
  if (version !== 'v1') return out;
  const one = (k: string) => { const l = parts.filter((x) => x[0] === k); return l.length === 1 ? l[0].slice(1) : null; }, map = one('m'), panes = one('p');
  const at = map === null ? null : readMap(map), list = panes === null ? null : readPanes(panes); if (at) out.map = at; if (list) out.panes = list;
  return out;
}
/** The address for a view, starting with #. `centre: false` leaves out where the map is, with its zoom. Values that could not be read back are left out too. */
export function encodeLink(v: View, { centre = true }: { centre?: boolean } = {}): string {
  const base = `#${v.station}${v.mode === 'archive' && v.until !== undefined ? `-${stamp(v.until)}` : ''}`, parts: string[] = [];
  if (centre && v.map && goodMap(v.map)) {
    // No finer than the zoom shows: about a hundred meters close up, a kilometer from afar
    const { lat, lon, zoom } = v.map, d = zoom >= 9 ? 3 : 2; parts.push(`m${short(lat, d)},${short(lon, d)},${short(zoom, 1)}`);
  }
  if (v.panes && LAYOUTS.includes(v.panes.length) && v.panes.every(goodPane)) parts.push(`p${v.panes.map((p) => `${p.product}_${short(p.el, 2)}${p.pass < 0 ? '' : `_${p.pass}`}`).join(',')}`);
  return parts.length ? `${base}/v1/${parts.join('/')}` : base;
}

/** The little of the app's state that a link is made from. */
export interface Source {
  station: string; mode: 'live' | 'archive'; until: number; layout: 1 | 2 | 4; panes: PaneView[]; index: number; frames: { time: number; live?: boolean }[];
  follow: boolean; me: readonly [number, number] | null; markers: { at: readonly [number, number] }[];
}
/** Kilometers around a private place within which the middle of the map would give it away. */
export const PRIVATE_KM = 5;
/** Whether the middle of the map can be told to others. `past` is the last place the person was known to be, even with location off since. */
export function centreIsPrivate(s: Pick<Source, 'follow' | 'me' | 'markers'>, map: MapView, past: readonly (readonly [number, number])[] = []): boolean {
  return s.follow || [s.me, ...past, ...s.markers.map((m) => m.at)].some((p) => p && !(rangeAz(p[0], p[1], map.lat, map.lon).s > PRIVATE_KM));
}
/**
 * The view on screen. Live stays live on the newest scan. Stepped back, or with `pin`, it names that scan instead, which the
 * archive holds some minutes after it ends. `hidden` says that the middle of the map was left out to keep a place private.
 */
export function viewFrom(s: Source, map: MapView | null, { pin = false, past = [] }: { pin?: boolean; past?: readonly (readonly [number, number])[] } = {}): { view: View; hidden: boolean } {
  const f = s.frames[s.index], live = s.mode === 'live' && (!f || (!pin && s.index >= s.frames.length - 1)), hidden = !!map && centreIsPrivate(s, map, past);
  // Opening a time shows the last scan begun by then, so a time rounded down would show the one before
  const until = f ? Math.ceil(f.time / MINUTE) * MINUTE : s.until;
  return { hidden, view: { station: s.station, mode: live ? 'live' : 'archive', ...(!live && { until }), ...(map && !hidden && { map: { ...map, lon: ((((map.lon + 180) % 360) + 360) % 360) - 180 } }), panes: s.panes.slice(0, s.layout).map(({ product, el, pass }) => ({ product, el, pass })) } };
}
/** State to set for a link's maps. Panes the link does not show keep what they had. */
export function panesFrom(v: View, now: PaneView[]): { layout: 1 | 2 | 4; panes: PaneView[]; active: number } | null {
  return v.panes ? { layout: v.panes.length as 1 | 2 | 4, panes: now.map((p, i) => v.panes![i] ?? p), active: 0 } : null;
}
/** Full address of this page with a new hash. A query is dropped, since it is no part of the view. */
export const pageLink = (hash: string, at: { origin: string; pathname: string } = location) => `${at.origin}${at.pathname}${hash}`;

export async function copyLink(url: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(url); return true; } catch { /* not allowed, or the page is not on https */ }
  if (typeof document === 'undefined') return false;
  const back = document.activeElement as HTMLElement | null, t = document.createElement('textarea'); t.value = url; t.readOnly = true; t.style.cssText = 'position:fixed;opacity:0';
  // Outside an open dialog nothing can be focused, so the field goes inside it
  (back?.closest('dialog') ?? document.body).append(t); t.select();
  try { return document.execCommand('copy'); } catch { return false; } finally { t.remove(); back?.focus?.(); }
}
/** Opens the device's share sheet where there is one, else copies. Call it straight from a click. On 'failed', show the link to copy by hand. */
export async function shareLink(url: string, title = 'Radar4You'): Promise<'shared' | 'copied' | 'cancelled' | 'failed'> {
  if (typeof navigator.share === 'function') { try { await navigator.share({ title, url }); return 'shared'; } catch (e) { if ((e as Error)?.name === 'AbortError') return 'cancelled'; } }
  return (await copyLink(url)) ? 'copied' : 'failed';
}
