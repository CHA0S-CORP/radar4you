/** Which moment a storm's position belongs to, and whether the map, the storm card and the alerts say the same about where it goes. */
import { expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { findCells, Sampler } from '../src/radar/derive';
import { destination, rangeAz } from '../src/radar/geo';
import type { Sweep, Volume } from '../src/radar/types';
import { pass } from '../src/alerts/storms';
import { outlook, type Place } from '../src/alerts/outlook';
import { rasterize } from '../src/alerts/raster';
import { clock } from '../src/alerts/words';
import { azLut } from '../src/radar/level2';
vi.mock('../src/engine/client', () => ({ engine: { setEnv: async () => {}, drop() {}, cells: async () => null, cacheInfo: async () => null }, engineEvents: {} }));
vi.mock('../src/national', () => ({ startNational() {}, refTime: () => 0 }));
const { useApp, uvMotion } = await import('../src/state'), { StormReach } = await import('../src/ui/Alerts'), { drawOverlay } = await import('../src/render/overlay'), { clockSlow, run } = await import('../src/alerts/watch'), { useAlerts } = await import('../src/alerts/store');

const MIN = 60000, T = Date.UTC(2024, 4, 1, 20), site = { lat: 35, lon: -97, alt: 0 }, KM = 1 / 111.195;
/** One turn of the antenna with a round echo at x, y km. */
const sweep = (index: number, el: number, min: number, x: number, y: number, top: number): Sweep => {
  const n = 360, gates = 400, data = new Uint8Array(n * gates), az = Float32Array.from({ length: n }, (_, i) => i + 0.5);
  for (let i = 0; i < n; i++) for (let g = 0; g < gates; g++) { const r = g * 0.5, a = (az[i] * Math.PI) / 180, z = top - 2 * Math.hypot(r * Math.sin(a) - x, r * Math.cos(a) - y); if (z > 20) data[i * gates + g] = z * 2 + 66; }
  return { index, el, n, time: T + min * MIN, end: T + min * MIN + 20000, nyq: 30, complete: true, az, grids: { REF: { gates, first: 0, spacing: 0.5, scale: 2, offset: 66, data } } };
};
it('dates a storm by the sweep that saw it, not by the start of the volume', () => {
  // The lowest tilt is scanned again after 3 minutes, and that is the picture the storm is found in
  const v: Volume = { id: 'v', vcp: 212, time: T, site, sweeps: [sweep(0, 0.5, 0, 40, 0, 60), sweep(1, 1.5, 1, 41, 0, 45), sweep(2, 0.5, 3, 44, 0, 60)] }, [c] = findCells(v, new Sampler(v, 'REF', (s) => s.grids.REF!), { h0: 4, h20: 7, u: 0, v: 0 }, []);
  expect(rangeAz(site.lat, site.lon, c.lat, c.lon).s).toBeCloseTo(44, 0); expect((c.t! - T) / MIN).toBeCloseTo(3.17, 1);
});
it('knows a storm that is coming but is too far off to time from one that will miss', () => {
  const s = { id: 'A', at: [-90, 0] as [number, number], uv: { u: 15, v: 0 }, t: T, seen: 4 };
  expect(pass(s, 5, [0, 1], T)).toMatchObject({ how: 'miss', yet: 'later' }); expect(pass(s, 5, [0, 90], T).yet).toBeUndefined(); expect(pass(s, 5, [-180, 0], T).yet).toBeUndefined();
  expect(pass({ ...s, uv: { u: 1, v: 0 } }, 5, [0, 0], T)).toMatchObject({ how: 'miss', yet: 'still' });
});
it('moves rotation on from when it was measured', () => {
  const home: Place = { key: 'h', name: 'Home', at: [35, -97], me: false }, empty = rasterize({ gates: 400, first: 0, spacing: 0.5, scale: 2, offset: 66, data: new Uint8Array(360 * 400), n: 360, el: 0.5, lut: azLut({ az: Float32Array.from({ length: 360 }, (_, i) => i + 0.5), n: 360 }), time: T + 5 * MIN, site });
  const o = outlook(home, T + 6 * MIN, { rasters: [empty], site, blind: () => undefined, storms: [{ id: 'A', at: [-30, 0], uv: { u: 20, v: 0 }, t: T + MIN, seen: 4, area: 60, mehs: 0, posh: 0, vrot: 25, rot: 1, spin: [-20, 0], spinT: T + 5 * MIN, debris: false, dbz: 60 }] }, undefined, null, [], false);
  expect(o.spins[0].dist).toBeCloseTo(18.8, 1);
});
it('never names a direction of 360 degrees', () => { expect(uvMotion(0.01, -10).dir).toBe(0); expect(uvMotion(-0.01, -10).dir).toBe(0); expect(uvMotion(10, 0).dir).toBe(270); });

/* ---------- the map and the card ---------- */
const cell = (x: number, min: number, o: object = {}) => ({ id: 'A', lat: 35, lon: -97 + (x * KM) / Math.cos((35 * Math.PI) / 180), dbz: 60, dbzHt: 4, top: 12, vil: 50, vild: 4, mehs: 0, posh: 0, rot: 0, rotLat: 0, rotLon: 0, vrot: 0, debris: false, area: 60, u: 20, v: 0, t: T + min * MIN, ...o });
/** Scans every 5 minutes. The storm moves east at 20 m/s and the beam passes it 2 minutes into each scan. */
const frame = (i: number, whole = true, o: object = {}) => ({ id: `f${i}`, time: T + i * 5 * MIN, state: 'ready', full: whole, got: 0, total: 0, rev: 1, info: { id: `f${i}`, vcp: 212, time: T + i * 5 * MIN, end: T + (i * 5 + (whole ? 5 : 1)) * MIN, site, tilts: [], partial: !whole }, ...(whole && { cells: [cell(-80 + i * 6, i * 5 + 2, o)] }) });
const put = (o: object) => { useApp.setState({ station: 'KTLX', mode: 'live', imperial: true, hazards: [], hazard: null, me: null, markers: [], cell: 'A', places: [], reports: [], flashes: [], layers: { hazards: true, cells: true, tracks: true, reports: false, rings: false, crosshair: false, placefiles: false, national: false, lightning: false, sites: false }, ...o } as never); Object.assign(useApp.getInitialState(), useApp.getState()); };
/** Draws the map with 1 km a pixel, east and south of the radar, and lists every word and line on it. */
const draw = () => {
  const text: { t: string; x: number; y: number }[] = [], lines: [number, number][][] = []; let path: [number, number][] = [];
  const own: Record<string, unknown> = { canvas: { clientWidth: 4000, clientHeight: 4000 }, measureText: (t: string) => ({ width: t.length * 6 }), fillText: (t: string, x: number, y: number) => text.push({ t, x: x - 2000, y: y - 2000 }), beginPath: () => { path = []; }, moveTo: (x: number, y: number) => path.push([x - 2000, y - 2000]), lineTo: (x: number, y: number) => path.push([x - 2000, y - 2000]), stroke: () => lines.push([...path]) };
  const c = new Proxy(own, { get: (o, k: string) => (k in o ? o[k] : () => {}), set: () => true }), map = { getZoom: () => 9, project: ([lon, lat]: [number, number]) => ({ x: 2000 + ((lon + 97) * Math.cos((35 * Math.PI) / 180)) / KM, y: 2000 - (lat - 35) / KM }) };
  drawOverlay(c as never, map as never, useApp.getState(), false, () => {}); return { text, lines };
};
const card = () => renderToStaticMarkup(createElement(StormReach, { c: cell(-68, 12) as never }));

it('labels the path of a live storm with when it will be there, also while the next scan is arriving', () => {
  // Newest scan is unfinished, so the marks come from the one before: seen at 20:12, 68 km west
  for (const frames of [[frame(0), frame(1), frame(2)], [frame(0), frame(1), frame(2), frame(3, false)]]) {
    put({ frames, index: frames.length - 1, now: T + 17 * MIN }); const tick = draw().text.find((x) => x.t === clock(T + 42 * MIN))!; // 30 minutes on
    expect(tick).toBeDefined(); expect(Math.abs(tick.x - 9 - (-68 + 36))).toBeLessThan(0.5);
  }
});
it('gives the same arrival on the card before and while the next scan is arriving', () => {
  put({ markers: [{ name: 'Home', at: [35, -97] }], frames: [frame(0), frame(1), frame(2)], index: 2, now: T + 22 * MIN }); const whole = card(); expect(whole).toContain('May reach <b>Home</b>');
  put({ markers: [{ name: 'Home', at: [35, -97] }], frames: [frame(0), frame(1), frame(2), frame(3, false)], index: 3 }); expect(card()).toBe(whole);
});
it('counts minutes in the past from the time of the scan, on the path and on the card', () => {
  put({ mode: 'archive', markers: [{ name: 'Home', at: [35, -97] }], frames: [frame(0), frame(1), frame(2)], index: 2 });
  // Scan time 20:10, storm seen at 20:12: after 30 minutes it has moved for 28
  const tick = draw().text.find((x) => x.t === '30 min')!; expect(Math.abs(tick.x - 9 - (-68 + 33.6))).toBeLessThan(0.5);
  // The core is 68 km off, 4.4 km wide each way and 20 m/s fast: 53 minutes from being seen, so beyond what the card gives a time for
  expect(card()).toContain('Heading toward <b>Home</b>'); expect(card()).not.toContain('miss');
});
it('says a storm more than 45 minutes away is coming, not that it will miss', () => {
  put({ markers: [{ name: 'Home', at: [35, -97] }], frames: [frame(0), frame(1), frame(2)], index: 2, now: T + 12 * MIN }); expect(card()).toContain('too far ahead to give a time'); expect(card()).not.toContain('set to miss');
});
it('gives no arrival time when the clock of the device is behind the scans', () => {
  put({ markers: [{ name: 'Home', at: [35, -97] }], frames: [frame(0), frame(1), frame(2)], index: 2, now: T + 5 * MIN }); expect(clockSlow(useApp.getState(), T + 5 * MIN)).toBe(true); expect(card()).toContain('clock on this device is behind'); expect(clockSlow(useApp.getState(), T + 10 * MIN)).toBe(false);
});
it('draws a warned storm behind its given spot before that time, not ahead of it', () => {
  const [lat, lon] = destination(35, -97, 50, 90), h = { id: 'w', kind: 'tornado', title: 'Tornado Warning', office: '', begins: T - 30 * MIN, ends: T + 60 * MIN, tags: [], text: '', emergency: false, rings: [], track: { dir: 270, kt: 40, at: [lat, lon], t: T + 20 * MIN } };
  for (const [min, x] of [[0, 50 - 24.7], [20, 50], [30, 50 + 12.3]]) { put({ mode: 'archive', hazards: [h], hazard: 'w', cell: null, frames: [{ ...frame(0), cells: undefined, info: { ...frame(0).info, end: T + min * MIN } }], index: 0 }); const line = draw().lines.find((l) => l.length === 5)!; expect(Math.abs(line[0][0] - x)).toBeLessThan(0.6); expect(line[1][0]).toBeGreaterThan(line[0][0]); }
});
it('takes old arrival times away after the device has slept, before new ones are ready', () => {
  const now = Date.now(), o = (min: number) => [{ place: { key: 'h', name: 'Home', at: [35, -97], me: false }, t: now - min * MIN, spins: [], passes: [], light: null, warnings: [], sure: true }] as never;
  put({ markers: [{ name: 'Home', at: [35, -97] }], frames: [], hazardState: 'loading' }); useAlerts.setState({ outlooks: o(40) }); void run(); expect(useAlerts.getState().outlooks).toEqual([]);
});
