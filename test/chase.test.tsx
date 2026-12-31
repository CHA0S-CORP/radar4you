/** Chase mode: distances, closest approach and what is said when something needed is missing or old. */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { destination } from '../src/radar/geo';
import type { Hazard } from '../src/data/hazards';
import { ageText, chase, closest, gapText, type ChaseInput, type ChaseStorm } from '../src/chase';
vi.mock('../src/engine/client', () => ({ engine: { setEnv: async () => {}, drop() {}, cells: async () => null, cacheInfo: async () => null }, engineEvents: {} }));
vi.mock('../src/national', () => ({ startNational() {}, refTime: () => 0 }));
const { useApp } = await import('../src/state'), { Chase } = await import('../src/ui/Chase');

const MIN = 60000, T = Date.UTC(2024, 4, 21, 20), ME: [number, number] = [35, -97];
/** A storm `km` away at bearing `az`, seen at T. */
const storm = (id: string, km: number, az: number, o: Partial<ChaseStorm> = {}): ChaseStorm => { const [lat, lon] = destination(...ME, km, az); return { id, lat, lon, dbz: 60, dbzHt: 4, top: 12, vil: 50, vild: 4, mehs: 0, posh: 0, rot: 0, rotLat: lat, rotLon: lon, vrot: 0, debris: false, area: 60, seen: 5, t: T, ...o }; };
const input = (storms: ChaseStorm[], o: Partial<ChaseInput> = {}): ChaseInput => ({ now: T, me: ME, gps: { acc: 10, heading: null, speed: 0, t: o.now ?? T }, scan: { time: T, storms }, picked: null, hazards: [], sure: true, slow: false, ...o });
const box = (w: number, s: number, e: number, n: number): Hazard['rings'] => [[[w, s], [e, s], [e, n], [w, n], [w, s]]];
const warn = (id: string, o: Partial<Hazard> = {}): Hazard => ({ id, kind: 'tornado', title: 'Tornado Warning', office: 'NWS Norman OK', begins: T - 10 * MIN, ends: T + 30 * MIN, tags: [], text: '', emergency: false, rings: box(-97.1, 34.9, -96.9, 35.1), ...o });

