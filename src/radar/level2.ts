import type { Grid, Moment, Sweep, Tilt, Volume } from './types';

const MOMENTS: Record<string, Moment> = { REF: 'REF', VEL: 'VEL', 'SW ': 'SW', ZDR: 'ZDR', PHI: 'PHI', RHO: 'RHO' };
export const LUT_BINS = 7200;
/** Limits that real files stay well inside, so that a broken or hostile one cannot exhaust memory. */
const MAX_GATES = 2000, MAX_BEAMS = 2000, MAX_SWEEPS = 200, MAX_BYTES = 1e9, MAX_GRIDS = 5e8;

/** Split an archive (or realtime chunk) into bzip2 records. Returns null records if the body is uncompressed. */
export function splitRecords(buf: Uint8Array): { records: Uint8Array[]; raw?: Uint8Array } {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const isVol = buf.length > 24 && ((buf[0] === 65 && buf[1] === 82) || String.fromCharCode(...buf.subarray(0, 8)) === 'ARCHIVE2');
  let p = isVol ? 24 : 0;
  const bz = (o: number) => buf[o] === 66 && buf[o + 1] === 90 && buf[o + 2] === 104;
  if (!bz(p + 4)) return { records: [], raw: buf.subarray(p) };
  const records: Uint8Array[] = [];
  while (p + 7 < buf.length) {
    const len = Math.abs(dv.getInt32(p));
    p += 4;
    if (!len || !bz(p)) break;
    records.push(buf.subarray(p, Math.min(p + len, buf.length)));
    p += len;
  }
  return { records };
}

interface Radial {
  az: number; el: number; num: number; time: number; status: number; nyq: number;
  m: Partial<Record<Moment, { gates: number; first: number; spacing: number; scale: number; offset: number; at: number; wide: boolean; b: Uint8Array }>>;
}
const epoch = (day: number, ms: number) => (day - 1) * 86400000 + ms;

/** Commanded elevation of every cut, from a volume coverage pattern message (type 5) whose body starts at q. */
function scanTable(dv: DataView, q: number): number[] | null {
  if (q + 22 > dv.byteLength) return null;
  const n = dv.getUint16(q + 6);
  if (n < 1 || n > 32 || q + 22 + n * 46 > dv.byteLength) return null;
  return Array.from({ length: n }, (_, i) => { const a = (dv.getUint16(q + 22 + i * 46) * 180) / 32768; return a > 180 ? a - 360 : a; });
}
/** Next offset at or after o that looks like a radial (type 31), or -1. Finds the thread again after damage. */
function nextRadial(b: Uint8Array, dv: DataView, o: number): number {
  for (; o + 100 < b.length; o += 2) {
    if (b[o + 15] !== 31) continue;
    const size = dv.getUint16(o + 12) * 2, q = o + 28, az = dv.getFloat32(q + 12), el = dv.getFloat32(q + 24), nb = dv.getUint16(q + 30);
    if (size >= 64 && o + 12 + size <= b.length && az >= 0 && az <= 360.01 && el > -5 && el < 91 && nb > 0 && nb < 21 && b[q] > 64 && b[q] < 91) return o;
  }
  return -1;
}

