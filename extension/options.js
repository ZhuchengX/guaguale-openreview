(function () {
  'use strict';
  const ORSC = globalThis.ORSC;
  const $ = (id) => document.getElementById(id);
  const DEFAULTS = { enabled: true, coverMeta: true, coverScores: true, scoresFirst: true, sound: true, ownMusicOn: 'accept', remember: true };
  const KEYS = ['enabled', 'coverScores', 'scoresFirst', 'coverMeta', 'sound', 'remember'];
  const MAX_MB = 15;
  let settings = Object.assign({}, DEFAULTS);
  let musicBuf = null;
  let kit = null;

  // theme: dark by default, light toggle remembered locally
  try { if (localStorage.getItem('orscTheme') === 'light') document.documentElement.dataset.theme = 'light'; } catch (_) {}
  const syncThemeBtn = () => { $('theme').textContent = document.documentElement.dataset.theme === 'light' ? 'Dark' : 'Light'; };
  $('nameMain').textContent = ORSC.NAME.main; $('nameSub').textContent = ORSC.NAME.sub;
  syncThemeBtn();
  $('theme').onclick = () => {
    const t = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem('orscTheme', t); } catch (_) {}
    syncThemeBtn();
  };

  const save = () => chrome.storage.local.set({ settings });
  KEYS.forEach((k) => {
    $(k).addEventListener('change', () => { settings[k] = $(k).checked; save(); if (k === 'sound' && kit) kit.setEnabled(settings.sound); });
  });
  $('ownMusicOn').addEventListener('change', () => { settings.ownMusicOn = $('ownMusicOn').value; save(); kit = null; demo(); });

  $('musicFile').addEventListener('change', async () => {
    const f = $('musicFile').files[0];
    if (!f) return;
    if (f.size > MAX_MB * 1024 * 1024) { $('musicName').textContent = `Too large. Pick one under ${MAX_MB} MB.`; return; }
    const buf = await f.arrayBuffer();
    // check it decodes before saving
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      await ctx.decodeAudioData(buf.slice(0));
      ctx.close();
    } catch (_) { $('musicName').textContent = 'This file does not play. Try another one.'; return; }
    musicBuf = buf;
    await chrome.storage.local.set({ music: { name: f.name, size: f.size, b64: ORSC.bufToB64(buf) } });
    showMusic({ name: f.name, size: f.size });
    kit = null; demo();
  });
  $('musicTest').onclick = async () => {
    if (!musicBuf) return;
    const k = ORSC.createSoundKit({ enabled: true, ownMusic: musicBuf, ownMusicMaxSec: 8 });
    k.unlock(); await k.playOwnMusic();
  };
  $('musicClear').onclick = async () => { musicBuf = null; await chrome.storage.local.remove('music'); showMusic(null); kit = null; demo(); };
  function showMusic(m) {
    $('musicName').innerHTML = m ? `<span class="ok">Picked:</span> ${escapeHtml(m.name)} (${(m.size / 1048576).toFixed(1)} MB)` : 'None yet';
  }
  function escapeHtml(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]); }

  $('clearRevealed').onclick = async () => { await chrome.storage.local.set({ revealed: {}, seen: {} }); $('clearRevealed').textContent = 'Done'; };

  function renderHistory(h) {
    const ol = $('hist'); ol.innerHTML = '';
    const items = (h || []).slice(-20).reverse();
    $('histEmpty').style.display = items.length ? 'none' : '';
    for (const r of items) {
      const li = document.createElement('li');
      const when = new Date(r.startedAt).toLocaleString('en-GB', { hour12: false });
      const marks = Array.isArray(r.marks) && r.marks.length ? ' · ' + r.marks.join(' / ') : '';
      li.textContent = `${when}${marks}${r.decision ? ' · ' + r.decision : ''} · ${(r.ms / 1000).toFixed(1)} s${r.skipped ? ' (shown at once)' : ''}`;
      ol.append(li);
    }
  }

  // try-it ticket with a random fake result
  const FAKE = [['Accept (Oral)', 'accept'], ['Accept (Poster)', 'accept'], ['Reject', 'reject']];
  function demo() {
    const host = $('tryHost'); host.innerHTML = '';
    const [text, outcome] = FAKE[Math.floor(Math.random() * FAKE.length)];
    const marks = outcome === 'accept' ? ['8', '6', '8'] : ['5', '3', '6'];
    if (!kit) kit = ORSC.createSoundKit({ enabled: settings.sound, ownMusic: settings.ownMusicOn !== 'off' ? musicBuf : null, ownMusicOn: settings.ownMusicOn });
    ORSC.mountTicket(host, {
      serial: 'No. DEMO', subtitle: 'Made up, for trying only',
      units: marks.map((m, i) => ({ id: 'r' + (i + 1), label: ORSC.en('label_review', { n: i + 1 }), labelSub: ORSC.zh('label_review', { n: i + 1 }), text: m, kind: 'score' }))
        .concat([{ id: 'decision', label: ORSC.en('label_decision'), labelSub: ORSC.zh('label_decision'), text, kind: 'decision' }]),
      order: settings.scoresFirst ? 'decision_last' : 'free',
      outcome, stampText: ORSC.en('stamp_' + outcome), sound: settings.sound ? kit : null,
    });
  }
  $('again').onclick = demo;

  chrome.storage.local.get(['settings', 'music', 'history']).then((st) => {
    settings = Object.assign({}, DEFAULTS, st.settings || {});
    KEYS.forEach((k) => ($(k).checked = !!settings[k]));
    $('ownMusicOn').value = settings.ownMusicOn;
    if (st.music && st.music.b64) { musicBuf = ORSC.b64ToBuf(st.music.b64); showMusic(st.music); }
    renderHistory(st.history);
    demo();
  });
  chrome.storage.onChanged.addListener((ch) => { if (ch.history) renderHistory(ch.history.newValue); });
})();
