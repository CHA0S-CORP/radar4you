import { SERVER } from './host';
import { offset, shifted, stormAt, stormIn } from './follow';
import { create } from 'zustand';
import { engine, engineEvents } from './engine/client';
import { SMALL } from './engine/small';
import { listAfter, listBefore, volumeAt, newestDir, nextDir, readDir, stationById, stations, type LiveVolume } from './data/archive';
import { activeHazards, outlineWatches, pastHazards, reports, type Hazard, type Report } from './data/hazards';
import { modelSounding, nearestSounding, TooFar, type Sounding } from './data/sounding';
import { parsePlacefile, type Placefile } from './data/placefile';
import { rangeAz } from './radar/geo';
import type { FeedId, Mosaic } from './radar/mosaic';
import type { Band } from './data/goes';
import type { AreaKind, Day, Discussion, Outlook } from './data/spc';
import type { Ob } from './data/obs';
import { startSurface } from './surface';
import { decodeLink, panesFrom, type MapView, type View } from './share';
import { maps } from './maps';
import type { Signature } from './radar/signatures';
import type { SwathTrack } from './radar/swath';
import { withRadarWind, type VadProfile } from './radar/vad';
import { partners, type DualGrid } from './radar/dualdoppler';
import type { CellScan, Field, FieldGrid, VolumeInfo } from './radar/types';
import { startNational } from './national';
import { DEFAULTS, givesAway, isColumn, isLoop, product, validPalette, type Palette, type ProductId } from './render/palettes';
import { full, setUtc, when } from './time';

export type LL = [lat: number, lon: number];
export interface Frame { id: string; time: number; url?: string; size?: number; full?: boolean; state: 'queued' | 'loading' | 'ready' | 'failed'; got: number; total: number; /** Added with "10 more". */ extra?: boolean; info?: VolumeInfo; cells?: Cell[]; /** Dual polarization signatures near its storms, and what could not be looked for. Only while that layer is on. */ signatures?: { hits: Signature[]; cannot: string[] }; rev: number; error?: string; live?: boolean }
export interface Cell extends CellScan { id: string; u?: number; v?: number }
export interface Pane { product: ProductId; el: number; pass: number }
export type Tool = 'pan' | 'section' | 'measure' | 'volume' | 'marker' | 'sounding';
export interface Layer { hazards: boolean; cells: boolean; tracks: boolean; reports: boolean; rings: boolean; crosshair: boolean; placefiles: boolean; national: boolean; lightning: boolean; sites: boolean; signatures: boolean; satellite: boolean; outlook: boolean; discussions: boolean; obs: boolean }
export interface PlaceSource { id: string; name: string; url?: string; on: boolean; data?: Placefile; error?: string }

