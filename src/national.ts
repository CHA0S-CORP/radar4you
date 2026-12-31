/**
 * Everything beyond the selected radar: neighbouring radars, the national composite and lightning.
 * Loaded pieces are kept by what they are, not by which request asked for them. For every frame `show` puts on the map
 * only the pieces whose time fits it, at once, and `refresh` fetches what is missing.
 */
import { create } from 'zustand';
import { engine, national } from './engine/client';
import { lightningFiles, MOSAIC_AGE, MOSAIC_FROM, mosaicAt, regionFor, stationById, stations, volumeAt, wrapLon, type Region, type Station, type VolumeRef } from './data/archive';
import { rangeAz } from './radar/geo';
import { feedOf, FEEDS, levelFor, type Box, type Feed, type FeedId, type Mosaic } from './radar/mosaic';
import type { Field, FieldGrid } from './radar/types';
import { isSilent, likelyEnd, loopRadars, nearFits, QUIET, type Around, type Part } from './radar/fit';
import { isColumn, product } from './render/palettes';
import { COVER, pxPerDeg } from './render/radarLayer';
import { maps } from './maps';
import { currentFrame, shownFrame, siteOf, useApp, viewTime, type Frame, type Neighbor } from './state';

type S = ReturnType<typeof useApp.getState>;
type Flash = S['flashes'][number];
const MAX = 12, get = () => useApp.getState(), set: typeof useApp.setState = (...a: unknown[]) => (useApp.setState as (...x: unknown[]) => void)(...a);
/** What is on the map around the selected radar, and what is missing. */
export const useAround = create<Around>(() => QUIET);
/** Phones and small machines get tighter limits. */
const SMALL = typeof matchMedia === 'function' && (matchMedia('(pointer: coarse)').matches || ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) < 4), CROPS = SMALL ? 40e6 : 140e6, GRIDS = SMALL ? 36e6 : 140e6;

/** Level II radars whose coverage reaches the current view, nearest the middle first. */
export function radarsInView(): Station[] {
  const m = maps.find(Boolean); if (!m || m.getZoom() < 5.6) return [];
  const b = m.getBounds(), c = m.getCenter(), pad = 1.3;
  return stations.filter((s) => s.kind === 'W' && s.lat > b.getSouth() - pad && s.lat < b.getNorth() + pad && s.lon > b.getWest() - pad * 1.25 && s.lon < b.getEast() + pad * 1.25)
    .map((s) => ({ s, d: rangeAz(c.lat, c.lng, s.lat, s.lon).s })).sort((a, z) => a.d - z.d).slice(0, MAX + 1).map((x) => x.s);
}
/** True when the primary radar alone fills the view. */
function covered(): boolean {
  const m = maps.find(Boolean); if (!m) return true;
  const b = m.getBounds(), id = get().station, s = siteOf(id), r = stationById(id)?.kind === 'T' ? 88 : COVER;
  return [[b.getNorth(), b.getWest()], [b.getNorth(), b.getEast()], [b.getSouth(), b.getWest()], [b.getSouth(), b.getEast()]].every(([a, o]) => rangeAz(s.lat, s.lon, a, o).s < r);
}

