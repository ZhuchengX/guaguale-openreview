/*
 * Content script (runs at document_start on https://openreview.net/*). Makes no network requests: everything is read
 * from the page. Two kinds of pages:
 *   forum   /forum?id=…            one paper: each reviewer's mark, the decision (or meta review / header) are covered;
 *                                  a card at the bottom right holds one box per mark plus the decision.
 *   console /group?id=<venue>/Authors  the Author Console list, one row per paper: each review line, the averages, the
 *                                  decision column and the venue tag are covered; pressing a covered part opens that
 *                                  paper's card.
 * Memory (chrome.storage.local "seen"): per paper, the mark of each review note and the decision text the user has
 * scratched open. A mark that is different on a later visit (e.g. changed after the rebuttal) is covered again and its
 * box shows "上次 6 · was 6". Matches the whole site (like PeerLens, MIT) because OpenReview navigates client-side.
 */
(function () {
  'use strict';
  if (window.top !== window) return;
  if (window.__orscRunning) return;
  window.__orscRunning = true;

  const ORSC = globalThis.ORSC;
  const D = ORSC.detect;
  const html = document.documentElement;
  const hasChrome = typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local;

  const DEFAULTS = { enabled: true, coverMeta: true, coverScores: true, scoresFirst: true, sound: true, ownMusicOn: 'accept', remember: true };
  let settings = Object.assign({}, DEFAULTS);
  let seen = {};    // { forumId: { s: { reviewNoteId: mark }, d: decisionText|null, t } }
  let legacy = {};  // v0.1 "revealed" map: papers scratched before marks were covered -> treat as fully open
  let musicBuf = null;
  let sound = null;

  const veilText = (key, f) => { const z = ORSC.zh(key, { f }); return ORSC.en(key, { f }) + (z ? '\n' + z : ''); };
  const prettyLabel = (l) => String(l || '').replace(/\b\w/g, (c) => c.toUpperCase());
  // "Top prize: Oral" for conferences, "Accept" for journals, nothing when the result is a meta-review mark
  function topPrizeFor(text, from, venue) {
    if (!text || from === 'meta') return '';
    return /tmlr|transactions|journal|accept as is|minor revision/i.test(text + ' ' + (venue || '')) ? ORSC.en('prize_accept') : ORSC.en('prize_oral');
  }

  // ------------------------------------------------------------ memory
  const recOf = (fid) => (fid && seen[fid]) || null;
  function seenMark(fid, nid, text) { // 'same' | previous mark | null
    if (!settings.remember || !fid) return null;
    const r = recOf(fid);
    if (!r && legacy[fid]) return 'same';
    if (!r || !r.s || !(nid in r.s)) return null;
    return r.s[nid] === text ? 'same' : r.s[nid];
  }
  function seenDecision(fid, text) {
    if (!settings.remember || !fid) return false;
    const r = recOf(fid);
    if (!r && legacy[fid]) return true;
    return !!(r && r.d != null && r.d === text);
  }
  function remember(fid, kind, nid, text) {
    if (!settings.remember || !fid) return;
    const r = seen[fid] || (seen[fid] = { s: {}, d: null, t: 0 });
    if (kind === 'score') r.s[nid] = text; else r.d = text;
    r.t = Date.now();
    const ids = Object.keys(seen);
    if (ids.length > 3000) ids.sort((a, b) => (seen[a].t || 0) - (seen[b].t || 0)).slice(0, ids.length - 3000).forEach((k) => delete seen[k]);
    save({ seen });
  }

  // ------------------------------------------------------------ marking (covers hang on data-orsc attributes)
  function mark(el, state, kind, veil) {
    if (!el || el.nodeType !== 1) return;
    if (el.getAttribute('data-orsc') !== state) el.setAttribute('data-orsc', state);
    if (kind) {
      if (el.getAttribute('data-orsc-kind') !== kind) el.setAttribute('data-orsc-kind', kind);
      if (state === 'cover' && veil != null && el.getAttribute('data-orsc-veil') !== veil) el.setAttribute('data-orsc-veil', veil);
    } else if (state === 'ok') { el.removeAttribute('data-orsc-kind'); el.removeAttribute('data-orsc-veil'); }
  }
  function clearMarks() {
    document.querySelectorAll('[data-orsc], [data-orsc-row]').forEach((e) => {
      ['data-orsc', 'data-orsc-kind', 'data-orsc-veil', 'data-orsc-row'].forEach((a) => e.removeAttribute(a));
    });
  }
  const pageKind = () => (settings.enabled ? D.pageKind(location.href) : null);
  function arm(kind) {
    html.classList.toggle('orsc-armed', kind === 'forum');
    html.classList.toggle('orsc-armed-c', kind === 'console');
  }

  // ------------------------------------------------------------ the card (shared by both pages)
  let card = null; // { key, ticket, host, units: Map(id -> unit), touched, lastStroke }
  function removeCard() {
    if (card && card.ticket) { try { card.ticket.destroy(); } catch (_) {} }
    const h = document.getElementById('orsc-host'); if (h) h.remove();
    card = null;
  }
  const unitKey = (u) => [u.text, u.was || '', u.label].join('|');
  function cardHas(units) { return card && units.every((u) => card.units.has(u.id) && card.units.get(u.id) === unitKey(u)); }
  function mountCard(key, units, info) {
    removeCard();
    if (!document.body || !units.length) return null;
    const host = document.createElement('div');
    host.id = 'orsc-host';
    const shadow = host.attachShadow({ mode: 'open' });
    document.body.appendChild(host);
    if (!sound) sound = ORSC.createSoundKit({ enabled: settings.sound, ownMusic: settings.ownMusicOn !== 'off' ? musicBuf : null, ownMusicOn: settings.ownMusicOn });
    const hasDecision = units.some((u) => u.kind === 'decision');
    const outcome = info.outcome || 'unknown';
    const started = Date.now();
    const c = { key, host, units: new Map(units.map((u) => [u.id, unitKey(u)])), touched: false, lastStroke: 0, ticket: null };
    const byId = new Map(units.map((u) => [u.id, u]));
    c.ticket = ORSC.mountTicket(shadow, {
      serial: 'No. ' + String(info.forum || '').slice(0, 10),
      subtitle: info.title ? (info.title.length > 46 ? info.title.slice(0, 45) + '…' : info.title) : '',
      units,
      mode: 'scratch',
      order: settings.scoresFirst ? 'decision_last' : 'free',
      outcome,
      stampText: hasDecision ? ORSC.en('stamp_' + outcome) : null,
      topPrize: info.topPrize,
      celebrate: hasDecision,
      sound: settings.sound ? sound : null,
      closable: true,
      onClose: () => { host.style.display = 'none'; },
      onEvent: (e) => {
        if (card !== c) return;
        if (e.type === 'stroke_start') { c.touched = true; c.lastStroke = Date.now(); }
        else if (e.type === 'stroke_end') c.lastStroke = Date.now();
        else if (e.type === 'unit_reveal' && byId.has(e.u)) info.onUnit(byId.get(e.u));
      },
      onComplete: (summary) => {
        if (card !== c) return;
        pushHistory({ forum: info.forum, page: info.page, decision: (byId.get('decision') || {}).text || '', marks: units.filter((u) => u.kind === 'score').map((u) => u.text),
          outcome, startedAt: new Date(started).toISOString(), ms: Date.now() - started, skipped: summary.skipped });
      },
    });
    card = c;
    return c;
  }
  function showCard() {
    if (!card) return;
    card.host.style.display = '';
    card.host.classList.remove('orsc-pulse'); void card.host.offsetWidth; card.host.classList.add('orsc-pulse');
  }

  // ============================================================ forum page
  let F = null; // { id, scores: Map(noteId -> {raw, text, was, els, label}), decision, decisionOpen, open:Set, sawNote, noDecision, timers }
  function newForum() {
    return { id: D.forumId(location.href), scores: new Map(), decision: null, decisionOpen: false, open: new Set(),
      sawNote: false, noDecision: false, settleTimer: null, hardTimer: null, cardTimer: null };
  }

  function scanNote(note) {
    if (!F) return;
    const kind = D.classifyNote(note);
    F.sawNote = true;
    const id = note.getAttribute('data-id') || '';
    if (kind === 'decision') { mark(note, F.decisionOpen ? 'open' : 'cover', 'decision', veilText('veil_decision')); return; }
    if (kind === 'meta') { coverMeta(note); return; }
    if (kind === 'review') {
      const m = D.reviewMark(note);
      if (m && settings.coverScores) {
        const st = seenMark(F.id, id, m.text);
        const open = st === 'same' || F.open.has('s_' + id);
        F.scores.set(id, { raw: m.text, text: m.prev ? m.prev + '→' + m.text : m.text, was: st && st !== 'same' ? st : '', els: m.els, label: m.label });
        mark(note, 'ok');
        m.els.forEach((e) => mark(e, open ? 'open' : 'cover', 'score', veilText('veil_score', prettyLabel(m.label))));
        return;
      }
    }
    F.scores.delete(id);
    if (note.getAttribute('data-orsc') !== 'ok') mark(note, 'ok');
  }
  function coverMeta(note) {
    const fromMeta = F.decision && F.decision.from === 'meta';
    const cover = (settings.coverMeta || fromMeta) && !F.decisionOpen && !F.noDecision;
    mark(note, cover ? 'cover' : 'open', 'meta', veilText('veil_meta'));
  }
  function scanHeader() {
    if (!F) return;
    for (const { el, kind } of D.headerItems(document)) {
      if (F.decisionOpen || F.noDecision) mark(el, el.getAttribute('data-orsc') === 'cover' ? 'open' : (el.getAttribute('data-orsc') === 'open' ? 'open' : 'ok'));
      else mark(el, 'cover', kind, veilText(kind === 'venue' ? 'veil_venue' : 'veil_date'));
    }
  }

  // decide what is still covered, then build or refresh the card
  function syncForum() {
    if (!F) return;
    const decNotes = [...document.querySelectorAll('.note[data-orsc-kind="decision"]')];
    const metaNotes = [...document.querySelectorAll('.note[data-orsc-kind="meta"]')];
    const hdr = D.headerResult(document);
    let text = '';
    for (const n of decNotes) { text = D.decisionText(n); if (text) break; }
    let dec = null;
    if (decNotes.length) dec = { text: text || ORSC.en('see_below'), outcome: text ? D.outcomeOf(text) : (hdr ? hdr.outcome : 'unknown'), from: 'note' };
    else if (hdr) dec = { text: hdr.text, outcome: hdr.outcome, from: 'header' };
    else for (const n of metaNotes) { const mm = D.metaMark(n); if (mm) { dec = { text: mm, outcome: D.outcomeOf(mm), from: 'meta' }; break; } }
    F.decision = dec;
    if (dec) F.noDecision = false;
    F.decisionOpen = !!dec && (F.open.has('decision') || seenDecision(F.id, dec.text));
    decNotes.forEach((n) => mark(n, F.decisionOpen ? 'open' : 'cover', 'decision', veilText('veil_decision')));
    metaNotes.forEach(coverMeta);
    scanHeader();

    const units = [];
    let n = 0;
    for (const note of document.querySelectorAll('.note[data-id]')) {
      const id = note.getAttribute('data-id');
      const e = F.scores.get(id);
      if (!e || !note.isConnected) continue;
      n += 1;
      if (e.els.some((x) => x.getAttribute('data-orsc') === 'cover'))
        units.push({ id: 's_' + id, nid: id, kind: 'score', label: ORSC.en('label_review', { n }), labelSub: ORSC.zh('label_review', { n }), text: e.text, raw: e.raw, was: e.was });
    }
    for (const id of [...F.scores.keys()]) if (!document.querySelector(`.note[data-id="${CSS.escape(id)}"]`)) F.scores.delete(id);
    if (dec && !F.decisionOpen) {
      const k = dec.from === 'meta' ? 'label_chair' : 'label_decision';
      units.push({ id: 'decision', kind: 'decision', label: ORSC.en(k), labelSub: ORSC.zh(k), text: dec.text, outcome: dec.outcome });
    }
    F.units = units;
    scheduleCard();
  }
  function scheduleCard() {
    const forum = F;
    if (!F.units.length) {
      clearTimeout(F.cardTimer);
      if (card && card.key === 'f:' + F.id && !card.ticket.state.complete && !card.touched) removeCard();
      return;
    }
    if (card && card.key === 'f:' + F.id && cardHas(F.units)) return;
    clearTimeout(F.cardTimer);
    const delay = F.sawNote ? 380 : 1500; // header-only result: give the replies time to arrive first
    F.cardTimer = setTimeout(() => {
      if (forum !== F || !F.units.length) return;
      if (card && card.key === 'f:' + F.id && cardHas(F.units)) return;
      if (card && card.key === 'f:' + F.id && card.touched && Date.now() - card.lastStroke < 2500) { scheduleCard(); return; }
      const dec = F.units.find((u) => u.kind === 'decision');
      const venue = (D.headerItems(document).find((x) => x.kind === 'venue') || {}).el;
      mountCard('f:' + F.id, F.units, { forum: F.id, page: 'forum', title: paperTitle(), outcome: dec ? dec.outcome : 'unknown',
        topPrize: dec ? topPrizeFor(dec.text, F.decision && F.decision.from, venue ? venue.textContent : '') : '', onUnit: (u) => openForumUnit(forum, u) });
    }, delay);
  }
  function openForumUnit(forum, u) {
    if (forum !== F) return;
    F.open.add(u.id);
    if (u.kind === 'score') {
      remember(F.id, 'score', u.nid, u.raw);
      const e = F.scores.get(u.nid);
      if (e) e.els.forEach((x) => mark(x, 'open', 'score'));
    } else {
      remember(F.id, 'decision', null, u.text);
      F.decisionOpen = true;
      document.querySelectorAll('.note[data-orsc-kind="decision"], .note[data-orsc-kind="meta"]').forEach((x) => mark(x, 'open'));
      scanHeader();
    }
  }
  function paperTitle() {
    const h = document.querySelector('.forum-title .citation_title, .forum-title h2');
    return h ? (h.textContent || '').trim() : '';
  }

  // When the replies have settled and nothing states a result, give the header and meta review back.
  function scheduleSettle() {
    if (!F || F.decision || F.noDecision) return;
    clearTimeout(F.settleTimer);
    if (F.sawNote) F.settleTimer = setTimeout(releaseNoDecision, 2200);
    else if (!F.hardTimer && document.querySelector('.forum-note, .forum-title')) F.hardTimer = setTimeout(() => { if (!F.sawNote) releaseNoDecision(); }, 8000);
  }
  function releaseNoDecision() {
    if (!F || F.decision) return;
    syncForum();
    if (F.decision) return;
    F.noDecision = true;
    scanHeader();
    document.querySelectorAll('.note[data-orsc="cover"][data-orsc-kind="meta"]').forEach((e) => mark(e, 'ok'));
  }
  function scanForum() {
    if (!F) return;
    document.querySelectorAll('.note').forEach(scanNote);
    syncForum();
    scheduleSettle();
  }

  // ============================================================ Author Console (one row per paper)
  let C = null; // { rows: Map(forum -> row), open: Set("forum|unit") }
  const newConsole = () => ({ rows: new Map(), open: new Set() });
  function scanConsole() {
    if (!C) return;
    for (const r of D.consoleRows(document)) {
      r.el.setAttribute('data-orsc-row', r.forum);
      let covered = 0;
      r.reviews.forEach((rv) => {
        rv.raw = rv.mark ? rv.mark.text : '';
        if (!rv.mark || !settings.coverScores) { mark(rv.el, 'ok'); return; }
        const st = seenMark(r.forum, rv.id, rv.raw);
        rv.was = st && st !== 'same' ? st : '';
        if (st === 'same' || C.open.has(r.forum + '|s_' + rv.id)) mark(rv.el, 'open', 'row');
        else { covered += 1; mark(rv.el, 'cover', 'row', veilText('veil_score', prettyLabel(rv.mark.label) || 'Rating')); }
      });
      r.avg.forEach((e) => mark(e, covered ? 'cover' : 'open', 'avg', veilText('veil_avg')));
      r.dtext = D.consoleDecision(r.decision);
      r.dOpen = !r.dtext || C.open.has(r.forum + '|decision') || seenDecision(r.forum, r.dtext);
      const wasShut = (e) => ['cover', 'open'].includes(e.getAttribute('data-orsc'));
      r.decision.forEach((e) => (r.dOpen ? mark(e, wasShut(e) ? 'open' : 'ok') : mark(e, 'cover', 'row', veilText('veil_row'))));
      r.venue.forEach((e) => (r.dOpen ? mark(e, wasShut(e) ? 'open' : 'ok') : mark(e, 'cover', 'tag', veilText('veil_venue'))));
      C.rows.set(r.forum, r);
    }
  }
  function openRowCard(forum) {
    const r = C && C.rows.get(forum);
    if (!r) return;
    const units = [];
    r.reviews.forEach((rv, i) => {
      if (rv.mark && rv.el.getAttribute('data-orsc') === 'cover')
        units.push({ id: 's_' + rv.id, nid: rv.id, kind: 'score', label: ORSC.en('label_review', { n: i + 1 }), labelSub: ORSC.zh('label_review', { n: i + 1 }),
          text: rv.mark.prev ? rv.mark.prev + '→' + rv.raw : rv.raw, raw: rv.raw, was: rv.was });
    });
    const outcome = r.dtext ? D.outcomeOf(r.dtext) : 'unknown';
    if (r.dtext && !r.dOpen) units.push({ id: 'decision', kind: 'decision', label: ORSC.en('label_decision'), labelSub: ORSC.zh('label_decision'), text: r.dtext, outcome });
    if (!units.length) return;
    if (card && card.key === 'c:' + forum && cardHas(units)) { showCard(); return; }
    mountCard('c:' + forum, units, { forum, page: 'console', title: r.title, outcome, topPrize: topPrizeFor(r.dtext, 'console', r.decision.map((e) => e.textContent).join(' ')),
      onUnit: (u) => openConsoleUnit(forum, u) });
    showCard();
  }
  function openConsoleUnit(forum, u) {
    if (!C) return;
    C.open.add(forum + '|' + u.id);
    remember(forum, u.kind === 'score' ? 'score' : 'decision', u.nid, u.kind === 'score' ? u.raw : u.text);
    scanConsole();
  }

  // ------------------------------------------------------------ pressing a cover brings the card forward
  document.addEventListener('click', (ev) => {
    const n = ev.target && ev.target.closest && ev.target.closest('[data-orsc="cover"]');
    if (!n) return;
    ev.preventDefault(); ev.stopPropagation();
    if (C) { const row = n.closest('[data-orsc-row]'); if (row) openRowCard(row.getAttribute('data-orsc-row')); }
    else showCard();
  }, true);

  // ------------------------------------------------------------ page changes (client-side routing)
  let href = location.href;
  let kind = null;
  function start() {
    kind = pageKind();
    arm(kind);
    F = kind === 'forum' ? newForum() : null;
    C = kind === 'console' ? newConsole() : null;
    scanAll();
  }
  function scanAll() {
    if (F) scanForum();
    if (C) scanConsole();
  }
  function onUrlMaybeChanged() {
    if (location.href === href) return;
    const prevKind = kind, prevC = C;
    href = location.href;
    if (prevKind === 'console' && D.pageKind(href) === 'console' && prevC) { scanConsole(); return; } // same list, other tab
    removeCard();
    if (F) { clearTimeout(F.settleTimer); clearTimeout(F.hardTimer); clearTimeout(F.cardTimer); }
    clearMarks();
    start();
  }
  window.addEventListener('popstate', onUrlMaybeChanged);
  setInterval(onUrlMaybeChanged, 300);

  // fail closed from the very first moment (settings arrive a few ms later)
  kind = D.pageKind(location.href);
  arm(kind);
  if (kind === 'forum') F = newForum();
  if (kind === 'console') C = newConsole();

  // ------------------------------------------------------------ observer (callbacks run before the next paint)
  let consoleQueued = false;
  const mo = new MutationObserver((muts) => {
    if (location.href !== href) onUrlMaybeChanged();
    if (C) {
      for (const m of muts) {
        const t = m.target.nodeType === 1 ? m.target : m.target.parentElement;
        if (t && t.closest && t.closest('#orsc-host')) continue;
        consoleQueued = true; break;
      }
      if (consoleQueued) { consoleQueued = false; scanConsole(); }
      return;
    }
    if (!F) return;
    const notes = new Set();
    let header = false;
    for (const m of muts) {
      const t = m.target.nodeType === 1 ? m.target : m.target.parentElement;
      if (t) {
        const n = t.closest && t.closest('.note'); if (n) notes.add(n);
        if (t.closest && t.closest('.forum-meta')) header = true;
      }
      for (const a of m.addedNodes || []) {
        if (a.nodeType !== 1) continue;
        if (a.matches('.note')) notes.add(a);
        a.querySelectorAll && a.querySelectorAll('.note').forEach((x) => notes.add(x));
        if (a.matches('.forum-meta, .forum-meta *') || (a.querySelector && a.querySelector('.forum-meta'))) header = true;
      }
    }
    notes.forEach(scanNote);
    if (notes.size || header) syncForum();
    if (notes.size || header || !F.sawNote) scheduleSettle();
  });
  mo.observe(html, { childList: true, subtree: true, characterData: true });
  // If the site rewrites <html class>, put the marker back at once (covers do not depend on it; fail-closed does).
  new MutationObserver(() => {
    if (kind === 'forum' && !html.classList.contains('orsc-armed')) arm(kind);
    if (kind === 'console' && !html.classList.contains('orsc-armed-c')) arm(kind);
  }).observe(html, { attributes: true, attributeFilter: ['class'] });

  // ------------------------------------------------------------ settings
  function save(obj) { if (hasChrome) chrome.storage.local.set(obj).catch(() => {}); }
  function pushHistory(rec) {
    if (!hasChrome) return;
    chrome.storage.local.get('history').then(({ history }) => {
      const h = Array.isArray(history) ? history : [];
      h.push(rec); while (h.length > 200) h.shift();
      chrome.storage.local.set({ history: h });
    }).catch(() => {});
  }
  function applySettings() {
    if (sound) sound.setEnabled(settings.sound);
    removeCard(); clearMarks();
    if (F) { clearTimeout(F.settleTimer); clearTimeout(F.hardTimer); clearTimeout(F.cardTimer); }
    start();
  }
  if (hasChrome) {
    chrome.storage.local.get(['settings', 'revealed', 'seen', 'music']).then((st) => {
      settings = Object.assign({}, DEFAULTS, st.settings || {});
      legacy = st.revealed || {};
      seen = st.seen || {};
      if (st.music && st.music.b64) { try { musicBuf = ORSC.b64ToBuf(st.music.b64); } catch (_) { musicBuf = null; } }
      applySettings();
    }).catch(() => applySettings());
    chrome.storage.onChanged.addListener((ch, area) => {
      if (area !== 'local') return;
      if (ch.settings) { settings = Object.assign({}, DEFAULTS, ch.settings.newValue || {}); applySettings(); }
      if (ch.revealed) legacy = ch.revealed.newValue || {};
      if (ch.seen && !card) seen = ch.seen.newValue || {};
      if (ch.music) {
        const m = ch.music.newValue;
        musicBuf = m && m.b64 ? ORSC.b64ToBuf(m.b64) : null;
        if (sound) sound.setOwnMusic(settings.ownMusicOn !== 'off' ? musicBuf : null);
      }
    });
  }
  document.addEventListener('DOMContentLoaded', () => { if (F || C) scanAll(); });
})();
