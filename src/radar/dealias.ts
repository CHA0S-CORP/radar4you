import type { Grid, Sweep } from './types';

export const VSCALE = 10, VOFF = 3000;

/**
 * Region-based velocity unfolding. Gates are split into connected regions of similar velocity, then
 * regions are merged strongest-boundary-first, shifting each by whole Nyquist intervals so that
 * neighbours agree. A wind estimate (m/s, toward east/north) anchors isolated regions when known.
 * Older scans change pulse rate part way round. Regions then stop at the change and fold by their own interval.
 */
export function dealias(s: Sweep, wind?: { u: number; v: number }): Grid {
  const g = s.grids.VEL!, { gates, scale, offset, data } = g, n = s.n, N = n * gates;
  const out = new Uint16Array(N), nyq = s.nyq;
  const pack = (v: number) => Math.max(2, Math.min(65535, Math.round(v * VSCALE + VOFF)));
  const res: Grid = { ...g, scale: VSCALE, offset: VOFF, data: out };
  if (!(nyq > 4)) {
    for (let i = 0; i < N; i++) out[i] = data[i] < 2 ? data[i] : pack((data[i] - offset) / scale);
    return res;
  }
  const own = s.nyqs && s.nyqs.every((x) => x > 4) ? s.nyqs : new Float64Array(n).fill(nyq);
  const vel = new Float32Array(N), bin = new Int8Array(N).fill(-1);
  for (let i = 0; i < N; i++) if (data[i] > 1) {
    const v = (data[i] - offset) / scale;
    const third = own[(i / gates) | 0] / 3;
    vel[i] = v; bin[i] = v < -third ? 0 : v < third ? 1 : 2;
  }
  const wrap = Math.abs(((s.az[0] - s.az[n - 1] + 540) % 360) - 180) < 3;

  // Connected components
  const label = new Int32Array(N).fill(-1), stack = new Int32Array(N);
  const size: number[] = [], step: number[] = []; // gates, and folding interval in m/s, of each region
  const same = (a: number, b: number) => own[a] === own[b];
  for (let i = 0; i < N; i++) {
    if (bin[i] < 0 || label[i] >= 0) continue;
    const L = size.length, b = bin[i];
    let sp = 0, c = 0;
    stack[sp++] = i; label[i] = L;
    while (sp) {
      const p = stack[--sp], gt = p % gates, r = (p - gt) / gates;
      c++;
      const visit = (q: number) => { if (bin[q] === b && label[q] < 0) { label[q] = L; stack[sp++] = q; } };
      if (gt > 0) visit(p - 1);
      if (gt < gates - 1) visit(p + 1);
      if (r > 0) { if (same(r, r - 1)) visit(p - gates); } else if (wrap && same(0, n - 1)) visit(p + (n - 1) * gates);
      if (r < n - 1) { if (same(r, r + 1)) visit(p + gates); } else if (wrap && same(0, n - 1)) visit(p - (n - 1) * gates);
    }
    size.push(c); step.push(2 * own[(i / gates) | 0]);
  }
  const R = size.length, fold = Float64Array.from(step);
  // Boundary statistics; bridging up to `reach` empty gates keeps speckled regions connected
  const edges = Array.from({ length: R }, () => new Map<number, [count: number, diff: number]>());
  const add = (a: number, b: number, d: number) => {
    const e = edges[a].get(b); if (e) { e[0]++; e[1] += d; } else edges[a].set(b, [1, d]);
    const f = edges[b].get(a); if (f) { f[0]++; f[1] -= d; } else edges[b].set(a, [1, -d]);
  };
  const reach = 8;
  for (let r = 0; r < n; r++) for (let k = 0; k < gates; k++) {
    const p = r * gates + k, a = label[p];
    if (a < 0) continue;
    for (let j = 1; j <= reach && k + j < gates; j++) { const b = label[p + j]; if (b >= 0) { if (b !== a) add(a, b, vel[p] - vel[p + j]); break; } }
    for (let j = 1; j <= 4; j++) {
      if (r + j >= n && !wrap) break;
      const q = ((r + j) % n) * gates + k, b = label[q];
      if (b >= 0) { if (b !== a) add(a, b, vel[p] - vel[q]); break; }
    }
  }

  // Greedy merge with a lazy max-heap on boundary length
  const parent = Int32Array.from({ length: R }, (_, i) => i), folds = new Int32Array(R), members: number[][] = Array.from({ length: R }, (_, i) => [i]);
  const heap: [number, number, number][] = [];
  const push = (e: [number, number, number]) => {
    let i = heap.push(e) - 1;
    while (i) { const p = (i - 1) >> 1; if (heap[p][0] >= e[0]) break; heap[i] = heap[p]; i = p; }
    heap[i] = e;
  };
  const pop = () => {
    const top = heap[0], e = heap.pop()!;
    if (heap.length) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= heap.length) break;
        if (c + 1 < heap.length && heap[c + 1][0] > heap[c][0]) c++;
        if (heap[c][0] <= e[0]) break;
        heap[i] = heap[c]; i = c;
      }
      heap[i] = e;
    }
    return top;
  };
  // Regions sharing an interval are settled first; then whole groups are fitted across a change of pulse rate.
  // A group that spans a change (step 0) can no longer be shifted as one.
  for (let round = 0; round < (s.nyqs ? 2 : 1); round++) {
  for (let a = 0; a < R; a++) if (parent[a] === a) for (const [b, e] of edges[a]) if (a < b) push([e[0], a, b]);
  while (heap.length) {
    let [w, a, b] = pop();
    if (parent[a] !== a || parent[b] !== b) continue;
    const e = edges[a].get(b);
    if (!e || e[0] !== w) continue;
    if (!round && step[a] !== step[b]) continue;
    if (step[b] === 0 || (step[a] !== 0 && size[a] < size[b])) [a, b] = [b, a];
    if (step[b] === 0) continue;
    const by = step[b];
    const d = edges[a].get(b)!;
    const k = Math.round(d[1] / d[0] / by);
    if (k) for (const m of members[b]) folds[m] += k;
    if (step[a] !== by) step[a] = 0;
    parent[b] = a; size[a] += size[b];
    for (const m of members[b]) members[a].push(m);
    members[b] = [];
    edges[a].delete(b);
    for (const [c, f] of edges[b]) {
      if (c === a) continue;
      const diff = f[1] + k * by * f[0];
      const x = edges[a].get(c) ?? [0, 0];
      const cnt = x[0] + f[0], sum = x[1] + diff;
      edges[a].set(c, [cnt, sum]); edges[c].set(a, [cnt, -sum]); edges[c].delete(b);
      push([cnt, a, c]);
    }
    edges[b].clear();
  }
  }

  // Anchor each merged group: to the wind if known, otherwise to minimum total folding
  const shift = new Int32Array(R), acc = new Float64Array(R), cnt = new Float64Array(R), root = new Int32Array(R), widest = new Float64Array(R);
  for (let r = 0; r < R; r++) for (const m of members[r]) { root[m] = r; widest[r] = Math.max(widest[r], fold[m]); }
  const cosE = Math.cos((s.el * Math.PI) / 180);
  for (let r = 0; r < n; r++) {
    const a = (s.az[r] * Math.PI) / 180, exp = wind ? (wind.u * Math.sin(a) + wind.v * Math.cos(a)) * cosE : 0;
    for (let k = 0; k < gates; k++) {
      const p = r * gates + k, l = label[p];
      if (l < 0) continue;
      acc[root[l]] += wind ? exp - vel[p] - folds[l] * fold[l] : -folds[l] * fold[l]; cnt[root[l]]++;
    }
  }
  for (let r = 0; r < R; r++) if (cnt[r]) shift[r] = Math.round(acc[r] / cnt[r] / widest[r]);
  for (let i = 0; i < N; i++) {
    const l = label[i];
    // Shifting a group that spans two intervals moves each part by the whole number of its own that comes closest
    out[i] = l < 0 ? data[i] : pack(vel[i] + (folds[l] + Math.round((shift[root[l]] * widest[root[l]]) / fold[l])) * fold[l]);
  }
  return res;
}
