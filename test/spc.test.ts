import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { areasAt, askSpcAgain, discussionsAt, discussionsOver, outlookAt, outlookText, polygons, readDiscussions, readOutlook } from '../src/data/spc';
// Real answers from Iowa State's archive: May 3, 1999, May 20, 2013, January 20 and May 18, 2026
const file = (n: string) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8'), load = (n: string) => JSON.parse(file(n)), at = (s: string) => Date.parse(s);
const lists = load('spc-list.json'), o16 = load('spc-1999-16.json'), o20 = load('spc-1999-20.json'), spring = load('spc-2026.json'), md = load('spc-md.json'), EMPTY = { type: 'FeatureCollection', features: [] };
beforeEach(askSpcAgain); afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
const reply = (g: (u: string) => unknown) => { const seen: string[] = []; vi.stubGlobal('fetch', async (u: string) => { seen.push(u); const r = g(u); return r === null ? new Response('', { status: 404 }) : new Response(typeof r === 'string' ? r : JSON.stringify(r)); }); return seen; };
const y1999 = (u: string) => (u.includes('/afos/') ? lists[/date=([\d-]+)/.exec(u)![1]] ?? { data: [] } : u.includes('day=1&valid=1999-05-03&cycle=16') ? o16 : u.includes('day=1&valid=1999-05-03&cycle=20') ? o20 : EMPTY);
const codes = (o: { areas: { code: string }[] } | null) => o?.areas.map((a) => a.code);
const moved = (d: typeof o16, p: Record<string, string>) => ({ ...d, features: d.features.map((f: GeoJSON.Feature) => ({ ...f, properties: { ...f.properties, ...p } })) });