export interface Neighbor { station: string; id: string; time: number; grid: FieldGrid }
/** Card opened by clicking something on the map. */
export interface Card { kind: 'site' | 'cell' | 'rotation' | 'report' | 'marker' | 'me' | 'place' | 'flash' | 'note'; id: string; at: LL; title: string; body: string; info?: string }
interface State {
  station: string; mode: 'live' | 'archive'; until: number; count: number;
  frames: Frame[]; index: number; playing: boolean; fps: number; status: string; problem: string | null;
  panes: Pane[]; layout: 1 | 2 | 4; active: number; linkTilt: boolean;
  smooth: boolean; opacity: number; motion: { dir: number; kt: number; auto: boolean }; palettes: Record<ProductId, Palette>;
  tool: Tool; section: [LL, LL] | null; measure: [LL, LL] | null; volume: { at: LL; half: number } | null; /** Scans whose part inside the 3D box is kept, with what was in them. 3D can play these after the rest had to leave memory. */ pieces: ReadonlyMap<string, VolumeInfo>; /** Map pictures kept from whole scans, by `stillKey`. A loop can show these after the rest of the scan had to leave memory. */ stills: ReadonlySet<string>; /** The 3D box moves along with a storm. */ boxFollows: boolean; /** That storm, how far from it the box middle is (km east and north), and whether it is gone from the scan on screen. */ boxStorm: { id: string; off: [number, number]; gone: boolean } | null; /** Look for signs of an updraft for the 3D views. */ updrafts: boolean; markers: { at: LL; name: string }[]; me: LL | null; gps: { acc: number; heading: number | null; speed: number | null; t: number } | null; /** Location is on and updating. */ chase: boolean; follow: boolean; locating: boolean; /** Location was offered once. */ asked: boolean; /** Radar the person chose. Null picks the nearest one. */ home: string | null; /** Opened from an address that names a radar. */ linked: boolean;
  cursor: LL | null; cell: string | null; hazard: string | null;
  layers: Layer; hazards: Hazard[]; /** 'ok' only when the list is known for the time on screen. Anything else must never read as "no warnings". */ hazardState: 'loading' | 'ok' | 'failed'; /** When live warnings last arrived. */ hazardsAt: number; hazardGaps: string[]; /** Live, with an older scan on screen: the warnings of that time. `hazards` stays the list of right now, which the alerts use. */ past: { t: number; list: Hazard[]; state: 'loading' | 'ok' | 'failed'; gaps: string[] } | null; reports: Report[]; sounding: Sounding | null; soundingError: string | null; envRev: number; places: PlaceSource[];
  /** The Sounding panel uses wind measured by the radar. */ radarWind: boolean; vad: VadProfile | null; /** The scan `vad` was measured in. */ vadOf: string; vadBusy: boolean; /** Wind arrows from two radars, for the scan on screen. `base` is the height of the radar, km. */ dual: { grid: DualGrid; partner: string; base: number } | null; dualNote: string; dualHeight: number;
  outlook: Outlook | null; outlookDay: Day; outlookKind: AreaKind; discussions: Discussion[]; spcNote: string; obs: Ob[]; obsNote: string;
  satBand: Band; satOpacity: number; /** The satellite picture on screen, or why there is none. */ satInfo: { time?: number; sat?: string; note: string } | null;
  neighbors: Partial<Record<Field, Neighbor[]>>; mosaics: Partial<Record<FeedId, Mosaic>>; flashes: { lat: number; lon: number; t: number; e: number }[]; card: Card | null; info: { key: string; x: number; y: number } | null; intro: boolean; /** Finished animation waiting to be saved. */ result: { url: string; name: string; bytes: number; frames: number; /** Which scans are missing, in words. */ left: string; video?: boolean } | null; /** So many scans at the end come after a question. They load whole only when on screen, as they are only played back. */ later: number; /** The save menu is open. */ maker: boolean; /** Progress of an animation being built, 0 to 1. */ making: number | null; exportParts: Record<'map' | 'scale' | 'vol' | 'sec' | 'snd' | 'storms', boolean>; exportMotion: 'time' | 'spin' | 'both'; exportAs: 'gif' | 'video'; /** Why the making stands still, in words. */ makingNote: string | null; /** The chase mode panel is open. `chase` only means that location is on. */ chasing: boolean;
  spot: { at: LL; sounding: Sounding | null; error: string | null } | null; soundingFrom: 'auto' | 'model' | 'balloon'; cache: { bytes: number; files: number; budget: number } | null; older: boolean;
  tab: 'storms' | 'warnings' | 'alerts' | 'environment' | 'layers' | 'colors' | null; help: boolean; learn: boolean; /** The tutorial is using the map. Nothing it changes is saved. 'head' loads only the lowest tilt. */ lesson: null | 'view' | 'head' | 'full'; /** The practice storm runs on the full page, so what the app works out by itself stays hidden. */ drill: boolean; nws: boolean; rail: boolean; imperial: boolean; /** Times in UTC instead of the browser's own zone. */ utc: boolean; now: number; /** Bumped when the map settles, for lists limited to what is in view. */ viewRev: number;
}
/** Storm motion used while no sounding is available. */
export const DEFAULT_MOTION = { dir: 240, kt: 30 };
const saved: Record<string, any> = (() => { try { const v = JSON.parse(localStorage.getItem('radar4you') ?? '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; } })();
/** A saved value, if it is usable. Settings can come from an older version or be damaged. */
const keepIf = <T>(k: string, ok: (v: any) => boolean, or: T): T => { try { return saved[k] !== undefined && ok(saved[k]) ? saved[k] : or; } catch { return or; } };
const bool = (v: unknown) => typeof v === 'boolean', within = (a: number, b: number) => (v: unknown) => typeof v === 'number' && v >= a && v <= b, site = (v: unknown) => typeof v === 'string' && !!stationById(v), point = (p: any) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);
const PANES: Pane[] = (['REF', 'SRV', 'RHO', 'ROT'] as const).map((product) => ({ product, el: 0.5, pass: -1 }));
export const useApp = create<State>(() => ({
  station: keepIf('home', site, keepIf('station', site, 'KTLX')), mode: 'live', until: Date.now(), count: keepIf('count', within(1, 60), 6),
  frames: [], index: 0, playing: false, fps: keepIf('fps', within(1, 60), 4), status: '', problem: null,
  panes: keepIf('panes', (v) => Array.isArray(v) && v.length === 4 && v.every((p) => p.product in DEFAULTS && Number.isFinite(p.el)), PANES),
  layout: keepIf('layout', (v) => [1, 2, 4].includes(v), 1), active: 0, linkTilt: keepIf('linkTilt', bool, true), smooth: keepIf('smooth', bool, false), opacity: keepIf('opacity', within(0.2, 1), 1),
  motion: { ...DEFAULT_MOTION, auto: true }, palettes: { ...DEFAULTS, ...Object.fromEntries(Object.entries(keepIf('palettes', (v) => !!v && typeof v === 'object', {}) as Record<string, any>).filter(([k, v]) => k in DEFAULTS && validPalette(v))) },
  tool: 'pan', section: null, measure: null, volume: null, pieces: new Map(), stills: new Set(), boxFollows: keepIf('boxFollows', bool, false), boxStorm: null, updrafts: keepIf('updrafts', bool, true), markers: keepIf('markers', (v) => Array.isArray(v) && v.every((m) => point(m?.at) && typeof m.name === 'string'), []), me: null, gps: null, chase: keepIf('chase', bool, false), follow: false, locating: false, asked: keepIf('asked', bool, false), home: keepIf('home', site, null), linked: false, cursor: null, cell: null, hazard: null,
  layers: { hazards: true, cells: true, tracks: true, reports: false, rings: false, crosshair: true, placefiles: true, national: true, lightning: true, sites: true, signatures: false, satellite: false, outlook: false, discussions: false, obs: false, ...keepIf('layers', (v) => !!v && typeof v === 'object' && Object.values(v).every(bool), {}) },
  radarWind: false, vad: null, vadOf: '', vadBusy: false, dual: null, dualNote: '', dualHeight: 0,
  outlook: null, outlookDay: 1, outlookKind: 'risk', discussions: [], spcNote: '', obs: [], obsNote: '',
  satBand: keepIf('satBand', (v) => ['visible', 'infrared', 'vapor'].includes(v), 'infrared'), satOpacity: 0.8, satInfo: null,
  neighbors: {}, mosaics: {}, flashes: [], card: null, info: null, intro: !saved.seen, result: null, maker: false, making: null, exportMotion: keepIf('exportMotion', (v) => ['time', 'spin', 'both'].includes(v), 'time'), exportAs: keepIf('exportAs', (v) => ['gif', 'video'].includes(v), 'gif'), makingNote: null, chasing: false, exportParts: { map: true, scale: true, vol: true, sec: true, snd: false, storms: false, ...keepIf('exportParts', (v) => !!v && typeof v === 'object' && Object.values(v).every(bool), {}) }, spot: null, soundingFrom: keepIf('soundingFrom', (v) => ['auto', 'model', 'balloon'].includes(v), 'auto'), cache: null, older: false,
  hazards: [], hazardState: 'loading', hazardsAt: 0, hazardGaps: [], past: null, reports: [], sounding: null, soundingError: null, envRev: 0, places: keepIf('places', (v) => Array.isArray(v) && v.every((p) => typeof p.url === 'string' && typeof p.name === 'string'), []) as PlaceSource[],
  /* The map comes first: the page always opens without a side panel */ tab: null, help: false, learn: /^#learn\b/.test(globalThis.location?.hash ?? ''), lesson: null, later: 0, drill: false, nws: false, rail: false, imperial: keepIf('imperial', bool, true), utc: keepIf('utc', bool, false), now: Date.now(), viewRev: 0,
}));
const set = useApp.setState, get = useApp.getState;
// First in line, so everything that draws after a change already writes the new way
setUtc(get().utc); useApp.subscribe((s) => setUtc(s.utc));
const KEEP = ['station', 'home', 'count', 'fps', 'panes', 'layout', 'linkTilt', 'smooth', 'opacity', 'markers', 'layers', 'imperial', 'utc', 'intro', 'palettes', 'places', 'soundingFrom', 'chase', 'asked', 'exportParts', 'exportMotion', 'exportAs', 'satBand', 'boxFollows', 'updrafts'] as const;
let saving = 0, forgotten = false;
/** Forget every saved setting. Nothing is saved after this, so the page has to be loaded again. */
export function resetSettings() { forgotten = true; try { localStorage.removeItem('radar4you'); } catch { /* storage unavailable */ } }
function saveSettings() {
  if (forgotten) return;
  clearTimeout(saving); saving = 0; if (get().lesson) return; const s = get(), { intro, palettes, places, ...rest } = Object.fromEntries(KEEP.map((k) => [k, s[k]])) as Pick<State, (typeof KEEP)[number]>;
  try { localStorage.setItem('radar4you', JSON.stringify({ ...rest, seen: !intro, palettes: Object.fromEntries(Object.entries(palettes).filter(([k, v]) => v !== DEFAULTS[k as ProductId])), places: places.filter((x) => x.url).map(({ id, name, url, on }) => ({ id, name, url, on })) })); } catch { /* storage unavailable or full */ }
}
useApp.subscribe((s, p) => { if (KEEP.some((k) => s[k] !== p[k])) saving ||= setTimeout(saveSettings, 250) as unknown as number; });
if (typeof addEventListener === 'function') addEventListener('pagehide', () => { if (saving) saveSettings(); });

const patch = (id: string, p: Partial<Frame>) => set((s) => ({ frames: s.frames.map((f) => (f.id === id ? { ...f, ...p } : f)) }));
let lastTick = 0;
engineEvents.progress = (id, got, total) => { const t = performance.now(); if (t - lastTick > 90) { lastTick = t; patch(id, { got, total }); } };
engineEvents.evicted = (id) => patch(id, { state: 'queued', got: 0, full: false });
// Out of room even close to the playhead: keep fewer whole scans from now on, or they would push each other out
engineEvents.slim = (info) => { const s = get(), d = Math.abs(s.frames.findIndex((f) => f.id === info.id) - centre()); if (d <= near) near = Math.max(1, d - 1); patch(info.id, { info, full: false }); void feedStills(); };
engineEvents.died = (more) => {
  if (!more) return set({ problem: 'Part of Radar4You stopped working. Reload the page to continue.', status: '' });
  gridCache.clear(); set((s) => ({ frames: s.frames.map((f) => (f.state === 'failed' ? f : { ...f, state: f.url ? 'queued' as const : 'loading' as const, full: false, got: 0 })) }));
  void loadSounding(); void fill();
};
/** Only the echo of a scan is here so far. It counts as not loaded yet for everything but the maps that show echo. */
const early = (f: Frame) => !!f.info?.early;
engineEvents.head = (info) => {
  const s = get(), f = s.frames.find((x) => x.id === info.id); if (info.early && (s.lesson || s.drill || s.panes.slice(0, s.layout).some((p) => product(p.product).group === 'Wind'))) return;
  if (f && !f.full && (f.state !== 'ready' || early(f))) { patch(info.id, { state: 'ready', info, rev: f.rev + 1 }); set({ status: '' }); }
};
/** Switch radar because the person asked for it. It stays chosen until they go back to automatic. */
export const chooseRadar = (station: string) => { const shut = stationById(station)?.kind === 'X'; if (!shut) set({ home: station }); return open({ station }).then(() => closedNote(station)); };
const closedNote = (id: string) => { if (stationById(id)?.kind === 'X' && get().mode === 'live') set({ problem: `${id} has closed, so it has no live scans. Choose Archive to see its past storms.` }); };
export const siteOf = (id: string) => { const s = stationById(id); return { lat: s?.lat ?? 35.33, lon: s?.lon ?? -97.28, alt: s?.alt ?? 300 }; };
export const currentFrame = (s = get()) => s.frames[s.index];
/** A live scan that has begun but has no finished sweep yet. The map still shows the one before. */
const bare = (f?: Frame) => !!f?.live && f.info?.tilts?.length === 0;
/** Newest frame at or before the playhead that can actually be drawn. */
export const shownFrame = (s: State): Frame | undefined => { for (let i = s.index; i >= 0; i--) if (s.frames[i]?.info && !(i && bare(s.frames[i]))) return s.frames[i].state === 'ready' ? s.frames[i] : undefined; return undefined; };
/** Time for the clock: the scan on the map, or the chosen one while it is still on its way. */
export const clockTime = (s: State): number | undefined => { const f = currentFrame(s); return f && !f.live && !f.info ? f.time : shownFrame(s)?.info?.time ?? f?.time; };
/** Can this scan be drawn on every map as they are set, and in 3D and the slice when they are open? One with only its lowest tilt has no higher tilts, no whole storm products and no 3D yet. */
export const drawable = (s: Pick<State, 'panes' | 'layout' | 'volume' | 'section'> & Partial<Pick<State, 'pieces' | 'stills' | 'envRev' | 'mode' | 'frames' | 'lesson' | 'drill'>>, f: Frame) => f.state === 'ready' && (!!f.live || !f.info?.partial || ((!s.volume || !!s.pieces?.has(f.id)) && !s.section && s.panes.slice(0, s.layout).every((p) => isLoop(p.product) || (!isColumn(p.product) && f.info!.tilts.some((t) => Math.abs(t.el - p.el) <= 0.3)) || (!!s.stills?.size && s.stills.has(stillKey(s as State, p, f))))));
/** The scan the storm markers belong to. A live scan has no storms until it is finished, so the one before it stands in, with its own times. */
export const stormFrame = (s: State): Frame | undefined => { const f = shownFrame(s), b = s.frames[s.index - 1]; return f?.cells ? f : b?.cells && b.info ? b : undefined; };


/* ---------- session: one station + time span. A token cancels stale async work. ---------- */
/** Hints to the engine. Nothing waits for them, and it does no harm if one is lost. */
const tell = (p?: Promise<unknown>) => { p?.catch(() => {}); };
let session = 0;
export async function open(o: { station?: string; mode?: 'live' | 'archive'; until?: number; count?: number; later?: number }) {
  const token = ++session, prev = get();
  const next = { station: prev.station, mode: prev.mode, until: prev.until, count: prev.count, later: 0, ...o };
  if (next.mode === 'live') next.until = Date.now();
  tell(engine.drop?.(prev.frames.map((f) => f.id))); gridCache.clear(); dropStills(); near = NEAR; fed.clear(); later.clear();
  const moved = next.station !== prev.station;
  set({ ...next, frames: [], index: 0, playing: false, problem: null, status: 'Finding scans', cell: null, hazard: null, hazards: [], reports: [], ...(moved || o.until ? { section: null, volume: null, measure: null } : {}), card: null, spot: null, flashes: [], mosaics: {}, neighbors: {} });
  writeHash();
  refreshHazards(token);
  loadSounding(token);
  try {
    // A live radar can start from the live feed alone, so a failed archive listing does not stop it
    const refs = await listBefore(next.station, next.until, next.count).catch((e) => { again('list', token, () => void relist(token)); if (next.mode === 'live') return []; throw e; });
    if (token !== session) return;
    if (!refs.length && next.mode === 'archive') throw new Error(`${next.station} has no archived scans around ${full(next.until)}. Try another time or radar.`);
    // The nearest scans before the time asked for are shown, but never as if they were from that time
    if (next.mode === 'archive' && refs.length && next.until - refs[refs.length - 1].time > 1800000) set({ problem: `${next.station} has no scans in the archive from ${full(refs[refs.length - 1].time)} to ${full(Math.min(next.until, Date.now()))}. These are the last ones before that.` });
    set({ frames: refs.map((r) => ({ ...r, state: 'queued', got: 0, total: r.size, rev: 0 })), index: Math.max(0, refs.length - 1 - next.later), status: refs.length ? 'Loading scans' : 'Waiting for the live feed' });
    if (next.mode === 'live') void live(token);
    await fill(token);
  } catch (e) { if (token === session) set({ problem: (e as Error).message, status: '' }); }
}
/** The list of scans failed at first: ask again and slip the answer in around whatever live has already shown. */
async function relist(token: number) {
  try {
    const s = get(), refs = await listBefore(s.station, s.until, s.count); if (token !== session) return; settled('list');
    if (!refs.length && !get().frames.length && s.mode === 'archive') return set({ problem: `${s.station} has no archived scans around that time. Try another time or radar.` });
    set((x) => {
      const add = refs.filter((r) => !x.frames.some((f) => Math.abs(f.time - r.time) < 3000)).map((r) => ({ ...r, state: 'queued' as const, got: 0, total: r.size, rev: 0 })), on = x.frames[x.index]?.id, frames = [...add, ...x.frames].sort((a, b) => a.time - b.time);
      return { frames, index: Math.max(0, on ? frames.findIndex((f) => f.id === on) : frames.length - 1), problem: null };
    });
    await fill(token);
  } catch { again('list', token, () => void relist(token)); }
}
/**
 * Two waves share one download queue: first the lowest tilt of every scan, nearest the playhead first, so the loop
 * runs early; then whole volumes around the playhead for storm detection, 3D and upper tilts.
 */
/** How far from the playhead scans are loaded whole. On a computer that is all of them, until memory says otherwise (see `slim`); a phone saves data. */
const NEAR = SMALL ? 2 : Infinity; let near = NEAR, anchor = '';
/** The scan the loading works outwards from. It stays put while a loop plays. */
function centre() { const s = get(); if (!s.playing || !s.frames.some((f) => f.id === anchor)) anchor = s.frames[s.index]?.id ?? ''; return s.frames.findIndex((f) => f.id === anchor); }
/** Try a failed job again later: 10 s, then 20, 40, 80 and 160. Dropped when the radar changes, restarted when the network returns. */
const waits = new Map<string, { n: number; t: number; token: number; run: () => void }>();
function again(name: string, token: number, run: () => void) {
  if (token !== session) return;
  const w = waits.get(name), n = w && w.token === token ? w.n + 1 : 0; if (w) clearTimeout(w.t); if (n > 4) return;
  waits.set(name, { n, token, run, t: setTimeout(() => { if (token === session) run(); }, 10000 * 2 ** n) as unknown as number });
}
const settled = (name: string) => { const w = waits.get(name); if (w) { clearTimeout(w.t); waits.delete(name); } };
/** Scans on screen whose upper tilts could not be loaded, and when to try again. Without it every step would ask for them all anew. */
const later = new Map<string, number>(), rests = (id: string) => (later.get(id) ?? 0) > Date.now();
/** Put failed scans back in the queue. */
export function retryFailed(id?: string) {
  later.clear();
  set((s) => ({ frames: s.frames.map((f) => (f.state === 'failed' && (!id || f.id === id) ? { ...f, state: 'queued' as const, error: undefined } : f)) })); void fill();
}
let filling = 0, busy = 0;
/** Scans are still on their way. */
export const loading = () => busy > 0;
export async function fill(token = session) {
  const mine = ++filling, ok = () => token === session && mine === filling, dist = (i: number) => Math.abs(i - centre());
  const priorities = () => { const c = centre(), d = get().frames.map((f, i) => [f, Math.abs(i - c)] as const); tell(engine.prioritise?.(Object.fromEntries(d.map(([f, n]) => [f.id, n === 0 ? (f.state === 'ready' && !early(f) ? 3 : 0) : f.state === 'ready' && !early(f) ? 20 + n : 1 + n / 100])), Object.fromEntries(d.map(([f, n]) => [f.id, n])))); };
  busy++; try {
  priorities();
  const wave = async (lanes: number, want: 'head' | 'full', pick: (f: Frame, away: number) => boolean) => {
    const taken = new Set<string>();
    await Promise.all(Array.from({ length: lanes }, async () => {
      for (;;) {
        if (!ok()) return;
        const s = get(), c = centre(), f = s.frames.map((x, i) => [x, Math.abs(i - c)] as const).filter(([x, d]) => x.url && !taken.has(x.id) && !(x.state === 'ready' && rests(x.id)) && pick(x, d)).sort((a, b) => a[1] - b[1])[0]?.[0];
        if (!f) return;
        taken.add(f.id); const i = s.frames.indexOf(f), had = f.state === 'ready';
        if (!had) patch(f.id, { state: 'loading' });
        try {
          const info = await engine.open(f.id, f.url!, siteOf(s.station), f.size ?? 0, want, 'VEL', dist(i) === 0 ? (had ? 3 : 0) : want === 'head' ? 1 + dist(i) / 100 : 20 + dist(i));
          if (token !== session) return;
          if (info.partial) { const c = get().frames.find((x) => x.id === f.id); if (c && (c.state !== 'ready' || early(c))) patch(f.id, { state: 'ready', info, rev: c.rev + 1 }); }
          else if (!get().frames.find((x) => x.id === f.id)?.full) await ready(token, f.id, info);
        } catch (e) { if (token === session && String(e).indexOf('stopped') < 0) { if (get().frames.find((x) => x.id === f.id)?.state === 'ready') later.set(f.id, Date.now() + 10000); else patch(f.id, { state: 'failed', error: /Failed to fetch|NetworkError|Load failed/.test(String(e)) ? navigator.onLine === false ? 'You are offline.' : 'The radar archive could not be reached.' : (e as Error).message }); } }
      }
    }));
  };
  // The scan on screen goes straight to a full load; its low tilt still appears first
  const lite = get().lesson === 'head';
  // On a phone line four scans at once would keep the first map of a lesson question waiting for all of them
  if (SMALL && get().lesson) await wave(1, 'head', (f, d) => !d && !f.full && f.state !== 'ready' && f.state !== 'failed');
  await Promise.all([wave(1, lite ? 'head' : 'full', (f, d) => !d && !f.full && (!lite || f.state !== 'ready')), wave(4, 'head', (f, d) => d > 0 && (f.state === 'queued' || f.state === 'loading' || early(f)))]);
  if (!ok()) return;
  if (lite) { set({ status: '' }); return; }
  priorities();
  await wave(2, 'full', (f, d) => !f.full && f.state !== 'failed' && (!d || get().frames.indexOf(f) < get().frames.length - get().later) && d <= near);
  if (!ok()) return;
  const s = get(), bad = s.frames.filter((f) => f.state === 'failed');
  set({ status: '', ...(!bad.length && s.problem?.startsWith('None of these scans') ? { problem: null } : {}), ...(bad.length && bad.length === s.frames.length ? { problem: `None of these scans could be read. ${bad[0].error}` } : {}) });
  if (s.frames.some((f, i) => f.url && !/no longer on the server|no readable radar/.test(f.error ?? '') && (f.state === 'failed' || (!f.full && dist(i) <= near)))) again('scans', token, () => retryFailed()); else settled('scans');
  void engine.cacheInfo().then((c) => set({ cache: c }), () => {});
  } finally { busy--; }
}
/** Load one scan completely, wherever the playhead is, and find its storms. Used to make animations. False when that is not possible. */
export async function loadWhole(id: string): Promise<boolean> {
  const token = session, now = () => (token === session ? get().frames.find((f) => f.id === id) : undefined), f = now(), done = (x = now()) => !!x?.full && x.state === 'ready' && !!x.cells;
  if (!f || done()) return !!f;
  try {
    // A scan already in memory only lacks its storms, which are on their way
    if (!f.full) { if (!f.url) return false; const info = await engine.open(id, f.url, siteOf(get().station), f.size ?? 0, 'full', 'VEL', 0); if (now() && !now()!.full) await ready(token, id, info); }
    for (let n = 0; n < 200 && now()?.full && !done(); n++) await sleep(50);
  } catch (e) { const x = now(); if (x && x.state !== 'ready') patch(id, { state: 'failed', error: (e as Error).message }); }
  return done();
}
/** Add earlier scans in front of the loop, or later ones after it when looking at the past. */
export async function loadMore(n: number, dir: -1 | 1 = -1) {
  const s = get(), token = session, first = s.frames[0], last = s.frames[s.frames.length - 1]; if (!first || s.older) return;
  set({ older: true });
  try {
    const refs = dir < 0 ? await listBefore(s.station, first.time - 2000, n) : await listAfter(s.station, last.time + 2000, n); if (token !== session) return;
    if (!refs.length) set({ problem: dir < 0 ? 'There are no earlier scans for this radar in the days before.' : 'There are no later scans yet.' });
    else set((x) => { const add = refs.map((r) => ({ ...r, state: 'queued' as const, got: 0, total: r.size, rev: 0, extra: true })); return { frames: dir < 0 ? [...add, ...x.frames] : [...x.frames, ...add], index: x.index + (dir < 0 ? add.length : 0), ...(dir > 0 && { until: refs[refs.length - 1].time + 1000 }) }; });
    void fill(token);
  } catch (e) { if (token === session) set({ problem: `More scans could not be listed. ${(e as Error).message}` }); }
  finally { set({ older: false }); }
}
async function ready(token: number, id: string, info: VolumeInfo) {
  if (token !== session) return tell(engine.drop?.([id]));
  const rev = (get().frames.find((f) => f.id === id)?.rev ?? 0) + 1;
  for (const k of gridCache.keys()) if (k.startsWith(id + '|')) gridCache.delete(k);
  patch(id, { state: 'ready', info, rev, full: !info.partial, signatures: undefined });
  if (!info.partial) { const cells = await engine.cells(id); if (token === session) { patch(id, { cells: cells as Cell[] }); track(); void sign([id]); } }
}
/** The radar named in a Level II header, for files that were renamed. Compressed files do not show it. */
export function fileSite(name: string, b: Uint8Array): string | undefined {
  const head = String.fromCharCode(...b.subarray(0, 24)), id = /^(AR2V|ARCHIVE2)/.test(head) ? head.slice(20) : '', named = /([A-Z]{4})\d{8}_\d{6}/.exec(name)?.[1] ?? '';
  return [id, named].find((x) => stationById(x));
}
/** Opens a file. What is on screen stays until the file has been read, so one that is not radar data costs nothing. */
export async function loadFile(name: string, bytes: Uint8Array) {
  const was = session, id = `${name}#${Date.now()}`, guess = fileSite(name, bytes) ?? get().station; let info: VolumeInfo;
  set({ status: `Reading ${name}`, problem: null });
  try { info = await engine.loadBytes(id, bytes, siteOf(guess)); } catch (e) { if (was === session) set({ status: '', problem: `${name} was not opened. ${(e as Error).message}` }); return; }
  if (was !== session) return tell(engine.drop?.([id]));
  // Newer files carry the radar's own position, which settles it
  const station = stations.find((s) => rangeAz(s.lat, s.lon, info.site.lat, info.site.lon).s < 3)?.id ?? guess, token = ++session, prev = get();
  tell(engine.drop?.(prev.frames.map((f) => f.id))); gridCache.clear(); dropStills();
  set({ station, mode: 'archive', until: info.time + 60000, frames: [{ id, time: info.time, state: 'loading', got: 0, total: bytes.length, rev: 0 }], index: 0, playing: false, cell: null, hazard: null, hazards: [], reports: [], card: null, spot: null, flashes: [], mosaics: {}, neighbors: {}, ...(station !== prev.station && { section: null, volume: null, measure: null }) });
  writeHash();
  await ready(token, id, info); if (token !== session) return;
  set({ status: '' }); refreshHazards(token); loadSounding(token);
}

/* ---------- live feed: append sweeps as the antenna completes them ---------- */
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Live scans to keep. Nothing added with "10 more", nothing after it, and not the scan on screen is ever let go. */
function trimmed(frames: Frame[], index: number, max: number) { if (frames.some((f) => f.extra)) return frames; return frames.slice(Math.max(0, Math.min(frames.length - max, index))); }
/** A finished live volume is also in the archive a second later. Knowing where makes it possible to load it again. */
async function archived(token: number, station: string) {
  await sleep(5000);
  const need = get().frames.filter((f) => f.live && f.full && !f.url); if (token !== session || !need.length) return;
  const refs = await listBefore(station, need[need.length - 1].time + 1000, need.length + 2).catch(() => []); if (token !== session) return;
  for (const f of need) { const r = refs.find((x) => Math.abs(x.time - f.time) < 3000); if (r) patch(f.id, { url: r.url, size: r.size, total: r.size }); }
}
async function live(token: number) {
  const { station } = get();
  let dir = 0, seen = new Set<string>(), misses = 0, done = '', size = 0, fed = Date.now();
  const next = (stamp: string) => { done = stamp; dir = nextDir(dir); seen = new Set(); size = 0; fed = Date.now(); void archived(token, station); };
  while (token === session) {
    try {
      if (!dir) { dir = await newestDir(station); if (!dir) { await sleep(20000); continue; } }
      const v: LiveVolume | null = await readDir(station, dir);
      if (token !== session) return;
      if (v && v.stamp <= done) { dir = nextDir(dir); seen = new Set(); await sleep(4000); continue; }
      if (v && Date.now() - v.time < 3600000) {
        misses = 0;
        // The session is part of the name, so a load left over from before a restart cannot touch this one
        const id = `live-${station}-${v.stamp}-${token}`, fresh = v.chunks.filter((c) => !seen.has(c)), known = get().frames.some((f) => !f.live && Math.abs(f.time - v.time) < 3000);
        if (known) v.done = true; // the archive only holds finished volumes
        if (v.chunks.length !== size) { size = v.chunks.length; fed = Date.now(); }
        else if (!v.done && Date.now() - fed > 180000) {
          // Some volumes never get their last piece. Once the next one has begun, this one is as complete as it will be
          fed = Date.now() - 150000; const n = await readDir(station, nextDir(dir)); if (token !== session) return;
          if (n && n.time > v.time) v.done = true;
        }
        if ((fresh.length || v.done) && !known) {
          const isNew = !get().frames.some((f) => f.id === id);
          if (isNew) set((s) => {
            const follow = s.index >= s.frames.length - 1, all = [...s.frames, { id, time: v.time, state: 'loading', got: 0, total: 0, rev: 0, live: true } as Frame], frames = trimmed(all, follow ? all.length - 1 : s.index, Math.max(s.count, 2)), cut = all.length - frames.length;
            if (cut) tell(engine.drop?.(all.slice(0, cut).map((f) => f.id)));
            return { frames, index: follow ? frames.length - 1 : s.index - cut };
          });
          try { const info = await engine.append(id, fresh, siteOf(station), v.done, seen.size); fresh.forEach((c) => seen.add(c)); await ready(token, id, info); }
          catch (e) {
            if (/chunks are missing/.test(String(e))) { seen = new Set(); await sleep(500); continue; }
            if (v.done && /no readable|No complete sweeps/.test(String(e))) patch(id, { state: 'failed', error: 'This scan ended before it held a complete sweep.' });
            else if (!/No complete sweeps/.test(String(e))) throw e;
          }
        }
        if (v.done) { next(v.stamp); await sleep(4000); continue; }
      } else if (++misses > 20) { dir = 0; misses = 0; }
      await sleep(6000);
    } catch (e) { if (token === session) set({ status: `Live feed interrupted, retrying (${(e as Error).message})` }); await sleep(15000); if (token === session) set({ status: '' }); }
  }
}

/* ---------- grids ---------- */
/** Which repeat of a tilt to draw when none was picked: the newest one in the newest live scan, the first one everywhere else. Then every slot shows the time it is named after, a loop moves in even steps, and the maps agree with the 3D view. -1 means the newest. */
export const sweepOf = (s: Pick<State, 'mode' | 'frames' | 'lesson' | 'drill'>, p: Pick<Pane, 'pass'>, f?: Frame): number => (p.pass >= 0 ? p.pass : /* these were written around the newest one */ s.lesson || s.drill ? -1 : f && s.mode === 'live' && (f.live || f === s.frames[s.frames.length - 1]) ? -1 : 0);
const gridCache = new Map<string, FieldGrid | null>();
export async function gridFor(s: State, p: Pane): Promise<{ grid: FieldGrid | null; frame: Frame; /** Why there is no grid, when it is not simply missing from the scan. */ why?: string } | null> {
  const def = product(p.product); if (s.drill && givesAway(p.product)) throw new Error('Hidden during the practice storm, because it would give the answer away');
  if (isLoop(p.product)) return loopGrid(s, p.product);
  for (let i = s.index; i >= Math.max(0, s.index - (s.frames[s.index]?.live ? 2 : 0)); i--) {
    const f = s.frames[i];
    if (!f?.info) continue;
    if (f.state !== 'ready') return null;
    if (!f.live && f.info.partial) { const g = stills.get(stillKey(s, p, f)); if (g !== undefined) return { grid: g, frame: f }; }
    if (!f.live && f.info.partial && isColumn(p.product)) return null;
    if (p.product === 'HCA' && !s.sounding) return { grid: null, frame: f, why: s.soundingError ? 'Echo type needs the freezing level, and no sounding could be loaded' : 'Echo type waits for the freezing level' };
    const ts = f.info.tilts; if (!ts.length) continue;
    let k = 0; ts.forEach((t, j) => { if (Math.abs(t.el - p.el) < Math.abs(ts[k].el - p.el)) k = j; });
    // A scan in progress may not have reached this tilt yet: keep showing the last one that did
    if (f.info.partial && (isColumn(p.product) || Math.abs(ts[k].el - p.el) > 0.3)) continue;
    const key = `${f.id}|${f.rev}|${s.envRev}|${def.field}|${isColumn(p.product) ? 0 : k}|${sweepOf(s, p, f)}`;
    if (!gridCache.has(key)) {
      const g = await engine.grid(f.id, def.field, k, sweepOf(s, p, f));
      gridCache.set(key, g);
      while (gridCache.size > Math.max(48, Math.min(200, s.frames.length * s.layout + 12))) gridCache.delete(gridCache.keys().next().value!);
    } else { const g = gridCache.get(key)!; gridCache.delete(key); gridCache.set(key, g); }
    return { grid: gridCache.get(key)!, frame: f };
  }
  return null;
}
/* ---------- maps that need whole scans, for loops that do not fit in memory ---------- */
const stills = new Map<string, FieldGrid | null>(), STILLS = 2.5e8;
/** Names the picture a map wants from a scan. The tilt goes by its angle, because its number changes when a scan is cut down. */
export const stillKey = (s: State, p: Pane, f: Frame) => `${f.id}|${s.envRev}|${product(p.product).field}|${isColumn(p.product) ? '' : p.el}|${sweepOf(s, p, f)}`;
function dropStills() { stills.clear(); if (get().stills.size) set({ stills: new Set() }); }
let stilling = false;
/** Once scans had to be cut down to their lowest tilt, whole-storm products and higher tilts would be missing from most of a loop. So every scan is loaded once, the pictures on screen are kept, and the rest may go again. */
async function feedStills() {
  if (stilling || SMALL || near === Infinity) return; stilling = true; const token = session, tries = new Map<string, number>(), size = (g: FieldGrid | null) => (g ? g.data.byteLength + g.lut.byteLength : 0);
  try {
    for (;;) {
      const s = get(); if (token !== session || s.lesson || s.drill) return; if (busy) { await sleep(200); continue; }
      const c = centre(), lacks = (f: Frame) => s.panes.slice(0, s.layout).filter((p) => !isLoop(p.product) && !(p.product === 'HCA' && !s.sounding) && (isColumn(p.product) || Math.abs(f.info!.tilts[0].el - p.el) > 0.3) && !stills.has(stillKey(s, p, f)));
      const f = s.frames.map((x, i) => ({ x, d: Math.abs(i - c) })).filter(({ x }) => x.info?.tilts.length && x.state === 'ready' && !x.live && (x.full || x.url) && (tries.get(x.id) ?? 0) < 3 && lacks(x).length).sort((a, b) => +!!b.x.full - +!!a.x.full || a.d - b.d)[0]?.x; if (!f) return;
      if (!f.full) { tries.set(f.id, (tries.get(f.id) ?? 0) + 1); await loadWhole(f.id); continue; }
      for (const p of lacks(f)) {
        const key = stillKey(s, p, f), r = await gridFor({ ...s, index: s.frames.indexOf(f) }, p).catch(() => null), x = get().frames.find((q) => q.id === f.id); if (token !== session) return;
        // It can leave memory while the picture is being made, and what is left of it would give another one
        if (!r || !x?.full || x.rev !== f.rev) { tries.set(f.id, (tries.get(f.id) ?? 0) + 1); break; }
        stills.set(key, r.grid);
      }
      const now = get(), on = new Set(now.frames.flatMap((q) => now.panes.slice(0, now.layout).map((p) => stillKey(now, p, q)))); let sum = 0; for (const g of stills.values()) sum += size(g);
      for (const [k, g] of stills) { if (sum <= STILLS) break; if (!on.has(k)) { stills.delete(k); sum -= size(g); } } set({ stills: new Set(stills.keys()) }); if (sum > STILLS) return;
    }
  } finally { stilling = false; if (token !== session) void feedStills(); }
}
useApp.subscribe((s, p) => { if (s.panes !== p.panes || s.layout !== p.layout || s.envRev !== p.envRev || s.frames.length !== p.frames.length) void feedStills(); });
/* ---------- products built from the whole loop ---------- */
const loopKeys = new WeakMap<Frame[], string>();
/** Changes whenever a loop product has to be built again. */
export function loopKey(s: State): string { let k = loopKeys.get(s.frames); if (k === undefined) loopKeys.set(s.frames, (k = s.frames.map((f) => `${f.id}:${f.rev}${f.full ? 'w' : ''}${f.cells?.map((c) => c.id).join('') ?? ''}`).join())); return `${k}|${s.envRev}`; }
async function loopGrid(s: State, field: 'HSWATH' | 'RSWATH' | 'RAIN'): Promise<{ grid: FieldGrid | null; frame: Frame; why?: string } | null> {
  const frame = shownFrame(s); if (!frame?.info) return null;
  const key = `loop|${field}|${loopKey(s)}`; void feedLoop();
  if (!gridCache.has(key)) {
    const byId = new Map<string, SwathTrack>(), ids = s.frames.filter((f) => f.info).map((f) => f.id);
    for (const f of s.frames) for (const c of f.cells ?? []) if (c.id) { const k = byId.get(c.id) ?? { id: c.id, pts: [] }; k.pts.push({ t: c.t ?? f.info!.time, lat: c.lat, lon: c.lon }); byId.set(c.id, k); }
    const g = await engine.loop(field, ids, frame.info.site, [...byId.values()]); for (const k of gridCache.keys()) if (k.startsWith(`loop|${field}|`)) gridCache.delete(k); gridCache.set(key, g);
  }
  const grid = gridCache.get(key)!;
  return { grid, frame, why: grid ? undefined : field === 'RAIN' ? 'Rain total needs two scans at most 15 minutes apart' : field === 'HSWATH' ? 'Hail swath needs a whole scan, and none is loaded yet' : 'Rotation tracks need a scan with wind, and none is loaded yet' };
}
let feeding = false;
/** Whole scans already loaded for a loop product. One that still gives nothing never will, so it is not loaded again until the product is shown anew. */
const fed = new Set<string>();
/** Loads, one at a time, the scans the loop products on screen still lack. */
async function feedLoop() {
  if (feeding) return; feeding = true; const token = session, bad = new Set<string>();
  try {
    for (;;) {
      const s = get(), site = shownFrame(s)?.info?.site, shown = [...new Set(s.panes.slice(0, s.layout).map((p) => p.product).filter(isLoop))]; if (token !== session || !site || !shown.length) return;
      // A new sounding changes hail and rotation, so it is worth waiting for
      if (busy || (!s.sounding && !s.soundingError)) { await sleep(700); continue; }
      let id: string | undefined, key = '';
      for (const field of shown) {
        const need = await engine.loopNeeds(field, s.frames.map((f) => f.id), site); if (token !== session) return;
        id = need.find((x) => !fed.has(`${field}|${x}|${s.envRev}`) && s.frames.some((f) => f.id === x && f.url && f.state !== 'failed')); key = `${field}|${id}|${s.envRev}`; if (id) break;
      }
      if (!id) { if (bad.size) again('loop', token, () => { for (const k of bad) fed.delete(k); void feedLoop(); }); return; }
      fed.add(key); if (!(await loadWhole(id))) bad.add(key);
    }
  } catch { /* asked again when the next scan arrives */ } finally { feeding = false; if (token !== session) void feedLoop(); }
}
/** Lets go of loop products no map shows. */
useApp.subscribe((s, p) => { if (s.panes === p.panes && s.layout === p.layout) return; const on = s.panes.slice(0, s.layout).map((x) => x.product).filter(isLoop); for (const k of fed) if (!on.some((f) => k.startsWith(`${f}|`))) fed.delete(k); tell(engine.loopOff?.(on)); });

/* ---------- signatures, radar wind, two radars ---------- */
const searching = (s: State) => s.layers.signatures || (s.updrafts && !!s.volume && !s.drill && !s.lesson);
/** Looks for dual polarization signatures in whole scans. Costs nothing while neither the layer nor the 3D views want them. */
async function sign(ids?: string[]) {
  const token = session, rev = get().envRev; if (!searching(get())) return;
  const now = (id: string) => get().frames.find((f) => f.id === id);
  for (const { id } of get().frames) {
    const f = now(id); if (!f?.full || !f.cells || f.signatures || (ids && !ids.includes(id))) continue;
    const r = await engine.signatures(id).catch(() => null); if (token !== session || rev !== get().envRev) return;
    // Cut to its lowest tilt meanwhile: the answer is about less than the whole scan. It is searched when it is loaded again
    const x = now(id); if (r && x?.full && x.rev === f.rev) patch(id, { signatures: r });
  }
}
/** What the signature search says about the scan on screen. */
export function askable(s: State): string { const f = stormFrame(s), g = f?.signatures; return !g ? (f?.full ? 'Looking for signatures.' : 'This needs the whole scan.') : [g.hits.length ? `${g.hits.length} found in this scan.` : g.cannot.some((c) => /too few tilts/.test(c)) ? '' : 'None found in this scan.', ...g.cannot].filter(Boolean).join(' '); }
/** The sounding to show for the radar: with its own wind swapped in when that is chosen and measured. */
const joined = new WeakMap<VadProfile, { of: Sounding; is: Sounding }>();
export function windSounding(s: State): Sounding | null { const v = s.radarWind && !s.drill && s.vadOf === shownFrame(s)?.id ? s.vad : null; if (!v || !s.sounding) return s.sounding; let j = joined.get(v); if (j?.of !== s.sounding) joined.set(v, (j = { of: s.sounding, is: withRadarWind(s.sounding, v) })); return j!.is; }
let vadAsk = 0;
async function readWind() {
  const s = get(), f = shownFrame(s), n = ++vadAsk; if (!s.radarWind || !f?.info || !f.full) return set({ vad: null, vadBusy: false }); set({ vadBusy: true });
  const v = await engine.vad(f.id, { ...(s.motion.auto ? {} : { motion: motionUV(s.motion) }), ...(s.sounding && { fallback: s.sounding.right }) }).catch(() => null); if (n === vadAsk) set({ vad: v, vadOf: f.id, vadBusy: false });
}
export const setRadarWind = (radarWind: boolean) => { set({ radarWind }); void readWind(); };
let dualAsk = 0, /** Request that holds the pin, and its second scan. */ held = { n: 0, id: '' };
export const hideDual = () => { dualAsk++; if (get().dual || get().dualNote) set({ dual: null, dualNote: '' }); };
/** Wind arrows around a place, from the selected radar and the neighbour that crosses it best. Downloads one more whole scan. */
export async function findDual(at: LL) {
  const s = get(), f = shownFrame(s), token = session, n = ++dualAsk, mine = () => n === dualAsk && token === session, fail = (dualNote: string) => { if (mine()) set({ dual: null, dualNote }); };
  if (!f?.info || !f.full) return fail('This needs the whole scan, which is still loading. Try again in a moment.'); const { site, time, end } = f.info, mid = (time + end) / 2;
  const near = partners(site, stations.filter((x) => x.kind === 'W' && x.id !== s.station), at)[0]; if (!near) return fail('No second radar sees this place at a good angle.');
  set({ dual: null, dualNote: `Loading ${near.id}` }); let id = '';
  try {
    const before = await volumeAt(near.id, mid), after = s.mode === 'archive' ? (await listAfter(near.id, mid, 1))[0] : undefined, off = (r?: { time: number } | null) => (r ? Math.abs(r.time - time) : Infinity), ref = off(after) < off(before) ? after : before; if (!mine()) return;
    if (!ref) return fail(`${near.id} has no scan from this time.`); id = `dual-${ref.id}`; held = { n, id }; await engine.pin([f.id, id]);
    await engine.open(id, ref.url, { lat: near.lat, lon: near.lon, alt: near.alt }, ref.size, 'full', 'VEL', 2); if (!mine()) return;
    const base = site.alt / 1000, grid = await engine.dual(f.id, id, { at, half: 50, spacing: 1, heights: [1.5, 3, 5].map((h) => h + base), motion: motionUV(s.motion) }); if (!mine()) return;
    if (grid.why || !grid.good) return fail(grid.why ?? 'The two radars do not agree well enough here to show wind.'); set({ dual: { grid, partner: near.id, base }, dualNote: '', dualHeight: Math.min(get().dualHeight, grid.heights.length - 1) });
  } catch (e) { fail(`The second radar could not be used. ${(e as Error).message}`); }
  finally { if (id && (held.n === n || held.id !== id)) tell(engine.drop([id])); if (held.n === n) { held = { n: 0, id: '' }; tell(engine.pin([])); } }
}
useApp.subscribe((s, p) => {
  if (searching(s) && !searching(p)) void sign();
  if (s.frames === p.frames && s.index === p.index && s.envRev === p.envRev && s.motion === p.motion && s.playing === p.playing) return; const f = shownFrame(s), o = shownFrame(p);
  if ((s.dual || s.dualNote) && (f?.id !== o?.id || s.envRev !== p.envRev)) hideDual();
  if (s.radarWind && !s.playing && (p.playing || f?.id !== o?.id || f?.full !== o?.full || s.envRev !== p.envRev || s.motion !== p.motion)) void readWind();
});
export const motionUV = (m: { dir: number; kt: number }) => { const a = (m.dir * Math.PI) / 180, s = m.kt * 0.514444; return { u: -s * Math.sin(a), v: -s * Math.cos(a) }; };
export const uvMotion = (u: number, v: number) => ({ dir: Math.round(((Math.atan2(-u, -v) * 180) / Math.PI + 360) % 360) % 360, kt: Math.round(Math.hypot(u, v) / 0.514444) });

/* ---------- storm tracking: match cells between frames by predicted position ---------- */
/** Letters already given out, by scan. They outlive the cells themselves, which are found again when the sounding changes. */
let named = new Map<string, { id: string; lat: number; lon: number }[]>(), letters = 0, namedIn = -1;
interface Track { at: number[]; lat: number; lon: number; t: number; u?: number; v?: number; hist: { t: number; lat: number; lon: number }[]; missed: number }
function track() {
  const { frames, sounding, cell } = get(), done = frames.filter((f) => f.cells).sort((a, b) => a.time - b.time), sel = namedIn === session ? cell : null;
  if (namedIn !== session) { named = new Map(); letters = 0; namedIn = session; if (cell) set({ cell: null }); }
  const env = sounding?.mean ?? { u: 0, v: 0 }, all: Track[] = [], out = done.map((f) => f.cells!.map((c): Cell => ({ ...c, id: '', u: undefined, v: undefined })));
  let open: Track[] = [];
  done.forEach((f, n) => {
    const pairs: [number, Track, number][] = [], when = (c: Cell) => c.t ?? f.info!.time;
    for (const p of open) out[n].forEach((c, j) => {
      const dt = (when(c) - p.t) / 1000; if (dt >= 1500) return;
      const r = rangeAz(p.lat, p.lon, c.lat, c.lon), a = (r.az * Math.PI) / 180, u = p.u ?? env.u, v = p.v ?? env.v;
      const d = Math.hypot(r.s * Math.sin(a) - (u * dt) / 1000, r.s * Math.cos(a) - (v * dt) / 1000);
      // A storm that was missing from the last scan may come back, but only close to where it was heading and after the others have had their pick
      if (d < (p.missed ? 8 : 5 + (dt / 60) * 1.1)) pairs.push([d + p.missed * 1000, p, j]);
    });
    pairs.sort((a, b) => a[0] - b[0]);
    const met = new Set<Track>(), own: Track[] = [];
    for (const [, p, j] of pairs) if (!met.has(p) && !own[j]) { met.add(p); own[j] = p; }
    out[n].forEach((c, j) => {
      let k = own[j]; if (!k) all.push((k = own[j] = { at: [], lat: 0, lon: 0, t: 0, hist: [], missed: 0 }));
      const h = k.hist, t = when(c); h.push({ t, lat: c.lat, lon: c.lon }); k.at[n] = j; k.lat = c.lat; k.lon = c.lon; k.t = t; k.missed = 0;
      if (h.length > 1) { const a = h[Math.max(0, h.length - 4)], r = rangeAz(a.lat, a.lon, c.lat, c.lon), q = (r.az * Math.PI) / 180, sp = (r.s * 1000) / Math.max(1, (t - a.t) / 1000); if (sp < 50) { c.u = sp * Math.sin(q); c.v = sp * Math.cos(q); } }
      k.u = c.u; k.v = c.v;
    });
    open = [...own, ...open.filter((p) => !met.has(p) && p.missed++ < 1)];
  });
  // A storm keeps the letter it had. Each letter goes to the track that carried it longest, the selected storm first
  const votes = new Map<string, number>(), shown = shownFrame(get())?.id, id = new Map<Track, string>(), used = new Set<string>();
  done.forEach((f, n) => {
    const old = named.get(f.id) ?? [], near = old.flatMap((o, i) => out[n].map((c, j) => [rangeAz(o.lat, o.lon, c.lat, c.lon).s, i, j] as const)).filter((x) => x[0] < 5).sort((a, b) => a[0] - b[0]), a = new Set<number>(), b = new Set<number>();
    for (const [, i, j] of near) if (!a.has(i) && !b.has(j)) { a.add(i); b.add(j); const k = `${all.findIndex((x) => x.at[n] === j)}|${old[i].id}`; votes.set(k, (votes.get(k) ?? 0) + 1 + n / 1000 + (old[i].id === sel ? (f.id === shown ? 2000 : 1000) : 0)); }
  });
  for (const [k] of [...votes].sort((a, b) => b[1] - a[1])) { const [i, name] = k.split('|'), x = all[+i]; if (!id.has(x) && !used.has(name)) { id.set(x, name); used.add(name); } }
  for (const x of all) { if (!id.has(x)) { const k = letters++; id.set(x, String.fromCharCode(65 + (k % 26)) + (Math.floor(k / 26) || '')); } x.at.forEach((j, n) => { out[n][j].id = id.get(x)!; }); }
  named = new Map(done.map((f, n) => [f.id, out[n].map(({ id, lat, lon }) => ({ id, lat, lon }))]));
  const cells = new Map(done.map((f, n) => [f.id, out[n]]));
  set((s) => ({ frames: s.frames.map((f) => (cells.has(f.id) ? { ...f, cells: cells.get(f.id) } : f)) }));
}
/** The newest whole scan at the playhead, for the 3D views and slices: a partial one would leave the top of the storm missing. */
export const volumeFrame = (s: State, /** Take a scan of which only the part in the 3D box is left. */ pieces = false): Frame | null | undefined => { const f = shownFrame(s); if (!f?.info?.partial || (pieces && s.pieces.has(f.id))) return f; for (let k = s.frames.indexOf(f) - 1; k >= 0; k--) { const g = s.frames[k]; if (g.state === 'ready' && g.info && !g.info.partial) return f.time - g.time < APART ? g : null; } return null; };
/** A storm drawn from a scan this much older than the map is another picture, not a stand-in. */
export const APART = 15 * 60000;
let ours = false;
useApp.subscribe((s, p) => {
  if (ours || (s.volume === p.volume && s.boxFollows === p.boxFollows && s.frames === p.frames && s.index === p.index && s.drill === p.drill && s.lesson === p.lesson)) return;
  const put = (o: Partial<State>) => { ours = true; try { set(o); } finally { ours = false; } }, v = s.volume, f = volumeFrame(s); if (!s.boxFollows || !v || s.drill || s.lesson) { if (s.boxStorm) put({ boxStorm: null }); return; }
  if (!f?.info) return; const moved = v !== p.volume, t = f.info.time; let b = s.boxStorm, at = b && stormAt(trackOf(s, b.id), t);
  // Moved by hand, or nothing to follow yet: keep the storm where it now is in the box, or take another one
  if (!b || moved) { const mid = f.cells?.find((c) => Math.hypot(...offset(v.at, [c.lat, c.lon])) < 2.5); if (b && mid && mid.id !== b.id) b = null; /* put right on another storm */ if (!b || !at || offset(v.at, at).some((x) => Math.abs(x) > v.half)) { const c = f.cells && stormIn(f.cells, v.at, v.half, mid?.id ?? s.cell); if (!c) { if (b && f.cells) put({ boxStorm: null }); return; } b = { id: c.id, off: [0, 0], gone: false }; at = [c.lat, c.lon]; } put({ boxStorm: { id: b.id, off: offset(at, v.at), gone: false } }); return; }
  if (!at) { if (!b.gone) put({ boxStorm: { ...b, gone: true } }); return; }
  const to = shifted(at, b.off), far = offset(v.at, to); if (b.gone || Math.hypot(...far) > 0.05) put({ volume: { ...v, at: to }, boxStorm: { ...b, gone: false } });
});
export const trackOf = (s: State, id: string) => s.frames.flatMap((f) => { const c = f.cells?.find((x) => x.id === id); return c ? [{ t: f.info!.time, c }] : []; });

/* ---------- surroundings ---------- */
export const viewTime = (s: State) => shownFrame(s)?.info?.end ?? currentFrame(s)?.time ?? s.until;
/** Warning requests are numbered, so a slow old answer cannot replace a newer one. `hazHeld` names what the list on screen is for. */
let hazKey = '', hazAsk = 0, hazGot = 0, hazDone = 0, hazScope = '', hazHeld = '';
export async function refreshHazards(token = session) {
  const s = get(), live = s.mode === 'live', t = viewTime(s), scope = live ? `live${token}` : `${token}|${Math.floor(t / 60000)}`;
  void refreshReports(token); void stepBack(token);
  if (!live && scope === hazHeld && scope === hazScope && s.hazardState === 'ok') return;
  const ask = ++hazAsk;
  const mine = () => token === session && hazScope === scope && ask > hazGot, clear = (hazardState: 'loading' | 'failed') => set({ hazardState, ...(hazHeld !== scope && { hazards: [], hazardGaps: [], hazardsAt: 0 }) });
  // A list for another time or mode says nothing about this one. A kept answer arrives at once, so a loop does not flicker.
  if (scope !== hazScope) { hazScope = scope; if (live || !hazHeld.startsWith(`${token}|`)) clear('loading'); else setTimeout(() => { if (mine() && hazDone < ask) clear('loading'); }, 60); }
  try {
    const r = live ? await activeHazards() : await pastHazards(t);
    if (!mine()) return; hazGot = ask; hazHeld = scope;
    const known = new Map(get().hazards.map((h) => [h.id, h]));
    // Outlines and tracks worked out from an earlier copy stay until the new ones are ready
    set({ hazards: r.list.map((h) => { const o = known.get(h.id); return o ? { ...h, rings: h.rings.length || h.zones?.join() !== o.zones?.join() ? h.rings : o.rings, track: h.track ?? (h.product === o.product ? o.track : undefined) } : h; }), hazardState: 'ok', hazardsAt: Date.now(), hazardGaps: r.missing });
    settled('hazards');
    if (live && r.list.some((h) => h.kind === 'watch' && !h.rings.length)) { const l = await outlineWatches(get().hazards); if (token === session && hazScope === scope && hazGot === ask) set({ hazards: l }); }
  } catch {
    if (!mine()) return; clear('failed'); if (!live) again('hazards', token, () => void refreshHazards(token));
  } finally { hazDone = Math.max(hazDone, ask); }
}
/** Live, but looking at an older scan. */
export const lookingBack = (s: State) => s.mode === 'live' && s.index < s.frames.length - 1;
/** The warnings that belong to the scan on screen. */
export const hazardsShown = (s: State) => (lookingBack(s) && s.past ? s.past.list : s.hazards);
let backAsk = 0, backDone = 0;
async function stepBack(token: number) {
  const s = get(); if (!lookingBack(s)) { backDone = ++backAsk; if (s.past) set({ past: null }); return; }
  const t = Math.floor(viewTime(s) / 60000) * 60000; if (s.past?.t === t && s.past.state === 'ok') { backDone = ++backAsk; return; }
  const ask = ++backAsk, mine = () => token === session && ask === backAsk, wait = () => { if (mine() && backDone < ask) set((x) => ({ past: { t, list: x.past?.list ?? x.hazards, state: 'loading', gaps: [] } })); };
  // Kept answers arrive at once, so a loop does not flicker
  if (s.past) setTimeout(wait, 60); else wait();
  try { const r = await pastHazards(t + 59999); if (mine()) set({ past: { t, list: r.list, state: 'ok', gaps: r.missing } }); }
  catch { if (mine()) set((x) => ({ past: { t, list: x.past?.list ?? x.hazards, state: 'failed', gaps: [] } })); }
  finally { backDone = Math.max(backDone, ask); }
}
/** A scan's end time moves as more of it loads, so the time on screen is watched and not only which scan it is. */
export function followScan(s: State, p: State) { if (s.mode === 'live' && (lookingBack(s) !== lookingBack(p) || (lookingBack(s) && Math.floor(viewTime(s) / 60000) !== Math.floor(viewTime(p) / 60000)))) void stepBack(session); if (s.mode === 'archive' && (Math.floor(viewTime(s) / 60000) !== Math.floor(viewTime(p) / 60000) || (p.playing && !s.playing))) void refreshHazards(session); }
async function refreshReports(token: number) {
  const s = get(), t = viewTime(s), k = `${token}|${Math.floor(t / 60000)}`; if (!s.layers.reports || s.playing || (s.mode !== 'live' && k === hazKey)) return; hazKey = k;
  try { const r = await reports(t, 90); if (token === session && hazKey === k) set({ reports: r }); }
  catch (e) { if (hazKey === k) hazKey = ''; const m = `Storm reports unavailable. ${(e as Error).message}`; if (token === session) { set({ status: m }); setTimeout(() => { if (get().status === m) set({ status: '' }); }, 8000); } }
}
/** Wait until the warnings on the map belong to the scan on the map, or are known to have failed. */
export async function hazardsReady(ms = 15000) { for (let n = 0; n < ms / 50 && get().layers.hazards && (hazDone < hazAsk || backDone < backAsk); n++) await new Promise((r) => setTimeout(r, 50)); }
/** Live uses the hourly model analysis, which exists everywhere. Archive prefers the real balloon and falls back to the model. */
let sndKey = '', sndSite = '';
export async function loadSounding(token = session) {
  const s = get(), site = siteOf(s.station), t = s.mode === 'live' ? Date.now() : s.until, key = `${s.station}|${Math.floor(t / 3600000)}|${s.soundingFrom}`;
  sndKey = key; set({ soundingError: null });
  // Wind from another radar's sounding must not carry over
  if (sndSite !== s.station) { sndSite = s.station; void engine.setEnv(null); set((x) => ({ sounding: null, motion: x.motion.auto ? { ...DEFAULT_MOTION, auto: true } : x.motion })); }
  const balloon = () => nearestSounding(site.lat, site.lon, t, site.alt), model = () => modelSounding(site.lat, site.lon, t, site.alt);
  const order = s.soundingFrom === 'balloon' ? [balloon] : s.soundingFrom === 'model' ? [model] : s.mode === 'live' ? [model, balloon] : [balloon, model];
  let snd: Sounding | null = null, why = '', note = '';
  for (const f of order) { try { snd = await f(); break; } catch (e) { const far = e instanceof TooFar, m = (e as Error).message; why = why ? `${why} ${m}` : m; if (f === balloon) note = far ? `${m} This is the model instead.` : 'No balloon report could be read for this time. This is the model instead.'; if (far && !order.includes(model)) order.push(model); } if (token !== session || key !== sndKey) return; }
  if (token !== session || key !== sndKey) return;
  if (snd && note && snd.kind === 'model') snd = { ...snd, note };
  if (snd) settled('sounding'); else again('sounding', token, () => void loadSounding(token));
  await engine.setEnv(snd?.env ?? null); if (token !== session || key !== sndKey) return; gridCache.clear();
  set((x) => ({ sounding: snd, soundingError: snd ? null : why, envRev: x.envRev + 1, motion: x.motion.auto ? { ...(snd ? uvMotion(snd.right.u, snd.right.v) : DEFAULT_MOTION), auto: true } : x.motion }));
  // Swapped in together, so a selected storm never loses its letter in between
  const fresh = new Map<string, Cell[]>();
  for (const f of get().frames) if (f.full) { const cells = await engine.cells(f.id).catch(() => null); if (token !== session) return; if (cells) fresh.set(f.id, cells as Cell[]); }
  set((x) => ({ frames: x.frames.map((f) => ({ ...f, signatures: undefined, ...(fresh.has(f.id) && { cells: fresh.get(f.id) }) })) })); track(); void sign();
}
export async function soundingAt(at: LL) {
  set({ spot: { at, sounding: null, error: null }, tab: 'environment', tool: 'pan' });
  const s = get();
  try { const r = await modelSounding(at[0], at[1], s.mode === 'live' ? Date.now() : viewTime(s), 0); if (get().spot?.at === at) set({ spot: { at, sounding: r, error: null } }); }
  catch (e) { if (get().spot?.at === at) set({ spot: { at, sounding: null, error: (e as Error).message } }); }
}

/* ---------- placefiles ---------- */
const skippedNote = (d: Placefile) => (d.skipped ? `${d.shapes.length} items. ${d.skipped} not shown (unsupported or not valid).` : undefined);
const placeTimers = new Map<string, ReturnType<typeof setTimeout>>(), placeRead = new Map<string, { at: number; every: number; fails: number }>();
export async function readPlace(p: PlaceSource) {
  clearTimeout(placeTimers.get(p.id));
  const was = placeRead.get(p.id), here = () => get().places.some((x) => x.id === p.id), put = (o: Partial<PlaceSource>) => set((s) => ({ places: s.places.map((x) => (x.id === p.id ? { ...x, ...o } : x)) }));
  let every = was?.every ?? 0, fails = 0;
  try {
    if (!SERVER) throw new Error('This site cannot load placefiles by address. Download the file and use Open file.');
    const r = await fetch(`/relay?url=${encodeURIComponent(p.url!)}`, { signal: AbortSignal.timeout(30000) });
    const t = await r.text();
    if (!r.ok) throw new Error(t.slice(0, 160));
    if (/^\s*<(!doctype|html)/i.test(t)) throw new Error('That address returned a web page, not a placefile.');
    const data = parsePlacefile(t, p.url); if (!here()) return;
    every = data.refresh ? Math.min(86400, Math.max(20, data.refresh)) : 0;
    placeRead.set(p.id, { at: Date.now(), every, fails: 0 }); put({ data, name: data.title, error: skippedNote(data) });
  } catch (e) {
    if (!here()) return; fails = (was?.fails ?? 0) + 1; const at = was?.at ?? 0, m = (e as Error).name === 'TimeoutError' ? 'The address did not answer in time.' : (e as Error).message;
    placeRead.set(p.id, { at, every, fails }); put({ error: at ? `Not updating. Shown as of ${when(at)}. ${m}` : m });
  }
  const wait = fails ? Math.min(900, Math.max(every, 30 * 2 ** Math.min(fails, 5))) : every;
  if (wait) placeTimers.set(p.id, setTimeout(() => { const c = get().places.find((x) => x.id === p.id); if (c?.on) void readPlace(c); }, wait * 1000));
}
// Switching a layer back on brings it up to date and restarts its timer
useApp.subscribe((s, p) => {
  if (s.places === p.places) return;
  for (const x of s.places) { const o = p.places.find((q) => q.id === x.id), r = placeRead.get(x.id); if (x.on && o && !o.on && x.url && x.data && r && (r.fails || r.every) && Date.now() - r.at > Math.max(20, r.every) * 1000) void readPlace(x); }
});
/** randomUUID only exists on secure (https) pages. */
const uid = () => crypto.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
export function addPlaceUrl(url: string) { const p: PlaceSource = { id: uid(), name: url, url, on: true }; set((s) => ({ places: [...s.places, p] })); void readPlace(p); }
export function addPlaceText(name: string, text: string) { const data = parsePlacefile(text); set((s) => ({ places: [...s.places, { id: uid(), name: data.title === 'Placefile' ? name : data.title, on: true, data, error: skippedNote(data) }] })); }

/* ---------- small actions ---------- */
export const step = (d: number) => set((s) => ({ playing: false, index: Math.max(0, Math.min(s.frames.length - 1, s.index + d)) }));
export const setPane = (p: Partial<Pane>, i = get().active) => set((s) => ({ panes: s.panes.map((x, k) => (k === i || (s.linkTilt && p.el !== undefined) ? { ...x, ...(k === i ? p : { el: p.el!, pass: p.pass ?? -1 }) } : x)) }));
export function stepTilt(d: number) {
  const s = get(), ts = shownFrame(s)?.info?.tilts; if (!ts) return;
  let k = 0; ts.forEach((t, j) => { if (Math.abs(t.el - s.panes[s.active].el) < Math.abs(ts[k].el - s.panes[s.active].el)) k = j; });
  setPane({ el: ts[Math.max(0, Math.min(ts.length - 1, k + d))].el, pass: -1 });
}
export const setLayer = (k: keyof Layer, v: boolean) => { set((s) => ({ layers: { ...s.layers, [k]: v } })); if (k === 'reports' && v) { hazKey = ''; void refreshHazards(session); } };
export function writeHash() { const s = get(); if (s.learn) return; history.replaceState(null, '', `#${s.station}${s.mode === 'archive' ? '-' + new Date(s.until).toISOString().slice(0, 16).replace(/[:T-]/g, '') : ''}`); }

/** What an address asks for, or null when it names no radar or time that exists. */
export function readHash(hash: string): View | null { const l = decodeLink(hash); return !l || l.learn ? null : l; }
/** Where the first map starts when a link says so. Used once, by the first map made. */
let start: MapView | null = null;
export const takeStart = () => { const v = start; start = null; return v; };
/** Puts the maps, products and place of a link on screen. */
function applyView(v: View) {
  const p = panesFrom(v, get().panes); if (p) set(p); if (!v.map) return; const at = v.map; set({ follow: false });
  if (!maps.some(Boolean)) { start = at; return; }
  const go = () => maps.find(Boolean)?.jumpTo({ center: [at.lon, at.lat], zoom: at.zoom }); go(); setTimeout(go, 60);
}
/** A link pasted into, or edited in, the address bar of an open page. */
function followHash() { if (/^#learn\b/.test(location.hash)) { set({ learn: true }); return; } if (get().learn) return; // the tutorial closes first, then asks again
  const h = readHash(location.hash); if (h) { set({ linked: true, follow: false }); void open({ station: h.station, mode: h.mode, ...(h.until !== undefined && { until: h.until }) }).then(() => closedNote(h.station)); applyView(h); } else { const was = location.hash; writeHash(); if (was.length > 1) set({ problem: `${was} is not a radar address. It should look like #KTLX, or #KTLX-201305202021 for a time in the past.` }); } }

/** Load what is missing around the playhead. While a loop plays, only scans that left memory are fetched. */
let refill = 0;
function topUp() {
  if (get().playing ? refill : false) return; clearTimeout(refill);
  refill = setTimeout(() => { refill = 0; const x = get(), c = centre(); if (x.playing && busy) return; if (x.frames.some((f, i) => f.url && (f.state === 'queued' || (!x.playing && !f.full && f.state !== 'failed' && !rests(f.id) && Math.abs(i - c) <= near)))) void fill(); }, 250) as unknown as number;
}
useApp.subscribe((s, p) => {
  if (s.index !== p.index) { const f = s.frames[s.index]; if (f) tell(engine.focus?.(f.id)); }
  if ((s.index !== p.index && s.frames === p.frames) || (p.playing && !s.playing && s.frames.length)) topUp();
});

let booted = false;
export function boot() {
  if (booted) return; booted = true;
  const h = readHash(location.hash), lost = /^#([A-Z]{4})\b/.exec(location.hash)?.[1];
  // The address always names the radar, so only one that differs from the saved radar came from a link
  if (h && (h.station !== saved.station || h.map || h.panes)) set({ linked: true });
  // A link into the tutorial covers the map. Loading live radar behind it would cost a phone many megabytes and slow the lesson down, so that waits until it closes
  if (!get().learn) void open({ station: h?.station ?? get().station, ...(h?.until !== undefined ? { mode: 'archive' as const, until: h.until } : { mode: 'live' as const }) }); if (h) applyView(h);
  // After open, which clears earlier messages
  if (lost && !stationById(lost)) set({ problem: `There is no radar called ${lost}. Choose one from the list at the top left.` }); else closedNote(get().station);
  get().places.forEach((p) => p.on && p.url && void readPlace(p));
  let last = 0, dwell = 0;
  const loop = (t: number) => {
    const s = get();
    if (s.playing && t - last > 1000 / s.fps) {
      last = t; const n = s.frames.length;
      if (s.index >= n - 1 && dwell++ < 3) { /* hold on the newest frame */ } else { dwell = 0; /* The loop runs through the scans that every open view can draw, and takes in the others as they arrive. Otherwise 3D would stand still on an old scan while the maps go on */ const whole = s.frames.some((f) => drawable(s, f)), fit = (f: Frame) => (whole ? drawable(s, f) : f.state === 'ready'); let i = (s.index + 1) % n; for (let k = 0; k < n && !fit(s.frames[i]); k++) i = (i + 1) % n; set({ index: i }); }
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  setInterval(() => { set({ now: Date.now() }); const s = get(); if (s.mode !== 'live') return; void refreshHazards(session); if (sndKey && +sndKey.split('|')[1] !== Math.floor(Date.now() / 3600000)) void loadSounding(); }, 30000);
  startNational(); startSurface();
  addEventListener('hashchange', followHash);
  addEventListener('offline', () => set({ status: 'You are offline. Saved scans still work.' }));
  addEventListener('online', () => { set({ status: '' }); const due = [...waits.values()].filter((w) => w.token === session); waits.clear(); for (const w of due) { clearTimeout(w.t); w.run(); } void refreshHazards(session); set((s) => ({ viewRev: s.viewRev + 1 })); });
  useApp.subscribe((s, p) => {
    followScan(s, p);
  });
}
