import type { Check, Lesson, Quiz } from './lessons';
import type { LL } from '../state';

/**
 * The exam: one real afternoon with many storms, one tornado and a crowd of look-alikes.
 * Truth comes from NOAA Storm Events (NWS damage surveys, events 813097, 816986 and 817126) and local storm reports.
 * Times there are CST: 14:05 CST is 20:05 UTC and 3:05 pm local daylight time.
 * Every position was measured on the first low sweep of the scan a question shows, not on the last one.
 */
const utc = (h: number, m: number) => Date.UTC(2019, 3, 30, h, m);
const KSGF = { station: 'KSGF', motion: { dir: 230, kt: 28 } }, WIDE = { c: [36.98, -93.6] as LL, z: 7.6 };
/** The scan of 20:17 UTC, with two before it. */
const SCAN = { ...KSGF, until: utc(20, 18) }, LATER = { ...KSGF, until: utc(20, 29) };
const HAIL: LL = [36.68, -94.41], RAIN: LL = [37.52, -92.87], BROAD: LL = [37.19, -93.94], STRIPE: LL = [37.68, -93.76], TORNADO: LL = [36.37, -92.96], YOU: LL = [36.45, -93.76];
const n0 = (x: number) => String(Math.round(x)), n1 = (x: number) => x.toFixed(1).replace('-', '\u2212');

const LOOKALIKES: Quiz['near'] = [
  { at: [36.42, -92.88], km: 24, say: 'Right storm. Now find the exact spot: the round dot in Rotation.' },
  { at: HAIL, km: 22, label: 'Hail', say: 'The brightest storm, with a big hook. But its Rotation is scattered, and the low Correlation fills the whole hail core. No tornado was reported here at this time.' },
  { at: [36.92, -94.41], km: 10, say: 'There is a smudge in Rotation, but no tight couplet and no low Correlation spot with it.' },
  { at: BROAD, km: 20, label: 'Broad spin', say: 'The spin here is miles wide. Rotation shows a faint curve, not a dot, and there is no debris. No tornado was reported here yet.' },
  { at: [37.73, -93.72], km: 28, label: 'Long stripe', say: 'That is the long stripe again. Winds pass each other along a line, with no single tight pair.' },
  { at: [37.47, -93.19], km: 9, label: 'Noise', say: 'A bright speck, but hardly any echo and no couplet. That is noise.' },
  { at: RAIN, km: 26, label: 'Heavy rain', say: 'A big storm, but all one color on Storm-relative. No couplet, no tornado.' },
  { at: [37.02, -93.42], km: 27, label: 'Weak echo', say: 'Correlation is low all around the radar because the echo is so weak. Debris needs a strong echo.' },
  { at: [36.14, -94.02], km: 20, say: 'An ordinary storm. It has no couplet and no low Correlation spot.' },
  { at: [36.2, -95.5], km: 60, say: 'That is much more than 80 miles from the radar. The beam is too high to judge it. Look closer in.' },
];

