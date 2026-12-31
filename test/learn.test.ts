import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import loops from '../src/learn/loops.json';
import { LESSONS, MAX_STARS, RANKS, starKey, slideSays, nextRank, rankOf, starsFor, lessonLooks, lessonSeconds, lessonWords, totalSeconds, type Picture } from '../src/learn/lessons';
import { PRODUCTS } from '../src/render/palettes';
import { stationById } from '../src/data/archive';

const dir = new URL('../public/learn/', import.meta.url).pathname;
const pics = LESSONS.flatMap((l) => [...l.steps.flatMap((s) => [s.pic, ...(s.tabs ?? []).map((t) => t.pic)])]).filter((p): p is Picture => !!p);
describe('tutorial', () => {
  // Their lesson comes later, once there is something to photograph. Any other product must be covered
  const LATER = ['HCA', 'HSWATH', 'RSWATH', 'RAIN'];
  it('covers every product, each shown in a picture', () => {
    const said = new Set(LESSONS.flatMap((l) => l.covers)), shown = new Set(pics.map((p) => p.view?.product));
    for (const p of PRODUCTS.filter((x) => !LATER.includes(x.id))) { expect(said.has(p.id), p.id).toBe(true); expect(shown.has(p.id), p.id).toBe(true); }
  });
  it('takes under 15 minutes to read, and under 30 with the questions', () => {
    if (process.env.LEARN_COUNT) console.log(LESSONS.map((l) => `${l.id} ${lessonWords(l)}w ${lessonLooks(l)}p ${Math.round(lessonSeconds(l))}s`).join('\n'), '\ntotal', LESSONS.reduce((n, l) => n + lessonWords(l), 0), LESSONS.reduce((n, l) => n + lessonLooks(l), 0), totalSeconds() / 60);
    expect(totalSeconds(LESSONS.map((l) => ({ ...l, checks: [] }))) / 60).toBeLessThan(15); expect(totalSeconds() / 60).toBeLessThan(30);
  });
  it('has every image, credited and used, small enough to load on the way', () => {
    const credits = readFileSync(`${dir}CREDITS.md`, 'utf8'), files = readdirSync(dir).filter((f) => f.endsWith('.webp')), used = new Set<string>(), size = (f: string) => statSync(dir + f).size;
    for (const p of pics) {
      const n = p.turn ?? (loops as Record<string, number[]>)[p.src]?.length ?? 1, mine = p.turn ? Array.from({ length: n }, (_, i) => `${p.src}-${i}.webp`) : [`${p.src}.webp`, ...Array.from({ length: n - 1 }, (_, i) => `${p.src}-${i + 1}.webp`)];
      for (const f of mine) { expect(existsSync(dir + f), f).toBe(true); used.add(f); }
      expect(mine.reduce((k, f) => k + size(f), 0), p.src).toBeLessThan(1.2e6);
      expect(credits, p.src).toContain(`\`${p.src}`); expect(p.alt.length).toBeGreaterThan(20); if (p.view) expect(stationById(p.view.station)).toBeTruthy(); else expect(p.credit).toBeTruthy();
    }
    for (const { shot } of LESSONS.flatMap((l) => l.checks)) if (shot) { const f = `${shot.src}.webp`; expect(existsSync(dir + f), f).toBe(true); expect(size(f), f).toBeLessThan(160000); expect(credits).toContain(`\`${f}\``); expect(shot.alt.length).toBeGreaterThan(20); used.add(f); }
    for (const f of files) expect(used.has(f), `${f} unused`).toBe(true);
  });
  it('has every photo with a file, alt text, credit, license and source', () => {
    const rows = readFileSync(`${dir}CREDITS.md`, 'utf8').split('\n'), photos = pics.filter((p) => !p.view); expect(photos.length).toBeGreaterThanOrEqual(9);
    for (const p of photos) {
      expect(existsSync(`${dir}${p.src}.webp`), p.src).toBe(true); expect(statSync(`${dir}${p.src}.webp`).size, p.src).toBeLessThan(160000); expect(p.alt.length, p.src).toBeGreaterThan(20); expect(p.credit, p.src).toMatch(/^Photo: /); expect(p.from, p.src).toMatch(/^https:\/\//);
      const row = rows.find((r) => r.startsWith(`| \`${p.src}.webp\``)) ?? ''; expect(row, p.src).toMatch(/Public domain|CC0|CC BY/); expect(row, p.src).toMatch(/https:\/\//);
      // A Creative Commons license has to be named beside the picture too
      const cc = /CC BY(-SA)? \d\.\d/.exec(row)?.[0]; if (cc) expect(p.credit, p.src).toContain(cc);
    }
  });
  it('links only to secure official pages at the end', () => {
    const links = LESSONS.flatMap((l) => l.steps).flatMap((s) => s.links ?? []); expect(links.length).toBeGreaterThan(5); expect(new Set(links.map(([h]) => h)).size).toBe(links.length);
    for (const [href, name, what] of links) { expect(new URL(href).protocol, name).toBe('https:'); expect(new URL(href).hostname, name).toMatch(/\.gov$/); expect(what.length, name).toBeGreaterThan(10); }
    // It is the last page of the last main lesson
    const core = LESSONS.filter((l) => !l.extra); expect(core[core.length - 1].steps.at(-1)!.links).toBeTruthy();
  });
  it('has times for each loop that end on the scan being explained', () => {
    for (const p of pics) { const t = (loops as Record<string, number[]>)[p.src]; if (!t || !p.view) continue; expect(t).toEqual([...t].sort((a, b) => a - b)); expect(Math.abs(p.view.until - t[t.length - 1]), p.src).toBeLessThan(6 * 60000); }
  });
  it('has at least three questions in every lesson, and new ones come after the first', () => {
    for (const l of LESSONS) if (l.id !== 'try' && l.id !== 'sky') expect(l.checks.length, l.id).toBeGreaterThanOrEqual(3);
    // Stars are saved by lesson and place, so these must stay first
    expect(Object.fromEntries(LESSONS.filter((l) => l.checks.length && l.id !== 'practice').map((l) => [l.id, l.checks[0].ask]))).toMatchObject({ how: 'Click the storm that radar sees highest up.', ref: 'Click the spot where large hail is most likely.', shape: 'Find the supercell.', vel: 'Click where the wind blows fastest toward the radar.', couplet: 'Click the couplet.', cc: 'Click the likely tornado debris.', column: 'Find a strong core that has not reached the ground yet.' });
  });
  it('asks only for things that are on the map', () => {
    for (const { ask, options, quiz: q } of LESSONS.flatMap((l) => l.checks)) {
      const near = (at: [number, number]) => Math.abs(at[0] - q.view.c[0]) < 3 && Math.abs(at[1] - q.view.c[1]) < 4;
      expect(stationById(q.view.station), ask).toBeTruthy(); expect(Number.isFinite(q.view.until), ask).toBe(true); if (q.split) expect(q.products, ask).toHaveLength(4);
      for (const p of [...q.answer, ...(q.near ?? []), ...(q.circles ?? []), ...(q.pin ? [q.pin] : [])]) expect(near(p.at as [number, number]), ask).toBe(true);
      const names = (q.circles ?? []).map((c) => c.label); if (options && names.length > 1) for (const n of names) expect(options.some((o) => o.text.endsWith(n!)), `${ask} ${n}`).toBe(true);
      if (options) for (const o of options) expect(o.say, o.text).toBeTruthy();
    }
  });
  it('judges a number set with the slider', () => {
    const all = LESSONS.flatMap((l) => l.checks).flatMap((c) => c.quiz.slide ?? []); expect(all.length).toBeGreaterThan(0);
    for (const s of all) {
      expect([slideSays(s, s.value).ok, slideSays(s, s.value - s.ok).ok, slideSays(s, s.value + s.ok).ok]).toEqual([true, true, true]); expect(slideSays(s, s.value - s.ok - 1)).toEqual({ ok: false, say: s.low }); expect(slideSays(s, s.value + s.ok + 1)).toEqual({ ok: false, say: s.high });
      expect(s.value - s.ok).toBeGreaterThan(s.from); expect(s.value + s.ok).toBeLessThan(s.to); expect(slideSays(s, s.start).ok).toBe(false);
    }
  });
  it('takes no star for pink that is not round', () => {
    const judge = LESSONS.find((l) => l.id === 'hail')!.checks[0].quiz.judge!, at = (max: number, z: number) => judge({ mi: 20, ft: 1000, rf: {}, v: { REF: { max, min: 0, mean: max }, ZDR: { max: z, min: z, mean: z } } });
    expect(at(66, 0)).toMatchObject({ ok: true }); expect(at(66, 3)).toMatchObject({ ok: false, free: true }); expect(at(58, 3).free).toBeFalsy(); expect(at(40, 0).free).toBeFalsy();
  });
  it('has an answer and a hint for every question', () => {
    for (const c of LESSONS.flatMap((l) => l.checks)) {
      expect(c.hint && c.right, c.ask).toBeTruthy(); expect(c.quiz.products).toContain(c.quiz.view.product);
      if (c.options) expect(c.options.filter((o) => o.ok)).toHaveLength(1); else if (!c.quiz.guess && !c.quiz.slide) { expect(c.quiz.answer.length || c.quiz.judge, c.ask).toBeTruthy(); expect(c.wrong).toBeTruthy(); }
    }
  });
  it('lets the main lessons alone reach every rank but the last', () => {
    const core = LESSONS.filter((l) => !l.extra).reduce((n, l) => n + l.checks.length * 3, 0); expect(RANKS[3][0]).toBeLessThan(core * 0.9); expect(RANKS[4][0]).toBeGreaterThan(core);
  });
  it('has an exam that lazy strategies cannot pass', () => {
    const l = LESSONS.find((x) => x.id === 'practice')!, km = (a: number[], b: number[]) => Math.hypot((a[0] - b[0]) * 111.2, (a[1] - b[1]) * 89), main = l.checks.find((c) => (c.quiz.near?.length ?? 0) > 3)!, hit = (p: number[]) => main.quiz.answer.some((a) => km(a.at, p) < a.km);
    expect(l.checks).toHaveLength(7);
    // Measured in the scan the question shows: the brightest echo, the highest Rotation, the biggest Rotation patch, the biggest hook
    for (const p of [[36.692, -94.403], [37.467, -93.186], [37.66, -93.77], [36.62, -94.43]]) { expect(hit(p)).toBe(false); expect(main.quiz.near!.some((n) => km(n.at, p) < n.km), String(p)).toBe(true); }
    expect(hit([36.37, -92.96])).toBe(true); for (const n of main.quiz.near!) if (n.label) expect(km(n.at, main.quiz.answer[0].at), n.label).toBeGreaterThan(n.km + main.quiz.answer[0].km);
    // Strong echo is not enough for hail, and the slider must not start on the right answer
    const hail = l.checks.find((c) => c.quiz.judge)!.quiz.judge!, v = (dbz: number, db: number) => hail({ mi: 60, ft: 5000, v: { REF: { max: dbz, min: 0, mean: 50 }, ZDR: { max: 5, min: -2, mean: db } } }).ok;
    expect([v(64, -0.4), v(64, 2.4), v(54, 0)]).toEqual([true, false, false]);
    const g = l.checks.find((c) => c.quiz.guess)!.quiz.guess!; expect(Math.abs(20 - g.min)).toBeGreaterThan(g.ok);
    expect(l.checks.map((_, i) => starKey(l, i))).not.toContain('practice0');
  });
  it('has an advanced exam that is extra, fair and measured', () => {
    const i = LESSONS.findIndex((x) => x.id === 'advanced'), l = LESSONS[i], km = (a: number[], b: number[]) => Math.hypot((a[0] - b[0]) * 111.2, (a[1] - b[1]) * 86);
    expect(LESSONS[i - 1].id).toBe('practice'); expect([l.extra, l.drill, LESSONS[i - 1].drill, l.checks.length]).toEqual([true, true, true, 7]); expect(l.id).toMatch(/^[a-z]+$/);
    // Every other question has its right answer in another place, and at least one right answer is that nobody can be sure
    const at = l.checks.flatMap((c) => (c.options ? [c.options.findIndex((o) => o.ok)] : [])); expect(new Set(at).size).toBeGreaterThan(1); expect(l.checks.filter((c) => c.options?.some((o) => o.ok && /not certain|not enough/i.test(o.text))).length).toBeGreaterThanOrEqual(2);
    // Measured in the scan of 01:39:43 UTC: the Rotation peak, the low Correlation, and the surveyed track at that minute. Then what must not count: the highest Rotation (noise), the hook, its symbol, the symbol nearest the tornado, specks near the radar
    const q = l.checks.find((c) => c.quiz.answer.length)!.quiz, hit = (p: number[]) => q.answer.some((a) => km(a.at, p) < a.km);
    for (const p of [[39.336, -95.847], [39.336, -95.853], [39.325, -95.853]]) expect(hit(p), String(p)).toBe(true);
    for (const p of [[39.453, -95.593], [38.8, -96.48], [38.85, -96.42], [39.3, -95.72], [38.895, -96.362], [38.864, -96.13], [39.16, -95.911]]) { expect(hit(p), String(p)).toBe(false); expect(q.near!.some((n) => km(n.at, p) < n.km), String(p)).toBe(true); }
    for (const n of q.near!) if (n.label) expect(km(n.at, q.answer[0].at), n.label).toBeGreaterThan(n.km + q.answer[0].km);
    // Heavy rain reached Dover between 30.5 and 36.6 minutes after the scan. Both count, and the slider does not start on an answer
    const g = l.checks.find((c) => c.quiz.guess)!.quiz.guess!; for (const m of [30.5, 36.6]) expect(Math.abs(m - g.min)).toBeLessThanOrEqual(g.ok); expect(Math.abs(20 - g.min)).toBeGreaterThan(g.ok);
    for (const c of l.checks) { expect(c.tips?.length, c.ask).toBeGreaterThan(0); if (c.options) for (const o of c.options) expect(o.say.split(/\s+/).length, o.text).toBeLessThan(80); }
  });
  it('gives stars and ranks', () => { expect([starsFor(0, false, false), starsFor(1, true, false), starsFor(9, true, false), starsFor(0, false, true)]).toEqual([3, 1, 1, 0]); expect(rankOf(0)).not.toBe(rankOf(MAX_STARS)); expect(nextRank(MAX_STARS)).toBeUndefined(); expect(MAX_STARS).toBe(3 * LESSONS.reduce((n, l) => n + l.checks.length, 0)); expect(RANKS.map(([n]) => n)).toEqual([...new Set(RANKS.map(([n]) => n))].sort((a, b) => a - b)); expect(RANKS[RANKS.length - 1][0]).toBeLessThanOrEqual(MAX_STARS); });
  it('writes in the house style', () => { expect(JSON.stringify(LESSONS)).not.toMatch(/—|–|\p{Extended_Pictographic}/u); });
});
