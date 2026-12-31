import { rangeAz } from './geo';
/** Where the 3D view should start, and whether anything can be seen at all. Works on the block's own scale: a byte is -10..80 dBZ. */
export type Level3D = 'shell' | 'cloud' | 'real';
/** Echo in the box in dBZ: `peak` is the strongest value that fills more than a few cells, `strong` the level only the strongest 2% of the echo passes. */
export interface Echo { peak: number; strong: number }
const BASE = -10, STEP = 90 / 255, NONE: Echo = { peak: BASE, strong: BASE }, FEW = 12;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** `keep` leaves out what the slice has cut away; x and y are -1..1 across the box. */
export function echoIn(block: Uint8Array, nx: number, keep?: (x: number, y: number) => boolean): Echo {
  const n = new Uint32Array(256), layer = nx * nx * 2;
  for (let y = 0; y < nx; y++) for (let x = 0; x < nx; x++) {
    if (keep && !keep(((x + 0.5) / nx) * 2 - 1, ((y + 0.5) / nx) * 2 - 1)) continue;
    for (let i = (y * nx + x) * 2; i < block.length; i += layer) n[block[i]]++;
  }
  const from = Math.ceil((5 - BASE) / STEP); let all = 0, up = 0, peak = 0, strong = 0;
  for (let b = 255; b > 0; b--) { all += b >= from ? n[b] : 0; up += n[b]; if (!peak && up > FEW) peak = b; }
  if (!peak) return NONE;
  up = 0; for (let b = 255; b >= from && !strong; b--) { up += n[b]; if (up > all * 0.02) strong = b; }
  return { peak: BASE + peak * STEP, strong: BASE + (strong || peak) * STEP };
}
/** A first setting that shows the storm: the familiar one when there is a storm, lower when there is only weak rain. */
export function startLevel(m: Level3D, e: Echo): number {
  const s = Math.min(e.strong, e.peak);
  return Math.round(m === 'shell' ? clamp(Math.min(s - 6, e.peak - 3), 5, 45) : m === 'cloud' ? clamp(s - 22, 5, 25) : clamp(s - 24, 0, 8));
}
/** How far above its limit the Real cloud becomes solid: the usual 38 dBZ for a storm, less for weak rain so it still reads as cloud. */
export const cloudSpan = (e: Echo, level: number) => { const s = Math.min(e.strong, e.peak); return Math.round(clamp((s - level) * (0.7 + 0.3 * clamp((s - 30) / 12, 0, 1)), 12, 38)); };
/** The Real cloud thins out near its limit, so it needs echo well above it. */
export const visible = (m: Level3D, level: number, e: Echo) => e.peak > level + (m === 'real' ? 6 : m === 'cloud' ? 2 : 0.5);

/** A click within 25 km of the radar lands in the cone it cannot see. If a storm lies within 80 km of the click, take the nearest one instead. */
export function besideRadar(at: [number, number], site: [number, number], storms: { lat: number; lon: number }[]): [number, number] {
  if (rangeAz(...site, ...at).s > 25) return at; let best = at, d = 80;
  for (const c of storms) { const s = rangeAz(...at, c.lat, c.lon).s; if (s < d) { d = s; best = [c.lat, c.lon]; } }
  return best;
}
