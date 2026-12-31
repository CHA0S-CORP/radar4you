import { expect, it } from 'vitest';
import { rainAt, toXY } from '../src/alerts/eta';
import { rasterize, read, REACH, SIDE, type Raster } from '../src/alerts/raster';
import { crossing, lightningAt, pass } from '../src/alerts/storms';
import { bundle, decide, hushed, type Memory } from '../src/alerts/decide';
import { outlook, type Outlook, type Place } from '../src/alerts/outlook';
import { span } from '../src/alerts/words';
import { azLut } from '../src/radar/level2';
import type { Hazard } from '../src/data/hazards';

const T = Date.UTC(2024, 4, 1, 20), MIN = 60000, home: Place = { key: 'h', name: 'Home', at: [35, -97], me: false };
/** A round storm of radius r km, moving at u, v m/s from x0, y0 at time T. */
const scan = (min: number, x0: number, y0: number, u: number, v: number, r = 10, top = 52): Raster => {
  const z = new Float32Array(SIDE * SIDE), cx = x0 + u * min * 0.06, cy = y0 + v * min * 0.06;
  for (let j = 0; j < SIDE; j++) for (let i = 0; i < SIDE; i++) { const x = i - REACH, y = j - REACH, s = Math.hypot(x, y); z[j * SIDE + i] = s > REACH ? NaN : Math.max(0, top - (22 * Math.hypot(x - cx, y - cy)) / r); }
  return { t: T + min * MIN, n: SIDE, lat: 35, lon: -97, z };
};
const loop = (x0: number, y0: number, u: number, v: number, r?: number) => [-12, -6, 0].map((m) => scan(m, x0, y0, u, v, r));

