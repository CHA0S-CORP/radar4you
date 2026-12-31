/** The app must work in a folder of a plain file host such as GitHub Pages. */
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { isIos } from '../src/install';
const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
it('names nothing in the manifest from the root of the site', () => { const m = JSON.parse(read('public/manifest.json')) as { start_url: string; scope: string; id?: string; icons: { src: string }[] }; expect([m.start_url, m.scope, m.id]).toEqual(['./', './', undefined]); for (const i of m.icons) expect(i.src).toMatch(/^icon-/); });
it('keeps files under the folder the app is in', () => { expect(read('public/shell-sw.js')).toContain('self.registration.scope'); expect(read('public/shell-sw.js')).not.toMatch(/'\/(assets|index)/); });
it('tells an iPad from a Mac', () => { const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'; expect(isIos(mac, 5)).toBe(true); expect(isIos(mac, 0)).toBe(false); expect(isIos('Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X)', 5)).toBe(true); expect(isIos('Mozilla/5.0 (Linux; Android 16)', 5)).toBe(false); });
