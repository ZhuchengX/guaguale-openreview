// Sim page tests: open sim_page/index.html from disk (file://), scratch with the mouse, check the log.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { launch, check, report, scratchRect, scrapeFull, sleep, ROOT } from './_browser.mjs';

const OUT = path.join(ROOT, 'tests/out');
fs.mkdirSync(OUT, { recursive: true });
const shots = process.argv.includes('--shots');
const URL0 = pathToFileURL(path.join(ROOT, 'sim_page/index.html')).href;

// papers.js is a plain script; read it in node to pick ids
const realList = path.join(ROOT, 'sim_page/data/papers.js'); // not in git; the made-up list is used when it is missing
const papersSrc = fs.readFileSync(fs.existsSync(realList) ? realList : path.join(ROOT, 'sim_page/data/papers.example.js'), 'utf8');
const PAPERS = JSON.parse(papersSrc.slice(papersSrc.indexOf('window.ORSC_PAPERS =') + 'window.ORSC_PAPERS ='.length).trim().replace(/;\s*$/, ''));
const ACC = PAPERS.find((p) => p.outcome === 'accept');
const REJ = PAPERS.find((p) => p.outcome === 'reject');

const { browser, cleanup } = await launch();
const errors = [];
async function open(q) {
  const page = await browser.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    // data/papers.js is optional (the real list, not in git); a missing one is expected in a fresh copy
    if (/ERR_FILE_NOT_FOUND/.test(m.text()) && /\/sim_page\/data\/papers\.js$/.test((m.location() || {}).url || '')) return;
    errors.push(m.text() + ' @ ' + ((m.location() || {}).url || ''));
  });
  await page.goto(URL0 + q, { waitUntil: 'load' });
  await page.waitForSelector('.orsc-ticket');
  await sleep(300);
  return page;
}
const cells = (page) => page.evaluate(() => [...document.querySelectorAll('.orsc-cell')].map((c) => {
  const coat = c.querySelector('.orsc-coat'); const r = coat.getBoundingClientRect(); const cr = c.getBoundingClientRect();
  return { unit: c.dataset.unit, done: c.classList.contains('done'), locked: c.classList.contains('locked'),
    rect: { left: r.left, top: r.top, width: r.width, height: r.height }, cell: [cr.left, cr.top, cr.width, cr.height].map(Math.round), coat: coat.toDataURL() };
}));

