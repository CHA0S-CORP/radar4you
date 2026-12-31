import type { EngineApi } from './engine.worker';
import type { AuxApi } from './aux.worker';
import { SMALL } from './small';
import type { VolumeInfo } from '../radar/types';

type Client<A> = { [K in keyof A]: A[K] extends (...a: infer P) => infer R ? (...a: P) => Promise<Awaited<R>> : never };
export const engineEvents = { progress: (_id: string, _got: number, _total: number) => {}, /** Dropped from memory completely. */ evicted: (_id: string) => {}, /** Only the lowest tilt is still in memory. */ slim: (_i: VolumeInfo) => {}, head: (_i: VolumeInfo) => {}, /** The worker stopped and everything it held is gone. `again` is false once restarting has been given up. */ died: (_again: boolean) => {} };
/** Runs calls in a worker. One that dies has its calls rejected, so nothing waits forever, and is started again up to three times. */
export function connect<A extends object>(make: () => Worker, started: (c: Client<A>) => void = () => {}, died: (again: boolean) => void = () => {}): Client<A> {
  const pending = new Map<number, { ok: (v: never) => void; bad: (e: Error) => void }>(); let rid = 0, deaths = 0, worker: Worker | null = null, answered = false;
  const client = new Proxy({} as Client<A>, { get: (_t, fn: string) => (...args: unknown[]) => new Promise((ok, bad) => { if (!worker) return bad(new Error('This part of the app stopped. Reload the page.')); pending.set(++rid, { ok, bad }); worker.postMessage({ rid, fn, args }); }) });
  const bury = (w: Worker) => {
    if (w !== worker) return;
    w.terminate(); worker = null; const lost = [...pending.values()]; pending.clear(); const more = ++deaths <= 3; if (more) start();
    for (const p of lost) p.bad(new Error('The worker stopped.')); died(more);
  };
  const start = () => {
    const w = (worker = make()); answered = false;
    w.onmessage = ({ data }) => {
      answered = true;
      if (data.progress) return engineEvents.progress(data.progress, data.got, data.total);
      if (data.evicted) return engineEvents.evicted(data.evicted);
      if (data.slim) return engineEvents.slim(data.slim);
      if (data.head) return engineEvents.head(data.head);
      const p = pending.get(data.rid); pending.delete(data.rid);
      if (data.error) p?.bad(new Error(data.error)); else p?.ok(data.r as never);
    };
    // A worker that never answered did not load. One that did may only have stumbled, so it is asked first
    w.onerror = (e) => { e.preventDefault?.(); if (!answered) return bury(w); const t = setTimeout(() => bury(w), 10000); void (client as unknown as { ping(): Promise<number> }).ping().then(() => clearTimeout(t), () => clearTimeout(t)); };
    started(client);
  };
  start(); return client;
}
export const engine = connect<EngineApi>(() => new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module', name: 'scans' }), (c) => { if (SMALL) void c.limit(6e8).catch(() => {}); }, (more) => engineEvents.died(more));
export const national = connect<AuxApi>(() => new Worker(new URL('./aux.worker.ts', import.meta.url), { type: 'module', name: 'aux' }));
