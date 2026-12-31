import { describe, expect, it } from 'vitest';
import { boltVertices, column, filmStrike, makeBolt, pause, STRIKE, strokes, type Block } from '../src/render/bolt';
/** A 12 km tall storm column of 50 dBZ, `r` km wide, around x, y. */
const block = (x: number, y: number, r = 4): Block => { const nx = 64, nz = 36, half = 32, top = 18, data = new Uint8Array(nx * nx * nz * 2); for (let k = 0; k < nz; k++) for (let j = 0; j < nx; j++) for (let i = 0; i < nx; i++) if (k * 0.5 < 12 && Math.hypot(i + 0.5 - 32 - x, j + 0.5 - 32 - y) < r) data[(k * nx * nx + j * nx + i) * 2] = Math.round((60 / 90) * 255); return { data, nx, nz, half, top }; };
const ids = Array.from({ length: 40 }, (_, i) => `flash ${i}`);
describe('storm under a flash', () => {
  it('is found where the flash was', () => { const c = column(block(10, -6), 10, -6)!; expect(Math.hypot(c.x - 10, c.y + 6)).toBeLessThan(1); expect(c.top).toBeCloseTo(12, 0); });
  it('may be a few km off, but not more', () => { expect(column(block(10, 0), 17, 0)).not.toBeNull(); expect(column(block(10, 0), 25, 0)).toBeNull(); });
  it('is not looked for outside the box', () => { expect(column(block(30, 30), 31.9, 31.9)).not.toBeNull(); expect(column(block(0, 0), 31.9, -31.9)).toBeNull(); });
});
describe('bolt', () => {
  it('has the same shape each time', () => { expect(makeBolt('a', 1, 2, block(1, 2))).toEqual(makeBolt('a', 1, 2, block(1, 2))); expect(makeBolt('a', 1, 2, block(1, 2))).not.toEqual(makeBolt('b', 1, 2, block(1, 2))); });
  it('strikes the ground at the real position, or stays in the cloud', () => {
    const all = ids.map((id) => makeBolt(id, 9, -5, block(10, -6))), hit = all.filter((b) => b.ground); expect(hit.length).toBeGreaterThan(10); expect(hit.length).toBeLessThan(35);
    for (const b of hit) { const low = b.lines.map((l) => l.b).sort((p, q) => p[2] - q[2])[0]; expect(low).toEqual([9, -5, 0]); } for (const b of all) for (const l of b.lines) { expect(l.a[2]).toBeGreaterThanOrEqual(0); expect(l.b[2]).toBeLessThan(12); expect([...l.a, ...l.b, l.w].every(Number.isFinite)).toBe(true); }
  });
  it('draws no channel in clear air', () => { const b = makeBolt('a', -20, 20, block(10, -6)); expect(b.lines).toEqual([]); expect(b.lights.length).toBe(1); });
  it('makes two triangles a piece and at most four lights', () => { for (const id of ids) { const b = makeBolt(id, 0, 0, block(0, 0)); expect(boltVertices(b, 32, 18).length).toBe(b.lines.length * 54); expect(b.lights.length).toBeLessThanOrEqual(4); } });
});
it('never pulses three times in any second', () => {
  const peaks: number[] = []; for (let k = 0; k < 5; k++) for (let t = 1; t < pause(0); t++) if (strokes(t) > 0.1 && strokes(t) > strokes(t - 1) && strokes(t) >= strokes(t + 1)) peaks.push(k * pause(0) + t);
  expect(peaks.length).toBe(10); for (const p of peaks) expect(peaks.filter((q) => q >= p && q < p + 1000).length).toBeLessThan(3); expect(strokes(STRIKE - 1)).toBeLessThan(0.05); expect(pause(0)).toBeGreaterThan(STRIKE);
});
it('keeps film time: one flash each 1.6 s, lit from its first picture and dark before the next', () => {
  const k = Array.from({ length: 48 }, (_, i) => filmStrike(i * 100)); expect([...new Set(k.map((x) => x.n))]).toEqual([0, 1, 2]); for (const i of [0, 16, 32]) { expect(k[i].k).toBeGreaterThan(0.9); expect(k[i + 15].k).toBe(0); }
});
