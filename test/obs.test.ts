import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { askObsAgain, networksIn, newestObs, obsIn, parseObs, weatherWords } from '../src/data/obs';
// Oklahoma airports on the afternoon of May 20, 2013, as Iowa State's archive sends them
const csv = readFileSync(new URL('./fixtures/obs-2013.csv', import.meta.url), 'utf8'), HEAD = csv.split('\n')[0], at = (s: string) => Date.parse(s), T = at('2013-05-20T20:00:00Z'), OK = { w: -99, s: 34, e: -96, n: 36.5 };
const row = (o: Record<string, string>) => HEAD.split(',').map((k) => ({ station: 'AAA', valid: '2013-05-20 19:55', lon: '-97', lat: '35', tmpf: '80.00', dwpf: '70.00', drct: '180.00', sknt: '10.00', gust: '', mslp: '', alti: '29.92', wxcodes: '', ...o })[k]).join(','), one = (o: Record<string, string>) => parseObs(`${HEAD}\n${row(o)}\n`)[0];
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(at('2026-12-30T00:00:00Z')); askObsAgain(); }); afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
const reply = (g: (u: string) => string | null) => { const seen: { u: string; at: number }[] = []; vi.stubGlobal('fetch', async (u: string) => { seen.push({ u, at: Date.now() }); const r = g(u); return r === null ? new Response('', { status: 404 }) : new Response(r); }); return seen; };
const run = async <X>(p: Promise<X>) => { p.catch(() => {}); await vi.advanceTimersByTimeAsync(60000); return p; };

describe('reading', () => {
  it('reads real reports', () => {
    const o = newestObs(parseObs(csv), T).find((x) => x.id === 'OKC')!; expect(o.t).toBeLessThanOrEqual(T); expect(o.temp).toBeGreaterThan(15); expect(o.temp).toBeLessThan(35); expect(o.dew!).toBeLessThanOrEqual(o.temp!); expect(o.slp).toBeGreaterThan(990);
  });
  it('converts units', () => { const o = one({}); expect(o.temp).toBeCloseTo(26.667, 2); expect(o.dew).toBeCloseTo(21.111, 2); expect(o.alt).toBeCloseTo(1013.2, 1); expect(o.kt).toBe(10); });
  it('keeps calm, north and changing wind apart', () => { expect(one({ drct: '0.00', sknt: '0.00' })).toMatchObject({ kt: 0, dir: null }); expect(one({ drct: '360.00' })).toMatchObject({ kt: 10, dir: 0 }); expect(one({ drct: '' })).toMatchObject({ kt: 10, dir: null }); expect(one({ sknt: '' })).toMatchObject({ kt: null, dir: null }); });
  it('drops values no station could measure, and keeps the rest', () => {
    expect(one({ tmpf: '300' })).toMatchObject({ temp: null, kt: 10 }); expect(one({ dwpf: '95.00' }).dew).toBeNull(); expect(one({ dwpf: '80.60' }).dew).toBeCloseTo(26.667, 2); expect(one({ gust: '5.00' }).gust).toBeNull(); expect(one({ gust: '25.00' }).gust).toBe(25); expect(one({ sknt: '400' }).kt).toBeNull(); expect(one({ mslp: '10.1' }).slp).toBeNull(); expect(one({ wxcodes: '<img>' }).wx).toBe('');
    expect(one({ tmpf: '', sknt: '' })).toBeUndefined(); expect(one({ lat: '99' })).toBeUndefined(); expect(one({ valid: 'M' })).toBeUndefined(); expect(one({ tmpf: '' })!.temp).toBeNull();
  });
  it('survives empty and broken answers', () => { expect(parseObs(`${HEAD}\n`)).toEqual([]); expect(() => parseObs('')).toThrow(); expect(() => parseObs('<html>busy</html>')).toThrow(); expect(parseObs(`${HEAD}\nAAA,2013`)).toEqual([]); });
  it('never uses a later or a stale report', () => { const a = [one({ valid: '2013-05-20 18:44' }), one({ valid: '2013-05-20 20:01' })]; expect(newestObs(a, T)).toEqual([]); expect(newestObs([...a, one({ valid: '2013-05-20 18:46' })], T)).toHaveLength(1); });
  it('writes weather in words', () => { expect(weatherWords('+TSRA BR')).toBe('Heavy thunderstorm, rain, mist'); expect(weatherWords('-FZRA')).toBe('Light freezing rain'); expect(weatherWords('VCTS')).toBe('Thunderstorm nearby'); expect(weatherWords('')).toBe(''); });
});
describe('requests', () => {
  it('names the states in view, and refuses a view that is too wide', () => { expect(networksIn(OK)![0]).toBe('OK'); expect(networksIn({ w: -98, s: 36.6, e: -97, n: 36.8 })).toEqual(['OK']); expect(networksIn({ w: 262, s: 36.6, e: 263, n: 36.8 })).toEqual(['OK']); expect(networksIn({ w: -125, s: 25, e: -67, n: 49 })).toBeNull(); expect(networksIn({ w: 0, s: 50, e: 5, n: 52 })).toEqual([]); expect(networksIn({ w: NaN, s: 0, e: 1, n: 1 })).toEqual([]); });
  it('asks once for an hour of a loop and only for new states after moving', async () => {
    const seen = reply(() => csv), a = await run(obsIn(OK, T)); expect(a.list.length).toBeGreaterThan(10); expect(a.list.every((o) => o.t <= T && o.lat >= 34 && o.lat <= 36.5)).toBe(true); await run(obsIn(OK, T + 30 * 60000)); expect(seen).toHaveLength(1); expect(seen[0].u).toMatch(/OK_ASOS/);
    await run(obsIn({ ...OK, n: 39 }, T)); expect(seen).toHaveLength(2); expect(seen[1].u).toContain('KS_ASOS'); expect(seen[1].u).not.toContain('OK_ASOS');
  });
  it('sends at most ten states at a time, over a second apart', async () => { const seen = reply(() => csv); await run(obsIn({ w: -92, s: 34, e: -80, n: 42 }, T)); expect(seen.length).toBeGreaterThan(1); for (const x of seen) expect(/network=([^&]+)/.exec(x.u)![1].split(',').length).toBeLessThanOrEqual(10); expect(seen[1].at - seen[0].at).toBeGreaterThanOrEqual(1000); });
  it('says what is missing, fails when nothing came, and asks again later', async () => {
    let n = 0; reply(() => (n++ ? null : csv)); expect((await run(obsIn({ w: -92, s: 34, e: -80, n: 42 }, T))).missing).toHaveLength(1);
    askObsAgain(); reply(() => null); await expect(run(obsIn(OK, T))).rejects.toThrow('404'); reply(() => csv); expect((await run(obsIn(OK, T))).list.length).toBeGreaterThan(10);
  });
  it('refreshes live reports after three minutes', async () => { const seen = reply(() => `${HEAD}\n`), t = Date.now(); await run(obsIn(OK, t)); await run(obsIn(OK, t)); expect(seen).toHaveLength(1); await vi.advanceTimersByTimeAsync(180000); await run(obsIn(OK, Date.now())); expect(seen).toHaveLength(2); });
});
