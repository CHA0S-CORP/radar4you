/** The real ground under the Real view: aerial photos and elevation, stitched from public map tiles around the box. */
type LL = [lat: number, lon: number];
const KM = 111.195, PHOTO = 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile', HEIGHT = 'https://elevation-tiles-prod.s3.amazonaws.com/terrarium';
/** How far each photo and height layer reaches from the middle, in half box widths. */
export const REACH = { photo: [1.3, 4, 18], height: [4, 18] } as const;
export interface Ground { at: LL; half: number; photos: HTMLCanvasElement[]; /** Km above `base`, rows from south to north. */ heights: Float32Array[]; n: number[]; /** Highest point, km above `base`. */ max: number; /** Elevation of the low ground in the box, km above the sea. The scan's floor is put there. */ base: number }
const kx = (lat: number) => KM * Math.cos((lat * Math.PI) / 180);
export const mercX = (lon: number, z: number) => ((lon + 180) / 360) * 2 ** z;
export const mercY = (lat: number, z: number) => { const s = Math.sin((lat * Math.PI) / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2 ** z; };
/** Deepest zoom at which a square this wide takes about `across` tiles or fewer. */
export const zoomFor = (lat: number, km: number, across: number) => Math.max(2, Math.min(15, Math.floor(Math.log2((40075 * Math.cos((lat * Math.PI) / 180) * across) / km))));
/** Terrarium tiles pack metres into three bytes. Sea floor counts as sea level. */
export const metres = (r: number, g: number, b: number) => Math.max(0, r * 256 + g + b / 256 - 32768);

interface Mosaic { c: HTMLCanvasElement; x0: number; y0: number; z: number; got: number; all: number }
async function mosaic(at: LL, reach: number, across: number, url: (z: number, x: number, y: number) => string, signal: AbortSignal): Promise<Mosaic> {
  const z = zoomFor(at[0], reach * 2, across), dx = reach / kx(at[0]), dy = reach / KM, x0 = Math.floor(mercX(at[1] - dx, z)), x1 = Math.floor(mercX(at[1] + dx, z)), y0 = Math.max(0, Math.floor(mercY(at[0] + dy, z))), y1 = Math.min(2 ** z - 1, Math.floor(mercY(at[0] - dy, z)));
  const c = document.createElement('canvas'); c.width = (x1 - x0 + 1) * 256; c.height = (y1 - y0 + 1) * 256; const p = c.getContext('2d', { willReadFrequently: true })!, jobs: Promise<void>[] = []; let got = 0;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) jobs.push((async () => {
    try { const n = 2 ** z, r = await fetch(url(z, ((x % n) + n) % n, y), { signal }); if (!r.ok) return; const b = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }); p.drawImage(b, (x - x0) * 256, (y - y0) * 256, 256, 256); b.close(); got++; } catch (e) { if (signal.aborted) throw e; }
  })());
  await Promise.all(jobs); return { c, x0, y0, z, got, all: jobs.length };
}
/** Tiles are in Mercator, the box is in plain kilometres: put the picture right, strip by strip. */
function flatten(m: Mosaic, at: LL, reach: number, size: number) {
  const o = document.createElement('canvas'); o.width = o.height = size; const p = o.getContext('2d')!, dx = reach / kx(at[0]), sx = (mercX(at[1] - dx, m.z) - m.x0) * 256, sw = (mercX(at[1] + dx, m.z) - m.x0) * 256 - sx, N = 64, py = (i: number) => (mercY(at[0] + (reach * (1 - (2 * i) / N)) / KM, m.z) - m.y0) * 256;
  p.imageSmoothingQuality = 'high'; for (let i = 0; i < N; i++) { const a = py(i), b = py(i + 1); p.drawImage(m.c, sx, a, sw, b - a, 0, (i * size) / N, size, size / N + (i < N - 1 ? 1 : 0)); } return o;
}
function relief(m: Mosaic, at: LL, reach: number, n: number) {
  const { width: w, height: h } = m.c, d = m.c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, w, h).data, o = new Float32Array(n * n), v = (x: number, y: number) => { const i = (Math.max(0, Math.min(h - 1, y)) * w + Math.max(0, Math.min(w - 1, x))) * 4; return d[i + 3] ? metres(d[i], d[i + 1], d[i + 2]) / 1000 : 0; };
  for (let j = 0; j < n; j++) { const fy = (mercY(at[0] + (reach * ((2 * (j + 0.5)) / n - 1)) / KM, m.z) - m.y0) * 256 - 0.5, y = Math.floor(fy), b = fy - y; for (let i = 0; i < n; i++) { const fx = (mercX(at[1] + (reach * ((2 * (i + 0.5)) / n - 1)) / kx(at[0]), m.z) - m.x0) * 256 - 0.5, x = Math.floor(fx), a = fx - x; o[j * n + i] = (v(x, y) * (1 - a) + v(x + 1, y) * a) * (1 - b) + (v(x, y + 1) * (1 - a) + v(x + 1, y + 1) * a) * b; } }
  return o;
}
/** Low ground inside the box: nearly the lowest point, so one deep canyon does not lift everything else. */
export function lowGround(h: Float32Array, n: number, reach: number) { const v: number[] = [], a = Math.floor((n / 2) * (1 - 1 / reach)), b = Math.ceil((n / 2) * (1 + 1 / reach)); for (let j = a; j < b; j++) for (let i = a; i < b; i++) v.push(h[j * n + i]); v.sort((x, y) => x - y); return v[Math.floor(v.length * 0.05)] ?? 0; }
/** `lite` asks for about half as many tiles, for phones. Rejects when most of it could not be had. */
export async function loadGround(at: LL, half: number, lite: boolean, signal: AbortSignal): Promise<Ground> {
  const k = lite ? 4 : 6, photo = (z: number, x: number, y: number) => `${PHOTO}/${z}/${y}/${x}`, height = (z: number, x: number, y: number) => `${HEIGHT}/${z}/${x}/${y}.png`;
  const [p, h] = await Promise.all([Promise.all(REACH.photo.map((r) => mosaic(at, r * half, k, photo, signal))), Promise.all(REACH.height.map((r) => mosaic(at, r * half, 4, height, signal)))]);
  if (p[0].got < p[0].all * 0.7 || h[0].got < h[0].all) throw new Error('The ground could not be loaded');
  const n = REACH.height.map((_, i) => (i ? 384 : 768)), heights = h.map((m, i) => relief(m, at, REACH.height[i] * half, n[i])), base = lowGround(heights[0], n[0], REACH.height[0]); let max = 0;
  for (const q of heights) for (let i = 0; i < q.length; i++) { q[i] = Math.max(0, q[i] - base); if (q[i] > max) max = q[i]; }
  return { at, half, photos: p.map((m, i) => flatten(m, at, REACH.photo[i] * half, lite ? 1024 : i === 0 ? 2048 : 1536)), heights, n, max, base };
}
/** Height at a place in half box widths from the middle, km above the base. */
export function heightAt(g: Pick<Ground, 'heights' | 'n'>, x: number, y: number): number {
  const i = Math.max(Math.abs(x), Math.abs(y)) < REACH.height[0] * 0.97 ? 0 : 1, n = g.n[i], h = g.heights[i], c = (v: number) => Math.max(0, Math.min(n - 1.001, (v / REACH.height[i] / 2 + 0.5) * n - 0.5)), fx = c(x), fy = c(y), a = Math.floor(fx), b = Math.floor(fy), u = fx - a, v = fy - b;
  return (h[b * n + a] * (1 - u) + h[b * n + a + 1] * u) * (1 - v) + (h[(b + 1) * n + a] * (1 - u) + h[(b + 1) * n + a + 1] * u) * v;
}
/** Is this ground still good for a box there? It reaches well past the box, so a box that follows a storm rarely needs new tiles. */
export const covers = (g: Pick<Ground, 'at' | 'half'>, at: LL, half: number) => half / g.half > 0.6 && half / g.half < 1.6 && Math.hypot((at[1] - g.at[1]) * kx(g.at[0]), (at[0] - g.at[0]) * KM) < g.half * 0.5;
