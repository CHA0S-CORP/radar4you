import { expect, it } from 'vitest';
import { analyse, type Sounding } from '../src/data/sounding';
import { bunkers, lacking, layers, vad, windAt, withRadarWind, type VadProfile } from '../src/radar/vad';
import { dice, scan, type Air } from './windkit';

const site = { lat: 35.3, lon: -97.3, alt: 390 };
/** Veers with height from southeast to west and strengthens, up to 12 km. Heights above the antenna. */
const wind = (h: number) => { const a = (150 + 110 * (1 - Math.exp(-h / 2))) * (Math.PI / 180), s = 8 + 4.5 * Math.min(h, 9); return { u: -s * Math.sin(a), v: -s * Math.cos(a) }; };
const air: Air = (_a, _o, z) => wind(z - 0.39);
const worst = (p: VadProfile, top = 99) => Math.max(...p.levels.filter((l) => l.h < top).map((l) => { const w = wind(l.h); return Math.hypot(l.u - w.u, l.v - w.v); }));
const exact = (step = 0.01) => Array.from({ length: Math.round(8 / step) + 1 }, (_, i) => ({ h: i * step, ...wind(i * step) }));

it.each<[string, number, number]>([['west', 20, 0], ['east', -20, 0], ['south', 0, 20], ['north', 0, -20]])('gives a wind from the %s the right direction and size', (_n, u, v) => {
  const p = vad(scan({ site, air: () => ({ u, v }) }));
  expect(p.levels.length).toBeGreaterThan(30);
  for (const l of p.levels) { expect(Math.abs(l.u - u)).toBeLessThan(0.25); expect(Math.abs(l.v - v)).toBeLessThan(0.25); expect(l.rms).toBeLessThan(0.5); }
});
it('recovers a turning wind at the right heights, through folding, noise and falling rain', () => {
  const fall: Air = (a, o, z, t) => ({ ...air(a, o, z, t), w: -6 }), p = vad(scan({ site, air: fall, nyq: 14, noise: 2 }));
  expect(p.levels[0].h).toBeLessThan(0.25); expect(p.levels.at(-1)!.h).toBeGreaterThan(11); expect(worst(p)).toBeLessThan(1);
});
it('is not fooled by converging air', () => {
  // 1e-4 per second everywhere: up to 2.5 m/s inward at 50 km
  const p = vad(scan({ site, air: (a, o, z, t) => { const w = air(a, o, z, t); return { u: w.u - 5e-5 * (o - site.lon) * 111195 * Math.cos(site.lat * 0.01745), v: w.v - 5e-5 * (a - site.lat) * 111195 }; }, echo: (az) => az > 100 }));
  expect(p.levels.length).toBeGreaterThan(20); expect(worst(p)).toBeLessThan(1);
});
it('throws out bad sectors', () => {
  const rnd = dice(3), p = vad(scan({ site, air, noise: 1, bend: (v, az) => (az > 40 && az < 75 ? 0 : az > 200 && az < 225 ? v + 18 + rnd() : v) }));
  expect(p.levels.length).toBeGreaterThan(30); expect(worst(p)).toBeLessThan(1); expect(Math.max(...p.levels.map((l) => l.kept))).toBeLessThan(0.95);
});
it('needs enough of the circle', () => {
  const half = vad(scan({ site, air, echo: (az) => az < 170 }));
  expect(half.levels).toEqual([]); expect(half.hodo).toEqual([]); expect(half.srh1).toBeNull(); expect(half.shr1).toBeNull(); expect(half.notes[0]).toMatch(/Too little echo/);
  // Two lobes on opposite sides add up to as much, and pin the wind down well
  const two = scan({ site, air, noise: 1, echo: (az) => az % 180 < 100 }), lobes = vad(two, { wind: wind(4) }), l = lobes.levels[5];
  expect(lobes.levels.length).toBeGreaterThan(30); expect(worst(lobes)).toBeLessThan(1); expect(l.gap).toBeCloseTo(80, -1); expect(l.cover).toBeCloseTo(0.56, 1);
  // With nothing to anchor the folded lobes, few levels are left, but none may be wrong
  const loose = vad(two); expect(loose.levels.length).toBeGreaterThan(0); expect(worst(loose)).toBeLessThan(1);
});
it('drops levels that are only noise', () => { const rnd = dice(5); expect(vad(scan({ site, air, bend: () => rnd() * 40 })).levels).toEqual([]); });
it('computes helicity and shear like a fine profile would', () => {
  const p = vad(scan({ site, air, nyq: 20, noise: 1.5 })), best = exact(), m = bunkers(best)!, want = layers(best, m.right);
  expect(p.motionFrom).toBe('radar'); expect(p.notes).toEqual([]);
  expect(Math.hypot(p.motion!.u - m.right.u, p.motion!.v - m.right.v)).toBeLessThan(0.6);
  expect(p.srh3! / want.srh3!).toBeGreaterThan(0.85); expect(p.srh3! / want.srh3!).toBeLessThan(1.1); expect(p.srh3).toBeGreaterThan(100);
  expect(Math.abs(p.srh1! - want.srh1!)).toBeLessThan(0.25 * want.srh1!); expect(Math.abs(p.shr1! - want.shr1!)).toBeLessThan(2); expect(Math.abs(p.shr3! - want.shr3!)).toBeLessThan(2);
});
it('knows helicity exactly for a quarter circle', () => {
  // Speed 10 around a still storm, turning clockwise through 90 degrees by 3 km: twice the swept area
  const q = Array.from({ length: 301 }, (_, i) => { const a = (i / 300) * (Math.PI / 2); return { h: i / 100, u: 10 * Math.sin(a), v: 10 * Math.cos(a) }; });
  expect(layers(q, { u: 0, v: 0 }).srh3).toBeCloseTo(100 * (Math.PI / 2), 0); expect(layers(q.map((l) => ({ ...l, u: -l.u })), { u: 0, v: 0 }).srh3).toBeCloseTo(-100 * (Math.PI / 2), 0);
});
it('says not available instead of guessing', () => {
  const p = vad(scan({ site, air, echo: (_az, r, el) => { const h = r * Math.sin(el * 0.01745); return h < 1.4 || h > 2.6; } }));
  expect(p.srh1).toBeNull(); expect(p.srh3).toBeNull(); expect(p.shr1).not.toBeNull(); expect(p.shr3).toBeNull(); expect(p.motion).toBeNull();
  expect(p.notes.join(' ')).toMatch(/0–3 km not available: no wind from 1\.\d to 2\.\d km/); expect(windAt(p.levels, 2)).toBeNull(); expect(p.hodo.some((w) => w.h === 2)).toBe(false);
  const f = vad(scan({ site, air, echo: (_az, r, el) => r * Math.sin(el * 0.01745) < 2 }), { fallback: { u: 10, v: 5 } }); expect(f.motionFrom).toBe('fallback'); expect(f.srh1).not.toBeNull(); expect(f.srh3).toBeNull();
  expect(lacking([{ h: 0.5 }, { h: 1 }], 1)).toMatch(/lowest wind is at 0.5/); expect(lacking([], 1)).toBe('no usable wind');
});
it('uses the storm motion the user set', () => { const v = scan({ site, air }), m = { u: 5, v: 5 }, p = vad(v, { motion: m, fallback: { u: 1, v: 1 } }); expect(p.motionFrom).toBe('given'); expect(p.motion).toBe(m); });
it('counts height from the ground it is told', () => { const p = vad(scan({ site, air }), { ground: 0.09 }); for (const l of p.levels.filter((x) => x.h > 0.5)) { const w = wind(l.h - 0.3); expect(Math.hypot(l.u - w.u, l.v - w.v)).toBeLessThan(0.6); } });
it('survives empty and unfinished scans', () => {
  const v = scan({ site, air, els: [0.5, 5] }), blank = scan({ site, air, els: [0.5], echo: () => false });
  expect(vad({ ...v, sweeps: [] }).notes[0]).toMatch(/no finished velocity/); expect(vad({ ...v, sweeps: v.sweeps.map((s) => ({ ...s, complete: false })) }).levels).toEqual([]); expect(vad(blank).levels).toEqual([]);
});
it('plugs into the sounding panel', () => {
  // A balloon profile with the same wind: the storm motion recipe must agree with the one in sounding.ts
  const rows = Array.from({ length: 121 }, (_, i) => i * 0.1).map((h) => { const w = wind(h); return { pres: 960 * Math.exp(-h / 7.8), hght: (h + 0.39) * 1000, tmpc: 25 - 6.5 * h, dwpc: 15 - 7 * h, drct: ((Math.atan2(-w.u, -w.v) * 180) / Math.PI + 360) % 360, sknt: Math.hypot(w.u, w.v) / 0.514444 }; });
  const s = analyse('OUN', 0, rows, 0.39)!, b = bunkers(exact(0.1))!; expect(b.right.u).toBeCloseTo(s.right.u, 1); expect(b.right.v).toBeCloseTo(s.right.v, 1); expect(b.mean.u).toBeCloseTo(s.mean.u, 1);
  expect(layers(exact(0.1), s.right).srh3!).toBeCloseTo(s.srh3, -1);
  const p = vad(scan({ site, air, noise: 1 })), m: Sounding = withRadarWind(s, p);
  expect(m.hodo).toBe(p.hodo); expect(m.cape).toBe(s.cape); expect(m.env).toBe(s.env); expect(m.srh3).toBe(p.srh3); expect(m.note).toMatch(/measured by the radar/);
  for (const w of m.hodo) { const x = s.hodo.find((y) => y.h === w.h); if (x) expect(Math.hypot(x.u - w.u, x.v - w.v)).toBeLessThan(1); }
  expect(m.winds[4].p).toBeLessThan(m.winds[0].p); expect(m.winds[0].p).toBeGreaterThan(900);
  const low = withRadarWind(s, vad(scan({ site, air, echo: (_az, r, el) => r * Math.sin(el * 0.01745) < 2 }))); expect(low.srh3).toBeNaN(); expect(low.srh1).toBeGreaterThan(0); expect(low.right).toBe(s.right);
});
