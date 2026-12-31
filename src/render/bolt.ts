/** Lightning for the Real 3D view. The satellite tells where and when a flash was, not its height or shape, so channels are made up around the real position. */
export type P3 = [number, number, number];
/** A channel in kilometres from the middle of the box, z above the ground. */
export interface Bolt { /** Reaches the ground. */ ground: boolean; /** Pieces: from, to, thickness 0..1. */ lines: { a: P3; b: P3; w: number }[]; /** Points that light up the cloud: x, y, z, strength. */ lights: [number, number, number, number][] }
/** Echo block as the 3D view gets it: two bytes a cell, the first is (dBZ + 10) / 90 * 255. */
export interface Block { data: Uint8Array; nx: number; nz: number; half: number; top: number }

/** The same flash always gets the same shape. */
export function dice(id: string) { let h = 2166136261; for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619); return () => { h = Math.imul(h ^ (h >>> 15), 2246822507) + 0x6d2b79f5 | 0; let t = h ^ (h >>> 13); t = Math.imul(t, 3266489909); return ((t ^ (t >>> 16)) >>> 0) / 4294967296; }; }

/** Strongest storm column within `reach` km of a place, nearest first when they are alike. Null when no storm is there. */
export function column(b: Block, x: number, y: number, reach = 5): { x: number; y: number; /** Highest echo of 25 dBZ, km. */ top: number } | null {
  const km = (2 * b.half) / b.nx, r = Math.ceil(reach / km), ci = Math.floor((x + b.half) / km), cj = Math.floor((y + b.half) / km), at = (i: number, j: number, k: number) => (b.data[(k * b.nx * b.nx + j * b.nx + i) * 2] / 255) * 90 - 10, kz = (h: number) => Math.min(b.nz - 1, Math.round((h / b.top) * b.nz));
  let best = 0, bi = -1, bj = -1; const step = Math.max(1, Math.floor(r / 12));
  for (let j = cj - r; j <= cj + r; j += step) for (let i = ci - r; i <= ci + r; i += step) {
    if (i < 0 || j < 0 || i >= b.nx || j >= b.nx) continue; const d = Math.hypot(i - ci, j - cj) * km; if (d > reach) continue;
    const z = Math.max(at(i, j, kz(5)), at(i, j, kz(7))), v = z - d * 2.5; if (z >= 25 && (bi < 0 || v > best)) { best = v; bi = i; bj = j; }
  }
  if (bi < 0) return null; let k = b.nz - 1; while (k > 0 && at(bi, bj, k) < 25) k--;
  return { x: (bi + 0.5) * km - b.half, y: (bj + 0.5) * km - b.half, top: ((k + 0.5) / b.nz) * b.top };
}

/** A jagged line between two points: halved again and again, each middle pushed aside by a share of the length. */
function jag(a: P3, b: P3, rough: number, depth: number, rnd: () => number): P3[] {
  if (!depth) return [a, b]; const l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) * rough, m = a.map((v, i) => (v + b[i]) / 2 + (rnd() - 0.5) * l * (i === 2 ? 0.5 : 1)) as P3; m[2] = Math.max(0.05, m[2]);
  return [...jag(a, m, rough, depth - 1, rnd), ...jag(m, b, rough, depth - 1, rnd).slice(1)];
}
/** `x` and `y` in km from the middle of the box. Without a storm nearby only the light is kept. */
export function makeBolt(id: string, x: number, y: number, b: Block): Bolt {
  const rnd = dice(id), c = column(b, x, y), ground = !!c && rnd() < 0.6, lines: Bolt['lines'] = [], put = (p: P3[], w: number, thin = 0) => p.slice(1).forEach((q, i) => lines.push({ a: p[i], b: q, w: w * (1 - (thin * i) / p.length) }));
  if (!c) return { ground, lines, lights: [[x, y, 7, 1]] };
  const h = Math.min(8.5, Math.max(3.5, c.top * 0.55)), start: P3 = [c.x, c.y, h];
  if (ground) {
    const main = jag(start, [x, y, 0], 0.32, 7, rnd); put(main, 1);
    for (let k = 0; k < 7; k++) { // Side branches point down and away, and die out in the air
      const i = Math.floor((0.25 + rnd() * 0.6) * main.length), p = main[i], len = Math.min(p[2] * 0.8, 0.8 + rnd() * 2.2), a = rnd() * 2 * Math.PI, side = jag(p, [p[0] + Math.cos(a) * len * 0.8, p[1] + Math.sin(a) * len * 0.8, Math.max(0.15, p[2] - len * (0.5 + rnd() * 0.5))], 0.35, 4, rnd); put(side, 0.42, 0.8);
      if (rnd() < 0.5) { const q = side[8], e = rnd() * 2 * Math.PI, s = len * 0.4; put(jag(q, [q[0] + Math.cos(e) * s, q[1] + Math.sin(e) * s, Math.max(0.1, q[2] - s * 0.6)], 0.35, 3, rnd), 0.25, 0.8); }
    }
    const at = (f: number) => main[Math.round(f * (main.length - 1))]; return { ground, lines, lights: [[...start, 1], [...at(0.35), 0.6], [...at(0.7), 0.4], [...at(1), 0.3]] };
  }
  // Inside the cloud: a few arms spreading sideways
  const lights: Bolt['lights'] = [[...start, 0.9]], from = rnd() * 2 * Math.PI;
  for (let k = 0; k < 3; k++) { const a = from + (k * 2 * Math.PI) / 3 + rnd(), l = 3 + rnd() * 4, end: P3 = [c.x + Math.cos(a) * l, c.y + Math.sin(a) * l, Math.max(2.5, h + (rnd() - 0.5) * 4)]; put(jag(start, end, 0.35, 5, rnd), 0.7, 0.6); lights.push([(start[0] + end[0]) / 2, (start[1] + end[1]) / 2, (start[2] + end[2]) / 2, 0.45]); }
  return { ground, lines, lights };
}
/** Two triangles a piece: own end, other end, then side, thickness and which end it is. In box units, height 0..1. */
export function boltVertices(b: Bolt, half: number, top: number): Float32Array {
  const out: number[] = [], u = (p: P3) => [p[0] / half, p[1] / half, p[2] / top];
  for (const { a, b: e, w } of b.lines) for (const [end, side] of [[0, -1], [0, 1], [1, -1], [1, -1], [0, 1], [1, 1]]) out.push(...u(a), ...u(e), side, w, end);
  return new Float32Array(out);
}
/** How long one flash lasts, ms. */
export const STRIKE = 1100;
/** Brightness over time: a stroke and one weaker return stroke. With at least 1.6 s between flashes that stays below three pulses in any second. */
export function strokes(t: number): number { if (t < 0 || t >= STRIKE) return 0; const one = (s: number, p: number, d: number) => (t < s ? 0 : t < s + 45 ? (p * (t - s)) / 45 : p * Math.exp(-(t - s - 45) / d)); return Math.max(one(0, 1, 130), one(400, 0.7, 170)); }
/** Flashes in a turning GIF or video: which one, and how bright, at a moment of the film in ms. */
export const FILM_PAUSE = 1600;
export const filmStrike = (t: number) => ({ n: Math.floor(t / FILM_PAUSE), k: strokes((t % FILM_PAUSE) + 45) });
/** Pause until the next flash starts, ms. */
export const pause = (r: number) => 1600 + r * 2200;
