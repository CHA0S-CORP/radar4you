import { afterEach, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { rangeAz } from '../src/radar/geo';
import { stationById } from '../src/data/archive';
import { EVENT_KINDS, STORM_EVENTS, stormEvent } from '../src/data/events';
import { decodeLink, encodeLink } from '../src/share';
vi.mock('../src/engine/client', () => ({ engine: { setEnv: async () => {}, drop: async () => {}, cells: async () => null, cacheInfo: async () => null }, engineEvents: {} }));
vi.mock('../src/national', () => ({ startNational() {}, refTime: () => 0 }));
const { useApp } = await import('../src/state'), { Events, openEvent } = await import('../src/ui/Events'), { maps } = await import('../src/maps');
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); maps.length = 0; });

it('lists storms that can be opened and seen from their radar', () => {
  expect(STORM_EVENTS.length).toBeGreaterThanOrEqual(15); expect(STORM_EVENTS.length).toBeLessThanOrEqual(25); expect(new Set(STORM_EVENTS.map((e) => e.id)).size).toBe(STORM_EVENTS.length);
  for (const [k] of EVENT_KINDS) expect(STORM_EVENTS.some((e) => e.kind === k), k).toBe(true);
  for (const e of STORM_EVENTS) {
    const s = stationById(e.station)!; expect(s, e.id).toBeTruthy(); expect(rangeAz(s.lat, s.lon, e.at[0], e.at[1]).s, e.id).toBeLessThan(230);
    expect(new Date(e.until).getUTCFullYear(), e.id).toBe(+e.id.slice(-4)); expect(e.until % 60000).toBe(0);
    // The same moment has to survive the address bar
    expect(decodeLink(encodeLink({ station: e.station, mode: 'archive', until: e.until }))).toEqual({ station: e.station, mode: 'archive', until: e.until });
  }
});
it('cites an official page and keeps the wording plain', () => {
  for (const e of STORM_EVENTS) { expect(new URL(e.source).protocol).toBe('https:'); expect(new URL(e.source).hostname, e.id).toMatch(/^(www\.weather\.gov|www\.nhc\.noaa\.gov)$/); expect(e.what, e.id).not.toMatch(/[!\u2013\u2014]|monster|epic|amazing|incredible/i); expect(e.what, e.id).toMatch(/\.$/); }
});
it('draws every storm with its source', () => {
  const h = renderToStaticMarkup(createElement(Events, { done() {} })); for (const e of STORM_EVENTS) { expect(h).toContain(e.name); expect(h).toContain(e.source); } expect(h.match(/rel="noreferrer"/g)).toHaveLength(STORM_EVENTS.length);
});
it('opens the archive at the storm and stops following the person', () => {
  vi.useFakeTimers(); const jumpTo = vi.fn(); maps[0] = { jumpTo } as never;
  vi.stubGlobal('location', { hash: '' }); vi.stubGlobal('history', { replaceState: vi.fn() }); vi.stubGlobal('fetch', () => new Promise(() => {}));
  useApp.setState({ follow: true, mode: 'live' }); const e = stormEvent('joplin-2011')!; openEvent(e); vi.advanceTimersByTime(100);
  expect(useApp.getState()).toMatchObject({ station: 'KSGF', mode: 'archive', until: e.until, follow: false }); expect(jumpTo).toHaveBeenLastCalledWith({ center: [e.at[1], e.at[0]], zoom: e.zoom });
});
