import type { Check, Lesson } from './lessons';
import type { LL } from '../state';

/**
 * The second, harder exam: one evening in Kansas, 29 April 2022, all from the Topeka radar.
 * Truth comes from NOAA Storm Events (hail 1019944, 1019950, 1019955, 1019956; tornadoes 1012438, 1012465, 1012470, 1012472, 1012458, 1012475, 1016768, 1016769),
 * the event pages weather.gov/top/2022-04-29-Tornadoes and weather.gov/ict/event_20220430, and the warnings and local storm reports of that evening (Iowa Environmental Mesonet).
 * Storm Events times are CST: 19:09 CST is 01:09 UTC on the 30th and 8:09 pm local daylight time.
 * Every position and number was measured on the first low sweep of the scan a question shows.
 */
const scan = (h: number, m: number) => Date.UTC(2022, 3, h > 12 ? 29 : 30, h, m), KTWX = { station: 'KTWX' };
const HAIL = { ...KTWX, until: scan(0, 10), motion: { dir: 230, kt: 26 } }, LINE = { ...KTWX, until: scan(1, 10), motion: { dir: 250, kt: 43 } };
const FAR = { ...KTWX, until: scan(1, 22), motion: { dir: 240, kt: 35 } }, LATE = { ...KTWX, until: scan(1, 40), motion: { dir: 240, kt: 40 } };
const TURN: LL = [38.955, -97.04], CORE: LL = [38.997, -97.125], RAW: LL = [38.17, -96.66], NOTCH: LL = [39.205, -96.29], ANDOVER: LL = [37.703, -97.09], SPIN: LL = [39.336, -95.85], HOOK: LL = [38.83, -96.47], DOVER: LL = [38.967, -95.935];

