// Set the tool's name everywhere it is shown:
//   node tools/set_name.mjs "<name, shown as is>" "<one plain English line under it>"
// e.g. node tools/set_name.mjs "刮刮乐 · OpenReview" "Scratch card for OpenReview"
// Changes extension/core/strings.js (ORSC.NAME), extension/manifest.json (name, default_title) and the settings page.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [main, sub] = process.argv.slice(2);
if (!main || !sub) { console.error('usage: node tools/set_name.mjs "<name>" "<English line>"'); process.exit(1); }
const q = (s) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
const h = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

const sp = path.join(ROOT, 'extension/core/strings.js');
const s = fs.readFileSync(sp, 'utf8');
const line = /ORSC\.NAME = \{[^}]*\}; \/\/ @name/;
if (!line.test(s)) { console.error('could not find the ORSC.NAME line in strings.js'); process.exit(1); }
fs.writeFileSync(sp, s.replace(line, `ORSC.NAME = { main: '${q(main)}', sub: '${q(sub)}' }; // @name`));

const mp = path.join(ROOT, 'extension/manifest.json');
const m = JSON.parse(fs.readFileSync(mp, 'utf8'));
m.name = main;
m.action.default_title = `${main} · Settings · 设置`;
fs.writeFileSync(mp, JSON.stringify(m, null, 2) + '\n');

const op = path.join(ROOT, 'extension/options.html');
const o = fs.readFileSync(op, 'utf8');
fs.writeFileSync(op, o.replace(/<title>.*?<\/title>/, `<title>${h(main)} · Settings · 设置</title>`)
  .replace(/<span id="nameMain">.*?<\/span>/, `<span id="nameMain">${h(main)}</span>`)
  .replace(/<small class="zh h1zh" id="nameSub">.*?<\/small>/, `<small class="zh h1zh" id="nameSub">${h(sub)}</small>`));
console.log('name set:', m.name);
