// Load the real unpacked extension in Chrome for Testing, serve the fixture page at https://openreview.net/… via request
// interception (no request ever leaves the machine), and check covering, scratching, venues, memory, the Author Console.
import fs from 'node:fs';
import path from 'node:path';
import { launch, check, report, scratchRect, scrapeFull, sleep, ROOT } from './_browser.mjs';

const FIXTURE = fs.readFileSync(path.join(ROOT, 'tests/fixtures/forum.html'), 'utf8');
const OUT = path.join(ROOT, 'tests/out');
fs.mkdirSync(OUT, { recursive: true });
const shots = process.argv.includes('--shots');

const { browser, cleanup } = await launch({ extension: true });
const outbound = [];
async function newPage() {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 900 });
  await page.setRequestInterception(true);
  page.on('request', (r) => {
    const u = r.url();
    if (u.startsWith('https://openreview.net/') && r.resourceType() === 'document') {
      r.respond({ status: 200, contentType: 'text/html; charset=utf-8', body: FIXTURE });
    } else if (/^(chrome-extension|data|blob|about):/.test(u)) r.continue();
    else { outbound.push(u); r.abort(); }
  });
  page.on('pageerror', (e) => console.log('  [pageerror]', e.message));
  return page;
}
// the card in the page (shadow DOM): its cells, stamp, coat rects
const card = (page) => page.evaluate(() => {
  const h = document.getElementById('orsc-host');
  if (!h || !h.shadowRoot) return null;
  const sr = h.shadowRoot;
  const cells = [...sr.querySelectorAll('.orsc-cell')].map((c) => {
    const coat = c.querySelector('.orsc-coat'); const r = coat.getBoundingClientRect();
    let alpha = null;
    try { const ctx = coat.getContext('2d'); alpha = ctx.getImageData(Math.floor(coat.width / 2), Math.floor(coat.height / 2), 1, 1).data[3]; } catch (_) {}
    return { unit: c.dataset.unit, text: c.querySelector('.orsc-text').textContent, done: c.classList.contains('done'), locked: c.classList.contains('locked'),
      was: (c.querySelector('.orsc-was') || {}).textContent || '', alpha, rect: { left: r.left, top: r.top, width: r.width, height: r.height } };
  });
  const dec = cells.find((c) => c.unit === 'decision');
  return { cells, dec, scores: cells.filter((c) => c.unit !== 'decision').map((c) => c.text), complete: sr.querySelector('.orsc-ticket').classList.contains('complete'),
    stamp: sr.querySelector('.orsc-stamp').textContent, prize: (sr.querySelector('.orsc-prize b') || {}).textContent || '', display: h.style.display,
    title: sr.querySelector('.orsc-title').textContent };
});
const skip = (page) => page.evaluate(() => document.getElementById('orsc-host').shadowRoot.querySelector('.orsc-link').click());
const pageState = (page) => page.evaluate(() => {
  const vis = (e) => (e ? getComputedStyle(e).visibility : null);
  const note = (id) => document.querySelector(`.note[data-id="${id}"]`);
  const st = (id) => { const n = note(id); return n ? n.getAttribute('data-orsc') : null; };
  const field = (id, label) => { const n = note(id); if (!n) return null; const f = [...n.querySelectorAll('.note-content-field')].find((x) => x.textContent.trim() === label + ':'); return f ? f.parentElement : null; };
  const fieldState = (id, label) => { const d = field(id, label); return d ? { st: d.getAttribute('data-orsc'), vis: vis(d.querySelector('.note-content-value')), color: getComputedStyle(d).color } : null; };
  const venue = [...document.querySelectorAll('.forum-meta .item')].find((i) => i.querySelector('.glyphicon-folder-open'));
  const date = document.querySelector('.forum-meta .date.item');
  return { armed: document.documentElement.classList.contains('orsc-armed'), armedC: document.documentElement.classList.contains('orsc-armed-c'), href: location.href,
    st: Object.fromEntries(['DEC_ACC', 'META_ACC', 'REV_A', 'REV_B', 'REB_B', 'AUTH_THX', 'DEC_REJ', 'META_REJ', 'REV_D', 'REV_F', 'REV_G', 'META_ARR', 'DEC_TMLR', 'REV_T1'].map((k) => [k, st(k)])),
    decVis: vis((note('DEC_ACC') || note('DEC_REJ') || document.createElement('i')).querySelector('.note-content-value')),
    summaryVis: vis(field('REV_A', 'Summary') && field('REV_A', 'Summary').querySelector('.note-content-value')),
    confVis: vis(field('REV_A', 'Confidence') && field('REV_A', 'Confidence').querySelector('.note-content-value')),
    rating: Object.fromEntries(['REV_A', 'REV_B', 'REV_C', 'REV_D', 'REV_F', 'REV_G', 'REV_H'].map((k) => [k, fieldState(k, 'Rating')])),
    rebVis: vis(note('REB_B') && note('REB_B').querySelector('.note-content-value')),
    venue: venue ? { st: venue.getAttribute('data-orsc'), fs: getComputedStyle(venue).fontSize, text: venue.textContent } : null,
    date: date ? { st: date.getAttribute('data-orsc'), fs: getComputedStyle(date).fontSize } : null,
    probes: window.__fixture ? window.__fixture.log : null, mainVis: vis(document.querySelector('.forum-title')) };
});