/* ---------- which time a frame stands for ---------- */
const atEdge = (s: S) => s.mode === 'live' && s.index >= s.frames.length - 1;
/** Time the surroundings must fit: now at the live edge, else the end of the scan. A live radar that went silent keeps its own time. */
export function refTime(s: S): number { const e = shownFrame(s)?.info?.end, now = Date.now(); return atEdge(s) && !isSilent(e, now) ? now : viewTime(s); }
/** End of each scan by id: the real one once it was whole, before that the likely one. */
const ends = new Map<string, number>();
/** The end moves twice while a scan arrives, and each time other files would fit it. Looking for the final end from the start fetches them once. A phone keeps some scans in part, and so do lessons: there the part is what counts. */
function endOf(s: S, f: Frame): number {
  const e = f.info?.end ?? f.time; if (s.mode !== 'archive' || s.lesson || s.drill || SMALL || !f.url) return e;
  if (f.info && !f.info.partial) { ends.set(f.id, e); return e; }
  let t = ends.get(f.id); if (t === undefined) { if (ends.size > 2000) ends.clear(); ends.set(f.id, (t = Math.max(e, likelyEnd(s.frames.map((x) => x.time), s.frames.indexOf(f))))); } return t;
}
interface At { key: string; t: number; live: boolean }
const here = (s: S): At => { const f = shownFrame(s), g = f?.info ? f : currentFrame(s), t = s.mode === 'archive' && g ? endOf(s, g) : refTime(s), live = atEdge(s) && !isSilent(shownFrame(s)?.info?.end, Date.now()); return { key: live ? 'now' : String(t), t, live }; };
const looping = (s: S) => s.playing || (s.making !== null && !(s.exportMotion === 'spin' && s.exportParts.vol && s.volume));
/** Scans a loop will show, starting at the playhead. */
const loopFrames = (s: S): Frame[] => { const n = s.frames.length; return Array.from({ length: n }, (_, k) => s.frames[(s.index + k) % n]).filter((f) => f.state === 'ready' && f.info); };
const atFrame = (s: S, f: Frame): At => { const t = endOf(s, f); return { key: String(t), t, live: false }; };

/* ---------- what is wanted for the view and panes ---------- */
interface Plan { loop: boolean; feeds: FeedId[]; wide: boolean; region: Region | null; box: Box; level: number; fields: Field[]; sites: Station[]; west: boolean; lightning: boolean; frames: At[] }
function planFor(s: S): Plan | null {
  const m = maps.find(Boolean); if (!m) return null;
  const b = m.getBounds(), c = m.getCenter(), panes = s.panes.slice(0, s.layout), loop = looping(s), full = covered(), now = here(s), frames = loop ? [now, ...loopFrames(s).map((f) => atFrame(s, f)).filter((x) => x.key !== now.key)] : [now];
  const region = regionFor({ lat: c.lat, lon: c.lng }, { west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() }), shift = wrapLon(c.lng) - c.lng;
  const feeds = s.layers.national && !full ? [...new Set(panes.map((p) => (isColumn(p.product) || p.el < 1.1 ? feedOf(product(p.product).field) : null)))].filter((f) => f !== null) : [], composite = !!region && now.t >= MOSAIC_FROM;
  // The composite looks after reflectivity in a loop: 1.6 MB a scan, where twelve radars would be 25 MB
  const low = s.layers.national ? panes.filter((p) => !isColumn(p.product) && p.el < 1.1 && !(full && product(p.product).group === 'Wind')) : [], fields = [...new Set(low.map((p) => product(p.product).field))].filter((f) => !(loop && f === 'REF' && composite && feeds.includes('REF')) && !(f === 'HCA' && !s.sounding));
  // Inside the selected radar's own range, others only fill the gaps, so a few are enough
  const most = loop ? Math.min(full ? 2 : MAX, loopRadars(frames.length, SMALL)) : full ? (SMALL ? 2 : 4) : SMALL ? 6 : MAX, w = (b.getEast() - b.getWest()) * 0.35, h = (b.getNorth() - b.getSouth()) * 0.35;
  return { loop, feeds, wide: s.layers.national && !full && m.getZoom() < 5.6, region, box: { west: b.getWest() + shift - w, east: b.getEast() + shift + w, south: b.getSouth() - h, north: b.getNorth() + h }, level: levelFor(pxPerDeg(m.getZoom()), region === 'HAWAII' || region === 'GUAM' ? 0.005 : 0.01), fields, sites: fields.length ? radarsInView().filter((x) => x.id !== s.station).slice(0, most) : [], west: wrapLon(c.lng) < -112 || wrapLon(c.lng) > 120, lightning: s.layers.lightning, frames };
}

