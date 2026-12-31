import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, expect, test } from 'vitest';
// @ts-expect-error plain JS module
import { isPublic, pull, relay } from '../server/relay.mjs';
let srv: http.Server, base = '';
beforeAll(async () => { srv = http.createServer((q, r) => void relay(q, r)); await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`; });
afterAll(() => { srv.close(); });
const ask = (url: string, h: Record<string, string> = { 'sec-fetch-site': 'same-origin' }) => new Promise<number>((ok, bad) => http.get(`${base}/relay?url=${encodeURIComponent(url)}`, { headers: h }, (r) => { r.resume(); ok(r.statusCode!); }).on('error', bad));
test('private and tunnelled addresses are refused', () => {
  for (const ip of ['127.0.0.1', '10.0.0.1', '192.168.1.1', '169.254.1.1', '::1', 'fe80::1', 'fd00::1', '::ffff:10.0.0.1', '2002:a00:1::1', '2001:0:a00:1::1', '64:ff9b::a00:1', '2::1']) expect(isPublic(ip), ip).toBe(false);
  for (const ip of ['8.8.8.8', '2606:4700::1111', '2a00:1450:4001::1']) expect(isPublic(ip), ip).toBe(true);
});
test('odd ports, credentials and bad addresses are refused', async () => { for (const u of ['http://example.com:22/', 'http://a:b@example.com/', 'file:///etc/passwd', 'nope', 'http://localhost:8080/', 'http://127.0.0.1/', 'http://[::1]/', 'http://2130706433/']) await expect(pull(u)).rejects.toThrow(); });
test('only this site may use it, and refusals do not use up the quota', async () => {
  for (let i = 0; i < 80; i++) expect(await ask('http://10.0.0.1/', { 'sec-fetch-site': 'cross-site' })).toBe(403);
  expect(await ask('http://10.0.0.1/', { 'cf-connecting-ip': '198.51.100.9' })).toBe(403); expect(await ask('http://10.0.0.1/', {})).toBe(502); expect(await ask('http://10.0.0.1/')).toBe(502);
});
test('one visitor runs out without affecting another', async () => {
  let last = 0; for (let i = 0; i < 70; i++) last = await ask('http://10.0.0.1/', { 'sec-fetch-site': 'same-origin', 'cf-connecting-ip': '198.51.100.7' });
  expect(last).toBe(429); expect(await ask('http://10.0.0.1/', { 'sec-fetch-site': 'same-origin', 'cf-connecting-ip': '198.51.100.8' })).toBe(502);
});
