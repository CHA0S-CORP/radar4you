import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { clocks, linked, parseBulletin, placeList, uncap, type BlockKind } from '../src/data/bulletin';
import { segmentFor } from '../src/data/warningText';
const file = (n: string) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8'), { source: _, ...all } = JSON.parse(file('bulletins.json')) as Record<string, { title: string; area: string; text: string; action: string }>;
const alerts: GeoJSON.Feature[] = JSON.parse(file('alerts.json')), letters = (s: string) => s.toLowerCase().replace(/[^\p{L}\d]/gu, '');
const read = (k: string, vtec?: string) => parseBulletin(segmentFor(all[k].text, vtec), all[k].action), of = (b: ReturnType<typeof read>, k: BlockKind) => b.blocks.filter((x) => x.kind === k);

describe('keeps every word in order', () => {
  // The product code at the top and the "Additional details" heading are the only things left out of a live message
  const body = (t: string) => letters(t.split('\n').filter((l) => !/^[A-Z]{6}$/.test(l)).join('\n').replace(/(?:ADDITIONAL DETAILS|DETALLES ADICIONALES)\.\.\./, ''));
  const live = [...Object.entries(all).filter(([, a]) => a.title).map(([k, a]) => [k, a.text, a.action]), ...alerts.map((f, i) => [`${f.properties!.event} ${i}`, String(f.properties!.description), String(f.properties!.instruction ?? '')])];
  it.each(live)('%s', (_n, text, action) => { const b = parseBulletin(text, action); expect(letters(b.blocks.map((x) => x.label + x.text).join(''))).toBe(body(text)); expect(letters(action)).toHaveLength(letters([...b.actions, ...b.notes].join('')).length); });
  it.each(['moore', 'derecho', 'paducah', 'apalachee'])('archived %s', (k) => {
    const b = read(k, k === 'moore' ? '.TO.W.0026.' : undefined), src = letters(all[k].text); for (const x of b.blocks) expect(src).toContain(letters(x.text)); for (const a of b.actions) expect(src).toContain(letters(a));
    for (const w of ['IMPACT...', 'SOURCE...', 'HAZARD...']) if (all[k].text.includes(w)) expect(of(b, w.slice(0, 6).toLowerCase() as BlockKind)).toHaveLength(1);
  });
});
describe('layouts', () => {
  it('reads what, where, when, impacts and details', () => {
    const b = read('advisory'); expect(of(b, 'what')[0].text).toBe('Flooding caused by excessive rainfall continues.'); expect(of(b, 'where')[0].items).toEqual(['Monterey County in central California', 'Northwestern San Benito County in central California', 'Southeastern Santa Cruz County in northern California']);
    expect(of(b, 'when')[0].text).toBe('Until 2:00 pm PST.'); expect(of(b, 'now')[0].text).toMatch(/^At 11:21 am PST, Doppler radar indicated heavy rain\. Minor flooding is ongoing/); const p = of(b, 'places')[0]; expect(p.items).toHaveLength(20); expect(p.items![16]).toBe('Carmel-By-The-Sea'); expect(p.items!.at(-1)).toBe('Colman Canyon'); expect(b.actions).toHaveLength(1);
  });
  it('keeps each river under the line that says what happened to it', () => {
    const b = read('river'), i = b.blocks.findIndex((x) => /cancelled/.test(x.text)); expect(b.blocks[i].kind).toBe('headline'); expect(b.blocks[i + 1].text).toMatch(/^Nottoway River At Rawlings/);
    expect(b.blocks.find((x) => x.label === 'Forecast')!.text).toMatch(/^The river is expected to rise/); expect(b.notes).toHaveLength(2); expect(b.notes[1]).toContain('4:15 pm EST'); expect(b.actions).toHaveLength(2);
  });
  it('reads the hazard, source and impact layout', () => {
    const b = read('burn'); expect(of(b, 'where')[0].items).toEqual(['The Plaskett burn area in South Central Monterey County in central California']); expect(of(b, 'source')[0].text).toBe('Radar and automated gauges.'); expect(of(b, 'places')[0].items).toEqual(['Gorda']); expect(of(b, 'when')[0].text).toBe('Until 12:45 pm PST.');
    expect(of(read('derecho'), 'where')[0].items).toHaveLength(13); expect(read('derecho').office).toBe('Quad Cities IA/IL'); expect(of(read('marine'), 'places')[0].items).toBeUndefined();
  });
  it('reads a tornado emergency in capitals', () => {
    const b = read('moore', '.TO.W.0026.'); expect(of(b, 'alert')[0].text).toBe('This is a tornado emergency for Moore and south Oklahoma City'); expect(of(b, 'places')[0].items).toEqual(['Midwest City', 'Moore', 'Stanley Draper Lake', 'Tinker Air Force Base', 'Valley Brook']);
    expect(of(b, 'now')[0].text).toBe('At 3:12 pm CDT, National Weather Service meteorologists and storm spotters were tracking a large and extremely dangerous tornado located near Moore, moving east at 20 mph.'); expect(b.actions[1]).toBe('Take cover now in a storm shelter or an interior room of a sturdy building. Stay away from doors and windows.'); expect(b.issued).toBe('3:16 pm CDT Mon May 20 2013');
  });
  it('marks a particularly dangerous situation, and not one that is over', () => { expect(of(read('paducah'), 'alert')).toHaveLength(1); expect(of(parseBulletin('The tornado emergency for Moore has been cancelled.'), 'alert')).toHaveLength(0); });
  it('reads arrival times', () => { const b = parseBulletin(segmentFor(file('KILX.txt'), '.TO.W.0051.')); expect(of(b, 'soon')[0].times).toEqual([{ place: 'Shelbyville', time: '9:40 pm CST' }]); expect(of(b, 'places')[0].items).toEqual(['Stewardson', 'Windsor']); });
  it('reads the counties and cities of a watch', () => {
    const t = alerts.filter((f) => f.properties!.event === 'Tornado Watch').map((f) => String(f.properties!.description)).find((x) => /WATCH INCLUDES 14 COUNTIES/.test(x))!, l = of(parseBulletin(t), 'places'); expect(l[0]).toMatchObject({ label: 'In northern Florida', items: ['Hamilton'] }); expect(l[1].items).toContain('Jeff Davis'); expect(l[1].items).toHaveLength(14); expect(l[2].items).toContain('Country Club Estate');
  });
  it('keeps Spanish text as it is and still finds its parts', () => { const b = read('spanish'); expect(b.spanish).toBe(true); expect(b.blocks.map((x) => x.kind)).toEqual(['what', 'where', 'when', 'impact', 'text', 'text']); expect(of(b, 'when')[0].text).toBe('Hasta las 3:15 pm AST.'); expect(b.actions[0]).toBe('¡De la vuelta, no se ahogue!'); });
  it('gives unknown text back as paragraphs', () => { expect(parseBulletin('Something odd.\n\nAnother\nline.').blocks).toEqual([{ kind: 'text', label: '', text: 'Something odd.' }, { kind: 'text', label: '', text: 'Another line.' }]); expect(parseBulletin('')).toMatchObject({ blocks: [], actions: [], notes: [] }); });
  it('is quick with long and broken input', () => { const t = performance.now(); for (const x of ['\n'.repeat(200000), ' '.repeat(100000), 'locations '.repeat(20000), 'A'.repeat(100000), '...'.repeat(40000), '1'.repeat(50000), 'ST. '.repeat(20000)]) parseBulletin(x); expect(performance.now() - t).toBeLessThan(3000); });
});
describe('words', () => {
  it('writes times', () => { expect(clocks('UNTIL 1245 PM PST, 100 am, 3 PM, 10:30 AM, 112 PM')).toBe('UNTIL 12:45 pm PST, 1:00 am, 3 pm, 10:30 am, 1:12 pm'); expect(clocks('1.5 PM, PM-2.5, 2026 PM')).toBe('1.5 PM, PM-2.5, 2026 PM'); });
  it('leaves mixed case alone and turns capitals into sentences with names and units', () => { expect(uncap('Take cover NOW.')).toBe('Take cover NOW.'); expect(uncap('HAIL AT 60 MPH NEAR ST. LOUIS. NORMAN OK IS IN CLEVELAND COUNTY.')).toBe('Hail at 60 mph near St. Louis. Norman OK is in Cleveland County.'); });
  it('splits places only when they are a list', () => { expect(placeList('Rancho Cordova and Lodi.')).toEqual(['Rancho Cordova', 'Lodi']); expect(placeList('St. George, Davis, and Open Grounds Farm.')).toEqual(['St. George', 'Davis', 'Open Grounds Farm']); expect(placeList('Mainly rural areas of Western Monterey County.')).toBeUndefined(); });
});
describe('links', () => {
  const href = (s: string) => linked(s).flatMap((p) => (typeof p === 'string' ? [] : [p.href]));
  it('links government pages over https without the full stop', () => { expect(linked('See http://www.weather.gov/safety/flood.')).toEqual(['See ', { href: 'https://www.weather.gov/safety/flood', text: 'weather.gov/safety/flood' }, '.']); expect(href('at www.weather.gov/mtr. Next')).toEqual(['https://www.weather.gov/mtr']); });
  it('never links anything else', () => { for (const s of ['javascript:alert(1)', 'data:text/html,x', 'http://example.com/a', 'https://user@weather.gov', 'someone@noaa.gov', '<img src=x onerror=alert(1)>', 'evil.weather.gov.example']) expect(href(s).filter((h) => !/^https:\/\/(?:[\w-]+\.)*(?:weather|noaa)\.gov\//.test(h) || /@/.test(s))).toEqual([]); });
  it('loses no text', () => { for (const a of Object.values(all)) expect(letters(linked(a.text).map((p) => (typeof p === 'string' ? p : p.text)).join(''))).toBe(letters(a.text.replace(/https?:\/\/(?:www\.)?|\bwww\./g, ''))); });
});
