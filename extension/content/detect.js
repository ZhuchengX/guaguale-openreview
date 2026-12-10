/*
 * Find the parts of an OpenReview forum page that give away the decision.
 *
 * Page structure read (not copied) from openreview/openreview-web @1172362 (AGPL-3.0):
 *   components/forum/ForumReply.js : each reply is  <div class="note ..." data-id="ID">
 *        .heading h4 strong  = reply title (e.g. "Paper Decision")
 *        .subheading .invitation = reply type (prettyInvitationId: ".../-/Decision" -> "Decision", "Meta_Review" -> "Meta Review")
 *        .note-content-container .note-content > div > strong.note-content-field ("Decision:") + .note-content-value
 *        .note-replies  = nested replies (must be skipped when classifying the parent)
 *   components/forum/ForumNote.js  : .forum-meta > span.item with .glyphicon-folder-open = venue
 *        ("ICLR 2025 Oral" vs "Submitted to ICLR 2025"); .forum-meta > span.date.item shows "Published: ..." only for
 *        published (accepted) papers — both leak the result.
 * Decision rule follows PeerLens (MIT) model.js: reply type ends with "Decision" and has a decision field.
 * Review ratings such as "3: reject, not good enough" are NOT a decision; they are a reviewer's mark, covered one by one.
 *
 * Reviewer marks across venues (field names read from openreview/openreview-py @6a160cf, MIT; the page shows a field
 * name as prettyField(name), e.g. overall_assessment -> "Overall Assessment", and an option's description as its value):
 *   default review form ...... "Rating: 8: Top 50% of accepted papers, clear accept"      (stages/default_content.py)
 *   ACL ARR review / meta .... "Overall Assessment: 3.5 = Borderline Conference"            (stages/arr_content.py)
 *   TMLR reviewer verdict .... reply type "Official Recommendation", "Decision Recommendation: Leaning Accept"
 *   TMLR decision ............ reply type "Decision", "Recommendation: Accept with minor revision" (journal/invitation.py)
 *   TMLR header .............. "Accepted by TMLR" / "Rejected by TMLR" / "Under review for TMLR"
 *   not source-checked: "Overall Recommendation" (ICML-style), "Final Rating" + "Preliminary Rating" pairs; handled by the
 *   same generic rule — in a review, the mark is the first field, in priority order, whose value starts with a number.
 *
 * Author Console (components/webfield/AuthorConsole.js, NoteMetaReviewStatus.js, NoteSummary.js in openreview-web):
 *   /group?id=<venue>/Authors ; table.console-table rows: td .note-number | td NoteSummary (div.note, h4 a[href=/forum?id=],
 *   span.note-venue) | td .author-console-reviewer-progress (h4, ul.list-unstyled > li: <strong>Reviewer X:</strong>
 *   <span> Rating: 6 </span>/ Confidence: 4 <a href="/forum?id=…&noteId=…">Read …</a>; then a div "Average Rating: …")
 *   | td decision (h4 venue, h4 "Recommendation:", p strong text, or h4 "No Recommendation").
 *   Narrow screens: .author-console-mobile .mobile-paper-container with span.mobile-header "Reviews:" / "Decision:".
 */
