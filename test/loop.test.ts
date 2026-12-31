import { expect, it } from 'vitest';
import { Loops, type Source } from '../src/radar/loop';
import type { RainGrid } from '../src/radar/rain';
import type { SwathGrid } from '../src/radar/swath';
import type { Grid, Sweep, Volume } from '../src/radar/types';

const SITE = { lat: 35, lon: -97, alt: 300 }, MIN = 60000, T0 = Date.UTC(2023, 3, 19, 23), ids = ['v0', 'v5', 'v10'];
const full = (raw: number, scale: number, offset: number, gates = 460, n = 360): Grid => ({ gates, first: 0.5, spacing: 1, scale, offset, data: new Uint16Array(n * gates).fill(raw) });
/** A volume that scans the lowest tilt twice, two minutes apart. */
const volume = (t: number, passes = 2): Volume => ({ id: `v${t}`, vcp: 212, time: T0 + t * MIN, site: SITE, sweeps: [0, 9, 1].slice(0, passes > 1 ? 3 : 1).map((k, index): Sweep => ({ index, el: k === 9 ? 5 : 0.5, n: 360, time: T0 + t * MIN + index * MIN, end: T0 + t * MIN + index * MIN, nyq: 25, complete: true, az: Float32Array.from({ length: 360 }, (_, i) => i + 0.5), grids: { REF: full(146, 2, 66), VEL: full(129, 2, 129) } })) });
let made = 0;
const src = (t: number, o: Partial<Source> = {}): Source => ({ v: volume(t), partial: false, tag: 'a', h0: 4, grid: () => full(30000, 1000, 30000), mehs: () => { made++; const g = full(0, 100, 2, 460, 720); g.data[40 * 460 + 60] = 3002; return g; }, ...o });

it('does nothing until a product is asked for', () => { made = 0; const l = new Loops(); l.soak(src(0)); expect(made).toBe(0); expect(l.bytes).toBe(0); expect(l.build('HSWATH', SITE, ids, 'a')).toBeNull(); });
it('keeps what it took from volumes that are gone, once each, and says which scans are lacking', () => {
  made = 0; const l = new Loops(); l.wanted.add('HSWATH'); l.wanted.add('RAIN'); l.wanted.add('RSWATH'); for (const t of [5, 0, 5]) l.soak(src(t)); expect(made).toBe(2); l.soak(src(10, { partial: true }));
  expect(l.lacking('HSWATH', SITE, ids, 'a')).toEqual(['v10']); expect(l.lacking('RAIN', SITE, ids, 'a')).toEqual([]);
  const h = l.build('HSWATH', SITE, ids, 'a') as SwathGrid, r = l.build('RAIN', SITE, ids, 'a') as RainGrid; expect(h.scans).toBe(2); expect(h.data[40 * 460 + 60]).toBe(3002); expect(r.scans).toBe(6); expect(r.minutes).toBeCloseTo(12); expect((l.build('RSWATH', SITE, ids, 'a') as SwathGrid).scans).toBe(6);
});
it('hands out copies', () => { const l = new Loops(); l.wanted.add('HSWATH'); l.soak(src(0)); l.build('HSWATH', SITE, ids, 'a')!.data.fill(0); const g = l.build('HSWATH', SITE, ids, 'a')!; expect(g.data[40 * 460 + 60]).toBe(3002); expect(g.lut.length).toBe(7200); });
it('asks again after the sounding changes, and drops scans for good', () => {
  const l = new Loops(); l.wanted.add('HSWATH'); l.soak(src(0)); l.soak(src(5)); expect(l.lacking('HSWATH', SITE, ['v0', 'v5'], 'b')).toEqual(['v0', 'v5']); expect((l.build('HSWATH', SITE, ids, 'b') as SwathGrid).stale).toBe(2);
  l.soak(src(5, { tag: 'b' })); expect((l.build('HSWATH', SITE, ids, 'b') as SwathGrid).stale).toBe(1); l.drop(['v0', 'v5']); expect(l.build('HSWATH', SITE, ids, 'b')).toBeNull();
});
it('leaves unfinished sweeps for later', () => { const l = new Loops(), s = src(0, { partial: true }); l.wanted.add('RAIN'); for (const x of s.v.sweeps) x.complete = false; l.soak(s); expect(l.lacking('RAIN', SITE, ['v0'], 'a')).toEqual(['v0']); l.soak({ ...s, v: { ...s.v, sweeps: [] } }); });
it('measures rain again when the freezing level turns out to be another one', () => {
  const total = (h: number[]) => { const l = new Loops(); l.wanted.add('RAIN'); for (const h0 of h) for (const t of [0, 5]) l.soak(src(t, { h0 })); return (l.build('RAIN', SITE, ids, 'a') as RainGrid); };
  const late = total([4, 0.3]), right = total([0.3]), wrong = total([4]); expect(late.sure).toBe(right.sure); expect(late.sure).not.toBe(wrong.sure); expect(Buffer.compare(Buffer.from(late.data.buffer), Buffer.from(right.data.buffer))).toBe(0);
});
