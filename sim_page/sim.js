/*
 * OpenReview 刮刮乐 · 揭晓模拟页. Same ticket core as the extension (../extension/core/).
 * URL params (all optional):
 *   mode=instant|scratch|scratch_sound   paper=<OpenReview id>   seq=id1,id2,...   pid=<participant code>
 *   lock=1 (hide controls)   sam=1 (mood questions)   order=free|decision_last|good_first   framing=0   tool=coin (round brush instead of the scraper)
 *   cards=blank (Rating cards open to nothing; the Decision card is as usual)
 *   offer=low (a "Show me now" button appears once a revealed Rating is one of the two lowest marks; low=0,2 to set them)
 *   arm=1..6 — the six ways to reveal in the study table (other params given in the address still win):
 *     1 mode=instant   2 cards=blank   3 mode=scratch   4 order=good_first   5 mode=scratch_sound   6 offer=low
 *     With arm=… the always-on "Show all" link is hidden; only arm 6 offers "Show me now".
 * Records stay in this browser (localStorage key orsc.sim.v1). window.ScratchSim exposes export/textSteps for later.
 */
(function () {
  'use strict';
  const ORSC = globalThis.ORSC;
  const PAPERS = globalThis.ORSC_PAPERS || [];
  // the footer names where the papers come from; the made-up list says so itself
  try { const f = (globalThis.ORSC_PAPERS_META || {}).footer; const el = document.querySelector('.foot'); if (f && el) el.textContent = f; } catch (_) {}
  const $ = (id) => document.getElementById(id);
  try { const n = (globalThis.ORSC_PAPERS_META || {}).scaleNote; const el = document.getElementById('scaleNote'); if (n && el) el.textContent = n; } catch (_) {}
  // the two lowest marks of the scale (for offer=low): low=… in the address, else the list's own scale, else the lowest two seen
  function lowValues() {
    if (q.get('low')) return q.get('low').split(',').map((v) => v.trim()).filter(Boolean);
    const meta = globalThis.ORSC_PAPERS_META || {};
    const scale = Array.isArray(meta.scale) ? meta.scale : [...new Set(PAPERS.flatMap((p) => p.ratings))];
    return scale.map(Number).filter((x) => !isNaN(x)).sort((a, b) => a - b).slice(0, 2).map(String);
  }
  // the cards for one paper, in the order shown
  function buildUnits(p, withSub) {
    let rs = p.ratings.map((r, i) => ({ r, orig: i + 1 }));
    if (cfg.order === 'good_first') rs = rs.slice().sort((a, b) => b.r - a.r || a.orig - b.orig); // good marks first, bad last
    return rs.map((x, i) => ({ id: 'r' + (i + 1), orig: x.orig, label: ORSC.en('label_review', { n: i + 1 }), text: cfg.cards === 'blank' ? '' : String(x.r), kind: 'score' }))
      .concat([Object.assign({ id: 'decision', label: ORSC.en('label_decision'), text: p.decision, kind: 'decision' }, withSub ? { labelSub: ORSC.zh('label_decision') } : {})]);
  }
  const q = new URLSearchParams(location.search);
  const LS_KEY = 'orsc.sim.v1';
  const MAX_SESSIONS = 300, MAX_SAMPLES = 5000;

  // study arms: presets, then anything given in the address wins
  const ARMS = {
    1: { mode: 'instant' }, 2: { cards: 'blank' }, 3: { mode: 'scratch' },
    4: { order: 'good_first' }, 5: { mode: 'scratch_sound' }, 6: { offer: 'low' },
  };
  const arm = ARMS[q.get('arm')] ? +q.get('arm') : null;
  const P = (k) => (q.has(k) ? q.get(k) : arm && ARMS[arm][k] != null ? ARMS[arm][k] : null);
  const cfg = {
    arm,
    mode: ['instant', 'scratch', 'scratch_sound'].includes(P('mode')) ? P('mode') : 'scratch',
    cards: P('cards') === 'blank' ? 'blank' : 'scores',
    offer: P('offer') === 'low',
    lock: q.get('lock') === '1',
    sam: q.get('sam') === '1',
    order: ['free', 'good_first'].includes(P('order')) ? P('order') : 'decision_last',
    framing: q.get('framing') !== '0',
    tool: q.get('tool') === 'coin' ? 'coin' : 'scraper',
    pid: (q.get('pid') || '').slice(0, 40),
    seq: (q.get('seq') || '').split(',').map((s) => s.trim()).filter(Boolean),
  };
  let seqIdx = 0;

  // ---------------------------------------------------------- storage (every access guarded)
  function loadAll() { try { return JSON.parse(localStorage.getItem(LS_KEY) || '[]'); } catch (_) { return []; } }
  function saveAll(a) {
    try { localStorage.setItem(LS_KEY, JSON.stringify(a.slice(-MAX_SESSIONS))); return true; } catch (_) { return false; }
  }
  function upsert(rec) {
    const a = loadAll(); const i = a.findIndex((r) => r.session === rec.session);
    if (i >= 0) a[i] = rec; else a.push(rec);
    saveAll(a); refreshCount();
  }
  function refreshCount() { $('logCount').textContent = `共 ${loadAll().length} 条`; }

  // own music in IndexedDB (big files do not fit localStorage)
  const IDB = {
    open() { return new Promise((res, rej) => { const r = indexedDB.open('orsc-sim', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); },
    async get(k) { const db = await IDB.open(); return new Promise((res) => { const t = db.transaction('kv').objectStore('kv').get(k); t.onsuccess = () => res(t.result); t.onerror = () => res(null); }); },
    async set(k, v) { const db = await IDB.open(); return new Promise((res) => { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = () => res(true); t.onerror = () => res(false); }); },
    async del(k) { const db = await IDB.open(); return new Promise((res) => { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').delete(k); t.oncomplete = () => res(true); }); },
  };
  let musicBuf = null;

  // ---------------------------------------------------------- theme
  try { if (localStorage.getItem('orscTheme') === 'light') document.documentElement.dataset.theme = 'light'; } catch (_) {}
  const syncTheme = () => { $('themeBtn').textContent = document.documentElement.dataset.theme === 'light' ? '黑底' : '白底'; };
  syncTheme();
  $('themeBtn').onclick = () => {
    const t = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    document.documentElement.dataset.theme = t; try { localStorage.setItem('orscTheme', t); } catch (_) {} syncTheme();
  };

  // ---------------------------------------------------------- controls
  if (cfg.lock) document.body.classList.add('locked');
  const segBtns = [...document.querySelectorAll('#modeSeg button')];
  const syncSeg = () => segBtns.forEach((b) => b.setAttribute('aria-checked', String(b.dataset.mode === cfg.mode)));
  segBtns.forEach((b) => (b.onclick = () => { cfg.mode = b.dataset.mode; syncSeg(); start(current); }));
  syncSeg();
  $('samToggle').checked = cfg.sam;
  $('samToggle').onchange = () => { cfg.sam = $('samToggle').checked; start(current); };
  $('orderFree').checked = cfg.order === 'free';
  $('orderFree').onchange = () => { cfg.order = $('orderFree').checked ? 'free' : 'decision_last'; start(current); };
  $('framingToggle').checked = cfg.framing;
  $('framingToggle').onchange = () => { cfg.framing = $('framingToggle').checked; $('framing').hidden = !cfg.framing; };
  $('settingsBtn').onclick = () => { $('drawer').hidden = false; refreshCount(); };
  $('drawerClose').onclick = () => { $('drawer').hidden = true; };
  $('drawer').onclick = (e) => { if (e.target === $('drawer')) $('drawer').hidden = true; };
  $('absMore').onclick = () => { const a = $('pAbs'); a.classList.toggle('open'); $('absMore').textContent = a.classList.contains('open') ? '收起摘要' : '展开摘要'; };
  $('exportBtn').onclick = () => {
    const blob = new Blob([JSON.stringify({ schema: 'orsc.sim_export/v1', exportedAt: new Date().toISOString(), sessions: loadAll() }, null, 1)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
    a.download = `刮刮乐记录_${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '')}.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  $('clearBtn').onclick = () => { if ($('clearBtn').dataset.sure) { saveAll([]); refreshCount(); $('clearBtn').textContent = '清空记录'; delete $('clearBtn').dataset.sure; } else { $('clearBtn').dataset.sure = '1'; $('clearBtn').textContent = '再点一次确认清空'; } };
  $('musicFile').onchange = async () => {
    const f = $('musicFile').files[0]; if (!f) return;
    if (f.size > 30 * 1048576) { $('musicName').textContent = '太大了，请选 30 MB 以内的'; return; }
    const buf = await f.arrayBuffer();
    try { const c = new (window.AudioContext || window.webkitAudioContext)(); await c.decodeAudioData(buf.slice(0)); c.close(); }
    catch (_) { $('musicName').textContent = '这个文件放不出来，换一个试试'; return; }
    musicBuf = buf; kit = null;
    try { await IDB.set('music', { name: f.name, size: f.size, buf }); } catch (_) {}
    $('musicName').textContent = `已选：${f.name}`;
  };
  $('musicClear').onclick = async () => { musicBuf = null; kit = null; try { await IDB.del('music'); } catch (_) {} $('musicName').textContent = '还没选'; };
  ['pred', 'preVal', 'preAro', 'postVal', 'postAro'].forEach((id) => { $(id).oninput = () => { $(id + 'V').textContent = $(id).value; }; });

  // ---------------------------------------------------------- one round
  let current = null, ticket = null, rec = null, kit = null;
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));

  function pickPaper() {
    if (cfg.seq.length) { const id = cfg.seq[seqIdx % cfg.seq.length]; return PAPERS.find((p) => p.id === id) || PAPERS[0]; }
    const pid = q.get('paper');
    if (pid && !current) return PAPERS.find((p) => p.id === pid) || PAPERS[0];
    const seen = new Set(loadAll().map((r) => r.paper && r.paper.id));
    const fresh = PAPERS.filter((p) => !seen.has(p.id) && (!current || p.id !== current.id));
    const pool = fresh.length ? fresh : PAPERS.filter((p) => !current || p.id !== current.id);
    return pool[Math.floor(Math.random() * pool.length)];
  }

  function showPaper(p) {
    $('framing').hidden = !cfg.framing;
    $('paperNo').textContent = p.id;
    $('pTitle').textContent = p.title;
    $('pAbs').textContent = p.abstract; $('pAbs').classList.remove('open'); $('absMore').textContent = '展开摘要';
    const chips = $('pChips'); chips.innerHTML = '';
    [p.area, ...p.keywords.slice(0, 4)].filter(Boolean).forEach((k) => { const s = document.createElement('span'); s.textContent = k; chips.append(s); });
    $('forumLink').href = p.forum;
  }

  function start(p) {
    if (!p) return;
    if (ticket) { try { ticket.destroy(); } catch (_) {} ticket = null; }
    if (kit) kit.stopAll();
    current = p;
    showPaper(p);
    $('samPost').hidden = true; $('nextWrap').hidden = true;
    const soundOn = cfg.mode === 'scratch_sound' || q.get('sound') === '1';
    if (soundOn && !kit) kit = ORSC.createSoundKit({ enabled: true, ownMusic: musicBuf, ownMusicOn: 'accept' });
    rec = {
      schema: 'orsc.sim_log/v1', session: uid(), pid: cfg.pid, paper: { id: p.id, decision: p.decision, outcome: p.outcome, ratings: p.ratings },
      arm: cfg.arm, mode: cfg.mode, order: cfg.order, cards: cfg.cards, offer: cfg.offer ? { values: lowValues() } : null,
      tool: cfg.tool, sound: soundOn, sam: cfg.sam, framing: cfg.framing,
      startedAt: new Date().toISOString(), finishedAt: null,
      screen: { w: innerWidth, h: innerHeight, dpr: devicePixelRatio || 1 },
      samPre: null, samPost: null, events: [], samples: [], summary: null,
    };
    const host = $('ticketHost'); host.innerHTML = '';
    const units = buildUnits(p, true);
    rec.shownOrder = units.filter((u) => u.kind === 'score').map((u) => ({ card: u.id, reviewer: u.orig }));
    ticket = ORSC.mountTicket(host, {
      serial: 'No. ' + p.id,
      units,
      mode: cfg.mode === 'instant' ? 'instant' : 'scratch',
      tool: cfg.tool,
      order: cfg.order === 'good_first' ? 'in_turn' : cfg.order,
      offer: cfg.offer ? { values: lowValues() } : null,
      outcome: p.outcome,
      stampText: ORSC.en('stamp_' + p.outcome),
      sound: soundOn ? kit : null,
      skipText: cfg.lock || cfg.arm ? '' : ORSC.en('skip'),
      onEvent: (e) => { rec.events.push(e); },
      onSample: (s) => { if (rec.samples.length < MAX_SAMPLES) rec.samples.push(s); },
      onComplete: (summary) => {
        rec.summary = summary; rec.finishedAt = new Date().toISOString();
        upsert(rec);
        if (cfg.sam) { $('samPost').hidden = false; } else { $('nextWrap').hidden = false; }
      },
    });
    if (cfg.sam) {
      host.classList.add('waiting'); $('samPre').hidden = false;
      ['pred', 'preVal', 'preAro', 'postVal', 'postAro'].forEach((id) => { $(id).value = id === 'pred' ? 50 : 5; $(id + 'V').textContent = $(id).value; });
    } else { host.classList.remove('waiting'); $('samPre').hidden = true; }
  }

  $('startBtn').onclick = () => {
    rec.samPre = { predict: +$('pred').value, valence: +$('preVal').value, arousal: +$('preAro').value, t: Date.now() };
    rec.events.push({ type: 'sam_pre_done', wallMs: Date.now() - Date.parse(rec.startedAt) });
    $('samPre').hidden = true; $('ticketHost').classList.remove('waiting');
  };
  $('submitPost').onclick = () => {
    rec.samPost = { valence: +$('postVal').value, arousal: +$('postAro').value, t: Date.now() };
    upsert(rec);
    $('samPost').hidden = true; $('nextWrap').hidden = false;
  };
  $('nextBtn').onclick = () => { seqIdx++; start(pickPaper()); window.scrollTo({ top: 0, behavior: 'smooth' }); };

  // ---------------------------------------------------------- public hooks (for later experiments; no experiment is run here)
  globalThis.ScratchSim = {
    papers: PAPERS,
    sessions: loadAll,
    exportLog: () => ({ schema: 'orsc.sim_export/v1', exportedAt: new Date().toISOString(), sessions: loadAll() }),
    clear: () => { saveAll([]); refreshCount(); },
    current: () => ({ paper: current && current.id, ticket: ticket && ticket.summary(), record: rec }),
    debug: () => (ticket && ticket.debug ? ticket.debug() : null),
    textSteps: (paperId, chunk) => {
      const p = PAPERS.find((x) => x.id === (paperId || (current && current.id)));
      if (!p) return [];
      return ORSC.textSteps(buildUnits(p, false), chunk || 3);
    },
  };

  (async () => {
    try { const m = await IDB.get('music'); if (m && m.buf) { musicBuf = m.buf; $('musicName').textContent = `已选：${m.name}`; } } catch (_) {}
    refreshCount();
    start(pickPaper());
  })();
})();