(function () {
  'use strict';
  const G = globalThis;
  const ORSC = (G.ORSC = G.ORSC || {});
  const D = (ORSC.detect = {});

  const txt = (e) => (e ? (e.textContent || '').replace(/\s+/g, ' ').trim() : '');

  // own (non-nested) descendants of a reply
  function ownQuery(note, sel) {
    return [...note.querySelectorAll(sel)].filter((x) => x.closest('.note') === note);
  }

  D.isForumPath = function (loc) {
    try { const u = new URL(String(loc)); return /(^|\.)openreview\.net$/.test(u.hostname) && /^\/forum\b/.test(u.pathname); }
    catch (_) { return false; }
  };
  D.forumId = function (loc) {
    try { const u = new URL(String(loc)); return u.searchParams.get('id') || ''; } catch (_) { return ''; }
  };

  D.pageKind = function (loc) {
    try {
      const u = new URL(String(loc));
      if (!/(^|\.)openreview\.net$/.test(u.hostname)) return null;
      if (/^\/forum\b/.test(u.pathname)) return 'forum';
      if (/^\/group\b/.test(u.pathname) && /\/authors?$/i.test(u.searchParams.get('id') || '')) return 'console';
    } catch (_) {}
    return null;
  };

  const normLabel = (s) => String(s || '').replace(/[:：]\s*$/, '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  const NUM = /^\s*(-?\d+(?:\.\d+)?)(?=\s|[:=：,/]|$)/;
  // the reviewer's overall mark, best first
  const MARK_FIELDS = ['final rating', 'overall recommendation', 'overall assessment', 'rating', 'overall rating', 'overall score',
    'final recommendation', 'recommendation', 'decision recommendation', 'score', 'preliminary rating', 'initial rating'];
  const WORD_FIELDS = ['recommendation', 'decision recommendation', 'final recommendation'];
  const PREV_FIELDS = { 'final rating': ['preliminary rating', 'initial rating'], 'final recommendation': ['preliminary recommendation', 'initial recommendation'] };
  D.MARK_FIELDS = MARK_FIELDS;

  /** own fields of a reply: [{ label, value, el }] (el = the field's own <div>) */
  D.fields = function (note) {
    return ownQuery(note, '.note-content-field, .note_content_field').map((f) => {
      let v = f.nextElementSibling;
      while (v && !/note[-_]content[-_]value/.test(v.className || '')) v = v.nextElementSibling;
      const value = v ? txt(v) : txt(f.parentElement).slice(txt(f).length).trim();
      return { label: normLabel(txt(f)), value, el: f.parentElement };
    });
  };
  const shortMark = (label, value) => {
    const m = value.match(NUM);
    if (m) return m[1];
    if (WORD_FIELDS.includes(label) && value) return value.replace(/\s+/g, ' ').slice(0, 28);
    return '';
  };
  /** pick the overall mark from [{label, value, el}]: { label, text, prev, els } or null */
  D.pickMark = function (fields) {
    for (const want of MARK_FIELDS) {
      const f = fields.find((x) => x.label === want);
      if (!f) continue;
      const text = shortMark(f.label, f.value);
      if (!text) continue;
      const out = { label: f.label, text, prev: '', els: [f.el] };
      for (const pl of PREV_FIELDS[want] || []) {
        const p = fields.find((x) => x.label === pl);
        if (p) { out.els.push(p.el); const pt = shortMark(p.label, p.value); if (pt && pt !== text) out.prev = pt; break; }
      }
      return out;
    }
    return null;
  };
  D.reviewMark = (note) => D.pickMark(D.fields(note));

  /** 'decision' | 'meta' | 'review' (a reply that carries a reviewer's mark) | 'other' */
  D.classifyNote = function (note) {
    const inv = ownQuery(note, '.subheading .invitation').map(txt).join(' | ');
    const title = ownQuery(note, '.heading h4').map(txt).join(' | ');
    const fields = ownQuery(note, '.note-content-field, .note_content_field').map((e) => normLabel(txt(e)));
    if (/(^|\s|\|)decision(\s*\||$)/i.test(inv) || /^paper decision\b/i.test(title) || fields.includes('decision')) return 'decision';
    if (/meta[\s_-]?review/i.test(inv) || /meta[\s_-]?review/i.test(title) || fields.includes('metareview') || fields.includes('meta review')) return 'meta';
    if (/review|recommendation/i.test(inv + ' | ' + title) && !/comment|rebuttal|response/i.test(inv) && D.reviewMark(note)) return 'review';
    return 'other';
  };
  /** the overall mark in a meta review (ACL ARR "Overall Assessment", or a "Recommendation"), or '' */
  D.metaMark = function (note) {
    const fields = D.fields(note);
    for (const want of ['overall assessment', 'recommendation', 'final recommendation', 'rating']) {
      const f = fields.find((x) => x.label === want);
      if (f && f.value) { const m = f.value.match(NUM); return (m ? m[1] : f.value).replace(/\s+/g, ' ').slice(0, 60); }
    }
    return '';
  };

  /** text of the "Decision:" field of a decision reply (TMLR: "Recommendation:"), or '' */
  D.decisionText = function (note) {
    const fields = D.fields(note);
    for (const want of ['decision', 'recommendation', 'final decision']) {
      const f = fields.find((x) => x.label === want);
      if (f && f.value) return f.value.replace(/^(decision|recommendation)[:：]?\s*/i, '').slice(0, 80);
    }
    return '';
  };

  // ------------------------------------------------------------ Author Console (one row per paper)
  const forumOf = (a) => { try { return new URL(a.getAttribute('href'), 'https://openreview.net').searchParams.get('id') || ''; } catch (_) { return ''; } };
  const noteIdOf = (a) => { try { return new URL(a.getAttribute('href'), 'https://openreview.net').searchParams.get('noteId') || ''; } catch (_) { return ''; } };
  /** mark shown in one console review line: " Rating: 6 / Confidence: 4" */
  D.consoleMark = function (li) {
    const parts = [];
    for (const sp of li.querySelectorAll('span')) {
      const m = txt(sp).match(/^([^:：]+)[:：]\s*(.+)$/);
      if (m) parts.push({ label: normLabel(m[1]), value: m[2].trim(), el: sp });
    }
    if (!parts.length) { // fallback: read the line's own text
      const t = txt(li).replace(/^[^:]*:\s*/, '');
      t.split('/').forEach((seg) => { const m = seg.match(/^\s*([^:：]+)[:：]\s*(.+)$/); if (m) parts.push({ label: normLabel(m[1]), value: m[2].trim(), el: li }); });
    }
    const pick = D.pickMark(parts);
    if (pick) return pick;
    const first = parts.find((p) => p.label !== 'confidence' && NUM.test(p.value));
    return first ? { label: first.label, text: first.value.match(NUM)[1], prev: '', els: [first.el] } : null;
  };
  /** decision text inside a console decision area (elements), or '' ("No Recommendation" -> '') */
  D.consoleDecision = function (els) {
    let venue = '';
    for (const root of els) {
      const hs = [...(root.matches && root.matches('h4') ? [root] : []), ...root.querySelectorAll('h4')];
      for (const h of hs) {
        if (/^recommendation[:：]?$/i.test(txt(h))) {
          let p = h.nextElementSibling;
          while (p && !txt(p)) p = p.nextElementSibling;
          if (p) return txt(p).slice(0, 80);
        }
        if (!venue && h.querySelector('strong') && !/^no recommendation$/i.test(txt(h))) venue = txt(h);
      }
    }
    return D.outcomeOf(venue) !== 'unknown' ? venue.slice(0, 80) : '';
  };
  /** rows of the Author Console: [{ el, forum, title, reviews:[{el,id,name,mark}], avg:[el], decision:[el], venue:[el] }] */
  D.consoleRows = function (doc) {
    const rows = [];
    const add = (el, summary, progress, decisionEls) => {
      const link = summary && summary.querySelector('h4 a[href*="forum?id="]');
      const forum = link ? forumOf(link) : '';
      if (!forum || !progress) return;
      const reviews = [...progress.querySelectorAll('li')].map((li, i) => {
        const a = li.querySelector('a[href*="noteId="]');
        const name = txt(li.querySelector('strong')).replace(/[:：]$/, '');
        return { el: li, id: (a && noteIdOf(a)) || name || 'r' + i, name, mark: D.consoleMark(li) };
      });
      const avg = [...progress.children].filter((c) => c.tagName === 'DIV');
      rows.push({ el, forum, title: link ? txt(link) : '', reviews, avg, decision: decisionEls, venue: [...summary.querySelectorAll('.note-venue')] });
    };
    for (const tr of doc.querySelectorAll('tr')) {
      const progress = tr.querySelector(':scope > td .author-console-reviewer-progress');
      if (!progress) continue;
      const tds = [...tr.children].filter((c) => c.tagName === 'TD');
      add(tr, tr.querySelector(':scope > td .note'), progress, tds.length > 1 ? [tds[tds.length - 1]] : []);
    }
    for (const box of doc.querySelectorAll('.mobile-paper-container')) {
      const heads = [...box.children].filter((c) => c.classList.contains('mobile-header'));
      const decHead = heads.find((h) => /^decision[:：]?$/i.test(txt(h))) || heads[heads.length - 1];
      const after = [];
      for (let n = decHead ? decHead.nextElementSibling : null; n; n = n.nextElementSibling) if (!n.classList.contains('mobile-header')) after.push(n);
      add(box, box.querySelector(':scope > .note'), box.querySelector('.author-console-reviewer-progress'), after);
    }
    return rows;
  };

  /** venue item and date item in the main note header */
  D.headerItems = function (doc) {
    const out = [];
    for (const item of doc.querySelectorAll('.forum-meta .item')) {
      if (item.querySelector('.glyphicon-folder-open')) out.push({ el: item, kind: 'venue' });
      else if (item.classList.contains('date')) out.push({ el: item, kind: 'date' });
    }
    return out;
  };

  /** If the header's own text states a result ("ICLR 2025 Oral", "Desk Rejected", "Published: …"), return it. */
  D.headerResult = function (doc) {
    let venue = '', published = false;
    for (const { el, kind } of D.headerItems(doc)) {
      if (kind === 'venue') venue = txt(el);
      if (kind === 'date' && /^published\b/i.test(txt(el))) published = true;
    }
    const o = D.outcomeOf(venue);
    if (o !== 'unknown') return { text: venue.slice(0, 80), outcome: o, from: 'venue' };
    if (published) return { text: venue ? venue.slice(0, 80) : 'Published', outcome: 'unknown', from: 'date' };
    return null;
  };

  /** accept / reject / unknown, from a decision string or a venue string */
  D.outcomeOf = function (s) {
    s = String(s || '');
    if (/^(leaning|weak)\b/i.test(s)) return 'unknown';
    if (/desk[\s-]*reject|\breject/i.test(s)) return 'reject';
    if (/\baccept|\b(oral|spotlight|poster|notable)\b/i.test(s)) return 'accept';
    if (/withdraw/i.test(s)) return 'unknown';
    return 'unknown';
  };
})();
