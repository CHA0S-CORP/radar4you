/** The parts of picture and animation making that need no page: what a map should be showing, and how times are written. */
import { between, hm, when } from '../time';
import type { FieldGrid } from '../radar/types';
import { loopWords } from './loopWords';
import { isColumn, type ProductId } from '../render/palettes';

interface Shot { frames: { id: string; rev: number; full?: boolean }[]; index: number; envRev: number; panes: { product: ProductId; el: number; pass: number }[] }
/** Names exactly what map `i` should be drawing. While its last drawing has another name, the map is behind. */
export function paneKey(s: Shot, i: number): string { const f = s.frames[s.index], p = s.panes[i]; return [f?.id, f?.rev, s.envRev, p.product, p.el, p.pass].join('|'); }
/** What a map last put on screen: the request it answers, the scan it came from and the data itself. */
export interface Drawn { want: string; scan: string; grid: FieldGrid | null }

/** A whole scan takes minutes, so views built from all of it carry its start and end. */
export const span = between;
/** Tilt and time of the sweep on a map, which can be minutes after the scan began. */
export const stamp = (g: FieldGrid, id: ProductId, scan?: { time: number; end: number }) => loopWords(g)?.line ?? (isColumn(id) ? `Whole column, ${scan ? between(scan.time, scan.end) : when(g.time)}` : `${(g.nominal ?? g.el).toFixed(1)}° tilt, ${when(g.time)}`);

export type Why = 'could not be loaded' | 'had not finished arriving' | 'could not be drawn' | 'left the list while newer scans arrived';
/** One plain sentence about scans that are missing from an animation, or nothing when it has them all. */
export function leftOut(list: { time: number; why: Why }[]): string {
  if (!list.length) return '';
  const by = new Map<Why, number[]>(); for (const x of list) by.set(x.why, [...(by.get(x.why) ?? []), x.time]);
  const times = (t: number[]) => { const h = t.map(hm); return h.length > 4 ? `${h.length} from ${h[0]} to ${h[h.length - 1]}` : h.length > 1 ? `${h.slice(0, -1).join(', ')} and ${h[h.length - 1]}` : h[0]; };
  return `${list.length} scan${list.length > 1 ? 's were' : ' was'} left out: ${[...by].map(([why, t]) => `${times(t)} ${why}`).join('; ')}.`;
}