/* ---------- loaded pieces ---------- */
interface Crop { m: Mosaic; box: Box; level: number; bytes: number }
interface Got<T> { v: T; at: number }
const crops = new Map<string, Crop>(), grids = new Map<string, { g: FieldGrid | null; bytes: number }>(), files = new Map<string, Float64Array>(), merged = new Map<string, Flash[]>();
/** Which file belongs to which time. `null` means there is none. */
const refs = { mosaic: new Map<string, Got<VolumeRef | null>>(), near: new Map<string, Got<VolumeRef | null>>(), flash: new Map<string, Got<VolumeRef[]>>() };
function trim<T>(m: Map<string, T>, size: (v: T) => number, max: number, keep: Set<string>) { let sum = 0; for (const v of m.values()) sum += size(v); for (const [k, v] of m) { if (sum <= max) break; if (keep.has(k)) continue; m.delete(k); sum -= size(v); } while (m.size > 4000) m.delete(m.keys().next().value!); }
const touch = <T,>(m: Map<string, T>, k: string): T | undefined => { const v = m.get(k); if (v !== undefined) { m.delete(k); m.set(k, v); } return v; };
const mosaicKey = (p: Plan, a: At, f: FeedId) => `${a.key}|${p.region}|${f}`, nearKey = (a: At, site: string) => `${a.key}|${site}`, flashKey = (p: Plan, a: At) => `${a.key}|${p.west}`, gridKey = (v: VolumeRef, f: Field, rev: number) => `${v.id}|${f}|${f === 'VELD' || f === 'ROT' || f === 'HCA' ? rev : 0}`;
const holds = (c: Crop | undefined, p: Plan, area: Box) => !!c && c.level <= p.level && c.box.west <= area.west && c.box.east >= area.east && c.box.south <= area.south && c.box.north >= area.north;
const viewBox = (p: Plan): Box => { const w = (p.box.east - p.box.west) * (0.35 / 1.7), h = (p.box.north - p.box.south) * (0.35 / 1.7); return { west: p.box.west + w, east: p.box.east - w, south: p.box.south + h, north: p.box.north - h }; };

/* ---------- small queues: a few at a time, newest wishes first, dropped when no longer wanted ---------- */
interface Job { key: string; run(): Promise<void>; stop?(): void }
const failed = new Map<string, { n: number; until: number }>();
let retry = 0;
function fail(key: string) { const n = (failed.get(key)?.n ?? 0) + 1, wait = Math.min(160000, 5000 * 2 ** n); failed.set(key, { n, until: Date.now() + wait }); clearTimeout(retry); const next = Math.min(...[...failed.values()].map((f) => f.until)) - Date.now(); retry = setTimeout(soon, Math.max(1000, next) + 50) as unknown as number; }
/** Failed last time, and not loaded since. */
const broken = (key: string) => failed.has(key);
const waiting = (key: string) => (failed.get(key)?.until ?? 0) > Date.now();
function queue(lanes: number) {
  let want: Job[] = []; const busy = new Map<string, Job>();
  const pump = () => { while (busy.size < lanes) { const i = want.findIndex((j) => !busy.has(j.key) && !waiting(j.key)); if (i < 0) return; const [j] = want.splice(i, 1); busy.set(j.key, j); j.run().then(() => { failed.delete(j.key); } , () => { if (busy.get(j.key) === j) fail(j.key); }).finally(() => { if (busy.get(j.key) === j) busy.delete(j.key); show(); pump(); }); } };
  return { set(jobs: Job[]) { want = jobs; const keys = new Set(jobs.map((j) => j.key)); for (const [k, j] of busy) if (!keys.has(k) && j.stop) { busy.delete(k); j.stop(); } pump(); } };
}
const qMosaic = queue(2), qNear = queue(4), qFlash = queue(3);

