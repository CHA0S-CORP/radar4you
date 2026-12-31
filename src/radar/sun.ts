const R = Math.PI / 180, wrap = (d: number) => ((d % 360) + 360) % 360;

/** Where the sun is: azimuth clockwise from north and elevation above the horizon, both in degrees.
 *  Low-precision solar coordinates from the Astronomical Almanac (about 0.01 degree, 1950 to 2050), with standard refraction near and above the horizon. */
export function sunPosition(timeMs: number, lat: number, lon: number): { az: number; el: number } {
  const n = timeMs / 86400000 - 10957.5; // days since 2000-01-01 12:00 UTC
  const L = 280.46 + 0.9856474 * n, g = (357.528 + 0.9856003 * n) * R;
  const lam = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * R, eps = (23.439 - 4e-7 * n) * R;
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lam), Math.cos(lam)) / R, dec = Math.asin(Math.sin(eps) * Math.sin(lam));
  const ha = (wrap(280.46062 + 360.98564737 * n + lon - ra + 180) - 180) * R, f = lat * R;
  const el = Math.asin(Math.sin(f) * Math.sin(dec) + Math.cos(f) * Math.cos(dec) * Math.cos(ha)) / R;
  const az = wrap(Math.atan2(-Math.sin(ha) * Math.cos(dec), Math.sin(dec) * Math.cos(f) - Math.cos(dec) * Math.sin(f) * Math.cos(ha)) / R);
  const lift = el > -0.575 ? 1.02 / Math.tan((el + 10.3 / (el + 5.11)) * R) / 60 : 0;
  return { az, el: el + lift };
}

/** The same calendar day at the longitude's own mean solar time, `hour` in 0..24. */
export function atSolarHour(timeMs: number, lon: number, hour: number): number {
  const shift = (lon / 15) * 3600000, day = Math.floor((timeMs + shift) / 86400000) * 86400000;
  return day + hour * 3600000 - shift;
}
export const solarHour = (timeMs: number, lon: number) => ((((timeMs / 3600000 + lon / 15) % 24) + 24) % 24);
