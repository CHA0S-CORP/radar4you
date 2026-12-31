import { afterEach, expect, it, vi } from 'vitest';
import { analyse, levelText, nearestSounding, TooFar } from '../src/data/sounding';
import { kdp, rotation } from '../src/radar/derive';
import { DEFAULTS, parsePal, toPal } from '../src/render/palettes';
import type { Sweep } from '../src/radar/types';
import real from './data/soundings.json';

// Real balloons from the Iowa State archive, trimmed to 100 hPa. Expected values are from MetPy (mixed-layer parcel, lowest 100 hPa).
type Name = keyof typeof real;
const read = (k: Name) => analyse(k, 0, (real[k] as (number | null)[][]).map(([pres, hght, tmpc, dwpc, drct, sknt]) => ({ pres, hght, tmpc, dwpc, drct, sknt })), 0.2)!;
it('finds the lid over a cool surface layer', () => {
  const s = read('nashville'); // 2021-12-11 00Z: MetPy 168 and -212
  expect(s.cape).toBeGreaterThan(120); expect(s.cape).toBeLessThan(220); expect(s.cin).toBeLessThan(-150); expect(s.cin).toBeGreaterThan(-240);
});
it('weighs the mixed layer by pressure, not by how many levels were reported', () => {
  const s = read('fortWorth'); // 2024-05-28 00Z: MetPy 3187 and -17
  expect(Math.abs(s.cape - 3187)).toBeLessThan(100); expect(Math.abs(s.cin + 17)).toBeLessThan(5);
});
it('takes the freezing level above a warm layer aloft', () => { const s = read('springfield'); expect(s.h0).toBeCloseTo(2.86, 1); expect(s.h20).toBeCloseTo(6.15, 1); });
it('puts both levels at the ground when the whole column is colder', () => {
  const s = read('rapidCity'); expect(s.h0).toBe(s.ground); expect(s.h20).toBe(s.ground); expect(s.cape).toBe(0);
  expect(levelText(s.h0, s.ground, true)).toBe('at surface'); expect(s.env.h20).toBeLessThan(1);
});
it('says so when a balloon burst below the level', () => {
  const s = analyse('x', 0, (real.fortWorth as (number | null)[][]).filter((r) => r[0]! > 550).map(([pres, hght, tmpc, dwpc, drct, sknt]) => ({ pres, hght, tmpc, dwpc, drct, sknt })), 0)!;
  expect(levelText(s.h20, s.ground, true)).toBe('not reached'); expect(s.env.h20).toBeGreaterThan(s.env.h0 + 1.5); expect(levelText(4.41, 0.2, false)).toBe('4.4 km');
});
it('uses levels that came with only a height or only a pressure', () => {
  const s = read('shemya'); expect(s.levels[0].p).toBe(1015); expect(s.ground).toBeGreaterThan(0); expect(s.ground).toBeLessThan(0.06);
  expect(s.shr1).toBeCloseTo(6.6, 0); expect(s.shr6).toBeCloseTo(12.9, 0);
});
afterEach(() => vi.unstubAllGlobals());
it('does not borrow a balloon from another part of the world', async () => {
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ features: [{ id: 'PASY', properties: { online: true }, geometry: { coordinates: [174.1, 52.7] } }] })));
  await expect(nearestSounding(13.45, 144.81, Date.UTC(2023, 4, 24, 13), 110)).rejects.toThrow(TooFar);
});