describe('closest approach', () => {
  it('matches the geometry for a storm that passes to one side', () => {
    // 30 km west and 8 km north, moving east at 20 m/s: closest after 25 minutes, 8 km away
    const c = closest([-30, 8], { u: 20, v: 0 }, 5); expect(c.how).toBe('passing'); expect(c.eta![1]).toBeCloseTo(25, 6); expect(c.gap![1]).toBeCloseTo(8, 6);
    expect(c.eta![0]).toBeLessThan(18); expect(c.eta![2]).toBeGreaterThan(32); expect(c.gap![0]).toBe(0); expect(c.gap![2]).toBeCloseTo(8 + 3 + 7.5, 6);
  });
  it('widens when the position of the person is not exact', () => { const a = closest([-30, 8], { u: 20, v: 0 }, 5), b = closest([-30, 8], { u: 20, v: 0 }, 5, 3); expect(b.gap![2] - a.gap![2]).toBeCloseTo(3, 6); expect(b.eta![2] - a.eta![2]).toBeCloseTo(2.5, 6); });
  it('gives no time it cannot stand behind', () => {
    expect(closest([30, 0], { u: 20, v: 0 }, 5)).toEqual({ how: 'away' }); expect(closest([-30, 0], { u: 1, v: 0 }, 5)).toEqual({ how: 'still' });
    expect(closest([-30, 0], { u: 20, v: 0 }, 2)).toEqual({ how: 'unsure' }); expect(closest([-90, 0], { u: 20, v: 0 }, 5)).toEqual({ how: 'later' });
  });
});
describe('storms', () => {
  it('gives distance and bearing from the person, moved on to now', () => {
    const [a] = chase(input([storm('A', 30, 270)])).storms; expect(a.dist).toBeCloseTo(30, 3); expect(a.az).toBeCloseTo(270, 1); expect(a.motion).toBeUndefined(); expect(a.stay.how).toBe('unsure');
    const [b] = chase(input([storm('A', 30, 270, { u: 20, v: 0 })], { now: T + 5 * MIN })).storms; expect(b.dist).toBeCloseTo(24, 1); expect(b.age).toBeCloseTo(5, 6); expect(b.motion).toEqual({ toward: 90, speed: 20 }); expect(b.stay.eta![1]).toBeCloseTo(20, 1);
  });
  it('works out both staying and going on in a straight line', () => {
    // Driving west at 20 m/s toward a storm 36 km off that comes east at 20 m/s: they meet in half the time
    const [a] = chase(input([storm('A', 36, 270, { u: 20, v: 0 })], { gps: { acc: 10, heading: 270, speed: 20, t: T } })).storms; expect(a.side).toBe('ahead'); expect(a.stay.eta![1]).toBeCloseTo(30, 1); expect(a.going!.eta![1]).toBeCloseTo(15, 1);
    const side = (az: number, heading: number) => chase(input([storm('A', 30, az)], { gps: { acc: 10, heading, speed: 20, t: T } })).storms[0].side; expect([side(90, 0), side(180, 0), side(270, 0), side(350, 10), side(10, 350)]).toEqual(['right', 'behind', 'left', 'ahead', 'ahead']);
    expect(chase(input([storm('A', 30, 0, { u: 20, v: 0 })])).storms[0].going).toBeUndefined();
  });
  it('puts the chosen storm first, then the nearest, and never drops rotation close by', () => {
    const v = chase(input([storm('far', 90, 0), storm('d', 38, 0, { rot: 1, vrot: 25 }), storm('c', 30, 0), storm('b', 20, 0), storm('a', 10, 0), storm('gone', 400, 0)], { picked: 'far' }));
    expect(v.storms.map((s) => s.id)).toEqual(['far', 'a', 'b', 'd']); expect(v.more).toBe(1);
  });
  it('flags hail, rotation and debris only when they are strong enough', () => {
    const f = (o: Partial<ChaseStorm>) => { const { hail, rotation, debris } = chase(input([storm('A', 30, 0, o)])).storms[0]; return [hail, rotation?.vrot ?? null, debris]; };
    expect(f({})).toEqual([null, null, false]); expect(f({ mehs: 18, vrot: 14, rot: 1 })).toEqual([null, null, false]); expect(f({ mehs: 40, vrot: 25, rot: 1, debris: true })).toEqual([40, 25, true]);
  });
  it('knows a storm that is overhead, and drops broken positions', () => { expect(chase(input([storm('A', 1, 0, { u: 20, v: 0 }), storm('B', NaN, 0)])).storms.map((s) => [s.id, s.stay.how])).toEqual([['A', 'here']]); });
});
describe('old and missing data', () => {
  const S = [storm('A', 30, 270, { u: 20, v: 0 })], at = (m: number, o: Partial<ChaseInput> = {}) => chase(input(S, { now: T + m * MIN, ...o }));
  it('looks ahead only from recent scans, and drops very old ones', () => {
    expect([at(3), at(10), at(20), at(31)].map((v) => v.radar)).toEqual(['ok', 'old', 'stale', 'gone']);
    const s = at(20).storms[0]; expect(s.last).toBe(true); expect(s.dist).toBeCloseTo(30, 3); expect(s.stay).toEqual({ how: 'old' }); expect(at(31).storms).toEqual([]);
    expect(chase(input(S, { scan: null })).radar).toBe('none'); expect(at(-5, { slow: true })).toMatchObject({ radar: 'unknown', storms: [{ last: true, stay: { how: 'old' } }] });
  });
  it('treats a position by its age, and lets it drift when the person was moving', () => {
    const gps = (m: number, speed = 0) => ({ acc: 50, heading: 90, speed, t: T - m * MIN }), v = (m: number, speed = 0) => chase(input(S, { gps: gps(m, speed) }));
    expect([v(0), v(4), v(12)].map((x) => x.here)).toEqual(['ok', 'old', 'lost']); expect(v(12).storms[0].stay).toEqual({ how: 'old' }); expect(v(4, 25).slack).toBeCloseTo(6.05, 2); expect(v(4).slack).toBeCloseTo(0.05, 3); expect(v(4, 25).storms[0].going).toBeUndefined();
    expect(chase(input(S, { me: null, gps: null }))).toMatchObject({ here: 'none', storms: [], warnings: [] });
  });
});
describe('warnings', () => {
  it('finds the ones that cover the person, and the closest edge otherwise', () => {
    expect(chase(input([], { hazards: [warn('in'), warn('over', { ends: T - MIN })] })).warnings.map((h) => h.id)).toEqual(['in']);
    const v = chase(input([], { hazards: [warn('near', { rings: box(-96.9, 34.9, -96.7, 35.1) }), warn('watch', { kind: 'watch', rings: box(-96.99, 34.9, -96.7, 35.1) })] })); expect(v.warnings).toEqual([]); expect(v.edge!.h.id).toBe('near'); expect(v.edge!.dist).toBeCloseTo(9.1, 1);
  });
  it('names the most dangerous edge when the position is too rough to tell, and the nearest otherwise', () => {
    const sv = warn('sv', { kind: 'severe', rings: box(-96.995, 34.9, -96, 35.1) }), to = warn('to', { rings: box(-96.99, 34.9, -96, 35.1) }), edge = (hazards: Hazard[], acc: number) => chase(input([], { hazards, gps: { acc, heading: null, speed: 0, t: T } })).edge!.h.id;
    for (const l of [[sv, to], [to, sv]]) { expect(edge(l, 1500)).toBe('to'); expect(edge(l, 600)).toBe('sv'); expect(edge(l, 10)).toBe('sv'); }
  });
  it('never reads an unknown list as no warnings', () => { expect(chase(input([], { hazards: [warn('in')], sure: false }))).toMatchObject({ warnings: [], sure: false, edge: null }); });
});
it('writes spans honestly', () => {
  expect(gapText([0, 5, 12], false)).toBe('within 15 km'); expect(gapText([12, 15, 21], false)).toBe('10 to 25 km away'); expect(gapText([5, 6, 7], true)).toBe('3 to 5 miles away'); expect(gapText([0, 0.1, 0.5], true)).toBe('within 1 mile');
  expect([0.4, 6.9, 200, Infinity].map(ageText)).toEqual(['under 1 min old', '6 min old', '3 hr old', 'age unknown']);
});

