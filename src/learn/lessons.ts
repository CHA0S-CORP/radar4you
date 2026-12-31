import type { LL } from '../state';
import type { ProductId } from '../render/palettes';
import { ANDOVER, LAWRENCE, MORE, NEWCASTLE, SAN_ANTONIO, WASHINGTON } from './questions';
import { EXAM } from './exam';
import { ADVANCED } from './exam2';

/**
 * The guided tutorial, as data. Every radar picture is a real archived scan drawn by this app.
 * Mark positions are percentages of the picture; places are latitude and longitude, projected from the view.
 */
export interface View { station: string; until: number; product: ProductId; el?: number; c: LL; /** Map zoom for a picture 1200 px wide. */ z: number; motion?: { dir: number; kt: number }; /** Opens the 3D box here. */ volume?: { at: LL; half: number } }
export interface Mark { x: number; y: number; /** Ring radius, percent of picture width. */ r: number; label: string; side: 'left' | 'right' | 'top' | 'bottom' }
export interface Picture { src: string; alt: string; when: string; view?: View; marks?: Mark[]; places?: [name: string, at: LL][]; /** Warning outline. */ area?: { ring: LL[]; label: string }; credit?: string; /** The page a photo comes from. */ from?: string; /** What to look for once the app is open. */ look?: string; /** A turntable: this many pictures, `src-0` onward, once around the storm. */ turn?: number }
export interface Tab { name: string; pic: Picture; note: string }
export type Drawing = 'beam' | 'mix' | 'shape' | 'symbols';
export interface Step { title: string; text?: string; looks?: string; means?: string; fools?: string; list?: string[]; pic?: Picture; tabs?: Tab[]; draw?: Drawing; links?: Link[]; /** Things to do in the live app, ticked off as they are done. */ tasks?: true }
/** What the radar measured around a click, in the units people see. */
export interface Reading { mi: number; ft: number; v: Partial<Record<ProductId, { max: number; min: number; mean: number }>>; /** Share of the area where the wind is unknown, from range folding. */ rf?: Partial<Record<ProductId, number>> }
export interface Place { at: LL; km: number; label?: string }
/** A question on the live map, over a real archived scan. */
export interface Quiz {
  view: View; products: ProductId[]; /** Map symbols to show. None by default, so they cannot give the answer away. */ symbols?: ('cells' | 'tracks' | 'hazards' | 'sites' | 'reports')[]; /** Needs every tilt, not only the lowest. */ full?: true; /** Shows the first four products side by side, except on phones. */ split?: true; count?: number; /** Scans at the end kept hidden until the answer. */ future?: number;
  pin?: { at: LL; label: string }; /** Places to choose between. */ pins?: { at: LL; label: string }[]; area?: { ring: LL[]; label: string }; /** Circled once solved. */ answer: Place[]; /** Wrong places with their own reply. Those with a label are named once solved. */ near?: (Place & { say: string; /** So close, or so easy to mistake, that picking it costs no star. */ free?: true })[];
  /** Graded from the values under the click. Without it, by distance to an answer. */ judge?: (r: Reading) => { ok: boolean; say: string; /** A fair answer that is not the best one. It costs no star. */ free?: boolean };
  /** Minutes until rain arrives, how far off still counts, and what to say about a guess that is too low or too high. */ guess?: { min: number; ok: number; early?: string; late?: string };
  /** A number read off the map with a slider, how far off still counts, and what to say when it is too low or too high. */ slide?: { value: number; ok: number; from: number; to: number; step: number; start: number; unit: string; label: string; low: string; high: string };
  /** Always circled, so that a choice can name them. */ circles?: Place[]; /** Dashed distance rings, in miles. */ rings?: { at: LL; mi: number[] };
}
/** A note beside a real control of the radar page, found by its data-tip name. */
export interface Tip { on: 'products' | 'tilt' | 'play' | 'layout' | 'measure' | 'map'; say: string; /** For phones, which show one map at a time. */ phone?: string }
export interface Check { /** Shown one at a time in the practice storm. */ tips?: Tip[]; /** A picture the question is about, shown under it. */ shot?: { src: string; alt: string; says: string }; ask: string; hint: string; quiz: Quiz; right: string; wrong: string; options?: { text: string; ok?: true; say: string }[] }
export interface Lesson { id: string; title: string; covers: ProductId[]; /** Beyond the core course, so not counted in its reading time. */ extra?: true; /** Its questions are asked on the full radar page. */ drill?: true; /** Changed when the questions are replaced, so that old stars do not count for new ones. */ rev?: string; /** Time to allow, when counting words would be far off. */ seconds?: number; steps: Step[]; checks: Check[] }

const at = (y: number, mo: number, d: number, h: number, mi: number) => Date.UTC(y, mo - 1, d, h, mi);
type Scan = Pick<View, 'station' | 'until' | 'c' | 'z'>;
const MOORE = { station: 'KTLX', until: at(2013, 5, 20, 20, 21) }, HONDO: Scan = { station: 'KDFX', until: at(2021, 4, 29, 0, 28), c: [29.38, -99.05], z: 9.5 };
const GREEN: Scan = { station: 'KDMX', until: at(2024, 5, 21, 20, 38), c: [41.32, -94.42], z: 10 }, MAY: Scan = { station: 'KPAH', until: at(2021, 12, 11, 3, 30), c: [36.83, -88.5], z: 10.3 };
const RENO: Scan = { station: 'KTLX', until: at(2013, 5, 31, 23, 24), c: [35.47, -97.92], z: 10.4 }, BOW: Scan = { station: 'KDVN', until: at(2020, 8, 10, 17, 44), c: [41.8, -91.4], z: 8.1 };
const SPRINGS: Scan = { station: 'KPUX', until: at(2018, 8, 6, 20, 21), c: [38.8, -104.8], z: 10 };
const n0 = (x: number) => Math.round(x).toLocaleString('en-US'), n1 = (x: number) => x.toFixed(1).replace('-', '\u2212');
const STORM3D = { at: [29.4, -99.17] as LL, half: 32 };
const SAC = { station: 'KDAX', until: at(2021, 10, 24, 19, 57) };
const WHEN = { moore: 'Moore, Oklahoma, May 20, 2013', hondo: 'Near Hondo, Texas, April 28, 2021', green: 'Greenfield, Iowa, May 21, 2024', may: 'Mayfield, Kentucky, December 10, 2021', reno: 'El Reno, Oklahoma, May 31, 2013', bow: 'Eastern Iowa, August 10, 2020', sac: 'Sacramento, California, October 24, 2021', springs: 'Colorado Springs, Colorado, August 6, 2018' };
/** The place under a point in a picture, given in percent. */
export function spotOf(v: Pick<View, 'c' | 'z'>, x: number, y: number): LL {
  const s = 512 * 2 ** v.z, my = (la: number) => (1 - Math.log(Math.tan(Math.PI / 4 + (la * Math.PI) / 360)) / Math.PI) / 2, m = my(v.c[0]) + ((y - 50) / 100) * 800 / s;
  return [(Math.atan(Math.sinh(Math.PI * (1 - 2 * m))) * 180) / Math.PI, v.c[1] + (((x - 50) / 100) * 1200 / s) * 360];
}
type Places = [string, LL][];
const HONDO_TOWN: Places = [['Hondo', [29.347, -99.141]]], GREEN_TOWN: Places = [['Greenfield', [41.305, -94.461]]], MAY_TOWN: Places = [['Mayfield', [36.742, -88.637]]], RENO_TOWN: Places = [['El Reno', [35.532, -97.955]]], BOW_TOWNS: Places = [['Cedar Rapids', [41.978, -91.666]], ['Iowa City', [41.661, -91.53]]];
const hondo = (src: string, product: ProductId, alt: string, look: string, marks?: Mark[]): Picture => ({ src, alt, look, marks, when: WHEN.hondo, view: { ...HONDO, product }, places: HONDO_TOWN });