const phase = (f: (g: number) => number): Sweep => {
  const gates = 800, scale = 2.8361, data = Uint16Array.from({ length: gates }, (_, g) => Math.round((((f(g) % 360) + 360) % 360) * scale + 2));
  return { index: 0, el: 0.5, n: 1, time: 0, end: 0, nyq: 0, complete: true, az: new Float32Array(1), grids: { PHI: { gates, first: 2, spacing: 0.25, scale, offset: 2, data }, RHO: { gates, first: 2, spacing: 0.25, scale: 300, offset: -60.5, data: new Uint8Array(gates).fill(233) } } };
};
const rise = (g: number) => 60 + g * 0.5; // 1 degree per km, wrapping past 360
it.each<[string, (g: number) => number]>([['clean rain', rise], ['clutter at the first gate', (g) => (g ? rise(g) : 220)], ['twenty gates of clutter', (g) => (g < 20 ? 265 : rise(g))], ['a one-gate spike', (g) => (g === 300 ? 2 : rise(g))], ['a jump', (g) => rise(g) + (g > 300 ? 70 : 0)]])('KDP carries on after %s', (_n, f) => {
  const k = kdp(phase(f)); let off = 0;
  for (let g = 60; g < 780; g++) if (Math.abs((k.data[g] - k.offset) / k.scale - 1) > 0.1) off++;
  expect(off).toBe(0);
});
it('measures the same rotation when radials are missing', () => {
  for (const keep of [(i: number) => i < 720, (i: number) => i < 300, (i: number) => i < 500, (i: number) => i % 11 !== 5]) {
    const ids = Array.from({ length: 720 }, (_, i) => i).filter(keep), gates = 200, az = Float32Array.from(ids, (i) => i * 0.5 + 0.25), data = new Uint16Array(ids.length * gates);
    ids.forEach((_, i) => data.fill(Math.round(Math.max(-30, Math.min(30, (az[i] - 90) * 10)) * 10 + 3000), i * gates, (i + 1) * gates));
    const r = rotation({ index: 0, el: 0.5, n: ids.length, time: 0, end: 0, nyq: 60, complete: true, az, grids: {} }, { gates, first: 2, spacing: 0.25, scale: 10, offset: 3000, data }), at = (d: number) => (r.data[az.findIndex((a) => a > d) * gates + 152] - r.offset) / r.scale;
    expect(at(90)).toBeCloseTo((10 / (40000 * (Math.PI / 180))) * 100, 1);
    if (ids[ids.length - 1] < 600) expect(at(0)).toBeCloseTo(0, 2); // the far side of the gap is not a neighbour
  }
});
it('reads color tables in the units they name', () => {
  const f = (p: string, u: string) => parsePal(`Product: ${p}\nUnits: ${u}\nColor: 0 0 0 0\nColor: 50 255 0 0`, 'x.pal').palette.factor;
  expect([f('ET', 'km'), f('ET', 'kft'), f('ET', 'm'), f('MEHS', 'mm'), f('MEHS', 'cm'), f('BV', 'km/h'), f('BV', 'MPH'), f('BV', 'm/s'), f('BV', 'KTS')]).toEqual([1, 3.28084, 1000, 1, 0.1, 3.6, 2.236936, 1, 1.943844]);
  expect(f('MEHS', 'in')).toBeCloseTo(1 / 25.4, 6); expect(f('ET', '')).toBe(3.28084);
  expect(parsePal(toPal('VELD', DEFAULTS.VELD), 'x.pal').palette.rf).toEqual(DEFAULTS.VELD.rf);
  expect(parsePal('Product: BR\nColor4: 10 1 2 3\nColor4: 60 4 5 6 7', 'x.pal').palette.stops.map((s) => s.c)).toEqual([[1, 2, 3, 255], [4, 5, 6, 7]]);
});
it('draws the exported sounding with levels at the ground or out of reach', async () => {
  vi.stubGlobal('document', { documentElement: {} }); vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '#fff' }));
  const { drawSounding } = await import('../src/ui/panels'), said: string[] = [], x = new Proxy({}, { get: (_, k) => (k === 'fillText' ? (s: string) => said.push(s) : () => {}), set: () => true }) as CanvasRenderingContext2D;
  drawSounding(x, read('rapidCity'), 'Here', true); expect(said.filter((s) => s === 'at surface')).toHaveLength(2); expect(said.join()).not.toMatch(/NaN|undefined/);
  said.length = 0; drawSounding(x, { ...read('fortWorth'), h20: NaN }, 'Here', true); expect(said).toContain('not reached'); expect(said).toContain('14.5 kft');
});