describe('what was known at the time', () => {
  it('shows the moderate risk until the high risk was issued, not from its scheduled time', async () => {
    reply(y1999); const a = await outlookAt(at('1999-05-03T20:30:00Z'), 1), b = await outlookAt(at('1999-05-03T20:49:00Z'), 1);
    expect(codes(a.outlook)).toEqual(['TSTM', 'SLGT', 'MDT']); expect(a.outlook!.issued).toBe(at('1999-05-03T16:15:00Z')); expect(codes(b.outlook)).toEqual(['TSTM', 'SLGT', 'HIGH']); expect(a.missing).toEqual([]);
  });
  it('waits for the period to begin when an outlook is sent early', async () => {
    reply(y1999); const r = await outlookAt(at('1999-05-03T16:20:00Z'), 1); expect(r.outlook).toBeNull(); // The one before is not in this sample
    expect(r.missing[0]).toContain('not in the archive'); expect((await outlookAt(at('1999-05-03T16:30:00Z'), 1)).outlook!.begins).toBe(at('1999-05-03T16:30:00Z'));
  });
  it('does not pass off a correction, or the outlook before it, as the one in force', async () => {
    reply((u) => (u.includes('cycle=20') ? moved(o20, { product_issue: '1999-05-03T21:40:00Z' }) : y1999(u)));
    const r = await outlookAt(at('1999-05-03T21:00:00Z'), 1); expect(r.outlook).toBeNull(); expect(r.missing[0]).toMatch(/corrected later/);
  });
  it('gives a day 2 outlook from when it was issued, with the day it is for', async () => {
    const two = moved(o16, { product_issue: '1999-05-03T17:48:00Z', issue: '1999-05-04T12:00:00Z', expire: '1999-05-05T12:00:00Z' }), seen = reply((u) => (u.includes('day=2&valid=1999-05-04&cycle=17') ? two : y1999(u)));
    const r = await outlookAt(at('1999-05-03T18:00:00Z'), 2); expect(r.outlook!.begins).toBe(at('1999-05-04T12:00:00Z')); expect((await outlookAt(at('1999-05-03T17:47:00Z'), 2)).outlook).toBeNull(); expect(seen.some((u) => u.includes('day=2&valid=1999-05-04&cycle=7'))).toBe(true);
  });
  it('asks once for a whole loop', async () => { const seen = reply(y1999); for (let m = 0; m < 50; m += 5) await outlookAt(at('1999-05-03T21:00:00Z') + m * 60000, 1); expect(seen).toHaveLength(3); });
  it('says when the date is not in the archive, and fails when the archive does', async () => {
    reply(() => ({ data: [] })); expect((await outlookAt(at('1980-05-03T21:00:00Z'), 1)).missing).toHaveLength(1); askSpcAgain(); reply(() => null); await expect(outlookAt(at('1999-05-03T21:00:00Z'), 1)).rejects.toThrow('404'); reply(() => ({ hello: 1 })); await expect(outlookAt(at('1999-05-03T21:00:00Z'), 1)).rejects.toThrow('cannot be read');
  });
  it('knows nothing about the future', async () => { const seen = reply(() => null); expect((await outlookAt(Date.now() + 9e6, 1)).outlook).toBeNull(); expect((await discussionsAt(Date.now() + 9e6)).list).toEqual([]); expect(seen).toHaveLength(0); });
});
describe('reading an outlook', () => {
  const o = readOutlook(spring, 1, 20)!;
  it('reads risks, chances and intensity levels with SPC colors', () => {
    expect(o.areas.filter((a) => a.kind === 'risk').map((a) => [a.title, a.color])).toEqual([['General thunderstorms', '#C1E9C1'], ['Marginal risk, level 1 of 5', '#66A366'], ['Slight risk, level 2 of 5', '#FFE066'], ['Enhanced risk, level 3 of 5', '#FFA366'], ['Moderate risk, level 4 of 5', '#E06666']]);
    expect(codes({ areas: o.areas.filter((a) => a.kind === 'tornado') })).toEqual(['0.02', '0.05', '0.10', '0.15', 'CIG1', 'CIG2']); expect(o.areas.find((a) => a.kind === 'hail' && a.code === 'CIG2')!.words).toContain('3.5 inches');
    expect(o.url).toBe('https://www.spc.noaa.gov/products/outlook/archive/2026/day1otlk_20260518_2000.html');
  });
  it('gives one band per place, because holes are kept', () => {
    let inside = 0; for (let lat = 26; lat < 49; lat += 0.5) for (let lon = -120; lon < -70; lon += 0.5) for (const k of ['risk', 'tornado', 'wind', 'hail'] as const) { const n = areasAt(o, k, lat, lon).filter((a) => !a.intense).length; expect(n).toBeLessThan(2); inside += n; }
    expect(inside).toBeGreaterThan(200); expect(o.areas.some((a) => a.polys.some((p) => p.length > 1))).toBe(true);
  });
  it('leaves the level out before the five-step scale', () => expect(readOutlook(o20, 1, 20)!.areas.at(-1)!.title).toBe('High risk'));
  it('tells a quiet outlook from none', () => { expect(readOutlook(load('spc-quiet.json'), 1, 16)).toMatchObject({ quiet: true, areas: [] }); expect(readOutlook(EMPTY, 1, 16)).toBeNull(); });
  it('refuses an outlook with an unreadable part', () => {
    const bad = structuredClone(o20); bad.features[2].geometry = { type: 'MultiPolygon', coordinates: [[[[NaN, 1], [2, 2], [3, 3]]]] }; expect(() => readOutlook(bad, 1, 20)).toThrow('could not be read');
    expect(() => readOutlook(moved(o20, { threshold: '<b>' }), 1, 20)).toThrow(); expect(() => readOutlook(moved(o20, { expire: 'x' }), 1, 20)).toThrow('times');
  });
  it('rejects coordinates off the globe and closes open rings', () => { expect(polygons({ type: 'Polygon', coordinates: [[[0, 0], [500, 0], [1, 1]]] })).toBeNull(); expect(polygons({ type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1]]] })![0][0]).toHaveLength(4); expect(polygons(null)).toBeNull(); expect(polygons({ type: 'Point', coordinates: [1, 2] })).toBeNull(); });
  it('finds the text sent with it', async () => {
    const seen = reply((u) => (u.includes('/afos/') ? { data: [{ pil: 'SWODY1', entered: '1999-05-03T20:48:00Z', product_id: '199905032048-KWNS-ACUS01-SWODY1' }, { pil: 'SWODY2', entered: '1999-05-03T20:49:00Z', product_id: '199905032049-KWNS-ACUS02-SWODY2' }] } : '978 \nACUS01 KWNS 032048\nSWODY1\n\nTHERE IS A HIGH RISK\x07'));
    expect(await outlookText(readOutlook(o20, 1, 20)!)).toBe('ACUS01 KWNS 032048\nSWODY1\n\nTHERE IS A HIGH RISK'); expect(seen.at(-1)).toContain('SWODY1');
  });
});
describe('mesoscale discussions', () => {
  it('lists those in effect, with the chance of a watch and the official page', async () => {
    const seen = reply(() => md), nums = async (s: string) => (await discussionsAt(at(s))).list.map((m) => m.num);
    expect(await nums('2013-05-20T18:18:00Z')).toEqual([726]); expect(await nums('2013-05-20T18:19:00Z')).toEqual([726, 727]); expect(await nums('2013-05-20T19:30:00Z')).toEqual([727]); expect(seen).toHaveLength(1);
    const [m] = (await discussionsAt(at('2013-05-20T18:00:00Z'))).list; expect(m).toMatchObject({ watch: 95, url: 'https://www.spc.noaa.gov/products/md/2013/md0726.html' }); expect(discussionsOver([m], 35.3, -97.5)).toHaveLength(1); expect(discussionsOver([m], 42, -97.5)).toHaveLength(0);
  });
  it('counts what it cannot read, and says so for dates before the archive', async () => {
    expect(readDiscussions({ features: [null, { properties: { num: 'x' } }, ...md.features] })).toMatchObject({ bad: 2 }); expect(() => readDiscussions({})).toThrow(); const seen = reply(() => md); expect((await discussionsAt(at('1999-05-03T22:00:00Z'))).missing).toHaveLength(1); expect(seen).toHaveLength(0);
  });
});
