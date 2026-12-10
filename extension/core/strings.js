/*
 * Every word a person sees on the card and in the page covers. English only by default (ORSC.SHOW_ZH turns the Chinese lines on).
 * English: OpenReview's own words where it has one (Rating, Reviewer, Decision, Meta Review, Venue, Accept, Oral …),
 * otherwise only the Longman Defining Vocabulary (about 2,000 common words). "scratch" is the one word the tool cannot
 * do without. Check: node tools/export_english.mjs --check (extra allowed words and reasons: tools/english_allow.txt).
 * Card layout follows a common US scratch-off ticket (layout only; no lottery logo, name or mark).
 */
(function () {
  'use strict';
  const ORSC = (globalThis.ORSC = globalThis.ORSC || {});

  // The name, and one plain English line under it. Change both with tools/set_name.mjs.
  ORSC.NAME = { main: '刮刮乐 · OpenReview', sub: 'Scratch card for OpenReview' }; // @name

  const S = {
    title: { en: 'Decision Day', zh: '录用刮刮乐' },
    brand: { en: 'Reveal your Decision', zh: '刮开见分晓' },
    win_up_to: { en: 'Top prize', zh: '最高奖' },
    prize_oral: { en: 'Oral', zh: '口头报告' },
    prize_accept: { en: 'Accept', zh: '录用' },
    col_ratings: { en: 'Ratings', zh: '审稿分' },
    col_decision: { en: 'Decision', zh: '录用结果' },
    col_meta: { en: 'Meta Review', zh: '元评审' },
    security: { en: 'Submission', zh: '投稿' },
    rule_head: { en: '', zh: '' },
    rule_free: { en: 'Reveal each Rating and the Decision.', zh: '刮开每个审稿分和录用结果。' },
    rule_last: { en: 'Reveal each Rating, then the Decision.', zh: '先刮审稿分，再刮录用结果。' },
    rule_turn: { en: 'Reveal the Ratings one by one, then the Decision.', zh: '按顺序刮审稿分，最后刮录用结果。' },
    rule_decision: { en: 'Reveal the Decision.', zh: '刮开录用结果。' },
    rule_scores: { en: 'Reveal each Rating.', zh: '刮开每位审稿人的分数。' },
    rule_instant: { en: 'Press Show all.', zh: '点「全部显示」。' },
    hint_scraper: { en: 'Drag to reveal.', zh: '按住拖动刮开' },
    hint_coin: { en: 'Drag to reveal.', zh: '按住拖动刮开' },
    hint_instant: { en: '', zh: '' },
    hint_done: { en: 'All revealed', zh: '已揭晓' },
    skip: { en: 'Show all', zh: '全部显示' },
    instant: { en: 'Show all', zh: '全部显示' },
    show_now: { en: 'Show me now', zh: '现在就看' },
    lock: { en: 'Ratings first', zh: '先刮审稿分' },
    lock_turn: { en: 'One by one', zh: '按顺序刮' },
    coat_center: { en: 'Reveal', zh: '刮开' },
    coat_aria: { en: 'Covered. Drag to reveal.', zh: '盖住了，拖动刮开' },
    label_review: { en: 'Reviewer {n}', zh: '审稿人 {n}' },
    label_decision: { en: 'Decision', zh: '录用结果' },
    label_chair: { en: 'Meta Review', zh: '元评审' },
    was: { en: 'was {v}', zh: '上次 {v}' },
    stamp_accept: { en: 'Accept', zh: '录用' },
    stamp_reject: { en: 'Reject', zh: '未录用' },
    stamp_unknown: { en: 'Revealed', zh: '已揭晓' },
    close: { en: 'Hide', zh: '收起' },
    see_below: { en: 'See below', zh: '见下方原文' },
    veil_decision: { en: 'Decision hidden. Reveal it on the card.', zh: '录用决定已遮住' },
    veil_meta: { en: 'Meta Review hidden', zh: '元评审已遮住' },
    veil_venue: { en: 'Venue hidden', zh: '会议结果已遮住' },
    veil_date: { en: 'Date hidden', zh: '日期已遮住' },
    veil_score: { en: '{f} hidden. Click to reveal.', zh: '{f} 已遮住' },
    veil_row: { en: 'Hidden. Click to reveal.', zh: '已遮住' },
    veil_avg: { en: 'Average Rating hidden', zh: '平均分已遮住' },
  };
  // the small words printed under a number on real scratch tickets
  ORSC.NUM_WORDS = ['ZERO', 'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE', 'TEN'];
  ORSC.S = S;
  // Chinese lines under the English are off: the card uses OpenReview's own English words only. Set true to show them.
  ORSC.SHOW_ZH = false;

  const fill = (s, vars) => String(s).replace(/\{(\w+)\}/g, (_, k) => (vars && k in vars ? vars[k] : ''));
  ORSC.zh = (key, vars) => (ORSC.SHOW_ZH ? fill((S[key] || { zh: key }).zh, vars) : '');
  ORSC.en = (key, vars) => fill((S[key] || { en: key }).en, vars);
  // the other language for a string from the table (also fills templates such as "Reviewer {n}"), or ''
  function other(text, from, to) {
    text = String(text || '');
    if (!text) return '';
    for (const v of Object.values(S)) {
      if (v[from] === text) return v[to];
      if (v[from].includes('{')) {
        const names = [];
        const rx = new RegExp('^' + v[from].replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\\?\{(\w+)\\?\}/g, (_, k) => { names.push(k); return '(.+?)'; }) + '$');
        const m = text.match(rx);
        if (m) { const vars = {}; names.forEach((k, i) => { vars[k] = m[i + 1]; }); return fill(v[to], vars); }
      }
    }
    return '';
  }
  ORSC.enOf = (zh) => other(zh, 'zh', 'en');
  ORSC.zhOf = (en) => (ORSC.SHOW_ZH ? other(en, 'en', 'zh') : '');
  /** "English · 中文" on one line */
  ORSC.bi = (key, vars, sep) => { const z = ORSC.zh(key, vars); return ORSC.en(key, vars) + (z ? (sep == null ? ' · ' : sep) + z : ''); };
})();
