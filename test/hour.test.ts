import { afterEach, expect, test, vi } from 'vitest';
import { mosaicAt } from '../src/data/archive';
afterEach(() => vi.unstubAllGlobals());
test('asking again just after the hour gives the same file from the hour before', async () => {
  const key = (h: string, m: string) => `CONUS/X_00.50/20240507/MRMS_X_00.50_20240507-${h}${m}36.grib2.gz`;
  vi.stubGlobal('DOMParser', class { parseFromString(x: string) { return { getElementsByTagName: (t: string) => [...x.matchAll(new RegExp(`<${t}>([^<]*)`, 'g'))].map((m) => ({ textContent: m[1] })) }; } });
  vi.stubGlobal('fetch', async (u: string) => new Response((/-01$/.test(String(u)) ? ['45', '50', '55'].map((m) => `<Key>${key('01', m)}</Key><Size>9</Size>`) : [`<Key>${key('02', '05')}</Key><Size>9</Size>`]).join('')));
  const t = Date.UTC(2024, 4, 7, 2, 0, 22); for (let i = 0; i < 4; i++) expect((await mosaicAt(t, 'CONUS', 'X'))?.id).toBe(key('01', '55'));
});
