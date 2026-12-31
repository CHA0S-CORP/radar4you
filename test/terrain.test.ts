import { describe, expect, it } from 'vitest';
import { covers, heightAt, lowGround, mercX, mercY, metres, zoomFor } from '../src/render/terrain';
describe('the real ground', () => {
  it('finds map tiles', () => { expect(mercX(0, 1)).toBe(1); expect(mercY(0, 1)).toBeCloseTo(1, 9); expect(Math.floor(mercX(-97.5, 9))).toBe(117); expect(Math.floor(mercY(35.3, 9))).toBe(202); expect(zoomFor(35, 65, 6)).toBeGreaterThan(zoomFor(35, 900, 6)); });
  it('reads heights, with the sea floor as sea level', () => { expect(metres(134, 24, 128)).toBeCloseTo(1560.5, 3); expect(metres(120, 0, 0)).toBe(0); });
  it('puts the floor at the low ground, not at one deep canyon', () => { const n = 64, h = new Float32Array(n * n).fill(1.5); h[32 * n + 32] = 0; expect(lowGround(h, n, 4)).toBe(1.5); });
  it('reads between points', () => { const n = 8, a = Float32Array.from({ length: n * n }, (_, i) => i % n), g = { heights: [a, new Float32Array(n * n)], n: [n, n] }; expect(heightAt(g, 0, 0)).toBeCloseTo(3.5, 5); expect(heightAt(g, 1, 0)).toBeCloseTo(4.5, 5); expect(heightAt(g, 10, 0)).toBe(0); });
  it('is kept while the box stays near', () => { const g = { at: [35, -97] as [number, number], half: 40 }; expect(covers(g, [35.1, -97], 40)).toBe(true); expect(covers(g, [35.5, -97], 40)).toBe(false); expect(covers(g, [35, -97], 90)).toBe(false); });
});
