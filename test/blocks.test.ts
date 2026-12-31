import { beforeEach, expect, test, vi } from 'vitest';
import { block, blockRoom, dropBlocks } from '../src/engine/blocks';
beforeEach(() => { dropBlocks(); blockRoom(100); });
const make = (n: number) => vi.fn(async () => new Uint8Array(n));
test('a block is made once, also when asked for twice at the same time', async () => {
  const m = make(40), [a, b] = await Promise.all([block('a', 40, m), block('a', 40, m)]); expect(a).toBe(b); expect(await block('a', 40, m)).toBe(a); expect(m).toHaveBeenCalledTimes(1);
});
test('the least recently used goes when room runs out, never the one just asked for', async () => {
  const a = make(40), b = make(40), c = make(40); await block('a', 40, a); await block('b', 40, b); await block('a', 40, a); await block('c', 40, c); await block('a', 40, a); expect(a).toHaveBeenCalledTimes(1); await block('b', 40, b); expect(b).toHaveBeenCalledTimes(2);
  const big = make(500); await block('big', 500, big); await block('big', 500, big); expect(big).toHaveBeenCalledTimes(1);
});
test('one that failed is tried again', async () => {
  let n = 0; const m = async () => { if (!n++) throw new Error('not loaded'); return new Uint8Array(1); }; await expect(block('x', 1, m)).rejects.toThrow('not loaded'); expect((await block('x', 1, m)).length).toBe(1);
});
