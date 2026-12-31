import { expect, test } from 'vitest';
import { goesFor, regionFor } from '../src/data/archive';
import { cropMosaic, levelFor, type Mosaic } from '../src/radar/mosaic';
import { isSilent, loopRadars, MIN, missing, nearFits, olderBy, QUIET } from '../src/radar/fit';
import { reach, readMosaic } from '../src/render/radarLayer';

const W = 64, H = 48, whole: Mosaic = { w: W, h: H, west: -100, north: 40, dx: 0.01, dy: 0.01, time: 1, scale: 2, offset: 66, pool: 'max', levels: [{ w: W, h: H, data: Uint8Array.from({ length: W * H }, (_, i) => (i % 5 ? (i * 7) % 200 : 0)) }] };
test('a crop reads the same as the whole mosaic', () => {
  const c = cropMosaic(whole, { west: -99.9, east: -99.6, south: 39.7, north: 39.9 }, 0)!;
  for (let y = 0; y < 20; y++) for (let x = 0; x < 30; x++) { const lat = 39.9 - (y + 0.5) * 0.01, lon = -99.9 + (x + 0.5) * 0.01; expect(readMosaic(c, lat, lon)).toBe(readMosaic(whole, lat, lon)); }
});
test('a coarse crop keeps the strongest echo, on the same block edges wherever it is cut', () => {
  const a = cropMosaic(whole, { west: -99.93, east: -99.5, south: 39.6, north: 39.97 }, 2)!, b = cropMosaic(whole, { west: -100, east: -99.4, south: 39.5, north: 40 }, 2)!;
  expect(readMosaic(a, 39.75, -99.75)).toBe(readMosaic(b, 39.75, -99.75)); let top = 0; const x0 = Math.floor(0.25 / 0.04) * 4, y0 = Math.floor(0.25 / 0.04) * 4;
  for (let y = y0; y < y0 + 4; y++) for (let x = x0; x < x0 + 4; x++) top = Math.max(top, whole.levels[0].data[y * W + x]);
  expect(readMosaic(a, 39.75, -99.75)).toBe(top / 2 - 33);
});
test('nothing to crop outside the mosaic', () => expect(cropMosaic(whole, { west: 10, east: 12, south: 10, north: 12 }, 0)).toBeNull());
test('level follows screen pixels', () => { expect(levelFor(100, 0.01)).toBe(0); expect(levelFor(40, 0.01)).toBe(1); expect(levelFor(20, 0.01)).toBe(2); });
test('composite area follows the map', () => {
  const at = (lat: number, lon: number, d = 3) => regionFor({ lat, lon }, { west: lon - d, east: lon + d, south: lat - d, north: lat + d });
  expect([at(41, -93), at(60, -151), at(21, -157), at(13.4, 144.8), at(13.4, -215.2), at(18.1, -66), at(24.5, -81.8), at(37, 127)]).toEqual(['CONUS', 'ALASKA', 'HAWAII', 'GUAM', 'GUAM', 'CARIB', 'CONUS', null]);
});
test('lightning satellite by date', () => {
  const d = (y: number, m: number, k: number) => Date.UTC(y, m - 1, k);
  expect([goesFor(d(2018, 7, 1), true), goesFor(d(2019, 3, 1), true), goesFor(d(2023, 1, 4), true), goesFor(d(2025, 4, 6), false), goesFor(d(2025, 4, 7), false)]).toEqual(['goes16', 'goes17', 'goes18', 'goes16', 'goes19']);
});
test('neighbour scans must fit the frame', () => { const t = 1e9; expect(nearFits(t + 1, t, false)).toBe(false); expect(nearFits(t - 10 * MIN, t, false)).toBe(true); expect(nearFits(t - 16 * MIN, t, false)).toBe(false); expect(nearFits(t - 20 * MIN, t, true)).toBe(true); expect(nearFits(t - 40 * MIN, t, true)).toBe(false); });
test('range, loops and wording', () => {
  expect(reach({ first: 0, gates: 592, spacing: 0.15 })).toBeCloseTo(88.8); expect(reach({ first: 2, gates: 1832, spacing: 0.25 })).toBe(230);
  expect([loopRadars(6, false), loopRadars(20, false), loopRadars(60, false), loopRadars(6, true)]).toEqual([6, 2, 0, 0]);
  expect(isSilent(0, 30 * MIN)).toBe(true); expect(isSilent(undefined, 30 * MIN)).toBe(false);
  expect(missing({ ...QUIET, mosaic: 'loading', lightning: 'loading', done: 2, of: 6 }, false, true)).toBe('Loading national composite, lightning, 2 of 6 scans');
  expect(missing({ ...QUIET, mosaic: 'none', near: 'failed' }, true, true)).toBe('Nearby radars could not be loaded, trying again. No national composite for this time');
  expect(missing({ ...QUIET, mosaic: 'loading' }, true, false)).toBe(''); expect(olderBy([{ time: 0 }], 9 * MIN)).toBe(', up to 9 min older');
});