/** Assemble decompressed message buffers into a volume. Tolerates partial (still-scanning) volumes. */
/** Degrees a run of beams covers. Counting beams is not enough: a full turn is 360 of them or 720, depending on the scan. */
export function swept(az: ArrayLike<number>): number {
  let sum = 0; for (let i = 1; i < az.length; i++) { const d = Math.abs(((az[i] - az[i - 1] + 540) % 360) - 180); if (d < 3) sum += d; }
  return az.length > 1 ? sum + sum / (az.length - 1) : 0;
}
export function assemble(id: string, bufs: Uint8Array[], fallback: Volume['site']): Volume {
  let vcp = 0, site = fallback, table: number[] | null = null, bytes = 0;
  const groups: Radial[][] = [];
  let cur: Radial[] | null = null;

  for (const b of bufs) {
    if ((bytes += b.length) > MAX_BYTES) break;
    let radials = false;
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    let o = 0;
    while (o + 28 < b.length) {
      const size = dv.getUint16(o + 12) * 2, type = b[o + 15], q = o + 28;
      let rad: Radial | null = null;
      if (type === 31) {
        radials = true;
        if (o + 12 + size > b.length || size < 64) { if ((o = nextRadial(b, dv, o + 2)) < 0) break; continue; }
        rad = {
          time: epoch(dv.getUint16(q + 8), dv.getUint32(q + 4)), az: dv.getFloat32(q + 12), status: b[q + 21],
          num: b[q + 22], el: dv.getFloat32(q + 24), nyq: 0, m: {},
        };
        const nb = Math.min(dv.getUint16(q + 30), 10);
        for (let i = 0; i < nb; i++) {
          if (q + 36 + i * 4 > b.length) break;
          const ptr = dv.getUint32(q + 32 + i * 4);
          if (!ptr || q + ptr + 28 > b.length) continue;
          const c = q + ptr, name = String.fromCharCode(b[c + 1], b[c + 2], b[c + 3]);
          if (name === 'VOL') {
            if (c + 42 > b.length) continue;
            let lat = dv.getFloat32(c + 8), lon = dv.getFloat32(c + 12);
            // Terminal radars gave their position in thousandths of a degree until late 2021
            if (Math.abs(lat) > 90 || Math.abs(lon) > 180) { lat /= 1000; lon /= 1000; }
            vcp = dv.getUint16(c + 40);
            // Ground height plus tower height. Terminal radars (patterns 80 and 90) put the antenna height in both.
            const ground = dv.getInt16(c + 16), tower = dv.getUint16(c + 18);
            if (Math.abs(lat) > 1 && Math.abs(lon) > 1 && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) site = { lat, lon, alt: (vcp === 80 || vcp === 90) && ground === tower ? ground : ground + tower };
          } else if (name === 'RAD') rad.nyq = dv.getInt16(c + 16) / 100;
          else {
            const k = MOMENTS[name];
            if (!k) continue;
            const wide = b[c + 19] === 16, gates = dv.getUint16(c + 8);
            if (gates > MAX_GATES || c + 28 + gates * (wide ? 2 : 1) > b.length || !dv.getUint16(c + 12) || !(Math.abs(dv.getFloat32(c + 20)) > 0)) continue;
            rad.m[k] = {
              gates, first: dv.getInt16(c + 10) / 1000, spacing: dv.getUint16(c + 12) / 1000,
              scale: dv.getFloat32(c + 20), offset: dv.getFloat32(c + 24), at: c + 28, wide, b,
            };
          }
        }
        o += 12 + size;
      } else {
        if (type === 5) table ??= scanTable(dv, q);
        // Radials vary in length, so a stray message among them says nothing about where the next one starts
        if (radials && type !== 1) { if ((o = nextRadial(b, dv, o + 2)) < 0) break; continue; }
        if (type === 1 && q + 100 < b.length) {
          rad = {
            time: epoch(dv.getUint16(q + 4), dv.getUint32(q)), az: (dv.getUint16(q + 8) * 180) / 32768, status: dv.getUint16(q + 12),
            el: (dv.getUint16(q + 14) * 180) / 32768, num: dv.getUint16(q + 16), nyq: dv.getInt16(q + 60) / 100, m: {},
          };
          vcp = dv.getUint16(q + 44);
          const r0 = dv.getInt16(q + 18) / 1000, d0 = dv.getInt16(q + 20) / 1000, rs = dv.getUint16(q + 22) / 1000, ds = dv.getUint16(q + 24) / 1000;
          const nr = dv.getUint16(q + 26), nd = dv.getUint16(q + 28), rp = dv.getUint16(q + 36), vp = dv.getUint16(q + 38), wp = dv.getUint16(q + 40);
          const vs = dv.getUint16(q + 42) === 4 ? 1 : 2;
          if (rp && nr && nr <= MAX_GATES && rs > 0) rad.m.REF = { gates: nr, first: r0, spacing: rs, scale: 2, offset: 66, at: q + rp, wide: false, b };
          const dop = nd > 0 && nd <= MAX_GATES && ds > 0;
          if (vp && dop) rad.m.VEL = { gates: nd, first: d0, spacing: ds, scale: vs, offset: 129, at: q + vp, wide: false, b };
          if (wp && dop) rad.m.SW = { gates: nd, first: d0, spacing: ds, scale: 2, offset: 129, at: q + wp, wide: false, b };
        }
        o += 2432;
      }
      if (!rad || !(rad.az >= 0 && rad.az <= 360.01) || !Number.isFinite(rad.el)) continue;
      if (!cur || cur[0].num !== rad.num || rad.status === 0 || rad.status === 3) groups.push((cur = []));
      if (cur.length < MAX_BEAMS) cur.push(rad);
    }
  }

  const sweeps: Sweep[] = [];
  let held = 0;
  for (let g of groups) {
    if (g.length < 8) continue;
    if (sweeps.length >= MAX_SWEEPS || held > MAX_GRIDS) break;
    const last = g[g.length - 1];
    // An end-of-sweep mark is not proof: beams may have been lost on the way there
    const complete = swept(g.map((x) => x.az)) >= 355;
    const t0 = g[0].time, els = g.map((r) => r.el).sort((a, b) => a - b), el = els[els.length >> 1];
    g = [...g].sort((a, b) => a.az - b.az);
    const n = g.length, az = Float32Array.from(g, (r) => r.az);
    const grids: Sweep['grids'] = {};
    for (const k of Object.values(MOMENTS)) {
      const ref = g.find((r) => r.m[k])?.m[k];
      if (!ref) continue;
      let gates = 0;
      for (const r of g) gates = Math.max(gates, r.m[k]?.gates ?? 0);
      const data = ref.wide ? new Uint16Array(n * gates) : new Uint8Array(n * gates);
      for (let i = 0; i < n; i++) {
        const m = g[i].m[k];
        if (!m) continue;
        if (!m.wide) data.set(m.b.subarray(m.at, m.at + m.gates), i * gates);
        else for (let j = 0, a = m.at, d = i * gates; j < m.gates; j++, a += 2) data[d++] = (m.b[a] << 8) | m.b[a + 1];
      }
      held += data.byteLength;
      grids[k] = { gates, first: ref.first, spacing: ref.spacing, scale: ref.scale, offset: ref.offset, data } satisfies Grid;
    }
    if (!Object.keys(grids).length) continue;
    const seen = new Map<number, number>();
    for (const r of g) seen.set(r.nyq, (seen.get(r.nyq) ?? 0) + 1);
    const nyq = [...seen].reduce((a, x) => (x[1] > a[1] ? x : a))[0], want = table?.[g[0].num - 1];
    sweeps.push({
      index: sweeps.length, el, n, time: t0, end: last.time, nyq, complete, az, grids,
      ...(want !== undefined && Math.abs(want - el) < 0.5 && { cmd: want }),
      ...(seen.size > 1 && { nyqs: Float32Array.from(g, (r) => r.nyq) }),
    });
  }
  return { id, vcp, time: sweeps[0]?.time ?? 0, site, sweeps };
}

