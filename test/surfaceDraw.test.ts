import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import type { Map as MlMap } from 'maplibre-gl';
import { along, barb, barbParts, drawDiscussions, drawOutlook, drawStations, obsWords, spread } from '../src/render/surfaceDraw';
import { newestObs, parseObs, type Ob } from '../src/data/obs';
import { readDiscussions, readOutlook } from '../src/data/spc';
const file = (n: string) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8');
/** A canvas that writes down what it is asked to draw, and a flat map. */
function kit(zoom: number, [lat, lon]: [number, number] = [35.3, -97.5], w = 800, h = 600) {
  const said: string[] = [], calls: string[] = [], colors: string[] = [], k = (512 * 2 ** zoom) / 360;
  const c = new Proxy({ canvas: { clientWidth: w, clientHeight: h }, measureText: (t: string) => ({ width: t.length * 6 }), fillText: (t: string) => said.push(t), arc: (_x: number, _y: number, r: number) => calls.push(`arc${r}`), stroke() { colors.push(String((this as unknown as { strokeStyle: string }).strokeStyle)); } } as Record<string, unknown>, { get: (o, p: string) => (p in o ? o[p] : () => calls.push(p)) }) as unknown as CanvasRenderingContext2D;
  return { c, said, calls, colors, map: { getZoom: () => zoom, project: ([x, y]: [number, number]) => ({ x: w / 2 + (x - lon) * k, y: h / 2 - (y - lat) * k }), unproject: ([x, y]: [number, number]) => ({ lng: lon + (x - w / 2) / k, lat: lat - (y - h / 2) / k }) } as unknown as MlMap };
}
const ob = (o: Partial<Ob> = {}): Ob => ({ id: 'OKC', lat: 35.3, lon: -97.5, t: 0, temp: 20, dew: 10, dir: 180, kt: 10, gust: null, slp: 1013.2, alt: null, wx: '', ...o });

