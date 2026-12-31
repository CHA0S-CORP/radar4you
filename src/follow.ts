/** Keeps the 3D box on one storm from scan to scan. */
import type { CellScan } from './radar/types';
type LL = [lat: number, lon: number];
export interface Fix { t: number; c: { lat: number; lon: number; u?: number; v?: number } }
const KM = 111.195, kx = (lat: number) => KM * Math.cos((lat * Math.PI) / 180);
/** East and north from a to b, km. */
export const offset = (a: LL, b: LL): [number, number] => [(b[1] - a[1]) * kx(a[0]), (b[0] - a[0]) * KM];
export const shifted = (a: LL, [e, n]: [number, number]): LL => [a[0] + n / KM, a[1] + e / kx(a[0])];
/** Longest gap between two scans to bridge, and longest guess past the last one. */
const GAP = 25 * 60000, GUESS = 15 * 60000;
/** Where a storm is at a moment: where it was seen, between two scans that saw it, or a short way along its path. Null when that would be too much of a guess. */
export function stormAt(track: Fix[], t: number): LL | null {
  let a: Fix | undefined, b: Fix | undefined; for (const f of track) { if (f.t <= t && (!a || f.t > a.t)) a = f; if (f.t >= t && (!b || f.t < b.t)) b = f; }
  if (a && b) { if (a.t === b.t) return [a.c.lat, a.c.lon]; if (b.t - a.t <= GAP) { const k = (t - a.t) / (b.t - a.t); return [a.c.lat + (b.c.lat - a.c.lat) * k, a.c.lon + (b.c.lon - a.c.lon) * k]; } }
  const n = !a ? b : !b ? a : t - a.t < b.t - t ? a : b; if (!n || Math.abs(t - n.t) > GUESS) return null;
  const s = (t - n.t) / 1e6; return shifted([n.c.lat, n.c.lon], [(n.c.u ?? 0) * s, (n.c.v ?? 0) * s]);
}
/** The storm a box is about: the selected one if it is inside, else the strongest one inside. */
export function stormIn<C extends Pick<CellScan, 'lat' | 'lon' | 'vil'> & { id: string }>(cells: C[], at: LL, half: number, picked: string | null): C | null {
  const inside = cells.filter((c) => offset(at, [c.lat, c.lon]).every((x) => Math.abs(x) <= half)); return inside.find((c) => c.id === picked) ?? inside.sort((a, b) => b.vil - a.vil)[0] ?? null;
}
