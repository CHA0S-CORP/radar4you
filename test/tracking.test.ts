import { beforeEach, expect, it, vi } from 'vitest';
const found: Record<string, object[]> = {}, use = { fail: false, far: false };
const wind = { station: 'model', kind: 'model', mean: { u: 15, v: 0 }, right: { u: 12, v: -5 }, env: { h0: 4, h20: 7, u: 15, v: 0 } };
vi.mock('../src/engine/client', () => ({ engine: { cells: async (id: string) => found[id].map((c) => ({ ...c })), setEnv: async () => {}, drop: () => {}, prioritise: () => {}, open: () => new Promise(() => {}), cacheInfo: async () => null }, engineEvents: {} }));
vi.mock('../src/national', () => ({ startNational: () => {} }));
vi.mock('../src/data/archive', async (real) => ({ ...(await real<object>()), listBefore: async () => [], listAfter: async () => [] }));
vi.mock('../src/data/hazards', () => ({ activeHazards: async () => [], pastHazards: async () => [], reports: async () => [] }));
vi.mock('../src/data/sounding', () => { class TooFar extends Error {} return { TooFar, modelSounding: async () => { if (use.fail) throw new Error('No model.'); return wind; }, nearestSounding: async () => { if (use.far) throw new TooFar('No balloon site is within 400 km of this radar.'); if (use.fail) throw new Error('No balloon.'); return { ...wind, station: 'KFWD', kind: 'balloon' }; } }; });
vi.stubGlobal('history', { replaceState: () => {} });
const { DEFAULT_MOTION, loadSounding, open, trackOf, useApp } = await import('../src/state');

const T = Date.UTC(2024, 4, 28, 11), app = useApp.getState, frame = (i: number) => ({ id: `f${i}`, time: T + i * 3e5, state: 'ready', full: true, got: 0, total: 0, rev: 1, info: { time: T + i * 3e5, end: T + i * 3e5, tilts: [] } }) as never;
/** A storm moving east at 15 m/s. Strongest is listed first, as the engine does. */
const storm = (tag: string, lat: number, i: number, vil: number) => ({ tag, lat, lon: -97.5 + (i * 300 * 15) / 94000, vil, rot: 0 });
const scan = (i: number, ...s: [string, number, number][]) => { found[`f${i}`] = s.map(([t, lat, vil]) => storm(t, lat, i, vil)).sort((a, b) => b.vil - a.vil); };
const tags = (i: number) => Object.fromEntries((app().frames.find((f) => f.id === `f${i}`)!.cells as never as { tag: string; id: string }[]).map((c) => [c.tag, c.id]));
const show = async (ids: number[]) => { const old = app().frames; useApp.setState({ frames: ids.map((i) => old.find((f) => f.id === `f${i}`) ?? frame(i)), index: ids.length - 1 }); await loadSounding(); };
beforeEach(async () => { use.fail = use.far = false; for (const k in found) delete found[k]; void open({ station: 'KFWS', mode: 'archive', until: T }); await new Promise((r) => setTimeout(r, 5)); });

it('keeps letters and the selection as scans roll off, are added in front and are read again', async () => {
  scan(0, ['old', 30.5, 80], ['north', 33.5, 60], ['south', 32, 50]);
  for (let i = 1; i < 6; i++) scan(i, ['north', 33.5, 60 - i * 8], ['south', 32, 50 + i * 5]);
  await show([1, 2, 3]); const first = tags(3); expect(new Set(Object.values(first)).size).toBe(2); useApp.setState({ cell: first.south });
  await show([2, 3, 4]); expect(tags(4)).toEqual(first);
  await show([4, 5]); expect(tags(5)).toEqual(first);
  await show([0, 1, 2, 3, 4, 5]); expect(tags(5)).toEqual(first); expect(tags(0)).toMatchObject(first); expect(Object.values(first)).not.toContain(tags(0).old);
  await loadSounding(); expect(tags(5)).toEqual(first); expect(app().cell).toBe(first.south); expect(trackOf(app(), first.south)).toHaveLength(6);
});
it('never shows a selected storm without its letter while cells are read again', async () => {
  for (let i = 0; i < 3; i++) scan(i, ['a', 33, 50]);
  await show([0, 1, 2]); let bare = 0; const stop = useApp.subscribe((s) => { if (s.frames.some((f) => f.cells?.some((c) => c.id === undefined))) bare++; });
  await loadSounding(); stop(); expect(bare).toBeLessThanOrEqual(1); // set and named in the same step, before anything is drawn
});
it('follows a storm across one missing scan, not two', async () => {
  scan(0, ['a', 33, 50], ['b', 32, 40]); scan(1, ['a', 33, 50], ['b', 32, 40]); scan(2, ['b', 32, 40]); scan(3, ['a', 33, 50], ['b', 32, 40]); scan(4, ['b', 32, 40]); scan(5, ['b', 32, 40]); scan(6, ['a', 33, 50], ['b', 32, 40]);
  await show([0, 1, 2, 3, 4, 5, 6]); expect(tags(3)).toEqual(tags(0)); expect(tags(6).b).toBe(tags(0).b); expect(tags(6).a).not.toBe(tags(0).a);
});
it('starts over at another radar', async () => {
  scan(0, ['a', 33, 50]); await show([0]); useApp.setState({ cell: 'A' }); void open({ station: 'KTLX', mode: 'archive', until: T }); await new Promise((r) => setTimeout(r, 5));
  await show([0]); expect(tags(0).a).toBe('A'); expect(app().cell).toBeNull();
});
it('does not keep the motion of the last radar', async () => {
  scan(0, ['a', 33, 50]); await show([0]); expect(app().motion).toMatchObject({ dir: 293, kt: 25, auto: true });
  use.fail = true; void open({ station: 'KTLX', mode: 'archive', until: T }); expect(app().motion).toMatchObject(DEFAULT_MOTION); expect(app().sounding).toBeNull();
  await new Promise((r) => setTimeout(r, 5)); expect(app().motion).toEqual({ ...DEFAULT_MOTION, auto: true }); expect(app().soundingError).toContain('No balloon.');
  useApp.setState({ motion: { dir: 200, kt: 40, auto: false } }); void open({ station: 'KFWS', mode: 'archive', until: T }); await new Promise((r) => setTimeout(r, 5)); expect(app().motion).toEqual({ dir: 200, kt: 40, auto: false });
});
it('uses the model and says why when no balloon is near', async () => {
  use.far = true; for (const from of ['auto', 'balloon'] as const) { useApp.setState({ soundingFrom: from, sounding: null }); await loadSounding(); expect(app().sounding?.kind).toBe('model'); expect(app().sounding?.note).toMatch(/within 400 km.*model/); }
  useApp.setState({ soundingFrom: 'model' }); await loadSounding(); expect(app().sounding?.note).toBeUndefined(); useApp.setState({ soundingFrom: 'auto' });
});
it('measures movement between the times the storm was seen, not between the starts of the scans', async () => {
  // Seen 1, 4 and 1 minutes into scans 5 minutes apart, always moving east at 15 m/s
  [1, 4, 1].forEach((m, i) => { const t = T + i * 3e5 + m * 6e4; found[`f${i}`] = [{ tag: 'a', lat: 33, lon: -97.5 + (((t - T) / 1000) * 15) / 93300, vil: 50, rot: 0, t }]; });
  await show([0, 1, 2]); const c = (i: number) => (app().frames[i].cells as never as { u: number; v: number }[])[0]; expect(c(1).u).toBeCloseTo(15, 0); expect(c(2).u).toBeCloseTo(15, 0); expect(Math.abs(c(2).v)).toBeLessThan(0.2);
});
