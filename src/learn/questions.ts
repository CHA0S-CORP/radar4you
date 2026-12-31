import type { LL } from '../state';
import type { Check, Place, View } from './lessons';

/**
 * The later questions of each lesson, by lesson id. The first one is with the lesson. Stars are saved by place in the list, so add new questions at the end.
 * Every place and number was measured on the sweep the question shows: the first low one, or the last when `full` is set.
 * Events: local storm reports and National Weather Service surveys, from the Iowa Environmental Mesonet archive. Storm motion is fixed, so that Storm-relative always looks the same.
 */
type Scan = Omit<View, 'product'>;
const t = (utc: string) => Date.parse(`${utc}Z`), n0 = (x: number) => Math.round(x).toLocaleString('en-US'), n1 = (x: number) => x.toFixed(1).replace('-', '\u2212');
const ring = (label: string, at: LL, km: number): Place => ({ at, km, label });

const MOORE: Scan = { station: 'KTLX', until: t('2013-05-20T20:21'), c: [35.4, -97.1], z: 7.5 };
/** May 20, 2013, nine minutes before the Moore tornado. */
export const NEWCASTLE: Scan = { station: 'KTLX', until: t('2013-05-20T19:47'), c: [35.3, -97.55], z: 9.8, motion: { dir: 245, kt: 25 } };
const MATADOR: Scan = { station: 'KLBB', until: t('2023-06-22T01:00'), c: [33.95, -101.2], z: 8.1 }, LBB: LL = [33.654, -101.814];
export const SAN_ANTONIO: Scan = { station: 'KEWX', until: t('2016-04-13T02:20'), c: [29.68, -98.62], z: 9.4 };
const OHIO: Scan = { station: 'KILN', until: t('2012-06-29T21:00'), c: [39.85, -83.9], z: 8.4 }, BARNSDALL: Scan = { station: 'KINX', until: t('2024-05-07T02:42'), c: [36.5, -96.2], z: 9.3 };
const HOUSTON: Scan = { station: 'KHGX', until: t('2024-05-16T23:35'), c: [29.85, -95.5], z: 8.4 }, IOWA: Scan = { station: 'KDVN', until: t('2020-08-10T17:44'), c: [41.75, -91.2], z: 8.1 };
const CALIFORNIA: Scan = { station: 'KDAX', until: t('2021-10-24T19:57'), c: [38.5, -121.68], z: 8.7 };
const TUSCALOOSA: Scan = { station: 'KBMX', until: t('2011-04-27T22:11'), c: [33.2, -87.5], z: 8.7, motion: { dir: 240, kt: 50 } }, ROLLING_FORK: Scan = { station: 'KDGX', until: t('2023-03-25T01:07'), c: [32.9, -90.75], z: 9, motion: { dir: 240, kt: 43 } };
export const WASHINGTON: Scan = { station: 'KILX', until: t('2013-11-17T17:08'), c: [40.5, -89.4], z: 9.1, motion: { dir: 235, kt: 50 } };
const ELKHORN: Scan = { station: 'KOAX', until: t('2024-04-26T21:00'), c: [41.42, -96.2], z: 9.7, motion: { dir: 210, kt: 28 } };
export const LAWRENCE: Scan = { station: 'KTWX', until: t('2019-05-28T23:30'), c: [38.93, -95.4], z: 9.8, motion: { dir: 235, kt: 30 } };
const ROCHELLE: Scan = { station: 'KLOT', until: t('2015-04-09T23:58'), c: [42, -89.1], z: 9.8, motion: { dir: 235, kt: 42 } }, DENVER: Scan = { station: 'KFTG', until: t('2024-05-31T04:04'), c: [39.92, -104.72], z: 9.8 };
const ST_LOUIS: Scan = { station: 'KLSX', until: t('2022-07-26T08:30'), c: [38.75, -90.45], z: 9.5 }, LITTLE_ROCK: Scan = { station: 'KLZK', until: t('2023-03-31T19:35'), c: [34.82, -92.4], z: 9, motion: { dir: 240, kt: 42 } };
export const ANDOVER: Scan = { station: 'KICT', until: t('2022-04-30T01:18'), c: [37.9, -96.95], z: 8.7 };
const WINTERSET: Scan = { station: 'KDMX', until: t('2022-03-05T22:32'), c: [41.4, -94.2], z: 9.1, motion: { dir: 235, kt: 48 } }, DALLAS: Scan = { station: 'KFWS', until: t('2015-12-27T00:50'), c: [32.62, -96.6], z: 9 };
const PADUCAH: Scan = { station: 'KPAH', until: t('2021-12-11T02:42'), c: [36.9, -89.4], z: 7.8 }, OKLAHOMA: Scan = { station: 'KTLX', until: t('2023-04-19T22:44'), c: [35.42, -97.65], z: 9.1 };

