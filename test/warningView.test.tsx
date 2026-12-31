import { setUtc } from '../src/time';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Hazard } from '../src/data/hazards';
import { areaText, awayFrom, flagsOf, groupWarnings, heading, leftText, localTime, placeOf, plainTags, threatsOf, utcTime } from '../src/data/warningView';
import { areaOf, readCounties } from '../src/data/counties';
vi.mock('../src/engine/client', () => ({ engine: { setEnv: async () => {}, drop() {}, cells: async () => null, cacheInfo: async () => null }, engineEvents: {} }));
vi.mock('../src/national', () => ({ startNational() {} }));
const { useApp } = await import('../src/state'), { Warnings } = await import('../src/ui/Warnings');
const all = JSON.parse(readFileSync(new URL('./fixtures/bulletins.json', import.meta.url), 'utf8')) as Record<string, { title: string; area: string; text: string; action: string }>, NOW = Date.parse('2026-12-30T20:15:00Z');
const box = (x: number, y: number): Hazard['rings'] => [[[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1], [x, y]]];
const w = (id: string, o: Partial<Hazard> = {}): Hazard => ({ id, kind: 'river', title: 'Flood Advisory', office: 'NWS San Francisco CA', begins: NOW - 6e5, ends: NOW + 27e5, tags: [], text: '', emergency: false, rings: box(-122, 37), ...o }), from = (k: string, o: Partial<Hazard> = {}) => w(k, { title: all[k].title, area: all[k].area, text: all[k].text, action: all[k].action, ...o });

describe('what a row says', () => {
  it('tells warnings with the same title apart by place', () => {
    expect(placeOf(from('advisory'))).toEqual({ main: 'Monterey, San Benito and Santa Cruz counties, CA', towns: 'Salinas, Hollister, Seaside and 17 more' }); expect(placeOf(from('river')).main).toBe('Appomattox River at Matoaca'); expect(placeOf(from('burn')).main).toBe('Plaskett burn area in South Central Monterey County, CA');
    expect(placeOf(w('x', { title: 'Tornado Watch 191', kind: 'watch' }), 'A, OK; B, OK; C, KS; D, KS; E, KS').main).toBe('Number 191, parts of OK and KS'); expect(areaText('Placer, CA; Yolo, CA; Yuba, CA; Napa, CA; Clark, NV')).toBe('Placer, Yolo, Yuba and Napa, CA; Clark, NV');
  });
  it('sorts the official tags into flags and threats', () => {
    const h = w('x', { emergency: true, tags: ['Particularly dangerous situation', 'Tornado observed', 'catastrophic damage threat', 'Hail up to 0.75 in', 'Wind 80 mph'] }); expect(flagsOf(h)).toEqual(['Emergency', 'Particularly dangerous situation', 'Catastrophic damage threat', 'Tornado observed']); expect(plainTags(h)).toBe('Hail up to 0.75 in, wind 80 mph');
    expect(threatsOf(h)).toEqual([{ name: 'Tornado', value: 'Observed', strong: true }, { name: 'Damage threat', value: 'Catastrophic', strong: true }, { name: 'Hail', value: 'Up to 0.75 in', strong: false }, { name: 'Wind', value: '80 mph', strong: true }]); expect(flagsOf(w('y', { tags: ['Tornado radar indicated', 'Wind 40 knots'] }))).toEqual([]);
  });
  it('puts emergencies, then the most dangerous kind, then the worst tagged and soonest first', () => {
    const g = groupWarnings([w('a'), w('f', { title: 'Flood Warning' }), w('t', { kind: 'tornado', title: 'Tornado Warning' }), w('t2', { kind: 'tornado', title: 'Tornado Warning', ends: NOW + 9e6, tags: ['Tornado observed'] }), w('e', { kind: 'flood', title: 'Flash Flood Warning', emergency: true })]);
    expect(g.map((x) => x.list.map((h) => h.id))).toEqual([['e'], ['t2', 't'], ['f'], ['a']]);
  });
  it('gives time left, local time and UTC with the day when it differs', () => {
    expect([30e3, 45 * 6e4, 95 * 6e4, 120 * 6e4, 50 * 36e5].map((x) => leftText(w('x', { ends: NOW + x }), NOW))).toEqual(['Under 1 min left', '45 min left', '1 hr 35 min left', '2 hr left', '2 days left']); expect(leftText(w('x', { openEnd: true }), NOW)).toBe('Until further notice');
    expect(localTime(NOW + 27e5, NOW, 'America/Los_Angeles')).toBe('1:00 pm PST'); expect(localTime(Date.parse('2026-12-31T14:38:00Z'), NOW, 'America/Los_Angeles')).toBe('Thu, 6:38 am PST'); expect(utcTime(NOW, NOW)).toBe('20:15 UTC'); expect(utcTime(Date.parse('2026-12-31T04:38:00Z'), NOW)).toBe('Dec 31, 04:38 UTC');
  });
  it('knows how far away an outline is and where a storm is going', () => { expect(awayFrom(box(-98, 35), 35.5, -97.5)).toBe(0); expect(awayFrom(box(-98, 35), 35.5, -99)).toBeCloseTo(90.5, 0); expect(heading(252)).toEqual({ to: 72, word: 'east' }); expect(heading(20).word).toBe('south'); });
  it('names the counties under an archived outline', () => { const c = readCounties(JSON.parse(readFileSync(new URL('../node_modules/us-atlas/counties-10m.json', import.meta.url), 'utf8'))); expect(areaOf([[[-97.62, 35.34], [-97.38, 35.47], [-97.28, 35.27], [-97.56, 35.29], [-97.62, 35.34]]], c)).toBe('Cleveland, OK; Oklahoma, OK'); });
});

