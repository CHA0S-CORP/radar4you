import { describe, expect, it } from 'vitest';
import { D2R, destination, slantRange } from '../src/radar/geo';
import { azLut } from '../src/radar/level2';
import { cleanRotation, Swath, SWATH_GAP, type Polar, type SwathGrid, type SwathTrack } from '../src/radar/swath';

const SITE = { lat: 35, lon: -97, alt: 300 }, MIN = 60000, T0 = Date.UTC(2023, 3, 19, 23);
type F = (x: number, y: number) => number;
/** A polar grid holding f(x east, y north) in km. */
function paint(f: F, { n = 720, gates = 460, spacing = 1, first = 0.5, scale = 100, offset = 2, el = 0, flat = true, skip = (_: number): boolean => false } = {}): Polar {
  const az = Array.from({ length: n }, (_, i) => ((i + 0.5) * 360) / n).filter((a) => !skip(a)), data = new Uint16Array(az.length * gates);
  az.forEach((a, i) => { for (let k = 0; k < gates; k++) { const r = first + k * spacing, v = f(r * Math.sin(a * D2R), r * Math.cos(a * D2R)); if (v === v && v !== 0) data[i * gates + k] = Math.max(2, Math.round(v * scale + offset)); } });
  return { g: { gates, first, spacing, scale, offset, data }, n: az.length, lut: azLut({ n: az.length, az: Float32Array.from(az) }), el, flat };
}
const stone = (cx: number, cy: number, top = 50, w = 3): F => (x, y) => { const v = top * Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (2 * w * w)); return v > 1 ? v : 0; };
const at = (g: SwathGrid, x: number, y: number) => { const r = Math.hypot(x, y), a = (Math.atan2(x, y) / D2R + 360) % 360, raw = g.data[Math.floor(a * 2) * g.gates + Math.round((r - g.first) / g.spacing)]; return raw < 2 ? 0 : (raw - g.offset) / g.scale; };
const ll = (x: number, y: number) => destination(SITE.lat, SITE.lon, Math.hypot(x, y), Math.atan2(x, y) / D2R);
const line = (pts: [number, number, number][], id = 'A'): SwathTrack => ({ id, pts: pts.map(([t, x, y]) => { const [lat, lon] = ll(x, y); return { t: T0 + t * MIN, lat, lon }; }) });
/** A storm going east at 20 km per 10 minutes, 60 km north of the radar. */
const path = (t: number): [number, number] => [-30 + 2 * t, 60], times = [0, 10, 20, 30];
const hail = (o: { order?: number[]; tracks?: SwathTrack[] } = {}) => { const s = new Swath('MEHS', SITE); for (const t of o.order ?? times) s.add(`v${t}`, T0 + t * MIN, paint(stone(...path(t)))); s.tracks(o.tracks ?? [line(times.map((t) => [t, ...path(t)]))]); return s; };

