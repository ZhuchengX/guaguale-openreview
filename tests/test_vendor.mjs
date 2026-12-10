// The extension carries copies of vendor/ files (Chrome cannot load files outside the extension folder).
// Check the copies are byte-identical, and that every vendored folder keeps its LICENSE.
import fs from 'node:fs';
import path from 'node:path';
import { check, report, ROOT } from './_browser.mjs';
const pairs = [
  ['vendor/canvas-confetti/confetti.browser.js', 'extension/lib/confetti.browser.js'],
  ['vendor/canvas-confetti/LICENSE', 'extension/lib/LICENSE.canvas-confetti'],
  ['vendor/zzfx/zzfx-lazy.js', 'extension/lib/zzfx-lazy.js'],
  ['vendor/zzfx/LICENSE', 'extension/lib/LICENSE.zzfx'],
];
for (const [a, b] of pairs) {
  const A = fs.readFileSync(path.join(ROOT, a)), B = fs.readFileSync(path.join(ROOT, b));
  check(`${b} == ${a}`, A.equals(B));
}
for (const d of ['vendor/canvas-confetti', 'vendor/zzfx', ...fs.readdirSync(path.join(ROOT, 'vendor/_adapted_from')).map((x) => 'vendor/_adapted_from/' + x)]) {
  check(`${d} has LICENSE`, fs.existsSync(path.join(ROOT, d, 'LICENSE')));
}
const man = JSON.parse(fs.readFileSync(path.join(ROOT, 'extension/manifest.json'), 'utf8'));
check('manifest asks for no host permissions', !man.host_permissions && !man.optional_host_permissions);
check('content script only on openreview.net', JSON.stringify(man.content_scripts.map((c) => c.matches)) === '[["https://openreview.net/*"]]');
const src = ['content/content.js', 'content/detect.js', 'core/scratch-core.js', 'core/sound.js'].map((f) => fs.readFileSync(path.join(ROOT, 'extension', f), 'utf8')).join('\n');
check('no fetch / XHR / sendBeacon in extension code', !/\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket/.test(src));
process.exit(report('vendor + manifest') ? 1 : 0);