describe('the panel', () => {
  // Rendering without a browser reads the store's first state, so that is the object to fill
  const show = (o: object) => { Object.assign(useApp.getInitialState(), { mode: 'live', now: Date.now(), hazards: [], hazardState: 'ok', hazardsAt: Date.now(), hazardGaps: [], hazard: null, me: null, frames: [], index: 0, imperial: true }, o); return renderToStaticMarkup(createElement(Warnings)); };
  const soon = (id: string, o: Partial<Hazard> = {}) => w(id, { begins: Date.now() - 6e5, ends: Date.now() + 27e5, ...o }), none = /No warnings|None (?:of|among)|No outline/;
  beforeEach(() => { vi.useRealTimers(); });
  it('says none only for a list that is complete and fresh', () => {
    expect(show({})).toMatch(none); for (const o of [{ hazardState: 'loading', hazardsAt: 0 }, { hazardState: 'loading' }, { hazardState: 'failed', hazardsAt: 0 }, { hazardsAt: Date.now() - 200000 }, { hazardState: 'failed', hazardsAt: Date.now() - 200000 }]) for (const me of [null, [37.5, -121.5]]) expect(show({ ...o, me })).not.toMatch(none);
    expect(show({ hazardState: 'failed', hazardsAt: 0 })).toMatch(/could not be loaded.*There may be warnings that are not shown/s); expect(show({ hazardsAt: Date.now() - 200000, hazards: [soon('a')] })).toMatch(/not updating[\s\S]*id="w-a"/);
  });
  it('says when part of the list is missing', () => { const s = show({ hazardGaps: ['flood warnings'], me: [30, -90] }); expect(s).toContain('Not loaded: flood warnings.'); expect(s).toContain('None among the warnings that loaded'); expect(s).toContain('None of the outlines that loaded'); expect(s).not.toMatch(/No warnings|No outline/); });
  it('leaves out warnings that have ended or not begun', () => { const s = show({ hazards: [soon('a', { ends: Date.now() - 1000 }), soon('b', { begins: Date.now() + 9e6 }), soon('c')] }); expect(s).not.toMatch(/id="w-[ab]"/); expect(s).toContain('id="w-c"'); });
  it('puts a warning over your location first and never behind a filter', () => { const s = show({ me: [37.5, -121.5], hazards: [soon('far', { kind: 'tornado', title: 'Tornado Warning', rings: box(-100, 40) }), soon('mine')] }); expect(s).toContain('You are inside this area'); expect(s.indexOf('id="w-mine"')).toBeLessThan(s.indexOf('id="w-far"')); expect(s.match(/id="w-mine"/g)).toHaveLength(1); });
  it('says which warnings have no outline when it says none covers you', () => expect(show({ me: [30, -90], hazards: [soon('a', { rings: [] })] })).toContain('1 more has no outline, so check below'));
  it('uses the time on the map in the archive and ignores your location', () => { setUtc(true); const t = Date.parse('2013-05-20T20:16:00Z'), s = show({ mode: 'archive', until: t, me: [37.5, -121.5], hazards: [w('old', { begins: t - 6e5, ends: t + 6e5 })] }); expect(s).toContain('In effect on the map at 20:16 UTC, May 20, 2013'); expect(s).toContain('10 min left'); expect(s).not.toContain('You are inside'); });
  it('quotes an opened warning, never as HTML, and shows no advice when none was sent', () => {
    const s = show({ hazard: 'advisory', hazards: [from('advisory', { begins: Date.now() - 6e5, ends: Date.now() + 27e5 })] }); expect(s).toMatch(/What to do<\/h4>.*Turn around, don(?:'|&#x27;)t drown/); expect(s).toContain('Hollister'); expect(s).toContain('12 more places'); expect(s).toContain('href="https://www.weather.gov/safety/flood" target="_blank" rel="noreferrer"');
    const x = show({ hazard: 'x', hazards: [soon('x', { text: '* WHAT...<img src=x onerror=alert(1)>.' })] }); expect(x).toContain('&lt;img'); expect(x).not.toContain('<img'); expect(x).not.toContain('What to do');
  });
  it('lists hazards that strike fast in full and shortens long lists of slow ones', () => { const many = (k: Hazard['kind'], t: string) => Array.from({ length: 30 }, (_, i) => soon(`${k}${i}`, { kind: k, title: t })), s = show({ hazards: [...many('severe', 'Severe Thunderstorm Warning'), ...many('river', 'Flood Warning')], hazard: 'river29' }); expect(s.match(/id="w-severe/g)).toHaveLength(30); expect(s).toContain('id="w-river29"'); expect(s).toMatch(/Show 2[34] more/); });
});
