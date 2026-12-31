import { bunzip2 } from '../radar/bzip2';
self.onmessage = (e: MessageEvent<{ i: number; b: Uint8Array }>) => {
  const { i, b } = e.data;
  try {
    const out = bunzip2(b);
    (self as unknown as Worker).postMessage({ i, out }, [out.buffer]);
  } catch (err) {
    (self as unknown as Worker).postMessage({ i, error: String(err) });
  }
};
