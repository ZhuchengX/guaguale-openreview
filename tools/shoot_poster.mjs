// Clean pictures for the poster / paper figures: the ticket alone on a transparent background, at 3x.
// Writes docs/screens/tc_*.png, docs/screens/poster_A.png + poster_B.png, and docs/assets/scraper.svg + scraper@4x.png.
// Usage: node tools/shoot_poster.mjs
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { launch, sleep, ROOT, scrapeFull } from '../tests/_browser.mjs';

const OUT = path.join(ROOT, 'docs/screens');
const ASSETS = path.join(ROOT, 'docs/assets');
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(ASSETS, { recursive: true });
// Made-up papers only: the poster must not show a real submission's id, scores or decision.
const FAKE = [
  { id: 'DEMO0001', title: 'Example paper', abstract: 'Example.', area: '', keywords: [], forum: '#', ratings: [8, 8, 6, 6], decision: 'Accept (Oral)', outcome: 'accept' },
  { id: 'DEMO0002', title: 'Example paper', abstract: 'Example.', area: '', keywords: [], forum: '#', ratings: [3, 5, 3, 5], decision: 'Reject', outcome: 'reject' },
  // poster tickets, ICLR 2026 marks (0, 2, 4, 6, 8, 10)
  { id: 'DEMO0101', title: 'Example paper', abstract: 'Example.', area: '', keywords: [], forum: '#', ratings: [8, 6, 8, 6], decision: 'Accept (Poster)', outcome: 'accept' },
  { id: 'DEMO0102', title: 'Example paper', abstract: 'Example.', area: '', keywords: [], forum: '#', ratings: [2, 4, 6, 4], decision: 'Reject', outcome: 'reject' },
];
const [ACC, REJ, PA, PB] = FAKE;
const URL0 = pathToFileURL(path.join(ROOT, 'sim_page/index.html')).href;

const { browser, cleanup } = await launch();
try {
  const page = await browser.newPage();
  // Swap the sim page's paper list for the made-up one before its scripts run.
  await page.evaluateOnNewDocument((list) => {
    Object.defineProperty(window, 'ORSC_PAPERS', { get: () => list, set: () => {}, configurable: true });
  }, FAKE);
  await page.setViewport({ width: 900, height: 900, deviceScaleFactor: 3 });
  async function open(p, extra = '&order=free') {
    await page.goto(`${URL0}?paper=${p.id}${extra}&framing=0`, { waitUntil: 'load' });
    await page.waitForSelector('.orsc-ticket'); await sleep(400);
    await page.evaluate(() => {
      for (const e of [document.documentElement, document.body]) e.style.background = 'transparent';
      document.getElementById('bar').style.display = 'none';
      document.querySelector('.paper').style.display = 'none';
      document.querySelector('.foot').style.display = 'none';
      document.getElementById('scaleNote').style.display = 'none';
      const st = document.getElementById('stage'); st.style.gridTemplateColumns = '1fr'; st.style.paddingTop = '30px';
      document.querySelector('.side').style.position = 'static';
      const hide = document.createElement('style'); hide.textContent = '#nextWrap,#samPost,#samPre{display:none!important}'; document.head.append(hide);
    });
    await sleep(300);
  }
  const box = () => page.evaluate(() => { const r = document.querySelector('.orsc-ticket').getBoundingClientRect(); return { x: r.left - 28, y: r.top - 28, width: r.width + 56, height: r.height + 56 }; });
  const coats = () => page.evaluate(() => [...document.querySelectorAll('.orsc-coat')].map((c) => { const r = c.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height }; }));
  const shot = async (name) => page.screenshot({ path: path.join(OUT, name), clip: await box(), omitBackground: true });

  await open(ACC);
  await shot('tc_1_未刮.png');

  const cs = await coats();
  for (let i = 0; i < 4; i++) await scrapeFull(page, cs[i], { passes: 2, steps: 6 });
  await sleep(500);
  const d = cs[4];
  await scrapeFull(page, { left: d.left, top: d.top, width: d.width * 0.46, height: d.height }, { passes: 1, gap: 7, holdAtEnd: true });
  await page.mouse.move(d.left + d.width * 0.5, d.top + d.height * 0.62, { steps: 6 });
  await sleep(120);
  await shot('tc_2_刮到一半_刮刀.png');
  await page.mouse.up();
  await scrapeFull(page, d, { passes: 2 });
  await sleep(4200); // let the confetti settle
  await shot('tc_3_刮开_录用.png');

  await open(REJ);
  const cr = await coats();
  for (let i = 0; i < 5; i++) await scrapeFull(page, cr[i], { passes: 2, steps: 6 });
  await sleep(1500);
  await shot('tc_4_刮开_未录用.png');

  // poster A: 8 / 6 / 8 / 6 -> Accept (Poster), all revealed, no button (study arm 6: no low mark, so no "Show me now")
  await open(PA, '&arm=6&low=0,2');
  const ca = await coats();
  for (let i = 0; i < 5; i++) await scrapeFull(page, ca[i], { passes: 2, steps: 6 });
  await page.mouse.move(5, 5);
  await sleep(4200);
  await shot('poster_A.png');

  // poster B: 2 / 4 / 6 / 4 -> Reject, only card 1 revealed (2, TWO), "Show me now" lit, the rest still covered
  await open(PB, '&arm=6&low=0,2');
  const cb = await coats();
  await scrapeFull(page, cb[0], { passes: 2, steps: 6 });
  await page.mouse.move(5, 5);
  await sleep(900);
  const pbState = await page.evaluate(() => ({ now: !!document.querySelector('.orsc-shownow'), done: [...document.querySelectorAll('.orsc-cell')].map((c) => c.classList.contains('done')) }));
  if (!pbState.now || pbState.done.join() !== 'true,false,false,false,false') throw new Error('poster B not in the wanted state: ' + JSON.stringify(pbState));
  await page.evaluate(() => document.querySelectorAll('.orsc-shownow').forEach((b) => { b.style.animation = 'none'; }));
  await shot('poster_B.png');

  // the scraper on its own
  const svg = await page.evaluate(() => ORSC.SCRAPER_SVG);
  const pal = await page.evaluate(() => ORSC.PALETTE);
  fs.writeFileSync(path.join(ASSETS, 'scraper.svg'), svg + '\n');
  await page.setViewport({ width: 44, height: 44, deviceScaleFactor: 4 });
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg}</body></html>`);
  await page.screenshot({ path: path.join(ASSETS, 'scraper@4x.png'), omitBackground: true, clip: { x: 0, y: 0, width: 44, height: 44 } });
  fs.writeFileSync(path.join(ASSETS, 'palette.json'), JSON.stringify(pal, null, 1) + '\n');
  console.log('poster pictures written (made-up papers):', ACC.id, REJ.id, PA.id, PB.id);
} finally { await cleanup(); }
