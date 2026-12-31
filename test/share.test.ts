import { afterEach, describe, expect, it, vi } from 'vitest';
import { PRODUCTS } from '../src/render/palettes';
import { centreIsPrivate, copyLink, decodeLink, encodeLink, pageLink, panesFrom, shareLink, viewFrom, type Source, type View } from '../src/share';

const T = Date.UTC(2013, 4, 20, 20, 21), NOW = Date.UTC(2026, 0, 1);
const view: View = { station: 'KTLX', mode: 'archive', until: T, map: { lat: 35.33, lon: -97.5, zoom: 9.5 }, panes: [{ product: 'REF', el: 0.5, pass: -1 }, { product: 'SRV', el: 1.32, pass: 2 }] };
const full = '#KTLX-201305202021/v1/m35.33,-97.5,9.5/pREF_0.5,SRV_1.32_2';
const src = (o: Partial<Source> = {}): Source => ({ station: 'KTLX', mode: 'live', until: T, layout: 1, panes: (['REF', 'SRV', 'RHO', 'ROT'] as const).map((product) => ({ product, el: 0.5, pass: -1 })), index: 1, frames: [{ time: T - 300000 }, { time: T - 2000 }], follow: false, me: null, markers: [], ...o });
afterEach(() => vi.unstubAllGlobals());

