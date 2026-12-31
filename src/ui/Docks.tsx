import { maps } from '../maps';
import { offset } from '../follow';
import type { Fall } from '../radar/fall';
import { boxScan, cutScan } from '../nearer';
import { block, hasBlock } from '../engine/blocks';
import { SMALL } from '../engine/small';
import { covers, loadGround, type Ground } from '../render/terrain';
import { saveData } from './App';
import { Grip } from './Grip';
import { stage3d } from './stage3d';
import { Term } from './guide';
import { useEffect, useMemo, useRef, useState } from 'react';
import { engine } from '../engine/client';
import { VolumeRenderer } from '../render/volume3d';
import type { Flash, SetData, Stage, VolumeMode, VolumeView } from '../render/stage';
import { colorAt, isColumn, isLabel, nativeRange, product, DEFAULTS } from '../render/palettes';
import { loadBorders } from '../render/basemap';
import { APART, askable, currentFrame, drawable, fill, loading, loadWhole, motionUV, retryFailed, setPane, shownFrame, useApp, viewTime, volumeFrame, type Frame } from '../state';
import { updraftsIn, updraftVertices } from '../render/updraft';
import { cloudSpan, echoIn, startLevel, visible, type Echo } from '../radar/surface';
import { beamHeight, rangeAz, slantRange, D2R } from '../radar/geo';
import { atSolarHour, solarHour, sunPosition } from '../radar/sun';
import { IconButton, Seg, Say, Switch } from './bits';
import { compact, useCompact, useReturnFocus, useUi, words } from './mobile';
import { when } from '../time';

/** Phones only: cover the map with this view, and swap between 3D and slice when both are open. */
function Grow() { const big = useUi((s) => s.big); return <IconButton n={big ? 'shrink' : 'grow'} label={big ? 'Show the map' : 'Fill the screen'} onClick={() => useUi.setState({ big: !big })} />; }
function Swap() { const both = useApp((s) => !!s.volume && !!s.section), front = useUi((s) => s.front), phone = useCompact(); return phone && both ? <Seg label="View" value={front} options={[['vol', '3D'], ['sec', 'Slice']]} onChange={(front) => useUi.setState({ front })} /> : null; }

/** The scan a view is made from: the selected radar's, or that of one much closer to the place. */
function useVolume(from: typeof boxScan) { const own = useApp((s) => volumeFrame(s, from === boxScan)), n = from.use(), other = n.radar && !n.failed ? n.radar : null; return { frame: other ? n.frame : own, other, got: n.got }; }
/** Zoom out when the box has grown past the edge of the map. */
function reveal({ at, half }: { at: [number, number]; half: number }) { const m = maps.find(Boolean), b = m?.getBounds(), y = half / 111.195, x = y / Math.cos(at[0] * D2R), s = useApp.getState(); if (!m || !b || s.drill || s.lesson) return; if (b.getNorth() < at[0] + y || b.getSouth() > at[0] - y || b.getEast() < at[1] + x || b.getWest() > at[1] - x) m.fitBounds([[at[1] - x, at[0] - y], [at[1] + x, at[0] + y]], { padding: 30, duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 400 }); }
/** Block size while a loop plays, and why there may be none. */
const LOOP = 128, GONE = 'let go', forget = (id: string) => useApp.setState((s) => { const pieces = new Map(s.pieces); pieces.delete(id); return { pieces }; });
/** 3D and the slice need whole scans, which take longer than the low tilt the maps start with. Says how far that is. */
function Ready() {
  const n = useApp((s) => s.frames.filter((f) => !f.live && f.state === 'ready' && (!f.info?.partial || (!s.section && s.pieces.has(f.id)))).length), all = useApp((s) => s.frames.filter((f) => !f.live && f.state !== 'failed').length), phone = useCompact();
  return n < all && all > 1 && !phone ? <span className="dim ready" role="status" title="3D and the slice need all heights of a scan. The loop plays the scans that are ready and takes in the others as they arrive.">{n} of {all} scans ready</span> : null;
}
/** Oldest a flash may be, and the newest, against the end of the scan on screen. */
const FLASH_AGE = 260000, FLASH_AHEAD = 60000;
const paintable = (id: ReturnType<typeof product>['id']) => (isColumn(id) || isLabel(id) ? 'REF' : id);

const NO_FLASHES: Flash[] = [];
const POINTS = ['north', 'north-northeast', 'northeast', 'east-northeast', 'east', 'east-southeast', 'southeast', 'south-southeast', 'south', 'south-southwest', 'southwest', 'west-southwest', 'west', 'west-northwest', 'northwest', 'north-northwest'];
const clock = (h: number) => { const m = Math.round(h * 60) % 1440, k = Math.floor(m / 60); return `${k % 12 || 12}:${String(m % 60).padStart(2, '0')} ${k < 12 ? 'am' : 'pm'}`; };
const sunText = ({ az, el }: { az: number; el: number }) => { const at = POINTS[Math.round(az / 22.5) % 16]; return el > 0.5 ? `Sun ${Math.round(el)}° up in the ${at}` : el > -6 ? `Twilight, sun just down in the ${at}` : 'Night, lit by a stand-in moon'; };
const HOME = { yaw: -0.6, pitch: 0.42, dist: 3.6 }, SHOWN = { shell: 45, cloud: 25, real: 8, span: 38 }, NAMES: Record<VolumeMode, string> = { shell: 'surface', cloud: 'limit', real: 'cloud limit' };
/** From near the ground with the light coming over the left shoulder, which gives the cloud its relief. */
const fromGround = (sun: { az: number; el: number }) => ({ yaw: -((sun.el > -5 ? sun.az : 165) + 105) * D2R, pitch: -0.19, dist: 2.45 });
type Camera = Omit<VolumeView, 'sun' | 'threshold'>;

