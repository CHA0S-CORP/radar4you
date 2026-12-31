/** Live position for chasing. It stays on the device: the nearest radar is worked out here. The one way out is an AI agent the person connects, and only after they turn on sharing (src/agent). */
import { rangeAz } from './radar/geo';
import { betterRadar } from './radar/nearest';
import { maps } from './maps';
import { open, useApp, type LL } from './state';

const get = () => useApp.getState();
/** Last known position, in memory only. After location is turned off the map is still there, and a shared link must not give that away. */
const trail: LL[] = [];
export const placesBeen = (): readonly LL[] => trail;
let watch: number | null = null, first = true, lock: { release(): Promise<void> } | null = null;
async function awake(on: boolean) {
  try { if (on && !lock && document.visibilityState === 'visible') lock = await (navigator as unknown as { wakeLock?: { request(t: string): Promise<{ release(): Promise<void> }> } }).wakeLock?.request('screen') ?? null; else if (!on) { await lock?.release(); lock = null; } } catch { lock = null; }
}
export function recenter(zoom?: number) {
  const me = get().me, m = maps.find(Boolean); if (!me || !m) return;
  const p = m.project([me[1], me[0]]), c = m.project(m.getCenter());
  // Small moves are left alone so the map is not redrawing all the time
  if (zoom || Math.hypot(p.x - c.x, p.y - c.y) > 14) m.easeTo({ center: [me[1], me[0]], ...(zoom && m.getZoom() < zoom ? { zoom } : {}), duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 400 });
}
/** `quiet` is the request made on opening the app: a refusal is remembered and not complained about. */
export function startLocation(quiet = false) {
  if (watch !== null) return;
  if (!navigator.geolocation || !isSecureContext) { if (!quiet) useApp.setState({ problem: 'Your browser only shares location with secure (https) pages. Open Radar4You through its https address.' }); return; }
  first = true; useApp.setState({ locating: true });
  watch = navigator.geolocation.watchPosition((p) => {
    const c = p.coords, at: LL = [c.latitude, c.longitude], s = get(), start = first; first = false; if (!trail.some((p) => rangeAz(p[0], p[1], at[0], at[1]).s < 1)) trail.push(at);
    useApp.setState({ me: at, locating: false, chase: true, asked: true, gps: { acc: c.accuracy, heading: c.heading !== null && Number.isFinite(c.heading) && (c.speed ?? 0) > 1 ? c.heading : null, speed: c.speed, t: p.timestamp }, ...(start && { follow: !quiet || (!s.linked && s.mode === 'live') }) });
    if (start) void awake(true);
    // A radar the person chose, a shared link, the archive, and open 3D or slice views are left alone
    if (s.making === null && !s.home && !s.linked && s.mode === 'live' && !s.volume && !s.section) { const id = betterRadar(at, s.station, start); if (id) void open({ station: id }); }
    // The tutorial needs its map to stay where it is
    if (get().follow && !get().lesson && get().tool === 'pan' && get().making === null) recenter(start ? 7.5 : undefined);
  }, (e) => {
    if (e.code !== 1 && get().me) return; // a lost fix keeps the last position, whose age is shown
    if (e.code !== 1 && quiet) return;
    stopLocation(e.code === 1 ? { asked: true } : {});
    if (!quiet) useApp.setState({ problem: e.code === 1 ? 'Location is blocked for this site. Allow it in the browser’s address bar, then try again.' : 'Your position could not be found. Try again with a clearer view of the sky.' });
  }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 });
}
export function stopLocation(extra: { asked?: boolean } = {}) {
  if (watch !== null) navigator.geolocation.clearWatch(watch); watch = null; void awake(false);
  useApp.setState({ me: null, gps: null, chase: false, follow: false, locating: false, ...extra });
}
/** Off, then on and following; after panning away it recentres; pressed while following it turns off. */
export function toggleLocation() { const s = get(); if (!s.me && !s.locating) startLocation(); else if (s.me && !s.follow) { useApp.setState({ follow: true }); recenter(7.5); } else stopLocation(); }
/** Pick the radar automatically from now on. */
export function autoRadar() { useApp.setState({ home: null, linked: false }); const me = get().me; if (!me) return startLocation(); const id = betterRadar(me, get().station, true); if (id || get().mode !== 'live') void open({ mode: 'live', ...(id && { station: id }) }); }
export function bootLocation() {
  const s = get(); if (s.chase || !s.asked) startLocation(true);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && get().chase) { lock = null; void awake(true); } });
}
