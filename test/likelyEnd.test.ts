import { expect, it } from 'vitest';
import { likelyEnd } from '../src/radar/fit';
const M = 60000;
it('expects a scan to end shortly before the next one begins', () => expect(likelyEnd([0, 5 * M, 11 * M], 1)).toBe(11 * M - 12000));
it('takes the usual spacing for the last scan and before a gap in the archive', () => { expect(likelyEnd([0, 5 * M, 10 * M, 16 * M], 3)).toBe(21 * M - 12000); expect(likelyEnd([0, 5 * M, 10 * M, 90 * M], 2)).toBe(15 * M - 12000); });
it('falls back to the start when it knows nothing, and never goes before it', () => { expect(likelyEnd([7 * M], 0)).toBe(7 * M); expect(likelyEnd([0, 5000], 0)).toBe(0); });
