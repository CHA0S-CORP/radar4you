import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
/* The march shader leaves cloud() early where noise cannot change the answer. This works the whole sum out for every kind of input and checks each way out against it. */
const ss = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
it('never leaves the cloud sum early where the rest of it would have changed the result', () => {
  let thin = 0, clear = 0, solid = 1;
  for (let i = 0; i <= 400; i++) { const s = i / 400, k = ss(0.12, 0.5, s), body = (e: number) => s - (Math.max(e, 0.46) * (1 - k) + e * k) + 0.1;
    for (let a = 0; a <= 80; a++) { const low = (1 - a / 80) * 0.8 - 0.06, high = low + 0.12 + 0.4 * (1 - 0.35 * s), gone = body(low) <= 0, full = body(high) >= 0.126;
      for (const hi of [0, 0.25, 0.5, 0.75, 1]) for (const mi of [0, 0.5, 1]) { const b = Math.min(1, Math.max(0, body((1 - a / 80) * 0.8 + (1 - hi) * 0.4 * (1 - 0.35 * s) + (0.5 - mi) * 0.1) * 8)); if (s < 0.23) thin = Math.max(thin, b); if (gone) clear = Math.max(clear, b); if (full) solid = Math.min(solid, b); } } }
  expect([thin, clear, solid]).toEqual([0, 0, 1]);
});
it('checks the sum the shader really uses', () => {
  const glsl = readFileSync(new URL('../src/render/storm.ts', import.meta.url), 'utf8');
  for (const part of ['d=s-mix(max(e,.46),e,k)+.1', 'k=smoothstep(.12,.5,s)', 'ice<=0.&&s<.23', 'e0=(1.-n.r)*.8-.06, e1=e0+.12+.4*(1.-.35*s)', '>=.126']) expect(glsl).toContain(part);
});
