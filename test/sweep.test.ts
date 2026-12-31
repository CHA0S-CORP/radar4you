import { expect, test, vi } from 'vitest';
import type { Frame } from '../src/state';
vi.mock('../src/engine/client', () => ({ engine: {}, engineEvents: {} }));
const { sweepOf } = await import('../src/state');
test('past slots show the first low scan, the newest live one its latest, and a picked one stays picked', () => {
  const f = [{ id: 'a' }, { id: 'b' }] as Frame[], live = { mode: 'live' as const, frames: f, lesson: null, drill: false }, past = { ...live, mode: 'archive' as const }, any = { pass: -1 };
  expect(sweepOf(past, any, f[0])).toBe(0); expect(sweepOf(past, any, f[1])).toBe(0); expect(sweepOf(live, any, f[0])).toBe(0); expect(sweepOf(live, any, f[1])).toBe(-1); expect(sweepOf(past, { pass: 2 }, f[1])).toBe(2);
});