const bowRef: Picture = { src: 'derb-ref', alt: 'Reflectivity of a line of storms bulging east in a smooth arc across eastern Iowa.', when: WHEN.bow, view: { ...BOW, product: 'REF' }, places: BOW_TOWNS, look: 'Follow the smooth front edge of the arc.' };
const mayRef: Picture = { src: 'may-ref', alt: 'Reflectivity of a supercell with a hook curling around a small pink dot on its south side.', when: WHEN.may, view: { ...MAY, product: 'REF' }, places: MAY_TOWN, look: 'Find the hook on the south side.' };
const maySrv: Picture = { src: 'may-srv', alt: 'Storm-relative velocity near Mayfield, with one place where bright red touches blue.', when: WHEN.may, view: { ...MAY, product: 'SRV' }, places: MAY_TOWN, look: 'Red against blue, northeast of Mayfield.' };
const mayRot: Picture = { src: 'may-rot', alt: 'Rotation near Mayfield. A pink center with yellow around it, a blue spot beside it, and faint smudges elsewhere.', when: WHEN.may, view: { ...MAY, product: 'ROT' }, places: MAY_TOWN, look: 'Switch to Storm-relative. The couplet is in the same place.' };
const greenVel: Picture = { src: 'green-veld', alt: 'Velocity over Greenfield. Almost everything is green or teal, with one faint gray-red patch north of a blue patch.', when: WHEN.green, view: { ...GREEN, product: 'VELD' }, places: GREEN_TOWN, look: 'Nearly everything is moving toward the radar, off to the northeast.' };
const greenSrv: Picture = { src: 'green-srvm', alt: 'Storm-relative velocity over Greenfield. A bright orange patch sits directly above a green patch.', when: WHEN.green, view: { ...GREEN, product: 'SRV', motion: { dir: 220, kt: 45 } }, places: GREEN_TOWN, look: 'Find orange touching green, just east of Greenfield.' };
const mooreRef: Picture = { src: 'moore-ref', alt: 'Reflectivity over Moore. A narrow arm drops south from the main storm and ends in a bright pink ball.', when: WHEN.moore, view: { ...MOORE, product: 'REF', c: [35.36, -97.45], z: 10.4 }, look: 'Step back a scan or two and watch the hook change.' };
const csRef: Picture = { src: 'cs-ref', alt: 'Reflectivity over Colorado Springs. A pink core on the west end of a red band.', when: WHEN.springs, view: { ...SPRINGS, product: 'REF' }, look: 'Compare the pink end of the red band with the other end.' };
const csZdr: Picture = { src: 'cs-zdr', alt: 'Differential reflectivity over Colorado Springs. Gray and lavender at the west end, orange and yellow farther east.', when: WHEN.springs, view: { ...SPRINGS, product: 'ZDR' }, look: 'Gray at the west end, orange at the east end.' };
const turn = (mode: string, alt: string): Picture => ({ src: `turn-${mode}`, alt, turn: 24, when: WHEN.hondo, view: { ...HONDO, product: 'REF', volume: STORM3D }, look: 'Drag the storm to turn it. Pick Shell, Cloud or Real at the top.' });
const mooreWide: Picture = { src: 'moore-wide', alt: 'Several storms with yellow and red centers in a broken line across central Oklahoma.', when: WHEN.moore, view: { ...MOORE, product: 'REF', c: [35.3, -97.4], z: 8.3 }, look: 'The radar site is the small triangle marked KTLX.' };