it('times rain from the measured motion and allows for the age of the scan', () => {
  // The edge is 30 km away at 15 m/s: 33 minutes
  const a = rainAt(loop(-40, 0, 15, 0), [0, 0], T); expect(a.state).toBe('coming'); expect(Math.abs(a.eta![1] - 33)).toBeLessThan(5); expect(a.eta![0]).toBeLessThan(33); expect(a.eta![2]).toBeGreaterThan(33); expect(a.end!.to).toBeGreaterThan(a.eta![1]);
  const b = rainAt(loop(-40, 0, 15, 0), [0, 0], T + 8 * MIN); expect(a.eta![1] - b.eta![1]).toBeGreaterThan(6); expect(a.eta![1] - b.eta![1]).toBeLessThan(10);
});
it('says nothing is headed here when the storm moves away or passes well to the side', () => {
  expect(rainAt(loop(-40, 0, -15, 0), [0, 0], T).state).toBe('none'); expect(rainAt(loop(-40, 45, 15, 0), [0, 0], T).state).toBe('none');
});
it('knows when it is raining, and roughly when it stops', () => { const r = rainAt(loop(0, 0, 15, 0), [0, 0], T); expect(r.state).toBe('raining'); expect(r.end!.from).toBeLessThan(15); expect(r.end!.to).toBeGreaterThan(8); });
it('gives no time from old scans, too few scans, or outside the radar', () => {
  expect(rainAt(loop(-40, 0, 15, 0), [0, 0], T + 20 * MIN)).toMatchObject({ state: 'unsure', why: 'old' }); expect(rainAt([scan(0, -40, 0, 15, 0)], [0, 0], T)).toMatchObject({ state: 'unsure', why: 'few' });
  expect(rainAt(loop(-40, 0, 15, 0), [250, 0], T).state).toBe('unsure'); expect(rainAt([], [0, 0], T).state).toBe('unsure');
});
it('gives no time for a storm that is fading away', () => { const r = [scan(-12, -40, 0, 15, 0, 16), scan(-6, -40, 0, 15, 0, 11), scan(0, -40, 0, 15, 0, 6)]; expect(rainAt(r, [0, 0], T)).toMatchObject({ state: 'unsure', why: 'fading' }); });
it('makes a flat picture of a sweep and does not read past its range', () => {
  const n = 360, az = Float32Array.from({ length: n }, (_, i) => i + 0.5), gates = 400, data = new Uint8Array(n * gates); for (let i = 80; i < 100; i++) for (let g = 0; g < gates; g++) data[i * gates + g] = 130;
  const r = rasterize({ gates, first: 0, spacing: 0.25, scale: 2, offset: 66, data, n, el: 0.5, lut: azLut({ az, n }), time: T, site: { lat: 35, lon: -97, alt: 0 } });
  expect(read(r, 50, 0)).toBeCloseTo(32, 0); expect(read(r, -50, 0)).toBe(0); expect(read(r, 150, 0)).toBeNaN();
});
it('follows a storm past a place', () => {
  const s = { id: 'A', at: [-30, 0] as [number, number], uv: { u: 15, v: 0 }, t: T, seen: 4 };
  const over = pass(s, 5, [0, 1], T); expect(over.how).toBe('over'); expect(over.eta![1]).toBeCloseTo(27.9, 0); expect(pass(s, 5, [0, 1], T + 10 * MIN).eta![1]).toBeCloseTo(17.9, 0);
  expect(pass(s, 5, [0, 12], T).how).toBe('near'); expect(pass(s, 5, [0, 60], T).how).toBe('miss'); expect(pass(s, 5, [-60, 0], T).how).toBe('miss'); expect(pass({ ...s, seen: 2 }, 5, [0, 0], T).how).toBe('unsure'); expect(pass(s, 5, [-28, 0], T).how).toBe('here');
});
it('follows hail along the same path', () => { const h = crossing(scan(0, -30, 0, 15, 0, 6, 45), [0, 0], { u: 15, v: 0, sigma: 2 }, T, 25)!; expect(h.p).toBeGreaterThan(0.4); expect(h.eta[1]).toBeGreaterThan(22); expect(h.eta[1]).toBeLessThan(34); expect(crossing(scan(0, 30, 0, 15, 0, 6, 45), [0, 0], { u: 15, v: 0, sigma: 2 }, T, 25)).toBeNull(); });
it('measures lightning distance and trend', () => { const z = [...Array(10)].flatMap((_, i) => [{ d: 40 + i, t: T - 8 * MIN }, { d: 25 + i, t: T - 2 * MIN }]); expect(lightningAt(z, T)).toMatchObject({ close: 0, trend: 'closer', nearest: 25, last: null }); expect(lightningAt([{ d: 5, t: T - MIN }], T).close).toBe(1); });
it('never shows a range narrower than it can stand behind', () => { expect(span([14, 18, 23])).toBe('in 10 to 25 min'); expect(span([1, 3, 7])).toBe('within 7 min'); expect(span([15, 15, 15])).toBe('in 15 to 20 min'); });

