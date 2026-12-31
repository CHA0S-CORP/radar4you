import { expect, test } from 'vitest';
import { betterRadar, nearestRadar } from '../src/radar/nearest';
test('nearest radar', () => { expect(nearestRadar([35.33, -97.4]).id).toBe('KTLX'); expect(nearestRadar([41.6, -93.6]).id).toBe('KDMX'); });
test('switching needs a clear gain once under way', () => {
  expect(betterRadar([41.6, -93.6], 'KTLX', true)).toBe('KDMX'); expect(betterRadar([41.6, -93.6], 'KDMX', true)).toBeNull();
  const a = [35.33, -97.28], b = [36.74, -98.13], mid: [number, number] = [a[0] + (b[0] - a[0]) * 0.53, a[1] + (b[1] - a[1]) * 0.53];
  expect(betterRadar(mid, 'KTLX', true)).toBe('KVNX'); expect(betterRadar(mid, 'KTLX', false)).toBeNull();
});
test('far from every radar nothing changes', () => expect(betterRadar([51.5, -0.1], 'KTLX', true)).toBeNull());
