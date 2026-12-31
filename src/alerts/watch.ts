/** Gathers what the watched places need from the app, on its own schedule, and raises alerts. Live mode only. */
import { engine, national } from '../engine/client';
import { lightningFiles, stationById } from '../data/archive';
import { nearestRadar } from '../radar/nearest';
import { beamHeight, rangeAz, slantRange } from '../radar/geo';
import { siteOf, trackOf, useApp, type Frame } from '../state';
import { bundle, decide, hushed } from './decide';
import { toXY } from './eta';
import type { Notice } from './kinds';
import { chime, pop } from './notify';
import { COVERS, HAIL, outlook, type LL, type Outlook, type Place, type Scene } from './outlook';
import { rasterize, speeds, type Raster } from './raster';
import { keepAlerts, memory, useAlerts, type Settings } from './store';
import { WIND, type Storm, type Zap } from './storms';

type App = ReturnType<typeof useApp.getState>;
const app = useApp.getState, MIN = 60000;
export const placeKey = (at: LL) => `${at[0].toFixed(4)},${at[1].toFixed(4)}`;
/** Every place that can be watched, whether or not it is switched on. */
export const places = (s: Pick<App, 'me' | 'markers'>): Place[] => [...(s.me ? [{ key: 'me', name: 'Your location', at: s.me, me: true }] : []), ...s.markers.map((m) => ({ key: placeKey(m.at), name: m.name.trim() || 'Marker', at: m.at, me: false }))];
/** Why alerts are silent, or an empty string. `lesson` belongs to the tutorial. */
export const pausedFor = (s: App): string => ((s as unknown as { lesson?: unknown }).lesson ? 'Alerts are paused during a lesson.' : s.mode !== 'live' ? 'Alerts are paused while you look at past storms. Choose Live to turn them back on.' : typeof navigator !== 'undefined' && navigator.onLine === false ? 'You are offline, so nothing is being checked.' : '');
/** The same three minutes the map uses before it says the list is out of date. */
export const warningsKnown = (s: App, now: number) => s.hazardState === 'ok' && s.hazardsAt > 0 && now - s.hazardsAt < 180000;

/** A scan cannot come from the future, so this device's clock is slow and every wait worked out with it would be wrong. */
export const clockSlow = (s: Pick<App, 'mode' | 'frames'>, now: number) => s.mode === 'live' && s.frames.some((f) => (f.info?.time ?? 0) > now + MIN);
export const SLOW = 'The clock on this device is behind, so arrival times cannot be given.';

