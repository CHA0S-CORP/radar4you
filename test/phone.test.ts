import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { LL } from '../src/state';

// The parts of the page these modules look for while loading
beforeAll(() => { vi.stubGlobal('Worker', class { postMessage() {} addEventListener() {} terminate() {} }); vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} })); });
const north = (a: LL, km: number): LL => [a[0] + km / 111.2, a[1]];

describe('the tutorial on a phone', () => {
  it('points tips only at controls that a phone shows', async () => {
    const { tipsFor } = await import('../src/ui/mobile'), { LESSONS } = await import('../src/learn/lessons');
    const all = LESSONS.flatMap((l) => l.checks).filter((c) => c.tips); expect(all.length).toBeGreaterThan(5);
    for (const c of all) {
      const here = tipsFor(c.tips!, true); expect(tipsFor(c.tips!, false)).toEqual(c.tips); expect(here.length, c.ask).toBeGreaterThan(0);
      for (const t of here) { expect(['products', 'play', 'measure', 'map']).toContain(t.on); expect(t.phone ?? t.say, c.ask).not.toMatch(/left map|right one|four maps|orange border|left, wind/i); }
    }
  });
  it('gives a finger more reach than a mouse, and less when zoomed in', async () => {
    const { fingerKm } = await import('../src/ui/mobile');
    expect(fingerKm(37, 7)).toBeCloseTo(10.7, 1); expect(fingerKm(37, 10)).toBeCloseTo(fingerKm(37, 7) / 8, 5);
  });
  it('counts a near miss by a finger, but never over a wrong place that is nearer', async () => {
    const { landed } = await import('../src/ui/MapQuiz'), at: LL = [36.4, -93], q = { answer: [{ at, km: 4 }], near: [{ at: north(at, 12), km: 5, say: 'Other storm' }] };
    expect(landed(q, north(at, 3)).hit).toBe(true); expect(landed(q, north(at, 6)).hit).toBe(false); expect(landed(q, north(at, 5), 8).hit).toBe(true); expect(landed(q, north(at, -9), 8).hit).toBe(false);
    const other = landed(q, north(at, 7.5), 8); expect(other.hit).toBe(false); expect(other.close?.say).toBe('Other storm');
  });
  it('uses the same widths in the styles as in the code', async () => {
    const { readFileSync } = await import('node:fs'), { COMPACT } = await import('../src/ui/mobile');
    for (const f of ['learn', 'mobile']) expect(readFileSync(new URL(`../src/styles/${f}.css`, import.meta.url), 'utf8')).toContain(`@media ${COMPACT}`);
    // Browsers drop a whole rule when :has() sits inside :has()
    expect(readFileSync(new URL('../src/styles/learn.css', import.meta.url), 'utf8')).not.toMatch(/:has\([^)]*:has\(/);
  });
});
