import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { drawGoes, goesAt, readGoes, scanAngles, type Hdf } from '../src/radar/goesgrid';
import { bandFor, domainTimes, fileRefs, inSight, pictureSource, satelliteAt, satLayer, satSource, westOf, wmsTimes } from '../src/data/goes';

const okc = { lat: 35.3, lon: -97.5 }, noon = Date.UTC(2026, 11, 30, 18, 20), midnight = Date.UTC(2026, 11, 30, 6, 20);

it('sees places at the angles worked out in the GOES-R product guide', () => {
  const s = scanAngles(33.846162, -84.690932, -75)!;
  expect(s.x).toBeCloseTo(-0.024052, 6); expect(s.y).toBeCloseTo(0.09534, 6);
  expect(scanAngles(0, -75, -75)).toEqual({ x: 0, y: 0 });
  expect(scanAngles(0, 105, -75)).toBeNull(); expect(scanAngles(35, 140, -75)).toBeNull();
});

/** A stand-in file whose temperature rises by one raw step per column. */
function fake(over: Record<string, { value: unknown; shape?: number[] }> = {}): Hdf {
  const nx = 200, ny = 100, v = new Int16Array(nx * ny); for (let i = 0; i < v.length; i++) v[i] = 1000 + (i % nx) * 10; v[0] = -1;
  const m: Record<string, { value: unknown; shape?: number[] }> = {
    CMI: { value: v, shape: [ny, nx] }, band_id: { value: [13] }, min_brightness_temperature: { value: [200] }, max_brightness_temperature: { value: [319.4] },
    x_image_bounds: { value: [-0.10136, 0.03864] }, y_image_bounds: { value: [0.12824, 0.04424] }, time_bounds: { value: [768391277.36, 768391435.84] }, nominal_satellite_subpoint_lon: { value: [-75.2] }, ...over,
  };
  return { get: (n) => { if (!m[n]) throw new Error('missing'); return m[n]; } };
}
it('recovers packing, place and time from what a file says about itself', () => {
  const g = readGoes(fake());
  expect(g.scale).toBeCloseTo(0.06, 6); expect(g.lon0).toBe(-75); expect(new Date(g.time).toISOString().slice(0, 19)).toBe('2024-05-07T22:02:36');
  const s = scanAngles(35.3, -97.5, -75)!, col = ((s.x + 0.10136) / 0.14) * 200 - 0.5;
  expect(goesAt(g, 35.3, -97.5)).toBeCloseTo(200 + col * 0.6, 3);
  expect(goesAt(g, 60, -97.5)).toBeNaN(); expect(goesAt(g, 35, 100)).toBeNaN();
});
it('draws colder as brighter and leaves the outside empty', () => {
  const g = readGoes(fake()), p = drawGoes(g, { west: -100, east: -80, south: 30, north: 40 }, 20, 10);
  expect(p.data.length).toBe(800); expect(p.data[3]).toBe(255); expect(p.data[0]).toBeGreaterThan(p.data[19 * 4]);
  expect(drawGoes(g, { west: 20, east: 30, south: 30, north: 40 }, 4, 4).data.every((x) => x === 0)).toBe(true);
  expect(() => drawGoes(g, { west: -100, east: -80, south: 30, north: 40 }, 1e5, 10)).toThrow();
});
it('refuses files that make no sense', () => {
  expect(() => readGoes({ get: () => { throw new Error('missing'); } })).toThrow();
  expect(() => readGoes(fake({ CMI: { value: new Int16Array(4), shape: [1e5, 1e5] } }))).toThrow(/could not be read/);
  expect(() => readGoes(fake({ CMI: { value: new Int16Array(4), shape: [3, 3] } }))).toThrow(/could not be read/);
  expect(() => readGoes(fake({ CMI: { value: new Int16Array(100).fill(-1), shape: [10, 10] } }))).toThrow(/could not be read/);
  expect(() => readGoes(fake({ x_image_bounds: { value: [0, 0] } }))).toThrow(/could not be read/);
  expect(() => readGoes(fake({ max_brightness_temperature: { value: [9e9] } }))).toThrow(/could not be read/);
});

it('picks the satellite and the channel', () => {
  expect(westOf(-122)).toBe(true); expect(westOf(-97)).toBe(false); expect(westOf(-157)).toBe(true);
  expect(inSight(okc)).toBe(true); expect(inSight({ lat: 13.5, lon: 144.8 })).toBe(false); expect(inSight({ lat: 61, lon: -150 })).toBe(true);
  expect(bandFor('visible', noon, okc)).toEqual({ band: 'visible', note: '' });
  expect(bandFor('visible', midnight, okc).band).toBe('infrared'); expect(bandFor('visible', midnight, okc).note).toMatch(/dark/);
  expect(bandFor('vapor', midnight, okc)).toEqual({ band: 'vapor', note: '' });
});

