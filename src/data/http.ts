const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
/**
 * fetch with a time limit and retries. Dropped connections, timeouts, 429 and 5xx are tried again with a growing,
 * slightly random wait (or the wait the server asks for). Other answers are returned as they are.
 */
export async function get(url: string, { timeout = 15000, tries = 3 } = {}): Promise<Response> {
  const host = new URL(url, 'http://localhost').host;
  for (let n = 1; ; n++) {
    let wait = 500 * 2 ** (n - 1) * (0.8 + Math.random() * 0.4);
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(timeout) });
      if ((r.status < 500 && r.status !== 429) || n >= tries) return r;
      wait = Math.min(10000, Math.max(wait, r.status === 429 ? 1100 : 0, (Number(r.headers.get('retry-after')) || 0) * 1000));
    } catch (e) { if (n >= tries) throw new Error(globalThis.navigator?.onLine === false ? 'You are offline.' : (e as Error).name === 'TimeoutError' ? `${host} did not answer in time.` : `${host} could not be reached.`); }
    await pause(wait);
  }
}
