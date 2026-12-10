// Collect every English line a person sees (card, page covers, settings page, practice page, README, install page)
// and check the words against the Longman Defining Vocabulary (about 2,000 common words).
//
//   node tools/export_english.mjs            # print the English text, one source at a time
//   node tools/export_english.mjs --check    # also run the word check; exit 1 if a word is not allowed
//
// The word list itself is NOT in this repository. The check runs a local checker script, by default
// ~/.claude/skills/simple-english/check.py, or the path in the SIMPLE_ENGLISH_CHECK environment variable.
// Words allowed on top of the list (OpenReview's own words, conference names, file types) are in tools/english_allow.txt,
// each with a reason.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const CJK = /[　-〿㐀-鿿＀-￯「」『』《》（），。、：；！？…·]+/g;
const noCjk = (s) => s.replace(CJK, ' ').replace(/[ \t]+/g, ' ').trim();

const out = [];
const add = (src, lines) => { const l = lines.map(noCjk).filter((x) => /[A-Za-z]{2}/.test(x)); if (l.length) out.push(`## ${src}`, ...l, ''); };

// 1. the strings table (card and page covers)
{
  const ctx = { globalThis: {} };
  vm.runInNewContext(rd('extension/core/strings.js'), ctx);
  const O = ctx.globalThis.ORSC;
  add('extension/core/strings.js', [O.NAME.main, O.NAME.sub, ...Object.values(O.S).map((v) => v.en), O.NUM_WORDS.join(' ')]);
}
// 2. manifest
{
  const m = JSON.parse(rd('extension/manifest.json'));
  add('extension/manifest.json', [m.name, m.description, m.action.default_title]);
}
// 3. HTML pages: visible text without Chinese companion lines, scripts and styles
function htmlText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<([a-z0-9]+)[^>]*class="[^"]*\bzh\b[^"]*"[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(br|\/p|\/div|\/li|\/h\d|\/label|\/option|\/button|\/section)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&[a-z]+;/g, ' ')
    .split('\n');
}
add('extension/options.html', htmlText(rd('extension/options.html')));
add('sim_page/index.html', htmlText(rd('sim_page/index.html')));
// 4. JS files: quoted text a person can see (has a space and a word), not code
function jsText(js) {
  const res = [];
  js = js.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/^\s*\/\/.*$/gm, ' '); // comments are for coders, not shown
  for (const m of js.matchAll(/(['"`])((?:\\.|(?!\1)[^\\\n])*)\1/g)) {
    const s = m[2];
    if (/\$\{[^}]*\}/.test(s) && !/[A-Za-z]{3,} [A-Za-z]{2,}/.test(s.replace(/\$\{[^}]*\}/g, ''))) continue;
    if (!/[A-Za-z]{2,}[,.!?]? [A-Za-z]/.test(s) || /^[#.][\w-]+ /.test(s)) continue; // needs a space; not a css selector
    if (/\d\s*px\b|sans-serif|font-family|-apple-system/.test(s)) continue; // css font and size settings
    if (/^[\w\-.#: >\[\]="'()*,]+$/.test(s) && !/[A-Z][a-z]+ [a-z]/.test(s)) continue; // css selectors, ids
    res.push(s.replace(/\$\{[^}]*\}/g, ' ').replace(/<[^>]+>/g, ' '));
  }
  return res;
}
add('extension/options.js', jsText(rd('extension/options.js')));
add('extension/content/content.js', jsText(rd('extension/content/content.js')));
add('extension/core/scratch-core.js', jsText(rd('extension/core/scratch-core.js')));
add('extension/background.js', jsText(rd('extension/background.js')));
add('sim_page/sim.js', jsText(rd('sim_page/sim.js')));
// 5. Markdown for people: drop code, links and Chinese
function mdText(md) {
  return md.replace(/```[\s\S]*?```/g, ' ').replace(/`[^`]*`/g, ' ')
    .replace(/\]\([^)]*\)/g, ']').replace(/https?:\/\/\S+/g, ' ').replace(/[*_#|>\[\]]/g, ' ')
    .split('\n');
}
add('README.md', mdText(rd('README.md')));
add('docs/INSTALL.md', mdText(rd('docs/INSTALL.md')));

const text = out.join('\n');
const wordsOnly = out.filter((l) => !l.startsWith('## ')).join('\n'); // section heads are file paths, not text
if (!process.argv.includes('--check')) { process.stdout.write(text); process.exit(0); }

const checker = process.env.SIMPLE_ENGLISH_CHECK || path.join(os.homedir(), '.claude/skills/simple-english/check.py');
if (!fs.existsSync(checker)) { console.error(`word checker not found: ${checker} (set SIMPLE_ENGLISH_CHECK)`); process.exit(2); }
const r = spawnSync('python3', ['-I', checker, '-'], { input: wordsOnly, encoding: 'utf8' });
const allow = new Set(rd('tools/english_allow.txt').split('\n').map((l) => l.replace(/#.*/, '').trim().toLowerCase()).filter(Boolean));
const flagged = [...(r.stdout || '').matchAll(/^ {2}([a-z']+) {2}x(\d+)$/gm)].map((m) => [m[1], +m[2]]);
const left = flagged.filter(([w]) => !allow.has(w));
const head = (r.stdout || '').split('\n')[0];
console.log(head);
console.log(`allowed by tools/english_allow.txt: ${flagged.length - left.length} word(s)`);
if (left.length) {
  console.log('NOT ALLOWED (change the word, or add it to tools/english_allow.txt with a reason):');
  for (const [w, n] of left) console.log(`  ${w}  x${n}`);
  process.exit(1);
}
console.log('OK: every English word is in the list or in tools/english_allow.txt');