/* ---------- radar ---------- */
const kept = new Map<string, Raster>();
async function once(key: string, f: () => Promise<Raster | null>): Promise<Raster | null> { const o = kept.get(key); if (o) return o; const r = await f().catch(() => null); if (r) { kept.set(key, r); while (kept.size > 10) kept.delete(kept.keys().next().value!); } return r; }
const ready = (f: Frame) => f.state === 'ready' && !!f.info?.tilts.length;
/** Scans of the lowest tilt near now, 6 and 12 minutes ago. Which product, tilt or scan is on screen does not matter. */
async function rain(s: App, now: number): Promise<Raster[]> {
  const all = s.frames.filter(ready).flatMap((f) => f.info!.tilts[0].times.map((t, pass) => ({ id: f.id, pass, t, rev: f.info!.partial ? f.rev : 0 }))).filter((p) => now - p.t < 32 * MIN && p.t <= now + MIN).sort((a, b) => a.t - b.t), last = all[all.length - 1]; if (!last) return [];
  const pick = [...new Set([18, 12, 6, 0].map((m) => all.reduce((a, p) => (Math.abs(last.t - p.t - m * MIN) < Math.abs(last.t - a.t - m * MIN) ? p : a))))], out: Raster[] = [];
  for (const p of pick) {
    const r = await once(`${p.id}|${p.t}`, async () => { const ref = await engine.grid(p.id, 'REF', 0, p.pass); if (!ref) return null; const rho = await engine.grid(p.id, 'RHO', 0, p.pass).catch(() => null); return rasterize(ref, rho && Math.abs(rho.time - ref.time) < 90000 ? rho : null); }); if (r) out.push(r);
  }
  return out.sort((a, b) => a.t - b.t);
}
function storms(s: App, now: number): { list: Storm[]; frame?: Frame } {
  const f = [...s.frames].reverse().find((x) => x.cells && x.info && now - x.info.time < 20 * MIN && x.info.time <= now + MIN); if (!f) return { list: [] };
  const site = f.info!.site; return { frame: f, list: f.cells!.map((c): Storm => ({ id: c.id, at: toXY(site, c.lat, c.lon), uv: c.u === undefined || c.v === undefined ? undefined : { u: c.u, v: c.v }, t: c.t ?? f.info!.time, spinT: c.rotT, seen: c.id ? trackOf(s, c.id).filter((h) => h.t <= f.info!.time).length : 1, area: c.area, mehs: c.mehs, posh: c.posh, vrot: c.vrot, rot: c.rot, spin: c.rot > 0.7 && c.vrot > 12 ? toXY(site, c.rotLat, c.rotLon) : undefined, debris: c.debris, dbz: c.dbz })) };
}
/** Everything known around some places. `k` says which whole-storm fields are wanted; alerts ask only for the kinds that are on. */
export async function scene(s: App, now: number, at: LL[], k: Pick<Settings['kinds'], 'hail' | 'wind'> = useAlerts.getState().kinds): Promise<{ scene: Scene | null; why?: string }> {
  const st = stationById(s.station), site = s.frames.find(ready)?.info?.site ?? siteOf(s.station), reach = st?.kind === 'T' ? 85 : COVERS, km = (p: LL) => rangeAz(site.lat, site.lon, p[0], p[1]).s;
  const blindTo = (p: LL) => { if (km(p) <= reach) return undefined; const n = nearestRadar(p); return n && n.d <= COVERS && n.id !== s.station ? `The radar on screen, ${s.station}, is too far away to watch this place. ${n.id} is closer.` : 'No radar is close enough to watch this place well.'; };
  if (at.every((p) => blindTo(p))) return { scene: { rasters: [], storms: [], site, blind: blindTo } };
  const rasters = await rain(s, now), R = rasters[rasters.length - 1];
  if (!R || now - R.t > 15 * MIN) return { scene: null, why: R ? `No new scan from ${s.station} for ${Math.round((now - R.t) / MIN)} minutes, so radar alerts are on hold.` : s.frames.some((f) => f.state === 'loading' || f.state === 'queued') ? 'Waiting for the first scans.' : `No recent scans from ${s.station}, so radar alerts are on hold.` };
  const { list, frame } = storms(s, now), close = at.filter((p) => !blindTo(p)).map((p) => toXY(site, ...p)), near = (c: Storm, d: number) => close.some((p) => Math.hypot(p[0] - c.at[0], p[1] - c.at[1]) < d);
  let hail: Raster | undefined, speed: Scene['speed'];
  // Whole-storm fields take the worker a moment, so they are only asked for when a storm nearby could matter
  if (k.hail && frame && !frame.info!.partial && list.some((c) => c.mehs >= HAIL && near(c, 130))) hail = (await once(`${frame.id}|hail|${frame.rev}|${s.envRev}`, async () => { const g = await engine.grid(frame.id, 'MEHS', 0, 0); /* made from every tilt, so it shows the middle of the scan and not its start */ return g && { ...rasterize(g), t: (frame.info!.time + frame.info!.end) / 2 }; })) ?? undefined;
  const low = close.some((p) => beamHeight(slantRange(Math.max(0, Math.hypot(...p) - 40), 0.5), 0.5) < WIND.top), wf = low && k.wind && list.some((c) => c.dbz >= 45 && near(c, 90)) ? [...s.frames].reverse().find((f) => ready(f) && f.info!.time <= now + MIN && f.info!.tilts[0].fields.includes('VEL')) : undefined;
  if (wf) { const el = wf.info!.tilts[0].el, v = await once(`${wf.id}|wind|${wf.rev}|${s.envRev}`, async () => { const g = await engine.grid(wf.id, 'VELD', 0, -1); return g && rasterize(speeds(g)); }); if (v) speed = { v, el }; }
  return { scene: { rasters, hail, speed, storms: list, site, blind: blindTo } };
}

/* ---------- lightning, fetched for the watched places and not for the map view ---------- */
let zaps: Zap[] = [], zapsAt = 0, zapping = false; const read = new Set<string>();
async function lightning(at: LL[], now: number): Promise<boolean> {
  if (zapping || now - zapsAt < 50000) return false; zapping = true;
  try {
    for (const west of new Set(at.map((p) => p[1] < -112))) {
      const files = (await lightningFiles(now, zapsAt ? Math.min(10 * MIN, now - zapsAt + 2 * MIN) : 6 * MIN, west)).filter((f) => !read.has(f.id));
      await Promise.all(files.map(async (f) => { const d = await national.flashes(f.url, f.time, f.size); read.add(f.id); for (let i = 0; i < d.length; i += 4) if (at.some((p) => Math.abs(d[i] - p[0]) < 1.2 && rangeAz(p[0], p[1], d[i], d[i + 1]).s < 100)) zaps.push({ lat: d[i], lon: d[i + 1], t: d[i + 2] }); }));
    }
    zapsAt = now; zaps = zaps.filter((z) => now - z.t < 45 * MIN); if (read.size > 600) for (const k of [...read].slice(0, 300)) read.delete(k);
    return true;
  } catch { return false; /* the age of zapsAt says so */ } finally { zapping = false; }
}