describe('hail swath', () => {
  it('is a continuous band along the motion, not a row of blobs', () => {
    const g = hail().build()!; expect(g.joined).toBe(3); expect(g.apart).toBe(0);
    for (let x = -30; x <= 30; x++) { expect(at(g, x, 60)).toBeGreaterThan(44); expect(at(g, x, 60)).toBeLessThanOrEqual(50.1); expect(at(g, x, 72)).toBeLessThan(3); }
    expect(at(g, -42, 60)).toBeLessThan(3); expect(at(g, 42, 60)).toBeLessThan(3);
  });
  it('marks what was worked out between scans', () => { const g = hail().build()!, i = (x: number) => Math.floor(((Math.atan2(x, 60) / D2R + 360) % 360) * 2) * g.gates + Math.round(Math.hypot(x, 60) - 0.5); expect(g.est[i(0)]).toBe(1); expect(g.est[i(-10)]).toBe(0); });
  it('leaves separate marks and says so when the motion is unknown', () => { for (const tracks of [[], [line([[0, -30, 60]])]]) { const g = hail({ tracks }).build()!; expect(at(g, 0, 60)).toBeLessThan(3); expect(at(g, -10, 60)).toBeGreaterThan(45); expect(g.joined).toBe(0); expect(g.apart).toBeGreaterThan(0); expect(g.est.some((x) => x > 0)).toBe(false); } });
  it('gives the same answer in any order, with repeats, and after building halfway', () => {
    const want = hail().build()!, s = hail({ order: [20, 0, 30, 0] }); s.build(); s.add('v10', T0 + 10 * MIN, paint(stone(...path(10)))); s.add('v30b', T0 + 30 * MIN + 4000, paint(stone(...path(30)))); s.add('v30', T0 + 30 * MIN, paint(stone(...path(30))));
    const g = s.build()!; expect(g.scans).toBe(4); expect(g.data).toEqual(want.data);
  });
  it('replaces a scan that is measured again, and counts old settings', () => {
    const s = hail(); s.build(); s.add('v0', T0, paint(stone(...path(0), 20)), 'new'); const g = s.build()!; expect(at(g, -30, 60)).toBeLessThan(25); expect(g.stale).toBe(3); expect(s.ids.get('v0')).toBe('new');
  });
  it('forgets scans that left the loop', () => { const s = hail(); s.build(); s.retain((id) => id !== 'v0'); const g = s.build()!; expect(g.scans).toBe(3); expect(at(g, -30, 60)).toBe(0); s.retain(() => false); expect(s.build()).toBeNull(); });
  it('does not bridge a long gap', () => { const s = hail({ order: [0, 30] }), g = s.build()!; expect(30 * MIN).toBeGreaterThan(SWATH_GAP); expect(g.gaps).toEqual([{ from: T0, to: T0 + 30 * MIN }]); expect(at(g, 0, 60)).toBe(0); });
  it('keeps two storms apart, each with its own motion', () => {
    const s = new Swath('MEHS', SITE), a = (t: number): [number, number] => [-60 + 2 * t, 60], b = (t: number): [number, number] => [60, -60 + 1.5 * t];
    for (const t of [0, 10]) { const p = stone(...a(t)), q = stone(...b(t), 30); s.add(`${t}`, T0 + t * MIN, paint((x, y) => Math.max(p(x, y), q(x, y)))); }
    s.tracks([line([[0, ...a(0)], [10, ...a(10)]]), line([[0, ...b(0)], [10, ...b(10)]], 'B')]); const g = s.build()!; expect(g.joined).toBe(2); expect(at(g, -50, 60)).toBeGreaterThan(44); expect(at(g, 60, -52)).toBeGreaterThan(26);
  });
  it('corrects a storm centre that wandered', () => { const g = hail({ tracks: [line([[0, -30, 60], [10, -7, 62], [20, 7, 58], [30, 30, 60]])] }).build()!; for (let x = -28; x <= 28; x += 2) expect(at(g, x, 60)).toBeGreaterThan(40); });
  it('does not invent hail along a jump that no storm could make', () => { const s = hail({ order: [0, 10], tracks: [line([[0, -30, 60], [10, 60, 60]])] }); expect(s.build()!.joined).toBe(0); });
  it('works across north and right over the radar', () => { const s = new Swath('MEHS', SITE); for (const t of [0, 5]) s.add(`${t}`, T0 + t * MIN, paint(stone(0, -6 + 2.4 * t))); s.tracks([line([[0, 0, -6], [5, 0, 6]])]); const g = s.build()!; for (let y = -6; y <= 6; y++) if (Math.abs(y) > 1) expect(at(g, 0.3, y)).toBeGreaterThan(38); });
  it('copes with a changed number of radials and with missing ones', () => {
    const s = new Swath('MEHS', SITE); s.add('a', T0, paint(stone(-10, 60), { n: 360 })); s.add('b', T0 + 5 * MIN, paint(stone(0, 60), { n: 717, skip: (a) => a > 90 && a < 200 })); s.tracks([line([[0, -10, 60], [5, 0, 60]])]);
    const g = s.build()!; expect(g.n).toBe(720); for (let x = -10; x <= 0; x++) expect(at(g, x, 60)).toBeGreaterThan(42);
  });
  it('is empty before anything arrives, and drawable when nothing was found', () => { const s = new Swath('MEHS', SITE); expect(s.build()).toBeNull(); s.add('x', NaN, paint(() => 0)); expect(s.build()).toBeNull(); s.add('x', T0, paint(() => 0)); expect(s.build()!.data.some((v) => v > 0)).toBe(false); });
});