/** `flashes` is where satellite lightning plugs in: positions in box units (see Flash), at most 16. Empty means none is drawn. */
/** Real satellite flashes inside the box. The satellite gives no height, so they glow at mid-storm level. */
function useFlashes(): Flash[] {
  const all = useApp((s) => s.flashes), on = useApp((s) => s.layers.lightning), v = useApp((s) => s.volume), playing = useApp((s) => s.playing), live = useApp((s) => s.mode === 'live' && s.index >= s.frames.length - 1), t = useApp(viewTime);
  return useMemo(() => {
    // Lightning is only fetched for a resting scan. During a loop the last set would light up scans it does not belong to.
    if (!v || !on || !all.length || playing) return NO_FLASHES; const k = Math.cos(v.at[0] * D2R) * 111.195;
    const out = all.filter((f) => live || (f.t > t - FLASH_AGE && f.t < t + FLASH_AHEAD)).map((f) => ({ id: `${f.t}/${f.lat}/${f.lon}`, x: ((f.lon - v.at[1]) * k) / v.half, y: ((f.lat - v.at[0]) * 111.195) / v.half, z: 0.45, energy: Math.max(0.25, Math.min(1, Math.log10(1 + f.e) / 3)), t: f.t })).filter((f) => Math.abs(f.x) < 1 && Math.abs(f.y) < 1).sort((a, b) => b.t - a.t).slice(0, 16);
    return out.length ? out.map(({ id, x, y, z, energy }) => ({ id, x, y, z, energy })) : NO_FLASHES;
  }, [all, on, v?.at[0], v?.at[1], v?.half, playing, live, t]);
}
export function VolumeDock() {
  // Trying again after a driver failure needs a fresh canvas
  const flashes = useFlashes(), [from, setFrom] = useState<{ n: number; v?: Camera }>({ n: 0 }); return <VolumeView3D key={from.n} flashes={flashes} start={from.v} again={(v) => setFrom({ n: from.n + 1, v })} />;
}
function VolumeView3D({ flashes = NO_FLASHES, start, again }: { flashes?: Flash[]; start?: Camera; again: (v: Camera) => void }) {
  const root = useRef<HTMLDivElement>(null), box = useRef<HTMLDivElement>(null), cv = useRef<HTMLCanvasElement>(null), rd = useRef<Stage>(null), fed = useRef<{ data: SetData; lines: number[] } | null>(null), moved = useRef(false);
  const vol = useApp((s) => s.volume)!, { frame, other, got } = useVolume(boxScan), home0 = useApp((s) => s.station), pid = useApp((s) => paintable(s.panes[s.active].product)), pals = useApp((s) => s.palettes), motion = useApp((s) => s.motion), envRev = useApp((s) => s.envRev), mi = useApp((s) => s.imperial), playing = useApp((s) => s.playing);
  const [v, setV] = useState<Camera>(start ?? { ...HOME, exag: 1.6, mode: 'shell', clip: 0, clipYaw: 0 }), [level, setLevel] = useState<Partial<Record<VolumeMode, number>>>({}), [auto, setAuto] = useState(SHOWN), [hour, setHour] = useState<number | null>(null), [err, setErr] = useState(''), [marks, setMarks] = useState<{ x: number; y: number; t: string; up?: boolean }[]>([]), [knobs, setKnobs] = useState(true);
  const [shown, setShown] = useState<{ time: number; echo: Echo; data: Uint8Array; nx: number; at: [number, number]; half: number; from: string; most?: Fall['most']; snow?: boolean } | null>(null), [slow, setSlow] = useState(false), [trouble, setTrouble] = useState<{ m: string; stuck: boolean } | null>(null), [building, setBuilding] = useState(false), [tries, setTries] = useState(0), [seen, setSeen] = useState<boolean | null>(null), real = v.mode === 'real', threshold = level[v.mode] ?? auto[v.mode];
  const phone = useCompact(); useReturnFocus();
  const scan = shown?.time ?? frame?.info?.time ?? 0, sun = useMemo(() => sunPosition(hour === null ? scan : atSolarHour(scan, vol.at[1], hour), vol.at[0], vol.at[1]), [scan, hour, vol.at[0], vol.at[1]]);
  const view = useMemo<VolumeView>(() => ({ ...v, threshold, sun, span: auto.span }), [v, threshold, sun, auto.span]), units = useRef(mi); units.current = mi;

  const follows = useApp((s) => s.boxFollows), storm = useApp((s) => s.boxStorm), rising = useApp((s) => s.updrafts), practice = useApp((s) => s.drill || !!s.lesson), sureOf = useApp((s) => (s.updrafts && s.volume ? askable(s) : ''));
  // The box in the picture may lag behind the one on the map by a moment, so the arrows go by the picture
  const ups = useMemo(() => (rising && !practice && shown && frame?.signatures && frame.info?.time === shown.time ? updraftsIn(frame.signatures.hits, shown.at, shown.half, 18) : []), [rising, practice, shown, frame?.signatures, frame?.info?.time]), ribbons = useMemo(() => updraftVertices(ups, shown?.half ?? 1, 18), [ups]);
  // Real ground is fetched for the Real view only, and never in practice or lessons, where it would give the place away
  const [land, setLand] = useState<Ground | null>(null), digging = useRef(false), lands = useRef<Ground | null>(null), wantsLand = real && !practice, good = land && covers(land, vol.at, vol.half); lands.current = wantsLand ? land : null;
  useEffect(() => {
    if (!wantsLand || good || saveData()) return; const stop = new AbortController(), at = vol.at, half = vol.half; digging.current = true;
    const t = setTimeout(() => { const late = setTimeout(() => stop.abort(), 20000); loadGround(at, half, compact(), stop.signal).then((g) => { if (!stop.signal.aborted) setLand(g); }, () => {}).finally(() => { clearTimeout(late); digging.current = false; }); }, 400);
    return () => { clearTimeout(t); stop.abort(); digging.current = false; };
  }, [wantsLand, !!good, good ? 0 : vol.at[0], good ? 0 : vol.at[1], good ? 0 : vol.half]);
  // Ground from far away is worse than none
  const under = land && shown && wantsLand && Math.hypot(...offset(land.at, shown.at)) < land.half * 3 ? land : null;
  useEffect(() => { if (shown) rd.current?.setGround(under, shown.at); }, [under, shown, building]);
  const latest = useRef({ view, flashes, ups, ribbons }); latest.current = { view, flashes, ups, ribbons };
  useEffect(() => {
    if (root.current!.clientHeight < 480) setKnobs(false);
    // Below this width the map, the 3D view and a side panel do not fit beside each other
    if (matchMedia('(max-width: 1100px)').matches) useApp.setState({ tab: null });
  }, []);
  // The Real view brings three.js, so it is loaded only when wanted, and draws on a canvas of its own
  useEffect(() => {
    let off = false, r: Stage | null = null; const fit = () => { const c = cv.current!, d = Math.min(1.5, devicePixelRatio); r?.resize(Math.max(1, Math.round(c.clientWidth * d)), Math.max(1, Math.round(c.clientHeight * d))); };
    const begin = (make: new (c: HTMLCanvasElement) => Stage) => {
      if (off) return; try { r = rd.current = new make(cv.current!); } catch (e) { setBuilding(false); setTrouble({ m: (e as Error).message, stuck: true }); return; }
      wire(r); fit(); r.show(latest.current.view); if (fed.current) { r.setData(...fed.current.data); r.setLines(fed.current.lines); } r.flashes = latest.current.flashes; r.setUpdrafts(latest.current.ribbons); if (!real) void import('../render/real3d').catch(() => {}); else setBuilding(false);
    };
    setSeen(null); setTrouble(null); if (real) { setBuilding(true); import('../render/real3d').then((m) => begin(m.RealRenderer), () => { if (!off) { setBuilding(false); setTrouble({ m: 'The Real view could not be loaded. Check the internet connection.', stuck: true }); } }); } else begin(VolumeRenderer);
    const ro = new ResizeObserver(fit); ro.observe(box.current!); window.addEventListener('resize', fit); // also fires when the window moves to a screen with another pixel density
    // React's wheel handler is passive, so a trackpad pinch would zoom the whole page instead of the storm
    const wheel = (e: WheelEvent) => { e.preventDefault(); moved.current = true; zoom(Math.exp(e.deltaY * (e.deltaMode === 1 ? 16 : 1) * (e.ctrlKey ? 0.01 : 0.0012))); }, c = cv.current!; c.addEventListener('wheel', wheel, { passive: false });
    return () => { off = true; ro.disconnect(); window.removeEventListener('resize', fit); c.removeEventListener('wheel', wheel); r?.dispose(); rd.current = null; setBuilding(false); };
  }, [real]);
  const wire = (r: Stage) => {
    r.onTrouble = (m, stuck) => setTrouble(m ? { m, stuck } : null); r.onBusy = setBuilding; r.onSeen = setSeen;
    let was = ''; const w0 = () => cv.current?.clientHeight ?? 400;
    r.onDraw = () => {
      const w = r.view!, z = r.zTop(w), us = units.current;
      // Heights go on whichever corner of the box is furthest left, so they never sit on the storm
      const [cx, cy] = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map((c) => ({ c, x: r.project(c[0], c[1], 0)[0] })).sort((a, b) => a.x - b.x)[0].c;
      const next: { x: number; y: number; t: string; up?: boolean }[] = !r.ready || w.mode === 'real' ? [] : (us ? [20, 40] : [5, 10, 15]).map((q) => { const [x, y] = r.project(cx, cy, ((us ? q / 3.28084 : q) / r.top) * z); return { x: +x.toFixed(4), y: +y.toFixed(4), t: `${q} ${us ? 'kft' : 'km'}` }; }).filter((q, i, all) => i === all.length - 1 || Math.abs(q.y - all[all.length - 1].y) * w0() > 16 * (all.length - 1 - i)); /* in a wide, flat box the lower ones would lie on each other */
      if (r.ready) for (const q of latest.current.ups) { const [x, y] = r.project(q.x / r.half, q.y / r.half, (q.to / r.top) * z); if (x > 0.05 && x < 0.95 && y > 0.08 && y < 0.95) next.push({ x: +x.toFixed(4), y: +y.toFixed(4), t: 'Likely updraft', up: true }); }
      const key = JSON.stringify(next); if (key !== was) { was = key; setMarks(next); }
    };
  };
  useEffect(() => { rd.current?.show(view); }, [view, mi]);
  useEffect(() => { stage3d.current = { draw: (turn, film) => rd.current?.draw({ ...view, yaw: view.yaw + turn }, view.mode === 'real' ? 6 : 3, film), restore: () => rd.current?.show(view), idle: () => !!rd.current && !busy.current && !want.current && !digging.current, mode: view.mode }; if (cv.current && shown) cv.current.dataset.time = String(shown.time); /* the exporter waits for this: cloud, sun and camera now all belong to that scan */ return () => { stage3d.current = null; }; }, [view, shown]);
  useEffect(() => { if (rd.current) rd.current.flashes = flashes; }, [flashes]);
  useEffect(() => { rd.current?.setUpdrafts(ribbons); }, [ribbons]);

  // Only the newest request matters. The loop below always finishes with it, however quickly they come in.
  const want = useRef<(() => Promise<void>) | null>(null), busy = useRef(false), asked = useRef(0), closed = useRef(false);
  useEffect(() => { closed.current = false; return () => { closed.current = true; want.current = null; }; }, []);
  const pump = async () => {
    if (busy.current) return; busy.current = true; const late = setTimeout(() => setSlow(true), 350);
    while (want.current && !closed.current) { const job = want.current; want.current = null; try { await job(); if (!closed.current) setErr(''); } catch (e) { if (!closed.current) setErr((e as Error).message); } }
    clearTimeout(late); busy.current = false; if (!closed.current) setSlow(false);
  };
  const uv = pid === 'SRV' ? motion : null, tuned = useRef({ box: '', at: SHOWN });
  /** The part of a scan inside the box, and its rain. Fails when the scan has left memory and no part of it was kept. */
  const piece = async (f: Frame, nx: number): Promise<[Uint8Array, Fall | null]> => {
    const p = product(pid), [lo, hi] = nativeRange(pals[pid]), { at, half } = vol, m = uv && motionUV(uv), id = [f.id, f.live || other ? f.rev : '', envRev, at, half], one = [...id, p.field, nx, lo, hi, m && [m.u, m.v], real].join('|'), two = ['fall', ...id].join('|');
    const gone = () => { const x = useApp.getState().frames.find((q) => q.id === f.id); return !!x && !x.live && !!x.info?.partial; }, from = <T,>(key: string, bytes: number, make: () => Promise<T>) => { if (gone() && !hasBlock(key)) throw new Error(GONE); /* it can also leave while the block is being cut */ return block(key, bytes, async () => { const r = await make(); if (gone()) throw new Error(GONE); return r; }); };
    return [await from(one, nx * nx * 144, () => engine.block(f.id, p.field, at[0], at[1], half, nx, 72, 18, lo, hi, m, real)), real ? await from(two, 1e5, () => engine.fall(f.id, at[0], at[1], half)) : null];
  };
  // A long loop does not fit in memory whole. So every scan is loaded once, its part inside the box is kept, and the rest may go again. A box that follows a storm is somewhere else in every scan, so there only the scans in memory play
  useEffect(() => {
    useApp.setState({ pieces: new Map() }); if (other || storm || practice) return; let stop = false; const failed = new Set<string>(), nap = (ms: number) => new Promise((r) => setTimeout(r, ms));
    void (async () => {
      await nap(700);
      while (!stop) {
        const s = useApp.getState(), todo = s.frames.map((f, i) => ({ f, d: Math.abs(i - s.index) })).filter(({ f }) => f.info && f.state === 'ready' && !f.live && !s.pieces.has(f.id) && !failed.has(f.id)).sort((a, b) => a.d - b.d), next = todo.find((x) => x.f.full)?.f;
        if (next) { try { await piece(next, LOOP); if (!stop) useApp.setState((x) => ({ pieces: new Map(x.pieces).set(next.id, next.info!) })); } catch (e) { if ((e as Error).message !== GONE) failed.add(next.id); } await nap(s.playing ? 60 : 10); }
        else if (!todo.length || SMALL || saveData() || loading()) await nap(1000);
        else if (!(await loadWhole(todo[0].f.id))) failed.add(todo[0].f.id);
      }
    })();
    return () => { stop = true; };
  }, [pid, pals, vol.at[0], vol.at[1], vol.half, envRev, uv, real, !!other, !!storm, practice]);
  useEffect(() => {
    if (!frame) return;
    const fine = compact() ? 144 : 208; // enough for a phone screen, at half the memory and time
    const rush = playing || (useApp.getState().making === null && performance.now() - asked.current < 250); asked.current = performance.now();
    const job = async (nx: number) => {
      const p = product(pid), pal = pals[pid], { at, half } = vol;
      if (other) await boxScan.whole(frame);
      const got = await piece(frame, nx).catch((e: Error) => { if (e.message !== GONE) throw e; forget(frame.id); return null; }); if (!got) return;
      const [d, fall] = got, b = await loadBorders().catch(() => null);
      if (closed.current) return;
      const k = Math.cos(at[0] * D2R) * 111.195, out: number[] = [];
      if (b) for (const line of [...b.counties.coordinates, ...b.states.coordinates]) for (let i = 1; i < line.length; i++) { const x0 = ((line[i - 1][0] - at[1]) * k) / half, y0 = ((line[i - 1][1] - at[0]) * 111.195) / half, x1 = ((line[i][0] - at[1]) * k) / half, y1 = ((line[i][1] - at[0]) * 111.195) / half; const c = clip(x0, y0, x1, y1); if (c) out.push(c[0], c[1], 0.002, c[2], c[3], 0.002); }
      // A new box picks its own starting levels. From scan to scan they hold still, so a loop shows the storm change and not the setting, unless nothing would show.
      const echo = echoIn(d, nx), box = `${useApp.getState().boxStorm?.id ?? at}/${half}`, q = tuned.current, was = q.at, best = { shell: startLevel('shell', echo), cloud: startLevel('cloud', echo), real: startLevel('real', echo) }, span = cloudSpan(echo, best.real);
      if (echo.peak > 5) { const same = q.box === box, pick = (m: VolumeMode) => (same ? visible(m, was[m], echo) : Math.abs(best[m] - was[m]) < 3 && visible(m, was[m], echo)) ? was[m] : best[m]; q.box = box; q.at = { shell: pick('shell'), cloud: pick('cloud'), real: pick('real'), span: same && visible('real', was.real, echo) ? was.span : Math.abs(span - was.span) < 4 ? was.span : span }; if (q.at.span !== was.span || q.at.shell !== was.shell || q.at.cloud !== was.cloud || q.at.real !== was.real) setAuto(q.at); }
      fed.current = { data: [d, nx, 72, half, 18, pal, pals.REF, p.id === 'REF', /* A followed storm stays put in the box, so its last picture must not slide along with the ground */ useApp.getState().boxStorm ? undefined : at, { time: frame.info!.time, fall }], lines: out }; /* The next step of a loop is made ready while this one is on screen. A box that follows a storm will be somewhere else by then */ if (playing && !useApp.getState().boxStorm) { const s = useApp.getState(), i = s.frames.findIndex((f) => f.id === frame.id), next = i < 0 ? undefined : [...s.frames.slice(i + 1), ...s.frames.slice(0, i)].find((f) => drawable(s, f) && !f.live); if (next) void piece(next, nx).catch(() => {}); }
      rd.current?.setData(...fed.current.data); if (lands.current) rd.current?.setGround(lands.current, at); rd.current?.setLines(out); setShown({ time: frame.info!.time, echo, data: d, nx, at, half, from: other?.id ?? home0, most: fall?.most, snow: !!fall && fall.freeze !== null && fall.freeze < 0.3 });
    };
    // While the box is being dragged or the loop is running, a coarser block keeps up; sharpen once things settle
    const part = !!frame.info?.partial && !frame.live; // of a scan that left memory only the coarser block is kept, until it is loaded again
    want.current = async () => { await job(rush || part ? LOOP : fine); if (rush && !playing && !part) want.current ??= () => job(fine); };
    void pump();
  }, [frame?.id, frame?.rev, pid, pals, vol.at[0], vol.at[1], vol.half, envRev, playing, uv, tries, real]);

  const lowest = useMemo(() => { const t = frame?.info?.tilts, s = frame?.info?.site; if (!t?.length || !s) return 0; const d = Math.max(0, rangeAz(s.lat, s.lon, ...vol.at).s - vol.half), el = Math.min(...t.map((x) => x.el)); return beamHeight(slantRange(d, el), el); }, [frame?.info, vol.at[0], vol.at[1], vol.half]);
  // What the radar could not see here, in plain words: the highest and lowest beams over the middle of the box
  const gap = useMemo(() => {
    const info = (frame && useApp.getState().pieces.get(frame.id)) ?? frame?.info, t = info?.tilts, s = info?.site; if (!t?.length || !s) return '';
    const d = rangeAz(s.lat, s.lon, ...vol.at).s, at = (el: number) => beamHeight(slantRange(d, el), el), hi = at(Math.max(...t.map((x) => x.el))), lo = at(Math.min(...t.map((x) => x.el))), h = (km: number) => (mi ? `${Math.round(km * 3.28084)} kft` : `${km.toFixed(0)} km`);
    const k = Math.cos(vol.at[0] * D2R) * 111.195, reach = vol.half + 15, over = Math.abs(s.lon - vol.at[1]) * k < reach && Math.abs(s.lat - vol.at[0]) * 111.195 < reach;
    if (real) return over ? 'Cloud over the radar is filled in: it cannot look straight up' : lo > 1.8 ? `The lowest beam passes ${h(lo)} up here` : '';
    if (vol.half > 60 && hi < 14) return ''; // true for the middle of such a wide box, not for the rest of it
    return hi < 3 ? 'The radar stands here and cannot look straight up, so the middle stays open' : hi < 14 ? `Too close to the radar to see above ${h(hi)}` : lo > 1.8 ? `The lowest beam passes ${h(lo)} up here` : '';
  }, [frame?.info, vol.at[0], vol.at[1], vol.half, mi, real]);

  // Never leave an empty box unexplained: say what is missing, and offer the way out
  const now = useApp((s) => currentFrame(s)), any = useApp((s) => s.frames.length > 0), listing = useApp((s) => s.status), problem = useApp((s) => s.problem), cells = useApp((s) => shownFrame(s)?.cells ?? s.frames.findLast((f) => f.cells)?.cells);
  const left = useMemo(() => { if (!shown || v.clip <= 0) return shown?.echo; const nx = -Math.sin(v.clipYaw), ny = Math.cos(v.clipYaw), c = (Math.abs(nx) + Math.abs(ny)) * (2 * v.clip - 1); return echoIn(shown.data, shown.nx, (x, y) => x * nx + y * ny >= c); }, [shown, v.clip, v.clipYaw]);
  const old = !!shown && !frame && ((!!now && Math.abs(shown.time - now.time) > APART) || (!!other && shown.from !== other.id));
  const say = ((): { t: string; go?: [string, () => void]; bar?: number; bad?: boolean } | null => {
    if (trouble) return { t: trouble.m, bad: true, go: trouble.stuck ? ['Try again', () => again(v)] : undefined };
    if (err) return pid !== 'REF' && /not in this scan/.test(err) ? { t: `This scan has no ${product(pid).name.toLowerCase()} to paint with.`, bad: true, go: ['Paint with reflectivity', () => setPane({ product: 'REF' })] } : { t: `This scan could not be turned into 3D. ${err}`, bad: true, go: ['Try again', () => { setErr(''); void fill(); setTries((n) => n + 1); }] };
    if (!shown || old) {
      if (frame) return { t: 'Building the storm' };
      if (other) return { t: `Loading the scan from ${other.id}, ${other.name}, which is closer to this box`, bar: got };
      if (now?.state === 'failed') return { t: `This scan could not be loaded. ${now.error ?? ''}`, bad: true, go: ['Try again', () => retryFailed(now.id)] };
      if (!any && problem && !listing) return { t: problem, bad: true };
      // While the newest scan is still being made, the one before it is what we wait for
      const f = now?.live ? useApp.getState().frames.findLast((x) => !x.live && x.state !== 'failed') ?? now : now;
      return f?.live ? { t: 'The radar is still making this scan. 3D needs all of its heights.' } : { t: any ? 'Loading the whole scan' : 'Finding scans', bar: f?.total ? Math.min(1, f.got / f.total) : undefined };
    }
    if (building) return { t: 'Preparing the 3D view. The first time can take a few seconds.' };
    // The picture itself has the last word once it has settled; before that, and in a running loop, the data do
    if (seen !== null && !playing ? seen : visible(v.mode, threshold, left!)) return null;
    if (!visible(v.mode, threshold, left!) && visible(v.mode, threshold, shown.echo)) return { t: 'The slice has cut everything away.', go: ['Undo the slice', () => setV((x) => ({ ...x, clip: 0 }))] };
    const p = Math.round(shown.echo.peak), low = startLevel(v.mode, shown.echo);
    if (p > 5 && low < threshold && visible(v.mode, low, shown.echo)) return { t: `Nothing here is stronger than ${threshold} dBZ. The strongest echo is ${p} dBZ.`, go: [`Lower the ${NAMES[v.mode]} to ${low}`, () => { tuned.current.at = { ...tuned.current.at, [v.mode]: low }; setAuto(tuned.current.at); setLevel((x) => ({ ...x, [v.mode]: undefined })); }] };
    if (visible(v.mode, threshold, left!) && !real && moved.current) return { t: 'The storm is outside the picture.', go: ['Reset the view', () => { moved.current = false; set(home()); }] };
    if (p > 5 && real) return { t: `The echo here is too weak or too low to draw as a cloud. The strongest is ${p} dBZ.`, go: ['Show it as a shell', () => { setLevel((x) => ({ ...x, shell: undefined })); setV((x) => ({ ...x, mode: 'shell', ...(moved.current ? {} : HOME) })); }] };
    const near = cells?.length ? cells.map((c) => ({ c, d: rangeAz(...vol.at, c.lat, c.lon).s })).sort((a, b) => a.d - b.d)[0].c : null;
    if (p <= 5 && lowest > 3) return { t: `No radar sees low enough here to show rain in 3D. The lowest beam passes ${mi ? `${Math.round(lowest * 3.28084)} kft` : `${lowest.toFixed(0)} km`} up.` };
    return { t: p > 5 && p < 30 ? `Only specks of weak echo in this box, up to ${p} dBZ.` : `The radar sees no rain or storm in this box at ${when(shown.time)}.`, go: near ? ['Go to the nearest storm', () => useApp.setState({ volume: { ...vol, at: [near.lat, near.lon] } })] : undefined };
  })();
  const whole = shown && !other && now?.info?.partial && now.live && frame && frame.id !== now.id;

  const ptr = useRef(new Map<number, [number, number]>()), set = (p: Partial<Camera>) => setV((x) => ({ ...x, ...p })), zoom = (f: number) => setV((x) => ({ ...x, dist: Math.max(1.2, Math.min(8, x.dist * f)) }));
  const mode = (m: VolumeMode) => setV((x) => ({ ...x, ...(moved.current ? {} : m === 'real' ? fromGround(sun) : HOME), mode: m }));
  const low = real ? -0.22 : 0.03; // the Real camera may drop to the ground and look up
  const home = () => (real ? fromGround(sun) : HOME), up = (e: React.PointerEvent) => ptr.current.delete(e.pointerId);
  return <div className="dock vol3" ref={root}><Grip of="vol" name="Size of the 3D view" />
    <div className="bar"><h2><Term k="volume">3D storm</Term>{shown && <span className="t-top">{`, ${when(shown.time)}`}</span>}</h2><Ready /><Swap /><Seg label="Rendering" value={v.mode} options={[['shell', 'Shell'], ['cloud', 'Cloud'], ['real', 'Real']]} onChange={mode} /><Grow /><IconButton n="close" className="cr-icon shut" label="Close 3D view" onClick={() => useApp.setState({ volume: null })} />
      <div className="sub">{real ? <span className="sun">{sunText(sun)}</span> : <Seg label="Paint with" value={pid} options={[['REF', 'Refl'], ['SRV', 'Wind'], ['ROT', 'Rotation'], ['RHO', 'CC'], ['ZDR', 'ZDR']]} onChange={(product) => setPane({ product })} />}
        {real && hour !== null && <button className="cr-btn" onClick={() => setHour(null)}>Use scan time</button>}<button className="cr-btn" aria-expanded={knobs} onClick={() => { setKnobs(!knobs); if (phone) useUi.setState({ big: !knobs }); }}>Adjust</button></div></div>
    <div className="scene" ref={box}>
      <canvas key={real ? 'real' : 'plain'} ref={cv} tabIndex={0} style={old ? { opacity: 0 } : undefined} aria-label="3D storm view. Arrow keys orbit, plus and minus zoom, Home resets." title={words('Drag to orbit, scroll to zoom, double-click to reset')} onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); ptr.current.set(e.pointerId, [e.clientX, e.clientY]); }} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up} onDoubleClick={() => { moved.current = false; set(home()); }}
        onPointerMove={(e) => { const m = ptr.current, o = m.get(e.pointerId); if (!o) return; moved.current = true; const dx = e.clientX - o[0], dy = e.clientY - o[1]; if (m.size === 2) { const q = [...m].find(([id]) => id !== e.pointerId)![1]; zoom(Math.max(20, Math.hypot(o[0] - q[0], o[1] - q[1])) / Math.max(20, Math.hypot(e.clientX - q[0], e.clientY - q[1]))); } else setV((x) => ({ ...x, yaw: x.yaw - dx * 0.007, pitch: Math.max(low, Math.min(1.54, x.pitch + dy * 0.006)) })); m.set(e.pointerId, [e.clientX, e.clientY]); }}
        onKeyDown={(e) => { const go: Record<string, () => void> = { ArrowLeft: () => set({ yaw: v.yaw + 0.1 }), ArrowRight: () => set({ yaw: v.yaw - 0.1 }), ArrowUp: () => set({ pitch: Math.min(1.54, v.pitch + 0.08) }), ArrowDown: () => set({ pitch: Math.max(low, v.pitch - 0.08) }), '+': () => zoom(0.9), '=': () => zoom(0.9), '-': () => zoom(1.1), Home: () => set(home()) }; if (!go[e.key] || e.metaKey || e.ctrlKey) return; moved.current = e.key !== 'Home'; go[e.key](); e.preventDefault(); e.stopPropagation(); }} />
      {marks.map((m, i) => <span key={m.t + i} className={m.up ? 'ht up' : 'ht'} style={{ left: m.up ? `${m.x * 100}%` : `max(48px, ${m.x * 100}%)`, top: `${m.y * 100}%` }}>{m.t}</span>)}
      {say && <div className="say cr-note" role={say.bad ? 'alert' : 'status'}><span><Say>{say.t}</Say></span>{say.bar !== undefined && <progress value={say.bar} aria-label="Loaded" />}{say.go && <button className="cr-btn" onClick={say.go[1]}>{say.go[0]}</button>}</div>}
      <p className="why">{shown && !old && <><span className="t-low">{when(shown.time)}</span>{!frame ? <span>Waiting for the rest of this scan. Showing {when(shown.time)}.</span> : slow && <span>Updating</span>}{whole && <span>Newest whole scan. The next one is still being made.</span>}{other && shown.from === other.id && <span>From {other.id}, {other.name}, which is closer to this box</span>}{gap && <span>{gap}</span>}{real && !say && !practice && shown.most && shown.most.rain >= 0.3 && <span>{shown.snow ? 'Falls as snow: the air is freezing down to the ground' : <>Rain up to {mi ? `${(shown.most.rain / 25.4).toFixed(shown.most.rain < 12 ? 2 : 1)} in/h` : `${shown.most.rain.toFixed(shown.most.rain < 10 ? 1 : 0)} mm/h`}, water aloft (VIL) up to {Math.round(shown.most.vil)} kg/m²{shown.most.hail >= 6 ? `, hail up to ${mi ? `${(shown.most.hail / 25.4).toFixed(1)} in` : `${Math.round(shown.most.hail)} mm`}` : ''}</>}</span>}{real && !say && <span>Cloud estimated from radar echo; {under ? 'fine detail is illustrative. Ground: USGS photos and public elevation data' : 'fine detail and ground are illustrative'}{flashes.length > 0 ? `. ${flashes.length === 16 ? '16 or more' : flashes.length} real lightning ${flashes.length === 1 ? 'flash' : 'flashes'} at the time of this scan${matchMedia('(prefers-reduced-motion: reduce)').matches ? '' : ', replayed in turn'}. Bolt shape and height are illustrative` : ''}</span>}</>}</p>
    </div>
    {knobs && <div className="knobs">
      {!practice && <div className="ways"><Switch on={follows} set={(boxFollows) => useApp.setState({ boxFollows })} hint={!follows ? 'The box moves along with it' : storm?.gone ? `Storm ${storm.id} is not in this scan` : storm ? `Following storm ${storm.id}` : 'No tracked storm in this box'}>Follow the storm</Switch>
        <Switch on={rising} set={(updrafts) => useApp.setState({ updrafts })} hint={!rising ? 'Arrows where the radar sees signs of one' : ups.length ? `Estimated from a ${[...new Set(ups.flatMap((u) => u.by))].map((k) => (k === 'BWER' ? 'weak echo vault' : 'ZDR column')).join(' and a ')}` : frame?.signatures ? `No sign of one in this box. ${frame.signatures.cannot.join(' ')}` : other ? 'Looking for signatures.' : sureOf}>Updraft</Switch></div>}
      {real && <label>Time of day<span>{hour === null ? 'As scanned' : clock(hour)}</span><input className="cr-range" type="range" min={0} max={24} step={0.25} value={hour ?? solarHour(scan, vol.at[1])} onChange={(e) => setHour(+e.target.value)} title="Local sun time. Moves the sun, not the storm." /></label>}
      <label>{v.mode === 'shell' ? 'Surface at' : real ? 'Cloud from' : 'Hide below'}<span>{threshold} dBZ</span><input className="cr-range" type="range" min={real ? 0 : 5} max={real ? 40 : 70} value={threshold} onChange={(e) => setLevel((x) => ({ ...x, [v.mode]: +e.target.value }))} /></label>
      <label>Slice from the front<span>{Math.round(v.clip * 100)}%</span><input className="cr-range" type="range" min={0} max={0.95} step={0.01} value={v.clip} onPointerDown={() => set({ clipYaw: v.yaw })} onChange={(e) => set({ clip: +e.target.value, ...(v.clip === 0 && { clipYaw: v.yaw }) })} /></label>
      <label>Height stretch<span>{v.exag.toFixed(1)}×</span><input className="cr-range" type="range" min={1} max={4} step={0.1} value={v.exag} onChange={(e) => set({ exag: +e.target.value })} /></label>
      <label>Box width<span>{mi ? `${Math.round((vol.half * 2) / 1.609)} mi` : `${Math.round(vol.half * 2)} km`}</span><input className="cr-range" type="range" min={8} max={150} value={vol.half} onChange={(e) => useApp.setState({ volume: { ...vol, half: +e.target.value } })} onPointerUp={() => reveal(vol)} onKeyUp={() => reveal(vol)} /></label>
    </div>}
  </div>;
}
function clip(x0: number, y0: number, x1: number, y1: number): number[] | null {
  let a = 0, b = 1; const dx = x1 - x0, dy = y1 - y0;
  for (const [p, q] of [[-dx, x0 + 1], [dx, 1 - x0], [-dy, y0 + 1], [dy, 1 - y0]]) { if (p === 0) { if (q < 0) return null; } else { const r = q / p; if (p < 0) { if (r > b) return null; if (r > a) a = r; } else { if (r < a) return null; if (r < b) b = r; } } }
  return [x0 + a * dx, y0 + a * dy, x0 + b * dx, y0 + b * dy];
}