const COURSE: Lesson[] = [
  { id: 'how', title: 'How radar sees a storm', covers: [], steps: [
    { title: 'Send a pulse, then listen', text: 'Radar works like shouting in a canyon. The dish sends a radio pulse, then listens for the echo from rain, hail, even bugs. A long wait means far away. A strong echo gets a bright color.',
      pic: { ...mooreWide, marks: [{ x: 41, y: 88, r: 8, label: 'Strong echo', side: 'right' }, { x: 82, y: 66, r: 7, label: 'Almost no echo', side: 'bottom' }] } },
    { title: 'The beam climbs as it goes', draw: 'beam', text: 'The beam points up a little, and Earth curves away under it. So far from the radar, you see only the upper part of a storm. Drag the slider.',
      means: 'The dish circles at several angles, called tilts. A full set takes 4 to 7 minutes in stormy weather and up to 10 on a quiet day, so every picture is a little old.' },
  ], checks: [{ ask: 'Click the storm that radar sees highest up.', hint: 'The beam climbs with distance. Look for the storm farthest from KTLX.',
    quiz: { view: { ...MOORE, product: 'REF', c: [35.8, -97.1], z: 7.4 }, products: ['REF'], answer: [{ at: [36.96, -96.18], km: 14 }], judge: ({ mi, ft, v }) => ((v.REF?.max ?? 0) < 35 ? { ok: false, say: 'There is not much of a storm there. Click a yellow or red one.' } : mi >= 85 ? { ok: true, say: `That storm is ${n0(mi)} miles out, so the lowest beam cuts through it ${n0(ft)} feet up.` } : { ok: false, say: `That one is only ${n0(mi)} miles from the radar, and the beam is ${n0(ft)} feet up. Look farther out.` }) },
    right: 'This storm is more than 85 miles from the radar. The lowest beam is far above the ground there.', wrong: 'Look farther from the radar.' }] },

  { id: 'ref', title: 'Reflectivity', covers: ['REF'], steps: [
    { title: 'Read the colors', looks: 'Color shows echo strength, measured in dBZ. Green is light, yellow starts near 40, red near 55, pink above 60.', means: 'Yellow is heavy rain. Red is very heavy rain, sometimes with hail. Pink often means hail.', fools: 'Hail, debris, birds and melting snow can all look like heavy rain.',
      pic: hondo('hondo-ref', 'REF', 'Reflectivity of a supercell near Hondo, Texas. A narrow pink streak runs through a red core, with yellow and green around it.', 'Point at the pink streak and read the number at the top right.', [{ x: 18, y: 26, r: 6, label: 'Heavy rain', side: 'top' }, { x: 45, y: 28, r: 5, label: 'About 55 dBZ', side: 'right' }, { x: 55, y: 57, r: 5, label: 'Weak echo', side: 'right' }]) },
  ], checks: [{ ask: 'Click the spot where large hail is most likely.', hint: 'Go for the top of the color scale: pink.',
    quiz: { view: { ...SAN_ANTONIO, product: 'REF' }, products: ['REF'], answer: [{ at: [29.58, -98.75], km: 4 }], judge: ({ v }) => { const d = v.REF?.max ?? 0; return d >= 61 ? { ok: true, say: `You found ${n0(d)} dBZ. Minutes later, hail of 4 inches and more was reported in San Antonio, Texas.` } : { ok: false, say: d < 20 ? 'Almost nothing is falling there.' : `That is ${n0(d)} dBZ, ${d < 40 ? 'light to moderate rain' : 'heavy rain'}. Find something stronger.` }; } },
    right: 'The pink spot is above 60 dBZ. Minutes later, hail of 4 inches and more was reported in San Antonio, Texas.', wrong: 'Look for pink.' }] },

  { id: 'shape', title: 'Storm shapes', covers: ['REF'], steps: [
    { title: 'A line and a loner', looks: 'A line is a wall of storms. A supercell is one big storm.', means: 'Lines mostly bring wind and rain. Supercells rotate, and make most violent tornadoes and giant hail.', fools: 'Lines can make tornadoes too, often quickly.',
      pic: { src: 'may-wide', alt: 'A long line of storms from Arkansas to Illinois, with one separate, strong storm ahead of it in western Kentucky.', when: WHEN.may, view: { ...MAY, c: [36.95, -89], z: 7.9, product: 'REF' }, look: 'Compare the line with the storm ahead of it.', marks: [{ x: 33, y: 55, r: 10, label: 'Line of storms', side: 'left' }, { x: 64, y: 55, r: 7, label: 'Supercell', side: 'right' }] } },
    { title: 'The bow echo', looks: 'Part of a line bulges forward like a bow.', means: 'Strong wind is pushing the middle ahead. Gusts here were estimated near 140 mph.', fools: 'The wind can arrive before the rain.',
      pic: { ...bowRef, marks: [{ x: 51, y: 48, r: 5, label: 'Front of the bow', side: 'right' }] } },
    { title: 'The hook', looks: 'A curl on the south or southwest side of a supercell.', means: 'The storm is spinning and pulling rain around itself. The pink ball is debris from a tornado.', fools: 'Many hooks never make a tornado. Check the wind.',
      pic: { ...mooreRef, marks: [{ x: 37, y: 50, r: 3.6, label: 'Hook', side: 'left' }, { x: 42.5, y: 60, r: 4.4, label: 'Debris ball', side: 'right' }, { x: 52, y: 26, r: 9, label: 'Main rain area', side: 'right' }] } },
  ], checks: [{ ask: 'Find the supercell.', hint: 'It stands alone, ahead of the line, and it is the strongest one.',
    quiz: { view: { station: 'KPAH', until: at(2021, 12, 11, 2, 42), product: 'REF', c: [36.95, -89.3], z: 7.7 }, products: ['REF'], answer: [{ at: [36.49, -89.28], km: 18 }], near: [{ at: [37.147, -87.6], km: 22, say: 'Good eye. That one stands alone too, but it is weaker. Find the strongest.' }] },
    right: 'Yes. This storm put down the tornado that hit Mayfield, Kentucky, 45 minutes later.', wrong: 'That is not it. A supercell stands on its own, with a strong core and a hook.' }] },

  { id: 'vel', title: 'Velocity', covers: ['VELD'], steps: [
    { title: 'Find the radar first', looks: 'Green blows toward the radar, red blows away. Faster toward turns teal, blue, violet. Faster away turns orange, yellow, pink.', means: 'Here wind arrives from the northwest, crosses the radar and leaves. One wind, two colors.', fools: 'Radar feels only wind along its beam. Wind blowing across it looks gray, as if calm.',
      pic: { src: 'dera-veld', alt: 'Velocity around the Des Moines radar. Blue and violet northwest of the radar, orange and red south and east of it.', when: 'Central Iowa, August 10, 2020', view: { station: 'KDMX', until: at(2020, 8, 10, 15, 55), product: 'VELD', c: [41.75, -93.75], z: 8.4 }, look: 'Point at each side of the radar. Minus is toward, plus is away.', marks: [{ x: 45, y: 41, r: 5.5, label: '80 knots toward', side: 'left' }, { x: 56.5, y: 47, r: 4.2, label: 'Away', side: 'top' }, { x: 36, y: 62.5, r: 4, label: 'Across the beam', side: 'left' }] } },
  ], checks: [{ ask: 'Click where the wind blows fastest toward the radar.', hint: 'The radar is KDVN, at the right. Toward goes green, blue, then violet.',
    quiz: { view: { ...BOW, product: 'VELD', c: [41.75, -91.2] }, products: ['VELD'], answer: [], judge: ({ v }) => { const w = v.VELD; return !w ? { ok: false, say: 'No wind was measured there. Radar needs rain or hail to see wind.' } : w.mean > 8 ? { ok: false, say: `That wind blows away from the radar at ${n0(w.max)} knots. Red is away.` } : -w.min >= 85 ? { ok: true, say: `${n0(-w.min)} knots toward the radar. That is ${n0(-w.min * 1.151)} mph, as strong as a hurricane.` } : { ok: false, say: `That is ${n0(Math.max(0, -w.min))} knots toward the radar. Somewhere it is much faster.` }; } },
    right: 'The violet area is racing toward the radar at about 100 knots, or 115 mph. That is the wind up in the beam, not at the ground.', wrong: 'Look for violet.' }] },

  { id: 'couplet', title: 'Finding rotation', covers: ['SRV', 'VELD'], steps: [
    { title: 'Take away the storm’s own motion', text: 'Think of a spinning top on a moving train. From the platform you mostly notice the train. Storm-relative velocity puts you on the train, so you see the spin.',
      tabs: [{ name: 'Velocity', pic: greenVel, note: 'The storm is racing toward the radar, so almost everything is green.' },
        { name: 'Storm-relative', pic: { ...greenSrv, places: undefined, marks: [{ x: 55, y: 30, r: 5, label: 'Away', side: 'right' }, { x: 53.5, y: 49, r: 4, label: 'Toward', side: 'right' }] }, note: 'Take away the storm’s 45 knots, and the spin stands out.' }],
      fools: 'Use plain velocity, not this, for wind speed.' },
    { title: 'The couplet', looks: 'Strong toward and strong away, touching side by side.', means: 'Wind going opposite ways, side by side, means spin. The tighter and brighter the pair, the stronger the spin.', fools: 'Radar usually sees the wide spin above a tornado, not the tornado itself.',
      pic: { src: 'reno-veld', alt: 'Velocity near El Reno. A yellow and pink patch sits directly north of a blue and violet patch.', when: WHEN.reno, view: { ...RENO, product: 'VELD' }, look: 'Read the speeds on both sides of the couplet.', places: RENO_TOWN, marks: [{ x: 53, y: 41, r: 3.4, label: '80 knots away', side: 'right' }, { x: 52, y: 55, r: 4.5, label: '90 knots toward', side: 'left' }] } },
  ], checks: [{ ask: 'Click the couplet.', hint: 'Look for bright red touching blue. Zoom in if you need to.',
    quiz: { view: { ...MAY, product: 'SRV' }, products: ['SRV', 'REF'], /* Measured on the first low sweep, which is the one a question shows. Pictures show the last, minutes later. */ answer: [{ at: [36.752, -88.628], km: 4 }] },
    right: 'A violent tornado was on the ground here.', wrong: 'Not there. You want the strongest red right beside the strongest blue.' }] },

  { id: 'rot', title: 'Rotation', covers: ['ROT'], steps: [
    { title: 'Rotation shows spin', looks: 'Yellow, red and pink spots on a dark map. Blue spins the other way.', means: 'The app looks for couplets for you. Warm colors spin counterclockwise, like most US tornadoes.', fools: 'Noise makes small spots too. Always check for a couplet.',
      pic: { ...mayRot, marks: [{ x: 38.8, y: 64.5, r: 3.5, label: 'Strongest spin', side: 'left' }, { x: 17, y: 88, r: 3.5, label: 'Weak', side: 'right' }] } },
  ], checks: [{ ask: 'Many spots light up. Click the one with a real tornado.', hint: 'Switch to Storm-relative. Only one spot has a strong couplet, and it is on the edge of a strong storm.',
    quiz: { view: { ...WASHINGTON, product: 'ROT' }, products: ['ROT', 'SRV', 'REF'], answer: [{ at: [40.735, -89.405], km: 6, label: 'Tornado' }] },
    right: 'Rotation and a tight couplet agree, on the edge of a strong storm. A violent tornado was near Washington, Illinois.', wrong: 'Switch products here. If there is no couplet and no strong storm, it is probably noise.' }] },

  { id: 'cc', title: 'Correlation and debris', covers: ['RHO'], steps: [
    { title: 'Does it all look the same?', draw: 'mix', text: 'Correlation is a sameness score. Radar looks at everything floating in one spot and asks: are these all alike? All alike scores near 1. A jumble scores lower. Try each one.', fools: 'Very big hail, over 2 inches, can score below 0.85. That is close to debris.' },
    { title: 'Spot tornado debris', text: 'A tornado throws boards, leaves and dirt into the air. Nothing is more mixed, so you get a small blue hole in a red storm.', means: 'Look for three clues in one place: low sameness, strong echo, and spin. All three together is likely debris.', fools: 'Hail, melting snow and the thin edges of a storm score low too. Trust it only when all three clues sit on the same spot.',
      tabs: [{ name: '1. Jumbled', pic: { src: 'green-rho', alt: 'Correlation over Greenfield. A small blue hole in a red and orange storm.', when: WHEN.green, view: { ...GREEN, product: 'RHO' }, places: GREEN_TOWN, look: 'The small blue hole is the debris.', marks: [{ x: 47.5, y: 50, r: 5, label: 'Score 0.7', side: 'top' }] }, note: 'Correlation: a small blue hole. Things here do not match.' },
        { name: '2. Strong', pic: { src: 'green-ref', alt: 'Reflectivity over Greenfield. A pink spot in the same place.', when: WHEN.green, view: { ...GREEN, product: 'REF' }, places: GREEN_TOWN, look: 'A pink spot sits over Greenfield.', marks: [{ x: 47, y: 51.5, r: 3.5, label: '66 dBZ', side: 'left' }] }, note: 'Reflectivity: a strong echo in the same spot. It is not thin air.' },
        { name: '3. Spinning', pic: { ...greenSrv, marks: [{ x: 51, y: 43, r: 5.5, label: 'Couplet', side: 'left' }] }, note: 'Storm-relative: a couplet right beside it.' }] },
    { title: 'What debris means', text: 'This is the Moore tornado and what it left behind. Radar saw pieces of buildings like these.', means: 'Damage is already happening. Never wait for debris before sheltering. Most tornadoes never show any on radar.',
      tabs: [{ name: 'The tornado', pic: { src: 'sky-moore', alt: 'A very wide, dark tornado reaching the ground behind flat green fields, seen from a highway.', when: 'Moore tornado, seen from south Oklahoma City, May 20, 2013', credit: 'Photo: Ks0stm, CC BY-SA 3.0', from: 'https://commons.wikimedia.org/wiki/File:May_20,_2013_Moore,_Oklahoma_tornado.JPG' }, note: 'The wide, dark shape is the tornado. It is the storm from the hook page.' },
        { name: 'The next day', pic: { src: 'moore-damage', alt: 'A large steel tank lying among broken boards beside a wrecked house, under a gray sky.', when: 'Moore, Oklahoma, May 21, 2013', credit: 'Photo: Doug Speheger, National Weather Service', from: 'https://www.weather.gov/oun/events-20130520' }, note: 'Broken boards and a steel tank beside a wrecked house.' }] },
  ], checks: [{ ask: 'Click the likely tornado debris.', hint: 'Find a small blue and green spot inside the storm. Then switch to Storm-relative and look for a couplet there.',
    quiz: { view: { ...LAWRENCE, product: 'RHO' }, products: ['RHO', 'REF', 'SRV'], answer: [{ at: [38.932, -95.188], km: 4, label: 'Debris' }], near: [{ at: [38.98, -95.95], km: 28, say: 'There is no storm there. The echo is so weak that the score means nothing.' }] },
    right: 'Jumbled, strong and spinning, all in one place. A tornado was on the ground here, near Lawrence, Kansas.', wrong: 'That spot is missing a clue. Look for a small, solid blue or green spot inside the storm.' }] },

  { id: 'hail', title: 'Hail or heavy rain?', covers: ['ZDR', 'KDP'], steps: [
    { title: 'Round or flat?', draw: 'shape', text: 'Heavy rain and hail can both look red. Shape helps tell them apart. Big raindrops flatten as they fall, like a hamburger bun. Hail tumbles, so radar sees it as round.', means: 'Differential reflectivity measures flatness. Near 0 is round. Higher is flatter.' },
    { title: 'Is the red part hail too?', text: 'Look at the two circles on both maps. Ignore the speckles outside the storm. The echo there is too weak to measure.', fools: 'Melting hail wears a coat of water and can look flat too. If the echo is pink, expect hail anyway.',
      tabs: [{ name: 'Reflectivity', pic: { ...csRef, marks: [{ x: 45, y: 50, r: 4.5, label: 'A', side: 'left' }, { x: 63, y: 48.5, r: 4.5, label: 'B', side: 'right' }] }, note: 'A is pink, so hail is likely. B is red. It could be hail or heavy rain.' },
        { name: 'Shape', pic: { ...csZdr, marks: [{ x: 45, y: 50, r: 4.5, label: 'A: gray, likely hail', side: 'left' }, { x: 63, y: 48.5, r: 4.5, label: 'B: orange, mostly rain', side: 'right' }] }, note: 'A is near 0, so it is round. With an echo this strong, that points to hail. B is over 3, so it is flat: mostly big raindrops, maybe with melting hail. Hail of 2.75 inches was reported near A.' }] },
    { title: 'How much water is falling?', text: 'Radar sends a flat wave and an upright wave together. Flat raindrops slow the flat one a tiny bit more. More water, bigger gap. Dry hail barely changes it, so this finds heavy rain even when hail is mixed in.', looks: 'Yellow and red mean a lot of rain. Streets can flood there. Never drive or walk into flood water.', fools: 'A blank hole is too jumbled to measure. It is not dry.',
      pic: hondo('hondo-kdp', 'KDP', 'Specific phase near Hondo. Yellow and red in the rain core, with a blank hole beside it.', 'Find the red spot, then the hole southeast of it.', [{ x: 32, y: 40, r: 4.5, label: 'Pouring rain', side: 'left' }, { x: 36, y: 53, r: 4, label: 'Hole, not dry', side: 'bottom' }]) },
  ], checks: [{ ask: 'This is Denver, 2024. Click a spot with hail.', hint: 'First find pink on Reflectivity. Then switch to Differential refl and check for gray or blue.',
    quiz: { view: { station: 'KFTG', until: at(2024, 5, 31, 4, 4), product: 'REF', c: [39.92, -104.72], z: 9.8 }, products: ['REF', 'ZDR'], answer: [{ at: [39.893, -104.885], km: 7 }, { at: [39.785, -104.875], km: 4 }], judge: ({ v }) => { const d = v.REF?.max ?? 0, z = v.ZDR?.mean ?? 0; return d < 57 ? { ok: false, say: d < 30 ? 'Not much is falling there.' : `Only ${n0(d)} dBZ. That fits rain. Hail this size gives a stronger echo.` } : z < 1.3 ? { ok: true, say: `Strong at ${n0(d)} dBZ, and round at ${n1(z)} dB. Hail up to 2 inches was reported in this area.` } : { ok: false, free: d >= 60, say: d >= 60 ? 'Hail is possible here, but it looks melted or mixed with rain. Find a rounder spot.' : `Strong at ${n0(d)} dBZ, but flat at ${n1(z)} dB. That fits big raindrops. Find a rounder spot.` }; } },
    right: 'Pink on Reflectivity and gray on Differential reflectivity. Hail up to 2 inches was reported in this area.', wrong: 'Look for pink.' }] },

  { id: 'symbols', title: 'Map symbols', covers: [], steps: [
    { title: 'What the symbols mean', draw: 'symbols', text: 'The app checks every scan and marks what it finds. On the real map, click any symbol to learn more.', fools: 'The app can miss a storm or mark a harmless one. Use symbols to know where to look.' },
  ], checks: [{ ask: 'The app has marked these storms. Click the one it says is spinning the hardest.', hint: 'Two curved arms around a storm mean rotation. Yellow is moderate, red is strong, violet has debris.',
    quiz: { view: { ...ANDOVER, product: 'REF' }, products: ['REF'], symbols: ['cells', 'tracks', 'sites'], full: true, answer: [{ at: [37.689, -97.115], km: 9, label: 'Tornado' }], near: [{ at: [38.13, -97.1], km: 12, say: 'That mark is red: strong. One mark on the map is stronger still. What color comes after red?' }] },
    right: 'Violet means strong spin with debris. A tornado was on the ground here, near Andover, Kansas.', wrong: 'Look for curved arms in the strongest color.' }] },

  { id: 'routine', title: 'A pro’s routine', covers: ['REF', 'SRV', 'ROT', 'RHO'], steps: [
    { title: 'One storm, four questions', text: 'Check the clock and the distance from the radar. Then watch one spot.', tabs: [
      { name: 'What shape?', pic: { ...mayRef, marks: [{ x: 38, y: 61, r: 6, label: 'Hook', side: 'right' }] }, note: 'Reflectivity: a hook.' },
      { name: 'Is it turning?', pic: { ...maySrv, marks: [{ x: 39.5, y: 61, r: 6, label: 'Couplet', side: 'left' }] }, note: 'Storm-relative: a tight couplet at the hook.' },
      { name: 'How strongly?', pic: { ...mayRot, marks: [{ x: 39, y: 64, r: 4.5, label: 'Very strong', side: 'left' }] }, note: 'Rotation: pink, so very strong.' },
      { name: 'Any debris?', pic: { src: 'may-rho', alt: 'Correlation at the same place, a blue patch in a red storm.', when: WHEN.may, view: { ...MAY, product: 'RHO' }, places: MAY_TOWN, look: 'Blue at the couplet.', marks: [{ x: 44, y: 59, r: 7, label: 'Low, on the spin', side: 'right' }] }, note: 'Correlation: low on the couplet. Likely debris.' }],
      means: 'All four agree. Now step back a few scans. Is it getting stronger? Where is it heading?' },
  ], checks: [{ ask: 'Run the routine on this storm. Click the spot where a tornado is most likely to form.', hint: 'Find the hook at the southwest end of the storm. Is there green touching red on Storm-relative?',
    quiz: { view: { ...NEWCASTLE, product: 'REF' }, products: ['REF', 'SRV', 'ROT', 'RHO'], split: true, count: 4, answer: [{ at: [35.265, -97.672], km: 5.5, label: 'Spin' }], near: [{ at: [35.38, -97.5], km: 13, say: 'That is the main rain area. A tornado forms at the hook, on the southwest end.' }, { at: [35.31, -97.37], km: 8, say: 'That spot is close to the radar, where Rotation is often noise. There is no hook there.' }] },
    right: 'A small hook with spin in it. The Moore tornado touched down near here at 2:56 pm Oklahoma time, 9 minutes after this scan.', wrong: 'No hook and no couplet there. Look at the southwest end of the storm.' }] },

  { id: 'warn', title: 'Warnings and what to do', covers: [], steps: [
    { title: 'Watch, warning, emergency', looks: 'Outlines on the map are official alerts. For warnings, red is tornado, yellow severe thunderstorm, green flood.', means: 'Watch: be ready, tornadoes are possible. Warning: act now, one was seen or shown by radar. Emergency: the rare, highest alert, for a violent tornado on the ground.', fools: 'Radar is not a substitute for official warnings.',
      pic: { ...mooreWide, alt: 'The Moore storm with the real tornado emergency outline drawn over it.', look: 'Click a red or yellow outline to read that warning.', area: { ring: [[35.29, -97.56], [35.34, -97.62], [35.47, -97.38], [35.27, -97.28], [35.29, -97.56]], label: 'Tornado emergency' } } },
    { title: 'If you are in a tornado warning', list: ['Go now to a basement, safe room, or inside room on the lowest floor.', 'Stay away from windows. Cover your head.', 'At school, follow the tornado plan. Avoid gyms and cafeterias.', 'Leave a mobile home or shed for a sturdy building.', 'In a car, drive to the closest shelter. If you cannot, get down in the car and cover your head, or lie in a ditch. Never stop under an overpass.'], text: 'Get warnings from phone alerts and a NOAA Weather Radio, not from this app alone.' },
  ], checks: [{ ask: 'You are at the pin, inside a tornado warning. Radar looks calm there. What do you do?', hint: 'Which choice keeps you safe even if the radar is a few minutes old?',
    quiz: { view: { ...MOORE, product: 'REF', c: [35.36, -97.45], z: 9.6 }, products: ['REF', 'SRV'], count: 4, pin: { at: [35.318, -97.34], label: 'You' }, area: { ring: [[35.29, -97.56], [35.34, -97.62], [35.47, -97.38], [35.27, -97.28], [35.29, -97.56]], label: 'Tornado emergency' }, answer: [] },
    right: 'Shelter first. Look at radar later, from your safe place.', wrong: '',
    options: [{ text: 'Wait for the next scan', say: 'A tornado can arrive first. This picture is already minutes old.' }, { text: 'Go outside to look', say: 'Rain or darkness can hide a tornado, and flying debris kills.' }, { text: 'Shelter now', ok: true, say: 'Look at radar later, from your safe place.' }] }] },

  { id: 'try', title: 'Your turn', covers: [], steps: [
    { title: 'Now use the real thing', tasks: true, text: 'Do five small jobs on the live map. Each one gets a check mark when it is done. The clock shows your own local time. Pros use UTC, one time for the whole world. Click the letters next to the clock to switch. If the sky is quiet, the map may be nearly empty.' },
    { title: 'Keep learning', text: 'Radar cannot see everything, so trained spotters report what is really happening. Radar supports spotters and official warnings. It does not replace them.', links: [
      ['https://www.weather.gov/skywarn/', 'SKYWARN', 'Free storm spotter classes, online and from local offices. Start here to find one near you.'],
      ['https://www.weather.gov/spotterguide/', 'Spotter’s Field Guide', 'What spotters look for, what they report and how they stay safe.'],
      ['https://www.weather.gov/oun/stormspotting', 'How to report severe weather', 'A guide from the Norman, Oklahoma office. Send reports to your own local office.'],
      ['https://www.weather.gov/safety/tornado', 'Tornado safety', 'What to do before, during and after a tornado.'],
      ['https://www.noaa.gov/jetstream', 'JetStream', 'The National Weather Service’s online weather school.'],
      ['https://www.spc.noaa.gov/', 'Storm Prediction Center', 'Severe weather outlooks, and the tornado and thunderstorm watches.'],
      ['https://radar.weather.gov/', 'NWS radar', 'The official radar map.'],
      ['https://www.ncei.noaa.gov/products/radar/next-generation-weather-radar', 'Radar archive', 'Old radar scans, free to download.'],
      ['https://www.ncei.noaa.gov/access/storm-events-database/', 'Storm Events Database', 'Official records of past storms. Look up one you remember.']] },
  ], checks: [] },

  { id: 'sky', title: 'Radar and the sky', covers: [], extra: true, steps: [
    { title: 'A supercell from the ground', text: 'A radar map shows a storm from above. From the ground you see its side. These are three different storms.', means: 'A wall cloud hangs under the rising air, near where the hook shows on radar. If it keeps turning, a tornado may form.', fools: 'Many wall clouds never make a tornado. Rain, hills and darkness can hide one that does.',
      tabs: [{ name: 'Radar', pic: { ...mayRef, marks: [{ x: 38, y: 61, r: 6, label: 'Hook', side: 'right' }] }, note: 'Mayfield, Kentucky, at night. The hook wraps around the rising, turning air.' },
        { name: 'Supercell', pic: { src: 'sky-supercell', alt: 'A huge dark storm cloud with smooth, curved edges leaning over a small white barn.', when: 'Kansas, May 27, 2019', credit: 'Photo: Mike Coniglio, NOAA NSSL', from: 'https://www.flickr.com/photos/noaanssl/48039373122/' }, note: 'Another storm. The smooth, curved edges are a clue that the whole storm turns.' },
        { name: 'Wall cloud', pic: { src: 'sky-wall', alt: 'A dark, ragged block of cloud hanging below a storm, above flat land.', when: 'Oklahoma, June 2, 1984', credit: 'Photo: NOAA National Severe Storms Laboratory', from: 'https://www.noaa.gov/noaa-collections/photo-library/nssl0133jpg' }, note: 'Another storm. The low, dark block under the cloud is the wall cloud.' }] },
    { title: 'A line of storms arrives', text: 'The front of a line can look like a shelf in the sky. Cold wind rushes out under it.', means: 'When you see a shelf cloud, strong wind may be moments away. Go inside.',
      tabs: [{ name: 'Radar', pic: { ...bowRef, marks: [{ x: 51, y: 48, r: 5, label: 'Front of the bow', side: 'right' }] }, note: 'The bow echo crossing eastern Iowa.' },
        { name: 'Shelf cloud', pic: { src: 'sky-shelf', alt: 'Long, low gray layers of cloud stretching across the sky above trees and a sports field.', when: 'Oak Hill, Virginia, May 14, 2018', credit: 'Photo: Famartin, CC BY-SA 4.0', from: 'https://commons.wikimedia.org/wiki/File:2018-05-14_18_09_24_Shelf_cloud_associated_with_an_approaching_severe_thunderstorm_viewed_from_Franklin_Farm_Park_in_the_Franklin_Farm_section_of_Oak_Hill,_Fairfax_County,_Virginia.jpg' }, note: 'Another storm. The long, low layers are the shelf cloud.' },
        { name: 'The damage', pic: { src: 'sky-derecho', alt: 'A tall red and white radio tower bent over and lying across a green field.', when: 'Near Marion, Iowa, August 2020', credit: 'Photo: National Weather Service', from: 'https://www.weather.gov/dvn/summary_081020' }, note: 'The same storm as the radar picture. Wind near 130 mph, by estimate, brought down this radio tower.' }] },
    { title: 'Big hail', text: 'Radar can say that big hail is likely. Only someone on the ground can measure it.', means: 'Hail this big can kill. Stay inside and away from windows until it ends.',
      tabs: [{ name: 'Radar', pic: hondo('hondo-ref', 'REF', 'Reflectivity of a supercell near Hondo, Texas. A narrow pink streak runs through a red core.', 'Find the pink streak.'), note: 'The Hondo storm. Pink often means hail.' },
        { name: 'The damage', pic: { src: 'sky-hail-damage', alt: 'The front of a motor home with its whole windshield cracked and broken by hail.', when: 'D’Hanis, Texas, April 2021', credit: 'Photo: National Weather Service', from: 'https://www.ncdc.noaa.gov/monitoring-content/extremes/scec/reports/20210624-Texas-Hailstone.pdf' }, note: 'The same storm, just west of Hondo. Strong wind drove hail of 2.5 inches or more into this motor home.' },
        { name: 'A giant', pic: { src: 'sky-hailstone', alt: 'A white, knobby hailstone lying on a tape measure. It covers about eight inches of the tape.', when: 'Vivian, South Dakota, July 23, 2010', credit: 'Photo: National Weather Service', from: 'https://www.weather.gov/abr/vivianhailstone' }, note: 'Another storm. This stone was 8 inches wide and set the US record.' }] },
    { title: 'Water on the road', text: 'Radar shows where rain is pouring. It cannot show how deep the water on a road is.', means: 'Turn around. A foot of moving water can carry away most cars, and 6 inches can knock you down.', fools: 'The road under the water may be gone.',
      pic: { src: 'sky-flood', alt: 'A country road covered with leaves that disappears under flood water.', when: 'North Carolina, after Hurricane Idalia, August 31, 2023', credit: 'Photo: NCDOT Communications, CC BY 2.0', from: 'https://commons.wikimedia.org/wiki/File:SR_1320_Turn_around_don%27t_drown.jpg' } },
  ], checks: [] },

  { id: 'traps', title: 'Common traps', covers: ['VEL', 'REF', 'RHO', 'ET'], extra: true, steps: [
    { title: 'Too far, too close', tabs: [
      { name: 'Near radar', pic: { ...mooreRef, look: 'The hook is sharp from this close.', marks: [{ x: 39.5, y: 56, r: 8, label: 'Sharp hook', side: 'left' }] }, note: 'Moore from 12 miles away.' },
      { name: 'Far radar', pic: { src: 'kvnx-ref', alt: 'The same storm seen from a distant radar, blocky and smooth with no clear hook.', when: `${WHEN.moore}, from the Vance radar`, view: { station: 'KVNX', until: at(2013, 5, 20, 20, 20), product: 'REF', c: [35.36, -97.45], z: 10.4 }, look: 'The same storm, a minute earlier, from far away.', marks: [{ x: 42, y: 59, r: 8, label: 'Just a lump', side: 'left' }] }, note: 'Moore from 100 miles away. The wide, high beam blurs the hook.' },
      { name: 'Too close', pic: { src: 'moore-et', alt: 'Echo tops around the radar, forming a smooth blue bowl at the center.', when: WHEN.moore, view: { ...MOORE, product: 'ET', c: [35.33, -97.4], z: 9.4 }, look: 'Tops rise in perfect rings around the radar. That is the giveaway.', marks: [{ x: 60, y: 37, r: 8, label: 'False low tops', side: 'right' }] }, note: 'The dish cannot look straight up. In this cone of silence, tall storms look short.' }] },
    { title: 'Echo that is not rain', tabs: [
      { name: 'Bats', pic: { src: 'bats-ref', alt: 'A round green and blue bloom with a small yellow core on an otherwise empty map near San Antonio.', when: 'San Antonio, Texas, July 19, 2023', view: { station: 'KEWX', until: at(2023, 7, 20, 1, 37), product: 'REF', c: [29.65, -98.4], z: 9 }, places: [['San Antonio', [29.425, -98.494]]], look: 'Step back through the scans. The cloud of bats was smaller.', marks: [{ x: 48.5, y: 35, r: 11, label: 'Bats leaving a cave', side: 'left' }] }, note: 'Bats at sunset, spreading from one point. Birds, bugs and buildings show up too.' },
      { name: 'Melting snow', pic: { src: 'sac-rho24', alt: 'Correlation at a higher tilt. A dark red circle around the radar with a yellow and orange ring outside it.', when: WHEN.sac, view: { ...SAC, product: 'RHO', el: 2.4, c: [38.5, -121.68], z: 8.8 }, look: 'Raise and lower the tilt. The ring changes size.', marks: [{ x: 9, y: 62, r: 7, label: 'Melting layer', side: 'right' }, { x: 64, y: 66, r: 6, label: 'Rain', side: 'right' }] }, note: 'Melting snow makes this ring. In reflectivity it is a bright band that looks like heavier rain.' }] },
    { title: 'Velocity tricks', tabs: [
      { name: 'Range folding', pic: { src: 'derb-veld', alt: 'Velocity of the bow echo, with a dull purple band crossing the upper left corner far from the radar.', when: WHEN.bow, view: { ...BOW, product: 'VELD' }, look: 'Dull purple, west of the storm.', marks: [{ x: 5, y: 10, r: 6, label: 'Unknown wind', side: 'right' }] }, note: 'Dull purple means radar cannot tell the wind there.' },
      { name: 'Raw velocity', pic: { src: 'green-vel', alt: 'Raw velocity over Greenfield, with a bright orange patch in the middle of teal.', when: WHEN.green, view: { ...GREEN, product: 'VEL' }, places: GREEN_TOWN, look: 'The orange patch is folded, not wind blowing away.', marks: [{ x: 53, y: 50, r: 5, label: 'Folded', side: 'right' }] }, note: 'Radar has a top speed it can read. Faster wind flips to the opposite color, so this orange is false.' },
      { name: 'Velocity', pic: { ...greenVel, marks: [{ x: 53.5, y: 49, r: 5, label: 'Unfolded', side: 'right' }] }, note: 'The app fixes the flip and shows blue. It is usually right.' }], fools: 'Old data. Always check the clock.' },
  ], checks: [{ ask: 'Rain covers this map, but one patch is not weather. Click it.', hint: 'Play the loop. Rain moves. This patch stays put.',
    quiz: { view: { ...SAC, product: 'REF', c: [38.3, -121.7], z: 9.6 }, products: ['REF', 'RHO'], count: 6, answer: [{ at: spotOf({ c: [38.3, -121.7], z: 9.6 }, 40, 78), km: 8 }], near: [{ at: [38.501, -121.678], km: 4, say: 'That is the radar itself. Look for a rough, blocky patch.' }] },
    right: 'Wind turbines. Radar filters out things that stand still, but not spinning blades.', wrong: 'That is rain. Look for a hard-edged, blocky patch that never moves.' }] },

  { id: 'column', title: 'More products', covers: ['CREF', 'ET', 'VIL', 'VILD', 'MEHS', 'POSH', 'SW', 'PHI'], extra: true, steps: [
    { title: 'How strong and how tall', text: 'These combine every tilt into one map, like looking straight down through the storm.', fools: 'They fail very close to the radar or very far away.',
      tabs: [{ name: 'Composite', pic: hondo('hondo-cref', 'CREF', 'Composite reflectivity near Hondo, with a wide red and pink core.', 'Switch to Reflectivity and compare the size of the core.', [{ x: 32, y: 52, r: 9, label: 'Core at any height', side: 'bottom' }]), note: 'The strongest echo at any height. Some may never reach the ground.' },
        { name: 'Echo tops', pic: hondo('hondo-et', 'ET', 'Echo tops near Hondo, mostly yellow and orange with a red and pink center.', 'Read the height at the pink spot.', [{ x: 31, y: 68, r: 5, label: 'About 64,000 feet', side: 'right' }]), note: 'Taller usually means a stronger updraft.' }] },
    { title: 'How much is packed inside', text: 'Imagine squeezing all the water out of the storm above one spot. VIL tells you how much you would get. VIL density divides that by the storm’s height.',
      tabs: [{ name: 'VIL', pic: hondo('hondo-vil', 'VIL', 'VIL near Hondo with a red and pink ring-shaped core.', 'Read the number at the brightest spot.', [{ x: 29.5, y: 66, r: 5, label: '75, loaded', side: 'right' }]), note: 'High means heavy rain, hail or both.' },
        { name: 'VIL density', pic: hondo('hondo-vild', 'VILD', 'VIL density near Hondo with two red spots.', 'Read the number at the red spots.', [{ x: 29, y: 67, r: 4.5, label: 'About 4', side: 'right' }]), note: 'Rule of thumb: above about 3.5, severe hail is more likely.' }] },
    { title: 'Hail estimates', text: 'Hail grows where the air is below freezing. Both of these measure how strong the storm is up there.', fools: 'These are estimates. This one peaks near 3 inches, but a 6.4-inch stone fell.',
      tabs: [{ name: 'Hail size', pic: hondo('hondo-mehs', 'MEHS', 'Estimated hail size near Hondo, red and pink in the center.', 'Read the largest size you can find.', [{ x: 32, y: 62, r: 6, label: '2 to 3 inches', side: 'right' }]), note: 'The largest expected.' },
        { name: 'Severe hail odds', pic: hondo('hondo-posh', 'POSH', 'Severe hail odds near Hondo, mostly above 70 percent.', 'Notice how much of the core is above 90.', [{ x: 32, y: 65, r: 5, label: 'Over 90%', side: 'right' }]), note: 'The chance of hail 0.75 inch or larger.' }] },
    { title: 'Spectrum width shows messy wind', looks: 'Dark blue is smooth wind. Yellow and orange are messy.', means: 'Like rapids in a river, wind in one small spot is moving at many speeds. Beside a couplet, that fits violent, churning air.', fools: 'Weak echo lights up too.',
      pic: { src: 'may-sw', alt: 'Spectrum width near Mayfield. A dark blue storm with one orange patch.', when: WHEN.may, view: { ...MAY, product: 'SW' }, places: MAY_TOWN, look: 'Compare the orange patch with Rotation.', marks: [{ x: 46, y: 59, r: 7, label: 'Very messy wind', side: 'right' }, { x: 11, y: 28, r: 7, label: 'Weak echo', side: 'right' }] } },
    { title: 'The whole gap, added up', text: 'Specific phase shows how fast the gap between the flat and upright waves grows at each spot. Differential phase is the whole gap so far.', looks: 'The colors climb as you move away from the radar, and stay high behind heavy rain.', means: 'A quick climb is heavy rain. High behind the storm only means the pulse went through it.',
      pic: hondo('hondo-phi', 'PHI', 'Differential phase near Hondo. Blue near the radar on the left, turning green, yellow and orange behind the storm.', 'Slide east from the radar and watch the number climb.', [{ x: 10, y: 40, r: 5, label: 'Before the storm', side: 'right' }, { x: 56, y: 31, r: 6, label: 'After the core', side: 'right' }]) },
  ], checks: [{ ask: 'Find a strong core that has not reached the ground yet.', hint: 'Look for a place that is red on Composite but blue or green on Reflectivity.',
    quiz: { view: { station: 'KTLX', until: at(2023, 4, 19, 22, 44), product: 'CREF', c: [35.42, -97.65], z: 9.1 }, products: ['CREF', 'REF'], full: true, answer: [{ at: [35.635, -97.538], km: 4 }, { at: [35.174, -97.66], km: 3 }], judge: ({ v }) => { const t = v.CREF?.max ?? 0, g = v.REF?.mean ?? 0; return t < 50 ? { ok: false, say: `Composite is only ${n0(t)} dBZ there. Start with a red or pink spot.` } : g < 32 ? { ok: true, say: `${n0(t)} dBZ up high, but ${n0(g)} near the ground. Minutes later, hail of 2 inches and more fell from these cores.` } : { ok: false, say: `It is ${n0(t)} dBZ up high, and already ${n0(g)} near the ground. Find one that is still up there.` }; } },
    right: 'Strong up high, weak near the ground. Minutes later, hail of 2 inches and more fell here.', wrong: 'Switch back and forth between the two maps.' }] },

  { id: 'three', title: 'Storms in 3D', covers: [], extra: true, steps: [
    { title: 'Walk around a storm', text: 'Radar scans at many angles, so the app can stack them into a solid storm. Drag to turn it.',
      tabs: [{ name: 'Shell', pic: turn('shell', 'A solid yellow and red storm shape with a tall tower, turning on a flat map.'), note: 'One surface, like a skin, around strong echo. Here it is 45 dBZ or more. Look for a tall core and for parts that lean out over empty air.' },
        { name: 'Cloud', pic: turn('cloud', 'A see-through storm with a bright core inside a faint green haze.'), note: 'See-through. Weak echo is faint, so the strong core shows inside it.' },
        { name: 'Real', pic: turn('real', 'A white thunderhead under a blue sky, drawn from the same radar data.'), note: 'What it might look like from a field nearby. The radar gives the shape. The sky, ground and fine puffs are made up.' }] },
    { title: 'Know what is missing', list: ['Between scan angles there are gaps. The app fills them in, so smooth steps are guesses.', 'Close to the radar, the top is cut off. The dish cannot look straight up.', 'Far from the radar, the bottom is missing. The beam passes over it.', 'Radar sees rain and hail, not cloud or the tornado itself.'], text: 'To try it, press the cube at the top and drag a box around a storm.' },
  ], checks: [{ ask: 'This is the storm at the pin, in 3D. Its top is missing. Why?', shot: { src: 'near-3d', alt: 'The storm as a solid yellow shape in a box. Its top is sliced off along a smooth slope.', says: 'The top is sliced off along a smooth slope.' }, hint: 'Find the radar on the map, the small triangle marked KTLX. How far is it from the pin?',
    quiz: { view: { ...MOORE, product: 'REF', c: [35.36, -97.4], z: 9.6 }, products: ['REF', 'ET'], full: true, symbols: ['sites'], pin: { at: [35.415, -97.42], label: 'This storm' }, answer: [] },
    right: 'The storm is about 10 miles from the radar. The dish cannot tilt high enough to see its top. Use a radar farther away.', wrong: '',
    options: [{ text: 'The storm is dying', say: 'This storm was at its worst. Think about where the radar is.' }, { text: 'It is too close to the radar', ok: true, say: 'The storm is about 10 miles from the radar. The dish cannot tilt high enough to see its top. A radar farther away can.' }, { text: 'Hail blocks the beam', say: 'Hail can weaken the beam, but it does not slice off the top of a storm.' }] }] },

  EXAM,
  ADVANCED,
];
export const LESSONS = COURSE.map((l) => (MORE[l.id] ? { ...l, checks: [...l.checks, ...MORE[l.id]] } : l));

