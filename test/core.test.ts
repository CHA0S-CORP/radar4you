import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { bunzip2 } from '../src/radar/bzip2';
import { dealias } from '../src/radar/dealias';
import { azLut } from '../src/radar/level2';
import { beamHeight, destination, rangeAz, slantRange } from '../src/radar/geo';
import { columnStats, rotation, type Column } from '../src/radar/derive';
import { DEFAULTS, colorAt, parsePal, toPal } from '../src/render/palettes';
import { parsePlacefile } from '../src/data/placefile';
import type { Sweep } from '../src/radar/types';
// @ts-expect-error plain JS module
import { isPublic } from '../server/relay.mjs';

const bz = (b: Uint8Array) => new Uint8Array(execFileSync('bzip2', ['-c'], { input: b, maxBuffer: 1e8 }));
describe('bzip2', () => {
  it.each([['runs', new Uint8Array(1_200_000).fill(7)], ['mixed', Uint8Array.from({ length: 300_000 }, (_, i) => (i * i * 31 + (i >> 5)) & 255)], ['tiny', new Uint8Array([1, 2, 3])]])('round-trips %s', (_n, d) => {
    const out = bunzip2(bz(d)); expect(out.length).toBe(d.length); expect(Buffer.compare(out, d)).toBe(0);
  });
  it('reads long and short codes, and several blocks one after another', () => {
    // Each value half as common as the one before gives codes of every length up to the longest
    const skew = new Uint8Array(1_500_000); let x = 1; for (let i = 0; i < skew.length; i++) { x = (Math.imul(x, 1103515245) + 12345) >>> 0; skew[i] = Math.min(255, Math.clz32(x) * 9 + ((x >>> 3) % (x % 40 ? 2 : 9))); }
    for (const d of [skew, skew.subarray(0, 70_000), new Uint8Array(0)]) expect(Buffer.compare(bunzip2(bz(d)), d)).toBe(0);
    const c = bz(skew.subarray(0, 3000)); for (let n = c.length - 12; n > 4; n -= 7) expect(() => bunzip2(c.subarray(0, n)), `${n}`).toThrow(); expect(bunzip2(c).length).toBe(3000);
  });
  it('rejects truncated data', () => { const c = bz(Uint8Array.from({ length: 5000 }, (_, i) => (i * 7919) & 255)); expect(() => bunzip2(c.subarray(0, c.length >> 1))).toThrow(); });
});
describe('geometry', () => {
  it('inverts destination and range', () => { const [a, o] = destination(35, -97, 120, 237), r = rangeAz(35, -97, a, o); expect(r.s).toBeCloseTo(120, 3); expect(r.az).toBeCloseTo(237, 3); });
  it('matches standard beam height', () => { expect(beamHeight(100, 0.5)).toBeCloseTo(1.46, 1); expect(slantRange(100, 0)).toBeGreaterThan(100); });
});
const sweep = (n: number, gates: number, nyq: number, f: (azDeg: number, km: number) => number): [Sweep, Float64Array] => {
  const data = new Uint8Array(n * gates), truth = new Float64Array(n * gates), az = Float32Array.from({ length: n }, (_, i) => ((i + 0.5) * 360) / n);
  for (let i = 0; i < n; i++) for (let g = 0; g < gates; g++) { const v = f(az[i], 2 + g * 0.25), w = v - 2 * nyq * Math.round(v / (2 * nyq)); truth[i * gates + g] = v; data[i * gates + g] = Math.round(w * 2 + 129); }
  return [{ index: 0, el: 0.5, n, time: 0, end: 0, nyq, complete: true, az, grids: { VEL: { gates, first: 2, spacing: 0.25, scale: 2, offset: 129, data } } }, truth];
};
describe('velocity', () => {
  it('unfolds a 45 m/s wind through a 20 m/s Nyquist', () => {
    const [s, t] = sweep(360, 300, 20, (a) => 45 * Math.cos((a * Math.PI) / 180)), d = dealias(s); let bad = 0;
    for (let i = 0; i < t.length; i++) if (Math.abs((d.data[i] - d.offset) / d.scale - t[i]) > 1) bad++;
    expect(bad / t.length).toBeLessThan(0.001);
  });
  it('gives cyclonic shear a positive sign and the right size', () => {
    // Velocity rising clockwise at 40 km: 20 m/s per 2 degrees of azimuth
    const [s] = sweep(720, 300, 60, (a) => Math.max(-30, Math.min(30, (a - 90) * 10))), r = rotation(s, dealias(s)), g = Math.round((40 - 2) / 0.25);
    expect((r.data[180 * 300 + g] - r.offset) / r.scale).toBeCloseTo((10 / (40000 * (Math.PI / 180))) * 100, 1);
  });
});
it('leaves holes for missing radials', () => {
  const az = Float32Array.from({ length: 300 }, (_, i) => i + 0.5), l = azLut({ n: 300, az });
  expect(l[Math.floor((330 / 360) * 7200)]).toBe(-1); expect(Math.round(l[Math.floor((100.5 / 360) * 7200)])).toBe(100);
});
it('computes echo top and hail only from what is above freezing', () => {
  const h = Float64Array.from([1, 3, 5, 7, 9]), run = (v: number[]) => columnStats(h, Float64Array.from(v), 5, { h0: 4, h20: 7, u: 0, v: 0 }, {} as Column);
  const hail = run([50, 55, 62, 60, 10]), rain = run([55, 50, 20, 5, -5]);
  expect(hail.top).toBeGreaterThan(7); expect(hail.top).toBeLessThan(9); expect(hail.mehs).toBeGreaterThan(20); expect(rain.mehs).toBe(0); expect(hail.vil).toBeGreaterThan(rain.vil);
});
describe('colour tables', () => {
  it('reads a .pal and survives export', () => {
    const a = parsePal('Product: BR\nUnits: dBZ\nStep: 5\nColor: 60 255 0 0\nColor: 20 0 0 255 0 255 0\nSolidColor: 40 9 9 9\nRF: 1 2 3', 'x.pal');
    expect(a.ids).toContain('REF'); expect(colorAt(a.palette, 30).slice(0, 3)).toEqual([0, 127.5, 127.5]); expect(colorAt(a.palette, 50)[0]).toBe(9);
    const b = parsePal(toPal('VELD', DEFAULTS.VELD), 'y.pal'); expect(b.palette.factor).toBeCloseTo(1.9438, 3); expect(b.palette.stops.length).toBe(DEFAULTS.VELD.stops.length);
  });
  it('explains bad files', () => expect(() => parsePal('hello', 'bad.pal')).toThrow(/no colour stops/));
});
it('parses placefile shapes, offsets and quoted text', () => {
  const p = parsePlacefile('Title: Demo\nRefresh: 2\nColor: 255 0 0\nFont: 1, 14, 1, "Arial"\nObject: 35.5, -97.5\nText: 0, 10, 1, "Hi, there", "more"\nEnd:\nLine: 3, 0, note\n35,-97\n36,-98\nEnd:\nPolygon:\n35,-97,1,2,3,120\n36,-97\n36,-98\nEnd:', 'http://a.b/');
  expect(p.refresh).toBe(120); expect(p.shapes.map((s) => s.k)).toEqual(['text', 'line', 'poly']); expect(p.shapes[0]).toMatchObject({ text: 'Hi, there', y: 10, at: { lat: 35.5 } }); expect(p.shapes[2]).toMatchObject({ color: [1, 2, 3, 120] });
});
describe('relay', () => {
  it('knows public from private addresses', () => { for (const a of ['127.0.0.1', '10.1.1.1', '169.254.169.254', '192.168.0.4', '::1', 'fd00::1', '::ffff:127.0.0.1', '0.0.0.0']) expect(isPublic(a), a).toBe(false); expect(isPublic('8.8.8.8')).toBe(true); });
});
