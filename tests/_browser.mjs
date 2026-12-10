// Shared helpers for the tests. Needs puppeteer-core and Chrome for Testing (branded Chrome ignores --load-extension
// since v137). puppeteer-core is found, in order: node_modules of this folder (npm i puppeteer-core), the env variable
// ORSC_PPTR_DIR (a package.json next to a node_modules that has it), or "pptrDir" in tests/local.paths.json (git-ignored).
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
function localPaths() {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/local.paths.json'), 'utf8')); } catch (_) { return {}; }
}
function loadPuppeteer() {
  const tries = [path.join(ROOT, 'package.json'), process.env.ORSC_PPTR_DIR, localPaths().pptrDir].filter(Boolean);
  for (const t of tries) { try { return createRequire(t)('puppeteer-core'); } catch (_) {} }
  throw new Error('puppeteer-core not found: run `npm i puppeteer-core` here, or set ORSC_PPTR_DIR');
}
export const puppeteer = loadPuppeteer();

export function chromePath() {
  if (process.env.ORSC_CHROME) return process.env.ORSC_CHROME;
  if (localPaths().chrome) return localPaths().chrome;
  const base = path.join(os.homedir(), '.cache/puppeteer/chrome');
  const vers = fs.existsSync(base) ? fs.readdirSync(base).filter((d) => d.startsWith('mac_')).sort() : [];
  if (!vers.length) throw new Error('No Chrome for Testing found in ~/.cache/puppeteer/chrome; set ORSC_CHROME');
  return path.join(base, vers.at(-1), 'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing');
}

export async function launch({ extension = false, headless = true } = {}) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orsc-test-'));
  const browser = await puppeteer.launch({
    executablePath: chromePath(),
    headless,
    pipe: true,
    userDataDir,
    enableExtensions: extension ? [path.join(ROOT, 'extension')] : false,
    args: [...(extension ? ['--enable-unsafe-extension-debugging'] : []), '--no-first-run', '--no-default-browser-check', '--window-size=1280,900', '--autoplay-policy=no-user-gesture-required'],
    defaultViewport: { width: 1280, height: 900, deviceScaleFactor: 2 },
  });
  return { browser, cleanup: async () => { try { await browser.close(); } catch (_) {} fs.rmSync(userDataDir, { recursive: true, force: true }); } };
}

let pass = 0, fail = 0;
const failures = [];
export function check(name, ok, detail) {
  if (ok) { pass++; console.log('  PASS', name); }
  else { fail++; failures.push(name); console.log('  FAIL', name, detail !== undefined ? '→ ' + JSON.stringify(detail).slice(0, 300) : ''); }
}
export function report(label) {
  console.log(`\n${label}: ${pass} passed, ${fail} failed`);
  if (fail) console.log('failed:', failures.join(' | '));
  return fail;
}

/** Drag the mouse in a zig-zag over a rectangle (page coordinates). */
export async function scratchRect(page, r, { rows = 6, steps = 10, cover = 1 } = {}) {
  const x0 = r.left + 4, x1 = r.left + r.width * cover - 4;
  await page.mouse.move(x0, r.top + 4);
  await page.mouse.down();
  for (let i = 0; i < rows; i++) {
    const y = r.top + 4 + ((r.height - 8) * i) / Math.max(1, rows - 1);
    const from = i % 2 ? x1 : x0, to = i % 2 ? x0 : x1;
    await page.mouse.move(from, y, { steps: 2 });
    await page.mouse.move(to, y, { steps });
  }
  await page.mouse.up();
}
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Scrape a rectangle the way a person would with the small scraper: rows ~6 px apart, back and forth, `passes` times. */
export async function scrapeFull(page, r, { passes = 2, gap = 6, steps = 10, holdAtEnd = false } = {}) {
  const x0 = r.left + 3, x1 = r.left + r.width - 3;
  const rows = Math.max(2, Math.ceil((r.height - 4) / gap) + 1);
  await page.mouse.move(x0, r.top + 2);
  await page.mouse.down();
  for (let p = 0; p < passes; p++) {
    for (let i = 0; i < rows; i++) {
      const y = r.top + 2 + ((r.height - 4) * (p % 2 ? rows - 1 - i : i)) / (rows - 1);
      const from = i % 2 ? x1 : x0, to = i % 2 ? x0 : x1;
      await page.mouse.move(from, y, { steps: 2 });
      await page.mouse.move(to, y, { steps });
    }
  }
  if (!holdAtEnd) await page.mouse.up();
}