/* ---------- the loop ---------- */
let busy = false, again = false, timer = 0, lastRun = 0;
export async function run() {
  if (busy) { again = true; return; } busy = true; lastRun = Date.now();
  try {
    const s = app(), now = Date.now(), set = useAlerts.getState(), paused = pausedFor(s), list = places(s).filter((p) => !set.off.includes(p.key));
    if (paused || !list.length) { if (set.outlooks.length || set.paused !== paused || (paused && set.showing.length)) { useAlerts.setState({ outlooks: [], paused, ...(paused && { showing: [] }) }); useApp.setState({}); } return; }
    const at = list.map((p) => p.at), wantZaps = set.kinds.lightning || set.kinds.quiet, station = s.station; if (wantZaps) void lightning(at, now).then((got) => got && soon(500));
    const told = (list: Outlook[]) => { const d = decide(list, memory.now, Date.now(), app().imperial), before = JSON.stringify(memory.now); memory.now = d.memory; if (JSON.stringify(d.memory) !== before) keepAlerts(); raise(bundle(d.notices.filter((x) => useAlerts.getState().kinds[x.kind]))); };
    // After sleep the last answers are old. They go before the new ones are ready
    if (set.outlooks.some((o) => now - o.t > 3 * MIN)) { useAlerts.setState({ outlooks: [] }); useApp.setState({}); }
    // Official warnings never wait for radar data
    if (warningsKnown(s, now)) told(list.map((p) => outlook(p, now, null, '', null, s.hazards, true)));
    const slow = 'The scans are still loading.', r = clockSlow(s, now) ? { scene: null, why: SLOW } : await Promise.race([scene(s, now, at), new Promise<{ scene: null; why: string }>((ok) => setTimeout(() => ok({ scene: null, why: slow }), 15000))]).catch(() => ({ scene: null, why: 'The scans could not be read. Trying again.' }));
    // The person may have moved to another radar or the archive while this was working
    const n = app(); if (n.station !== station || pausedFor(n)) { again = true; return; }
    const t = Date.now(), known = warningsKnown(n, t), outlooks: Outlook[] = list.map((p) => outlook(p, t, r.scene, r.why, wantZaps && t - zapsAt < 4 * MIN ? zaps : null, n.hazards, known));
    useAlerts.setState({ outlooks, paused: '' }); useApp.setState({}); // redraws the map
    told(outlooks);
  } finally { busy = false; if (again) { again = false; soon(3000); } }
}
export function raise(ns: Notice[]) {
  if (!ns.length) return; const s = useAlerts.getState(), quiet = new Date(), fresh = (list: Notice[]) => [...ns, ...list.filter((x) => !ns.some((n) => n.key === x.key))];
  useAlerts.setState({ showing: fresh(s.showing).slice(0, 6), past: [...ns, ...s.past].slice(0, 30) });
  const loud = ns.filter((n) => !hushed(n, s.quiet, quiet)); if (!loud.length) return;
  if (s.sound) chime(loud.some((n) => n.level === 3)); if (s.vibrate && document.visibilityState === 'visible') try { navigator.vibrate?.(loud.some((n) => n.level === 3) ? [300, 120, 300] : 200); } catch { /* not a phone */ }
  if (s.notify) for (const n of loud.slice(0, 4)) void pop(n);
}
function soon(ms: number) { clearTimeout(timer); timer = setTimeout(() => void run(), Math.max(ms, 8000 - (Date.now() - lastRun))) as unknown as number; }
let started = false;
export function startAlerts() {
  if (started) return; started = true;
  useApp.subscribe((s, p) => {
    const lesson = (x: App) => (x as unknown as { lesson?: unknown }).lesson;
    if (s.mode !== p.mode || lesson(s) !== lesson(p)) { if (pausedFor(s)) { clearTimeout(timer); lastRun = 0; void run(); } else soon(1500); return; }
    if (s.hazardsAt !== p.hazardsAt || s.markers !== p.markers || !s.me !== !p.me || s.station !== p.station || (s.frames !== p.frames && s.mode === 'live' && s.frames.some((f, i) => f.rev !== p.frames[i]?.rev || f.cells !== p.frames[i]?.cells))) soon(1500);
  });
  useAlerts.subscribe((s, p) => { if (s.off !== p.off || s.kinds !== p.kinds) soon(300); });
  setInterval(() => void run(), 30000); addEventListener('online', () => soon(1000)); addEventListener('offline', () => void run()); document.addEventListener('visibilitychange', () => { if (!document.hidden) soon(500); }); soon(2500);
}
