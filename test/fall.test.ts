import { expect, test } from 'vitest';
import { dimming, fallIn, FALL } from '../src/radar/fall';
import { glideOf } from '../src/render/glide';
const site = { lat: 35, lon: -97 }, env = { h0: 4, h20: 7, u: 0, v: 0 }, els = [0.5, 1.5, 3, 5, 8, 12];
const ref = (z: (h: number) => number) => ({ layers: els.map((el) => ({ el })), column: (s: number, _a: number, hs: Float64Array, vs: Float64Array) => els.map((el, i) => { hs[i] = s * Math.tan((el * Math.PI) / 180) + 0.1; vs[i] = z(hs[i]); }).length, at: () => NaN }) as never;
const box = (z: (h: number) => number, known = true) => fallIn(ref(z), {}, env, known, site, 35.4, -97, 15, 20), mid = (f: ReturnType<typeof box>, k: number) => f.data[(10 * 20 + 10) * 4 + k];
test('heavier rain hides more, and follows the published relation', () => { expect(dimming(0)).toBe(0); expect(3.912 / dimming(10)).toBeCloseTo(11.6 * 10 ** -0.63, 1); });
test('rain comes from the lowest beam, water from the whole column', () => {
  const storm = box((h) => (h < 9 ? 50 : -10)), virga = box((h) => (h > 1.5 && h < 9 ? 45 : -10)); expect(mid(storm, 0)).toBeGreaterThan(0); expect(storm.most.vil).toBeGreaterThan(15);
  expect(mid(virga, 0)).toBe(0); expect(virga.most.rain).toBe(0); expect(mid(virga, 3)).toBeGreaterThan(0);
});
test('hail needs very strong echo in the lowest beam too', () => { const hail = box((h) => (h < 11 ? 65 : -10)), aloft = box((h) => (h > 4 && h < 11 ? 65 : 30)); expect(hail.most.hail).toBeGreaterThan(20); expect(aloft.most.hail).toBe(0); expect(mid(hail, 1) / 255 * FALL.hail).toBeGreaterThan(20); });
test('without a sounding the freezing level is unknown', () => { expect(box(() => 30, false).freeze).toBeNull(); expect(box(() => 30).freeze).toBe(4); });
const blob = (nx: number, x0: number, y0: number) => { const d = new Uint8Array(nx * nx * 12 * 2); for (let z = 0; z < 12; z++) for (let y = 0; y < nx; y++) for (let x = 0; x < nx; x++) { const r = Math.hypot((x + 0.5) / nx - x0, ((y + 0.5) / nx - y0) * 1.6); d[(z * nx * nx + y * nx + x) * 2] = Math.max(0, 230 - r * 1400); } return d; };
test('the way a storm moved is found, east and north, also between coarse and fine blocks', () => { const [x, y] = glideOf(blob(104, 0.4, 0.5), 104, blob(128, 0.48, 0.55), 128, 12, 45, 5); expect(x).toBeCloseTo(0.08, 1); expect(Math.abs(x - 0.08)).toBeLessThan(0.02); expect(Math.abs(y - 0.05)).toBeLessThan(0.02); expect(glideOf(blob(104, 0.3, 0.5), 104, new Uint8Array(104 * 104 * 24), 104, 12, 45, 5)).toEqual([0, 0]); });