describe('the panel', () => {
  beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(T + 4 * MIN); vi.stubGlobal('fetch', vi.fn()); vi.stubGlobal('document', { activeElement: null }); }); afterAll(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  const site = { lat: 35, lon: -97.3, alt: 300 }, frame = (i: number, cells: ChaseStorm[]) => ({ id: `f${i}`, time: T - i * 5 * MIN, state: 'ready', full: true, got: 0, total: 0, rev: 1, info: { id: `f${i}`, vcp: 212, time: T - i * 5 * MIN, end: T - i * 5 * MIN + 4 * MIN, site, tilts: [], partial: false }, cells });
  const show = (o: object = {}) => { useApp.setState({ station: 'KTLX', mode: 'live', imperial: true, drill: false, lesson: null, cell: null, me: ME, gps: { acc: 10, heading: null, speed: 0, t: T + 4 * MIN }, locating: false, hazards: [], hazardState: 'ok', hazardsAt: T + 4 * MIN, hazardGaps: [], index: 0, frames: [2, 1, 0].map((i) => frame(i, [storm('A3', 30, 270, { u: 20, v: 0, mehs: 40, rot: 1, vrot: 25 })])), ...o } as never); Object.assign(useApp.getInitialState(), useApp.getState()); return renderToStaticMarkup(createElement(Chase, { onClose() {} })); };
  beforeEach(() => vi.mocked(fetch).mockClear());
  it('says who it is for, how old the data is and what it rests on, and sends nothing', () => {
    const h = show(); for (const t of ['The driver should not use this', 'minutes old', '4 min old', 'Storm A3', 'west', 'Moving east', 'Rotation', 'Hail', 'Closest if you stay here', 'not a route', 'No tornado, thunderstorm or flash flood warning here', 'Winter, high wind, coastal, heat, tropical and other warnings are not checked here']) expect(h).toContain(t);
    expect(h).not.toMatch(/[—–]|NaN|undefined|Infinity/); expect(fetch).not.toHaveBeenCalled();
  });
  it('covers each missing piece in words', () => {
    expect(show({ me: null, gps: null })).toContain('Turn on location'); expect(show({ me: null, gps: null, locating: true })).toContain('Finding your position'); expect(show({ gps: { acc: 10, heading: null, speed: 0, t: T - 20 * MIN } })).toContain('Your position is too old');
    expect(show({ frames: [] })).toContain('No full scan from KTLX yet'); expect(show({ hazardState: 'failed' })).toContain('Warnings could not be checked'); expect(show({ hazardState: 'failed' })).not.toMatch(/No tornado|not checked here/); expect(show({ me: [40, -90] })).toContain('Storms near you may be missing');
    const w = show({ hazards: [warn('in')] }); expect(w).toContain('You are inside'); expect(w).toContain('Tornado Warning'); expect(show({ mode: 'archive' })).toContain('Go to live radar');
  });
  it('never says that there is no warning when one on the list cannot be placed or timed', () => {
    const NONE = /No tornado/, one = show({ hazards: [warn('x', { rings: [] })] }); expect(one).not.toMatch(NONE); expect(one).toContain('1 warning has no outline');
    // Statements and watches far away often lack an outline
    expect(show({ hazards: [warn('x', { kind: 'other', rings: [] }), warn('y', { kind: 'watch', rings: [] })] })).toMatch(NONE); expect(show({ hazards: [warn('w', { kind: 'watch', title: 'Tornado Watch' })] })).toMatch(NONE);
    // This device's clock is ahead, then behind, with no scan to show it
    const at = T + 4 * MIN, fast = show({ frames: [], hazards: [warn('x', { ends: at - 5 * MIN })] }), late = show({ frames: [], hazards: [warn('x', { begins: at + 10 * MIN, ends: at + 40 * MIN })] });
    for (const h of [fast, late]) { expect(h).not.toMatch(NONE); expect(h).toContain('Tornado Warning here'); expect(h).toContain('on the official list now'); } expect(show({ hazards: [warn('x', { ends: at - 5 * MIN, rings: box(-90, 34, -89, 35) })] })).toMatch(NONE);
  });
  it('gives nothing away during the practice storm', () => { const h = show({ drill: true, hazards: [warn('in')] }); expect(h).toContain('Hidden while you practice'); expect(h).not.toMatch(/Storm A3|Tornado Warning/); });
});
