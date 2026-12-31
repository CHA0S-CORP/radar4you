import { expect, it } from 'vitest';
import { setUtc } from '../src/time';
import { leftOut, paneKey, span, stamp } from '../src/ui/making';
import { collected, DEFAULTS, family, parsePal, toPal, validPalette } from '../src/render/palettes';
const T = (h: number, m: number) => Date.UTC(2024, 4, 21, h, m), grid = (o: object) => ({ el: 0.48, time: T(20, 42), ...o }) as never;

it('names what a map should show by scan, reload, sounding, product, tilt and pass', () => {
  const pane = { product: 'REF' as const, el: 0.5, pass: -1 }, s = { frames: [{ id: 'a', rev: 1 }, { id: 'b', rev: 1 }], index: 0, envRev: 0, panes: [pane, { ...pane, product: 'SRV' as const }] }, k = paneKey(s, 0);
  expect(paneKey({ ...s }, 0)).toBe(k);
  for (const o of [{ index: 1 }, { envRev: 1 }, { frames: [{ id: 'a', rev: 2 }] }, { panes: [{ ...pane, el: 0.9 }] }, { panes: [{ ...pane, pass: 0 }] }]) expect(paneKey({ ...s, ...o }, 0)).not.toBe(k);
  expect(paneKey(s, 1)).not.toBe(k); expect(paneKey({ ...s, frames: [] }, 0)).not.toBe(k);
});
it('captions a map with the sweep drawn, and whole-storm views with the time they took', () => {
  setUtc(true);
  expect(stamp(grid({}), 'REF')).toBe('0.5° tilt, 20:42 UTC'); expect(stamp(grid({ nominal: 1.3 }), 'SRV')).toBe('1.3° tilt, 20:42 UTC');
  expect(stamp(grid({ time: T(20, 37) }), 'CREF', { time: T(20, 37), end: T(20, 43) })).toBe('Whole column, 20:37 to 20:43 UTC'); expect(span(T(20, 37), T(20, 37))).toBe('20:37 UTC');
});
it('says plainly which scans are missing and why', () => {
  const n = 'could not be loaded' as const; expect(leftOut([])).toBe('');
  expect(leftOut([{ time: T(20, 37), why: n }])).toBe('1 scan was left out: 20:37 could not be loaded.');
  expect(leftOut([{ time: T(20, 31), why: n }, { time: T(20, 37), why: n }, { time: T(20, 43), why: 'had not finished arriving' }])).toBe('3 scans were left out: 20:31 and 20:37 could not be loaded; 20:43 had not finished arriving.');
  expect(leftOut([0, 1, 2, 3, 4].map((m) => ({ time: T(20, m), why: n })))).toContain('5 from 20:00 to 20:04');
});
it('rejects a color table with one value, and brings raw velocity back to its own map only', () => {
  expect(() => parsePal('Product: BR\nColor: 20 1 2 3\nColor: 20 4 5 6', 'x.pal')).toThrow(/same value, 20/);
  expect(parsePal(toPal('VEL', DEFAULTS.VEL), 'x.pal').ids).toEqual(['VEL']); expect(parsePal(toPal('VELD', DEFAULTS.VELD), 'x.pal').ids).toEqual(family('VEL'));
});
it('keeps every built-in table and drops damaged saved ones', () => {
  const p = DEFAULTS.REF; for (const x of Object.values(DEFAULTS)) expect(validPalette(JSON.parse(JSON.stringify(x)))).toBe(true);
  for (const x of [null, {}, { name: 'x' }, { ...p, stops: [1, 2] }, { ...p, stops: [{ v: 1 }, { v: 2 }] }, { ...p, rf: undefined }, { ...p, factor: 0 }, { ...p, factor: null }, { ...p, units: 3 }, { ...p, stops: [p.stops[0], p.stops[0]] }]) expect(validPalette(x)).toBe(false);
});
it('knows which products a scan cannot hold', () => { const old = [{ fields: ['REF', 'VEL'] }]; expect(collected(old, 'RHO')).toBe(false); expect(collected(old, 'CREF')).toBe(true); expect(collected(undefined, 'RHO')).toBe(true); });
