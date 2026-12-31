// Fetches placefiles and their icon sheets, which rarely send CORS headers. Public http(s) hosts only.
import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns';
import net from 'node:net';

const blocked = new net.BlockList(), global6 = new net.BlockList();
for (const [a, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3]]) blocked.addSubnet(a, n, 'ipv4');
// Global unicast only, without the ranges that can carry a private IPv4 address inside (Teredo, 6to4)
global6.addSubnet('2000::', 3, 'ipv6');
for (const [a, n] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]]) blocked.addSubnet(a, n, 'ipv6');
export const isPublic = (ip) => {
  if (net.isIPv4(ip)) return !blocked.check(ip, 'ipv4');
  const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  return v4 ? isPublic(v4[1]) : net.isIPv6(ip) && global6.check(ip, 'ipv6') && !blocked.check(ip, 'ipv6');
};
// Validating inside lookup pins the connection to the address that was checked
const lookup = (host, opts, cb) => dns.lookup(host, { ...opts, all: true }, (e, list) => {
  if (e) return cb(e);
  const ok = list.filter((x) => isPublic(x.address));
  if (!ok.length) return cb(new Error('Only public internet addresses are allowed.'));
  opts.all ? cb(null, ok) : cb(null, ok[0].address, ok[0].family);
});
const MAX = 4e6, DEADLINE = 20000, PORTS = new Set(['', '80', '443', '8080', '8443']), TYPES = /^(text\/|image\/(png|gif|jpeg|webp|bmp)|application\/octet-stream)|^$/;
/** One fetch, redirects included. `signal` ends all of it, and every path settles the promise. */
export function pull(url, signal, hops = 3) {
  return new Promise((ok, bad) => {
    let u; try { u = new URL(url); } catch { return bad(new Error('That is not a valid web address.')); }
    if (!/^https?:$/.test(u.protocol) || u.username || u.password) return bad(new Error('Use a plain http or https address.'));
    if (!PORTS.has(u.port)) return bad(new Error('That port is not allowed.'));
    const host = u.hostname.replace(/^\[|\]$/g, '');
    if (net.isIP(host) && !isPublic(host)) return bad(new Error('Only public internet addresses are allowed.'));
    const req = (u.protocol === 'https:' ? https : http).get(u, { lookup, signal, agent: false, timeout: 10000, headers: { 'user-agent': 'placefile-reader/1.0' } }, (r) => {
      r.on('error', bad); r.on('close', () => bad(new Error(`${u.hostname} closed the connection.`)));
      const drop = (m) => { bad(new Error(m)); r.destroy(); };
      if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location) {
        let next; try { next = new URL(r.headers.location, u).href; } catch { return drop('That address redirects to an invalid one.'); }
        if (!hops) return drop('Too many redirects.');
        ok(pull(next, signal, hops - 1)); r.destroy(); return;
      }
      if (r.statusCode !== 200) return drop(`${u.hostname} answered ${r.statusCode}.`);
      const type = (r.headers['content-type'] ?? '').toLowerCase();
      if (!TYPES.test(type)) return drop(`${u.hostname} sent ${type}, not a placefile.`);
      const parts = []; let n = 0;
      r.on('data', (d) => { n += d.length; if (n > MAX) drop('That file is larger than 4 MB.'); else parts.push(d); });
      r.on('end', () => ok({ type, body: Buffer.concat(parts) }));
    });
    req.on('timeout', () => req.destroy(new Error(`${u.hostname} did not answer in time.`)));
    req.on('upgrade', (_r, socket) => { socket.destroy(); bad(new Error(`${u.hostname} did not send a file.`)); });
    req.on('error', (e) => bad(signal?.aborted ? new Error(`${u.hostname} did not answer in time.`) : e));
    req.on('close', () => bad(new Error(`${u.hostname} closed the connection.`)));
  });
}
// Limits keep a public copy of this app from being used as a general proxy. Per visitor first, so one cannot use up everyone's share.
const SLOTS = 12, EACH = 60, ALL = 400; let busy = 0, used = 0, since = Date.now(); const seen = new Map();
const isLocal = (a = '') => { const ip = a.replace(/^::ffff:/i, ''); return ip === '::1' || (net.isIPv4(ip) && blocked.check(ip, 'ipv4')); };
/** Behind a tunnel or proxy on the local network the visitor is named in a header. From anywhere else that header is not believed. */
const visitor = (req) => { const a = req.socket?.remoteAddress; return (isLocal(a) && req.headers['cf-connecting-ip']) || a || 'local'; };
const say = (res, code, text) => { if (res.destroyed || res.headersSent) return; res.statusCode = code; res.setHeader('content-type', 'text/plain; charset=utf-8'); res.setHeader('x-content-type-options', 'nosniff'); if (code === 429) res.setHeader('retry-after', '30'); res.end(text); };
export async function relay(req, res) {
  try {
    // Browsers leave sec-fetch-site out on plain http, so a direct visitor on the local network may lack it. One through the tunnel may not.
    const from = req.headers['sec-fetch-site'];
    if ((req.method ?? 'GET') !== 'GET' || (from ? from !== 'same-origin' : req.headers['cf-connecting-ip'] || process.env.VERCEL)) return say(res, 403, 'Same-origin requests only.');
    if (Date.now() - since > 60000) { since = Date.now(); used = 0; seen.clear(); }
    const who = visitor(req), n = (seen.get(who) ?? 0) + 1; if (n > EACH || used >= ALL || busy >= SLOTS) return say(res, 429, 'Too many placefile requests. Try again shortly.');
    seen.set(who, n); used++; busy++;
    // The slot is held until the answer has left, or the visitor has, or time is up
    const gone = new AbortController(), closed = new Promise((r) => { res.on('close', r); res.on('finish', r); }), late = setTimeout(() => { gone.abort(); setTimeout(() => res.destroy(), 1000).unref(); }, DEADLINE);
    res.on('close', () => gone.abort());
    try {
      const { type, body } = await pull(new URL(req.url, 'http://x').searchParams.get('url') ?? '', gone.signal);
      // Never let relayed bytes run as a page on this origin
      res.setHeader('content-type', type.startsWith('image/') ? type : 'text/plain; charset=utf-8');
      res.setHeader('x-content-type-options', 'nosniff'); res.setHeader('content-security-policy', "sandbox; default-src 'none'"); res.setHeader('cache-control', 'private, max-age=20');
      res.end(body);
    } catch (e) { say(res, 502, e.message); }
    finally { if (!res.destroyed && !res.writableFinished) await closed; clearTimeout(late); busy--; }
  } catch { say(res, 500, 'The request failed.'); }
}
