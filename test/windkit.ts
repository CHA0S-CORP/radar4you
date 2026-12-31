/** Made-up storms and winds, scanned the way a real radar would: curved beams, folding, noise, coarse steps and gaps. */
import { beamHeight, D2R, destination, RE43, rangeAz } from '../src/radar/geo';
import type { Sweep, Volume } from '../src/radar/types';

export type Air = (lat: number, lon: number, /** km above sea level */ z: number, t: number) => { u: number; v: number; w?: number };
export interface Scan {
  site: Volume['site']; air: Air; els?: number[]; nyq?: number; noise?: number; t0?: number; /** Seconds per tilt. */ per?: number; beams?: number; gates?: number; spacing?: number;
  /** False where there is no echo. Azimuth in degrees, slant range in km. */ echo?: (az: number, r: number, el: number) => boolean;
  /** Last word on the true radial velocity before folding, for clutter and the like. */ bend?: (v: number, az: number, r: number, el: number) => number;
}
export const VCP = [0.5, 0.9, 1.3, 1.8, 2.4, 3.1, 4, 5.1, 6.4, 8, 10, 12.5, 15.6, 19.5];
/** Repeatable normal noise. */
export function dice(seed: number) { let s = seed; const r = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; return () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(6.283185 * r()); }
export function scan(o: Scan): Volume {
  const { site, els = VCP, nyq = 26, noise = 0, t0 = 1.7e12, per = 20, beams = 360, gates = 240, spacing = 0.5 } = o, rnd = dice(7);
  const sweeps = els.map((el, index): Sweep => {
    const az = Float32Array.from({ length: beams }, (_, i) => ((i + 0.5) * 360) / beams), data = new Uint8Array(beams * gates), time = t0 + index * per * 1000;
    for (let i = 0; i < beams; i++) for (let k = 0; k < gates; k++) {
      const r = 2 + k * spacing; if (o.echo && !o.echo(az[i], r, el)) continue;
      const h = beamHeight(r, el), s = RE43 * Math.asin((r * Math.cos(el * D2R)) / (RE43 + h)), [lat, lon] = destination(site.lat, site.lon, s, az[i]);
      // Beam direction at the gate, from the great circle back to the radar
      const to = (rangeAz(lat, lon, site.lat, site.lon).az + 180) * D2R, up = el * D2R + s / RE43, a = o.air(lat, lon, h + site.alt / 1000, time + per * 500);
      let v = (a.u * Math.sin(to) + a.v * Math.cos(to)) * Math.cos(up) + (a.w ?? 0) * Math.sin(up);
      if (o.bend) v = o.bend(v, az[i], r, el);
      if (noise) v += noise * rnd();
      v -= 2 * nyq * Math.round(v / (2 * nyq));
      data[i * gates + k] = Math.max(2, Math.min(255, Math.round(v * 2 + 129)));
    }
    return { index, el, n: beams, time, end: time + per * 1000, nyq, complete: true, az, grids: { VEL: { gates, first: 2, spacing, scale: 2, offset: 129, data } } };
  });
  return { id: 'made-up', vcp: 212, time: t0, site, sweeps };
}
