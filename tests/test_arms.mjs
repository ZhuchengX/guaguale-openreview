// Practice page: the six ways to reveal (arm=1..6). Uses made-up papers swapped in before the page runs.
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { launch, check, report, scrapeFull, sleep, ROOT } from './_browser.mjs';

const URL0 = pathToFileURL(path.join(ROOT, 'sim_page/index.html')).href;
const FAKE = [
  { id: 'ARM_A', title: 'Example A', abstract: 'Example.', area: '', keywords: [], forum: '#', ratings: [8, 6, 8, 6], decision: 'Accept (Poster)', outcome: 'accept' },
  { id: 'ARM_B', title: 'Example B', abstract: 'Example.', area: '', keywords: [], forum: '#', ratings: [2, 4, 6, 4], decision: 'Reject', outcome: 'reject' },
  { id: 'ARM_C', title: 'Example C', abstract: 'Example.', area: '', keywords: [], forum: '#', ratings: [6, 8, 6, 2], decision: 'Reject', outcome: 'reject' },
];
const META = { source: 'test', scale: [0, 2, 4, 6, 8, 10] };

const { browser, cleanup } = await launch();
const errors = [];
async function open(q) {
  const page = await browser.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    if (/ERR_FILE_NOT_FOUND/.test(m.text()) && /\/sim_page\/data\/papers\.js$/.test((m.location() || {}).url || '')) return;
    errors.push(m.text());
  });
  await page.evaluateOnNewDocument((list, meta) => {
    Object.defineProperty(window, 'ORSC_PAPERS', { get: () => list, set: () => {}, configurable: true });
    Object.defineProperty(window, 'ORSC_PAPERS_META', { get: () => meta, set: () => {}, configurable: true });
    try { localStorage.clear(); } catch (_) {}
  }, FAKE, META);
  await page.setViewport({ width: 1200, height: 900 });
  await page.goto(URL0 + q, { waitUntil: 'load' });
  await page.waitForSelector('.orsc-ticket');
  await sleep(300);
  return page;
}
const cells = (page) => page.evaluate(() => [...document.querySelectorAll('.orsc-cell')].map((c) => {
  const r = c.querySelector('.orsc-coat').getBoundingClientRect();
  return { unit: c.dataset.unit, text: c.querySelector('.orsc-text').textContent, cap: !!c.querySelector('.orsc-cap'),
    done: c.classList.contains('done'), locked: c.classList.contains('locked'), rect: { left: r.left, top: r.top, width: r.width, height: r.height } };
}));
const ui = (page) => page.evaluate(() => ({ link: !!document.querySelector('.orsc-link'), btn: !!document.querySelector('.orsc-btn:not(.orsc-shownow)'),
  now: !!document.querySelector('.orsc-shownow'), stamp: document.querySelector('.orsc-stamp').textContent, complete: document.querySelector('.orsc-ticket').classList.contains('complete') }));
const rec = (page) => page.evaluate(() => ScratchSim.current().record);
const scrape = async (page, i) => { const c = (await cells(page))[i]; await scrapeFull(page, c.rect, { passes: 2, steps: 6 }); await sleep(250); };

