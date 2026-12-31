// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
process.env.TZ = 'America/Chicago';
import { between, day, fromField, full, hm, setUtc, toField, when, zone } from '../src/time';
import { clock } from '../src/alerts/words';
const SUMMER = Date.UTC(2013, 4, 21, 1, 5), WINTER = Date.UTC(2026, 11, 30, 20, 54);
afterEach(() => { setUtc(false); vi.unstubAllGlobals(); });
it('writes local time by default, with the zone of that season', () => {
  expect(when(SUMMER)).toMatch(/^8:05\sPM CDT$/); expect(when(WINTER)).toMatch(/^2:54\sPM CST$/); expect(day(SUMMER)).toBe('May 20, 2013'); expect(clock(WINTER)).toMatch(/^2:54\sPM$/);
  expect(between(WINTER, WINTER + 360000)).toMatch(/^2:54\sPM to 3:00\sPM CST$/); expect(between(WINTER, WINTER)).toBe(when(WINTER));
});
it('writes UTC when asked, day included', () => {
  setUtc(true); expect(when(SUMMER)).toBe('01:05 UTC'); expect(zone(WINTER)).toBe('UTC'); expect(day(SUMMER)).toBe('May 21, 2013'); expect(full(SUMMER)).toBe('May 21, 2013, 01:05 UTC'); expect(clock(WINTER)).toBe('20:54 UTC');
});
it('goes to a date field and back without moving, in both', () => {
  for (const utc of [false, true]) { setUtc(utc); for (const t of [SUMMER, WINTER]) expect(fromField(toField(t))).toBe(t); } setUtc(false); expect(toField(SUMMER)).toBe('2013-05-20T20:05');
});
it('says nothing odd for a time that is not one', () => { expect(hm(NaN)).toBe(''); expect(zone(NaN)).toBe('UTC'); });
it('asks the browser for each minute once, and again when the zone of the computer changes', () => {
  const ask = vi.spyOn(Date.prototype, 'toLocaleTimeString'), t = Date.UTC(2020, 2, 3, 4, 5); const a = when(t); expect(when(t + 59999)).toBe(a); expect(ask).toHaveBeenCalledTimes(2); expect(when(t + 60000)).not.toBe(a);
  const was = process.env.TZ; process.env.TZ = 'America/Denver'; expect(when(t)).toMatch(/^9:05\sPM MST$/); process.env.TZ = was; expect(when(t)).toBe(a); ask.mockRestore();
});
