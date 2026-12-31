/** Names the counties under a warning outline. Archived warnings come without them, and a list of identical titles cannot be told apart. */
import { feature } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import countiesUrl from 'us-atlas/counties-10m.json?url';
import { contains, type Hazard } from './hazards';

type Rings = Hazard['rings'];
export interface County { name: string; state: string; rings: Rings; box: [w: number, s: number, e: number, n: number] }
const FIPS: Record<string, string> = Object.fromEntries('01AL 02AK 04AZ 05AR 06CA 08CO 09CT 10DE 11DC 12FL 13GA 15HI 16ID 17IL 18IN 19IA 20KS 21KY 22LA 23ME 24MD 25MA 26MI 27MN 28MS 29MO 30MT 31NE 32NV 33NH 34NJ 35NM 36NY 37NC 38ND 39OH 40OK 41OR 42PA 44RI 45SC 46SD 47TN 48TX 49UT 50VT 51VA 53WA 54WV 55WI 56WY 60AS 66GU 69MP 72PR 78VI'.split(' ').map((x) => [x.slice(0, 2), x.slice(2)]));
const boxOf = (rs: Rings): County['box'] => { let w = 180, s = 90, e = -180, n = -90; for (const r of rs) for (const [x, y] of r) { if (x < w) w = x; if (x > e) e = x; if (y < s) s = y; if (y > n) n = y; } return [w, s, e, n]; };
export function readCounties(t: Topology<{ counties: GeometryCollection<{ name: string }> }>): County[] {
  return feature(t as never, t.objects.counties as never as GeometryCollection<{ name: string }>).features.map((f) => { const g = f.geometry as GeoJSON.Polygon | GeoJSON.MultiPolygon, rings = (g.type === 'Polygon' ? g.coordinates : g.coordinates.flat()) as Rings; return { name: f.properties.name, state: FIPS[String(f.id).slice(0, 2)] ?? '', rings, box: boxOf(rings) }; });
}
/** The area in the form the live service uses, "Cleveland, OK; McClain, OK", with the county covering the most ground first. */
export function areaOf(rs: Rings, all: County[]): string {
  const [w, s, e, n] = boxOf(rs), near = all.filter((c) => c.box[0] <= e && c.box[2] >= w && c.box[1] <= n && c.box[3] >= s), hits = new Map<County, number>(), N = 14; let total = 0;
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const lon = w + ((i + 0.5) / N) * (e - w), lat = s + ((j + 0.5) / N) * (n - s); if (!contains(rs, lat, lon)) continue; total++;
    const c = near.find((q) => lon >= q.box[0] && lon <= q.box[2] && lat >= q.box[1] && lat <= q.box[3] && contains(q.rings, lat, lon)); if (c) hits.set(c, (hits.get(c) ?? 0) + 1);
  }
  return [...hits].filter(([, k]) => k / total > 0.03).sort((a, b) => b[1] - a[1]).map(([c]) => `${c.name}, ${c.state}`).join('; ');
}
let list: Promise<County[]> | undefined;
export const loadCounties = () => (list ??= fetch(countiesUrl).then((r) => { if (!r.ok) throw new Error(`County names answered ${r.status}`); return r.json(); }).then(readCounties).catch((e) => { list = undefined; throw e; }));
