/** What falls out of a storm and how thickly, from measured values, for the Real 3D view. */
import { beamHeight, rangeAz, slantRange, D2R } from './geo';
import { columnStats, type Column, type Sampler } from './derive';
import { rate, RAIN } from './rain';
import type { Env } from './types';

/** Extinction of light in rain, per km, from its rate in mm/h: the usual relation for visibility in rain, V = 11.6 R^-0.63 km (Atlas 1953). */
export const dimming = (mm: number) => (mm > 0 ? 0.337 * Math.pow(mm, 0.63) : 0);
/** Values are stored in bytes. These are what 255 stands for: extinction per km (as a root), hail mm, beam height km, VIL kg/m². Keep in step with ENVELOPE in render/storm.ts. */
export const FALL = { dim: 8, hail: 60, beam: 8, vil: 80 };
export interface Fall { n: number; /** For each place: extinction in rain near the ground, hail size, height of the lowest beam, VIL. */ data: Uint8Array; /** Freezing level above the radar, km. Null when no sounding is known. */ freeze: number | null; /** Large values in the box: rain mm/h, hail mm, VIL kg/m². A dozen places reach them, so no single odd gate can set them. */ most: { rain: number; hail: number; vil: number } }
type Low = Sampler['layers'][number];

/** `kdp` and `rho`: the lowest tilt's, where the radar has dual polarization. */
export function fallIn(ref: Sampler, low: { kdp?: Low; rho?: Low }, env: Env, known: boolean, site: { lat: number; lon: number }, lat: number, lon: number, half: number, n = 104): Fall {
  const data = new Uint8Array(n * n * 4), hs = new Float64Array(40), vs = new Float64Array(40), c = Math.cos(lat * D2R) * 111.195, o: Column = { cref: 0, crefHt: 0, top: 0, vil: 0, mehs: 0, posh: 0 }, all = [new Float32Array(n * n), new Float32Array(n * n), new Float32Array(n * n)], byte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const { s, az } = rangeAz(site.lat, site.lon, lat + (((y + 0.5) / n) * 2 - 1) * half / 111.195, lon + (((x + 0.5) / n) * 2 - 1) * half / c), m = ref.column(s, az, hs, vs, -10), i = (y * n + x) * 4; if (!m) continue;
    // An empty gate counts as no echo here, but the column sums want it left out
    const dbz = vs[0]; for (let k = 0; k < m; k++) if (!(vs[k] > -9)) vs[k] = NaN; columnStats(hs, vs, m, env, o);
    const read = (l?: Low) => (l ? ref.at(l, s, az) : NaN), beam = beamHeight(slantRange(s, ref.layers[0].el), ref.layers[0].el), mm = rate(dbz, read(low.kdp), read(low.rho), beam < env.h0 - RAIN.below);
    // Large hail aloft counts only where the lowest beam still sees very strong echo, so where it is falling
    const hail = o.mehs * Math.max(0, Math.min(1, (dbz - 45) / 10)) || 0;
    data[i] = byte(Math.sqrt(dimming(mm) / FALL.dim)); data[i + 1] = byte(hail / FALL.hail); data[i + 2] = byte(beam / FALL.beam); data[i + 3] = byte(o.vil / FALL.vil);
    all[0][y * n + x] = mm; all[1][y * n + x] = hail; all[2][y * n + x] = o.vil;
  }
  const [rain, hail, vil] = all.map((a) => a.sort()[a.length - 12]); return { n, data, freeze: known ? env.h0 : null, most: { rain, hail, vil } };
}
