export const RE = 6371;
export const RE43 = (RE * 4) / 3;
export const D2R = Math.PI / 180;

/** Beam-centre height (km above radar) at slant range r (km). */
export const beamHeight = (r: number, elDeg: number) =>
  Math.sqrt(r * r + RE43 * RE43 + 2 * r * RE43 * Math.sin(elDeg * D2R)) - RE43;
/** Slant range (km) for ground distance s (km). */
export const slantRange = (s: number, elDeg: number) => {
  const p = s / RE43;
  return (RE43 * Math.sin(p)) / Math.cos(elDeg * D2R + p);
};
export function rangeAz(lat0: number, lon0: number, lat: number, lon: number) {
  const a = lat0 * D2R, b = lat * D2R, dl = (lon - lon0) * D2R, sl = Math.sin(dl / 2), sp = Math.sin((b - a) / 2);
  const h = sp * sp + Math.cos(a) * Math.cos(b) * sl * sl;
  const s = 2 * RE * Math.asin(Math.min(1, Math.sqrt(h)));
  const az = Math.atan2(Math.sin(dl) * Math.cos(b), Math.sin(b - a) + 2 * Math.sin(a) * Math.cos(b) * sl * sl) / D2R;
  return { s, az: (az + 360) % 360 };
}
export function destination(lat0: number, lon0: number, s: number, azDeg: number): [lat: number, lon: number] {
  const d = s / RE, a = lat0 * D2R, t = azDeg * D2R;
  const lat = Math.asin(Math.sin(a) * Math.cos(d) + Math.cos(a) * Math.sin(d) * Math.cos(t));
  const lon = lon0 * D2R + Math.atan2(Math.sin(t) * Math.sin(d) * Math.cos(a), Math.cos(d) - Math.sin(a) * Math.sin(lat));
  return [lat / D2R, lon / D2R];
}
