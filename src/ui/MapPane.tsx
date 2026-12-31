import { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import type { Map as MlMap } from 'maplibre-gl';
import mapWorker from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { basemap, loadBorders } from '../render/basemap';
import { drawnLevel, leader, RadarLayer, reach, readGrid, readMosaic } from '../render/radarLayer';
import { ago, missing, olderBy } from '../radar/fit';
import { refTime, useAround } from '../national';
import { drawOverlay, hazardTime, type Hit } from '../render/overlay';
import { hazardsAt } from '../data/hazards';
import { givesAway, isColumn, isLabel, isLoop, nativeRange, paletteLut, product, LUT_N, type Palette } from '../render/palettes';
import { HCA_CLASSES, hcaClass } from '../radar/hca';
import { listedTimes, loopWords } from './loopWords';
import { useSatellite } from './Satellite';
import { surfaceMoved } from '../surface';
import { currentFrame, gridFor, hazardsShown, loopKey, stillKey, takeStart, motionUV, siteOf, soundingAt, useApp, type LL } from '../state';
import { maps } from '../maps';
import { MapCard } from './MapCard';
import { Term } from './guide';
import { besideRadar } from '../radar/surface';
import { beamHeight, rangeAz, slantRange } from '../radar/geo';
import type { FieldGrid } from '../radar/types';
import { feedOf, type Mosaic } from '../radar/mosaic';
import type { Neighbor } from '../state';
import { Say } from './bits';
import { calm, coarse, compact, useCompact, useUi } from './mobile';
import { paneKey, type Drawn } from './making';
import { when } from '../time';

maplibregl.setWorkerUrl(mapWorker);

export { maps };
export const overlays: (HTMLCanvasElement | undefined)[] = [];
/** What each map has really put on screen, and a way to draw its symbols at once. Used by the exporters. */
export const drawn = new Map<number, Drawn>(), painters: ((() => void) | undefined)[] = [];
let syncing = false;
const app = useApp.getState, set = useApp.setState;
/** Right over the radar there is little to see in 3D, so a plain click there takes the nearest storm. */
const stormNear = (at: LL): LL => { const s = app(), c = s.frames[s.index]?.cells ?? s.frames.findLast((f) => f.cells)?.cells, o = siteOf(s.station); return besideRadar(at, [o.lat, o.lon], c ?? []); };

export function MapPane({ i }: { i: number }) {
  const box = useRef<HTMLDivElement>(null), over = useRef<HTMLCanvasElement>(null), map = useRef<MlMap>(null), layer = useRef(new RadarLayer()), hits = useRef<Hit[]>([]);
  const [held, setGrid] = useState<FieldGrid | null>(null), [note, setNote] = useState(''), [tip, setTip] = useState<Hit | null>(null), [got, setGot] = useState<Drawn | null>(null);
  const pane = useApp((s) => s.panes[i]), active = useApp((s) => s.active === i && s.layout > 1), tool = useApp((s) => s.tool), layout = useApp((s) => s.layout), station = useApp((s) => s.station);
  const def = product(pane.product), grid = held?.field === def.field ? held : null, pal = useApp((s) => s.palettes[pane.product]), smooth = useApp((s) => s.smooth), opacity = useApp((s) => s.opacity), motion = useApp((s) => s.motion);

  useEffect(() => {
    const site = siteOf(app().station), lead = maps.find(Boolean), at = lead ? null : takeStart();
    const m = new maplibregl.Map({ container: box.current!, style: basemap(), center: lead?.getCenter() ?? (at ? [at.lon, at.lat] : [site.lon, site.lat]), zoom: lead?.getZoom() ?? at?.zoom ?? 7.2, dragRotate: false, pitchWithRotate: false, touchPitch: false, maxPitch: 0, attributionControl: false, fadeDuration: 0, minZoom: 3, maxZoom: 15, canvasContextAttributes: { preserveDrawingBuffer: true }, ...(compact() && { pixelRatio: Math.min(2, devicePixelRatio) }) });
    if (i === 0) m.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: 'Radar NOAA/NWS | Soundings Open-Meteo' }), compact() ? 'bottom-left' : 'bottom-right');
    m.touchZoomRotate.disableRotation(); m.keyboard.disable(); map.current = m; maps[i] = m; overlays[i] = over.current!;
    // On a narrow map the open credits would cover the color scale. Their button stays, and opens them again
    const tuck = () => { if (!box.current || box.current.clientWidth >= 860) return; box.current.querySelector('.maplibregl-compact-show')?.classList.remove('maplibregl-compact-show'); box.current?.querySelector('.maplibregl-ctrl-attrib')?.removeAttribute('open'); };
    m.once('idle', tuck);
    let raf = 0;
    const paint = () => { raf = 0; const c = over.current; if (!c) return; const d = devicePixelRatio, w = c.clientWidth, h = c.clientHeight; if (c.width !== Math.round(w * d) || c.height !== Math.round(h * d)) { c.width = Math.round(w * d); c.height = Math.round(h * d); } const x = c.getContext('2d')!; x.setTransform(d, 0, 0, d, 0, 0); x.clearRect(0, 0, w, h); hits.current = drawOverlay(x, m, drag?.draft ? { ...app(), ...drag.draft } : app(), hover, ask); };
    painters[i] = paint;
    const ask = () => { raf ||= requestAnimationFrame(paint); };
    let hover = false;
    m.on('style.load', () => { m.addLayer(layer.current, 'street'); loadBorders().then((b) => { for (const k of ['counties', 'states'] as const) (m.getSource(k) as maplibregl.GeoJSONSource | undefined)?.setData({ type: 'Feature', properties: {}, geometry: b[k] }); }).catch(() => {}); });
    m.on('move', () => { paint(); if (syncing) return; syncing = true; const c = m.getCenter(), zoom = m.getZoom(); maps.forEach((o) => o && o !== m && o.jumpTo({ center: c, zoom })); syncing = false; });
    m.on('resize', ask);
    m.on('dragstart', () => { if (app().follow) set({ follow: false }); });
    if (i === 0) m.on('moveend', () => set((s) => ({ viewRev: s.viewRev + 1 })));
    let drag: null | { kind: 'new' | 'a' | 'b' | 'both' | 'move' | 'size'; from: LL; seg: 'section' | 'measure' | 'volume'; was?: [LL, LL]; at?: LL; moved?: boolean; back: Back; start: maplibregl.Point; /** A new shape, kept here until release: opening its view earlier would resize the map under the pointer. */ draft?: Pick<Partial<ReturnType<typeof app>>, 'section' | 'measure' | 'volume'> } = null;
    type Back = Partial<Pick<ReturnType<typeof app>, 'section' | 'measure' | 'volume'>>;
    /** The first of two points, placed by a tap; the next tap or drag gives the second. */
    let first: null | { at: LL; seg: 'section' | 'measure'; back: Back } = null, touched = 0, spent = 0;
    // A touch is followed by made-up mouse events for the same finger. They are ignored.
    const echo = (e: maplibregl.MapMouseEvent | maplibregl.MapTouchEvent) => { if ('touches' in e.originalEvent) { touched = performance.now(); return false; } return performance.now() - touched < 900; }, reach = () => (performance.now() - touched < 900 ? 24 : 14);
    const drawing = (on: boolean) => { if (useUi.getState().drawing !== on) useUi.setState({ drawing: on }); };
    /** Give up on what is being drawn or moved and put back what was there. */
    const undo = () => { const b = drag?.back ?? first?.back; drag = null; first = null; m.dragPan.enable(); if (b) set(b); drawing(false); };
    const finish = () => { first = null; spent = performance.now(); m.dragPan.enable(); if (app().tool !== 'pan') set({ tool: 'pan' }); drawing(false); };
    const boxPart = (p: maplibregl.Point): 'move' | 'size' | null => { const v = app().volume; if (!v) return null; const dy = v.half / 111.195, dx = dy / Math.cos((v.at[0] * Math.PI) / 180), a = m.project([v.at[1] - dx, v.at[0] + dy]), b = m.project([v.at[1] + dx, v.at[0] - dy]); for (const x of [a.x, b.x]) for (const y of [a.y, b.y]) if (Math.hypot(x - p.x, y - p.y) < reach()) return 'size'; return p.x > a.x && p.x < b.x && p.y > a.y && p.y < b.y ? 'move' : null; };
    const nearLine = (p: maplibregl.Point, [q, r]: [LL, LL]) => { const a = m.project([q[1], q[0]]), b = m.project([r[1], r[0]]), l = Math.hypot(b.x - a.x, b.y - a.y) || 1, t = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / l / l; return t > 0 && t < 1 && Math.abs((p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x)) / l < reach() * 0.6; };
    const hitAt = (p: maplibregl.Point, slop = 0) => hits.current.filter((q) => Math.hypot(q.x - p.x, q.y - p.y) < q.r + slop).sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
    const MIN = 8, MAX = 150;
    const ll = (e: { lngLat: maplibregl.LngLat }): LL => [e.lngLat.lat, e.lngLat.lng];
    const near = (p: maplibregl.Point, q: LL) => { const o = m.project([q[1], q[0]]); return Math.hypot(o.x - p.x, o.y - p.y) < reach(); };
    const down = (e: maplibregl.MapMouseEvent | maplibregl.MapTouchEvent) => {
      if (echo(e)) return;
      const s = app(), p = ll(e), back: Back = { section: s.section, measure: s.measure, volume: s.volume }, start = e.point; if (s.active !== i) set({ active: i });
      // A second finger means zooming, whatever the first one had begun
      if ('touches' in e.originalEvent ? e.originalEvent.touches.length > 1 : e.originalEvent.button !== 0) { if (drag) { const keep = first; drag.back = keep ? { ...back, [keep.seg]: [keep.at, keep.at] } : drag.back; const b = drag.back; drag = null; m.dragPan.enable(); set(b); if (!keep) drawing(false); } return; }
      if (s.tool === 'section' || s.tool === 'measure') { drag = { kind: 'new', from: first?.seg === s.tool ? first.at : p, seg: s.tool, back: first?.back ?? back, start }; }
      else if (s.tool === 'volume') drag = { kind: 'new', from: p, seg: 'volume', back, start };
      else if (s.tool === 'pan') {
        for (const seg of ['section', 'measure'] as const) { const l = s[seg]; if (!l) continue; for (const k of [0, 1] as const) if (near(e.point, l[k])) drag = { kind: k ? 'b' : 'a', from: l[k ? 0 : 1], seg, back, start }; if (!drag && nearLine(e.point, l)) drag = { kind: 'both', from: p, seg, was: l, back, start }; }
        const part = !drag && boxPart(e.point); if (part && !(part === 'move' && hitAt(e.point))) drag = { kind: part, from: p, seg: 'volume', at: s.volume!.at, back, start };
      }
      if (drag) { e.preventDefault(); m.dragPan.disable(); }
    };
    const move = (e: maplibregl.MapMouseEvent | maplibregl.MapTouchEvent) => {
      if (echo(e)) return;
      const finger = 'touches' in e.originalEvent, p = ll(e); hover = !finger;
      if (drag && (drag.moved || !finger || Math.hypot(e.point.x - drag.start.x, e.point.y - drag.start.y) > 8)) {
        drag.moved = true; if (drag.kind === 'new') drawing(true); const d = drag, v = app().volume;
        if (d.seg === 'volume') {
          if (d.kind === 'move') set({ volume: { at: [d.at![0] + p[0] - d.from[0], d.at![1] + p[1] - d.from[1]], half: v!.half } });
          else {
            // New: the square grows from where the drag began. Resize: it grows around its middle.
            const c = d.kind === 'size' ? d.at! : d.from, q = Math.cos((c[0] * Math.PI) / 180), y = (p[0] - c[0]) * 111.195, x = (p[1] - c[1]) * 111.195 * q, big = Math.max(Math.abs(x), Math.abs(y));
            if (d.kind === 'size') set({ volume: { at: c, half: Math.round(Math.max(MIN, Math.min(MAX, big))) } });
            else if (big > MIN) { const h = Math.min(MAX, big / 2 < MIN ? MIN : big / 2); d.draft = ({ volume: { at: [c[0] + (Math.sign(y || 1) * h) / 111.195, c[1] + (Math.sign(x || 1) * h) / (111.195 * q)], half: Math.round(h) } }); }
          }
        } else if (d.kind === 'both') { const o = [p[0] - d.from[0], p[1] - d.from[1]]; set({ [d.seg]: d.was!.map((w) => [w[0] + o[0], w[1] + o[1]]) as [LL, LL] }); }
        else if (d.kind === 'new') d.draft = { [d.seg]: [d.from, p] };
        else set({ [d.seg]: d.kind === 'a' ? [p, d.from] : [d.from, p] });
      }
      if (finger) return; // a finger covers what is under it: tapping reads a value instead
      set({ cursor: p });
      const h = drag ? undefined : hitAt(e.point); setTip(h ?? null);
      const part = drag || app().tool !== 'pan' ? null : boxPart(e.point), l = app().section;
      m.getCanvasContainer().style.cursor = app().tool !== 'pan' ? '' : h ? 'pointer' : drag?.kind === 'move' ? 'grabbing' : part === 'size' ? 'nwse-resize' : part === 'move' || (l && nearLine(e.point, l)) ? 'move' : '';
    };
    const up = (e?: maplibregl.MapMouseEvent | maplibregl.MapTouchEvent) => {
      if (e && echo(e)) return; if (!drag) return; const d = drag; drag = null;
      if (d.kind === 'new' && !d.moved && d.seg !== 'volume') return point(e ? ll(e) : d.from, d.seg);
      if (d.draft) set(d.draft); if (d.seg === 'volume' && d.kind === 'new' && !d.moved) set({ volume: { at: stormNear(d.from), half: app().volume?.half ?? 45 } });
      finish();
    };
    /** A tap with the slice or ruler: the first sets A, the second B. */
    const point = (at: LL, seg: 'section' | 'measure') => {
      m.dragPan.enable();
      if (first?.seg === seg) { const a = first.at; if (Math.abs(a[0] - at[0]) + Math.abs(a[1] - at[1]) < 1e-3) return; set({ [seg]: [a, at] }); return finish(); }
      const s = app(); first = { at, seg, back: { section: s.section, measure: s.measure } }; spent = performance.now(); drawing(true); set({ [seg]: [at, at] });
    };
    /** Enter on the focused map acts on its middle, so the tools work from the keyboard. */
    const enter = (e: KeyboardEvent) => { if (e.key !== 'Enter') return; const c = m.getCenter(), at: LL = [c.lat, c.lng], tool = app().tool; e.preventDefault(); if (tool === 'section' || tool === 'measure') point(at, tool); else if (tool === 'volume') { set({ volume: { at, half: app().volume?.half ?? 45 } }); finish(); } else press(at, m.project(c)); };
    m.getCanvas().addEventListener('keydown', enter); m.getCanvas().setAttribute('aria-label', 'Map. Shift and the arrow keys move it, plus and minus zoom, Enter picks the middle.');
    m.on('touchcancel', undo);
    const quit = useApp.subscribe((s, p) => { if (s.tool !== p.tool && (s.tool === 'pan' ? !!first && !drag : !!first && first.seg !== s.tool)) undo(); });
    // Released outside the map, or while the window was away
    const ends = ['mouseup', 'blur'] as const; const drop = () => up(); for (const k of ends) window.addEventListener(k, drop);
    const esc = (e: KeyboardEvent) => { if (e.key !== 'Escape' || !drag) return; e.stopImmediatePropagation(); undo(); if (app().tool !== 'pan') set({ tool: 'pan' }); ask(); };
    addEventListener('keydown', esc, true);
    m.on('mousedown', down); m.on('touchstart', down); m.on('mousemove', move); m.on('touchmove', move); m.on('mouseup', up); m.on('touchend', up);
    m.on('mouseout', () => { if (performance.now() - touched < 900) return; hover = false; set({ cursor: null }); setTip(null); });
    m.on('click', (e) => { if (performance.now() - spent > 500) press(ll(e), e.point); });
    const press = (at: LL, p: maplibregl.Point) => {
      const s = app(), small = compact();
      if (s.tool === 'marker') { const name = `Marker ${s.markers.length + 1}`; set({ markers: [...s.markers, { at, name }], tool: 'pan', ...(small ? { card: { kind: 'marker', id: String(s.markers.length), at, title: name, body: 'Rename it under Layers.' } } : { tab: 'layers' }) }); if (!small) setTimeout(() => { const all = document.querySelectorAll<HTMLInputElement>('.side input[aria-label="Marker name"]'); all[all.length - 1]?.scrollIntoView({ block: 'center' }); }, 60); return; }
      if (s.tool === 'sounding') { void soundingAt(at); return; }
      const hit = hitAt(p, coarse() ? 14 : 2);
      if (hit?.card) { setTip(null); set({ card: hit.card, ...((hit.card.kind === 'cell' || hit.card.kind === 'rotation') && hit.card.id ? { cell: hit.card.id, ...(!small && { tab: 'storms' as const }) } : {}) }); return; }
      if (s.card) { set({ card: null }); if (small) return; }
      if (s.layers.hazards && !s.drill) {
        // Overlapping warnings: most dangerous first, and another click in the same place goes on to the next
        const over = hazardsAt(hazardsShown(s), hazardTime(s), at[0], at[1]), z = over[(over.findIndex((q) => q.id === s.hazard) + 1) % over.length]; if (z && !(coarse() && s.hazard === z.id)) { set({ hazard: z.id, tab: 'warnings' }); return; } if (s.hazard && !z) set({ hazard: null });
      }
      // With no mouse to hover, a tap reads the value under it
      if (coarse()) set({ cursor: at });
    };
    const un = useApp.subscribe(ask), ro = new ResizeObserver(() => { m.resize(); tuck(); }); ro.observe(box.current!); ask();
    return () => { removeEventListener('keydown', esc, true); painters[i] = undefined; drawn.delete(i); un(); quit(); for (const k of ends) window.removeEventListener(k, drop); ro.disconnect(); cancelAnimationFrame(raf); maps[i] = undefined; overlays[i] = undefined; layer.current = new RadarLayer(); m.remove(); };
  }, [i]);
  useSatellite(map, () => layer.current.id, i === 0);
  useEffect(() => { const m = map.current; if (i || !m) return; m.on('moveend', surfaceMoved); surfaceMoved(); return () => { m.off('moveend', surfaceMoved); }; }, [i]);

  // Opening the 3D view narrows the map, so bring the square back into sight
  const boxed = useApp((s) => !!s.volume);
  useEffect(() => { if (!boxed || i) return; const t = setTimeout(() => { const m = map.current, v = app().volume; if (!m || !v) return; const dy = v.half / 111.195, dx = dy / Math.cos((v.at[0] * Math.PI) / 180), b = m.getBounds(); if (!b.contains([v.at[1] - dx, v.at[0] - dy]) || !b.contains([v.at[1] + dx, v.at[0] + dy])) m.fitBounds([[v.at[1] - dx, v.at[0] - dy], [v.at[1] + dx, v.at[0] + dy]], { padding: 60, maxZoom: m.getZoom(), duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 350 }); }, 120); return () => clearTimeout(t); }, [boxed, i]);

  // On a phone a card or a panel takes part of the map. Keep the thing it describes in sight.
  const spot = useApp((s) => s.spot?.at), picked = useApp((s) => s.card);
  useEffect(() => {
    const at = picked?.at ?? spot; if (i || !at || !compact() || app().drill /* the map never moves by itself during a question */) return;
    const t = setTimeout(() => { const m = map.current; if (!m) return; const p = m.project([at[1], at[0]]), b = m.getContainer(), low = b.clientHeight - (picked ? 210 : 30); if (p.x < 30 || p.x > b.clientWidth - 30 || p.y < 90 || p.y > Math.max(110, low)) m.easeTo({ center: [at[1], at[0]], offset: [0, picked ? -Math.min(60, b.clientHeight * 0.12) : 20], duration: calm() ? 0 : 300 }); }, 180);
    return () => clearTimeout(t);
  }, [picked?.id, picked?.at, spot, i]);

  const first = useRef(true);
  useEffect(() => { if (first.current) { first.current = false; return; } const s = siteOf(station), m = map.current; if (i === 0 && m && !(app().follow && app().me) && !(m.getZoom() > 5 && m.getBounds().contains([s.lon, s.lat]))) m.jumpTo({ center: [s.lon, s.lat], zoom: 7.2 }); }, [station, i]);

  // Follow the playhead: latest request wins
  const seq = useRef(0), sig = useApp((s) => { const f = s.frames[s.index]; return `${f?.id}|${f?.rev}|${f?.state}|${s.index}|${s.envRev}|${s.frames[s.index - 1]?.rev}|${s.drill}${isLoop(pane.product) ? loopKey(s) : f && s.stills.has(stillKey(s, pane, f))}`; });
  useEffect(() => {
    const n = ++seq.current, want = paneKey(app(), i);
    gridFor(app(), pane).then((r) => {
      if (n !== seq.current) return;
      const f = currentFrame(app());
      // Never leave another product or another scan on the map under this one's name
      if (r) { setGrid(r.grid); setNote(r.grid ? '' : r.why ?? `${def.name} was not collected in this scan`); setGot({ want, scan: r.frame.id, grid: r.grid }); }
      else { setGrid(null); setNote(!f ? '' : f.state === 'ready' ? (isColumn(pane.product) ? `${def.name} needs the whole scan, which is still loading` : f.live ? 'This scan has just begun. The one before it is still loading' : 'The higher tilts of this scan are still loading') : f.state === 'failed' ? 'This scan could not be loaded' : 'Loading this scan'); }
    }).catch((e) => { if (n === seq.current) { setGrid(null); setNote(e.message); } });
  }, [sig, pane, i, def.name]);
  const sm = pane.product === 'SRV' ? motionUV(motion) : null;
  const mixes = !isLabel(pane.product) && (def.group !== 'Wind' || def.field === 'ROT'), low = !isColumn(pane.product) && pane.el < 1.1, near = useApp((s) => (low ? s.neighbors[def.field] : undefined)), shut = useApp((s) => s.drill && givesAway(pane.product)), feed = !shut && (low || isColumn(pane.product)) ? feedOf(def.field) : null, mosaic = useApp((s) => (feed && s.mosaics[feed]) || null);
  useEffect(() => { layer.current.set(grid, (!shut && near?.map((n) => n.grid)) || [], mosaic, { palette: pal, smooth: smooth && !isLabel(pane.product), opacity, motion: pane.product === 'SRV' ? motionUV(motion) : null, fill: mixes }); }, [grid, near, shut, mosaic, pal, smooth, opacity, motion, pane.product, layout]);
  // After the effect above, so a map is only called drawn once its layer holds the data
  useEffect(() => { if (got) drawn.set(i, got); }, [got, i]);
  const card = useApp((s) => s.card), front = useApp((s) => s.active === i || s.layout === 1);

  return (
    <section className={`pane${active ? ' active' : ''}${tool !== 'pan' ? ' tooling' : ''}`} aria-label={`${def.name} map`}>
      <div className="map" ref={box} /><canvas ref={over} />
      <Caption grid={grid} low={low} fill={mixes} near={near} mosaic={mosaic} id={pane.product} pal={pal} note={note} name={def.name} digits={def.digits} column={isColumn(pane.product)} motion={sm} />
      {card && front && map.current && <MapCard card={card} map={map.current} />}
      {i === 0 && <Probe map={map} />}
      {tip && !(card && tip.card?.id === card.id) && <div className="cr-note tip" style={{ left: Math.min(tip.x + 14, (box.current?.clientWidth ?? 900) - 300), top: tip.y + 14 }}><b>{tip.title}</b>{tip.body.length > 160 ? tip.body.slice(0, 160) + '…' : tip.body}</div>}
    </section>
  );
}

