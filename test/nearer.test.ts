import { expect, test, vi } from 'vitest';
vi.mock('../src/engine/client', () => ({ engine: {}, engineEvents: {} }));
const { nearerRadars, dueTime } = await import('../src/nearer'), { stationById } = await import('../src/data/archive');
const own = (id: string) => stationById(id)!, ids = (id: string, at: [number, number]) => nearerRadars(own(id), at).map((s) => s.id);
test('a box over Fresno is seen by Hanford, not by San Diego', () => { expect(ids('KNKX', [36.6, -119.6])[0]).toBe('KHNX'); });
test('the selected radar is kept where it sees well, and where nobody does better', () => { expect(ids('KNKX', [33.2, -117])).toEqual([]); expect(ids('KTLX', [35.3, -97.5])).toEqual([]); expect(ids('KTLX', [10, -150])).toEqual([]); });
test('exports wait for the scan that is on its way', () => { const radar = own('KHNX'); expect(dueTime({ radar: null, got: 0, failed: false }, '5')).toBe('5'); expect(dueTime({ radar, got: 0.4, failed: false }, '5')).toBe(''); expect(dueTime({ radar, got: 0, failed: true }, '5')).toBe('5'); });
