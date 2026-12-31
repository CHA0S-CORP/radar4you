/** Faults found by driving the app. */
import { expect, test, vi } from 'vitest';
import type { Frame } from '../src/state';
vi.mock('../src/engine/client', () => ({ engine: {}, engineEvents: {} }));
const { clockTime, drawable, shownFrame, volumeFrame } = await import('../src/state'), { aimAt } = await import('../src/aim'), { decodeLink } = await import('../src/share');
const frame = (time: number, o: object = {}, els = [0.5, 2.4]) => ({ id: String(time), time, state: 'ready', info: { time, end: time, tilts: els.map((el) => ({ el })), partial: false }, ...o }) as unknown as Frame;
const pane = (product: string, el = 0.5) => ({ panes: [{ product, el, pass: -1 }], layout: 1 }) as never, half = frame(1, { info: { tilts: [{ el: 0.5 }], partial: true } });
test('a loop leaves out scans that cannot be drawn yet', () => { expect(drawable(pane('REF'), half)).toBe(true); expect(drawable(pane('REF', 2.4), half)).toBe(false); expect(drawable(pane('VIL'), half)).toBe(false); expect(drawable(pane('VIL'), frame(2))).toBe(true); });
test('with 3D open a loop plays whole scans only', () => { const p = { ...(pane('REF') as object), volume: { at: [35, -97], half: 45 } } as never; expect(drawable(p, half)).toBe(false); expect(drawable(p, frame(2))).toBe(true); expect(drawable(p, frame(3, { live: true }, []))).toBe(true); });
test('a scan that left memory still plays in 3D when its part in the box was kept', () => { const s = { ...(pane('REF') as object), frames: [half], index: 0, volume: { at: [35, -97], half: 45 }, section: null, pieces: new Map([[half.id, half.info]]) }; expect(drawable(s as never, half)).toBe(true); expect(volumeFrame(s as never, true)).toBe(half); expect(volumeFrame(s as never)).toBe(null); expect(drawable({ ...s, section: [[35, -97], [36, -97]] } as never, half)).toBe(false); });
test('the clock shows the chosen scan, and a live scan without a sweep leaves the last one up', () => {
  const s = (frames: Frame[]) => ({ frames, index: frames.length - 1 }) as never;
  expect(clockTime(s([frame(1), { id: 'b', time: 9, state: 'loading' } as Frame]))).toBe(9); const live = s([frame(1), frame(9, { live: true }, [])]); expect(clockTime(live)).toBe(1); expect(shownFrame(live)!.time).toBe(1); expect(clockTime(s([frame(1), frame(9, { live: true })]))).toBe(9);
});
test('a slice goes through the storm, not through a rotation in its neighbour', () => { const c = { lat: 35, lon: -97, rot: 2, rotLat: 35.03, rotLon: -97 }; expect(aimAt(c)).toEqual([35.03, -97]); expect(aimAt({ ...c, rotLat: 35.12 })).toEqual([35, -97]); });
test('an address in lower case opens its radar', () => expect((decodeLink('#ktlx') as { station?: string } | null)?.station).toBe('KTLX'));
