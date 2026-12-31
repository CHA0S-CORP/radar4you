import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
vi.mock('../src/engine/client', () => ({ engine: { setEnv: async () => {}, drop() {}, cells: async () => null, cacheInfo: async () => null }, engineEvents: {} }));
vi.mock('../src/national', () => ({ startNational() {} }));
const archive: GeoJSON.Feature[] = JSON.parse(readFileSync(new URL('./fixtures/archive.json', import.meta.url), 'utf8')), at = (s: string) => Date.parse(s), settle = () => new Promise((r) => setTimeout(r, 90));
const { useApp, followScan, hazardsShown, refreshHazards, hazardsReady } = await import('../src/state'), { hazardNotice, hazardTime, warningsHere } = await import('../src/render/overlay'), { inEffect, askAgain } = await import('../src/data/hazards');
const get = useApp.getState, frame = (end: string) => [{ id: 'KTLX1', time: at('2013-05-20T20:16:00Z'), state: 'ready', got: 0, total: 0, rev: 0, info: { time: at('2013-05-20T20:16:00Z'), end: at(end) } }] as never;
let stop = () => {}; beforeEach(() => { askAgain(); stop = useApp.subscribe(followScan); }); afterEach(() => { stop(); vi.unstubAllGlobals(); });
// The outline of 20:09 was replaced at 20:16 by another, as really happened during the Moore tornado
const moore = archive.find((f) => String(f.id).startsWith('OUN.TO.W.0026'))!, next = { ...moore, properties: { ...moore.properties, polygon_begin: '2013-05-20T20:16:00Z', polygon_end: '2013-05-20T20:23:00Z', product_id: 'NEXT' } };
it('keeps the tornado emergency drawn when the scan finishes loading and its end time moves', async () => {
  const asked: string[] = []; vi.stubGlobal('fetch', async (u: string) => { asked.push(u); const t = u.includes('sbw') ? /ts=([^&]+)/.exec(u)![1] : ''; return new Response(JSON.stringify({ features: t ? (t < '2013-05-20T20:16' ? [moore] : [next]) : [] })); });
  useApp.setState({ mode: 'archive', index: 0, frames: frame('2013-05-20T20:15:30Z') }); await hazardsReady(); expect(get().hazards[0].product).toContain('SVSOUN');
  useApp.setState({ frames: frame('2013-05-20T20:20:30Z') }); await settle(); await hazardsReady();
  const h = get().hazards.find((x) => x.id === 'OUN.TO.W.0026')!; expect(h.product).toBe('NEXT'); expect(inEffect(h, hazardTime(get()))).toBe(true); expect(asked.some((u) => u.includes('ts=2013-05-20T20:20:00Z'))).toBe(true);
});
it('never leaves a failed request looking like an empty list', async () => {
  vi.stubGlobal('fetch', async () => new Response('', { status: 404 })); useApp.setState({ frames: frame('2013-05-20T20:40:30Z') }); await settle(); await hazardsReady();
  expect(get().hazardState).toBe('failed'); expect(hazardNotice(get())).toMatch(/could not be loaded/);
});
it('live: says so when updates stop, keeps the list, and an old answer cannot replace a new one', async () => {
  const w = (n: string) => ({ features: [{ type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[-98, 35], [-96, 35], [-96, 37], [-98, 35]]] }, properties: { id: n, sent: new Date().toISOString(), effective: new Date().toISOString(), expires: new Date(Date.now() + 9e5).toISOString(), event: 'Tornado Warning', messageType: 'Alert', description: n, parameters: {} } }] });
  const wait: ((r: Response) => void)[] = []; vi.stubGlobal('fetch', () => new Promise((r) => wait.push(r)));
  useApp.setState({ mode: 'live', now: Date.now(), me: [35.5, -96.5] }); void refreshHazards(); expect(hazardNotice(get())).toBe('Loading warnings'); void refreshHazards();
  wait[1](new Response(JSON.stringify(w('new')))); await settle(); wait[0](new Response(JSON.stringify(w('old')))); await settle(); expect(get().hazards.map((h) => h.id)).toEqual(['new']); expect(warningsHere(get())).toHaveLength(1);
  vi.stubGlobal('fetch', async () => new Response('', { status: 404 })); await refreshHazards(); expect(get().hazards).toHaveLength(1); useApp.setState({ hazardsAt: Date.now() - 200000 }); expect(hazardNotice(get())).toMatch(/not updating/);
});

it('live: an older scan shows the warnings of its own time, and the current list stays as it is', async () => {
  const now = Date.now(), m = 60000, iso = (t: number) => new Date(t).toISOString(), warn = (id: string, from: number, to: number, type = 'Alert', vtec = 'NEW') => ({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[-98, 35], [-96, 35], [-96, 37], [-98, 35]]] }, properties: { id: id + from, sent: iso(from), effective: iso(from), expires: iso(to), event: 'Tornado Warning', messageType: type, description: id, parameters: { VTEC: [`/O.${vtec}.KTLX.TO.W.${id}.000000T0000Z-000000T0000Z/`] } } });
  const early = [warn('0001', now - 60 * m, now + 5 * m), warn('0001', now - 32 * m, now + 5 * m, 'Cancel', 'CAN')], late = warn('0002', now - 8 * m, now + 30 * m); let down = false;
  vi.stubGlobal('fetch', async (u: string) => (down && !u.includes('/active') ? new Response('', { status: 404 }) : new Response(JSON.stringify({ features: u.includes('/active') ? [late] : u.includes('Tornado') ? [...early, late] : [] }))));
  const scan = (ago: number) => ({ id: `K${ago}`, time: now - ago * m, state: 'ready', got: 0, total: 0, rev: 0, info: { time: now - ago * m, end: now - ago * m } }), ids = () => hazardsShown(get()).filter((h) => inEffect(h, hazardTime(get()))).map((h) => h.id.slice(-4));
  useApp.setState({ mode: 'live', now, me: null, frames: [scan(45), scan(20), scan(5), scan(0)] as never, index: 3, past: null }); await refreshHazards(); expect(ids()).toEqual(['0002']);
  for (const [index, want] of [[0, ['0001']], [1, []], [2, ['0002']], [0, ['0001']], [3, ['0002']]] as const) { useApp.setState({ index }); await hazardsReady(); expect(ids()).toEqual(want); expect(hazardNotice(get())).toBe(''); expect(get().hazards.map((h) => h.id.slice(-4))).toEqual(['0002']); }
  expect(get().past).toBeNull();
  // A failure for an older time says so, and going back to now clears it
  down = true; useApp.setState({ frames: [scan(60 * 24 * 3), scan(0)] as never, index: 0 }); await hazardsReady(); expect(hazardNotice(get())).toMatch(/Older warnings could not be loaded/); useApp.setState({ index: 1 }); expect(hazardNotice(get())).toBe('');
});
