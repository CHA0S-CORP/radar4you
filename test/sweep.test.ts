import { expect, test } from 'vitest';
import { swept } from '../src/radar/level2';
const beams = (n: number, step: number, from = 200) => Array.from({ length: n }, (_, i) => (from + i * step) % 360);
test('half a high-detail sweep is not a full circle', () => { expect(swept(beams(360, 0.5))).toBeCloseTo(180); expect(swept(beams(600, 0.5))).toBeCloseTo(300); });
test('full circles count at either detail, in either direction', () => { expect(swept(beams(720, 0.5))).toBeGreaterThan(355); expect(swept(beams(360, 1))).toBeGreaterThan(355); expect(swept(beams(360, 1).reverse())).toBeGreaterThan(355); });
