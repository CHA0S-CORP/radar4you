import { afterEach, beforeEach, expect, it, vi } from 'vitest';
/** Rain 30 km across moving east at 15 m/s, reaching a place 40 km east of the radar about 28 minutes after T. */
const world = vi.hoisted(() => ({ on: false, asked: [] as string[] }));
vi.mock('../src/engine/client', () => ({ engine: { grid: async (id: string, field: string) => {
  if (!world.on) return null; world.asked.push(`${id}|${field}`); if (field !== 'REF' && field !== 'MEHS') return null;
  const t = Date.UTC(2024, 4, 21, 20, 40) + (Number(id.slice(1)) || 0) * 60000, x0 = ((t - Date.UTC(2024, 4, 21, 20, 40)) / 1000) * 0.015, n = 360, gates = 230, data = new Uint8Array(n * gates);
  for (let i = 0; i < n; i++) for (let k = 0; k < gates; k++) { const a = ((i + 0.5) * Math.PI) / 180, d = Math.hypot(k * Math.sin(a) - x0, k * Math.cos(a)); data[i * gates + k] = d < 15 ? (field === 'REF' ? 66 + 2 * (50 - d) : 42) : 0; }
  return { field, n, el: 0.5, time: t, nyq: 30, lut: Float32Array.from({ length: 7200 }, (_, b) => (b / 20) % 360), site: { lat: 41.73, lon: -93.72, alt: 299 }, tilt: 0, pass: 0, passes: 1, gates, first: 0, spacing: 1, scale: field === 'REF' ? 2 : 1, offset: field === 'REF' ? 66 : 2, data };
}, probe: async () => [{ el: 0.5, h: 1, v: 20 }, { el: 1.5, h: 2, v: NaN }] }, national: {}, engineEvents: {} }));
vi.stubGlobal('history', { replaceState: () => {} });
/** No test here may reach the network. Storm reports get a made-up answer, and anything else is noted and fails the test. */
const strays: string[] = [];
vi.stubGlobal('fetch', async (url: string) => {
  if (!String(url).startsWith('https://mesonet.agron.iastate.edu/geojson/lsr.geojson?')) { strays.push(String(url)); return new Response('', { status: 404 }); }
  return Response.json({ features: [{ properties: { lat: 41.5, lon: -94.6, typetext: 'TORNADO', valid: '2024-05-21T20:30:00Z', city: 'Greenfield', remark: 'Seen by a spotter' } }] });
});
afterEach(() => { expect(strays.splice(0)).toEqual([]); });
const { useApp } = await import('../src/state');
const { useAround } = await import('../src/national');
const { call } = await import('../src/agent');
const { tools, valueAt } = await import('../src/agent/tools');
const { setShareLocation, useAgent } = await import('../src/agent/store');
const { path, passView } = await import('../src/agent/place');

const T = Date.UTC(2024, 4, 21, 20, 40), HOME: [number, number] = [41.23456, -94.34567];
const cell = (o: object) => ({ id: 'A', lat: 41, lon: -95, dbz: 60, dbzHt: 4, top: 14, vil: 50, vild: 3.5, mehs: 25.4, posh: 80, rot: 0, rotLat: 0, rotLon: 0, vrot: 0, debris: false, area: 100, u: 20, v: 0, ...o });
const warn = (o: object) => ({ id: 'W', kind: 'tornado', title: 'Tornado Warning', office: 'DMX', begins: T - 6e5, ends: T + 18e5, tags: [], text: '', emergency: false, rings: [[[-95, 41], [-94, 41], [-94, 42], [-95, 42], [-95, 41]]], ...o });
const run = (name: string, args: object = {}) => call(name, args) as Promise<any>;
beforeEach(() => {
  world.on = false; setShareLocation(false); useAround.setState({ lightning: 'ok' });
  useApp.setState({ station: 'KDMX', mode: 'archive', utc: false, until: T, index: 0, problem: null, learn: false, lesson: null, making: null, me: HOME, follow: true, gps: { acc: 5, heading: 90, speed: 20, t: T }, hazards: [warn({})] as never, hazardState: 'ok', hazardsAt: T, hazardGaps: [], flashes: [], places: [], sounding: null, markers: [{ at: HOME, name: 'Home' }],
    frames: [{ id: 'f', time: T, state: 'ready', full: true, got: 0, total: 0, rev: 1, info: { id: 'f', vcp: 212, time: T, end: T, partial: false, site: { lat: 41.73, lon: -93.72, alt: 299 }, tilts: [{ el: 0.5, passes: 1, times: [T], fields: ['REF'] }] }, cells: [cell({}), cell({ id: 'B', lat: 41.5, rot: 2, vrot: 40, rotLat: 41.5, rotLon: -95, debris: true })] }] as never });
});

