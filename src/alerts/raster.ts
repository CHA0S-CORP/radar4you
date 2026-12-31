import { D2R, slantRange } from '../radar/geo';
import { LUT_BINS } from '../radar/level2';
import type { FieldGrid } from '../radar/types';

/** Low-tilt rain on a flat 1 km grid centered on the radar: x runs east, y runs north. */
export interface Raster { t: number; n: number; lat: number; lon: number; z: Float32Array }
/** Farther out the lowest beam is too high above the ground to say what reaches a place. */
export const REACH = 230, SIDE = 2 * REACH + 1;
export type XY = [x: number, y: number];

type Polar = Pick<FieldGrid, 'gates' | 'first' | 'spacing' | 'scale' | 'offset' | 'data' | 'n' | 'el' | 'lut' | 'time' | 'site'>;
/** Mean of three gates by three beams, with empty gates counted as nothing. NaN where the radar did not look. */
export function rasterize(ref: Polar, rho?: Polar | null): Raster {
  const raw = new Float32Array(SIDE * SIDE), out = new Float32Array(SIDE * SIDE), { data, gates, n, lut } = ref, step = Math.max(1, Math.round(0.4 / ref.spacing));
  const reach = new Float32Array(REACH + 2); for (let s = 0; s < reach.length; s++) reach[s] = slantRange(s, ref.el);
  for (let j = 0; j < SIDE; j++) for (let i = 0; i < SIDE; i++) {
    const x = i - REACH, y = j - REACH, s = Math.hypot(x, y), o = j * SIDE + i;
    if (s > REACH || s < 1) { raw[o] = NaN; continue; }
    const f = s | 0, r = reach[f] + (reach[f + 1] - reach[f]) * (s - f), az = (Math.atan2(x, y) / D2R + 360) % 360, b = Math.min(LUT_BINS - 1, (az * (LUT_BINS / 360)) | 0), p = lut[b], g = Math.round((r - ref.first) / ref.spacing);
    if (p < 0) { raw[o] = NaN; continue; }
    const row = Math.round(p) % n; let sum = 0, c = 0;
    for (let k = -1; k <= 1; k++) { const q = g + k * step; if (q < 0 || q >= gates) continue; const v = data[row * gates + q]; sum += v > 1 ? Math.max(0, (v - ref.offset) / ref.scale) : 0; c++; }
    if (!c) { raw[o] = NaN; continue; } // past the end of this scan
    let z = sum / c;
    // Birds, insects, ground clutter and wind farms look unlike rain in the correlation field. Strong echo is kept: hail and debris also score low.
    if (rho && z >= 15 && z < 50) { const q = rho.lut[b], h = Math.round((r - rho.first) / rho.spacing); if (q >= 0 && h >= 0 && h < rho.gates) { const v = rho.data[(Math.round(q) % rho.n) * rho.gates + h]; if (v > 1 && (v - rho.offset) / rho.scale < 0.75) z = 0; } }
    raw[o] = z;
  }
  for (let j = 0; j < SIDE; j++) for (let i = 0; i < SIDE; i++) {
    const o = j * SIDE + i; if (raw[o] !== raw[o]) { out[o] = NaN; continue; }
    let sum = 0, c = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const q = i + a, w = j + b; if (q < 0 || w < 0 || q >= SIDE || w >= SIDE) continue; const v = raw[w * SIDE + q]; if (v === v) { sum += v; c++; } }
    out[o] = sum / c;
  }
  return { t: ref.time, n: SIDE, lat: ref.site.lat, lon: ref.site.lon, z: out };
}
export const read = (r: Raster, x: number, y: number) => { const i = Math.round(x) + REACH, j = Math.round(y) + REACH; return i < 0 || j < 0 || i >= r.n || j >= r.n ? NaN : r.z[j * r.n + i]; };
/** Wind toward or away from the radar, without its sign, so both count as strong. */
export function speeds(g: Polar): Polar {
  const d = new Uint16Array(g.data.length); for (let i = 0; i < d.length; i++) d[i] = g.data[i] > 1 ? 2 + Math.round(Math.abs((g.data[i] - g.offset) / g.scale) * 100) : 0;
  return { ...g, data: d, scale: 100, offset: 2 };
}
