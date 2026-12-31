/** Small helpers for tests that run the real worker and app state. */
import { vi } from 'vitest';
import * as k from './loadkit';
export const NOW = Date.UTC(2024, 4, 21, 12), MIN = 60000, L2 = 'https://unidata-nexrad-level2.s3.amazonaws.com', { volume, wait } = k;
export const P = (...x: string[]) => [...x, 'REF', 'REF', 'REF', 'REF'].slice(0, 4).map((product) => ({ product, el: 0.5, pass: -1 })) as never;
export const until = async (f: () => unknown, ms = 12000) => { const e = Date.now() + ms; while (!f() && Date.now() < e) await wait(10); return !!f(); };
export const spy = () => { const me = (globalThis as any).self, was = me.onmessage, log: { fn: string; a: any[] }[] = []; me.onmessage = (e: any) => { log.push({ fn: e.data.fn, a: e.data.args }); return was(e); }; return log; };
export const boot = async (n: number) => { const a: any = await k.app(); for (let i = 0; i < n; i++) k.archive(NOW - (n - i) * 5 * MIN, volume(NOW - (n - i) * 5 * MIN)); await a.st.open({ station: 'KTLX', mode: 'archive', until: NOW, count: n }); await until(() => a.get().frames.length === n && a.get().frames.every((f: any) => f.full && f.cells) && !a.get().status); return a; };
export const clean = async () => { await wait(300); vi.unstubAllGlobals(); };
