import { stationById, stations } from '../data/archive';
import { rangeAz } from './geo';
type LL = [number, number];
export const nearestRadar = (at: LL) => stations.filter((s) => s.kind === 'W').map((s) => ({ ...s, d: rangeAz(at[0], at[1], s.lat, s.lon).s })).sort((a, b) => a.d - b.d)[0];
/** Which radar to switch to, if any. Needs a clear gain once under way, so driving along a midpoint does not flip back and forth. */
export function betterRadar(at: LL, station: string, first: boolean): string | null {
  const n = nearestRadar(at), cur = stationById(station), d = cur ? rangeAz(at[0], at[1], cur.lat, cur.lon).s : Infinity;
  return n.id !== station && n.d < 460 && d - n.d > (first ? 0 : 25) ? n.id : null;
}
