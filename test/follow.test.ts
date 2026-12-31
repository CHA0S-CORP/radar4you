import { describe, expect, it } from 'vitest';
import { offset, shifted, stormAt, stormIn } from '../src/follow';
import { UP_SIZE, updraftsIn, updraftVertices } from '../src/render/updraft';
import type { Signature } from '../src/radar/signatures';
const M = 60000, at = (t: number, lat: number, lon: number, u = 0, v = 0) => ({ t: t * M, c: { lat, lon, u, v } });
describe('a box that follows a storm', () => {
  const track = [at(0, 35, -97), at(5, 35.05, -96.9), at(10, 35.1, -96.8, 15, 10)];
  it('is where the storm was seen, and between two scans in between', () => { expect(stormAt(track, 5 * M)).toEqual([35.05, -96.9]); const m = stormAt(track, 7.5 * M)!; expect(m[0]).toBeCloseTo(35.075, 6); expect(m[1]).toBeCloseTo(-96.85, 6); });
  it('goes on along the path for a while, then gives up', () => { const p = stormAt(track, 20 * M)!, [e, n] = offset([35.1, -96.8], p); expect(e).toBeCloseTo(9, 1); expect(n).toBeCloseTo(6, 1); expect(stormAt(track, 26 * M)).toBeNull(); expect(stormAt([], 0)).toBeNull(); });
  it('does not bridge a long gap', () => { expect(stormAt([at(0, 35, -97), at(60, 36, -96)], 30 * M)).toBeNull(); });
  it('undoes its own offset', () => { const a: [number, number] = [35, -97], b = shifted(a, [12, -7]), [e, n] = offset(a, b); expect(e).toBeCloseTo(12, 6); expect(n).toBeCloseTo(-7, 6); });
  it('takes the selected storm if it is inside, else the strongest one inside', () => { const c = [{ id: 'A', lat: 35, lon: -97, vil: 20 }, { id: 'B', lat: 35.1, lon: -97, vil: 60 }, { id: 'C', lat: 37, lon: -97, vil: 80 }]; expect(stormIn(c, [35, -97], 25, null)?.id).toBe('B'); expect(stormIn(c, [35, -97], 25, 'A')?.id).toBe('A'); expect(stormIn(c, [35, -97], 25, 'C')?.id).toBe('B'); expect(stormIn(c, [30, -90], 25, null)).toBeNull(); });
});
describe('likely updrafts', () => {
  const hit = (kind: Signature['kind'], lat: number, top: number, strength = 0.7) => ({ kind, lat, lon: -97, cell: 0, strength, t: 0, m: { top } }) as Signature;
  it('come only from vaults and ZDR columns, and two signs close together are one', () => {
    const u = updraftsIn([hit('BWER', 35, 9), hit('ZDR_COLUMN', 35.03, 11), hit('TBSS', 35.1, 9), hit('ZDR_ARC', 35, 2), hit('BWER', 36, 9)], [35, -97], 25, 18); expect(u).toHaveLength(1); expect(u[0]).toMatchObject({ x: 0, y: 0, to: 11, by: ['BWER', 'ZDR_COLUMN'] }); expect(updraftsIn([], [35, -97], 25, 18)).toEqual([]);
  });
  it('are drawn between the cloud base and their top', () => { const v = updraftVertices([{ x: 0, y: 0, from: 1.2, to: 9, by: ['BWER'] }], 25, 18); expect(v.length % (UP_SIZE * 6)).toBe(0); let lo = 1, hi = 0; for (let i = 0; i < v.length; i += UP_SIZE) { lo = Math.min(lo, v[i + 2]); hi = Math.max(hi, v[i + 5]); } expect(lo).toBeCloseTo(1.2 / 18, 5); expect(hi).toBeCloseTo(0.5, 5); });
});