const caps = (times: string) => `<Layer queryable="1"><Name>goes_visible_imagery</Name><Dimension name="time" default="x" units="ISO8601">${times}</Dimension></Layer><Layer><Name>empty</Name></Layer>`;
it('reads the time lists', () => {
  expect(wmsTimes(caps('2026-12-30T18:13:00.000Z,junk,2026-12-30T18:18:00.000Z'), 'goes_visible_imagery')).toEqual([Date.UTC(2026, 11, 30, 18, 13), Date.UTC(2026, 11, 30, 18, 18)]);
  expect(wmsTimes(caps(''), 'empty')).toEqual([]); expect(wmsTimes('<html>', 'goes_visible_imagery')).toEqual([]);
  const d = '<Domain>2026-12-30T18:00:00Z/2026-12-30T19:30:00Z/PT10M,2026-12-30T19:50:00Z,2026-12-31/2026-12-31/PT10M,bad/x/PT0M</Domain>', a = Date.UTC(2026, 11, 30, 19);
  expect(domainTimes(d, a, a + 6 * 3600000).map((t) => new Date(t).toISOString().slice(11, 16))).toEqual(['19:00', '19:10', '19:20', '19:30', '19:50', '00:00']);
  expect(domainTimes('', 0, 1)).toEqual([]); expect(domainTimes('<Domain>1000-01-01/3000-01-01/PT1M</Domain>', 0, 1e15).length).toBe(500);
});
const KEY = 'ABI-L2-CMIPC/2024/128/22/OR_ABI-L2-CMIPC-M6C13_G16_s20241282201173_e20241282203558_c20241282204033.nc', LIST = `<ListBucketResult><Contents><Key>${KEY}</Key><Size>3857141</Size></Contents><Contents><Key>a&lt;b</Key><Size>1</Size></Contents></ListBucketResult>`;
it('reads the file list', () => {
  const r = fileRefs(LIST, 'https://x', '13');
  expect(r).toHaveLength(1); expect(r[0]).toMatchObject({ url: `https://x/${KEY}`, size: 3857141 }); expect(new Date(r[0].time).toISOString()).toBe('2024-05-07T22:02:36.550Z');
  expect(fileRefs(LIST, 'https://x', '02')).toEqual([]); expect(fileRefs('', 'https://x', '13')).toEqual([]);
});

let asked: string[] = [], answer: (u: string) => string | number = () => 404;
beforeEach(() => { asked = []; vi.useFakeTimers({ now: Date.UTC(2026, 11, 30, 18, 25), toFake: ['Date'] }); vi.stubGlobal('fetch', async (u: string) => { asked.push(u); const a = answer(u); return typeof a === 'number' ? new Response('', { status: a }) : new Response(a); }); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('uses nowCOAST for the last hours and names the real image time', async () => {
  answer = (u) => (u.includes('nowcoast') ? caps('2026-12-30T18:13:00.000Z,2026-12-30T18:18:00.000Z,2026-12-30T18:23:00.000Z') : 404);
  const { image } = await satelliteAt(noon, 'visible', okc);
  expect(image).toMatchObject({ from: 'nowcoast', time: Date.UTC(2026, 11, 30, 18, 18) });
  expect(image!.tiles![0]).toContain('{bbox-epsg-3857}&time=2026-12-30T18:18:00.000Z');
  expect(satSource(image!)).toMatchObject({ type: 'raster', tileSize: 512, attribution: 'NOAA nowCOAST' }); expect(satLayer(2).paint!['raster-opacity']).toBe(1);
});
it('goes to GIBS for Alaska and for past weeks, with the satellite that sees the place', async () => {
  answer = (u) => (u.includes('gibs') ? '<Domain>2026-12-10T18:00:00Z/2026-12-10T19:50:00Z/PT10M,2026-12-30T16:00:00Z/2026-12-30T17:40:00Z/PT10M</Domain>' : 404);
  const past = (await satelliteAt(Date.UTC(2026, 11, 10, 19, 17), 'infrared', okc)).image!;
  expect(past.time).toBe(Date.UTC(2026, 11, 10, 19, 10)); expect(past.tiles![0]).toContain('/GOES-East_ABI_Band13_Clean_Infrared/default/2026-12-10T19:10:00Z/GoogleMapsCompatible_Level6/{z}/{y}/{x}.png');
  const ak = (await satelliteAt(noon, 'infrared', { lat: 61, lon: -150 })).image!;
  expect(ak.sat).toBe('GOES West'); expect(ak.time).toBe(Date.UTC(2026, 11, 30, 17, 40)); expect(asked.some((u) => u.includes('nowcoast'))).toBe(false);
});
it('goes to the raw files for older storms, and says when there is nothing', async () => {
  answer = (u) => (u.includes('noaa-goes16') ? LIST : 404);
  const { image } = await satelliteAt(Date.UTC(2024, 4, 7, 22, 5), 'infrared', okc);
  expect(image).toMatchObject({ from: 'file', sat: 'GOES-16', file: { size: 3857141 } }); expect(satSource(image!)).toBeNull();
  // Just after the hour the last picture may still be in the hour before
  for (const h of [21, 22]) expect(asked.some((u) => u.includes(`prefix=ABI-L2-CMIPC/2024/128/${h}/OR_ABI-L2-CMIPC-M6C13_`))).toBe(true);
  expect(await satelliteAt(Date.UTC(2013, 4, 20, 20), 'infrared', okc)).toEqual({ image: null, note: 'GOES images start in 2017.' });
  expect((await satelliteAt(noon, 'infrared', { lat: 13.5, lon: 144.8 })).image).toBeNull();
  expect(pictureSource('blob:x', { west: -100, east: -90, south: 30, north: 40 }).coordinates[0]).toEqual([-100, 40]);
});
it('reports a failure only when nothing else could help', async () => {
  answer = () => 404;
  await expect(satelliteAt(Date.UTC(2026, 11, 20, 18), 'infrared', okc)).rejects.toThrow(/answered 404/);
});