/* ---------- honest time estimate ---------- */
export const WPM = 200, /** Seconds allowed for each map question, and for looking at each picture. */ CHECK_S = 20, /** For questions that need three or more products. */ LONG_S = 35, LOOK_S = 5;
const count = (...t: (string | undefined)[]) => t.join(' ').split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
/** Links on a page, as address, name and what it is. */
export type Link = [href: string, name: string, what: string];
const picWords = (p?: Picture) => (p ? count(p.credit, p.area?.label, ...(p.marks ?? []).map((m) => m.label)) : 0);
/** Every word a reader meets on the way through: text, headings, labels, each new place and date, the question, all options, and the longest answer. */
export function lessonWords(l: Lesson): number {
  const dates = new Set(l.steps.flatMap((s) => [s.pic, ...(s.tabs ?? []).map((t) => t.pic)]).flatMap((p) => p?.when ?? []));
  const heads = (s: Step) => +!!s.looks * 4 + +!!s.means * 3 + +!!s.fools * 3;
  return l.steps.reduce((n, s) => n + heads(s) + count(s.title, s.text, s.looks, s.means, s.fools, ...(s.list ?? []), ...(s.links ?? []).flatMap(([, a, b]) => [a, b])) + picWords(s.pic) + (s.tabs ?? []).reduce((k, t) => k + count(t.name, t.note) + picWords(t.pic), 0), count(l.title, ...dates))
    + l.checks.reduce((n, c) => n + count(c.ask, ...(c.options ?? []).map((o) => o.text)) + Math.max(count(c.right), ...(c.options ?? []).map((o) => count(o.say))), 0);
}
export const lessonLooks = (l: Lesson) => l.steps.reduce((n, s) => n + (s.tabs?.length ?? (s.pic || s.draw ? 1 : 0)), 0);
/** The part of a lesson spent on its questions: thinking and clicking, without reading them. */
const checkSeconds = (l: Lesson) => l.checks.reduce((n, c) => n + (c.quiz.products.length > 2 ? LONG_S : CHECK_S), 0);
export const lessonSeconds = (l: Lesson) => (l.seconds ?? (lessonWords(l) / WPM) * 60 + checkSeconds(l) + lessonLooks(l) * LOOK_S);
/** Time for the core lessons, questions included. The ones for going further come on top. */
export const totalSeconds = (ls = LESSONS) => ls.reduce((n, l) => n + (l.extra ? 0 : lessonSeconds(l)), 0);

