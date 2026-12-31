import { deflateSync, gzipSync } from 'node:zlib';
import { expect, test } from 'vitest';
import { cropMosaic, decodeMrms, decodePng, FEEDS, feedOf, fillFrom, type Mosaic } from '../src/radar/mosaic';
import { readMosaic } from '../src/render/radarLayer';

const chunk = (t: string, d: Uint8Array) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(t, 4, 'latin1'); b.set(d, 8); return b; };
/** 16-bit grey PNG whose rows use every filter type in turn. */
function png(w: number, h: number, v: number[]) {
  const row = w * 2, px = Buffer.alloc(row * h); v.forEach((x, i) => px.writeUInt16BE(x, i * 2));
  const raw = Buffer.alloc((row + 1) * h);
  for (let y = 0; y < h; y++) {
    const f = y % 5; raw[y * (row + 1)] = f;
    for (let i = 0; i < row; i++) {
      const a = i >= 2 ? px[y * row + i - 2] : 0, u = y ? px[(y - 1) * row + i] : 0, c = y && i >= 2 ? px[(y - 1) * row + i - 2] : 0, p = a + u - c;
      const [pa, pb, pc] = [a, u, c].map((q) => Math.abs(p - q)), pred = [0, a, u, (a + u) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? u : c][f];
      raw[y * (row + 1) + 1 + i] = px[y * row + i] - pred;
    }
  }
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 16;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', new Uint8Array())]);
}
const W = 32, H = 16, raw = Array.from({ length: W * H }, (_, i) => (i % 7 ? 9990 + (i % 70) * 10 : 0)); // 0 is missing, value = (raw - 9990) / 10
test('PNG filters round-trip', async () => { const d = await decodePng(png(W, H, raw)); expect(Array.from({ length: W * H }, (_, i) => (d.data[i * 2] << 8) | d.data[i * 2 + 1])).toEqual(raw); });
test('MRMS file decodes to the right values and places', async () => {
  const sec = (n: number, len: number, f: (b: Buffer) => void) => { const b = Buffer.alloc(len); b.writeUInt32BE(len, 0); b[4] = n; f(b); return b; }, img = png(W, H, raw);
  const file = gzipSync(Buffer.concat([Buffer.concat([Buffer.from('GRIB'), Buffer.alloc(12)]),
    sec(3, 72, (b) => { b.writeUInt32BE(W, 30); b.writeUInt32BE(H, 34); b.writeInt32BE(39_995_000, 46); b.writeInt32BE(260_005_000, 50); b.writeUInt32BE(10_000, 63); b.writeUInt32BE(10_000, 67); }),
    sec(5, 21, (b) => { b.writeUInt16BE(41, 9); b.writeFloatBE(-9990, 11); b.writeInt16BE(0, 15); b.writeUInt16BE(1, 17); b[19] = 16; }),
    sec(7, 5 + img.length, (b) => b.set(img, 5)), Buffer.from('7777')]));
  const m = await decodeMrms(new Uint8Array(file), 5);
  expect([m.w, m.h, m.time]).toEqual([W, H, 5]); expect(m.west).toBeCloseTo(-100); expect(m.north).toBeCloseTo(40);
  expect(readMosaic(m, 39.995, -99.995)).toBeNull(); expect(readMosaic(m, 39.995, -99.785)).toBeNull();
  expect(readMosaic(m, 39.995, -99.795)).toBeCloseTo(20); // column 20
  expect(readMosaic(m, 41, -99)).toBeNull(); expect(Math.max(...m.levels[1].data)).toBe(Math.max(...m.levels[0].data));
});

const one = (f: keyof typeof FEEDS, w: number, h: number, v: number[]): Mosaic => ({ w, h, west: 0, north: h, dx: 1, dy: 1, time: 1, levels: [{ w, h, data: Uint8Array.from(v) }], scale: FEEDS[f].scale, offset: FEEDS[f].offset, pool: FEEDS[f].pool });
const all = { west: 0, east: 2, south: 0, north: 2 };
test('zoomed out, rotation keeps the stronger spin of either direction and correlation is averaged', () => {
  const rot = one('ROT', 2, 2, [0, 128 + 10, 128 - 40, 128 + 20]); expect(readMosaic(cropMosaic(rot, all, 1)!, 1, 1)).toBeCloseTo(-2);
  const cc = one('RHO', 2, 2, [0, 200, 160, 0]); expect(readMosaic(cropMosaic(cc, all, 1)!, 1, 1)).toBeCloseTo(0.9);
});
test('every palette value a national product can show fits its 8 bits', () => {
  for (const [f, top, low] of [['RHO', 1.05, 0.2], ['ZDR', 8, -4], ['ROT', 5, -3], ['ET', 21.3, 0.1], ['VIL', 80, 0.4], ['VILD', 7, 0.04], ['MEHS', 101.6, 0.5], ['POSH', 100, 5.5]] as const) { const { scale, offset } = FEEDS[f]; expect(top * scale + offset, f).toBeLessThanOrEqual(255.5); expect(low * scale + offset, f).toBeGreaterThanOrEqual(1); }
});
test('products NOAA makes no national map of say so', () => { for (const f of ['VEL', 'VELD', 'SW', 'KDP', 'PHI']) expect(feedOf(f)).toBeNull(); expect(feedOf('CREF')).toBe('REF'); });
test('gaps are filled from higher up, and lower data stays', () => { const a = one('RHO', 2, 1, [0, 190]), b = one('RHO', 2, 1, [150, 100]); fillFrom(a, b); expect([...a.levels[0].data]).toEqual([150, 190]); });
