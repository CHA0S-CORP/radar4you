/** Which surrounding data belongs to a frame, and how to say what is there. Kept free of the map and the network so it can be tested. */
import type { FeedId } from './mosaic';
export const MIN = 60000;
/** Oldest neighbour scan that still belongs to time t. Live files only appear once a scan has finished, which adds up to ten minutes. */
export const nearFits = (scan: number, t: number, live: boolean) => scan <= t && t - scan < (live ? 25 : 15) * MIN;
/** A live radar that has been silent for this long is shown with its surroundings from the same time, not from now. */
export const SILENT = 20 * MIN;
export const isSilent = (end: number | undefined, now: number) => end !== undefined && now - end > SILENT;
/** How many neighbours a loop can carry for products without a composite. Each costs about 2 MB to download and 1.4 MB to keep, per scan. */
export const loopRadars = (frames: number, small: boolean) => (small ? 0 : Math.min(6, Math.floor(40 / Math.max(1, frames))));
export const ago = (ms: number) => { const m = Math.round(ms / MIN); return m < 90 ? `${m} min` : m < 2880 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${Math.floor(m / 1440)} days`; };

export type Part = 'off' | 'ok' | 'loading' | 'failed' | 'none' | 'held';
export interface Around { /** All national products on screen together, and each by itself. */ mosaic: Part; feeds: Partial<Record<FeedId, Part>>; /** Zoomed out past nearby radars, so only national products cover the map. */ wide: boolean; near: Part; lightning: Part; /** Loaded and wanted scans while a loop is getting ready. */ done: number; of: number; silent: number | null }
export const QUIET: Around = { mosaic: 'off', feeds: {}, wide: false, near: 'off', lightning: 'off', done: 0, of: 0, silent: null };
/** Line under the caption: what is missing around the selected radar, or nothing. */
export function missing(a: Around, near: boolean, mosaic: boolean): string {
  const by = (p: Part) => [mosaic && a.mosaic === p && 'national composite', near && a.near === p && 'nearby radars', a.lightning === p && 'lightning'].filter(Boolean).join(', '), up = (s: string) => s && s[0].toUpperCase() + s.slice(1), out: string[] = [];
  const l = by('loading'), f = by('failed'), n = by('none'), h = by('held');
  if (l) out.push(`Loading ${l}${a.of > 1 ? `, ${a.done} of ${a.of} scans` : ''}`); if (f) out.push(`${up(f)} could not be loaded, trying again`); if (n) out.push(`No ${n} for this time`); if (h) out.push(`${up(h)} hidden while playing`);
  return out.join('. ');
}
export const olderBy = (have: { time: number }[], t: number) => { const o = Math.max(0, ...have.map((n) => t - n.time)); return o > 5 * MIN ? `, up to ${Math.round(o / MIN)} min older` : ''; };

/** When scan `i` will have ended, while only its first part is here: shortly before the next one begins, or as long after its start as its neighbours are apart. */
export function likelyEnd(times: number[], i: number, pause = 12000): number {
  const next = times[i + 1]; if (next - times[i] < 15 * 60000) return Math.max(times[i], next - pause);
  const gaps = times.slice(1).map((t, k) => t - times[k]).filter((g) => g > 0 && g < 15 * 60000).sort((a, b) => a - b); return gaps.length ? times[i] + Math.max(0, gaps[gaps.length >> 1] - pause) : times[i];
}
