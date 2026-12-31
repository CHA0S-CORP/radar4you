// Regenerates tokens.json and bundle.css from the app's stylesheets, so the app and the design system cannot drift.
import { readFileSync, writeFileSync } from 'node:fs';
const src = (f) => readFileSync(new URL(`../src/styles/${f}`, import.meta.url), 'utf8'), out = (f, s) => writeFileSync(new URL(`project/${f}`, import.meta.url), s);
const v = Object.fromEntries([...src('tokens.css').matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
const use = {
  night: 'Deepest ground: wells, inputs, tab strip, water on the map.', land: 'Map land and empty plot areas.', panel: 'Every docked surface: top bar, rail, side panel, timeline.', raised: 'Controls at rest, hovered rows, notes that float over the map.', line: 'Hovered controls and quiet rules. Decorative only, never the sole edge of an input.', edge: 'Input borders, slider tracks, unselected beams. 3:1 on panel and night.',
  mist: 'Secondary text on night, land, panel and raised.', cloud: 'Primary text and icons.', ember: 'The one accent: what is selected, playing or tracked right now. Never a status.', 'ember-ink': 'Text and icons on ember.', hail: 'Things the person drew or measured (section, ruler, 3D box), temperature levels, focus rings, live edge.',
  tornado: 'Tornado warnings, extreme values.', severe: 'Severe thunderstorm warnings, elevated values.', flood: 'Flash flood warnings; always dashed on the map.', marine: 'Special marine warnings.', snow: 'Snow squall warnings.', watch: 'Watches.',
  'space-1': 'Between segments of one control.', 'space-2': 'Between neighbouring controls.', 'space-3': 'Panel gutter and control padding.', 'space-4': 'Between groups.', 'space-6': 'Dialog padding.',
  'radius-sm': 'Table chips, scan bars, product rows, slider thumbs.', 'radius-md': 'Buttons, inputs, notes, wells.', 'radius-lg': 'Popovers and dialogs only.', 'shadow-float': 'Anything over the map. Docked panels have none.',
};
const pick = (re) => Object.keys(v).filter((k) => re.test(k)).map((name) => ({ name, value: v[name], usage: use[name] }));
const style = (name, fontSize, lineHeight, fontWeight, sample, usage, family) => ({ name, fontSize, lineHeight, fontWeight, sample, usage, ...(family && { family }) });
out('tokens.json', JSON.stringify({ name: 'Radar4You', version: 1,
  color: { themes: [{ id: 'dark', name: 'Storm sky' }], tokens: Object.keys(v).filter((k) => v[k].startsWith('#')).map((name) => ({ name, value: v[name], usage: use[name] })) },
  type: { fonts: [], families: { ui: v['font-ui'], readout: v['font-readout'] }, groups: [
    { name: 'Readouts', family: 'readout', styles: [style('readout', '30px', 1, 600, '62.5', 'The value under the cursor, the current tilt.'), style('clock', '27px', 1, 600, '20:20', 'Scan time.'), style('station', '25px', 1, 700, 'KTLX', 'Radar identifier.')] },
    { name: 'Interface', family: 'ui', styles: [style('pane-title', '18px', 1.2, 600, 'Storm-relative', 'Product name over a map.'), style('panel-title', '17px', 1.2, 600, 'Warnings', 'Panel and dialog titles.'), style('row', '14.5px', 1.25, 500, 'Differential phase', 'Lists and product rows.'), style('body', '14px', 1.35, 500, 'Motion needs two scans.', 'Default text and tables.'), style('small', '12.5px', 1.2, 500, 'Particle type', 'Group names, table heads, keys.')] }] },
  spacing: { tokens: pick(/^space/) }, radius: { tokens: pick(/^radius/) }, shadow: { tokens: pick(/^shadow/) } }, null, 1));
out('components/bundle.css', `${src('components.css')}\n${src('warnings.css')}`);