try {
  console.log('\n[1] accepted paper (ICLR): each reviewer\'s Rating and the decision covered before scratching');
  let page = await newPage();
  await page.goto('https://openreview.net/forum?id=FIXACC01', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.getElementById('orsc-host'), { timeout: 5000 });
  await sleep(700);
  let s = await pageState(page);
  check('page armed on forum url', s.armed, s);
  check('decision reply covered, text hidden', s.st.DEC_ACC === 'cover' && s.decVis === 'hidden', { st: s.st.DEC_ACC, v: s.decVis });
  check('meta review covered', s.st.META_ACC === 'cover', s.st);
  check('each review\'s Rating field covered (text hidden)', ['REV_A', 'REV_B', 'REV_C'].every((k) => s.rating[k] && s.rating[k].st === 'cover' && s.rating[k].vis === 'hidden'), s.rating);
  check('rest of a review stays readable (Summary, Confidence)', s.summaryVis === 'visible' && s.confVis === 'visible', { sum: s.summaryVis, conf: s.confVis });
  check('author reply saying "rejected" stays visible', s.rebVis === 'visible', s.rebVis);
  check('venue line covered (font-size 0)', s.venue && s.venue.st === 'cover' && s.venue.fs === '0px', s.venue);
  check('"Published:" date covered', s.date && s.date.st === 'cover', s.date);
  check('title stays visible', s.mainVis === 'visible', s.mainVis);
  const pr = (s.probes || []).find((p) => p.tag === 'replies');
  check('no flash: decision hidden on the first frame after it appeared', pr && pr.decisionVisibility === 'hidden', pr);
  const ph = (s.probes || []).find((p) => p.tag === 'header');
  check('no flash: venue hidden on the first frame after header appeared', ph && (ph.venueFontSize === '0px' || ph.venueVisibility === 'hidden'), ph);
  let t = await card(page);
  check('card: one box per reviewer (8, 3, 6) and the decision', t && t.scores.join(',') === '8,3,6' && t.dec && t.dec.text === 'Accept (Oral)', t && { s: t.scores, d: t.dec && t.dec.text });
  check('card is the English scratch ticket ("Decision Day", "Top prize Oral")', t && /Decision/.test(t.title) && t.prize === 'Oral', t && { title: t.title, prize: t.prize });
  check('coats opaque at centre before scratching', t && t.cells.every((c) => c.alpha === 255), t && t.cells.map((c) => c.alpha));
  check('decision box locked until the ratings are scratched', t && t.dec.locked, t && t.dec);
  const cls = await page.evaluate(() => { document.documentElement.className = 'site-rewrote-this';
    const v = [...document.querySelectorAll('.note-content-field')].find((f) => /^Decision:$/.test(f.textContent.trim())).nextElementSibling;
    return new Promise((r) => requestAnimationFrame(() => r({ vis: getComputedStyle(v).visibility, armed: document.documentElement.classList.contains('orsc-armed') }))); });
  check('site rewriting <html class>: decision still hidden next frame, marker back', cls.vis === 'hidden' && cls.armed, cls);
  if (shots) await page.screenshot({ path: path.join(OUT, 'ext_1_before.png') });

  console.log('\n[2] scratch the ratings one by one, then the decision');
  const first = t.cells[0];
  await page.mouse.move(first.rect.left + first.rect.width / 2, first.rect.top + first.rect.height / 2);
  await page.mouse.down(); await page.mouse.up(); await sleep(300);
  t = await card(page);
  check('one press does not reveal a box', t && !t.cells[0].done, t && t.cells[0]);
  await scrapeFull(page, t.cells[0].rect, { passes: 2, steps: 6 });
  await sleep(500);
  s = await pageState(page);
  t = await card(page);
  check('box 1 open -> Reviewer 1\'s Rating opens in the page, others still covered', t.cells[0].done && s.rating.REV_A.st === 'open' && s.rating.REV_A.vis === 'visible' && s.rating.REV_B.st === 'cover', { a: s.rating.REV_A, b: s.rating.REV_B });
  check('decision still covered while ratings are being scratched', s.st.DEC_ACC === 'cover', s.st.DEC_ACC);
  await scrapeFull(page, t.cells[1].rect, { passes: 2, steps: 6 });
  if (shots) await page.screenshot({ path: path.join(OUT, 'ext_2_half.png') });
  await scrapeFull(page, t.cells[2].rect, { passes: 2, steps: 6 });
  await sleep(500);
  t = await card(page);
  check('decision box unlocked after all ratings', t && !t.dec.locked && !t.complete, t && t.dec);
  const tl = await page.evaluate(() => { const e = document.querySelector('.orsc-tool'); return e ? { svg: !!e.querySelector('svg') } : null; });
  check('small scraper drawn in the page', tl && tl.svg, tl);
  await scrapeFull(page, t.dec.rect, { passes: 2, holdAtEnd: true });
  if (shots) await page.screenshot({ path: path.join(OUT, 'ext_2b_scraping.png') });
  await page.mouse.up();
  await sleep(900);
  t = await card(page);
  check('card complete after scratching', t && t.complete, t && t.cells.map((c) => c.done));
  check('stamp says Accept', t && t.stamp === 'Accept', t && t.stamp);
  s = await pageState(page);
  check('decision reply opened', s.st.DEC_ACC === 'open' && s.decVis === 'visible', { st: s.st.DEC_ACC, v: s.decVis });
  check('meta review opened', s.st.META_ACC === 'open', s.st.META_ACC);
  check('all Ratings opened', ['REV_A', 'REV_B', 'REV_C'].every((k) => s.rating[k].st === 'open'), s.rating);
  check('venue line back', s.venue && ['open', 'ok'].includes(s.venue.st) && s.venue.fs !== '0px', s.venue);
  if (shots) { await sleep(300); await page.screenshot({ path: path.join(OUT, 'ext_3_done.png') }); }

  console.log('\n[3] client-side navigation to a rejected paper (elements re-used)');
  await page.click('#nav-rej');
  await page.waitForFunction(() => document.getElementById('orsc-host') && location.href.includes('FIXREJ01'), { timeout: 5000 });
  await sleep(900);
  s = await pageState(page);
  check('rejected decision covered after SPA nav', s.st.DEC_REJ === 'cover' && s.decVis === 'hidden', { st: s.st.DEC_REJ, v: s.decVis });
  check('venue covered again after SPA nav', s.venue && s.venue.st === 'cover', s.venue);
  const prr = (s.probes || []).find((p) => p.tag === 'replies-reuse');
  check('no flash after SPA nav (re-used element)', prr && prr.decisionVisibility === 'hidden', prr);
  t = await card(page);
  check('new card for rejected paper: ratings 5, 6 and Reject', t && t.scores.join(',') === '5,6' && t.dec.text === 'Reject' && !t.complete, t && { s: t.scores, d: t.dec && t.dec.text });
  await skip(page);
  await sleep(500);
  t = await card(page);
  check('"Show all" reveals everything; stamp Reject', t && t.complete && t.stamp === 'Reject', t && t.stamp);
  s = await pageState(page);
  check('rejected decision opened', s.st.DEC_REJ === 'open', s.st.DEC_REJ);

  console.log('\n[4] paper under review: ratings covered, no decision box, header released after replies settle');
  await page.click('#nav-none');
  await sleep(700);
  s = await pageState(page);
  check('venue covered right after nav', s.venue && s.venue.st === 'cover', s.venue);
  check('both Ratings covered (incl. "3: reject")', s.rating.REV_F && s.rating.REV_F.st === 'cover' && s.rating.REV_G.st === 'cover', s.rating);
  t = await card(page);
  check('card has only the two rating boxes', t && t.scores.join(',') === '6,3' && !t.dec, t && { s: t.scores, d: !!t.dec });
  await sleep(2600);
  s = await pageState(page);
  check('venue released after settle', s.venue && ['ok', 'open'].includes(s.venue.st) && s.venue.fs !== '0px', s.venue);

  console.log('\n[4b] header itself states the result, no Decision reply: kept covered, decision box from the header');
  await page.click('#nav-hdr');
  await sleep(3400);
  s = await pageState(page);
  check('venue stays covered (header says Poster)', s.venue && s.venue.st === 'cover' && s.venue.fs === '0px', s.venue);
  check('"Published" date stays covered', s.date && s.date.st === 'cover', s.date);
  t = await card(page);
  check('decision box from header text', t && t.dec && t.dec.text === 'ICLR 2025 Poster' && !t.complete, t && t.dec);
  await skip(page);
  await sleep(400);
  s = await pageState(page);
  t = await card(page);
  check('after reveal: header back, stamp Accept', s.venue && s.venue.fs !== '0px' && t && t.stamp === 'Accept', { v: s.venue, t: t && t.stamp });

  console.log('\n[4c] other venues: the rule finds each venue\'s own mark field');
  const venueCase = async (nav, want) => {
    await page.click(nav);
    await sleep(1300);
    const c = await card(page);
    return { c, s: await pageState(page), ok: c && c.scores.join('|') === want.scores && (want.dec == null ? !c.dec : c.dec && c.dec.text === want.dec) && c.prize === want.prize };
  };
  let v = await venueCase('#nav-arr', { scores: '3.5|3', dec: '4', prize: '' });
  check('ACL ARR: "Overall Assessment" per review; meta review\'s assessment is the last box', v.ok && v.s.st.META_ARR === 'cover', v.c && { s: v.c.scores, d: v.c.dec && v.c.dec.text, p: v.c.prize, meta: v.s.st.META_ARR });
  v = await venueCase('#nav-tmlr', { scores: 'Accept|Leaning Reject', dec: 'Accept with minor revision', prize: 'Accept' });
  check('TMLR: reviewers\' "Decision Recommendation" words; decision from "Recommendation:"; journal prize Accept', v.ok, v.c && { s: v.c.scores, d: v.c.dec && v.c.dec.text, p: v.c.prize });
  check('TMLR: a review with only Yes/No fields stays uncovered', v.s.st.REV_T1 === 'ok', v.s.st.REV_T1);
  v = await venueCase('#nav-icml', { scores: '4|2', dec: 'Accept (poster)', prize: 'Oral' });
  check('ICML-style "Overall Recommendation" (not source-checked)', v.ok, v.c && { s: v.c.scores, d: v.c.dec && v.c.dec.text });
  v = await venueCase('#nav-neu', { scores: '5', dec: 'Accept (spotlight)', prize: 'Oral' });
  check('NeurIPS "Rating: 5: Accept: …"', v.ok, v.c && { s: v.c.scores, d: v.c.dec && v.c.dec.text });
  v = await venueCase('#nav-fin', { scores: '4→6', dec: null, prize: '' });
  check('"Preliminary Rating" + "Final Rating" shown as 4→6 (not source-checked)', v.ok, v.c && { s: v.c.scores });
  if (shots) await page.screenshot({ path: path.join(OUT, 'ext_5_final_rating.png') });

  console.log('\n[5] leaving forum pages disarms');
  await page.click('#nav-group');
  await sleep(500);
  s = await pageState(page);
  check('not armed on the venue page', !s.armed && !s.armedC, { a: s.armed, c: s.armedC });

  console.log('\n[6] memory: the scratched paper opens directly; a Rating that changed is covered again with "was …"');
  const page2 = await newPage();
  await page2.goto('https://openreview.net/forum?id=FIXACC01', { waitUntil: 'domcontentloaded' });
  await sleep(1300);
  s = await pageState(page2);
  t = await card(page2);
  check('no card for a paper already scratched', t === null, t);
  check('decision and Ratings visible for a paper already scratched', s.decVis === 'visible' && s.rating.REV_A.vis === 'visible', { d: s.decVis, r: s.rating.REV_A });
  const ext = (await browser.targets()).find((x) => x.type() === 'service_worker' && x.url().includes('background.js'));
  const extId = ext ? new URL(ext.url()).host : null;
  check('extension service worker found', !!extId, extId);
  const op = await browser.newPage();
  await op.goto(`chrome-extension://${extId}/options.html`);
  await sleep(600);
  await op.evaluate(() => chrome.storage.local.get('seen').then(({ seen }) => { seen.FIXACC01.s.REV_A = '6'; return chrome.storage.local.set({ seen }); }));
  const page3 = await newPage();
  await page3.goto('https://openreview.net/forum?id=FIXACC01', { waitUntil: 'domcontentloaded' });
  await sleep(1300);
  s = await pageState(page3);
  t = await card(page3);
  check('changed Rating covered again; others and the decision stay open', s.rating.REV_A.st === 'cover' && s.rating.REV_B.st === 'open' && s.decVis === 'visible', { a: s.rating.REV_A, b: s.rating.REV_B, d: s.decVis });
  check('card has one box "8" marked "was 6"', t && t.cells.length === 1 && t.cells[0].text === '8' && t.cells[0].was === 'was 6', t && t.cells);
  if (shots) await page3.screenshot({ path: path.join(OUT, 'ext_6_changed.png') });

  console.log('\n[7] Author Console: one row per paper');
  const pc = await newPage();
  await pc.goto('https://openreview.net/group?id=ICLR.cc/2025/Conference/Authors', { waitUntil: 'domcontentloaded' });
  await sleep(900);
  const cs = () => pc.evaluate(() => {
    const rows = [...document.querySelectorAll('[data-orsc-row]')].map((r) => ({ forum: r.getAttribute('data-orsc-row'),
      lis: [...r.querySelectorAll('.author-console-reviewer-progress li')].map((li) => li.getAttribute('data-orsc')),
      avg: (r.querySelector('.author-console-reviewer-progress > div') || {}).getAttribute ? r.querySelector('.author-console-reviewer-progress > div').getAttribute('data-orsc') : null,
      dec: (r.querySelector(':scope > td:last-child') || r).getAttribute('data-orsc'),
      venue: (r.querySelector('.note-venue') || {}).getAttribute ? r.querySelector('.note-venue').getAttribute('data-orsc') : null }));
    return { armedC: document.documentElement.classList.contains('orsc-armed-c'), rows, probe: (window.__fixture.log || []).find((p) => p.tag === 'console'),
      liColor: getComputedStyle(document.querySelector('.author-console-reviewer-progress li')).color };
  });
  let c = await cs();
  const r1 = c.rows.find((r) => r.forum === 'FIXCON01'), r2 = c.rows.find((r) => r.forum === 'FIXCON02');
  check('console armed', c.armedC, c.armedC);
  check('no flash: ratings and decision hidden on the first frame the rows appeared', c.probe && c.probe.liVisibility === 'hidden' && c.probe.decVisibility === 'hidden', c.probe);
  check('accepted row: every review line, the averages, the Decision column and the venue tag covered', r1 && r1.lis.every((x) => x === 'cover') && r1.avg === 'cover' && r1.dec === 'cover' && r1.venue === 'cover', r1);
  check('row without a recommendation: ratings covered, decision column left as is', r2 && r2.lis.every((x) => x === 'cover') && r2.dec !== 'cover', r2);
  check('covered text is not readable (transparent)', c.liColor === 'rgba(0, 0, 0, 0)', c.liColor);
  if (shots) await pc.screenshot({ path: path.join(OUT, 'ext_7_console.png') });
  await pc.click('tr[data-orsc-row="FIXCON01"] .author-console-reviewer-progress li');
  await sleep(700);
  t = await card(pc);
  check('pressing a covered line opens that paper\'s card: 6, 8, 5 and Accept (Poster)', t && t.scores.join(',') === '6,8,5' && t.dec.text === 'Accept (Poster)', t && { s: t.scores, d: t.dec && t.dec.text });
  await scrapeFull(pc, t.cells[0].rect, { passes: 2, steps: 6 });
  await sleep(500);
  c = await cs();
  check('scratching box 1 opens that review line only', c.rows[0].lis[0] === 'open' && c.rows[0].lis[1] === 'cover', c.rows[0].lis);
  if (shots) await pc.screenshot({ path: path.join(OUT, 'ext_8_console_card.png') });
  await skip(pc);
  await sleep(500);
  c = await cs();
  check('after the card: the whole row is open', c.rows[0].lis.every((x) => x === 'open') && c.rows[0].avg === 'open' && c.rows[0].dec === 'open' && c.rows[0].venue === 'open', c.rows[0]);
  const pm = await newPage();
  await pm.goto('https://openreview.net/group?id=ICLR.cc/2025/Conference/Authors&mobile=1', { waitUntil: 'domcontentloaded' });
  await sleep(900);
  const m = await pm.evaluate(() => [...document.querySelectorAll('.mobile-paper-container')].map((b) => ({ forum: b.getAttribute('data-orsc-row'),
    lis: [...b.querySelectorAll('li')].map((li) => li.getAttribute('data-orsc')),
    after: [...b.children].slice([...b.children].findIndex((x) => /Decision/.test(x.textContent) && x.classList.contains('mobile-header')) + 1).map((x) => x.getAttribute('data-orsc')) })));
  check('narrow-screen console: scratched paper stays open, the other row\'s ratings covered', m[0] && m[0].lis.every((x) => x === 'open') && m[1] && m[1].lis.every((x) => x === 'cover'), m);

  console.log('\n[8] settings: switch off shows the page as is; own music; history');
  const fin = await op.$('#musicFile');
  await fin.uploadFile(path.join(ROOT, 'tests/fixtures/test_tone.wav'));
  await sleep(800);
  const mus = await op.evaluate(() => chrome.storage.local.get('music').then((x) => x.music && { name: x.music.name, len: x.music.b64.length }));
  check('options: own music saved to local storage', mus && mus.name === 'test_tone.wav' && mus.len > 1000, mus);
  if (shots) await op.screenshot({ path: path.join(OUT, 'ext_4_options.png') });
  await op.evaluate(() => chrome.storage.local.get('settings').then(({ settings }) => chrome.storage.local.set({ settings: Object.assign({}, settings, { enabled: false }), seen: {} })));
  const page4 = await newPage();
  await page4.goto('https://openreview.net/forum?id=FIXREJ01', { waitUntil: 'domcontentloaded' });
  await sleep(1200);
  s = await pageState(page4);
  check('switched off: not armed, decision visible', !s.armed && s.decVis === 'visible', s.st);
  await op.evaluate(() => chrome.storage.local.get('settings').then(({ settings }) => chrome.storage.local.set({ settings: Object.assign({}, settings, { enabled: true }) })));
  await sleep(700);
  s = await pageState(page4);
  check('switched back on live: decision covered again', s.armed && s.st.DEC_REJ === 'cover', s.st);
  await op.evaluate(() => chrome.storage.local.get('settings').then(({ settings }) => chrome.storage.local.set({ settings: Object.assign({}, settings, { coverScores: false }) })));
  await sleep(700);
  s = await pageState(page4);
  t = await card(page4);
  check('"hide each reviewer\'s mark" off: Ratings visible', s.rating.REV_D && s.rating.REV_D.vis === 'visible' && s.rating.REV_D.st !== 'cover', s.rating.REV_D);
  check('… card has no rating boxes', t && t.scores.length === 0 && t.dec && t.dec.text === 'Reject', t && { s: t.scores });
  const hist = await op.evaluate(() => chrome.storage.local.get('history').then((x) => x.history));
  check('local history has 4 reveals, with the ratings', Array.isArray(hist) && hist.length === 4 && hist[0].marks.join(',') === '8,3,6', hist && hist.map((h) => [h.page, h.marks, h.decision]));
  const notFavicon = outbound.filter((u) => !/\/favicon\.ico$/.test(u));
  check('extension made no network request (only Chrome\'s own favicon fetch, blocked by the test)', notFavicon.length === 0, notFavicon);
} catch (e) {
  console.log('ERROR', e);
  check('test run finished without exception', false, String(e));
} finally {
  await cleanup();
}
process.exit(report('extension') ? 1 : 0);