export function SectionDock() {
  const line = useApp((s) => s.section)!, { frame, other } = useVolume(cutScan), pid = useApp((s) => paintable(s.panes[s.active].product)), pals = useApp((s) => s.palettes), motion = useApp((s) => s.motion), envRev = useApp((s) => s.envRev), mi = useApp((s) => s.imperial), snd = useApp((s) => s.sounding);
  const cv = useRef<HTMLCanvasElement>(null), box = useRef<HTMLDivElement>(null), last = useRef<Awaited<ReturnType<typeof engine.section>>>(null), busy = useRef(false), again = useRef(false), [top, setTop] = useState(18), [beams, setBeams] = useState(false), [tip, setTip] = useState(''), shot = useRef(''), [rev, setRev] = useState(0);
  const len = useMemo(() => rangeAz(...line[0], ...line[1]), [line]), def = product(pid), pal = pals[pid] ?? DEFAULTS[pid], phone = useCompact(), bar = useRef<HTMLDivElement>(null), [barH, setBarH] = useState(32), M = { l: 54, r: 14, t: Math.max(46, barH + 18), b: 26 };
  useReturnFocus();
  const along = (f: number): [number, number] => [line[0][0] + (line[1][0] - line[0][0]) * f, line[0][1] + (line[1][1] - line[0][1]) * f];
  const uv = pid === 'SRV' ? motionUV(motion) : null;
  const val = (d: NonNullable<typeof last.current>, x: number, y: number) => { let v = d.data[y * d.w + x]; if (uv && frame) { const { az } = rangeAz(frame.info!.site.lat, frame.info!.site.lon, ...along(x / (d.w - 1))); v -= uv.u * Math.sin(az * D2R) + uv.v * Math.cos(az * D2R); } return v * pal.factor; };
  useEffect(() => { const ro = new ResizeObserver(() => setRev((r) => r + 1)); ro.observe(box.current!); const rb = new ResizeObserver(() => setBarH(bar.current?.offsetHeight ?? 32)); rb.observe(bar.current!); if (compact()) useApp.setState({ tab: null }); return () => { ro.disconnect(); rb.disconnect(); }; }, []);
  useEffect(() => {
    let dead = false;
    const run = async () => { if (!frame) return; if (busy.current) { again.current = true; return; } busy.current = true; const l = useApp.getState().section; if (l) { const time = String(frame.info?.time); if (other) await cutScan.whole(frame).catch(() => null); last.current = await engine.section(frame.id, def.field, l[0], l[1], 480, 180, top).catch(() => null); shot.current = last.current ? time : ''; if (!dead) setRev((r) => r + 1); } busy.current = false; if (again.current) { again.current = false; void run(); } };
    void run(); return () => { dead = true; };
  }, [frame?.id, frame?.rev, def.field, line, top, envRev]);
  useEffect(() => {
    const c = cv.current!, d = devicePixelRatio, W = c.clientWidth, H = c.clientHeight, x = c.getContext('2d')!; c.width = W * d; c.height = H * d; x.setTransform(d, 0, 0, d, 0, 0); x.clearRect(0, 0, W, H);
    const w = W - M.l - M.r, h = H - M.t - M.b, g = last.current; x.fillStyle = '#1b1f30'; x.fillRect(M.l, M.t, w, h);
    if (g && w > 10 && h > 10) {
      const im = new ImageData(g.w, g.h), az = uv && frame ? Array.from({ length: g.w }, (_, i) => rangeAz(frame.info!.site.lat, frame.info!.site.lon, ...along(i / (g.w - 1))).az * D2R) : null;
      for (let j = 0; j < g.h; j++) for (let i = 0; i < g.w; i++) { let v = g.data[j * g.w + i]; if (v !== v) continue; if (az && uv) v -= uv.u * Math.sin(az[i]) + uv.v * Math.cos(az[i]); const k = colorAt(pal, v * pal.factor); im.data.set(k, (j * g.w + i) * 4); }
      const t = new OffscreenCanvas(g.w, g.h); t.getContext('2d')!.putImageData(im, 0, 0); x.imageSmoothingEnabled = true; x.drawImage(t, M.l, M.t, w, h);
      if (beams) { x.save(); x.beginPath(); x.rect(M.l, M.t, w, h); x.clip(); x.strokeStyle = 'rgba(233,235,245,.45)'; x.lineWidth = 1; for (const b of g.beams) { x.beginPath(); for (let i = 0; i < g.w; i += 4) x.lineTo(M.l + (i / (g.w - 1)) * w, M.t + h * (1 - b[i] / top)); x.stroke(); } x.restore(); }
    }
    x.font = '500 12px "Barlow Semi Condensed", sans-serif'; x.textBaseline = 'middle';
    const Y = (k: number) => M.t + h * (1 - k / top), u = mi ? 3.28084 : 1, st = mi ? (top > 12 ? 10 : 5) : top > 12 ? 4 : 2;
    x.textAlign = 'right'; for (let k = 0; k <= top * u + 0.01; k += st) { x.strokeStyle = 'rgba(167,175,205,.2)'; x.lineWidth = 1; x.beginPath(); x.moveTo(M.l, Y(k / u)); x.lineTo(M.l + w, Y(k / u)); x.stroke(); x.fillStyle = '#a7afcd'; x.fillText(k ? `${k} ${mi ? 'kft' : 'km'}` : '0', M.l - 7, Y(k / u)); }
    if (snd) for (const [k, t] of [[snd.env.h0, '0°C'], [snd.env.h20, '−20°C']] as const) if (k < top) { x.setLineDash([5, 4]); x.strokeStyle = '#7fe0e6'; x.beginPath(); x.moveTo(M.l, Y(k)); x.lineTo(M.l + w, Y(k)); x.stroke(); x.setLineDash([]); x.textAlign = 'left'; x.lineWidth = 3; x.strokeStyle = '#141726'; x.strokeText(t, M.l + 6, Y(k) - 9); x.fillStyle = '#7fe0e6'; x.fillText(t, M.l + 6, Y(k) - 9); }
    x.textAlign = 'center'; const total = mi ? len.s / 1.609344 : len.s, raw = total / 7, mag = Math.pow(10, Math.floor(Math.log10(Math.max(raw, 0.01)))), sx = [1, 2, 5, 10].map((k) => k * mag).find((k) => k >= raw) ?? 1; x.fillStyle = '#a7afcd'; for (let k = sx; k < total * 0.97; k += sx) x.fillText(String(+k.toFixed(1)), M.l + (k / total) * w, M.t + h + 13);
    x.fillStyle = '#7fe0e6'; x.font = '600 14px "Barlow Semi Condensed", sans-serif'; x.fillText('A', M.l, M.t + h + 13); x.fillText('B', M.l + w, M.t + h + 13);
    c.dataset.time = shot.current;
  }, [rev, pal, beams, uv?.u, uv?.v, mi, snd, top, barH]);
  const read = (e: React.PointerEvent<HTMLCanvasElement>) => { const g = last.current, r = e.currentTarget.getBoundingClientRect(), fx = (e.clientX - r.left - M.l) / (r.width - M.l - M.r), fy = (e.clientY - r.top - M.t) / (r.height - M.t - M.b); if (!g || fx < 0 || fx > 1 || fy < 0 || fy > 1) return setTip(''); const v = val(g, Math.min(g.w - 1, Math.round(fx * (g.w - 1))), Math.min(g.h - 1, Math.floor(fy * g.h))), h = (1 - fy) * top; setTip(`${v === v ? v.toFixed(def.digits) + ' ' + pal.units : 'No echo'} at ${mi ? (h * 3.28084).toFixed(1) + ' kft' : h.toFixed(1) + ' km'}`); useApp.setState({ cursor: along(fx) }); };
  return <div className="dock section" ref={box}><Grip of="sec" name="Size of the slice" />
    <canvas ref={cv} style={{ cursor: 'crosshair' }} onPointerLeave={(e) => { if (e.pointerType === 'touch') return; setTip(''); useApp.setState({ cursor: null }); }} onPointerDown={(e) => { if (e.pointerType === 'touch') read(e); }} onPointerMove={read} />
    <div className="bar" ref={bar}><Swap /><h2>{def.name} from A to B{frame && `, ${when(frame.info!.time)}`}{other && `${frame ? ', from' : ', loading'} ${other.id}`}</h2><span className="cr-readout"><span style={{ color: 'var(--cloud)' }}>{tip}</span></span><button className="cr-btn" aria-pressed={beams} onClick={() => setBeams(!beams)}>{phone ? 'Beams' : 'Show beams'}</button><Seg label="Height" value={top} options={[[6, 'Low'], [12, 'Mid'], [18, 'Full']]} onChange={setTop} /><Grow /><IconButton n="close" className="cr-icon shut" label="Close cross-section" onClick={() => useApp.setState({ section: null })} /></div>
  </div>;
}
