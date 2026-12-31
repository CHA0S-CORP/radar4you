/**
 * Stands in for Cache Storage on plain http, such as a home network address, where browsers leave it out.
 * IndexedDB is there on every address. Only what `net.ts` uses is offered.
 */
export type Disk = Pick<Cache, 'match' | 'put' | 'delete'> & { keys(): Promise<readonly { url: string }[]> };
interface Row { bytes: ArrayBuffer; head: [string, string][] }
export async function openDisk(name: string): Promise<Disk> {
  const done = <T,>(r: IDBRequest<T>) => new Promise<T>((ok, bad) => { r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error); });
  const db = await new Promise<IDBDatabase>((ok, bad) => { const r = indexedDB.open(name, 1); r.onupgradeneeded = () => r.result.createObjectStore('files'); r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error); r.onblocked = () => bad(new Error('blocked')); });
  db.onversionchange = () => db.close();
  const read = () => db.transaction('files').objectStore('files');
  // A write only counts once its transaction has ended: a full disk is reported there, not at the request
  const write = (f: (s: IDBObjectStore) => void) => new Promise<void>((ok, bad) => { const t = db.transaction('files', 'readwrite'); t.oncomplete = () => ok(); t.onabort = t.onerror = () => bad(t.error ?? new Error('The disk is full.')); f(t.objectStore('files')); });
  return {
    async match(url) { const r = await done<Row | undefined>(read().get(String(url))); return r && new Response(r.bytes, { headers: r.head }); },
    async put(url, res) { const row: Row = { bytes: await res.arrayBuffer(), head: [...res.headers] }; await write((s) => s.put(row, String(url))); },
    async delete(url) { await write((s) => s.delete(String(url))); return true; },
    async keys() { return (await done(read().getAllKeys())).map((k) => ({ url: String(k) })); },
  };
}