const ROT = { n: 720, gates: 600, spacing: 0.25, first: 2, scale: 1000, offset: 30000, el: 0.5, flat: false }, DBZ = { n: 720, gates: 600, spacing: 0.25, first: 2, scale: 2, offset: 66, el: 0.5, flat: false };
const blob = (cx: number, cy: number, top: number, w: number): F => (x, y) => { const v = top * Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (2 * w * w)); return Math.abs(v) > 0.05 ? v : NaN; };
const kept = (rot: F, ref: F) => { const r = paint(rot, ROT), g = cleanRotation(r, paint(ref, DBZ)); return Array.from(g.data).filter((v) => v > 1).length; };
describe('rotation filter', () => {
  const storm: F = (x, y) => (Math.hypot(x - 20, y - 50) < 12 ? 50 : NaN);
  it('keeps a mesocyclone in a storm at full strength', () => { const r = paint(blob(20, 50, 2, 1.5), ROT), g = cleanRotation(r, paint(storm, DBZ)), top = (d: ArrayLike<number>) => { let m = 0; for (let i = 0; i < d.length; i++) m = Math.max(m, d[i]); return m; };
    expect(top(g.data)).toBe(top(r.g.data)); });
  it('drops shear without echo, far from storms, or by the radar', () => {
    expect(kept(blob(20, 50, 2, 1.5), () => NaN)).toBe(0); expect(kept(blob(20, 50, 2, 1.5), () => 25)).toBe(0); expect(kept(blob(-60, 20, 2, 1.5), storm)).toBe(0); expect(kept(blob(3, 4, 2, 0.8), () => 50)).toBe(0);
  });
  it('drops specks, anticyclonic shear and the two-sided mark of bad unfolding', () => {
    expect(kept(blob(20, 50, 2, 0.25), storm)).toBe(0); expect(kept(blob(20, 50, -2, 1.5), storm)).toBe(0);
    const bad: F = (x, y) => { const a = blob(18.5, 50, 2, 0.7)(x, y), b = blob(20.5, 50, -2, 0.7)(x, y); return (a || 0) + (b || 0) || NaN; }; expect(kept(bad, storm)).toBe(0);
  });
  it('drops a thin streak that points at the radar', () => expect(kept((x, y) => (Math.abs(x) < 0.7 && y > 30 && y < 70 ? 2 : NaN), () => 50)).toBe(0));
  it('survives a scan with a missing sector and other gate sizes', () => { const r = paint(blob(20, 50, 2, 1.5), { ...ROT, n: 360, skip: (a) => a > 100 && a < 160 }), g = cleanRotation(r, paint(storm, { ...DBZ, n: 360, gates: 150, spacing: 1 })); expect(g.data.some((v) => v > 1)).toBe(true); });
});
it('joins rotation from repeated low scans and places it by ground distance', () => {
  const s = new Swath('ROT', SITE), p = (t: number): [number, number] => [20 + 1.2 * t, 80];
  for (const t of [0, 1.7, 5]) s.add(`v|${t}`, T0 + t * MIN, paint(blob(...p(t), 2, 1.5), { ...ROT, el: 0.5 })); s.tracks([line([[0, ...p(0)], [5, ...p(5)]])]);
  const g = s.build()!; expect(g.joined).toBe(2); for (let x = 20; x <= 26; x += 0.5) expect(at(g, x * (81 / 82), 80 * (81 / 82) * 1.012)).toBeGreaterThan(1.5); expect(slantRange(80, 0.5)).toBeGreaterThan(80);
});
