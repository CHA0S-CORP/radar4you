import { describe, expect, it } from 'vitest';
import { Sampler } from '../src/radar/derive';
import { atSolarHour, solarHour, sunPosition } from '../src/radar/sun';

describe('sunPosition', () => {
  it('matches the worked example in the NREL solar position paper', () => {
    // Reda & Andreas 2004: 2003-10-17 12:30:30 UTC-7, Golden CO. Zenith 50.11162, azimuth 194.34024
    const p = sunPosition(Date.UTC(2003, 9, 17, 19, 30, 30), 39.742476, -105.1786);
    expect(Math.abs(p.el - (90 - 50.11162))).toBeLessThan(0.03); expect(Math.abs(p.az - 194.34024)).toBeLessThan(0.03);
  });
  it('puts the afternoon sun in the southwest over Moore on 20 May 2013', () => {
    const p = sunPosition(Date.UTC(2013, 4, 20, 20, 21), 35.33, -97.49);
    expect(p.el).toBeGreaterThan(58); expect(p.el).toBeLessThan(63); expect(p.az).toBeGreaterThan(240); expect(p.az).toBeLessThan(252);
  });
  it('rises in the east, sets in the west and is down at midnight', () => {
    const day = Date.UTC(2024, 2, 20, 12), at = (h: number) => sunPosition(atSolarHour(day, -94, h), 41, -94);
    expect(Math.abs(at(6.12).az - 90)).toBeLessThan(3); expect(Math.abs(at(18.12).az - 270)).toBeLessThan(3); expect(Math.abs(at(6.12).el)).toBeLessThan(2); expect(at(0).el).toBeLessThan(-40);
  });
  it('is overhead at the subsolar point and due north at noon south of it', () => {
    expect(sunPosition(Date.UTC(2024, 5, 20, 12, 2), 23.44, 0).el).toBeGreaterThan(89); expect(Math.min(sunPosition(Date.UTC(2024, 5, 20, 12, 2), -30, 0).az, 360 - sunPosition(Date.UTC(2024, 5, 20, 12, 2), -30, 0).az)).toBeLessThan(2);
  });
  it('round-trips solar hours', () => { const t = Date.UTC(2021, 11, 11, 3, 32); expect(solarHour(atSolarHour(t, -88.6, 17.5), -88.6)).toBeCloseTo(17.5, 6); expect(Math.abs(atSolarHour(t, -88.6, solarHour(t, -88.6)) - t)).toBeLessThan(2); });
});

describe('Sampler.smooth', () => {
  const s = Object.create(Sampler.prototype) as Sampler, lut = Float32Array.from({ length: 7200 }, (_, i) => ((i + 0.5) / 7200) * 4);
  const layer = (data: number[]) => ({ el: 0, n: 4, lut, g: { gates: 3, first: 0, spacing: 1, scale: 1, offset: 0, data: Uint16Array.from(data) } }) as never;
  it('blends between gates and radials', () => {
    const l = layer([10, 20, 30, 30, 40, 50, 10, 20, 30, 30, 40, 50]);
    expect(s.smooth(l, 0.5, 0, NaN)).toBeCloseTo(15, 1); expect(s.smooth(l, 1, 45, NaN)).toBeCloseTo(30, 0);
  });
  it('fades to the missing value, or ignores empty gates', () => {
    const l = layer([0, 40, 0, 0, 40, 0, 0, 40, 0, 0, 40, 0]);
    expect(s.smooth(l, 0.5, 0, -10)).toBeCloseTo(15, 1); expect(s.smooth(l, 0.5, 0, NaN)).toBeCloseTo(40, 3); expect(s.smooth(layer(Array(12).fill(0)), 0.5, 0, -10)).toBeNaN();
  });
});
