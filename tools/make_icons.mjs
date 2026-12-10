// Render the extension icons (a gold coin on a red ticket corner) to PNG with headless Chrome.
// Usage: node tools/make_icons.mjs
import fs from 'node:fs';
import path from 'node:path';
import { launch, ROOT } from '../tests/_browser.mjs';

const svg = (s) => `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 64 64">
<defs><linearGradient id="r" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#d7192f"/><stop offset="1" stop-color="#9c0c21"/></linearGradient>
<linearGradient id="s" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#c3c7ce"/><stop offset=".5" stop-color="#f1f2f4"/><stop offset="1" stop-color="#aeb3bb"/></linearGradient>
<radialGradient id="g" cx="40%" cy="35%" r="70%"><stop offset="0" stop-color="#fff6c8"/><stop offset=".55" stop-color="#e8b931"/><stop offset="1" stop-color="#a87b12"/></radialGradient></defs>
<rect x="4" y="8" width="56" height="48" rx="9" fill="url(#r)"/>
<rect x="11" y="18" width="42" height="30" rx="6" fill="url(#s)"/>
<path d="M14 40 C 24 30, 30 44, 40 30" stroke="#fff8e7" stroke-width="6" stroke-linecap="round" fill="none"/>
<circle cx="46" cy="44" r="11" fill="url(#g)" stroke="#8a6410" stroke-width="2"/>
<text x="46" y="49" text-anchor="middle" font-family="Georgia,serif" font-size="13" font-weight="700" fill="#7a5608">★</text></svg>`;

const { browser, cleanup } = await launch();
try {
  const page = await browser.newPage();
  fs.mkdirSync(path.join(ROOT, 'extension/icons'), { recursive: true });
  for (const s of [16, 32, 48, 128]) {
    await page.setViewport({ width: s, height: s, deviceScaleFactor: 1 });
    await page.setContent(`<html><body style="margin:0;background:transparent">${svg(s)}</body></html>`);
    await page.screenshot({ path: path.join(ROOT, `extension/icons/icon${s}.png`), omitBackground: true, clip: { x: 0, y: 0, width: s, height: s } });
  }
  console.log('icons written');
} finally { await cleanup(); }
