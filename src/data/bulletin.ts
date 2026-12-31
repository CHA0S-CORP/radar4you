/**
 * Turns the text of a National Weather Service bulletin into labelled pieces for the screen.
 * Every word outside the machine header is kept, in order, in some block: only line breaks, letter case, "..." and the way
 * times are written change. Text that fits no known layout comes back as plain paragraphs.
 */
export type BlockKind = 'headline' | 'alert' | 'intro' | 'what' | 'where' | 'when' | 'impact' | 'hazard' | 'source' | 'now' | 'soon' | 'places' | 'text';
export interface Block {
  kind: BlockKind; /** The bulletin's own lead-in, such as "Recent activity". */ label: string; text: string;
  /** The same text as separate items, when it is a list. */ items?: string[]; /** Arrival times, when every item has one. */ times?: { place: string; time: string }[];
}
export interface Bulletin { blocks: Block[]; /** Instructions for people in the way. */ actions: string[]; /** Follow-up lines sent with the instructions, such as when the next statement comes. */ notes: string[]; office?: string; issued?: string; spanish: boolean }

/* ---------- letter case ---------- */
/** Ordinary words in bulletins. In all-caps text, a word that is not here is taken as a name and capitalized. */
const COMMON = new Set(`abandon able about above absolutely access accumulate accumulations across action actions activation addition additional address adjacent advice advisory affect affected affecting affects afloat after afternoon again against ahead air airborne alert all allow allowed allows along already also alter although amounts an and another anticipated any anyone apple approaches are area areas arms around as asthma astronomical at attempt automated available avalanche average avoid aware away back backcountry ball ballpark ballparks bank banks barricades baseball basement basements be beaches beam because become becomes becoming been before begin begins being below best between bike blankets blow blowing blown boat boaters boats branches break breaking breaks bridges briefly bring broadcast broadcasters building built bulletin burn burned but by call calling calm campers campground campgrounds can canceled cancelled cannot capable capsize car cars case catastrophic caught cause caused caution cautious cellar centers central chains chance change changing channels children cities city clear closed closely closures clothing cloud clouds coastal cold colder combination combine combined come commute commutes compares complete concerns conditions confirmed consider consist continue continued continues corrected correction corridor could counties county course cover coverage covered craft create creeks crest crew cross crossed crossing crossings crosswinds crouch culvert current currently currents damage damaged damaging danger dangerous dangers day days deadly deaths debris decline deeper delaying dense department depth designated destination destroyed destruction destructive detailed deteriorating develop developed developing developments diameter did difficult dime diminish diminishing direction directly discouraged disease distance ditch do does don't doors down downstream drainage drainages drains drive drivers driving drizzle drop dropping drops drown drowning dry due dune during dust each early easily east eastern effect effective egg eight elevated elevation elevations embedded emergency encountering encroach end ended ending enforcement enhance entire entrances equipment equipped erosion escape especially evacuation even evening event every everyone except excess excessive exercise exhaust exist exited exiting expanded expected experience expire expired exposed extended extending extensive extra extreme extremely face facing fall fallen falling far fast fatal fatalities favored feet few find fire first fitted five flags flash flashlight flee fleeing float flood flooded flooding floods floor floors flow flowing flows fog following follows food foot foothills for force forecast forecasts formation four free freezing from front frost funnel further gage gale gauge gauges generate get glaze go golf golfball gradually grapefruit greater groins ground gust gusting gusts gusty had hail half harbor harder harm has have hazardous he headlights heads health heart heavier heaviest heavy heed height helmet help hen here hide high higher highest highly highways historic holiday home homes hour hourly hours how however ice icy if immediate immediately imminent impact impacted impacts impassable impossible in inch inches include includes including increase increased increasing independent indicate indicated indicates information infrastructure injured injuries injury instances interests interior internet into inundate inundated is isolated issued it items its jackets jagged jetties just keep killed killer kills kit knock knot knots kt lakes land lands large larger last lasting late later latest law layers lead least leave left less level levels life lifeguard lifeguards light lightning likely limbs limits line lines listening little lives living loaded local localized locally located locations long longer loose lose losing lot lots low lower lowered lowest lung lying mainly major make maker making malls management mandatory many marble mariners marker materials mattress maximum may me means media merging meteorologist meteorologists mhx mid midnight might mile miles minor minute minutes mix mobile moderate monitor more morning most mostly motorists mountain move moved movement moves moving mph mud mudslides multiple must my navigating near nearly necessary needed neighborhoods next nickel night nine nm no noon north northeast northeasterly northeastern northern northwest northwestern not notice now numerous objects observed obtained occur occurring occurs ocean of off official officials often on one ongoing online only onset onshore onto open operating or order other others our out outages outdoor outdoors outlets outside over overnight overpass overpasses overturn parallel parish parishes parking part particularly particulate parts pass passed passes passing past paths patrol pea peak peaking peaks penny people per period periods persons pets phi phone physical piers plans plants plenty police poor port portion portions pose poses possible potential power powerful precipitation predictions predominant prepare prepared previous previously primary prior produce producing profile prolonged prompted prone proper properly properties property protect protection public quality quarter quickly radar radio rain rainfall rains ramp range rapidly rate rates reach reached recent recently recognize recommended record reduce reduced referenced reflect region reissued remain remaining remains replaced report reported reporting reports represent request requested required requires residents restricted result resulting return right rip rise rises rising risk riverbanks rivers road roads roadway roadways rock rocks rockslides roofs room rotating rotation rough runoff rural safe safely safety sandbar scar scattered schools sea seas second secondary seconds sections secure see seek sensitive series services seven several severe she shelter sheriff shift shifted shopping shore shorelines shortly should shower showers side sidewalks siding significant significantly signs situation six size sized skies slick slides slippery slopes slow slowly small smaller snow snowfall so softball some south southeast southeastern southern southwest southwestern speed speeds spots spotter spotters spray spread squall stadiums stage state statement stationary stay steady steep steps still stop storm storms stranded stream streams street streets strike strong strongest structural structure structures sturdy subject subside subsiding such sudden suddenly suffer summits sunrise sunset supercell supercells sure surface surfaces surge surroundings sweep swell swift swim swimmers swimming system take taking television temperatures ten tender tennis terrain than that the their them themselves then there thereafter therefore these they third this those threat threatened threatening three through thunderstorm thunderstorms thus tidal tide tides time times tire to today toll tomorrow tonight top tornadic tornado tornadoes totals toward towards tracking trailers trained transition transitions trapped travel traveling tree trees trigger try tuned turned turning two uncertainty uncovered under underground underpasses unknown unless unlikely unsecured unsurvivable until untreated up updates upon upstream urban urged us use valleys variable vault vegetation vehicle vehicles very vessel vessels vicinity visibilities visibility visit vulnerable waiting walk walking walkways warned warning warnings was wash watch watches water waters watershed waterspouts waterways wave waver waves way we weakened wearing weather website week weeks weight well were west western wet wfo what when where which while whiteout who why widespread will wind windows winds windwave winter with within without worst would wsdot www yell yesterday you your yours yourself zero zone`.split(/\s+/));
/** These belong to a name when they stand next to one: Cleveland County, Stanley Draper Lake. */
const PLACE = new Set('county counties parish parishes city lake river creek springs beach park valley hills mountains island islands bay heights falls canyon village town fort port point national state highway interstate'.split(' '));
const UPPER = new Set('am pm nws noaa est edt cst cdt mst mdt pst pdt akst akdt hst sst chst ast adt utc gmt us usa ef nm rv tv ii iii iv'.split(' ')), UNITS = new Set('mph kt kts'.split(' '));
/** State codes that are not also words, so "Norman OK" keeps its capitals and "in" does not get them. */
const STATES = new Set('al ak az ar ca ct dc fl ga ia id il ks ky la ma md mi mn mo ms mt nc nd ne nh nj nm nv ny oh ok pa pr ri sc sd tn tx ut va vt wa wi wv wy'.split(' '));
const cap = (w: string) => w.replace(/[a-z]/, (c) => c.toUpperCase());
export const isCaps = (s: string) => { const a = s.replace(/[^A-Za-z]/g, ''); return a.length > 3 && a.replace(/[a-z]/g, '').length / a.length > 0.85; };
const URL_LIKE = /\b(?:https?:\/\/|www\.)[^\s<>"]+/gi;
/** All-caps text in ordinary letter case. `names` capitalizes every word, for lists of places. */
export function uncap(s: string, names = false): string {
  if (!isCaps(s)) return s;
  const urls = [...s.matchAll(URL_LIKE)].map((m) => [m.index, m.index + m[0].length]), ws = [...s.toLowerCase().matchAll(/[a-zà-ü]+(?:['’][a-zà-ü]+)*/g)].map((m) => ({ w: m[0], i: m.index, name: false, url: urls.some(([a, b]) => m.index >= a && m.index < b) }));
  for (const x of ws) x.name = !COMMON.has(x.w) && !PLACE.has(x.w) && !UPPER.has(x.w) && !UNITS.has(x.w) && x.w.length > 1;
  const beside = (a: number, b: number) => ws[a] && ws[b] && ws[a].name && PLACE.has(ws[b].w) && /^[ -]+$/.test(s.slice(Math.min(ws[a].i + ws[a].w.length, ws[b].i + ws[b].w.length), Math.max(ws[a].i, ws[b].i)));
  for (let k = 1; k < ws.length; k++) if (beside(k - 1, k)) ws[k].name = true;
  for (let k = ws.length - 2; k >= 0; k--) if (beside(k + 1, k)) ws[k].name = true;
  let out = s.toLowerCase();
  ws.forEach((x, k) => {
    const before = s.slice(0, x.i), prev = ws[k - 1], glued = /\d$/.test(before), state = STATES.has(x.w) && prev?.name && /^[ ,]+$/.test(s.slice(prev.i + prev.w.length, x.i)); let w = x.w;
    if (x.url || glued) return;
    if (UPPER.has(w) || state) w = w.toUpperCase();
    else if (UNITS.has(w)) return;
    else if (names ? !k || !/^(?:of|and|the|in|at|to|near)$/.test(w) : x.name || !k || /[.!?]["')]?\s+$/.test(before.replace(/\.{2,}\s*$/, ' ').replace(/\b(?:ST|FT|MT|PT)\.\s+$/, ' '))) w = cap(w);
    out = out.slice(0, x.i) + w + out.slice(x.i + w.length);
  });
  return out.replace(/\bmay (?=\d)/g, 'May ').replace(/national weather service/gi, 'National Weather Service').replace(/air force base/gi, 'Air Force Base');
}
/** 100 PM is written 1:00 pm. */
export const clocks = (s: string) => s.replace(/(?<![\d:.$])(1[0-2]|0?[1-9])(?::?([0-5]\d))?\s?([AP])M\b/gi, (_, h: string, m: string | undefined, a: string) => `${h}${m ? `:${m}` : ''} ${a.toLowerCase()}m`);
/** Bulletins use "..." as a comma. Before a new sentence it stays a pause. */
const dots = (s: string, caps: boolean) => s.replace(/^[\s.]+(?=[^\s.\d])/, '').replace(/\s*\.{3,}\s*$/, '').replace(/\s*\.{3,}\s*(?=(.))/g, (_, next: string) => (caps || /[a-z\d]/.test(next) ? ', ' : '… '));
/** One line, with words split over a line end put back together. */
const flat = (s: string) => s.replace(/(\w-)[ \t]*\n[ \t]*(?=\w)/g, '$1').replace(/\s+/g, ' ').trim();
let keep = false; // Spanish text keeps its own letter case, since the word list is English
const prose = (s: string) => { const f = flat(s), caps = isCaps(f) && !keep; return clocks(dots(caps ? uncap(f) : f, caps)); };
const title = (s: string) => (keep ? s : uncap(s, true)).replace(/^[\s.,]+|[\s,]+$/g, '');

/* ---------- lists ---------- */
const SHORT = /\b(?:St|Ste|Ft|Mt|Pt|Dr|Jr|Sr)$/i;
/** Where the first sentence stops, not counting the dot in "St. Louis". */
function sentenceEnd(s: string): number { for (const m of s.matchAll(/\.(?=\s+\S)/g)) if (s[m.index - 1] !== '.' && !SHORT.test(s.slice(0, m.index))) return m.index + 1; return s.length; }
/** Splits a list of places, or gives nothing when the words read as a sentence. */
export function placeList(s: string): string[] | undefined {
  const caps = isCaps(s), t = s.replace(/[.\s]+$/, ''), parts = t.split(/\s*(?:,|;|\.{3,})\s*/).filter(Boolean), last = parts.pop(); if (!last) return;
  const end = last.replace(/^and\s+/i, ''), two = end.split(/\s+and\s+/i), out = [...parts, ...(two.length === 2 ? two : [end])];
  if (out.length < 2 ? out[0].split(' ').length > 4 || /^(?:mainly|mostly|rural|open|primarily|portions|parts)\b/i.test(out[0]) : out.some((x) => x.length > 44 || /^(?:mainly|mostly|primarily|including|portions|parts)\b/i.test(x))) return;
  return out.map((x) => (caps ? title(x) : x));
}
/** Splits the area lines, which each end in "...". */
function areaList(s: string): string[] | undefined {
  const f = flat(s).replace(/\b(in|of|including|for|near|and)\.{3}\s*/gi, '$1 ').replace(/[.\s]+$/, ''), out = f.split(/\s*\.{3,}\s*/).filter(Boolean);
  return out.some((x) => x.length > 110) ? undefined : out.map((x) => prose(x));
}
function arrivals(s: string): Block['times'] {
  const out: { place: string; time: string }[] = [], f = flat(s); let used = 0;
  for (const m of f.matchAll(/\s*(.+?) (?:around|by|at|near) (\d{1,2}:?\d\d [AP]M(?: [A-Z]{3,4})?)[.,]*/gi)) { out.push({ place: isCaps(m[1]) ? title(m[1]) : m[1], time: clocks(m[2]) }); used += m[0].length; }
  return out.length && used >= f.length - 1 && out.every((x) => x.place.length < 80) ? out : undefined;
}

/* ---------- layout ---------- */
const LABELS: Record<string, BlockKind> = { WHAT: 'what', QUE: 'what', WHERE: 'where', DONDE: 'where', WHEN: 'when', CUANDO: 'when', IMPACT: 'impact', IMPACTS: 'impact', IMPACTO: 'impact', IMPACTOS: 'impact', HAZARD: 'hazard', PELIGRO: 'hazard', SOURCE: 'source', FUENTE: 'source' };
const DETAILS = /^(?:ADDITIONAL DETAILS|DETALLES ADICIONALES)$/, bare = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim();
const DANGER = /TORNADO EMERGENCY|FLASH FLOOD EMERGENCY|PARTICULARLY DANGEROUS SITUATION/i, OVER = /\b(?:cancel|expired|no longer|downgraded|allowed)/i;
const LOCATIONS = /^((?:(?:some|other|additional|these|the|specific|this includes the following|this includes the)\s+)*(?:locations?|cities|communities|towns)\b(?:[^.:]*?\binclude[sd]?| of| are))\s*(?:\.{3}|:)?\s*([\s\S]+)$/i;
const make = (kind: BlockKind, label: string, raw: string): Block => ({ kind, label: isCaps(label) || /^[A-Z]{3}$/.test(label) ? prose(label) : flat(label), text: prose(raw), ...(kind === 'where' && { items: areaList(raw) }) });
function read(p: string, out: Block[]): void {
  const f = flat(p); if (!f) return;
  const named = /^([^\s.][^.\n:]{1,38})\.{3}\s*([\s\S]*)$/.exec(p.trim()), key = named && named[1] === named[1].toUpperCase() ? bare(named[1]) : '';
  if (key && DETAILS.test(key)) { for (const q of named![2].split(/(?:^|\n)[ \t]*- +/)) read(q, out); return; }
  if (key && LABELS[key]) { out.push(make(LABELS[key], named![1], named![2])); return; }
  if (f.length < 320 && DANGER.test(f) && !OVER.test(f)) { out.push(make('alert', '', p)); return; }
  if (/^\.{3}\s*\S/.test(f)) { out.push(make('headline', '', p)); return; }
  if (/^until\b/i.test(f) && f.length < 120) { out.push(make('when', '', p)); return; }
  if (/^the national weather service in .{2,60} has \w+ an?$|^the national weather service in .{2,60} has \w+ the$/i.test(f)) { out.push(make('intro', '', p)); return; }
  const area = /^([A-Z][\w ]{3,50}(?:Warning|Advisory|Watch|Statement)) for\s*\.{3}\s*([\s\S]+)$/i.exec(p.trim()); if (area) { out.push(make('where', `${area[1]} for`, area[2])); return; }
  const soon = /^((?:the|this|these|a) [^.]{3,70} (?:will|is expected to|are expected to) be near)\s*(?:\.{3}|:)\s*([\s\S]+)$/i.exec(p.trim()); if (soon) { out.push({ ...make('soon', soon[1], soon[2]), times: arrivals(soon[2]) }); return; }
  const list = LOCATIONS.exec(p.trim());
  if (list) { const body = flat(list[2]), n = sentenceEnd(body), items = placeList(body.slice(0, n)); out.push({ ...make('places', list[1], body.slice(0, n)), items }); read(body.slice(n), out); return; }
  // Watches list their counties in columns, under a line such as "In southeast Georgia"
  const columns = p.trim().split('\n').some((l) => /\S {3,}\S/.test(l.trim())), above = out.at(-1);
  if (!/[.:]/.test(p.replace(/\bST\./gi, '')) && isCaps(f) && (columns || f.length < 40) && !/^in\b/i.test(f) && above?.kind === 'text' && !above.label && /^in\b/i.test(above.text) && above.text.length < 60) { out.pop(); out.push({ kind: 'places', label: above.text, text: title(f), items: p.trim().split(/ {3,}|\n/).map((x) => title(x.trim())).filter(Boolean) }); return; }
  if (/^at \d{1,2}:?\d\d ?[ap]m\b/i.test(f)) { out.push(make('now', '', p)); return; }
  const lead = /^((?!The |This |These |At |In |For )[A-Z][a-z]+(?: [A-Za-z][a-z]+){0,2})(?:\.{3}|: )\s*(?=[A-Z\d])([\s\S]+)$/.exec(p.trim()), alone = key && named![2] && named![1].split(' ').length < 4 && !/^(?:IN|THE|AT|THIS|FOR|A)\b/.test(key) ? named : null, hit = lead ?? alone;
  out.push(hit ? make('text', hit[1], hit[2]) : make('text', '', p));
}
/** Lines written for machines: product codes, county codes, event codes, coordinates. */
const MACHINE = /^[ \t]*(?:[A-Z]{3}[A-Z\d]{3}|\d{3}|[A-Z]{4}\d{2} [A-Z]{4} \d{6}.*|\/[OTEX]\.[A-Z]{3}\..*\/|\/\w{5}\.\w\.\w\w\..*\/|(?:[A-Z]{2}[CZ]\d{3}[->]|\d{3}-)[\dA-Z>-]*-|\d{3}-\d{6}-)[ \t]*$/;
const STAMP = /^[ \t]*(\d{3,4} [AP]M [A-Z]{3,4} \w{3,9} \w{3,9} \d{1,2} \d{4})\b.*$/gim;
const FOLLOW_UP = /^(?:the next (?:statement|update|river|warning)|additional information (?:is|can)|for (?:more|additional) information|more information|please (?:send|report)|to report|a \w[\w ]{2,40} (?:means|is issued))/i;
export function parseBulletin(raw: string, instruction = ''): Bulletin {
  let text = raw.replace(/\r/g, '').split(/^[ \t]*(?:&&|\$\$).*$/m)[0].replace(/^[ \t]*LAT\.\.\.LON[\s\S]*$/m, '');
  keep = (text.match(/\b(?:hasta|las|los|para|una|por|lluvias?|inundaci\w*|aviso)\b/gi) ?? []).length > 3 && !/\bthe\b/i.test(text); const spanish = keep;
  const stamps = [...text.matchAll(STAMP)], last = stamps.at(-1), office = /^[ \t]*NATIONAL WEATHER SERVICE (?!IN\b|HAS\b)([^\n.]{2,50}?)[ \t]*$/im.exec(text)?.[1];
  if (last) text = text.slice(last.index + last[0].length);
  text = text.split('\n').filter((l) => !MACHINE.test(l)).join('\n');
  const [body, after = ''] = text.split(/^[ \t]*PRECAUTIONARY\/PREPAREDNESS ACTIONS\b[. \t]*/im), blocks: Block[] = [];
  for (const p of body.split(/\n[ \t]*\n|\n(?=[ \t]*\* )|\n(?=[ \t]*(?:HAZARD|SOURCE|IMPACTS?)\.\.\.)/)) read(p.replace(/^[ \t]*\* */, ''), blocks);
  const steps = `${after}\n\n${instruction.replace(/\r/g, '')}`.split(/\n[ \t]*\n/).map(prose).filter(Boolean), out: Bulletin = { blocks, actions: steps.filter((s) => !FOLLOW_UP.test(s)), notes: steps.filter((s) => FOLLOW_UP.test(s)), office: office && (isCaps(office) ? title(office) : office), issued: last && clocks(prose(last[1])), spanish };
  keep = false; return out;
}

/* ---------- links ---------- */
export type Piece = string | { href: string; text: string };
/** Web addresses become links only over https. A government address sent as http is asked for over https. */
export function linked(s: string): Piece[] {
  const out: Piece[] = []; let from = 0;
  for (const m of s.matchAll(/\b(?:https?:\/\/|www\.)[^\s<>"]+|\b(?:[\w-]+\.)*(?:weather|noaa)\.gov(?:\/[^\s<>"]*)?/gi)) {
    const text = m[0].replace(/[.,;:!?)\]'’…]+$/, ''); let u: URL; try { u = new URL(/^https?:/i.test(text) ? text : `https://${text}`); } catch { continue; }
    if (u.protocol === 'http:' && /\.(?:gov|mil)$/i.test(u.hostname)) u.protocol = 'https:';
    if (u.protocol !== 'https:' || u.username || !u.hostname.includes('.') || s[m.index - 1] === '@') continue;
    if (m.index > from) out.push(s.slice(from, m.index)); out.push({ href: u.href, text: text.replace(/^https?:\/\/(?:www\.)?/i, '') }); from = m.index + text.length;
  }
  if (from < s.length) out.push(s.slice(from)); return out;
}