it('never gives away the position unless it is shared', async () => {
  for (const t of tools.filter((x) => !x.drives)) { const r = JSON.stringify(await run(t.name)); expect(r, t.name).not.toMatch(/41\.23|94\.34|Home/); }
  for (const t of tools.filter((x) => 'near_me' in x.properties)) expect((await run(t.name, { near_me: true, ...(t.required?.includes('product') && { product: 'REF' }) })).error, t.name).toMatch(/not shared/);
  setShareLocation(true); expect((await run('get_situation')).person.lat).toBe(41.2346); expect((await run('assess_place', { near_me: true })).warnings.covering).toHaveLength(1);
});
it('never reports unknown warnings as none', async () => {
  for (const hazardState of ['loading', 'failed'] as const) {
    useApp.setState({ hazards: [], hazardState, hazardsAt: 0 });
    for (const [n, a, at] of [['get_situation', {}, (r: any) => r.warnings.status], ['get_warnings', {}, (r: any) => r.status], ['assess_place', { lat: 41.5, lon: -94.5 }, (r: any) => r.warnings.status], ['get_storm', { id: 'A' }, (r: any) => r.warnings.status]] as const) expect(at(await run(n, a)), n).toMatchObject({ known: false, state: hazardState, meaning: expect.stringContaining('NOT known') });
  }
  useApp.setState({ mode: 'live', hazardState: 'ok', hazardsAt: Date.now() - 6e5, now: Date.now() }); expect((await run('get_warnings')).status).toMatchObject({ known: false, state: 'stale' });
});
it('says which warnings cannot be matched to a place', async () => {
  useApp.setState({ hazards: [warn({}), warn({ id: 'X', kind: 'watch', title: 'Tornado Watch', rings: [], area: 'Adair' })] as never });
  const r = await run('assess_place', { lat: 41.5, lon: -94.5 }); expect(r.warnings.covering.map((h: any) => h.id)).toEqual(['W']); expect(r.warnings.notPlaced).toMatchObject([{ id: 'X', area: 'Adair' }]);
});
it('gives a storm path only as far as it can stand behind', () => {
  const p = path(cell({}) as never, 4, T); expect(p.points).toHaveLength(3); expect(p.points![2]).toMatchObject({ time: '2024-05-21T21:25:00Z', giveOrTakeKm: 17 });
  expect(path(cell({}) as never, 2, T)).toMatchObject({ points: null, reason: expect.stringContaining('2 scans') }); expect(path(cell({ u: undefined }) as never, 5, T).points).toBeNull(); expect(path(cell({ u: 1 }) as never, 5, T)).toMatchObject({ points: null, reason: expect.stringContaining('still') });
});
it('gives arrival as a range, and a reason when there is none', () => {
  const p = passView({ id: 'A', how: 'over', eta: [14, 20, 27], dist: 30, miss: 2 }, T); expect(p).toMatchObject({ inMinutes: 'in 10 to 30 min', earliest: '2024-05-21T20:54:00Z', latest: '2024-05-21T21:07:00Z' });
  expect(passView({ id: 'A', how: 'unsure', dist: 30, miss: 30 }, T)).toMatchObject({ outcome: 'not known', reason: expect.any(String) }); expect(passView({ id: 'A', how: 'miss', dist: 30, miss: 1 }, T).outcome).toContain('within 45 minutes');
});
/** A loop in the past, one scan every 6 minutes. */
const past = (cells: (i: number) => object[]) => { const old = useApp.getState().frames[0]; useApp.setState({ frames: [-18, -12, -6, 0].map((m, i) => ({ ...old, id: `f${m}`, time: T + m * 6e4, info: { ...old.info!, id: `f${m}`, time: T + m * 6e4, end: T + m * 6e4 + 3e4, tilts: [{ ...old.info!.tilts[0], times: [T + m * 6e4] }] }, cells: cells(i) })) as never, index: 3 }); };
it('times rain and storms from past scans, using the time on screen', async () => {
  world.on = true; past((i) => [cell({ lat: 41.73, lon: -93.72 + ((i - 3) * 5.4) / 83, u: 15, mehs: 40 })]);
  const r = await run('assess_place', { lat: 41.73, lon: -93.72 + 40 / 83 }); expect(r.outlook).toMatchObject({ known: true, asOf: '2024-05-21T20:40:30Z', newestLowScan: '2024-05-21T20:40:00Z', hail: { expected: true } });
  expect(['likely', 'possible']).toContain(r.outlook.rain.state); const [a, b] = [r.outlook.rain.earliest, r.outlook.rain.latest].map((x) => (Date.parse(x) - T) / 6e4); expect(a).toBeLessThan(28); expect(b).toBeGreaterThan(28); expect(b).toBeLessThan(55);
  expect(r.storms[0]).toMatchObject({ id: 'A', forPlace: { outcome: 'core expected to cross the place', inMinutes: expect.stringMatching(/^in \d+ to \d+ min$/) } });
});
it('never gives rotation an arrival time, and never says there is no hail or wind', async () => {
  world.on = true; past((i) => [cell({ lat: 41.73, lon: -93.72 + ((i - 3) * 5.4) / 83, u: 15, mehs: 5, rot: 2, vrot: 40, rotLat: 41.73, rotLon: -93.72 })]);
  const r = await run('assess_place', { lat: 41.73, lon: -93.72 + 30 / 83 }); expect(r.error).toBeUndefined(); expect(r.outlook.rotation.nearby).toHaveLength(1); expect(Object.keys(r.outlook.rotation.nearby[0]).sort()).toEqual(['direction', 'distance', 'possibleDebris', 'spinKt', 'storm']); expect(r.outlook.rotation.note).toContain('No arrival time');
  expect(r.outlook.hail).toMatchObject({ expected: false, note: expect.stringMatching(/19 mm.*Smaller hail is possible/) }); expect(r.outlook.wind).toMatchObject({ strong: null, reason: expect.stringContaining('Not measured') });
});
it('explains missing scans for the time asked about, not for alerts', async () => {
  const r = await run('assess_place', { lat: 41.5, lon: -94.5 }); expect(r.outlook).toMatchObject({ known: false, reason: expect.stringContaining('time on screen'), meaning: expect.stringContaining('Do not say it is clear') }); expect(JSON.stringify(r)).not.toMatch(/on hold|alerts/);
  expect((await run('assess_place', { lat: 30, lon: -85 })).outlook).toMatchObject({ known: false, reason: expect.stringContaining('too far') });
});
it('puts debris first and measures from the rotation', async () => {
  const r = await run('get_storms', { lat: 41.5, lon: -94.5 }); expect(r.storms.map((s: any) => s.id)).toEqual(['B', 'A']);
  expect(r.storms[0]).toMatchObject({ atScanTime: { direction: 'W', rotationDirection: 'W' }, forPlace: { outcome: 'not known', reason: expect.any(String) }, rotation: { spinKt: 78, possibleDebris: true }, motion: { toward: 'E', kt: 39, source: 'tracked' } });
  expect(r.storms[1]).toMatchObject({ rotation: null, hailIn: 1 });
});
it('says when lightning and coverage are not known', async () => {
  useAround.setState({ lightning: 'failed' }); expect(await run('get_lightning', { lat: 41, lon: -94 })).toMatchObject({ known: false });
  useAround.setState({ lightning: 'ok' }); expect(await run('get_lightning', { lat: 41, lon: -94 })).toMatchObject({ known: true, count: 0 }); useApp.setState({ until: 0, frames: [] }); expect(await run('get_lightning', { lat: 41, lon: -94 })).toMatchObject({ known: false });
  expect((await run('assess_place', { lat: 41, lon: -94 })).storms).toMatch(/Not known/);
});
it('leaves the view alone during the tutorial', async () => {
  useApp.setState({ learn: true }); const before = useApp.getState();
  for (const [n, a] of [['open_radar', { station: 'KTLX' }], ['set_view', { product: 'VELD' }], ['go_to_scan', { index: 0 }], ['get_cross_section', { from_lat: 41, from_lon: -95, to_lat: 41, to_lon: -94, product: 'REF', show: true }]] as const) expect((await run(n, a)).error, n).toMatch(/tutorial/);
  expect(useApp.getState()).toBe(before); expect((await run('get_storms')).found).toBe(2);
});
it('checks a whole call before it changes anything', async () => {
  const before = useApp.getState(); for (const a of [{ product: 'VELD', layers: { nope: true } }, { product: 'NOPE' }, { product: 'VELD', storm: 'Z' }, { panes: 3 }, { product: 'VELD', lat: 41 }]) expect((await run('set_view', a)).error).toBeTruthy();
  expect(useApp.getState()).toBe(before); expect((await run('set_view', { product: 'VELD', storm: 'b' })).view).toMatchObject({ product: 'VELD', selectedStorm: 'B' });
});
it('answers bad calls with a message and counts them', async () => {
  const n = useAgent.getState().calls; expect((await run('nope')).error).toContain('get_situation'); expect((await run('get_storm')).error).toContain('needs id'); expect((await run('get_storms', { url: 'x' })).error).toContain('does not take url'); expect((await run('open_radar', { station: 'KTLX', time: '2013-05-20T20:16' })).error).toContain('zone');
  expect(await call('get_storms', 'not json')).toHaveProperty('error'); expect(useAgent.getState()).toMatchObject({ calls: n + 5, last: { tool: 'get_storms', ok: false } });
});
it('hides placefile addresses, which can hold keys', async () => {
  useApp.setState({ places: [{ id: '1', name: 'https://x.test/?key=secret', url: 'https://x.test/?key=secret', on: true, error: 'x.test secret' }] }); expect(JSON.stringify(await run('get_placefiles'))).not.toMatch(/secret|x\.test/);
});
it('gives gaps as null and converts units', async () => {
  const r = await run('probe', { lat: 41.7, lon: -94, products: ['VELD'] }); expect(r.values[0]).toMatchObject({ units: 'kt', sign: expect.any(String) }); expect(r.values[0].tilts.map((t: any) => t.value)).toEqual([39, null]);
});
it('tells range folding from no data', () => {
  const g = { site: { lat: 40, lon: -95, alt: 0 }, el: 0.5, tilt: 0, first: 0, spacing: 1, gates: 100, n: 360, scale: 2, offset: 66, lut: new Float32Array(7200), data: new Uint8Array(36000) } as never as Parameters<typeof valueAt>[0]; g.data[11] = 1; g.data[22] = 166;
  expect(valueAt(g, 40.1, -95)).toBe('folded'); expect(valueAt(g, 40.2, -95)).toBe(50); expect(valueAt(g, 40.3, -95)).toBeNull(); expect(valueAt(g, 45, -95)).toBeNull();
});
it('uses the last whole scan while a live one is arriving, under its own time', async () => {
  const s = useApp.getState(), old = s.frames[0], late = (min: number) => ({ ...old, id: 'g', time: T + min * 6e4, cells: undefined, full: false, info: { ...old.info!, time: T + min * 6e4, end: T + min * 6e4, partial: true } });
  useApp.setState({ frames: [old, late(6)], index: 1 }); const r = await run('get_storms'); expect(r).toMatchObject({ found: 2, scan: { start: '2024-05-21T20:40:00Z', complete: true } }); expect((await run('get_situation')).storms).toMatchObject({ count: 2, scan: { start: '2024-05-21T20:40:00Z' } }); expect((await run('get_storm', { id: 'B' })).history).toHaveLength(1);
  useApp.setState({ frames: [old, late(16)], index: 1 }); expect((await run('get_storms')).error).toMatch(/whole scan/); expect((await run('assess_place', { lat: 41, lon: -94 })).storms).toMatch(/Not known/);
});
it('passes on storm reports, marked as written by others', async () => {
  expect(await run('get_reports', { lat: 41.5, lon: -94.5 })).toMatchObject({ found: 1, writtenByOthers: true, reports: [{ type: 'TORNADO', time: '2024-05-21T20:30:00Z', text: 'Greenfield. Seen by a spotter', distance: { km: 8.3 } }] });
});
it('says how times read on the screen', async () => {
  const offset = -new Date(T).getTimezoneOffset(); for (const [n, a] of [['get_situation', {}], ['assess_place', { lat: 41.5, lon: -94.5 }]] as const) { useApp.setState({ utc: false }); expect((await run(n, a)).screenTimes).toMatchObject({ utcOffsetMinutes: offset, scanStart: expect.stringContaining('May 2') }); useApp.setState({ utc: true }); expect((await run(n, a)).screenTimes).toMatchObject({ zone: 'UTC', utcOffsetMinutes: 0, scanStart: 'May 21, 2024, 20:40 UTC' }); }
});
it('times a storm and its path from when the beam saw it, not from the start of the scan', async () => {
  // Seen 4 minutes into each scan, except the first, which has no time of its own and falls back to the start of the scan
  past((i) => [cell({ t: i ? T + (i - 3) * 36e4 + 24e4 : undefined })]); const r = await run('get_storm', { id: 'A' });
  expect(r.history.map((h: any) => h.time)).toEqual(['2024-05-21T20:22:00Z', '2024-05-21T20:32:00Z', '2024-05-21T20:38:00Z', '2024-05-21T20:44:00Z']);
  expect(r.path.points.map((p: any) => p.time)).toEqual(['2024-05-21T20:59:00Z', '2024-05-21T21:14:00Z', '2024-05-21T21:29:00Z']); expect(r.scan.start).toBe('2024-05-21T20:40:00Z');
});
