import { expect, it } from 'vitest';
import { COVER, leader, say, share } from '../src/render/radarLayer';
const at = (s: number, sees = true) => ({ s, r: COVER, sees });
it('the selected radar is alone near itself and gone at the edge, without a step', () => {
  expect(share(0, COVER)).toBe(1); expect(share(145, COVER)).toBe(1); expect(share(COVER, COVER)).toBe(0); for (let s = 0; s < 260; s++) expect(share(s, COVER) - share(s + 1, COVER)).toBeLessThan(0.02);
  expect(say(COVER, COVER)).toBe(0); expect(say(300, COVER)).toBe(0); expect(say(20, COVER)).toBeGreaterThan(1);
});
it('reads the value of the source that is seen most', () => {
  expect(leader(at(50), [at(10)], true)).toBe('main'); expect(leader(at(225), [], true)).toBe('national'); expect(leader(at(225), [at(60), at(150)], true)).toBe(0);
  // Where the selected radar sees nothing, a neighbor may, but close by the national map is not shown
  expect(leader(at(50, false), [at(200, false), at(180)], true)).toBe(1); expect(leader(at(50, false), [], true)).toBeNull(); expect(leader(at(225), [], false)).toBe('main');
  // Without a national map the selected radar goes on past its usual range
  expect(leader(at(400), [], null)).toBe('main'); expect(leader(at(400), [at(100)], null)).toBe(0); expect(leader(null, [], true)).toBe('national');
});
