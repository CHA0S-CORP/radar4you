import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// The parts of the page these modules look for while loading
const kept = new Map<string, string>(); 
beforeAll(() => { vi.stubGlobal('Worker', class { postMessage() {} addEventListener() {} terminate() {} }); vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} })); vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) }); });
beforeEach(() => { kept.clear(); vi.resetModules(); });

describe('the bars around the map', () => {
  it('keeps the product list folded between visits, and falls back when what was kept is broken', async () => {
    const a = await import('../src/ui/mobile'); expect(a.useUi.getState()).toMatchObject({ folded: false, fan: null }); a.keepUi({ folded: true }); a.keepUi({ fan: false });
    vi.resetModules(); expect((await import('../src/ui/mobile')).useUi.getState()).toMatchObject({ folded: true, fan: false });
    for (const bad of ['{', 'null', '{"folded":"yes","fan":3}']) { kept.set('radar4you-ui', bad); vi.resetModules(); expect((await import('../src/ui/mobile')).useUi.getState(), bad).toMatchObject({ folded: false, fan: null }); }
  });
  it('shows the side view of the tilts by itself only where there is room, and does as told after that', async () => {
    const { fanOut } = await import('../src/ui/mobile'); expect([fanOut(null, false, false), fanOut(null, true, false)]).toEqual([false, true]); expect([fanOut(false, true, false), fanOut(true, false, false)]).toEqual([false, true]);
    expect(fanOut(false, false, true), 'a lesson points at the tilts').toBe(true);
  });
  it('writes times that never run into each other or off the ends', async () => {
    const { named } = await import('../src/ui/App');
    for (const n of [1, 4, 14, 30, 60]) for (const room of [6, 12, 26, 40, 51, 60, 130]) { const at = Array.from({ length: n }, (_, i) => i).filter((i) => named(i, n, room)); if (room >= 52) { expect(at.length).toBe(n); continue; }
      at.forEach((i, k) => { if (k) expect((i - at[k - 1]) * room, `${n} ${room}`).toBeGreaterThanOrEqual(52); expect((i + 0.5) * room, `${n} ${room}`).toBeGreaterThanOrEqual(26); expect((n - i - 0.5) * room, `${n} ${room}`).toBeGreaterThanOrEqual(26); }); }
  });
  it('gives every menu a name, and every row in it words', async () => {
    const { Row } = await import('../src/ui/Phone'), html = renderToStaticMarkup(<Row n="ruler" text="Measure" hint="M" on act={() => {}} />);
    expect(html).toContain('Measure'); expect(html).toContain('aria-pressed="true"'); expect(html).toMatch(/<kbd[^>]*aria-hidden="true"[^>]*>M</);
  });
  it('has a control for each place that the tips point at', () => {
    const src = ['App', 'Rail', 'Phone', 'Side'].map((f) => readFileSync(`src/ui/${f}.tsx`, 'utf8')).join('');
    for (const k of ['map', 'play', 'tilt', 'layout', 'measure', 'sounding']) expect(src, k).toMatch(new RegExp(`(data-tip|tip)="${k}"`)); expect(src).toContain("'products'");
    expect(src).toContain("data-tip={k}"); for (const k of ['section', 'volume']) expect(src).toContain(`['${k}', `);
  });
  it('uses the same widths in the styles as in the code', async () => { const { DRAWER } = await import('../src/ui/mobile'); expect(readFileSync('src/styles/mobile.css', 'utf8')).toContain(`@media ${DRAWER} {`); });
});