/** Azimuth bin -> fractional radial position, so uneven or missing radials land where they were scanned. */
export function azLut(s: Pick<Sweep, 'az' | 'n'> & { lut?: Float32Array }): Float32Array {
  if (s.lut) return s.lut;
  const { az, n } = s, lut = new Float32Array(LUT_BINS), maxGap = Math.max(1.6, (360 / Math.max(n, 180)) * 1.8);
  let i = 0;
  for (let b = 0; b < LUT_BINS; b++) {
    const a = ((b + 0.5) * 360) / LUT_BINS;
    while (i < n && az[i] <= a) i++;
    const lo = (i - 1 + n) % n, hi = i % n;
    const dl = (a - az[lo] + 360) % 360, dh = (az[hi] - a + 360) % 360, gap = dl + dh;
    lut[b] = gap > maxGap ? (Math.min(dl, dh) < 0.55 ? (dl < dh ? lo : hi) : -1) : lo + dl / (gap || 1);
  }
  return (s.lut = lut);
}

/**
 * Group sweeps into tilts; split cuts and repeated low-level scans share a tilt. Some radars scan 0.3 and 0.5 degrees, or even
 * 0.4 and 0.48, as separate tilts. The measured angle wanders too much to tell those apart, so the commanded one decides if known.
 */
export function tiltsOf(v: Volume): Tilt[] {
  const t: (Tilt & { cmd?: number })[] = [];
  for (const s of v.sweeps) {
    const hit = t.find((x) => (x.cmd !== undefined && s.cmd !== undefined ? Math.abs(x.cmd - s.cmd) < 0.03 : Math.abs(x.el - s.el) < 0.21));
    if (hit) hit.sweeps.push(s.index); else t.push({ el: s.cmd ?? s.el, sweeps: [s.index], cmd: s.cmd });
  }
  return t.map(({ el, sweeps }) => ({ el, sweeps })).sort((a, b) => a.el - b.el);
}

const filled = new WeakMap<Grid, number>();
/** Number of gates holding a value, not counting empty and range folded ones. */
function measured(g: Grid): number {
  let c = filled.get(g);
  if (c === undefined) { c = 0; for (let i = 0; i < g.data.length; i++) if (g.data[i] > 1) c++; filled.set(g, c); }
  return c;
}
/**
 * The scans of a tilt worth showing for a moment, oldest first: one for each time the antenna came to this tilt.
 * One visit can take several turns: a long-range one then a Doppler one, or several pulse rates in a row (pattern 121).
 * Those are not newer versions of each other, so one stands for the visit: for wind the turn with most gates filled, since a
 * long reach can be mostly range folded, and for everything else the long-range turn. Unfinished scans are returned only when there is nothing else.
 */
export function passesFor(v: Volume, t: Tilt, m: Moment): Sweep[] {
  const visits: Sweep[][] = [];
  let prev: Sweep | undefined;
  for (const i of t.sweeps) {
    const s = v.sweeps[i];
    if (!prev || i !== prev.index + 1 || (prev.grids.VEL && !s.grids.VEL)) visits.push([]);
    visits[visits.length - 1].push((prev = s));
  }
  const best = visits.flatMap((all) => {
    let c = all.filter((s) => s.grids[m]);
    if (c.some((s) => s.complete)) c = c.filter((s) => s.complete);
    const wind = m === 'VEL' || m === 'SW', worth = (s: Sweep) => { const g = s.grids[m]!; return wind ? measured(g) : g.first + g.gates * g.spacing; };
    if (!wind && c.some((s) => !s.grids.VEL)) c = c.filter((s) => !s.grids.VEL);
    return c.length > 1 ? [c.reduce((a, s) => (worth(s) > worth(a) ? s : a))] : c;
  });
  const done = best.filter((s) => s.complete);
  return done.length ? done : best;
}
