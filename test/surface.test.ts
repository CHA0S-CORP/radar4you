import { describe, expect, it } from 'vitest';
import { besideRadar, echoIn, startLevel, visible } from '../src/radar/surface';
const block = (n: number, cells: [number, number][]) => { const b = new Uint8Array(n * n * 4 * 2); let i = 0; for (const [dbz, count] of cells) for (let k = 0; k < count; k++) b[2 * i++] = Math.round(((dbz + 10) / 90) * 255); return b; };
describe('3D starting level', () => {
  it('keeps the familiar levels for a storm', () => { const e = echoIn(block(32, [[58, 200], [35, 2000]]), 32); expect(startLevel('shell', e)).toBe(45); expect(startLevel('cloud', e)).toBe(25); expect(startLevel('real', e)).toBe(8); });
  it('goes low enough to show weak rain', () => { for (const dbz of [12, 18, 25, 33]) { const e = echoIn(block(32, [[dbz, 1500]]), 32); expect(e.peak).toBeCloseTo(dbz, 0); expect(visible('shell', 45, e)).toBe(false); expect(visible('shell', startLevel('shell', e), e)).toBe(true); expect(visible('cloud', startLevel('cloud', e), e)).toBe(true); } });
  it('knows when there is nothing, and ignores a few stray cells', () => { expect(echoIn(block(32, []), 32).peak).toBe(-10); expect(echoIn(block(32, [[60, 5]]), 32).peak).toBe(-10); });
  it('counts only what the slice leaves', () => { const b = block(32, [[50, 16 * 32]]); expect(echoIn(b, 32, (_, y) => y > 0.1).peak).toBe(-10); expect(echoIn(b, 32, (_, y) => y < 0).peak).toBeCloseTo(50, 0); });
  it('takes the nearest storm only for a click beside the radar', () => { const site: [number, number] = [35, -97], s = [{ lat: 35.4, lon: -97 }, { lat: 35.6, lon: -97 }]; expect(besideRadar([35.05, -97], site, s)).toEqual([35.4, -97]); expect(besideRadar([35.3, -97.3], site, s)).toEqual([35.3, -97.3]); expect(besideRadar([35, -97], site, [{ lat: 37, lon: -97 }])).toEqual([35, -97]); });
});