/** A ring where a finger last tapped, so the reading in the corner has a visible place. */
function Probe({ map }: { map: React.RefObject<MlMap | null> }) {
  const at = useApp((s) => s.cursor), phone = useCompact(), ref = useRef<HTMLElement>(null), on = !!at && coarse();
  useEffect(() => { const m = map.current, el = ref.current; if (!on || !m || !el) return; const place = () => { const p = m.project([at![1], at![0]]); el.style.translate = `${p.x}px ${p.y}px`; }; place(); m.on('move', place); m.on('resize', place); return () => { m.off('move', place); m.off('resize', place); }; }, [on, at, phone]);
  return on ? <i className="probe" ref={ref} aria-hidden="true" /> : null;
}
function Caption({ grid: main, low, fill, near, mosaic, id, pal, note, name, digits, column, motion }: { grid: FieldGrid | null; low: boolean; fill: boolean; near?: Neighbor[]; mosaic: Mosaic | null; id: string; pal: Palette; note: string; name: string; digits: number; column: boolean; motion: { u: number; v: number } | null }) {
  const sat = useApp((s) => (s.layers.satellite && !s.drill && s.satInfo ? (s.satInfo.time ? `${s.satInfo.sat} clouds, ${when(s.satInfo.time)}` : s.satInfo.note) : '')), late = useApp((s) => (s.drill ? '' : [(s.layers.outlook || s.layers.discussions) && s.spcNote, s.layers.obs && s.obsNote].filter(Boolean).join(' '))), cur = useApp((s) => s.cursor), mi = useApp((s) => s.imperial);
  // Read from whichever source is drawn under the cursor
  const around = useAround(), t = useApp((s) => Math.floor(refTime(s) / 60000) * 60000), zoom = maps.find(Boolean)?.getZoom() ?? 7, far = (g: FieldGrid) => rangeAz(g.site.lat, g.site.lon, cur![0], cur![1]).s, wide = !!mosaic || !!near?.length;
  const inMain = !!cur && !!main && far(main) < reach(main), cand = cur && wide ? (near ?? []).map((n) => ({ n, d: far(n.grid) })).filter((x) => x.d < reach(x.n.grid)).sort((a, b) => a.d - b.d) : [];
  const seen = (g: FieldGrid) => readGrid(g, cur![0], cur![1], motion) !== null;
  const top = cur && fill && wide ? leader(main ? { s: far(main), r: reach(main), sees: seen(main) } : null, cand.map((x) => ({ s: x.d, r: reach(x.n.grid), sees: seen(x.n.grid) })), mosaic ? readMosaic(mosaic, cur[0], cur[1], drawnLevel(mosaic, zoom)) !== null : null) : null;
  const nb = typeof top === 'number' ? cand[top].n : top || inMain ? undefined : cand[0]?.n;
  const nat = !!cur && !nb && !!mosaic && (top ? top === 'national' : !inMain), g = nb?.grid ?? main;
  const raw = nat ? readMosaic(mosaic!, cur![0], cur![1], drawnLevel(mosaic!, zoom)) : g && cur ? readGrid(g, cur[0], cur[1], motion) : null, r = g && cur ? rangeAz(g.site.lat, g.site.lon, cur[0], cur[1]) : null;
  const feed = low || column ? feedOf(product(id as Parameters<typeof product>[0]).field) : null, gone = missing({ ...around, mosaic: (feed && around.feeds[feed]) || 'off' }, near !== undefined, !!feed) || (around.wide && !feed ? (feedOf(product(id as Parameters<typeof product>[0]).field) ? 'The national map needs the lowest tilt' : 'NOAA makes no national map of this product. Zoom in to add nearby radars') : '');
  const kind = isLabel(id as Parameters<typeof product>[0]) && typeof raw === 'number' ? hcaClass(raw)?.name : undefined, loop = loopWords(main, listedTimes(useApp.getState().frames)), val = typeof raw === 'number' ? raw * pal.factor : null, inReach = nat || (r && r.s < 460);
  const h = g && r && !column ? beamHeight(slantRange(r.s, g.el), g.el) + g.site.alt / 1000 : 0, stale = main && currentFrame()?.time && Math.abs(main.time - (currentFrame()!.info?.time ?? main.time)) > 900000;
  return <>
    <div className="cap">
      <div><h2><Term k={id}>{name}</Term></h2><p>{note ? <Say>{note}</Say> : (main ? (loop ? loop.line : column ? `Whole column, ${when(main.time)}` : `${(main.nominal ?? main.el).toFixed(1)}° tilt, ${when(main.time)}${stale ? ' (older scan)' : ''}`) : '')}{!note && main && !column && main.passes > 1 && <span className="pass">{`, scan ${main.pass + 1} of ${main.passes}`}</span>}</p> {!note && loop && loop.notes.length > 0 && <p>{loop.notes.join('. ')}.</p>}{wide && <p><Term k="national">{`With ${[near?.length && `${near.length} nearby radar${near.length > 1 ? 's' : ''}${olderBy(near, t)}`, mosaic && `national composite${olderBy([mosaic], t)}`].filter(Boolean).join(' and ')}`}</Term></p>}{gone && (main || note) && <p className="gone">{note ? gone : <Say>{gone}</Say>}</p>}{sat && <p>{sat}</p>}{late && <p className="gone">{late}</p>}{around.silent && <p className="gone">{`No newer scan for ${ago(Date.now() - around.silent)}. Everything here is from ${when(around.silent)}`}</p>}</div>
      {inReach && <div><div className="cr-readout"><b className={kind ? 'kind' : undefined}>{kind ?? (val !== null ? val.toFixed(digits) : raw === 'RF' ? 'Range folded' : '–')}</b>{val !== null && <span>{pal.units}</span>}</div>
        <p className="at">{nat ? `${loop || isLoop(id as Parameters<typeof product>[0]) ? 'National map, the hour before' : 'National composite,'} ${when(mosaic!.time)}${id === 'ET' ? ', above sea level' : ''}` : r && <>{nb && `${nb.station}, ${when(g!.time)}, `}{(mi ? r.s / 1.609344 : r.s).toFixed(0)} {mi ? 'mi' : 'km'} at {r.az.toFixed(0)}°{!column && `, beam ${mi ? `${(h * 3.28084).toFixed(1)} kft` : `${h.toFixed(1)} km`}`}</>}</p></div>}
    </div>
    {isLabel(id as Parameters<typeof product>[0]) ? <Kinds on={typeof raw === 'number' ? Math.round(raw) : null} /> : <Legend pal={pal} value={val} />}
  </>;
}
/** Names in place of a scale, for a product whose values are kinds of things. */
const Kinds = ({ on }: { on: number | null }) => <ul className="kinds" aria-label="Kinds of echo">{HCA_CLASSES.map((k) => <li key={k.id} className={on === k.code ? 'on' : undefined}><i style={{ background: `rgb(${k.color.join(' ')})` }} />{k.name}</li>)}</ul>;
export function Legend({ pal, value }: { pal: Palette; value: number | null }) {
  const ref = useRef<HTMLCanvasElement>(null), [lo, hi] = nativeRange(pal).map((x) => x * pal.factor);
  useEffect(() => { const c = ref.current!; c.width = LUT_N; c.height = 1; const lut = paletteLut(pal), d = new ImageData(LUT_N, 1); for (let i = 0; i < LUT_N; i++) d.data.set([lut[i * 4], lut[i * 4 + 1], lut[i * 4 + 2], Math.max(110, lut[i * 4 + 3])], i * 4); c.getContext('2d')!.putImageData(d, 0, 0); }, [pal]);
  const phone = useCompact(), tight = useApp((s) => s.layout === 4) && phone;
  const raw = (hi - lo) / (tight ? 2.5 : 6), mag = Math.pow(10, Math.floor(Math.log10(raw))), st = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((k) => k >= raw)!, ticks: number[] = [];
  for (let v = Math.ceil(lo / st) * st; v <= hi + 1e-6; v += st) if ((v - lo) / (hi - lo) > 0.02 && (v - lo) / (hi - lo) < 0.95 - pal.units.length * 0.013 /* room for the unit */) ticks.push(v);
  return <div className="legend"><canvas ref={ref} />{value !== null && <u style={{ left: `${Math.max(0, Math.min(1, (value - lo) / (hi - lo))) * 100}%` }} />}<div>{ticks.map((v) => <span key={v} style={{ left: `${((v - lo) / (hi - lo)) * 100}%` }}>{+v.toFixed(2)}</span>)}<span style={{ left: '100%', translate: '-100%' }}>{pal.units}</span></div></div>;
}
