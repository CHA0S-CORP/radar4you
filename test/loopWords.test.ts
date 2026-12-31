import { expect, it } from 'vitest';
import { listedTimes, loopWords } from '../src/ui/loopWords';
const T = Date.UTC(2024, 4, 21, 12), M = 60000, swath = (x: object = {}) => ({ field: 'HSWATH', scans: 4, from: T, to: T + 60 * M, joined: 0, apart: 0, stale: 0, gaps: [{ from: T + 10 * M, to: T + 40 * M }], ...x }) as never;
const said = (g: never, t: number[]) => loopWords(g, t)!.notes.join('. ');
it('calls it a gap only when the loop has no scan there', () => { expect(said(swath(), [T, T + 10 * M, T + 40 * M, T + 60 * M])).toMatch(/No scans from/); expect(said(swath(), [])).toMatch(/No scans from/); });
it('says scans are missing while they can still load', () => { const s = said(swath(), [T, T + 10 * M, T + 20 * M, T + 40 * M, T + 60 * M]); expect(s).toMatch(/still missing/); expect(s).not.toMatch(/No scans/); });
it('notices scans before and after the part that is in', () => { expect(said(swath({ gaps: [] }), [T - 30 * M, T, T + 60 * M])).toMatch(/still missing/); expect(said(swath({ gaps: [] }), [T, T + 60 * M])).not.toMatch(/still missing/); });
it('does not wait for scans that failed', () => { expect(listedTimes([{ time: 1, state: 'ready' }, { time: 2, state: 'failed' }, { time: 3, state: 'queued' }])).toEqual([1, 3]); });