/** Volume ids are kept apart from the selected radar's scans in the engine. */
function nearJob(st: Station, v: VolumeRef, fields: Field[], rev: number, prio: number): Job {
  const id = `near-${v.id}`; let off = false;
  return { key: `${v.id}|${fields.join()}|${rev}`, stop: () => { off = true; void engine.prioritise({ [id]: 999 }); void engine.drop([id]).catch(() => {}); }, async run() {
    try {
      await engine.open(id, v.url, { lat: st.lat, lon: st.lon, alt: st.alt }, v.size, 'head', fields.every((f) => f === 'REF') ? 'REF' : 'VEL', prio);
      for (const f of fields) { const g = await engine.grid(id, f, 0, -1); grids.set(gridKey(v, f, rev), { g, bytes: g ? g.data.byteLength + g.lut.byteLength : 0 }); }
    } finally { if (!off) void engine.drop([id]).catch(() => {}); } // The grids are all that is needed; free the engine's copy
  } };
}
/** One request for files at a time per key, looked up again at the live edge. */
async function find<T>(m: Map<string, Got<T>>, key: string, a: At, load: () => Promise<T>): Promise<void> {
  const g = m.get(key); if (g && (a.live || Date.now() - a.t < 15 * 60000 ? Date.now() - g.at < 15000 : true)) return; if (waiting(key)) return;
  try { const v = await load(); m.delete(key); m.set(key, { v, at: Date.now() }); failed.delete(key); while (m.size > 3000) m.delete(m.keys().next().value!); } catch { fail(key); }
}

/* ---------- show what fits, now ---------- */
function show() {
  const s = get(), p = planFor(s), a = here(s); if (!p) return;
  const count = { done: 0, of: 0 };
  // Composite
  const mosaics: Partial<Record<FeedId, Mosaic>> = {}, parts: Partial<Record<FeedId, Part>> = {};
  for (const f of p.feeds) {
    const key = mosaicKey(p, a, f), q = refs.mosaic.get(key), r = q?.v && a.t - q.v.time > MOSAIC_AGE ? undefined : q, c = r?.v ? touch(crops, r.v.id) : undefined;
    if (!p.region || a.t < MOSAIC_FROM || (r && !r.v)) parts[f] = 'none'; else if (c) { if (c.m.w) mosaics[f] = c.m; parts[f] = 'ok'; } else parts[f] = broken(r?.v ? r.v.id : key) ? 'failed' : 'loading';
  }
  // Neighbours. A loop only shows radars that every scan has, so none of them blink
  const neighbors: Partial<Record<Field, Neighbor[]>> = {}; let pn: Part = 'off';
  if (p.fields.length) {
    const has = (x: At, st: Station, f: Field) => { const r = refs.near.get(nearKey(x, st.id)); return !!r && (!r.v || !nearFits(r.v.time, x.t, x.live) || grids.has(gridKey(r.v, f, s.envRev))); };
    let left = 0, bad = 0;
    for (const f of p.fields) {
      neighbors[f] = [];
      for (const st of p.sites) {
        const ready = (p.loop ? p.frames : [a]).every((x) => has(x, st, f)), v = refs.near.get(nearKey(a, st.id))?.v;
        if (!ready) { left++; if (broken(nearKey(a, st.id)) || (v && broken(`${v.id}|${p.fields.join()}|${s.envRev}`))) bad++; if (p.loop) continue; }
        const g = v && nearFits(v.time, a.t, a.live) ? touch(grids, gridKey(v, f, s.envRev))?.g : null; if (g) neighbors[f]!.push({ station: st.id, id: `near-${v!.id}`, time: v!.time, grid: g });
      }
    }
    pn = left ? (bad === left ? 'failed' : 'loading') : p.loop && !p.sites.length ? 'held' : 'ok';
  }
  // Lightning
  let flashes: Flash[] = [], pf: Part = 'off';
  if (p.lightning) {
    const key = flashKey(p, a), q = refs.flash.get(key), r = q && a.live && Date.now() - q.at > 90000 ? undefined : q, k = r && `${key}|${r.v.map((f) => f.id.slice(-20)).join()}`;
    if (r && r.v.every((f) => files.has(f.id))) {
      let out = merged.get(k!); if (!out) { out = []; for (const f of r.v) { const d = files.get(f.id)!; for (let i = 0; i < d.length; i += 4) if (d[i] > 12 && d[i] < 56) out.push({ lat: d[i], lon: d[i + 1], t: d[i + 2], e: d[i + 3] }); } merged.set(k!, out); if (merged.size > 64) merged.delete(merged.keys().next().value!); }
      flashes = out; pf = 'ok';
    } else pf = broken(key) || r?.v.some((f) => broken(f.id)) ? 'failed' : 'loading';
  }
  if (p.loop) for (const x of p.frames) {
    count.of++; const fl = refs.flash.get(flashKey(p, x));
    if ((!p.region || x.t < MOSAIC_FROM || p.feeds.every((f) => { const r = refs.mosaic.get(mosaicKey(p, x, f)); return r && (!r.v || crops.has(r.v.id)); })) && (!p.lightning || (fl && fl.v.every((f) => files.has(f.id)))) && p.fields.every((f) => p.sites.every((st) => { const n = refs.near.get(nearKey(x, st.id)); return n && (!n.v || !nearFits(n.v.time, x.t, x.live) || grids.has(gridKey(n.v, f, s.envRev))); }))) count.done++;
  }
  const same = (Object.keys({ ...neighbors, ...s.neighbors }) as Field[]).every((f) => { const x = neighbors[f] ?? [], y = s.neighbors[f] ?? []; return !!neighbors[f] === !!s.neighbors[f] && x.length === y.length && x.every((n, i) => n.grid === y[i].grid); });
  // Hold on to the arrays that did not change, so panes only redraw for a reason
  if (!same) for (const f of Object.keys(neighbors) as Field[]) { const x = neighbors[f]!, y = s.neighbors[f]; if (y && x.length === y.length && x.every((n, i) => n.grid === y[i].grid)) neighbors[f] = y; }
  const next = { ...(same ? {} : { neighbors }), ...(p.feeds.length === Object.keys(parts).length && [...new Set([...Object.keys(mosaics), ...Object.keys(s.mosaics)] as FeedId[])].some((f) => mosaics[f] !== s.mosaics[f]) ? { mosaics } : {}), ...(flashes !== s.flashes && (flashes.length || s.flashes.length) ? { flashes } : {}) }; if (Object.keys(next).length) set(next);
  const end = shownFrame(s)?.info?.end, was = useAround.getState(), seen = p.feeds.map((f) => parts[f]!), pm: Part = (['loading', 'failed', 'none', 'ok'] as const).find((x) => seen.includes(x)) ?? 'off', feeds = p.feeds.length === Object.keys(was.feeds).length && p.feeds.every((f) => was.feeds[f] === parts[f]) ? was.feeds : parts;
  const now: Around = { mosaic: pm, feeds, wide: p.wide, near: pn, lightning: pf, ...count, silent: atEdge(s) && isSilent(end, Date.now()) ? end! : null };
  if ((Object.keys(now) as (keyof Around)[]).some((k) => now[k] !== was[k])) useAround.setState(now);
}

