/** 3D blocks already cut out of a scan, so a loop does not work them out again on every round. The least recently used go first. */
import { SMALL } from './small';

const kept = new Map<string, { p: Promise<unknown>; bytes: number }>();
let room = SMALL ? 4e7 : 2.5e8;
export const blockRoom = (bytes: number) => { room = bytes; };
export const dropBlocks = () => kept.clear();
export const hasBlock = (key: string) => kept.has(key);
/** `key` names everything the block depends on. One that is being made is shared by all who ask, and one that fails is asked for again next time. */
export function block<T>(key: string, bytes: number, make: () => Promise<T>): Promise<T> {
  let k = kept.get(key);
  if (k) kept.delete(key); else { const p = make(); k = { p, bytes }; p.catch(() => { if (kept.get(key)?.p === p) kept.delete(key); }); }
  kept.set(key, k); let sum = 0; for (const x of kept.values()) sum += x.bytes;
  for (const [n, x] of kept) { if (sum <= room || n === key) break; kept.delete(n); sum -= x.bytes; }
  return k.p as Promise<T>;
}
