/** GOES cloud pictures under the radar on each map, and the controls for them. */
import { useEffect, useState } from 'react';
import type * as maplibregl from 'maplibre-gl';
import { BANDS, pictureSource, SAT_ID, satelliteAt, satLayer, satSource, type Band, type SatImage } from '../data/goes';
import { national } from '../engine/client';
import { setLayer, useApp, viewTime } from '../state';
import { when } from '../time';
import { Say, Seg, Switch } from './bits';

/** Keeps the picture on one map in step with the time and place on screen. `under` is the layer it stays below. */
export function useSatellite(map: { current: maplibregl.Map | null }, under: () => string, lead: boolean) {
  const on = useApp((s) => s.layers.satellite && !s.drill && !s.lesson && s.making === null), band = useApp((s) => s.satBand), t = useApp((s) => Math.floor(viewTime(s) / 60000)), rev = useApp((s) => s.viewRev), station = useApp((s) => s.station), [moved, setMoved] = useState(0);
  useEffect(() => { const m = map.current; if (!m || !on) return; const f = () => setMoved((n) => n + 1); m.on('moveend', f); return () => { m.off('moveend', f); }; }, [on]);
  // Tiles are fetched after the picture is announced. The map reports a failed one as an error, except a 404, which only leaves a hole
  useEffect(() => {
    const m = map.current; if (!m || !on) return;
    const fail = (note: string) => { const s = shown.get(m); if (!s) return; s.key = ''; if (lead) useApp.setState({ satInfo: { note } }); };
    const bad = (e: { sourceId?: string }) => { if (e.sourceId === SAT_ID) fail('Part of the satellite image could not be loaded, so missing clouds do not mean clear sky.'); };
    const tile = (e: maplibregl.MapSourceDataEvent) => { const s = e.sourceId === SAT_ID && e.tile ? shown.get(m) : undefined; if (s) s[e.tile!.state === 'errored' ? 'gone' : 'ok'] = true; };
    const idle = () => { const s = shown.get(m); if (s?.key && s.gone && !s.ok) fail('The satellite image could not be loaded.'); };
    m.on('error', bad as never); m.on('sourcedata', tile); m.on('idle', idle); return () => { m.off('error', bad as never); m.off('sourcedata', tile); m.off('idle', idle); };
  }, [on]);
  useEffect(() => { const m = map.current; return () => { if (m) clear(m); }; }, []);
  useEffect(() => {
    const m = map.current; if (!m) return; let dead = false;
    const tell = (satInfo: ReturnType<typeof useApp.getState>['satInfo']) => { if (lead) useApp.setState({ satInfo }); };
    if (!on) { clear(m); tell(null); return; }
    // A loop or a drag asks once it settles
    const timer = setTimeout(async () => {
      try {
        const c = m.getCenter(), { image, note } = await satelliteAt(t * 60000, band, { lat: c.lat, lon: c.lng }); if (dead) return;
        if (!image) { clear(m); tell({ note }); return; }
        await show(m, image, under(), () => dead); if (!dead) tell({ time: image.time, sat: image.sat, note: `${note}${image.from === 'nowcoast' && m.getBounds().getNorth() > 50.5 ? ' These clouds end at 50.5° north.' : ''}`.trim() });
      } catch { if (!dead) { clear(m); tell({ note: 'The satellite image could not be loaded. It is tried again when the map or time changes.' }); } }
    }, 250);
    return () => { dead = true; clearTimeout(timer); };
  }, [on, band, t, rev, station, moved]);
}
interface Shown { key: string; /** A tile of it has arrived. */ ok?: boolean; /** The server has no such tile. */ gone?: boolean; url?: string; box?: { west: number; south: number; east: number; north: number }; zoom: number }
const shown = new WeakMap<maplibregl.Map, Shown>();
function clear(m: maplibregl.Map) {
  const was = shown.get(m); shown.delete(m); if (was?.url) URL.revokeObjectURL(was.url);
  if (!m.style) return; if (m.getLayer(SAT_ID)) m.removeLayer(SAT_ID); if (m.getSource(SAT_ID)) m.removeSource(SAT_ID);
}
async function show(m: maplibregl.Map, image: SatImage, under: string, dead: () => boolean) {
  const was = shown.get(m), b = m.getBounds(), zoom = m.getZoom(), inside = !!was?.box && b.getWest() >= was.box.west && b.getEast() <= was.box.east && b.getSouth() >= was.box.south && b.getNorth() <= was.box.north;
  if (was?.key === image.key && m.getLayer(SAT_ID) && (image.tiles || (inside && Math.abs(zoom - was.zoom) < 1))) return;
  let source: maplibregl.SourceSpecification | null = satSource(image), next: Shown = { key: image.key, zoom };
  if (image.file) {
    const w = b.getEast() - b.getWest(), h = b.getNorth() - b.getSouth(), box = { west: b.getWest() - w / 4, east: b.getEast() + w / 4, south: Math.max(-80, b.getSouth() - h / 4), north: Math.min(80, b.getNorth() + h / 4) };
    // The imager resolves 1 to 2 km, so a bigger picture would hold nothing more
    const el = m.getCanvas(), k = Math.min(1, 1100 / Math.max(el.clientWidth, el.clientHeight, 1)), pic = await national.satellite(image.file.url, image.file.size, box, Math.max(16, Math.round(el.clientWidth * k * 1.5)), Math.max(16, Math.round(el.clientHeight * k * 1.5)), image.band === 'vapor'); if (dead()) return;
    const cv = document.createElement('canvas'); cv.width = pic.w; cv.height = pic.h; cv.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(pic.data), pic.w, pic.h), 0, 0);
    const blob = await new Promise<Blob | null>((r) => cv.toBlob(r)); if (dead()) return; if (!blob) throw new Error('No picture'); const url = URL.createObjectURL(blob); source = pictureSource(url, box); next = { ...next, url, box };
  }
  if (!m.isStyleLoaded() && !m.getLayer(under)) await new Promise((r) => m.once('idle', r)); if (dead()) { if (next.url) URL.revokeObjectURL(next.url); return; }
  clear(m); if (!source) return; m.addSource(SAT_ID, source); m.addLayer(satLayer(useApp.getState().satOpacity), m.getLayer(under) ? under : undefined); shown.set(m, next);
}
/** For the layer panel. */
export function SatelliteControls() {
  const on = useApp((s) => s.layers.satellite), band = useApp((s) => s.satBand), i = useApp((s) => s.satInfo), drill = useApp((s) => s.drill); if (drill) return null;
  return <div className="wind-src"><Switch on={on} set={(v) => setLayer('satellite', v)} hint="GOES pictures under the radar">Satellite clouds</Switch>
    {on && <><Seg label="Kind of satellite image" value={band} options={Object.entries(BANDS) as [Band, string][]} onChange={(satBand) => useApp.setState({ satBand })} /><p className="dim" role="status">{!i ? <Say>Loading satellite image</Say> : `${i.time ? `${i.sat}, ${when(i.time)}. ` : ''}${i.note}`}{i?.time ? ' High clouds appear shifted away from the satellite.' : ''}</p></>}</div>;
}