try {
  console.log('\n[1] no leak before scratching: accepted and rejected cards look identical');
  const pa = await open(`?paper=${ACC.id}&mode=scratch&pid=T1`);
  const pr = await open(`?paper=${REJ.id}&mode=scratch&pid=T1`);
  const ca = await cells(pa), cr = await cells(pr);
  check('5 cells (4 scores + decision)', ca.length === 5 && cr.length === 5, [ca.length, cr.length]);
  check('cell boxes identical', JSON.stringify(ca.map((c) => c.cell)) === JSON.stringify(cr.map((c) => c.cell)), [ca.map((c) => c.cell), cr.map((c) => c.cell)]);
  const ha = ca.map((c) => crypto.createHash('md5').update(c.coat).digest('hex')), hr = cr.map((c) => crypto.createHash('md5').update(c.coat).digest('hex'));
  check('coat pixels identical', JSON.stringify(ha) === JSON.stringify(hr), [ha, hr]);
  if (shots) { await pa.screenshot({ path: path.join(OUT, 'sim_1_before.png') }); }
  for (const w of [1280, 380]) {
    await pr.setViewport({ width: w, height: 900, deviceScaleFactor: 2 }); await sleep(250);
    const out = await pr.evaluate(() => { const t = document.querySelector('.orsc-ticket').getBoundingClientRect();
      return [...document.querySelectorAll('.orsc-ticket *')].filter((e) => !e.closest('.orsc-stamp') && e.getBoundingClientRect().right > t.right + 0.5).map((e) => e.className.baseVal ?? e.className); });
    check(`nothing sticks out of the ticket at ${w}px wide`, out.length === 0, out.slice(0, 5));
  }
  await pr.close();

  console.log('\n[2] decision locked until the 4 scores are scratched');
  let c = await cells(pa);
  check('decision cell starts locked', c[4].locked, c[4].locked);
  await scratchRect(pa, c[4].rect, { rows: 6, steps: 10 });
  await sleep(300);
  c = await cells(pa);
  check('scratching a locked decision does nothing', !c[4].done, c[4]);
  for (let i = 0; i < 4; i++) { await scrapeFull(pa, c[i].rect, { passes: 2, steps: 6 }); await sleep(250); }
  await sleep(400);
  c = await cells(pa);
  check('4 score cells done', c.slice(0, 4).every((x) => x.done), c.map((x) => x.done));
  check('decision unlocked', !c[4].locked, c[4].locked);
  if (shots) await pa.screenshot({ path: path.join(OUT, 'sim_2_scores.png') });
  await scratchRect(pa, c[4].rect, { rows: 3, steps: 10, cover: 0.5 });
  await sleep(300);
  const mid = await pa.evaluate(() => ScratchSim.current().ticket.units.find((u) => u.id === 'decision'));
  check('partial scratch gives a partial character mask', mid.maskTrace.length > 0 && /·/.test(mid.maskTrace.at(-1)[1]), mid.maskTrace.slice(-3));
  if (shots) await pa.screenshot({ path: path.join(OUT, 'sim_3_half.png') });
  await scrapeFull(pa, c[4].rect, { passes: 2 });
  await sleep(1200);
  const rec = await pa.evaluate(() => ScratchSim.sessions().at(-1));
  check('session saved with summary', rec && rec.summary && rec.summary.complete, rec && rec.summary);
  check('log has pointer samples', rec && rec.samples.filter((s) => s.kind === 'xy').length > 20, rec && rec.samples.length);
  check('log has coverage samples', rec && rec.samples.filter((s) => s.kind === 'pct').length > 5, null);
  const du = rec.summary.units.find((u) => u.id === 'decision');
  check('decision first-touch < first-legible <= reveal', du.firstTouchT != null && du.firstTouchT <= du.firstLegibleT && du.firstLegibleT <= du.revealT, du);
  check('locked touch was logged', rec.events.some((e) => e.type === 'locked_touch'), rec.events.map((e) => e.type));
  check('paper id / outcome / mode recorded', rec.paper.id === ACC.id && rec.paper.outcome === 'accept' && rec.mode === 'scratch' && rec.pid === 'T1', rec.paper);
  const stamp = await pa.$eval('.orsc-stamp', (e) => e.textContent.replace(/\s/g, ''));
  check('stamp Accept', stamp === 'Accept', stamp);
  if (shots) { await sleep(200); await pa.screenshot({ path: path.join(OUT, 'sim_4_done.png') }); }

  console.log('\n[3] one-click mode (一次全显示)');
  const pi = await open(`?paper=${REJ.id}&mode=instant`);
  await pi.click('.orsc-btn');
  await sleep(700);
  const ri = await pi.evaluate(() => ScratchSim.sessions().at(-1));
  check('instant reveals everything at once', ri.mode === 'instant' && ri.summary.complete && ri.summary.units.every((u) => u.revealT === ri.summary.units[0].revealT), ri.summary);
  check('instant stamp Reject', (await pi.$eval('.orsc-stamp', (e) => e.textContent)) === 'Reject');
  await pi.close();

  console.log('\n[4] mood questions + locked controls + sound mode');
  const ps = await open(`?paper=${REJ.id}&mode=scratch_sound&sam=1&lock=1&pid=T2&order=free`);
  const st = await ps.evaluate(() => ({ samPre: !document.getElementById('samPre').hidden, waiting: document.getElementById('ticketHost').classList.contains('waiting'),
    ctrlsHidden: getComputedStyle(document.getElementById('ctrls')).display === 'none', skip: !!document.querySelector('.orsc-link'), post: !document.getElementById('samPost').hidden, next: !document.getElementById('nextWrap').hidden }));
  check('pre questions shown, ticket waiting', st.samPre && st.waiting, st);
  check('lock=1 hides controls and the skip link', st.ctrlsHidden && !st.skip, st);
  check('post questions hidden before reveal', !st.post && !st.next, st);
  if (shots) await ps.screenshot({ path: path.join(OUT, 'sim_5_sam.png') });
  await ps.$eval('#pred', (e) => { e.value = 30; e.dispatchEvent(new Event('input')); });
  await ps.click('#startBtn');
  await sleep(300);
  c = await cells(ps);
  check('order=free: decision not locked', !c[4].locked, c[4]);
  await scrapeFull(ps, c[4].rect, { passes: 2 });
  await sleep(900);
  for (let i = 0; i < 4; i++) { await scrapeFull(ps, c[i].rect, { passes: 2, steps: 6 }); await sleep(200); }
  await sleep(900);
  const post = await ps.evaluate(() => !document.getElementById('samPost').hidden);
  check('post questions after reveal', post, post);
  await ps.click('#submitPost');
  await sleep(300);
  const rs = await ps.evaluate(() => ScratchSim.sessions().at(-1));
  check('pre/post answers saved', rs.samPre && rs.samPre.predict === 30 && rs.samPost && rs.samPost.valence === 5, { pre: rs.samPre, post: rs.samPost });
  check('sound mode recorded', rs.sound === true && rs.mode === 'scratch_sound', rs.mode);
  const ctxState = await ps.evaluate(() => typeof AudioContext);
  check('audio available in page', ctxState === 'function', ctxState);
  await ps.close();

  console.log('\n[5] text frames for later model experiments');
  const frames = await pa.evaluate((id) => ScratchSim.textSteps(id, 3), ACC.id);
  check('first frame all placeholders', frames[0].units.every((u) => u.view === '[未揭开]'), frames[0]);
  check('last frame shows the decision', frames.at(-1).units.at(-1).view === ACC.decision, frames.at(-1));
  check('scores revealed before decision', frames.findIndex((f) => f.units.at(-1).view !== '[未揭开]') > frames.findIndex((f) => f.units.slice(0, 4).every((u) => u.view !== '[未揭开]')), null);

  console.log('\n[7] own music file (the 好运来 slot) — self-generated test tone');
  await pa.click('#settingsBtn');
  const inp = await pa.$('#musicFile');
  await inp.uploadFile(path.join(ROOT, 'tests/fixtures/test_tone.wav'));
  await pa.waitForFunction(() => /已选/.test(document.getElementById('musicName').textContent), { timeout: 5000 }).catch(() => {});
  const mn = await pa.$eval('#musicName', (e) => e.textContent);
  check('music file accepted and stored', /已选：test_tone\.wav/.test(mn), mn);
  const played = await pa.evaluate(async () => {
    const r = await new Promise((res) => { const q = indexedDB.open('orsc-sim', 1); q.onsuccess = () => { const t = q.result.transaction('kv').objectStore('kv').get('music'); t.onsuccess = () => res(t.result); }; });
    const kit = ORSC.createSoundKit({ enabled: true, ownMusic: r.buf, ownMusicMaxSec: 2 });
    kit.unlock(); const ok = await kit.playOwnMusic(); kit.stopAll(); return ok;
  });
  check('stored music decodes and plays', played === true, played);

  console.log('\n[8] small scraper: look and feel');
  const pk = await open(`?paper=${REJ.id}&order=free`);
  c = await cells(pk);
  const dr = c[4].rect, cx = dr.left + dr.width / 2, cy = dr.top + dr.height / 2;
  const look = await pk.evaluate(() => ({ cursor: getComputedStyle(document.querySelector('.orsc-cell[data-unit="decision"] .orsc-coat')).cursor,
    sec: !!document.querySelector('.orsc-sec'), secCanvas: !!document.querySelector('.orsc-sec canvas'), barcode: !!document.querySelector('.orsc-sec .orsc-barcode'),
    title: document.querySelector('.orsc-title').textContent, titleSub: (document.querySelector('.orsc-title-sub') || {}).textContent,
    heads: [...document.querySelectorAll('.orsc-colhead')].map((h) => h.firstChild.textContent), prize: (document.querySelector('.orsc-prize b') || {}).textContent,
    secText: document.querySelector('.orsc-sec-coat').firstChild.textContent, allText: document.querySelector('.orsc-ticket').textContent, play: !!document.querySelector('.orsc-play .orsc-cell') }));
  check('system cursor hidden over the coating (scraper drawn instead)', look.cursor === 'none', look.cursor);
  check('scratch-ticket layout, English only: Decision Day, Ratings + Decision columns, Top prize Oral, barcode strip',
    /Decision/.test(look.title) && !look.titleSub && look.heads.join('|') === 'Ratings|Decision' && look.prize === 'Oral' && look.play && look.sec && look.barcode, look);
  check('no Chinese on the card', !/[\u4e00-\u9fff]/.test(look.allText), look.allText.match(/[\u4e00-\u9fff]+/g));
  check('"Submission" strip cannot be scratched (no canvas there)', !look.secCanvas && look.secText === 'Submission', look);
  await pk.mouse.move(cx, cy);
  await sleep(150);
  let tool = await pk.evaluate(() => { const t = document.querySelector('.orsc-tool'); return t ? { display: t.style.display, angle: t.dataset.angle, svg: !!t.querySelector('svg') } : null; });
  check('hovering shows the scraper', tool && tool.display === 'block' && tool.svg, tool);
  await pk.mouse.down(); await pk.mouse.up(); await sleep(300);
  let u = await pk.evaluate(() => ScratchSim.current().ticket.units.find((x) => x.id === 'decision'));
  check('one press clears under 3% and reveals nothing', u.finalPct < 0.03 && u.revealT == null, u.finalPct);
  await pk.mouse.move(dr.left + 3, cy); await pk.mouse.down();
  await pk.mouse.move(dr.left + dr.width * 0.5, cy, { steps: 8 });
  const dbg = await pk.evaluate(() => ScratchSim.debug());
  const angH = await pk.evaluate(() => +document.querySelector('.orsc-tool').dataset.angle);
  await pk.mouse.move(dr.left + dr.width - 3, cy, { steps: 8 });
  if (shots) await pk.screenshot({ path: path.join(OUT, 'sim_6_scraper.png') });
  await pk.mouse.up(); await sleep(300);
  u = await pk.evaluate(() => ScratchSim.current().ticket.units.find((x) => x.id === 'decision'));
  check('one straight pass is not enough (needs going back and forth)', u.finalPct < 0.3 && u.revealT == null, u.finalPct);
  check('coating flakes fly while scraping', dbg && dbg.particles > 0, dbg);
  await pk.mouse.move(cx, dr.top + 2); await pk.mouse.down();
  await pk.mouse.move(cx, dr.top + dr.height - 2, { steps: 10 });
  const angV = await pk.evaluate(() => +document.querySelector('.orsc-tool').dataset.angle);
  await pk.mouse.up();
  check('scraper turns with the stroke (blade across the motion)', Math.abs(Math.abs(angH) - 90) < 25 && Math.abs(angV) < 25, { angH, angV });
  const sm = await pk.evaluate(() => ScratchSim.current().ticket);
  check('log notes tool=scraper and the 0.68 threshold', sm.tool === 'scraper' && sm.threshold === 0.68, { tool: sm.tool, th: sm.threshold });
  await pk.close();

  console.log('\n[9] tool=coin keeps the earlier round brush');
  const pc = await open(`?paper=${ACC.id}&order=free&tool=coin`);
  const coin = await pc.evaluate(() => ({ cursor: getComputedStyle(document.querySelector('.orsc-coat')).cursor, toolEl: !!document.querySelector('.orsc-tool'), tool: document.querySelector('.orsc-ticket').dataset.tool }));
  check('coin: no scraper element, grab cursor', !coin.toolEl && coin.tool === 'coin' && coin.cursor === 'grab', coin);
  c = await cells(pc);
  await scratchRect(pc, c[4].rect, { rows: 7, steps: 14 });
  await sleep(900);
  const rc = await pc.evaluate(() => ScratchSim.current());
  check('coin: a quick zig-zag reveals the decision; record says tool=coin', rc.ticket.units.at(-1).revealT != null && rc.record.tool === 'coin', { rev: rc.ticket.units.at(-1).revealT, tool: rc.record.tool });
  await pc.close();

  console.log('\n[6] export');
  const ex = await pa.evaluate(() => ScratchSim.exportLog());
  check('export has schema and sessions', ex.schema === 'orsc.sim_export/v1' && ex.sessions.length >= 3, ex.sessions.length);
  check('no page errors', errors.length === 0, errors);
} catch (e) {
  console.log('ERROR', e);
  check('test run finished without exception', false, String(e));
} finally {
  await cleanup();
}
process.exit(report('sim page') ? 1 : 0);
