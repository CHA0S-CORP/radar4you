/** Reads one GOES imager file (CMIPC, the sector over the lower 48 states and Hawaii) and lays it out flat for the map. */
import { D2R } from './geo';

/** The part of a jsfive file used here. */
export interface Hdf { get(name: string): { value: unknown; shape?: number[] } }
/** Scan angles are in radians, seen from the satellite. x grows to the east, y to the north, rows run from north to south. */
export interface GoesGrid {
  nx: number; ny: number; west: number; east: number; north: number; south: number; lon0: number;
  /** value = raw * scale + offset; brightness temperature in K, or reflectance from 0 to about 1. Raw below 0 is missing. */
  scale: number; offset: number; data: ArrayLike<number>; heat: boolean; /** Middle of the scan. */ time: number;
}
export interface GeoBox { west: number; south: number; east: number; north: number }
export interface SatPicture { w: number; h: number; data: Uint8ClampedArray; box: GeoBox }

// GRS80 and the orbit, from the GOES-R product guide
const RQ = 6378137, RP = 6356752.31414, H = 42164160, E2 = 1 - (RP * RP) / (RQ * RQ), J2000 = Date.UTC(2000, 0, 1, 12);

/** Scan angles at which the satellite sees a place, or null when the place is behind the horizon. */
export function scanAngles(lat: number, lon: number, lon0: number): { x: number; y: number } | null {
  const c = Math.atan(((RP * RP) / (RQ * RQ)) * Math.tan(lat * D2R)), rc = RP / Math.sqrt(1 - E2 * Math.cos(c) ** 2), d = (lon - lon0) * D2R;
  const sx = H - rc * Math.cos(c) * Math.cos(d), sy = -rc * Math.cos(c) * Math.sin(d), sz = rc * Math.sin(c);
  if (H * (H - sx) < sy * sy + ((RQ * RQ) / (RP * RP)) * sz * sz) return null;
  return { x: Math.asin(-sy / Math.hypot(sx, sy, sz)), y: Math.atan(sz / sx) };
}

const MAX_GATES = 1.6e7;
const nums = (f: Hdf, n: string): ArrayLike<number> => { const v = f.get(n).value; if (typeof v === 'number') return [v]; if (!v || typeof (v as ArrayLike<number>).length !== 'number') throw new Error('This satellite image could not be read.'); return v as ArrayLike<number>; };
/**
 * The reader cannot see how these files say they are packed, and that changed over the years. But each file states its lowest and
 * highest value in plain units, and those belong to the lowest and highest raw numbers. Its corners are stated the same way.
 */
export function readGoes(f: Hdf): GoesGrid {
  const cmi = f.get('CMI'), [ny, nx] = cmi.shape ?? [], bad = () => new Error('This satellite image could not be read.');
  if (!(ny > 1 && nx > 1 && ny * nx <= MAX_GATES)) throw bad();
  const data = cmi.value as ArrayLike<number>; if (data?.length !== nx * ny) throw bad();
  const band = nums(f, 'band_id')[0], heat = band >= 7, kind = heat ? 'brightness_temperature' : 'reflectance_factor';
  const lo = nums(f, `min_${kind}`)[0], hi = nums(f, `max_${kind}`)[0], xb = nums(f, 'x_image_bounds'), yb = nums(f, 'y_image_bounds'), tb = nums(f, 'time_bounds'), sub = nums(f, 'nominal_satellite_subpoint_lon')[0];
  let a = Infinity, b = -Infinity; for (let i = 0; i < data.length; i++) { const v = data[i]; if (v >= 0) { if (v < a) a = v; if (v > b) b = v; } }
  const scale = (hi - lo) / (b - a), ok = heat ? scale > 0.01 && scale < 0.2 && lo > 100 && hi < 450 : scale > 1e-5 && scale < 0.01 && lo > -0.2 && hi < 2;
  if (!ok || !(xb[1] > xb[0]) || !(yb[0] > yb[1]) || !(Math.abs(xb[0]) < 0.2 && Math.abs(xb[1]) < 0.2 && Math.abs(yb[0]) < 0.2 && Math.abs(yb[1]) < 0.2) || !Number.isFinite(sub) || !Number.isFinite(tb[0] + tb[1])) throw bad();
  // GOES-East is kept at 75.2 degrees west, but its images are laid out as seen from 75.0
  return { nx, ny, west: xb[0], east: xb[1], north: yb[0], south: yb[1], lon0: Math.abs(sub + 75.2) < 0.05 ? -75 : sub, scale, offset: lo - a * scale, data, heat, time: J2000 + ((tb[0] + tb[1]) / 2) * 1000 };
}

/** Value at a place, blended between the four pixels around it. NaN outside the image. */
export function goesAt(g: GoesGrid, lat: number, lon: number): number {
  const s = scanAngles(lat, lon, g.lon0); if (!s) return NaN;
  const px = ((s.x - g.west) / (g.east - g.west)) * g.nx - 0.5, py = ((g.north - s.y) / (g.north - g.south)) * g.ny - 0.5;
  if (!(px >= -0.5 && py >= -0.5 && px <= g.nx - 0.5 && py <= g.ny - 0.5)) return NaN;
  const x0 = Math.floor(px), y0 = Math.floor(py); let sum = 0, wt = 0;
  for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
    const x = Math.min(g.nx - 1, Math.max(0, x0 + i)), y = Math.min(g.ny - 1, Math.max(0, y0 + j)), v = g.data[y * g.nx + x], w = (i ? px - x0 : 1 - px + x0) * (j ? py - y0 : 1 - py + y0);
    if (v >= 0 && w > 0) { sum += v * w; wt += w; }
  }
  return wt > 0 ? (sum / wt) * g.scale + g.offset : NaN;
}

const yOf = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * D2R) / 2)), latOf = (y: number) => (2 * Math.atan(Math.exp(y)) - Math.PI / 2) / D2R;
/** Grey level: bright is cold for infrared and water vapour, and bright is sunlit cloud for visible light. */
export const grey = (v: number, heat: boolean, vapor = false) => 255 * (heat ? (vapor ? (270 - v) / 75 : (320 - v) / 130) : Math.sqrt(Math.max(0, v)));
/** Picture in the map's own projection, so its four corners are enough to place it. */
export function drawGoes(g: GoesGrid, box: GeoBox, w: number, h: number, vapor = false): SatPicture {
  if (!(w >= 1 && h >= 1 && w <= 4096 && h <= 4096) || !(box.north > box.south && box.east > box.west)) throw new Error('This area is too large for a satellite image.');
  w = Math.round(w); h = Math.round(h);
  const data = new Uint8ClampedArray(w * h * 4), top = yOf(box.north), bottom = yOf(box.south);
  for (let j = 0, o = 0; j < h; j++) {
    const lat = latOf(top + ((j + 0.5) / h) * (bottom - top));
    for (let i = 0; i < w; i++, o += 4) { const v = goesAt(g, lat, box.west + ((i + 0.5) / w) * (box.east - box.west)); if (v === v) { data[o] = data[o + 1] = data[o + 2] = grey(v, g.heat, vapor); data[o + 3] = 255; } }
  }
  return { w, h, data, box };
}
