import { expect, it } from 'vitest';
import { analyse } from '../src/data/sounding';

// Warm moist boundary layer under steep lapse rates; winds only at a few levels, veering and strengthening
const temp = (km: number) => (km < 12 ? 28 - 7 * km : -56), pres = (km: number) => 1000 * Math.exp(-km / 7.8);
const winds: Record<number, [number, number]> = { 0: [160, 12], 1: [180, 25], 3: [220, 35], 6: [245, 50], 10: [255, 70] };
const rows = Array.from({ length: 33 }, (_, i) => i * 0.5).map((km) => ({ pres: pres(km), hght: km * 1000, tmpc: temp(km), dwpc: km <= 1 ? 21 - km : temp(km) - 12, drct: winds[km]?.[0] ?? null, sknt: winds[km]?.[1] ?? null }));

it('derives a severe environment from sparse winds', () => {
  const s = analyse('TEST', 0, rows, 0.3)!;
  expect(s.h0).toBeCloseTo(4, 1); expect(s.h20).toBeCloseTo(48 / 7, 1); expect(s.env.h0).toBeCloseTo(3.7, 1);
  expect(s.cape).toBeGreaterThan(1000); expect(s.cape).toBeLessThan(6000);
  expect(s.srh3).toBeGreaterThan(50); expect(s.shr6 / 0.514).toBeGreaterThan(35);
  expect(s.hodo.length).toBe(41);
  // Right mover deviates to the right of the shear vector, i.e. slower and more easterly-tracking than the mean wind
  expect(s.right.v).toBeLessThan(s.mean.v);
});
it('gives up on a balloon that reported too little', () => expect(analyse('TEST', 0, rows.slice(0, 5), 0)).toBeNull());
