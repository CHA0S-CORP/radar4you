/** How times are written. Local to the browser unless UTC is asked for. The address, file names and requests always use UTC. */
let utc = false;
export const setUtc = (on: boolean) => { utc = on; };
const p2 = (n: number) => String(n).padStart(2, '0'), iso = (t: number) => new Date(t).toISOString(), valid = (t: number) => Number.isFinite(new Date(t).getTime());
/** The clock alone, "3:46 PM" or "20:46". For places where the zone is already said. */
export const hm = (t: number) => (!valid(t) ? '' : utc ? iso(t).slice(11, 16) : new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }));
/** The zone in force at that moment, so summer and winter are right: "CDT", or "UTC". */
export const zone = (t: number) => (utc || !valid(t) ? 'UTC' : new Date(t).toLocaleTimeString('en-US', { timeZoneName: 'short' }).replace(/^.*[\d:]+(\s?[AP]M)?\s/, ''));
export const when = (t: number) => `${hm(t)} ${zone(t)}`;
export const day = (t: number) => new Date(t).toLocaleDateString('en-US', { ...(utc && { timeZone: 'UTC' }), month: 'short', day: 'numeric', year: 'numeric' });
/** Day and time, for something that may not be from today: "Dec 30, 3:46 PM CST". */
export const dated = (t: number) => `${new Date(t).toLocaleDateString('en-US', { ...(utc && { timeZone: 'UTC' }), month: 'short', day: 'numeric' })}, ${when(t)}`;
/** From one time to another, naming the zone once. */
export const between = (a: number, b: number) => (hm(a) === hm(b) ? when(a) : `${hm(a)} to ${when(b)}`);
/** For and from a date and time field, which knows no zone. */
export const toField = (t: number) => { if (utc) return iso(t).slice(0, 16); const d = new Date(t); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}`; };
export const fromField = (s: string) => Date.parse(utc ? `${s}Z` : s);
/** Day, year and time, for moments that can be long ago. */
export const full = (t: number) => `${day(t)}, ${when(t)}`;
