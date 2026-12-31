import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LESSONS } from '../src/learn/lessons';
import { CLOSED, LINKS, STORMS, linked, photoOf, stormOf } from '../src/learn/storms';
import { StormBadge } from '../src/ui/StormPhoto';

const dir = 'public/learn/', credits = readFileSync(`${dir}CREDITS.md`, 'utf8'), photos = STORMS.flatMap((s) => (s.photo ? [s.photo] : []));
const views = LESSONS.flatMap((l) => [...l.steps.flatMap((s) => [s.pic, ...(s.tabs ?? []).map((t) => t.pic)]).flatMap((p) => (p?.view ? [{ name: p.src, view: p.view }] : [])), ...l.checks.map((c, i) => ({ name: `${l.id} question ${i + 1}`, view: c.quiz.view }))]);

describe('photos of the storms in the lessons', () => {
  it('knows the storm behind every scan', () => {
    // Bats are the one scan without a storm
    for (const v of views) if (v.name === 'bats-ref') expect(stormOf(v.view)).toBeUndefined(); else expect(stormOf(v.view), v.name).toBeTruthy();
    const used = new Set(views.map((v) => stormOf(v.view)?.id)); expect(STORMS.filter((s) => !used.has(s.id)).map((s) => s.id)).toEqual([]);
    expect(new Set(STORMS.map((s) => s.id)).size).toBe(STORMS.length); for (const s of STORMS) expect(Date.parse(s.to) - Date.parse(s.from), s.id).toBeGreaterThan(0);
  });
  it('gives each scan one storm only', () => { for (const { name, view: v } of views) expect(STORMS.filter((s) => s.radars.includes(v.station) && v.until >= Date.parse(s.from) && v.until <= Date.parse(s.to)).length, name).toBeLessThanOrEqual(1); });
  it('has words, credit and a source for each photo', () => {
    for (const p of photos) {
      expect(p.alt.length, p.src).toBeGreaterThan(25); for (const x of [p.says, p.where, p.by, p.license]) expect(x, p.src).toBeTruthy(); expect(p.from, p.src).toMatch(/^https:\/\//); expect(p.w * p.h, p.src).toBeGreaterThan(200000);
      expect(p.open ? /^(Public domain|CC0|CC BY(-SA)? \d)/.test(p.license) : /^(Copyright of the photographer, shown with credit$|CC BY-N)/.test(p.license), p.src).toBe(true); if (p.license.startsWith('CC')) expect(p.licenseUrl, p.src).toMatch(/^https:\/\/creativecommons\.org\//);
      const row = credits.split('\n').find((r) => r.startsWith('|') && r.includes(p.src) && r.includes(p.says)) ?? ''; for (const x of [p.by, p.license, p.from]) expect(row, p.src).toContain(x);
    }
  });
  it('stores only open photos, small ones, and nothing that is unused', () => {
    for (const p of photos) if (linked(p)) expect(p.src, 'signed or temporary address').not.toMatch(/[?#]/); else { expect(p.open, p.src).toBe(true); expect(existsSync(`${dir}${p.src}.webp`), p.src).toBe(true); expect(statSync(`${dir}${p.src}.webp`).size, p.src).toBeLessThan(153600); }
    expect(readdirSync(`${dir}storms`).sort()).toEqual(photos.filter((p) => p.src.startsWith('storms/')).map((p) => `${p.src.slice(7)}.webp`).sort());
    for (const k of Object.keys(LINKS)) expect(existsSync(`${dir}${k}.webp`), k).toBe(true);
  });
  it('lets the server load every linked photo, and no other host', () => {
    const hosts = [...new Set([...photos.filter(linked).map((p) => p.src), ...Object.values(LINKS)].map((u) => new URL(u).origin))].sort(), serve = readFileSync('server/policy.mjs', 'utf8');
    const allowed = /const photos = '([^']+)'/.exec(serve)![1].split(' ').sort(); expect(allowed).toEqual(hosts); expect(allowed.join()).not.toContain('*'); expect(serve).toContain("img-src 'self' data: blob: ${photos};");
  });
  it('can leave out the photos without an open license in one step', () => { expect(CLOSED).toBe(true); const shut = STORMS.filter((s) => s.photo && !s.photo.open); expect(shut.length).toBeGreaterThan(0); for (const s of shut) { expect(photoOf(s, false)).toBeUndefined(); expect(photoOf(s, true)).toBe(s.photo); } });
  it('links to pages over https, in the house style', () => {
    for (const s of STORMS) { expect(s.nws, s.id).toMatch(/^https:\/\/(www\.weather\.gov|www\.ncdc\.noaa\.gov|storymaps\.arcgis\.com)\//); if (s.wiki) expect(s.wiki, s.id).toMatch(/^https:\/\/en\.wikipedia\.org\/wiki\//); }
    expect(JSON.stringify(STORMS)).not.toMatch(/—|–|\p{Extended_Pictographic}/u);
  });
  it('says real photo only when there is one', () => {
    const of = (id: string) => { const s = STORMS.find((x) => x.id === id)!; return renderToStaticMarkup(<StormBadge view={{ station: s.radars[0], until: Date.parse(s.from) + 1 } as never} />); };
    expect(of('moore')).toContain('Real photo'); expect(of('denver')).toContain('About this storm'); expect(of('denver')).not.toContain('Real photo'); expect(of('moore')).not.toContain('<img'); expect(renderToStaticMarkup(<StormBadge view={views.find((v) => v.name === 'bats-ref')!.view} />)).toBe('');
  });
  it('keeps the badge away until a question is answered', () => {
    const quiz = readFileSync('src/ui/MapQuiz.tsx', 'utf8'), drill = readFileSync('src/ui/Drill.tsx', 'utf8');
    expect(quiz.split('<StormBadge')).toHaveLength(2); expect(quiz.slice(quiz.lastIndexOf('{!solved ?', quiz.indexOf('<StormBadge')), quiz.indexOf('<StormBadge'))).toContain(': <div className="lr-help">');
    expect(drill.split('<StormBadge')).toHaveLength(2); expect(drill).toMatch(/\{solved \? <>(?:(?!: <>).)*last && <StormBadge/);
  });
});
