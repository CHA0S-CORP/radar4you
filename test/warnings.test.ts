import { expect, it } from 'vitest';
import { parseWarning, segmentFor } from '../src/data/warningText';

// Written for this test in the layout of a real product
const seg = (n: string, town: string) => `OKC001-
/O.CON.KXXX.TO.W.${n}.000000T0000Z-240101T0045Z/

700 PM CST Mon Jan 1 2024

...A TORNADO WARNING REMAINS IN EFFECT UNTIL 745 PM CST...

* Until 745 PM CST.

At 658 PM CST, a storm was near ${town}, moving
northeast at 30 mph.

HAZARD...Tornado and golf ball size hail.

SOURCE...Radar indicated rotation.

IMPACT...Flying debris will be dangerous to those caught
         without shelter.

Locations impacted include...
${town}, Sampleville and Test Lake.

PRECAUTIONARY/PREPAREDNESS ACTIONS...

Take shelter now.

&&

LAT...LON 3524 9763 3532 9766
TIME...MOT...LOC 0058Z 236DEG 26KT 3530 10160
`;
it('keeps the segment for the chosen event', () => {
  const s = segmentFor(seg('0001', 'Alpha') + '\n$$\n\n' + seg('0002', 'Beta') + '\n$$\nXX', '.TO.W.0002.');
  expect(s).toContain('Beta'); expect(s).not.toContain('Alpha');
});
it('splits a modern warning into parts', () => {
  const p = parseWarning(seg('0001', 'Alpha'));
  expect(p).toMatchObject({ until: '745 PM CST', hazard: 'Tornado and golf ball size hail.', source: 'Radar indicated rotation.', places: 'Alpha, Sampleville and Test Lake.', actions: ['Take shelter now.'] });
  expect(p.impact).toBe('Flying debris will be dangerous to those caught without shelter.'); expect(p.now).toMatch(/^At 658 PM/);
  expect(p.motion).toEqual({ dir: 236, kt: 26, at: [35.3, -101.6] });
});
it('handles older all-caps warnings and missing parts', () => {
  const p = parseWarning('301 PM CDT MON MAY 20 2013\n\n* UNTIL 345 PM CDT\n\n* AT 259 PM CDT...A STORM WAS NEAR ALPHA.\n\nTHIS IS A TORNADO EMERGENCY FOR ALPHA.\n\n* LOCATIONS IMPACTED INCLUDE...\n  ALPHA...BETA.\n');
  expect(p.alert).toBe('THIS IS A TORNADO EMERGENCY FOR ALPHA.'); expect(p.places).toBe('ALPHA...BETA.'); expect(p.hazard).toBeUndefined(); expect(parseWarning('').actions).toEqual([]);
});
