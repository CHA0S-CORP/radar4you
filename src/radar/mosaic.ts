/** MRMS national mosaic: GRIB2 with PNG packing. Output is 8-bit, value = (raw - offset) / scale, 0 = none. */
export interface Mosaic { w: number; h: number; west: number; north: number; dx: number; dy: number; levels: { w: number; h: number; data: Uint8Array }[]; time: number; scale: number; offset: number; pool: Pool }

export async function inflate(b: Uint8Array, kind: 'gzip' | 'deflate'): Promise<Uint8Array> {
  return new Uint8Array(await new Response(new Blob([b as BlobPart]).stream().pipeThrough(new DecompressionStream(kind))).arrayBuffer());
}
/** Rows of a PNG, top to bottom, as they unpack: the finest national picture is 98 million cells, too many to hold twice. */
async function pngRows(b: Uint8Array, start: (w: number, h: number, bpp: number) => void, each: (row: Uint8Array, y: number) => void): Promise<void> {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), idat: Uint8Array[] = []; let o = 8, w = 0, h = 0, bpp = 1;
  while (o + 8 <= b.length) {
    const n = dv.getUint32(o), t = String.fromCharCode(...b.subarray(o + 4, o + 8)), d = b.subarray(o + 8, o + 8 + n);
    if (t === 'IHDR') { w = dv.getUint32(o + 8); h = dv.getUint32(o + 12); if (d[8] < 8 || d[12] || ![0, 2, 3].includes(d[9])) throw new Error('Unsupported mosaic image.'); bpp = (d[8] / 8) * (d[9] === 2 ? 3 : 1); }
    if (t === 'IDAT') idat.push(d); if (t === 'IEND') break; o += 12 + n;
  }
  start(w, h, bpp);
  const row = w * bpp, reader = new Blob(idat as BlobPart[]).stream().pipeThrough(new DecompressionStream('deflate')).getReader(); let cur = new Uint8Array(row), up = new Uint8Array(row), f = -1, at = 0, y = 0;
  for (;;) {
    const { value: z, done } = await reader.read(); if (done) break;
    for (let k = 0; k < z.length && y < h;) {
      if (f < 0) { f = z[k++]; at = 0; continue; }
      const n = Math.min(row - at, z.length - k); cur.set(z.subarray(k, k + n), at); k += n; at += n; if (at < row) continue;
      if (f === 1) for (let i = bpp; i < row; i++) cur[i] += cur[i - bpp];
      else if (f === 2) for (let i = 0; i < row; i++) cur[i] += up[i];
      else if (f === 3) for (let i = 0; i < row; i++) cur[i] += ((i >= bpp ? cur[i - bpp] : 0) + up[i]) >> 1;
      else if (f === 4) for (let i = 0; i < row; i++) { const a = i >= bpp ? cur[i - bpp] : 0, u = up[i], c = i >= bpp ? up[i - bpp] : 0, p = a + u - c, pa = Math.abs(p - a), pb = Math.abs(p - u), pc = Math.abs(p - c); cur[i] += pa <= pb && pa <= pc ? a : pb <= pc ? u : c; }
      each(cur, y++); [cur, up] = [up, cur]; f = -1;
    }
  }
  if (y < h) throw new Error('The national mosaic file is damaged.');
}
export async function decodePng(b: Uint8Array): Promise<{ w: number; h: number; bpp: number; data: Uint8Array }> {
  const r = { w: 0, h: 0, bpp: 1, data: new Uint8Array() };
  await pngRows(b, (w, h, bpp) => Object.assign(r, { w, h, bpp, data: new Uint8Array(w * h * bpp) }), (row, y) => r.data.set(row, y * row.length)); return r;
}
/** How cells join when zoomed out. `max` keeps the strongest, `abs` the furthest from zero, `mean` averages what is there. */
type Pool = 'max' | 'abs' | 'mean';
/** One national product. A stored cell is `value * scale + offset`, 0 for nothing there. `factor` turns NOAA's unit into the app's; values at or under `min` mean no data or nothing. */
export interface Feed { file: string; /** Height in the file name, when it is not 00.50. */ level?: string; factor: number; min: number; scale: number; offset: number; pool: Pool; /** Kept on both sides of zero, without zero itself. */ signed?: boolean; /** NOAA maps these at one height per file, and the beam is only near 0.5 km close to a radar. These heights fill the gaps, lowest first. */ heights?: string[] }
export const FEEDS = {
  // These three cover the hour before their time, whatever the loop covers
  HSWATH: { file: 'MESH_Max_60min', factor: 1, min: 0.2, scale: 2, offset: 0, pool: 'max' },
  RSWATH: { file: 'RotationTrack60min', factor: 0.1, min: 0.2, scale: 25, offset: 0, pool: 'max' },
  RAIN: { file: 'RadarOnly_QPE_01H', level: '00.00', factor: 1, min: 0.1, scale: 2, offset: 0, pool: 'max' },
  REF: { file: 'MergedReflectivityQCComposite', factor: 1, min: -20, scale: 2, offset: 66, pool: 'max' },
  RHO: { file: 'MergedRhoHV', factor: 1, min: 0, scale: 200, offset: 0, pool: 'mean', heights: ['01.50', '03.00', '05.00'] },
  ZDR: { file: 'MergedZdr', factor: 1, min: -20, scale: 10, offset: 100, pool: 'mean', heights: ['01.50', '03.00', '05.00'] },
  ROT: { file: 'MergedAzShear_0-2kmAGL', factor: 0.1, min: -9, scale: 20, offset: 128, pool: 'abs', signed: true },
  ET: { file: 'EchoTop_18', factor: 1, min: 0, scale: 10, offset: 0, pool: 'max' },
  VIL: { file: 'VIL', factor: 1, min: 0.1, scale: 2.5, offset: 0, pool: 'max' },
  VILD: { file: 'VIL_Density', factor: 1, min: 0, scale: 25, offset: 0, pool: 'max' },
  MEHS: { file: 'MESH', factor: 1, min: 0.2, scale: 2, offset: 0, pool: 'max' },
  POSH: { file: 'POSH', factor: 1, min: 5, scale: 2, offset: 0, pool: 'max' },
} satisfies Record<string, Feed>;
export type FeedId = keyof typeof FEEDS;
/** The national product behind one of the app's, or null when NOAA makes none. */
export const feedOf = (field: string): FeedId | null => (field === 'CREF' ? 'REF' : field in FEEDS ? (field as FeedId) : null);
/** Joins blocks of q by q cells of `src`, starting at x0, y0. */
function join(src: Uint8Array, sw: number, x0: number, y0: number, q: number, w: number, h: number, pool: Pool, zero: number): Uint8Array {
  const d = new Uint8Array(w * h);
  if (pool === 'mean') {
    const sum = new Uint32Array(w), n = new Uint16Array(w);
    for (let y = 0; y < h; y++) { sum.fill(0); n.fill(0); for (let j = 0; j < q; j++) for (let x = 0, a = (y0 + y * q + j) * sw + x0; x < w; x++) for (let i = 0; i < q; i++, a++) if (src[a]) { sum[x] += src[a]; n[x]++; } for (let x = 0, o = y * w; x < w; x++, o++) if (n[x]) d[o] = Math.round(sum[x] / n[x]); }
  } else for (let y = 0; y < h; y++) for (let j = 0; j < q; j++) for (let x = 0, o = y * w, a = (y0 + y * q + j) * sw + x0; x < w; x++, o++) for (let i = 0; i < q; i++, a++) { const c = src[a]; if (pool === 'max' ? c > d[o] : c && (!d[o] || Math.abs(c - zero) > Math.abs(d[o] - zero))) d[o] = c; }
  return d;
}
/** Coarser copies, so small storms survive when zoomed out. */
function pyramid(w: number, h: number, data: Uint8Array, extra: number, pool: Pool, zero: number): Mosaic['levels'] {
  const out = [{ w, h, data }];
  for (let l = 0; l < extra && Math.min(out[l].w, out[l].h) > 1; l++) { const p = out[l], W = p.w >> 1, H = p.h >> 1; out.push({ w: W, h: H, data: join(p.data, p.w, 0, 0, 2, W, H, pool, zero) }); }
  return out;
}
/** Fills the empty cells of a mosaic from one higher up. */
export function fillFrom(low: Mosaic, high: Mosaic) { const a = low.levels[0].data, b = high.levels[0].data; if (a.length !== b.length) return; for (let i = 0; i < a.length; i++) if (!a[i]) a[i] = b[i]; }
export interface Box { west: number; south: number; east: number; north: number }
/** Pyramid level whose cells are about one screen pixel, for cells of `dx` degrees. */
export const levelFor = (pxPerDeg: number, dx: number) => Math.max(0, Math.floor(Math.log2(1 / (pxPerDeg * dx)) + 0.15));
/** The part of a mosaic inside `box`, starting at pyramid level `level`. A whole mosaic is 33 MB; what a map shows of it is 1 to 3. */
export function cropMosaic(m: Mosaic, box: Box, level: number): Mosaic | null {
  const L = Math.min(level, 4), q = 1 << L, clip = (v: number, n: number) => Math.max(0, Math.min(n, v)), all = m.levels[0];
  const x0 = clip(Math.floor((box.west - m.west) / m.dx / q) * q, m.w), x1 = clip(Math.ceil((box.east - m.west) / m.dx / q) * q, Math.floor(m.w / q) * q), y0 = clip(Math.floor((m.north - box.north) / m.dy / q) * q, m.h), y1 = clip(Math.ceil((m.north - box.south) / m.dy / q) * q, Math.floor(m.h / q) * q);
  const w = (x1 - x0) >> L, h = (y1 - y0) >> L; if (w < 1 || h < 1) return null;
  const { time, scale, offset, pool } = m, d = join(all.data, all.w, x0, y0, q, w, h, pool, offset);
  return { w, h, west: m.west + x0 * m.dx, north: m.north - y0 * m.dy, dx: m.dx * q, dy: m.dy * q, levels: pyramid(w, h, d, 2, pool, offset), time, scale, offset, pool };
}
export async function decodeMrms(file: Uint8Array, time: number, extra = 4, feed: Feed = FEEDS.REF): Promise<Mosaic> {
  const d = file[0] === 0x1f ? await inflate(file, 'gzip') : file, dv = new DataView(d.buffer, d.byteOffset, d.byteLength);
  let o = 16, w = 0, h = 0, north = 0, west = 0, dx = 0, dy = 0, R = 0, E = 0, D = 0, bits = 16, png: Uint8Array | null = null;
  const s16 = (p: number) => { const v = dv.getUint16(p); return v & 0x8000 ? -(v & 0x7fff) : v; };
  while (o + 5 < d.length && dv.getUint32(o) !== 0x37373737) {
    const n = dv.getUint32(o), s = d[o + 4];
    if (s === 3) { w = dv.getUint32(o + 30); h = dv.getUint32(o + 34); north = dv.getInt32(o + 46) / 1e6; west = dv.getInt32(o + 50) / 1e6; dx = dv.getUint32(o + 63) / 1e6; dy = dv.getUint32(o + 67) / 1e6; }
    if (s === 5) { if (dv.getUint16(o + 9) !== 41) throw new Error('Unsupported mosaic packing.'); R = dv.getFloat32(o + 11); E = s16(o + 15); D = s16(o + 17); bits = d[o + 19]; }
    if (s === 7) png = d.subarray(o + 5, o + n);
    if (n < 5) break; o += n;
  }
  if (!png || !w) throw new Error('The national mosaic file is damaged.');
  // Rotation comes on a grid twice as fine as the rest. It is joined two by two on the way in
  const half = w > 8000 ? 2 : 1, W = w / half, H = h / half, out = new Uint8Array(W * H), k = 2 ** E, q = 10 ** -D, { factor, min, scale, offset, pool, signed } = feed as Feed;
  const code = (raw: number) => { const x = (R + raw * k) * q * factor; return x > min && !(signed && Math.abs(x) < 1e-6) ? Math.max(1, Math.min(255, Math.round(x * scale + offset))) : 0; };
  // A mosaic without a single echo is stored as one number and no picture
  if (!bits) out.fill(code(0));
  else {
    let bpp = 1, map = new Uint8Array(); const two = new Uint8Array(half > 1 ? w * 2 : 0);
    await pngRows(png, (pw, ph, b) => { if (pw !== w || ph !== h) throw new Error('The national mosaic file is damaged.'); bpp = b; if (b < 3) map = new Uint8Array(b === 2 ? 65536 : 256).map((_, i) => code(i)); }, (row, y) => {
      const to = half > 1 ? two : out, o = half > 1 ? (y & 1) * w : y * w;
      if (bpp === 1) for (let x = 0; x < w; x++) to[o + x] = map[row[x]];
      else if (bpp === 2) for (let x = 0, i = 0; x < w; x++, i += 2) to[o + x] = map[(row[i] << 8) | row[i + 1]];
      else for (let x = 0, i = 0, was = -1, c = 0; x < w; x++, i += 3) { const v = (row[i] << 16) | (row[i + 1] << 8) | row[i + 2]; if (v !== was) { was = v; c = code(v); } to[o + x] = c; }
      if (half > 1 && y & 1) out.set(join(two, w, 0, 0, 2, W, 1, pool, offset), (y >> 1) * W);
    });
  }
  if (west > 180) west -= 360;
  return { w: W, h: H, west: west - dx / 2, north: north + dy / 2, dx: dx * half, dy: dy * half, levels: pyramid(W, H, out, extra, pool, offset), time, scale, offset, pool };
}