const warn = (o: Partial<Hazard> = {}): Hazard => ({ id: 'KOUN.TO.W.0001', kind: 'tornado', title: 'Tornado Warning', office: 'NWS Norman OK', begins: T - MIN, ends: T + 40 * MIN, tags: ['Tornado radar indicated'], text: '', emergency: false, rings: [[[-98, 34], [-96, 34], [-96, 36], [-98, 36], [-98, 34]]], ...o });
const run = (steps: [number, Partial<Outlook>][]) => { let mem: Memory = {}; return steps.map(([m, o]) => { const d = decide([{ place: home, t: T + m * MIN, scan: T + m * MIN, spins: [], passes: [], light: null, warnings: [], sure: true, ...o }], mem, T + m * MIN, true); mem = d.memory; return d.notices; }); };
const coming = (eta: number, p = 1) => ({ rain: { state: 'coming' as const, p, eta: [eta - 5, eta, eta + 5] as [number, number, number], peak: 45, mm: 4, growth: 1, age: 2 } }), dry = { rain: { state: 'none' as const, p: 0, peak: 0, mm: 0, growth: 1, age: 2 } };
it('tells an official warning once, then only when it gets worse or stops', () => {
  const w = warn(), worse = warn({ emergency: true }), [a, b, c, d, e, f] = run([[0, { warnings: [w] }], [1, { warnings: [w] }], [2, { warnings: [worse] }], [3, { warnings: [worse] }], [4, { warnings: [] }], [5, { warnings: [] }]]);
  expect(a).toMatchObject([{ kind: 'warning', official: true, always: true, level: 3, link: { hazard: w.id } }]); expect(a[0].from).toBe('National Weather Service Norman OK'); expect(b).toEqual([]); expect(c).toMatchObject([{ kind: 'change', level: 3 }]); expect(c[0].title).toContain('EMERGENCY'); expect(d).toEqual([]); expect(e).toMatchObject([{ kind: 'change', level: 0 }]); expect(f).toEqual([]);
});
it('concludes nothing from a missing warning list', () => { const [, b, c] = run([[0, { warnings: [warn()] }], [1, { warnings: [], sure: false }], [2, { warnings: [warn()] }]]); expect(b).toEqual([]); expect(c).toEqual([]); });
it('checks warnings for a place radar cannot see, by its outline', () => {
  const o = outlook(home, T, null, 'No radar.', null, [warn(), warn({ id: 'far', rings: [[[-90, 34], [-89, 34], [-89, 36], [-90, 34]]] })], true); expect(o.blind).toBe('No radar.'); expect(o.warnings.map((h) => h.id)).toEqual(['KOUN.TO.W.0001']); expect(decide([o], {}, T, true).notices).toHaveLength(1);
  expect(outlook(home, T, null, '', null, [warn()], false).warnings).toEqual([]);
});
it('announces rain once, needs a second scan when unsure, and does not nag through gaps', () => {
  expect(run([[0, coming(25)], [5, coming(20)], [10, coming(15)], [16, dry], [20, coming(20)]]).map((n) => n.length)).toEqual([1, 0, 0, 0, 0]);
  expect(run([[0, coming(25, 0.7)], [0.2, { ...coming(25, 0.7), scan: T }], [5, coming(20, 0.7)]]).map((n) => n.length)).toEqual([0, 0, 1]); expect(run([[0, coming(50)]])[0]).toEqual([]);
});
it('joins estimates about one storm, says what they are, and keeps official ones apart', () => {
  const [ns] = run([[0, { ...coming(20), hail: { p: 0.9, eta: [12, 18, 24], peak: 38, here: false }, warnings: [warn()] }]]), b = bundle(ns); expect(b).toHaveLength(2); expect(b[0].official).toBe(true); expect(b[1].official).toBe(false); expect(b[1].title).toMatch(/^Hail possible/); expect(b[1].lines.join(' ')).toContain('Also: rain reaching Home');
  for (const n of b) expect(`${n.title} ${n.lines.join(' ')}`).not.toMatch(/no danger|safe\b|—/i);
});
it('waits 30 quiet minutes after the last close flash', () => {
  const l = (close: number, last: number) => ({ light: { close, about: close, nearest: close ? 5 : null, trend: 'steady' as const, last: T + last * MIN } }), r = run([[0, l(3, 0)], [5, l(2, 5)], [20, l(0, 5)], [34, l(0, 5)], [36, l(0, 5)], [40, l(0, 5)]]).map((n) => n.map((x) => x.kind).join()); expect(r).toEqual(['lightning', '', '', '', 'quiet', '']);
});
it('keeps quiet at night except for official tornado warnings', () => {
  const q = { on: true, from: '22:00', to: '07:00' }, at = (h: number) => new Date(2024, 4, 1, h, 30); expect(hushed({ official: false }, q, at(23))).toBe(true); expect(hushed({ official: false, always: true }, q, at(3))).toBe(true); expect(hushed({ official: true, always: true }, q, at(3))).toBe(false); expect(hushed({ official: true }, q, at(3))).toBe(true); expect(hushed({ official: false }, q, at(12))).toBe(false); expect(hushed({ official: false }, { ...q, on: false }, at(3))).toBe(false);
});
it('puts a place where it belongs on the flat grid', () => { const [x, y] = toXY({ lat: 35, lon: -97 }, 36, -97); expect(x).toBeCloseTo(0, 5); expect(y).toBeCloseTo(111.2, 0); });
