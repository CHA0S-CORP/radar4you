/** Checks on what an agent sends, and rounding for what goes back. Agents guess at arguments, so every message says what would work. */
import type { LL } from '../state';

export type Args = Record<string, unknown>;
export const round = (v: number | null | undefined, digits = 0): number | null => (typeof v === 'number' && Number.isFinite(v) ? +v.toFixed(digits) : null);
export const iso = (t: number | null | undefined): string | null => (typeof t === 'number' && Number.isFinite(t) && t > 0 ? new Date(t).toISOString().slice(0, 19) + 'Z' : null);
export const minutes = (from: number, to: number) => round((to - from) / 60000, 1);
export const distance = (km: number) => ({ km: round(km, 1), mi: round(km / 1.609344, 1) });
export const compass = (deg: number) => ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'][Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];

export function num(a: Args, key: string, lo: number, hi: number, or: number): number;
export function num(a: Args, key: string, lo: number, hi: number, or?: undefined): number | undefined;
export function num(a: Args, key: string, lo: number, hi: number, or?: number): number | undefined {
  const v = a[key]; if (v === undefined || v === null) return or;
  if (typeof v !== 'number' || !(v >= lo && v <= hi)) throw new Error(`${key} must be a number from ${lo} to ${hi}.`);
  return v;
}
export function pick<T extends string>(a: Args, key: string, all: readonly T[]): T | undefined {
  const v = a[key]; if (v === undefined || v === null) return undefined;
  if (!all.includes(v as T)) throw new Error(`${key} must be one of: ${all.join(', ')}.`);
  return v as T;
}
export function flag(a: Args, key: string): boolean | undefined {
  const v = a[key]; if (v === undefined || v === null) return undefined;
  if (typeof v !== 'boolean') throw new Error(`${key} must be true or false.`);
  return v;
}
export function str(a: Args, key: string): string | undefined {
  const v = a[key]; if (v === undefined || v === null) return undefined;
  if (typeof v !== 'string' || !v.trim() || v.length > 200) throw new Error(`${key} must be a short text.`);
  return v.trim();
}
/** A point given as two numbers, or undefined when neither is there. */
export function point(a: Args, lat = 'lat', lon = 'lon'): LL | undefined {
  const y = num(a, lat, -90, 90), x = num(a, lon, -180, 180);
  if (y === undefined && x === undefined) return undefined;
  if (y === undefined || x === undefined) throw new Error(`Give both ${lat} and ${lon}.`);
  return [y, x];
}
/** Times must carry a zone. One without would be read as local time and quietly open the wrong hour. */
export function time(a: Args, key: string): number | undefined {
  const v = str(a, key); if (v === undefined) return undefined;
  const t = /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)$/.test(v) ? Date.parse(v) : NaN;
  if (!Number.isFinite(t)) throw new Error(`${key} must be an ISO 8601 time with a zone, like 2013-05-20T20:16Z.`);
  return t;
}
