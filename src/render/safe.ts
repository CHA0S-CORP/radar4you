/**
 * Color tables that stay readable with red-green or blue-yellow color blindness. Every step differs in lightness as well
 * as hue: stronger echo and higher correlation are lighter, and wind gets lighter in both directions away from a gray zero.
 */
import type { Palette, ProductId, Stop } from './palettes';

const NAME = 'Color-blind safe';
const ramp = (list: [v: number, color: string, alpha?: number][]): Stop[] => list.map(([v, c, a = 255]) => ({ v, c: [...[1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)), a] }));

/** Blue for light rain, through gray, to tan, yellow and near white for hail cores. */
export const SAFE_REF: Palette = { name: NAME, units: 'dBZ', factor: 1, rf: [92, 74, 120, 210], stops: ramp([
  [-10, '#2b1b5a', 0], [5, '#2b1b5a', 130], [15, '#244893', 215], [25, '#4d66c8'], [35, '#738696'], [45, '#d39460'], [55, '#dac126'], [65, '#f0e994'], [75, '#fcffec'], [80, '#ffffff'],
]) };
/** Toward the radar is blue, away is orange. Range folding is a light gray that no wind speed uses. */
export const SAFE_VEL: Palette = { name: NAME, units: 'kt', factor: 1.943844, rf: [165, 165, 165, 210], stops: ramp([
  [-140, '#f2fbff'], [-100, '#bce3fd'], [-80, '#80c4ff'], [-60, '#499bde'], [-40, '#2675d2'], [-20, '#245d94'], [0, '#474747'], [20, '#9b4c14'], [40, '#bd680d'], [60, '#e38615'], [80, '#ffb852'], [100, '#fddaa3'], [140, '#fdf7e4'],
]) };
/** Debris and other mixed targets are dark, even rain and snow are light. */
export const SAFE_RHO: Palette = { name: NAME, units: '', factor: 1, rf: [92, 74, 120, 210], stops: ramp([
  [0.2, '#1d0f36'], [0.45, '#3a1d63'], [0.65, '#43408c'], [0.8, '#35668f'], [0.9, '#26888d'], [0.95, '#3aad7c'], [0.97, '#7fc754'], [0.99, '#e6e650'], [1.05, '#fffde0'],
]) };
/** Every product these cover, ready to merge into `palettes`. */
export const SAFE: Partial<Record<ProductId, Palette>> = { REF: SAFE_REF, CREF: SAFE_REF, VELD: SAFE_VEL, SRV: SAFE_VEL, VEL: SAFE_VEL, RHO: SAFE_RHO };