try {
  console.log('\n[arm 1] show all at once');
  let p = await open('?paper=ARM_A&arm=1');
  let u = await ui(p);
  check('arm 1: one "Show all" button, no "Show all" link, no "Show me now"', u.btn && !u.link && !u.now, u);
  await p.close();

  console.log('\n[arm 2] cards with no mark on them');
  p = await open('?paper=ARM_A&arm=2');
  let cs = await cells(p);
  check('arm 2: the 4 Rating cards hold no mark and no number word', cs.slice(0, 4).every((c) => c.text === '' && !c.cap), cs.map((c) => c.text));
  check('arm 2: the Decision card is as usual', cs[4].text === 'Accept (Poster)', cs[4].text);
  await scrape(p, 0);
  cs = await cells(p);
  check('arm 2: a revealed Rating card is empty', cs[0].done && cs[0].text === '', cs[0]);
  let r = await rec(p);
  check('arm 2: the record says cards=blank, arm 2', r.cards === 'blank' && r.arm === 2, { cards: r.cards, arm: r.arm });
  await p.close();

  console.log('\n[arm 3] reveal, no sound');
  p = await open('?paper=ARM_B&arm=3');
  u = await ui(p);
  check('arm 3: no "Show all" link and no "Show me now" (only arm 6 offers it)', !u.link && !u.now, u);
  await scrape(p, 0);
  u = await ui(p);
  check('arm 3: a low mark does not bring "Show me now"', !u.now, u);
  await p.close();

  console.log('\n[arm 4] good marks first, the bad one last, one by one');
  p = await open('?paper=ARM_C&arm=4');
  cs = await cells(p);
  check('arm 4: cards shown from best to worst (8, 6, 6, 2)', cs.slice(0, 4).map((c) => c.text).join(',') === '8,6,6,2', cs.map((c) => c.text));
  check('arm 4: only the first card can be revealed at the start', !cs[0].locked && cs.slice(1).every((c) => c.locked), cs.map((c) => c.locked));
  await scrape(p, 1); // try the locked second card first
  cs = await cells(p);
  check('arm 4: a locked card does not open', !cs[1].done, cs[1]);
  await scrape(p, 0);
  cs = await cells(p);
  check('arm 4: after card 1, card 2 opens; the rest stay locked', cs[0].done && !cs[1].locked && cs[2].locked && cs[4].locked, cs.map((c) => [c.done, c.locked]));
  r = await rec(p);
  check('arm 4: the record keeps which reviewer each card was (2, 1, 3, 4)', r.shownOrder.map((x) => x.reviewer).join(',') === '2,1,3,4' && r.order === 'good_first', r.shownOrder);
  await p.close();

  console.log('\n[arm 6] "Show me now" after a low mark');
  p = await open('?paper=ARM_B&arm=6');
  u = await ui(p);
  check('arm 6: nothing to press at the start (no "Show all", no "Show me now")', !u.link && !u.now, u);
  await scrape(p, 0); // reveals 2
  u = await ui(p);
  check('arm 6: "Show me now" appears once the first card shows 2', u.now && !u.complete, u);
  r = await rec(p);
  const offer = r.events.find((e) => e.type === 'show_now_offer');
  check('arm 6: offer logged at step 1 with the value 2', offer && offer.step === 1 && offer.value === '2' && offer.u === 'r1', offer);
  await p.click('.orsc-shownow');
  await sleep(400);
  u = await ui(p);
  r = await rec(p);
  const sn = r.summary && r.summary.showNow;
  check('arm 6: pressing it reveals the rest; stamp Reject', u.complete && u.stamp === 'Reject' && !u.now, u);
  check('arm 6: summary keeps the step, the press and its time', sn && sn.offered && sn.step === 1 && sn.clicked && sn.clickStep === 1 && sn.clickT >= sn.offerT, sn);
  check('arm 6: the click is logged', r.events.some((e) => e.type === 'show_now_click' && e.step === 1), r.events.map((e) => e.type).filter((t) => /show_now/.test(t)));
  await p.close();

  p = await open('?paper=ARM_A&arm=6');
  for (let i = 0; i < 4; i++) await scrape(p, i);
  u = await ui(p);
  check('arm 6, good marks only (8, 6, 8, 6): no "Show me now"', !u.now, u);
  await p.close();

  p = await open('?paper=ARM_B&arm=6&low=6');
  await scrape(p, 0); await scrape(p, 1);
  u = await ui(p);
  check('arm 6, low=6: not offered after 2 and 4', !u.now, u);
  await scrape(p, 2);
  r = await rec(p);
  const o6 = r.events.find((e) => e.type === 'show_now_offer');
  check('arm 6, low=6: offered at step 3 after the 6', o6 && o6.step === 3 && o6.value === '6', o6);
  await p.close();

  console.log('\n[arm 5] reveal with sound');
  p = await open('?paper=ARM_A&arm=5');
  r = await rec(p);
  check('arm 5: sound on, no "Show me now"', r.sound === true && !(await ui(p)).now, { sound: r.sound });
  await p.close();

  check('no page errors', errors.length === 0, errors.slice(0, 5));
} finally {
  await cleanup();
}
process.exit(report('arms') ? 1 : 0);
