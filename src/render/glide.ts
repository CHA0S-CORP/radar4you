/** How the echo moved between two scans of the same box, so the 3D view can carry it along instead of jumping. */
import { shiftOf } from '../radar/rain';

/** Fastest storm that is still followed, km per minute (about 110 km/h). */
const FAST = 1.9, W = 52;
/** Strongest echo above each patch of ground, north at the top. */
function plan(d: Uint8Array, nx: number, nz: number): Float32Array {
  const o = new Float32Array(W * W);
  for (let z = 1; z < nz; z += 3) for (let y = 0; y < nx; y += 2) { const r = W - 1 - Math.floor((y / nx) * W); for (let x = 0; x < nx; x += 2) { const v = d[(z * nx * nx + y * nx + x) * 2], i = r * W + Math.floor((x / nx) * W); if (v > 85 && v - 85 > o[i]) o[i] = v - 85; } }
  return o;
}
/** Movement from `a` to `b` as a share of the box width, east and north. Zero when the scans do not clearly match that way. */
export function glideOf(a: Uint8Array, na: number, b: Uint8Array, nb: number, nz: number, half: number, minutes: number): [number, number] {
  const cell = (2 * half) / W, max = Math.min(half * 0.6, Math.max(cell * 2, FAST * Math.abs(minutes))), [x, y] = shiftOf(plan(a, na, nz), plan(b, nb, nz), W, cell, Math.min(max, cell * 12)); return [x / (2 * half), y / (2 * half)];
}