const checks: Check[] = [
  { tips: [{ on: 'products', say: 'Rain is on the left, wind on the right. Click a map, then pick a product here to change it.', phone: 'Tap Storm-relative above the question to see the wind inside a storm.' }, { on: 'play', say: 'Play the last three scans to see how the storms move.' }],
    ask: 'Three storms are marked. You cannot watch them all. Which one can wait?', hint: 'Look at Storm-relative. Find red and green side by side.',
    quiz: { view: { ...SCAN, ...WIDE, product: 'REF' }, products: ['REF', 'SRV'], count: 3, pins: [{ at: HAIL, label: '1' }, { at: RAIN, label: '2' }, { at: BROAD, label: '3' }], answer: [] },
    right: 'Storm 2 is big, but it is all one color on Storm-relative. It has no couplet.', wrong: '',
    options: [{ text: 'Storm 1', say: 'Storm 1 has a pink core, a hook, and red beside green. Keep watching it.' }, { text: 'Storm 2', ok: true, say: 'Storm 2 is big, but it is all one color on Storm-relative. It has no couplet. Size alone is not danger.' }, { text: 'Storm 3', say: 'Storm 3 has gray-green beside bright orange. That is broad spin. Keep watching it.' }] },

  { tips: [{ on: 'map', say: 'Four maps are open and move together. Click one, then pick another product for it.', phone: 'Compare products at this spot. Switch above the question.' }, { on: 'products', say: 'The product you pick goes to the map with the orange border.', phone: 'Look at Correlation, then Differential refl. and Storm-relative.' }],
    ask: 'Storm 1 has a hook, and Correlation is low in it. What is making it low?', hint: 'How wide is the low patch? Now look at the same place on Differential reflectivity. Gray means round.',
    quiz: { view: { ...SCAN, c: [36.7, -94.33], z: 9.3, product: 'REF' }, products: ['REF', 'RHO', 'ZDR', 'SRV'], split: true, count: 3, pins: [{ at: HAIL, label: '1' }], answer: [] },
    right: 'Hail. The low patch fills the pink core, and the shape there is round. Hail of 1.25 inches was reported here 6 minutes earlier.', wrong: '',
    options: [{ text: 'Tornado debris', say: 'Debris is a small spot, right on the couplet. This patch is miles wide and covers the pink core.' }, { text: 'Hail', ok: true, say: 'The low patch fills the pink core, and the shape there is round. Hail mixed with rain lowers Correlation, and so does a beam that hits many things at once. Hail of 1.25 inches was reported here 6 minutes earlier.' }, { text: 'Echo that is too weak', say: 'Weak echo does score low. But this is the strongest echo on the map.' }] },

  { tips: [{ on: 'products', say: 'Rotation and Storm-relative are side by side. Click a map, then pick another product for it.', phone: 'Compare Rotation with Storm-relative at the same place.' }, { on: 'tilt', say: 'Each line is one tilt of the dish. Go higher to look farther up in the storm.' }],
    ask: 'Rotation lights up at mark 4. Is that a tornado?', hint: 'Look at the shape of the bright patch. Then find the same place on Storm-relative.',
    quiz: { view: { ...SCAN, c: [37.72, -93.6], z: 8.9, product: 'ROT' }, products: ['ROT', 'SRV'], count: 3, pins: [{ at: STRIPE, label: '4' }], answer: [] },
    right: 'No. The bright patches form a long stripe. A tornado makes one tight pair.', wrong: '',
    options: [{ text: 'Yes, it is a big bright patch', say: 'Bright is a reason to look, not an answer. Check its shape on Storm-relative.' }, { text: 'No, it is a long stripe', ok: true, say: 'Winds pass each other all along a line here. A tornado makes one tight pair. No tornado was reported near 4.' }, { text: 'No, there is no storm there', say: 'Check Reflectivity. There is a strong storm at 4. Look at the shape of the bright patch.' }] },

  { tips: [{ on: 'map', say: 'Zoom in close. Click to mark your pick, then check it. Nothing counts until you check.' }, { on: 'layout', say: 'Switch between one map and four maps here.' }, { on: 'map', say: 'The app marks rotation with a spinning symbol and hail with a dot. It marks more places than are dangerous, so check each one.' }],
    ask: 'Your turn. One storm within 80 miles of the radar has a tornado on the ground. Click it.', hint: 'Do not start with the brightest storm. Zoom in and find one small round dot in Rotation. Red must touch green there, and Correlation must drop at the same spot.',
    quiz: { view: { ...SCAN, ...WIDE, product: 'REF' }, products: ['REF', 'SRV', 'ROT', 'RHO'], split: true, count: 3, answer: [{ at: TORNADO, km: 12, label: 'Tornado' }], near: LOOKALIKES },
    right: 'A small storm, far from the radar, with hardly any hook. But three maps agree in one spot: tight couplet, round dot, low Correlation. This tornado was down from 3:05 to 3:19 pm local time near Bergman, Arkansas. It damaged homes.', wrong: 'No tight couplet there. Pick one spot and compare all four maps.' },

  { tips: [{ on: 'products', say: 'Find a strong core on the left map. Then look at the same place on the right one.', phone: 'Find a strong core on Reflectivity. Then check the same place on Differential refl.' }],
    ask: 'Now find hail. Click a storm core that is strong and round.', hint: 'Find red or pink on Reflectivity. Then look at the same place on Differential reflectivity. Hail is gray or blue. Yellow and orange are big raindrops.',
    quiz: { view: { ...SCAN, ...WIDE, product: 'REF' }, products: ['REF', 'ZDR'], count: 3, answer: [{ at: [36.67, -94.42], km: 6, label: 'Hail' }], near: [{ at: TORNADO, km: 4, say: 'That is the tornado you found. Debris can look round too. Find a hail core.' }],
      judge: ({ v }) => { const d = v.REF?.max ?? 0, z = v.ZDR?.mean ?? 9; return d < 57 ? { ok: false, say: d < 25 ? 'Not much is falling there.' : `Only ${n0(d)} dBZ. Hail this big gives a stronger echo.` } : z < 1.3 ? { ok: true, say: `Strong at ${n0(d)} dBZ, and round at ${n1(z)} dB. That fits hail. Hail of 1.25 inches was reported near here 6 minutes earlier.` } : { ok: false, say: `Strong at ${n0(d)} dBZ, but flat at ${n1(z)} dB. That fits big raindrops. Find a rounder core.` }; } },
    right: 'Pink on Reflectivity and gray on Differential reflectivity. Hail of 1.25 inches was reported here 6 minutes earlier.', wrong: 'Look for pink.' },

  { tips: [{ on: 'play', say: 'Play the loop. Which storm is really coming toward the pin?' }, { on: 'map', say: 'Each line shows where a storm is heading, with a tick every 15 minutes.' }, { on: 'measure', say: 'Open Tools and pick Measure. See how far its front edge moves from one scan to the next.', phone: 'This button opens the tools. Pick Measure to see how far the front edge moves between scans.' }],
    ask: 'You are at the pin, and it is dry. In how many minutes will rain reach you?', hint: 'Play the loop and watch which way each storm moves. Which one is really coming at you? The scans are 6 minutes apart, and the rings are 5, 10, 15 and 20 miles from you.',
    quiz: { view: { ...KSGF, until: utc(20, 58), c: [36.45, -93.98], z: 8.9, product: 'REF' }, products: ['REF'], count: 11, future: 7, pin: { at: YOU, label: 'You' }, answer: [],
      guess: { min: 38, ok: 8, early: 'Too soon. The small storm to your southwest is the one coming, at about 3 miles per scan. The big hail storm passes to your north.', late: 'Too late. Do not wait for the big hail storm. It passes to your north. The small storm to your southwest gets here first.' } },
    right: 'The big hail storm passed to the north. The small storm from the southwest brought green after 35 minutes and yellow after 41.', wrong: '' },

  { tips: [{ on: 'map', say: 'Zoom in on one town at a time. All four maps follow.', phone: 'Zoom in on one town at a time. Then switch products to compare.' }, { on: 'play', say: 'Play the loop to see which side of town the storm is on.' }],
    ask: 'It is 3:28 pm in Missouri, 11 minutes after the tornado you found. You can phone one town first. Which one?', hint: 'Storms change fast. Zoom in on each town. Look for a couplet, a round dot in Rotation, and which side the storm is on.',
    quiz: { view: { ...LATER, c: [36.85, -93.55], z: 7.9, product: 'REF' }, products: ['REF', 'SRV', 'ROT', 'RHO'], split: true, count: 3, pins: [{ at: [37.2145, -93.84], label: 'Miller' }, { at: [36.761, -94.193], label: 'Stella' }, { at: [36.315, -93.01], label: 'Bergman' }, { at: [37.209, -93.292], label: 'Springfield' }], answer: [] },
    right: 'Miller. The broad spin you saw at 3 has become a hook, a tight couplet and a round dot, right at the town. That tornado was down from 3:22 to 3:34 pm local time.', wrong: '',
    options: [{ text: 'Bergman', say: 'The tornado already passed here. The storm is now 10 miles to the northeast, moving away.' }, { text: 'Stella', say: 'Call them next. The spin in the hail storm is 8 miles away and coming. But at another town, a tornado is already there.' }, { text: 'Miller', ok: true, say: 'The broad spin from storm 3 has tightened into a hook, a couplet and a round dot, right at the town. That tornado was down from 3:22 to 3:34 pm local time. Stella was next: a tornado touched down 4 miles from it at 3:42 pm.' }, { text: 'Springfield', say: 'The biggest city, but the nearest strong spin is 30 miles away. Another town has minutes less.' }] },
];

export const EXAM: Lesson = { id: 'practice', rev: 'b', title: 'Practice storm', covers: [], extra: true, drill: true, seconds: 480, steps: [
  { title: 'You are on shift', text: 'It is 3:17 pm in Missouri and Arkansas, on a day in spring. The maps show the same moment on your own clock. Many storms are up at once. Most only look dangerous. You work on the real radar page, and every control works. The app’s storm symbols and paths are on, but it can be fooled too. Official warnings are hidden.',
    list: ['Rule out the false alarms.', 'Find the tornado.', 'Find hail, and work out when rain will reach you.', 'Decide who to warn first.'], fools: 'The brightest storm, the biggest hook and the brightest Rotation. Check more than one map before you decide.' },
], checks };