/* ---------- fetch what is missing ---------- */
let run = 0, held: { id: string; since: number; t?: number } = { id: '', since: 0 };
export async function refreshNational() {
  const me = ++run, s = get(), p = planFor(s); if (!p) return; show();
  if (!s.frames.length) return;
  // The chosen radar comes first: nothing shares its line until its first picture is up, or three seconds have passed
  const first = s.frames[0].id; if (!s.frames.some((f) => f.state === 'ready' || f.state === 'failed')) { if (first !== held.id) held = { id: first, since: Date.now() }; const left = 3000 - (Date.now() - held.since); if (left > 0) { clearTimeout(held.t); held.t = setTimeout(soon, left) as unknown as number; return; } }
  await Promise.all(p.frames.flatMap((a) => [
    ...(p.region && a.t >= MOSAIC_FROM ? p.feeds.map((f) => find(refs.mosaic, mosaicKey(p, a, f), a, () => mosaicAt(a.t, p.region!, FEEDS[f].file, (FEEDS[f] as Feed).level))) : []),
    ...p.sites.map((st) => find(refs.near, nearKey(a, st.id), a, () => volumeAt(st.id, a.t))),
    ...(p.lightning ? [find(refs.flash, flashKey(p, a), a, () => lightningFiles(a.t, a.live ? 240000 : 120000, p.west))] : []),
  ]));
  if (me !== run) return;
  const mos: Job[] = [], near: Job[] = [], fl: Job[] = [], keepM = new Set<string>(), keepG = new Set<string>(), area = viewBox(p);
  // A long loop over a large map is kept a little coarser rather than over budget
  const cells = ((p.box.east - p.box.west) * (p.box.north - p.box.south)) / 1e-4 / (p.region === 'HAWAII' || p.region === 'GUAM' ? 0.25 : 1), level = Math.max(p.level, Math.min(4, Math.ceil(Math.log2(Math.max(1, (cells * 1.33 * p.frames.length * Math.max(1, p.feeds.length)) / CROPS)) / 2)));
  p.frames.forEach((a, n) => {
    for (const f of p.feeds) { const m = refs.mosaic.get(mosaicKey(p, a, f))?.v; if (!m) continue; keepM.add(m.id); if (!holds(crops.get(m.id), { ...p, level }, area)) mos.push({ key: m.id, run: async () => { const c = await national.mosaic(m.url, m.time, m.size, p.box, level, f, p.feeds.length) ?? { w: 0, h: 0, west: 0, north: 0, dx: 1, dy: 1, levels: [], time: m.time, scale: 1, offset: 0, pool: 'max' as const }; crops.delete(m.id); crops.set(m.id, { m: c, box: p.box, level, bytes: c.levels.reduce((z, l) => z + l.data.length, 0) }); trim(crops, (x) => x.bytes, CROPS, keepM); } }); }
    p.sites.forEach((st, i) => { const v = refs.near.get(nearKey(a, st.id))?.v; if (!v || !nearFits(v.time, a.t, a.live)) return; for (const f of p.fields) keepG.add(gridKey(v, f, s.envRev)); if (p.fields.some((f) => !grids.has(gridKey(v, f, s.envRev))) && !near.some((j) => j.key.startsWith(`${v.id}|`))) near.push(nearJob(st, v, p.fields, s.envRev, p.loop ? 30 + n + i / 10 : 4 + i / 10)); });
    if (p.lightning) for (const f of refs.flash.get(flashKey(p, a))?.v ?? []) if (!files.has(f.id) && !fl.some((j) => j.key === f.id)) fl.push({ key: f.id, run: async () => { files.set(f.id, await national.flashes(f.url, f.time, f.size)); trim(files, (x) => x.byteLength, 40e6, new Set()); } });
  });
  trim(grids, (x) => x.bytes, GRIDS, keepG); trim(crops, (x) => x.bytes, CROPS, keepM);
  qMosaic.set(mos); qNear.set(near); qFlash.set(fl); show();
}
/** Resolves when everything around the current frame has loaded or failed, so an export never pairs a scan with other data. */
export async function nationalReady(stop: () => boolean = () => false, limit = 25000) {
  const end = Date.now() + limit; void refreshNational();
  for (let k = 0; Date.now() < end && !stop(); k++) { await new Promise((r) => setTimeout(r, 40)); if (k % 25 === 24) void refreshNational(); show(); const a = useAround.getState(); if (k > 1 && ![a.mosaic, a.near, a.lightning].includes('loading')) break; }
}
let timer = 0;
function soon() { timer ||= setTimeout(() => { timer = 0; void refreshNational(); }, 200) as unknown as number; }
export function startNational() {
  useApp.subscribe((s, p) => {
    if (s.neighbors === p.neighbors && s.mosaics === p.mosaics && s.flashes === p.flashes && s.cursor !== p.cursor) return;
    const moved = s.index !== p.index || s.station !== p.station, wish = s.viewRev !== p.viewRev || s.layout !== p.layout || s.panes !== p.panes || s.envRev !== p.envRev || s.layers !== p.layers || looping(s) !== looping(p), scans = s.frames !== p.frames && s.frames.map((f) => `${f.id}${f.state === 'ready' ? f.info?.end : f.state === 'failed' ? '!' : ''}`).join() !== p.frames.map((f) => `${f.id}${f.state === 'ready' ? f.info?.end : f.state === 'failed' ? '!' : ''}`).join();
    if (moved || wish || scans) show();
    if (wish || scans || (moved && !(looping(s) && looping(p))) || s.station !== p.station) soon();
  });
  addEventListener('online', () => { failed.clear(); soon(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && get().mode === 'live') { show(); soon(); } });
  setInterval(() => { if (get().mode === 'live' && !document.hidden) soon(); }, 30000);
}
