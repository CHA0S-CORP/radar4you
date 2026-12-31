// Writes public/THIRD_PARTY_NOTICES.txt from the packages that end up in the build. Run after changing dependencies: npm run notices
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..'), json = (f) => JSON.parse(fs.readFileSync(f, 'utf8')), found = new Map();
function find(name, from) { for (let d = from; ; d = path.dirname(d)) { const p = path.join(d, 'node_modules', name); if (fs.existsSync(path.join(p, 'package.json'))) return p; if (d === root || d === path.dirname(d)) return null; } }
function walk(names, from) {
  for (const n of names) {
    const dir = find(n, from); if (!dir || n.startsWith('@types/')) continue;
    const p = json(path.join(dir, 'package.json')), id = `${p.name} ${p.version}`; if (found.has(id)) continue;
    const text = fs.readdirSync(dir).filter((f) => /^(licen[sc]e|notice|copying)/i.test(f)).map((f) => fs.readFileSync(path.join(dir, f), 'utf8').trim()).join('\n\n');
    found.set(id, `${id}\nLicense: ${/^SEE/.test(p.license ?? '') ? 'see below' : p.license ?? 'see below'}\n\n${text || `(The package has no license file.)`}`);
    walk(Object.keys(p.dependencies ?? {}), dir);
  }
}
walk(Object.keys(json(path.join(root, 'package.json')).dependencies), root);
const pyfive = `pyfive (jsfive is based on it)\nLicense: BSD-3-Clause\n\n${fs.readFileSync(path.join(root, 'scripts/pyfive-license.txt'), 'utf8').trim()}`;
const line = '\n\n' + '-'.repeat(78) + '\n\n';
fs.writeFileSync(path.join(root, 'public/THIRD_PARTY_NOTICES.txt'), `Radar4You includes the software below. Sources of the tutorial pictures are in learn/CREDITS.md.${line}${[...found.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, t]) => t).concat(pyfive).join(line)}\n`);
console.log(`${found.size + 1} notices; without a license file: ${[...found].filter(([, t]) => t.includes('no license file')).map(([k]) => k).join(', ') || 'none'}`);