describe('old links', () => {
  it('open as they did', () => {
    expect(decodeLink('#KTLX', NOW)).toEqual({ station: 'KTLX', mode: 'live' }); expect(decodeLink('#KTLX-201305202021', NOW)).toEqual({ station: 'KTLX', mode: 'archive', until: T });
    for (const h of ['#learn', '#learn/hail', '#learn/hail/3']) expect(decodeLink(h, NOW)).toEqual({ learn: true });
  });
  it('are still what a plain view makes', () => { expect(encodeLink({ station: 'KTLX', mode: 'live' })).toBe('#KTLX'); expect(encodeLink({ station: 'KTLX', mode: 'archive', until: T })).toBe('#KTLX-201305202021'); });
});
describe('full links', () => {
  it('come back as they were sent', () => {
    expect(encodeLink(view)).toBe(full); expect(decodeLink(full, NOW)).toEqual(view); expect(decodeLink(full.replaceAll(',', '%2C'), NOW)).toEqual(view);
    for (const { id } of PRODUCTS) for (const n of [1, 2, 4]) { const v: View = { station: 'KTLX', mode: 'live', panes: Array.from({ length: n }, () => ({ product: id, el: -0.2, pass: 0 })) }; expect(decodeLink(encodeLink(v), NOW)).toEqual(v); }
  });
  it('stay short with four maps', () => expect(encodeLink({ ...view, panes: [...view.panes!, ...view.panes!] }).length).toBeLessThan(110));
  it('leave the center out when told to', () => { const h = encodeLink(view, { centre: false }); expect(h).toBe('#KTLX-201305202021/v1/pREF_0.5,SRV_1.32_2'); expect(decodeLink(h, NOW)).not.toHaveProperty('map'); });
  it('never write what they could not read', () => {
    for (const map of [{ lat: NaN, lon: 0, zoom: 5 }, { lat: 0, lon: Infinity, zoom: 5 }, { lat: 0, lon: 0, zoom: 99 }]) expect(encodeLink({ station: 'KTLX', mode: 'live', map })).toBe('#KTLX');
    expect(decodeLink(encodeLink({ station: 'KTLX', mode: 'live', map: { lat: 1e-9, lon: -1e-9, zoom: 7 } }), NOW)).toMatchObject({ map: { lat: 0, lon: 0, zoom: 7 } });
  });
});
describe('broken and hostile links', () => {
  it('name nothing when the radar or time does not exist', () => {
    for (const h of ['', '#', 'KTLX', '#ktlx', '#ZZZZ', '#KTLX-', '#KTLX-2013', '#KTLX-201313202021', '#KTLX-201302302021', '#KTLX-201305202560', '#KTLX-190001010000', '#KTLX-209901010000', '#KTLX%', '#KTLX/v1/%E0%A4%A', '#KTLX\n', `#KTLX/v1/${'x'.repeat(400)}`, null, undefined, 7, {}]) expect(decodeLink(h, NOW), String(h)).toBeNull();
  });
  it('lose only the part that is wrong', () => {
    const base = { station: 'KTLX', mode: 'live' };
    for (const p of ['m91,0,5', 'm-86,0,5', 'm0,181,5', 'm0,0,2', 'm0,0,16', 'm0,0', 'm0,0,5,5', 'mNaN,0,5', 'm1e1,0,5', 'mInfinity,0,5', 'm,,', 'm0x1,0,5', 'm 1,0,5', 'pREF', 'pREF_0.5,REF_0.5,REF_0.5', 'pXXX_0.5', 'p__proto___0.5', 'pREF_95', 'pREF_-3', 'pREF_0.5_31', 'pREF_0.5_-1', 'pREF_0.5_1.5', 'pREF_0.5,<b>_1', 'p', 'm', '', 'zzz', 'm1,1,5/m2,2,5']) expect(decodeLink(`#KTLX/v1/${p}`, NOW), p).toEqual(base);
    expect(decodeLink('#KTLX/v1/m99,0,5/pREF_0.5/later', NOW)).toEqual({ ...base, panes: [{ product: 'REF', el: 0.5, pass: -1 }] });
    for (const v of ['v2', 'v', '1', '']) expect(decodeLink(`#KTLX/${v}/pREF_0.5`, NOW)).toEqual(base);
  });
  it('never throw or leave the allowed range, whatever is changed', () => {
    let seed = 7; const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n, chars = '#KTLXREF0123456789-_.,/%vmp<é\u0000 e';
    for (let k = 0; k < 20000; k++) {
      let h = full; for (let j = 0; j <= rnd(5); j++) { const i = rnd(h.length), c = chars[rnd(chars.length)]; h = h.slice(0, i) + (rnd(3) ? c : '') + h.slice(i + rnd(3)); }
      const l = decodeLink(h, NOW); if (!l || l.learn) continue;
      if (l.until !== undefined) expect(l.until >= Date.UTC(1991, 5, 1) && l.until <= NOW + 86400000).toBe(true);
      if (l.map) expect(Math.abs(l.map.lat) <= 85 && Math.abs(l.map.lon) <= 180 && l.map.zoom >= 3 && l.map.zoom <= 15).toBe(true);
      if (l.panes) expect([1, 2, 4].includes(l.panes.length) && l.panes.every((p) => PRODUCTS.some((x) => x.id === p.product) && p.el >= -2 && p.el <= 90 && p.pass >= -1 && p.pass <= 30)).toBe(true);
    }
  });
});
describe('the view on screen', () => {
  const map = { lat: 36, lon: -98, zoom: 8 };
  it('stays live on the newest scan and names the scan otherwise', () => {
    expect(viewFrom(src(), map).view).toEqual({ station: 'KTLX', mode: 'live', map, panes: [{ product: 'REF', el: 0.5, pass: -1 }] });
    // Rounded up, so that opening it lands on this scan and not the one before
    expect(viewFrom(src(), map, { pin: true }).view).toMatchObject({ mode: 'archive', until: T }); expect(viewFrom(src({ index: 0 }), map).view).toMatchObject({ mode: 'archive', until: T - 240000 - 60000 });
    expect(viewFrom(src({ mode: 'archive', until: T + 3600000, layout: 2 }), null).view).toMatchObject({ mode: 'archive', until: T, panes: [{ product: 'REF' }, { product: 'SRV' }] }); expect(viewFrom(src({ mode: 'archive', frames: [], index: 0 }), null).view.until).toBe(T);
  });
  it('hides a center that would give away a private place', () => {
    for (const o of [{ follow: true }, { me: [36.01, -98] as const }, { markers: [{ at: [36, -98.02] as const }] }]) { const r = viewFrom(src(o), map); expect(r.hidden).toBe(true); expect(r.view).not.toHaveProperty('map'); expect(encodeLink(r.view)).toBe('#KTLX/v1/pREF_0.5'); }
    expect(viewFrom(src(), map, { past: [[20, -90], [36, -98]] }).hidden).toBe(true); expect(viewFrom(src({ me: [37, -98], markers: [{ at: [35, -98] }] }), map).hidden).toBe(false);
    // A place that cannot be compared counts as private
    expect(centreIsPrivate({ follow: false, me: [NaN, NaN], markers: [] }, map)).toBe(true);
  });
  it('takes nothing private along', () => {
    const s = { ...src({ me: [30.123, -90.456], markers: [{ at: [31.777, -91.888] }] }), places: [{ url: 'https://secret.example/key' }], home: 'KLIX' }, h = encodeLink(viewFrom(s, map).view); expect(h).toBe('#KTLX/v1/m36,-98,8/pREF_0.5');
  });
  it('fits a map that was dragged around the world', () => expect(viewFrom(src(), { lat: 36, lon: 262, zoom: 8 }).view.map!.lon).toBeCloseTo(-98));
  it('keeps the panes a link does not show', () => { const now = src().panes; expect(panesFrom(view, now)).toEqual({ layout: 2, active: 0, panes: [...view.panes!, now[2], now[3]] }); expect(panesFrom({ station: 'KTLX', mode: 'live' }, now)).toBeNull(); });
});
describe('sharing', () => {
  const named = (name: string) => Object.assign(new Error(name), { name });
  it('makes a full address without the query', () => expect(pageLink('#KTLX', { origin: 'https://a.example', pathname: '/r/' })).toBe('https://a.example/r/#KTLX'));
  it('uses the share sheet, and copies when there is none or it fails', async () => {
    const writeText = vi.fn(async () => {}), clipboard = { writeText };
    vi.stubGlobal('navigator', { share: async () => {}, clipboard }); expect(await shareLink('u')).toBe('shared'); expect(writeText).not.toHaveBeenCalled();
    vi.stubGlobal('navigator', { share: async () => { throw named('AbortError'); }, clipboard }); expect(await shareLink('u')).toBe('cancelled'); expect(writeText).not.toHaveBeenCalled();
    vi.stubGlobal('navigator', { share: async () => { throw named('NotAllowedError'); }, clipboard }); expect(await shareLink('u')).toBe('copied');
    vi.stubGlobal('navigator', { clipboard }); expect(await shareLink('u')).toBe('copied'); expect(writeText).toHaveBeenLastCalledWith('u');
    vi.stubGlobal('navigator', {}); expect(await shareLink('u')).toBe('failed'); expect(await copyLink('u')).toBe(false);
  });
});