/* ---------- stars ---------- */
export const MAX_STARS = LESSONS.reduce((n, l) => n + l.checks.length * 3, 0);
/** Three for a clean first try. Each miss or a hint costs one, down to one for getting there. Being shown the answer earns none. */
export const starsFor = (misses: number, hint: boolean, shown: boolean) => (shown ? 0 : Math.max(1, 3 - misses - +hint));
/** Shares of all stars, so that adding questions moves the ranks along. The main lessons alone are enough for all but the last.
 * Stars from the advanced practice storm count toward a rank but do not raise the bar, so nobody loses a rank to it. */
const RANKED = MAX_STARS - ADVANCED.checks.length * 3;
export const RANKS: [need: number, name: string][] = ([[0, 'Sky watcher'], [0.2, 'Storm watcher'], [0.42, 'Radar reader'], [0.6, 'Storm tracker'], [0.9, 'Radar pro']] as [number, string][]).map(([share, name]) => [Math.round(share * RANKED), name]);
/** The name a question's stars are saved under. */
export const starKey = (l: Lesson, i: number) => `${l.id}${l.rev ?? ''}${i}`;
export const rankOf = (stars: number) => RANKS.filter(([n]) => stars >= n).pop()![1];
export const nextRank = (stars: number) => RANKS.find(([n]) => n > stars);
/** The verdict on a number set with the slider. */
export const slideSays = (q: NonNullable<Quiz['slide']>, n: number) => (Math.abs(n - q.value) <= q.ok ? { ok: true, say: '' } : { ok: false, say: n < q.value ? q.low : q.high });
