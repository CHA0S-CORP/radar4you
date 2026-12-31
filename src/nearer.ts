/**
 * The 3D box and the slice can sit where the selected radar only sees the air far above the rain, while the map there is
 * painted by a neighbour. Then their picture is made from the radar that sees the place best, at the same time.
 */
import { create } from 'zustand';
import { stationById, stations, volumeAt, type Station } from './data/archive';
import { engine, engineEvents } from './engine/client';
import { SMALL } from './engine/small';
import { rangeAz } from './radar/geo';
import { shownFrame, useApp, type Frame } from './state';

type S = ReturnType<typeof useApp.getState>;
type LL = [number, number];
/** Farther out than this (km) even the lowest beam is about 3 km up. Airport radars reach less far. */
const REACH = 160, SHORT = 85;
/** Radars that see a place much better than the selected one, best first. Empty when that one will do. */
export function nearerRadars(own: Station | undefined, at: LL, list: Station[] = stations): Station[] {
  if (!own) return []; const far = (s: Station) => rangeAz(s.lat, s.lon, ...at).s, d = far(own); if (d <= (own.kind === 'T' ? SHORT : REACH)) return [];
  return list.filter((s) => s.kind === 'W' && s.id !== own.id).map((s) => ({ s, d: far(s) })).filter((x) => x.d <= REACH && x.d < d * 0.7).sort((a, b) => a.d - b.d).slice(0, 3).map((x) => x.s);
}

export interface Nearer { /** Radar used instead of the selected one. Null: the selected one is used. */ radar: Station | null; /** Its scan for the moment on screen, once it is all in. */ frame?: Frame; /** Share of that scan that is in. */ got: number; /** It could not be had, so the selected radar is used after all. */ failed: boolean }
const NONE: Nearer = { radar: null, got: 0, failed: false };
/** Scans kept ready around the one on screen, so a loop can play from them. */
const KEEP = SMALL ? 1 : 10;

function make(tag: string, keep: number, place: (s: S) => LL | null) {
  const use = create<Nearer>(() => NONE), have = new Map<string, Frame>(), /** Which scan belongs to a moment of the selected radar. Null: none does. */ of = new Map<string, { at: number; ref: string | null }>();
  let who: Station[] = [], names = '', run = 0, busy = false, loading = '', mid = 0;
  const drop = (ids: string[]) => { for (const id of ids) have.delete(id); if (ids.length) void engine.drop(ids).catch(() => {}); };
  const edge = (s: S, f: Frame) => s.mode === 'live' && f === s.frames[s.frames.length - 1], key = (f: Frame) => f.id;
  /** At the live edge the newest scan can change while the selected radar is still making its own. */
  const stale = (s: S, f: Frame) => { const o = of.get(key(f)); return !o || (edge(s, f) && Date.now() - o.at > 60000); };
  const show = () => {
    const s = useApp.getState(), f = shownFrame(s), o = f && of.get(key(f)), frame = o?.ref ? have.get(o.ref) : undefined, was = use.getState();
    const next: Nearer = !who.length ? NONE : { radar: frame ? stationById(frame.info!.id.split('-')[1]) ?? who[0] : who[0], frame, got: frame ? 1 : o?.ref && o.ref === loading ? was.got : 0, failed: !!o && !o.ref };
    if (next.radar !== was.radar || next.frame !== was.frame || next.failed !== was.failed || next.got !== was.got) use.setState(next, true);
  };
  const wanted = (s: S) => { const f = shownFrame(s); if (!s.playing) mid = s.index; return s.frames.map((x, i) => ({ x, d: x === f ? -1 : Math.abs(i - mid) })).filter((q) => q.d < 0 || q.x.info).sort((a, b) => a.d - b.d).slice(0, keep).map((q) => q.x); };
  const pump = async () => {
    if (busy) return; busy = true;
    try {
      for (;;) {
        const s = useApp.getState(), list = who.length ? wanted(s) : [], mine = run, f = list.find((x) => stale(s, x)); if (!f) break;
        const t = edge(s, f) ? Date.now() : f.info ? (f.info.time + f.info.end) / 2 : f.time; let ref: string | null = null;
        for (const st of who) {
          try {
            const v = await volumeAt(st.id, t); if (mine !== run) break; if (!v) continue; const id = `${tag}-${st.id}-${v.id}`;
            if (!have.has(id)) {
              loading = id; if (f === shownFrame(useApp.getState())) { of.set(key(f), { at: of.get(key(f))?.at ?? 0, ref: of.get(key(f))?.ref ?? id }); show(); }
              const info = await engine.open(id, v.url, { lat: st.lat, lon: st.lon, alt: st.alt }, v.size, 'full', 'VEL', 2); if (mine !== run) { drop([id]); break; }
              have.set(id, { id, time: v.time, url: v.url, size: v.size, full: true, state: 'ready', got: v.size, total: v.size, info, rev: 1 });
              void engine.signatures(id).then((signatures) => { const h = have.get(id); if (h) { have.set(id, { ...h, signatures }); show(); } }, () => {});
            }
            ref = id; break;
          } catch { /* the next radar may do */ } finally { loading = ''; }
        }
        if (mine !== run) continue;
        of.set(key(f), { at: Date.now(), ref }); const now = new Set(wanted(useApp.getState()).map((x) => of.get(key(x))?.ref)); drop([...have.keys()].filter((id) => id !== ref && !now.has(id))); for (const [k, o] of of) if (o.ref && !have.has(o.ref)) of.delete(k); show();
      }
    } finally { busy = false; }
  };
  const look = () => {
    const s = useApp.getState(), at = s.drill || s.lesson ? null : place(s), next = at ? nearerRadars(stationById(s.station), at) : [], n = next.length ? `${s.station}|${next.map((x) => x.id).join()}` : '';
    if (n !== names) { names = n; who = next; run++; of.clear(); drop([...have.keys()]); }
    show(); if (who.length) void pump();
  };
  useApp.subscribe((s, p) => { if (s.volume !== p.volume || s.section !== p.section || s.index !== p.index || s.frames !== p.frames || s.station !== p.station || s.drill !== p.drill || s.lesson !== p.lesson || s.playing !== p.playing) look(); });
  const before = engineEvents.progress; let last = 0;
  engineEvents.progress = (id, got, total) => { if (id !== loading) return before(id, got, total); const t = performance.now(); if (t - last > 120 && total) { last = t; const f = shownFrame(useApp.getState()), o = f && of.get(key(f)); if (o?.ref === id && !have.has(id)) use.setState({ got: got / total }); } };
  /** Its tilts may have been let go to make room. This reads them again from disk when so. */
  const whole = (f: Frame) => engine.open(f.id, f.url!, f.info!.site, f.size!, 'full', 'VEL', 2);
  return { use, whole };
}
export const boxScan = make('box', KEEP, (s) => s.volume?.at ?? null);
export const cutScan = make('cut', SMALL ? 1 : 4, (s) => (s.section ? [(s.section[0][0] + s.section[1][0]) / 2, (s.section[0][1] + s.section[1][1]) / 2] : null));
/** Time of the scan a view should be showing, or an empty text while that one is still on its way. */
export const dueTime = (n: Nearer, own: string) => (!n.radar || n.failed ? own : n.frame ? String(n.frame.info!.time) : '');
