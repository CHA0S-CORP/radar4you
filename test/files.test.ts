import { full } from '../src/time';
import { beforeEach, expect, it, vi } from 'vitest';
const use = { fail: '', site: { lat: 41.7311, lon: -93.7229, alt: 300 }, opened: [] as string[], last: 0 };
const info = (id: string) => ({ id, vcp: 212, time: Date.UTC(2024, 4, 21, 20, 31, 3), end: Date.UTC(2024, 4, 21, 20, 36), site: use.site, partial: false, tilts: [] });
vi.mock('../src/engine/client', () => ({ engine: { loadBytes: async (id: string) => { if (use.fail) throw new Error(use.fail); return info(id); }, open: async (id: string, _u: string, _s: object, _n: number, want: string) => { if (id === 'bad') throw new Error('gone'); use.opened.push(`${id} ${want}`); return info(id); }, cells: async () => [], setEnv: async () => {}, drop() {}, prioritise: async () => {}, cacheInfo: async () => null }, engineEvents: {} }));
vi.mock('../src/national', () => ({ startNational() {} }));
vi.mock('../src/data/archive', async (real) => ({ ...(await real<object>()), listBefore: async () => [{ id: 'x', time: use.last, url: 'u', size: 1 }] }));
vi.stubGlobal('fetch', async () => new Response('{"features":[]}'));
let url = ''; vi.stubGlobal('history', { replaceState: (_a: unknown, _b: unknown, u: string) => { url = u; } });
const { fileSite, loadFile, loadWhole, open, readHash, useApp } = await import('../src/state'), get = useApp.getState, head = (id: string) => new TextEncoder().encode(`AR2V0006.123    ${''.padEnd(4, 'x')}${id}`);
beforeEach(() => { use.fail = ''; useApp.setState({ station: 'KTLX', problem: null, frames: [{ id: 'old', time: 1, state: 'ready', got: 0, total: 0, rev: 0 }] as never, index: 0 }); });

it('finds the radar in the file before its name', () => { expect(fileSite('storm.bin', head('KDMX'))).toBe('KDMX'); expect(fileSite('KTLX20130520_201643_V06', new Uint8Array([31, 139]))).toBe('KTLX'); expect(fileSite('storm.bin', new Uint8Array(3))).toBeUndefined(); });
it('opens a renamed file at its own radar and puts it in the address', async () => { await loadFile('storm.bin', new Uint8Array(9)); expect(get().station).toBe('KDMX'); expect(get().frames).toHaveLength(1); expect(get().status).toBe(''); expect(url).toBe('#KDMX-202405212032'); });
it('keeps the session when a file cannot be read', async () => { use.fail = 'This file has no readable radar data.'; await loadFile('cat.jpg', new Uint8Array(9)); expect(get().frames[0].id).toBe('old'); expect(get().station).toBe('KTLX'); expect(get().problem).toBe('cat.jpg was not opened. This file has no readable radar data.'); });
it('loads a scan completely on request, once, and says when it cannot', async () => {
  const f = (id: string) => ({ id, url: 'u', time: 1, state: 'queued', got: 0, total: 0, rev: 0 }); useApp.setState({ frames: [f('a'), f('bad'), { ...f('live'), url: undefined }] as never });
  expect(await loadWhole('a')).toBe(true); expect(await loadWhole('a')).toBe(true); expect(use.opened).toEqual(['a full']); expect(get().frames[0]).toMatchObject({ full: true, state: 'ready', cells: [] });
  expect(await loadWhole('bad')).toBe(false); expect(get().frames[1].state).toBe('failed'); expect(await loadWhole('live')).toBe(false); expect(await loadWhole('nowhere')).toBe(false);
});
it('says when the archive ends long before the time asked for', async () => {
  const at = Date.UTC(2024, 4, 21, 20, 43); use.last = at - 300000; await open({ mode: 'archive', until: at }); expect(get().problem).toBeNull();
  use.last = at - 7200000; await open({ mode: 'archive', until: at }); expect(get().problem).toContain(`from ${full(at - 7200000)} to ${full(at)}`);
});
it('reads addresses', () => { expect(readHash('#KDMX-202405212043')).toEqual({ station: 'KDMX', mode: 'archive', until: Date.UTC(2024, 4, 21, 20, 43) }); expect(readHash('#KTLX')).toEqual({ station: 'KTLX', mode: 'live' }); for (const x of ['', '#ABCD', '#KTLX-2024']) expect(readHash(x)).toBeNull(); });
