import { expect, test } from 'vitest';
import { fillCone } from '../src/radar/cone';
const N = 60, Z = 24, HALF = 60, TOP = 18, at = (x: number, y: number, z: number) => (z * N * N + y * N + x) * 2;
/** Echo everywhere except above the highest beam of a radar in the middle, and in a real hole beside it. */
function scan(hole: (x: number, y: number) => boolean) { const b = new Uint8Array(N * N * Z * 2), t = Math.tan((20 * Math.PI) / 180); for (let z = 0; z < Z; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const d = Math.hypot((x + 0.5) * 2 - HALF, (y + 0.5) * 2 - HALF), h = ((z + 0.5) * TOP) / Z; if (h < d * t && !hole(x, y)) b[at(x, y, z)] = 120; } return b; }
test('fills the funnel over the radar and leaves a real hole and all measured echo alone', () => {
  const hole = (x: number, y: number) => Math.hypot(x - 52, y - 30) < 3, b = scan(hole), was = b.slice(); expect(b[at(30, 30, 15)]).toBe(0); expect(fillCone(b, N, Z, HALF, TOP, 0, 0, 19.5)).toBeGreaterThan(1000);
  expect(b[at(30, 30, 15)]).toBeGreaterThan(110); expect(b[at(52, 30, 8)]).toBe(0); for (let i = 0; i < b.length; i += 2) if (was[i]) expect(b[i] === was[i]).toBe(true);
});
test('makes no cloud where there is none around, and nothing when the radar is far away', () => { expect(fillCone(new Uint8Array(N * N * Z * 2), N, Z, HALF, TOP, 0, 0, 19.5)).toBe(0); const b = scan(() => false); expect(fillCone(b, N, Z, HALF, TOP, 300, 0, 19.5)).toBe(0); });
