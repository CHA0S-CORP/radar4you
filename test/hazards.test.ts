import { afterEach, describe, expect, it, test, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { activeHazards, contains, fromArchive, hazardsAt, inEffect, newestAt, outlineWatches, pastHazards, touches, type Hazard } from '../src/data/hazards';
import { parseWarning, readingTime, segmentFor } from '../src/data/warningText';
// Trimmed copies of real National Weather Service messages from December 2026, and Iowa State's archive of May 20, 2013
const file = (n: string) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8'), alerts: GeoJSON.Feature[] = JSON.parse(file('alerts.json')), archive: GeoJSON.Feature[] = JSON.parse(file('archive.json'));
const at = (s: string) => Date.parse(s), ids = (h: Hazard[]) => h.map((x) => x.id);
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

const f = (id: string, sent: number, vtec: string, messageType = 'Update'): GeoJSON.Feature => ({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[-97, 35], [-96, 35], [-96, 36], [-97, 35]]] }, properties: { id, sent: new Date(sent).toISOString(), event: 'Tornado Warning', messageType, description: id, effective: new Date(sent).toISOString(), expires: new Date(sent + 3e6).toISOString(), parameters: { VTEC: [vtec] } } });
const A = (a: string) => `/O.${a}.KOUN.TO.W.0012.261230T1800Z-261230T1845Z/`;
test('keeps the newest message for each warning and drops cancelled ones', () => {
  const all = [f('1', 1000, A('NEW'), 'Alert'), f('2', 5000, A('CON')), f('3', 9000, A('CAN'), 'Cancel'), f('4', 2000, A('NEW').replace('0012', '0013'), 'Alert')], text = (t: number) => newestAt(all, t).map((h) => h.text).sort();
  expect(text(6000)).toEqual(['2', '4']); expect(text(1500)).toEqual(['1']); expect(text(9500)).toEqual(['4']);
});
describe('messages', () => {
  it('keeps a tornado warning when only part of it is cancelled, in either order', () => {
    const t = at('2026-12-23T20:45:00Z');
    for (const list of [alerts, [...alerts].reverse()]) { const h = newestAt(list, t).find((x) => x.id === 'KTAE.TO.W.0078')!; expect(h.area).toContain('Berrien'); expect(h.kind).toBe('tornado'); expect(h.begins).toBe(at('2026-12-23T20:21:00Z')); }
  });
  it('keeps the same id through updates', () => { for (const t of ['20:25', '20:45']) expect(ids(newestAt(alerts, at(`2026-12-23T${t}:00Z`)))).toContain('KTAE.TO.W.0078'); });
  it('keeps a warning that will be allowed to expire until it does', () => { expect(ids(newestAt(alerts, at('2026-12-24T02:25:00Z')))).toContain('KMHX.TO.W.0010'); expect(ids(newestAt(alerts, at('2026-12-24T02:31:00Z')))).not.toContain('KMHX.TO.W.0010'); });
  it('marks real emergencies and not "emergency management reported"', () => {
    const h = newestAt(alerts, at('2026-12-24T00:05:00Z')), e = h.find((x) => x.id === 'KTAE.FF.W.0080')!, o = h.find((x) => x.id === 'KTAE.FF.W.0075')!;
    expect(e.emergency).toBe(true); expect(e.tags).toContain('catastrophic damage threat'); expect(o.text).toMatch(/emergency management/i); expect(o.emergency).toBe(false);
  });
  it('writes hail with its unit and leaves out zero', () => { const g = f('x', 0, A('NEW')); g.properties!.parameters.maxHailSize = ['0.00']; g.properties!.parameters.maxWindGust = ['60 MPH']; expect(newestAt([g], 1)[0].tags).toEqual(['Wind 60 mph']); g.properties!.parameters.maxHailSize = ['Up to .75']; expect(newestAt([g], 1)[0].tags[0]).toBe('Hail up to 0.75 in'); });
  it('keeps the time of the storm position', () => { const k = newestAt(alerts, at('2026-12-23T20:45:00Z')).find((x) => x.id === 'KTAE.TO.W.0078')!.track!; expect(k).toMatchObject({ dir: 244, kt: 38, at: [31.09, -83.62] }); expect(k.t).toBeLessThan(at('2026-12-23T20:38:00Z')); });
  it('keeps messages without an outline', () => expect(newestAt(alerts, at('2026-12-23T23:55:00Z')).some((h) => h.kind === 'watch' && !h.rings.length && h.zones?.length)).toBe(true));
});
const reply = (g: (u: string) => unknown) => { const seen: string[] = []; vi.stubGlobal('fetch', async (u: string) => { seen.push(decodeURIComponent(u)); const r = g(decodeURIComponent(u)); return r === null ? new Response('', { status: 404 }) : new Response(JSON.stringify(r)); }); return seen; };
describe('requests', () => {
  it('asks for extreme wind, watches and floods, and only real messages', async () => {
    const test = f('t', 1000, A('CAN'), 'Cancel'), seen = reply(() => ({ features: [test, f('u', 1000, A('CON'))] })), r = await activeHazards();
    for (const x of ['Extreme Wind Warning', 'Tornado Watch', 'Severe Thunderstorm Watch', 'Flood Warning', 'Flood Advisory', 'Dust Storm Warning', 'status=actual']) expect(seen[0]).toContain(x);
    expect(r.list.map((h) => h.text)).toEqual(['u']);
  });
  it('fails instead of returning an empty list', async () => { reply(() => null); await expect(activeHazards()).rejects.toThrow('404'); reply(() => ({ title: 'x' })); await expect(activeHazards()).rejects.toThrow(); });
  it('looks back far enough for a flash flood warning sent 7 hours earlier, once for a whole loop', async () => {
    vi.useFakeTimers({ now: at('2026-12-26T00:00:00Z'), toFake: ['Date'] });
    const seen = reply((u) => { const from = at(/start=([^&]+)/.exec(u)![1]); return { features: u.includes('Flood Warning,Flood Advisory') ? [] : alerts.filter((x) => at(x.properties!.sent) >= from) }; });
    const r = await pastHazards(at('2026-12-25T07:40:00Z')); expect(ids(r.list)).toContain('KJAX.FF.W.0067'); await pastHazards(at('2026-12-25T08:10:00Z')); expect(seen.filter((u) => u.includes('/alerts?'))).toHaveLength(2);
  });
  it('says when floods or watches could not be loaded', async () => {
    vi.useFakeTimers({ now: at('2026-12-26T00:00:00Z'), toFake: ['Date'] }); reply((u) => (u.includes('Flood Warning,Flood Advisory') ? null : { features: [] })); expect((await pastHazards(at('2026-12-24T10:00:00Z'))).missing).toEqual(['flood warnings']);
    reply((u) => (u.includes('spcwatch') ? null : { features: archive })); expect((await pastHazards(at('2013-05-20T20:10:00Z'))).missing).toEqual(['watches']);
  });
  it('outlines a watch only when every county is known', async () => {
    const box = (x: number) => ({ geometry: { type: 'Polygon', coordinates: [[[x, 30], [x + 1, 30], [x + 1, 31], [x, 30]]] } }), w = (z: string[]): Hazard => ({ id: z.join(), kind: 'watch', title: 'Tornado Watch', office: '', begins: 0, ends: 1, tags: [], text: '', emergency: false, rings: [], zones: z.map((q) => `https://api.weather.gov/zones/county/${q}`) });
    reply((u) => (u.endsWith('BAD') ? null : box(-84))); const [a, b] = await outlineWatches([w(['T1', 'T2']), w(['T1', 'BAD'])]); expect(a.rings).toHaveLength(2); expect(b.rings).toHaveLength(0);
  });
});
describe('archive', () => {
  const h = fromArchive(archive), t = at('2013-05-20T20:10:00Z');
  it('counts down to the end of the warning, not to its next update', () => { const m = h.find((x) => x.id === 'OUN.TO.W.0026')!; expect((m.ends - t) / 60000).toBe(35); expect(m.emergency).toBe(true); });
  it('lists a corrected warning once', () => expect(h.filter((x) => x.id === 'ICT.SV.W.0088').map((x) => x.product)).toEqual(['201305202001-KICT-WUUS53-SVRICT-CCA']));
  it('gives marine wind in knots', () => expect(h.find((x) => x.id === 'LIX.MA.W.0418')!.tags).toContain('Wind 40 knots'));
  it('shows the part still in effect when a product cancels another part', () => { const p = parseWarning(segmentFor(file('KTAE.txt'), '.TO.W.0078.')); expect(p.hazard).toBe('Tornado.'); expect(p.places).toContain('Adel'); expect(p.actions.length).toBe(1); expect(p.motionAt).toBe('2021'); });
  it('reads arrival times and the danger line', () => { const p = parseWarning(segmentFor(file('KILX.txt'), '.TO.W.0051.')); expect(p.soon).toBe('Shelbyville around 940 PM CST.'); expect(p.alert).toMatch(/PARTICULARLY DANGEROUS/); });
});
describe('geometry', () => {
  const big: Hazard['rings'] = [[[-98, 35], [-96, 35], [-96, 37], [-98, 37], [-98, 35]]];
  it('finds a warning around a view that holds none of its corners', () => { expect(touches(big, -97.1, 35.9, -97, 36)).toBe(true); expect(touches(big, -98.1, 35.9, -97.9, 36)).toBe(true); expect(touches(big, -99, 35, -98.1, 36)).toBe(false); expect(touches(big, -99, 34, -95, 38)).toBe(true); });
  it('puts the most dangerous warning over a point first and ignores ended ones', () => {
    const w = (id: string, kind: Hazard['kind'], ends = 9e6): Hazard => ({ id, kind, title: '', office: '', begins: 0, ends, tags: [], text: '', emergency: false, rings: big });
    expect(ids(hazardsAt([w('r', 'river'), w('o', 'other'), w('s', 'severe'), w('x', 'tornado', 10), w('w', 'wind')], 1e6, 36, -97))).toEqual(['w', 's', 'o', 'r']); expect(contains(big, 34, -97)).toBe(false); expect(inEffect(w('a', 'other'), 9e6)).toBe(false);
  });
});
it('places a reading on the right day', () => { expect(readingTime('2355', at('2026-12-24T00:05:00Z'))).toBe(at('2026-12-23T23:55:00Z')); expect(readingTime('2021', at('2026-12-23T20:38:00Z'))).toBe(at('2026-12-23T20:21:00Z')); });
it('reads long runs of blank lines quickly and keeps Guam east', () => { const t = performance.now(); parseWarning('\n'.repeat(200000)); expect(performance.now() - t).toBeLessThan(500); expect(parseWarning('/O.NEW.PGUM.MA.W.0001.\nTIME...MOT...LOC 0058Z 236DEG 26KT 1345 14480').motion!.at).toEqual([13.45, 144.8]); });
