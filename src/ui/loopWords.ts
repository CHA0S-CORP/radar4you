/** What a loop product covers, in words: the time, and what is missing from it. */
import { between, hm } from '../time';
import type { FieldGrid } from '../radar/types';
import type { SwathGrid } from '../radar/swath';
import type { RainGrid } from '../radar/rain';

type Gap = { from: number; to: number };
/** Scans of the loop that are in or can still come in. */
export const listedTimes = (frames: { time: number; state: string }[]) => frames.filter((f) => f.state !== 'failed').map((f) => f.time);
const gapText = (g: Gap[]) => g.slice(0, 2).map((x) => `${hm(x.from)} to ${hm(x.to)}`).join(' and ') + (g.length > 2 ? ` and ${g.length - 2} more` : '');
/** Null when this grid is not a loop product. `listed` holds the times of scans that are in the loop and can still load: a stretch without them is a real gap, one with them is only not in yet. */
export function loopWords(grid: FieldGrid | null, listed: number[] = []): { line: string; notes: string[] } | null {
  if (!grid || !('scans' in grid)) return null; const split = (l: Gap[], first: number, last: number) => { const due = (x: Gap) => listed.some((t) => t > x.from + 60000 && t < x.to - 60000), ends = listed.filter((t) => t < first - 6 * 60000 || t > last + 6 * 60000).length; return { real: l.filter((x) => !due(x)), late: l.some(due) || ends > 0 }; }, LATE = 'Some scans of this loop are still missing', scans = (n: number) => `${n} scan${n === 1 ? '' : 's'}`;
  if (grid.field === 'RAIN') {
    const g = grid as unknown as RainGrid, { real, late } = split(g.gaps, g.from, g.to);
    return { line: `Rain estimate, ${between(g.from, g.to)}, ${scans(g.scans)}`, notes: [`${Math.round(g.minutes)} of ${Math.round((g.to - g.from) / 60000)} minutes counted`, ...(late ? [LATE] : []), ...(real.length ? [`No scans from ${gapText(real)}, so rain then is not counted`] : []), ...(g.short > 0.02 ? ['Some directions were not scanned the whole time and are too low'] : []), ...(g.sure < 150 ? [`Past ${Math.round(g.sure)} km (${Math.round(g.sure / 1.609)} mi) the beam is in snow or ice, so totals there say little`] : [])] };
  }
  const g = grid as unknown as SwathGrid, { real, late } = split(g.gaps, g.from, g.to);
  return { line: `Highest value, ${between(g.from, g.to)}, ${scans(g.scans)}`, notes: [...(late ? [LATE] : []), ...(g.joined ? ['Between scans it is an estimate'] : []), ...(real.length ? [`No scans from ${gapText(real)}, so nothing is drawn for that time`] : []), ...(g.apart ? ['Some storms are separate marks because their motion is not known'] : []), ...(g.stale ? ['Some scans still use an older sounding'] : [])] };
}