const MOORE_RINGS = [ring('A', [35.42, -97.45], 13), ring('B', [34.7, -97.7], 16), ring('C', [36.37, -96.3], 16)];
const DENVER_RINGS = [ring('A', [39.875, -104.868], 2.6), ring('B', [39.945, -104.845], 2.6), ring('C', [39.92, -104.575], 2.6)];

export const MORE: Record<string, Check[]> = {
  how: [
    { ask: 'Radar sends a pulse at each of these storms. Which echo takes the longest to come back?', hint: 'The dish is at KTLX. The pulse has to go out and come back.',
      quiz: { view: { ...MOORE, product: 'REF' }, products: ['REF'], symbols: ['sites'], circles: MOORE_RINGS, answer: [MOORE_RINGS[2]] }, right: 'Storm C is 90 miles away, so its echo has the longest trip.', wrong: '',
      options: [{ text: 'Storm A', say: 'That one is only about 11 miles from the radar. Its echo is back first.' }, { text: 'Storm B', say: 'B is about 50 miles out. One storm is much farther.' }, { text: 'Storm C', ok: true, say: 'C is 90 miles away, so its echo has the longest trip: about a thousandth of a second.' }] },
    { ask: 'How far is the pinned storm from the radar?', hint: 'The rings are 25, 50, 75 and 100 miles from the radar. Which ring is the pin closest to?',
      quiz: { view: { ...MATADOR, product: 'REF' }, products: ['REF'], symbols: ['sites'], rings: { at: LBB, mi: [25, 50, 75, 100] }, pin: { at: [34.15, -100.7], label: 'This storm' }, answer: [], slide: { value: 73, ok: 8, from: 0, to: 120, step: 1, start: 30, unit: 'miles', label: 'Distance from the radar', low: 'It is farther than that. Count the rings between the radar and the pin.', high: 'It is closer than that. Count the rings between the radar and the pin.' } },
      right: 'It is 73 miles away. The middle of the lowest beam is about 6,000 feet up there, so radar misses most of what happens near the ground.', wrong: '' },
  ],
  ref: [
    { ask: 'How strong is the echo at the pin? Match its color to the scale at the bottom of the map.', hint: 'The pin is on yellow and orange. Yellow starts near 40.',
      quiz: { view: { ...SAN_ANTONIO, product: 'REF' }, products: ['REF'], pin: { at: [29.8, -98.72], label: 'Here' }, answer: [], slide: { value: 47, ok: 7, from: 0, to: 75, step: 1, start: 20, unit: 'dBZ', label: 'Echo strength', low: 'Too low. Below 40 is green or blue. The color at the pin is stronger.', high: 'Too high. Red starts near 55. The color at the pin is weaker.' } },
      right: 'It is about 47 dBZ. That is heavy rain.', wrong: '' },
    { ask: 'You are at the pin. Play the loop. How did the rain change from the first scan to the last?', hint: 'Watch only the color under the pin. Use the arrows to compare the first scan and the last.',
      quiz: { view: { ...OHIO, product: 'REF' }, products: ['REF'], count: 4, pin: { at: [39.95, -83.8], label: 'You' }, answer: [] }, right: 'It went from about 47 dBZ to 26. The heavy rain moved on, and light rain is left.', wrong: '',
      options: [{ text: 'It got heavier', say: 'Look at the first scan again. The yellow was on the pin then. Where is it now?' }, { text: 'It got lighter', ok: true, say: 'Yellow turned to green, from about 47 dBZ to 26. The heavy rain moved on.' }, { text: 'It stayed the same', say: 'The color under the pin does change. Step through the scans one at a time.' }] },
  ],
  shape: [
    { ask: 'Click the hook.', hint: 'Look at the storm that stands ahead of the long line. Check its southwest side.',
      quiz: { view: { ...BARNSDALL, product: 'REF' }, products: ['REF'], answer: [{ at: [36.565, -96.165], km: 5.5, label: 'Hook' }], near: [{ at: [36.7, -96.0], km: 15, say: 'Right storm. That is its main rain area. Follow its edge to the southwest until it curls.' }] },
      right: 'A clear hook, near Barnsdall, Oklahoma. A tornado was reported there at the time of this scan.', wrong: 'That is part of the long line, or outside the storm. Find a small curl on the storm ahead of the line.' },
    { ask: 'This line is moving southeast. Which circle should worry people most about wind?', hint: 'Which part of the line sticks out the farthest?',
      quiz: { view: { ...HOUSTON, product: 'REF' }, products: ['REF', 'VELD'], circles: [ring('A', [30.35, -95.1], 10), ring('B', [29.85, -95.42], 10), ring('C', [29.35, -96.15], 10)], answer: [ring('B', [29.85, -95.42], 10)] },
      right: 'B is the front of the bow. Minutes later, this wind broke windows in downtown Houston towers.', wrong: '',
      options: [{ text: 'A', say: 'That is rain behind the front edge. Find the part that bulges forward.' }, { text: 'B', ok: true, say: 'The front of the bow. Minutes later, this wind broke windows in downtown Houston towers.' }, { text: 'C', say: 'That is the tail of the line. It does not bulge forward. Follow the front edge northeast.' }] },
  ],
  vel: [
    { ask: 'What is the wind doing at the pin?', hint: 'First check the color: green or red? Then find that shade on the scale.',
      quiz: { view: { ...IOWA, product: 'VELD' }, products: ['VELD'], symbols: ['sites'], pin: { at: [41.94, -90.15], label: 'Here' }, answer: [] }, right: 'Dull red means away from the radar, and slow. It is about 14 knots here.', wrong: '',
      options: [{ text: 'Blowing gently toward the radar', say: 'Toward the radar is green. Check the color under the pin.' }, { text: 'Blowing gently away from the radar', ok: true, say: 'Dull red is slow wind going away, about 14 knots here.' }, { text: 'Racing away from the radar', say: 'Away is right, but fast wind would be orange, yellow or pink. This red is dull.' }] },
    { ask: 'It is raining all around this radar. Which way is the wind blowing near the radar?', hint: 'Find KDAX. Wind arrives on the green side and leaves on the red side.',
      quiz: { view: { ...CALIFORNIA, product: 'VELD' }, products: ['VELD'], symbols: ['sites'], answer: [] }, right: 'Green south of the radar, red north of it. The wind comes from the south and blows north.', wrong: '',
      options: [{ text: 'From north to south', say: 'Then the north side would be green, since that wind would be coming at the radar.' }, { text: 'From south to north', ok: true, say: 'Green on the south side is coming in. Red on the north side is going out.' }, { text: 'From west to east', say: 'Then green would be west and red would be east. Look right above and below the radar.' }] },
  ],
  couplet: [
    { ask: 'Which circle has a couplet?', hint: 'You need two colors that touch: green or blue right beside red.',
      quiz: { view: { ...TUSCALOOSA, product: 'SRV' }, products: ['SRV', 'REF'], circles: [ring('A', [33.4, -87.25], 9), ring('B', [33.195, -87.553], 7), ring('C', [32.72, -87.95], 9)], answer: [ring('B', [33.195, -87.553], 7)] },
      right: 'In B, strong toward touches strong away. A tornado was in Tuscaloosa, Alabama, during this scan.', wrong: '',
      options: [{ text: 'A', say: 'A is all red. All of it moves the same way, so nothing there is spinning.' }, { text: 'B', ok: true, say: 'Strong toward touches strong away. A tornado was in Tuscaloosa, Alabama, during this scan.' }, { text: 'C', say: 'C is green all over. A couplet needs both colors, side by side.' }] },
    { ask: 'New storm, wider map. Click the couplet.', hint: 'Use Reflectivity first to find the strongest storm. Then look at its southwest end in Storm-relative.',
      quiz: { view: { ...ROLLING_FORK, product: 'SRV' }, products: ['SRV', 'REF'], symbols: ['sites'], answer: [{ at: [32.912, -90.893], km: 5, label: 'Couplet' }], near: [{ at: [32.55, -90.15], km: 38, say: 'That wide area close to the radar is nearly all one color, with a weak echo. Look inside the storm.' }] },
      right: 'Bright green right beside bright orange. A tornado was in Rolling Fork, Mississippi, during this scan.', wrong: 'There is only one color there, or two weak ones. Find a small spot where bright green touches orange.' },
  ],
  rot: [
    { ask: 'The circled spot is bright too. Is it a tornado?', hint: 'Switch to Reflectivity. Is there a storm inside the circle?',
      quiz: { view: { ...WASHINGTON, product: 'ROT' }, products: ['ROT', 'SRV', 'REF'], circles: [ring('Here?', [40.47, -89.387], 6)], answer: [] }, right: 'Probably just noise. There is almost no echo there, and no couplet.', wrong: '',
      options: [{ text: 'Yes, the color is strong', say: 'Color alone is not enough. Check the other two maps in the same circle.' }, { text: 'Probably not, it looks like noise', ok: true, say: 'There is almost no echo there, and no couplet. Radar measures wind badly where the echo is this weak.' }, { text: 'No, it spins clockwise', say: 'Clockwise would be blue. This spot is yellow and orange.' }] },
    { ask: 'Several spots light up along this storm. Click the strongest counterclockwise spin.', hint: 'Warm colors spin counterclockwise. On the scale, red is stronger than yellow.',
      quiz: { view: { ...ELKHORN, product: 'ROT' }, products: ['ROT', 'SRV', 'REF'], answer: [{ at: [41.408, -96.172], km: 3, label: 'Strongest' }], near: [{ at: [41.497, -96.14], km: 5.5, say: 'Close, but that spot is yellow, or blue, which spins the other way. Find one with red in it.' }, { at: [41.42, -96.235], km: 3, say: 'You are on its weak edge. Go a little east, to the red.' }] },
      right: 'Red on Rotation, with a couplet and the tip of a hook. A large tornado was reported here, northwest of Omaha, Nebraska.', wrong: 'That spot is weak. Compare the colors with the scale and find red.' },
  ],
  cc: [
    { ask: 'This area scores low too. Is it tornado debris?', hint: 'Debris gives a strong echo. Switch to Reflectivity and check the circle.',
      quiz: { view: { ...LAWRENCE, c: [38.93, -95.6], z: 9.6, product: 'RHO' }, products: ['RHO', 'REF', 'SRV'], circles: [ring('Here?', [39, -95.95], 8)], answer: [] }, right: 'No. The echo there is far too weak. Things like bugs and dust score low as well.', wrong: '',
      options: [{ text: 'Yes, blue means debris', say: 'Blue only means jumbled. Two clues are still missing. Check Reflectivity.' }, { text: 'No, the echo is too weak', ok: true, say: 'There is no storm in the circle. Things like bugs and dust score low as well.' }, { text: 'No, debris would score near 1', say: 'It is the other way around. Near 1 means all alike, like plain rain.' }] },
    { ask: 'Harder: this storm has more than one blue spot. Click the one that is tornado debris.', hint: 'Look for the hook on Reflectivity. Its tip is a small red ball. Is Correlation blue there?',
      quiz: { view: { ...ROCHELLE, product: 'RHO' }, products: ['RHO', 'REF', 'SRV'], answer: [{ at: [41.98, -89.128], km: 3, label: 'Debris' }], near: [{ at: [42.03, -89.175], km: 4, say: 'That spot is blue, but it is behind the hook, where the echo is weaker. Look at the tip of the hook.' }, { at: [41.8, -88.75], km: 25, say: 'That is speckle, not a storm. The echo there is almost nothing.' }] },
      right: 'Jumbled, strong, and at the tip of the hook, with a couplet. A violent tornado was on the ground near Rochelle, Illinois.', wrong: 'That spot is missing a clue. You need blue, a strong echo and spin in one place.' },
  ],
  hail: [
    { ask: 'All three circles have a strong echo. Which one is mostly big raindrops?', hint: 'Big raindrops are flat. Switch to Differential refl. and find yellow or orange.',
      quiz: { view: { ...DENVER, product: 'REF' }, products: ['REF', 'ZDR'], circles: DENVER_RINGS, answer: [DENVER_RINGS[1]] }, right: 'B is about 2.6 dB, so the drops are flat. A and C are near 0, which fits hail.', wrong: '',
      options: [{ text: 'A', say: 'A is near 0 on Differential reflectivity, so things there look round. That fits hail.' }, { text: 'B', ok: true, say: 'B is about 2.6 dB, so the drops are flat. A and C are near 0, which fits hail.' }, { text: 'C', say: 'C is near 0 on Differential reflectivity, so things there look round. That fits hail.' }] },
    { ask: 'This is St. Louis in 2022, with streets already flooding. Click where rain is pouring the hardest.', hint: 'Find the brightest green and yellow. Then check on Reflectivity that you are inside the storm.',
      quiz: { view: { ...ST_LOUIS, product: 'KDP' }, products: ['KDP', 'REF'], answer: [{ at: [38.665, -90.515], km: 6 }, { at: [38.68, -90.315], km: 7 }], judge: ({ v }) => { const k = v.KDP?.mean ?? 0, d = v.REF?.mean ?? 0; return d < 35 ? { ok: false, say: 'The echo is weak there, so this map only shows noise. Click inside the storm.' } : k >= 1.6 ? { ok: true, say: `${n1(k)} degrees per kilometer: a lot of water. Flash floods were reported in this area that night.` } : { ok: false, say: `It is raining there, but only ${n1(k)} on this scale. Find a brighter spot.` }; } },
      right: 'Both circles hold a lot of water. Flash floods were reported in this area that night.', wrong: 'Look for a brighter spot.' },
  ],
  symbols: [
    { ask: 'What does the app say about the circled storm?', hint: 'Look at the middle of the storm’s ring. Is there a dot inside?',
      quiz: { view: { ...TUSCALOOSA, product: 'REF', motion: undefined }, products: ['REF'], symbols: ['cells', 'sites'], full: true, circles: [ring('This one', [33.27, -87.38], 7)], answer: [] }, right: 'A filled dot in the ring means hail. The bigger the dot, the bigger the hail.', wrong: '',
      options: [{ text: 'It may hold hail', ok: true, say: 'A filled dot in the ring means hail. The bigger the dot, the bigger the hail.' }, { text: 'A tornado was reported in it', say: 'A report would be a red triangle. Look again at the dot.' }, { text: 'Lightning is striking it', say: 'Lightning would be small plus signs. Look again at the dot.' }] },
    { ask: 'The app marked rotation in both circles. Which one is the bigger danger?', hint: 'Do not trust the mark alone. Compare the couplets on Storm-relative, and the storms on Reflectivity.',
      quiz: { view: { ...LITTLE_ROCK, product: 'REF', c: [34.75, -92.45] }, products: ['REF', 'SRV'], symbols: ['cells', 'sites'], full: true, circles: [ring('A', [34.499, -92.779], 7), ring('B', [34.895, -92.177], 7)], answer: [ring('B', [34.895, -92.177], 7)] }, right: 'B has a strong couplet in a strong storm, and a red mark. This storm had a tornado on the ground during this scan, near Little Rock, Arkansas.', wrong: '',
      options: [{ text: 'A', say: 'A has a yellow mark, for moderate. Look at Storm-relative. There is no strong couplet.' }, { text: 'B', ok: true, say: 'A strong couplet in a strong storm, and a red mark. This storm had a tornado on the ground during this scan, near Little Rock, Arkansas.' }, { text: 'They are the same', say: 'The colors differ. Yellow is moderate, red is strong. Now compare the couplets.' }] },
  ],
  routine: [
    { ask: 'Same storm. Check the hook on Correlation. Is there debris?', hint: 'Look inside the hook, not beside it. Where the echo is weak, blue means nothing.',
      quiz: { view: { ...NEWCASTLE, product: 'REF' }, products: ['REF', 'SRV', 'ROT', 'RHO'], split: true, count: 4, circles: [ring('Hook', [35.3, -97.688], 3.5)], answer: [] }, right: 'The hook is mostly red, so there is no clear debris. But spin comes first, and debris comes only after damage.', wrong: '',
      options: [{ text: 'Yes, there is blue near the hook', say: 'That blue is beside the hook, where the echo is weak. Look inside the hook itself.' }, { text: 'No, so this storm is safe', say: 'No debris is right. But debris shows only after a tornado hits something. The spin is the warning.' }, { text: 'No, but it is still dangerous', ok: true, say: 'The hook is mostly red. But spin comes first, and debris comes only after damage. The tornado touched down 9 minutes later.' }] },
    { ask: 'New storms. Run the routine on your own and click the most dangerous spot.', hint: 'Start with the strongest storm. Check its south end for red touching green on Storm-relative.',
      quiz: { view: { ...WINTERSET, product: 'REF' }, products: ['REF', 'SRV', 'ROT', 'RHO'], split: true, answer: [{ at: [41.28, -94.125], km: 7, label: 'Tornado' }], near: [{ at: [41.4, -94.12], km: 11, say: 'Right storm. That is its core, with heavy rain and maybe hail. The spin is at its south end.' }, { at: [41.43, -94.42], km: 13, say: 'That storm is strong, but its couplet is weaker. Check the storm just east of it.' }] },
      right: 'A strong core, a couplet at its south end and bright Rotation. A tornado was moving toward Winterset, Iowa.', wrong: 'No strong couplet inside a storm there. Near the radar and outside the storms, the colors are mostly noise.' },
  ],
  warn: [
    { ask: 'A storm with a tornado is crossing Little Rock. Play the loop. Which place is next?', hint: 'Follow the hook, the southwest end of the storm. Draw a line through where it was and where it is now.',
      quiz: { view: { ...LITTLE_ROCK, product: 'REF' }, products: ['REF'], count: 5, circles: [ring('Conway', [35.09, -92.44], 6), ring('Jacksonville', [34.87, -92.11], 6), ring('Benton', [34.56, -92.59], 6)], answer: [ring('Jacksonville', [34.87, -92.11], 6)] }, right: 'The hook moves east and a little north, straight at Jacksonville. People there should already be in shelter.', wrong: '',
      options: [{ text: 'Conway', say: 'Conway is north of the track. The hook moves mostly east.' }, { text: 'Jacksonville', ok: true, say: 'The hook moves east and a little north, straight at Jacksonville. People there should already be in shelter.' }, { text: 'Benton', say: 'Benton is behind it. The storm is moving away from there.' }] },
    { ask: 'You are at the pin, near Dallas. There is a tornado watch, but no warning yet. Play the loop. What now?', hint: 'Watch the storm in the south. Which way is it moving?',
      quiz: { view: { ...DALLAS, product: 'REF' }, products: ['REF'], count: 5, pin: { at: [32.628, -96.456], label: 'You' }, answer: [] }, right: 'A storm is coming your way, so get ready now. A tornado warning for this spot came 25 minutes later.', wrong: '',
      options: [{ text: 'Relax, the storm will miss me', say: 'Play the loop again. The storm in the south is moving north and east, right at the pin.' }, { text: 'Pick a shelter and keep alerts on', ok: true, say: 'That is what a watch is for. A tornado warning for this spot came 25 minutes later.' }, { text: 'Wait until I see it coming', say: 'It is after dark, and rain can hide a tornado. Get ready before it comes.' }] },
  ],
  traps: [
    { ask: 'This is Velocity. Click a place where radar cannot tell the wind.', hint: 'Look for a color that is not on the scale: dull purple.',
      quiz: { view: { ...PADUCAH, product: 'VELD' }, products: ['VELD', 'REF'], symbols: ['sites'], answer: [{ at: [36.35, -89.9], km: 9, label: 'Unknown wind' }], judge: ({ v, rf }) => ((rf?.VELD ?? 0) > 0.4 ? { ok: true, say: 'Dull purple is range folding. Echoes from two distances arrive together, so radar cannot tell the wind.' } : !v.VELD ? { ok: false, say: 'Nothing was measured there, because there is no rain. Find a place with rain but no answer.' } : v.VELD.min < -64 ? { ok: false, say: `Bright blue and violet are real wind, here ${n0(-v.VELD.min)} knots toward the radar. Look for a duller purple.` } : { ok: false, say: 'Radar did measure the wind there. Look for a color that is not on the scale.' }) },
      right: 'Dull purple is range folding. Echoes from two distances arrive together, so radar cannot tell the wind.', wrong: 'Look for dull purple.' },
    { ask: 'This map shows how tall the storms are. Click the place where the tops look low but probably are not.', hint: 'Where can the dish not look? Remember the cone of silence.',
      quiz: { view: { ...LITTLE_ROCK, product: 'ET', c: [34.9, -92.2] }, products: ['ET', 'REF'], full: true, symbols: ['sites'], answer: [{ at: [34.836, -92.262], km: 17, label: 'Cone of silence' }] },
      right: 'The dish cannot look straight up, so storms near it look short. Reflectivity shows a strong storm right there.', wrong: 'That is too far from the radar for the cone of silence. Find the radar, KLZK.' },
  ],
  column: [
    { ask: 'How tall is the storm at the pin?', hint: 'Match the color at the pin to the scale at the bottom. The scale is in thousands of feet.',
      quiz: { view: { ...OKLAHOMA, product: 'ET' }, products: ['ET'], full: true, pin: { at: [35.14, -97.669], label: 'Here' }, answer: [], slide: { value: 48, ok: 6, from: 0, to: 70, step: 1, start: 20, unit: 'thousand feet', label: 'Storm height', low: 'Too short. The color at the pin is farther to the right on the scale.', high: 'Too tall. The color at the pin is farther to the left on the scale.' } },
      right: 'The top is about 48,000 feet up. Airliners fly lower than that.', wrong: '' },
    { ask: 'Find the biggest hail the app expects. Click it on Hail size.', hint: 'Find pink on Hail size. The scale is in inches.',
      quiz: { view: { ...DENVER, product: 'MEHS', c: [39.88, -104.68], z: 9.5 }, products: ['MEHS', 'REF'], full: true, answer: [{ at: [39.805, -104.79], km: 8 }], judge: ({ v }) => { const h = v.MEHS?.max ?? 0; return h >= 2.4 ? { ok: true, say: `Up to ${n1(h)} inches expected. Hail of 2.75 inches was reported in this part of Denver within about 15 minutes.` } : { ok: false, say: h < 0.3 ? 'The app expects no hail there.' : `Only up to ${n1(h)} inches there. Another spot is bigger.` }; } },
      right: 'The app expects 2 to 3 inches or more here. Hail of 2.75 inches was reported in this part of Denver within about 15 minutes.', wrong: 'Look for pink.' },
  ],
  three: [
    { ask: 'You want to see a whole storm in 3D, from bottom to top. Which one should you pick?', hint: 'Too close, and the top is cut off. Too far, and the bottom is missing.',
      quiz: { view: { ...MOORE, product: 'REF' }, products: ['REF'], full: true, symbols: ['sites'], circles: MOORE_RINGS, answer: [MOORE_RINGS[1]] }, right: 'B is about 50 miles away. Radar sees nearly all of it, from about 3,500 feet up to the top.', wrong: '',
      options: [{ text: 'Storm A', say: 'A is about 11 miles from the radar. The dish cannot look steeply enough to see its top.' }, { text: 'Storm B', ok: true, say: 'About 50 miles is a good distance. Radar sees nearly all of it, from about 3,500 feet up to the top.' }, { text: 'Storm C', say: 'C is 90 miles away. The lowest beam is already about 8,000 feet up there, so the bottom is missing.' }] },
    { ask: 'In 3D, one part of this storm leans out over empty air. Which circle is it in?', hint: 'Composite shows echo at any height. Reflectivity shows only what is low. Where do they disagree?',
      quiz: { view: { ...SAN_ANTONIO, product: 'CREF' }, products: ['CREF', 'REF'], full: true, circles: [ring('A', [29.85, -98.72], 5), ring('B', [29.5, -98.63], 5), ring('C', [29.45, -98.95], 5)], answer: [ring('B', [29.5, -98.63], 5)] }, right: 'B is 60 dBZ up high and almost nothing below. Hail can grow in overhangs like this.', wrong: '',
      options: [{ text: 'A', say: 'A is strong on both maps. The storm there reaches down low, so it does not lean over empty air.' }, { text: 'B', ok: true, say: 'About 60 dBZ up high and almost nothing below. Hail of 4 inches and more was reported near here minutes later.' }, { text: 'C', say: 'C is weak on both maps. There is not much storm above it at all.' }] },
  ],
};
