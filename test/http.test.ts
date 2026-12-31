import { afterEach, expect, test, vi } from 'vitest';
import { get } from '../src/data/http';
afterEach(() => vi.unstubAllGlobals());
const plan = (...a: (number | Error)[]) => { let n = 0; const f = vi.fn(async () => { const x = a[Math.min(n++, a.length - 1)]; if (x instanceof Error) throw x; return new Response('ok', { status: x }); }); vi.stubGlobal('fetch', f); return f; };
test('recovers from a dropped connection and a 503', async () => { const f = plan(new TypeError('x'), 503, 200); expect((await get('https://a.test/')).status).toBe(200); expect(f).toHaveBeenCalledTimes(3); });
test('does not repeat a 404', async () => { const f = plan(404); expect((await get('https://a.test/')).status).toBe(404); expect(f).toHaveBeenCalledTimes(1); });
test('names the host when it gives up', async () => { const f = plan(new TypeError('x')); await expect(get('https://a.test/', { tries: 2 })).rejects.toThrow('a.test could not be reached.'); expect(f).toHaveBeenCalledTimes(2); });