const checks: Check[] = [
  { tips: [{ on: 'map', say: 'Four maps show the same place. Compare them before you answer.', phone: 'Compare products at this spot. Switch above the question.' }, { on: 'play', say: 'Play the last three scans. Is the spin getting tighter?' }],
    ask: 'Storm 1 dropped softball-size hail 24 minutes ago. Is a tornado on the ground at mark 1 now?', hint: 'Count the clues. Is the spin a tight dot or miles wide? Is there a small, clear low spot in Correlation right on it?',
    quiz: { view: { ...HAIL, c: [38.99, -97.03], z: 9, product: 'REF' }, products: ['REF', 'SRV', 'ROT', 'RHO'], split: true, count: 3, pins: [{ at: TURN, label: '1' }], answer: [] },
    right: 'Watch it. The wind is strong but the spin is broad, and there is no clear debris. No tornado was reported here in the next 40 minutes.', wrong: '',
    options: [{ text: 'Yes, the maps prove it', say: 'The orange on Storm-relative is strong wind, over 50 knots away. But the green beside it is weak and ragged, and Rotation is a wide smudge. That is not proof.' },
      { text: 'Watch it, not certain', ok: true, say: 'The storm is turning, but the spin is broad and there is no clear debris. An expert would check the next scan and ask spotters. At this minute spotters saw a turning wall cloud, and forecasters warned people. They do not wait for proof. Baseball-size hail fell nearby 8 minutes later. No tornado was reported here in the next 40 minutes.' },
      { text: 'No, it can be ignored', say: 'A big hail storm that turns can make a tornado fast. Missing debris does not make it safe.' }] },

  { tips: [{ on: 'products', say: 'Click a map, then pick a product here to change it.', phone: 'Look at Differential refl., then at Specific phase. Switch above the question.' }],
    ask: 'The core at mark 2 is pink. Differential refl. and Specific phase seem to disagree about it. What is falling there?', hint: 'Differential refl. near 0 means round. Specific phase ignores dry hail and goes up only when there is a lot of water. Could both be right?',
    quiz: { view: { ...HAIL, c: [39.05, -97.08], z: 9, product: 'REF' }, products: ['REF', 'ZDR', 'KDP', 'RHO'], split: true, count: 3, pins: [{ at: CORE, label: '2' }], answer: [] },
    right: 'Hail and heavy rain together. The echo is 60 dBZ and round, so hail. Specific phase is above 3, so a lot of water too.', wrong: '',
    options: [{ text: 'Only heavy rain', say: 'Big raindrops are flat. Here the echo is 60 dBZ but Differential refl. is below 1, which is nearly round. Rain alone does not look like that.' },
      { text: 'Only dry hail', say: 'Dry hail barely changes Specific phase. Here it is above 3, so a lot of water is falling too.' },
      { text: 'Hail and heavy rain', ok: true, say: 'Both maps are right. Round and 60 dBZ means hail. Specific phase above 3 means a lot of water, from rain and melting hail. Correlation drops only a little, so it does not settle it. An expert would warn for hail and also watch for flooding. Baseball-size hail was reported 3 miles away 8 minutes later.' }] },

  { tips: [{ on: 'map', say: 'Point at mark 3 on each map and read the speed. Minus is toward the radar, plus is away.', phone: 'Look at Velocity, raw. Then pick Velocity above the question.' }],
    ask: 'At mark 3, Velocity, raw is orange but Velocity is blue. What is the wind doing there?', hint: 'Radar has a top speed it can read, here 59 knots. Faster wind flips to the opposite color. What is the wind doing all around mark 3?',
    quiz: { view: { ...LINE, c: [38.2, -96.6], z: 9.3, product: 'VEL' }, products: ['VEL', 'VELD'], count: 2, pins: [{ at: RAW, label: '3' }], answer: [] },
    right: 'It blows toward the radar at about 62 knots. That is over the 59 knot limit, so raw velocity flipped it to orange.', wrong: '',
    options: [{ text: 'Away from the radar, about 55 knots', say: 'That is what Velocity, raw shows. But the wind all around it blows toward the radar at 50 knots or more. A sudden flip like that is a warning sign.' },
      { text: 'Toward the radar, about 60 knots', ok: true, say: 'Radar cannot read past 59 knots here. The real wind is about 62 knots toward, so raw velocity flipped it to orange. Velocity repairs the flip. The repair can fail, so an expert checks that it fits the wind around it. It does. No tornado was reported here.' },
      { text: 'Both ways, it is a couplet', say: 'Orange beside blue does look like one. But the colors jump with nothing in between, and only on the raw map. On Velocity the pair is gone.' }] },

  { tips: [{ on: 'products', say: 'Compare Correlation with Reflectivity at the same place.', phone: 'Compare Correlation with Reflectivity. Then look at Rotation and Storm-relative.' }],
    ask: 'Rotation lights up beside mark 4, and Correlation is low there. Does that prove tornado debris?', hint: 'Debris needs three clues in one place: low Correlation, spin and a strong echo. How strong is the echo at mark 4?',
    quiz: { view: { ...LINE, c: [39.2, -96.29], z: 10.2, product: 'REF' }, products: ['REF', 'SRV', 'ROT', 'RHO'], split: true, count: 3, pins: [{ at: NOTCH, label: '4' }], answer: [] },
    right: 'No, the echo is too weak for the score to mean anything. But a tornado was there. It was on the ground from 8:03 to 8:18 pm Kansas time.', wrong: '',
    options: [{ text: 'Yes, spin and low Correlation', say: 'One clue is missing. The echo at mark 4 is only about 10 dBZ. Echo that weak often scores low on its own.' },
      { text: 'No, but the spin still matters', ok: true, say: 'The echo is about 10 dBZ, too weak for the score to mean anything. Dull purple also hides part of the wind. An expert would say no proof of debris, but a real worry, and check the next scan. A tornado was on the ground here from 8:03 to 8:18 pm Kansas time. It damaged homes near Wamego and Belvue. Many weak tornadoes never show debris on radar.' },
      { text: 'No, so there is no tornado', say: 'Missing debris is not an all-clear. Look at Rotation, and at the dull purple where the wind is unknown.' }] },

  { tips: [{ on: 'map', say: 'Zoom out to find KTWX, the radar. Then come back to mark 5.' }, { on: 'products', say: 'Look for dull purple on Storm-relative.', phone: 'Look for dull purple on Storm-relative, then check Correlation.' }],
    ask: 'Storm 5 is 100 miles from this radar. The beam passes 9,500 feet above the ground there. What can you say about a tornado?', hint: 'What does each map really know? Dull purple means the wind is unknown. Then look at Correlation just beside mark 5.',
    quiz: { view: { ...FAR, c: [37.76, -96.98], z: 9.2, product: 'REF' }, products: ['REF', 'SRV', 'ROT', 'RHO'], split: true, count: 2, pins: [{ at: ANDOVER, label: '5' }], answer: [] },
    right: 'This radar cannot settle it. Use a closer one. At this moment a strong tornado was in Andover, Kansas.', wrong: '',
    options: [{ text: 'None, Rotation is dark', say: 'Rotation is dark because the wind is unknown. Look at all the dull purple on Storm-relative. Unknown is not the same as calm.' },
      { text: 'Not enough here, use a closer radar', ok: true, say: 'The wind is mostly unknown, and the beam is far above the ground. The low spot in Correlation is a serious hint, but not proof from here. An expert would switch to the Wichita radar, 20 miles from this storm. At this moment a strong tornado, rated EF3, was in Andover, Kansas. It was on the ground from 8:10 to 8:31 pm Kansas time and hurt three people.' },
      { text: 'Certain, Correlation is low', say: 'You found a serious hint. But storm edges score low too, and here the wind is unknown. Do not call it certain when a closer radar can check.' }] },

  { tips: [{ on: 'map', say: 'Zoom in close. Click to mark your pick, then check it. Nothing counts until you check.', phone: 'Zoom in close and tap your pick. It counts only when you check it.' }, { on: 'map', say: 'The app’s symbols come from later sweeps too, so they can sit a few miles from the spin you see. They also mark storms with no tornado.', phone: 'Symbols can sit a few miles from the spin, and some have no tornado.' }],
    ask: 'It is 8:39 pm in Kansas. One tornado is on the ground on this map. Click the tightest spin on the edge of a storm.', hint: 'The best hook is not the answer. Follow the front edge of the line north. Find a small yellow and orange spot in Rotation with yellow or green echo beside it, and red touching green on Storm-relative.',
    quiz: { view: { ...LATE, c: [39.08, -96.15], z: 8.5, product: 'REF' }, products: ['REF', 'SRV', 'ROT', 'RHO'], split: true, count: 3, answer: [{ at: SPIN, km: 6, label: 'Tornado' }], near: [
      { at: HOOK, km: 16, label: 'Big hook', say: 'The best hook on the map, and forecasters warned for it. But its spin is spread over miles. No tornado was reported from it after 8:28 pm. Look for a smaller, tighter spot.' },
      { at: [39.453, -95.593], km: 9, label: 'Noise', say: 'Rotation is high there, but there is hardly any echo. That is noise. Find spin on the edge of a real storm.' },
      { at: [39.3, -95.72], km: 5, free: true, say: 'Very close, and this costs you no star. The app’s symbol comes from a later sweep, a few miles away. On this sweep, the spin is a little farther west, at the edge of the storm.' },
      { at: [38.93, -96.2], km: 15, label: 'Too close', say: 'Close to the radar, echoes from the ground make streaks in Rotation. There is no storm there.' },
      { at: [39.15, -95.9], km: 9, say: 'A speck in very weak echo. Find spin that touches a real storm.' }] },
    right: 'A small spin on the front edge of the line, with no real hook. This tornado was on the ground from 8:37 to 8:44 pm Kansas time and destroyed a large shed. The big hook to the southwest looked worse, but no tornado was reported from it at this time.', wrong: 'No tight spin on a storm edge there. Compare Rotation with Reflectivity.' },

  { tips: [{ on: 'play', say: 'Play the loop. Watch the front edge of the line, not one storm in it.', phone: 'Play the loop. Watch the front edge of the line.' }, { on: 'measure', say: 'Open Tools and pick Measure. See how far the front edge moves from one scan to the next.', phone: 'This button opens the tools. Pick Measure to see how far the front edge moves between scans.' }],
    ask: 'You are at the pin in Dover, Kansas. In how many minutes will the line of storms reach you?', hint: 'The nearest rain, to the northwest, is sliding northeast past you. Watch the front straight west of you, about 30 miles away. It moves 5 to 6 miles from one scan to the next, and scans are 6 minutes apart.',
    quiz: { view: { ...KTWX, until: scan(2, 17), motion: LATE.motion, c: [38.97, -96.2], z: 9, product: 'REF' }, products: ['REF'], count: 9, future: 6, pin: { at: DOVER, label: 'You' }, answer: [],
      guess: { min: 35, ok: 8, early: 'Too soon. The nearest rain is sliding northeast past you. The front straight west is still about 30 miles away. Measure how far it moves in one scan.', late: 'Too late. The line speeds up a little as it bulges toward you. Measure the middle of the bulge, not the ends.' } },
    right: 'Dover was still dry after 31 minutes, and heavy rain was there after 37. On the way, wind near Eskridge, 12 miles southwest, destroyed a large shed. Surveyors estimated up to 110 mph, and it was straight-line wind, not a tornado.', wrong: '' },
];

export const ADVANCED: Lesson = { id: 'advanced', title: 'Advanced practice storm', covers: [], extra: true, drill: true, seconds: 600, steps: [
  { title: 'When the clues disagree', text: 'It is 7:09 pm in Kansas, on a day in spring. The maps show the same moments on your own clock. This storm is over, and we know what happened. This time the radar is less clear. Some storms look terrible and do nothing. Some look plain and do damage.',
    list: ['Say how sure you are. “Not certain” can be the right answer.', 'Work out why two maps disagree.', 'Know what this radar cannot see.', 'Find a small tornado that is easy to miss.'],
    means: 'After each answer you see what an expert would check next, and what really happened.', fools: 'Practice only. In real weather, follow official warnings, even when the radar looks unclear to you.' },
], checks };