describe('wind barbs', () => {
  it('rounds to five knots', () => { const p = (k: number) => Object.values(barbParts(k)).join(); expect([0, 2, 3, 7, 8, 12, 13, 47, 48, 50, 65, 100, 115].map(p)).toEqual(['0,0,0', '0,0,0', '0,0,1', '0,0,1', '0,1,0', '0,1,0', '0,1,1', '0,4,1', '1,0,0', '1,0,0', '1,1,1', '2,0,0', '2,1,1']); });
  it('points to where the wind comes from', () => { const end = (d: number) => barb(d, 10).staff[1].map(Math.round); expect(end(0)[1]).toBe(-30); expect(end(90)[0]).toBe(30); expect(end(180)[1]).toBe(30); expect(end(270)[0]).toBe(-30); });
  it('puts feathers on the low pressure side of each hemisphere', () => {
    // West wind: low pressure is to the north in the northern hemisphere. South wind: to the west
    for (const kt of [5, 10, 50]) { const tip = (b: ReturnType<typeof barb>) => (b.flags[0] ?? b.feathers[0])[1]; expect(tip(barb(270, kt))[1]).toBeLessThan(-3); expect(tip(barb(180, kt))[0]).toBeLessThan(-3); expect(tip(barb(270, kt, true))[1]).toBeGreaterThan(3); }
  });
  it('starts at the outer end, leans outward, and sets a lone short feather in', () => { const a = barb(0, 25), [f, , s] = a.feathers; expect(a.feathers).toHaveLength(3); expect(f[0][1]).toBeCloseTo(-30); expect(f[1][1]).toBeLessThan(f[0][1]); expect(s[1][0]).toBeCloseTo(f[1][0] / 2); expect(barb(0, 5).feathers[0][0][1]).toBeGreaterThan(-29); });
  it('keeps everything on the staff at hurricane force', () => { const b = barb(0, 145); expect(b.flags).toHaveLength(2); for (const f of b.feathers) expect(f[0][1]).toBeLessThan(0); });
});
describe('stations', () => {
  it('drops overlaps, the same way wherever the map is', () => {
    const all = newestObs(parseObs(file('obs-2013.csv')), Date.parse('2013-05-20T20:00:00Z')).map((o) => ({ o, x: o.lon * 60, y: o.lat * 60 })), a = spread(all, 60), b = spread(all.map((q) => ({ ...q, x: q.x + 137, y: q.y - 91 })), 60);
    expect(a.length).toBeGreaterThan(3); expect(a.length).toBeLessThan(all.length); expect(b.map((q) => q.o.id)).toEqual(a.map((q) => q.o.id)); for (const p of a) for (const q of a) if (p !== q) expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeGreaterThanOrEqual(60);
  });
  it('draws the values around the station and returns a place to click', () => { const k = kit(8), hits = drawStations(k.c, k.map, [ob({ wx: '+TSRA BR' })], 60000, true); expect(k.said).toEqual(['68', '50', '+TSRA', '132']); expect(hits).toHaveLength(1); expect(hits[0]).toMatchObject({ x: 400, y: 300, card: { kind: 'note', id: 'ob.OKC', at: [35.3, -97.5] } }); });
  it('circles calm wind only, not missing wind', () => { for (const [kt, n] of [[0, 1], [null, 0], [2, 0]] as const) { const k = kit(8); drawStations(k.c, k.map, [ob({ kt, dir: kt ? 90 : null })], 0, true); expect(k.calls.filter((x) => x === 'arc6.5')).toHaveLength(n); } });
  it('leaves out later and stale reports, and everything when zoomed far out', () => { const k = kit(8); expect(drawStations(k.c, k.map, [ob({ t: 1 })], 0, true)).toEqual([]); expect(drawStations(k.c, k.map, [ob()], 76 * 60000, true)).toEqual([]); const z = kit(3); expect(drawStations(z.c, z.map, [ob()], 0, true)).toEqual([]); });
  it('says it in words', () => { const s = obsWords(ob({ kt: 20, gust: 30, wx: '-RA' }), 600000, true); expect(s).toContain('Light rain. 68°F, dewpoint 50°F. Wind from the S at 23 mph, gusts to 35 mph.'); expect(s).toContain('10 min older than the scan'); expect(obsWords(ob({ kt: 5, dir: null }), 0, false)).toContain('varying directions at 9 km/h'); });
});
describe('outlines', () => {
  const o = readOutlook(JSON.parse(file('spc-2026.json')), 1, 20)!, { list } = readDiscussions(JSON.parse(file('spc-md.json')));
  it('draws only the kind asked for, higher risks last, with places to click', () => { const k = kit(4.2, [39, -95], 1400, 900), hits = drawOutlook(k.c, k.map, o, 'risk'), used = [...new Set(k.colors.filter((x) => x.startsWith('#')))]; expect(used).toEqual(['#C1E9C1', '#66A366', '#FFE066', '#FFA366', '#E06666']); expect(k.said).toContain('Moderate risk'); expect(hits.length).toBeGreaterThan(20); expect(hits.every((q) => q.x >= -1 && q.x <= 1401 && q.y >= -1 && q.y <= 901)).toBe(true); expect(hits[0].title).toBe('Day 1 outlook. Moderate risk, level 4 of 5'); });
  it('draws discussions only while in effect', () => { const k = kit(5), n = (s: string) => new Set(drawDiscussions(k.c, k.map, list, Date.parse(s)).map((q) => q.card!.id)).size; expect(n('2013-05-20T18:00:00Z')).toBe(1); expect(n('2013-05-20T18:30:00Z')).toBe(2); expect(n('2013-05-20T23:00:00Z')).toBe(0); });
  it('walks a long edge without counting what is off screen', () => { const p = along([{ x: -5e6, y: 50 }, { x: 5e6, y: 50 }], 300, 100, 30, 500); expect(p.length).toBeGreaterThanOrEqual(10); expect(p.length).toBeLessThanOrEqual(11); expect(along([{ x: 0, y: 0 }, { x: 45, y: 0 }, { x: 100, y: 0 }], 300, 100, 30, 99).map((q) => q.x)).toEqual([0, 30, 60, 90]); });
});
