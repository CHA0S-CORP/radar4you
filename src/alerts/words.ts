/** Plain wording for times, distances and sizes. */
import { hm, when } from '../time';
/** A clock time. The zone is named only when it is not the reader's own. */
export const clock = (t: number) => { const w = when(t); return w.endsWith(' UTC') ? w : hm(t); };
const five = (n: number, up: boolean) => (n < 10 ? (up ? Math.ceil(n) : Math.floor(n)) : (up ? Math.ceil(n / 5) : Math.floor(n / 5)) * 5);
/** An honest span, never narrower than what the replays showed: "15 to 25 min". */
export function span([lo, , hi]: [number, number, number]): string { const a = five(lo, false), b = Math.max(five(hi, true), 5); return a < 3 ? `within ${b} min` : `in ${a} to ${Math.max(b, a + 5)} min`; }
export const about = (now: number, min: number) => { const t = now + min * 60000; return clock(min < 10 ? t : Math.round(t / 300000) * 300000); };
export const far = (km: number, mi: boolean) => { const v = mi ? km / 1.609344 : km; return `${v < 1 ? 'less than 1' : Math.round(v)} ${mi ? (Math.round(v) <= 1 ? 'mile' : 'miles') : 'km'}`; };
export const hailSize = (mm: number, mi: boolean) => (mi ? `${(Math.max(1, Math.round((mm / 25.4) * 4)) / 4).toString()} in` : `${Math.max(1, Math.round(mm / 10))} cm`);
export const windSpeed = (ms: number, mi: boolean) => (mi ? `${Math.round((ms * 2.23694) / 5) * 5} mph` : `${Math.round((ms * 3.6) / 10) * 10} km/h`);
export const depth = (mm: number, mi: boolean) => (mi ? `${(Math.round((mm / 25.4) * 2) / 2).toFixed(1).replace('.0', '')} in` : `${Math.round(mm / 5) * 5} mm`);
const WAY = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
export const way = (az: number) => WAY[Math.round(az / 45) % 8];
export const at = (p: { me: boolean; name: string }) => (p.me ? 'your location' : p.name);
