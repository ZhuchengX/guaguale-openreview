/*
 * OpenReview 刮刮乐 — sound kit shared by the extension and sim_page/.
 * - scratch noise: white noise through a band-pass filter, loudness follows pointer speed (synthesised, no audio files)
 * - chimes: ZzFX (Frank Force, MIT) — vendored as lib/zzfx-lazy.js (ORSC_zzfx), AudioContext created on first press
 * - own music: an ArrayBuffer the user picked from their own disk (e.g. a song they own); played through Web Audio
 *   (decodeAudioData), not an <audio> URL, so the host page's CSP cannot block it. Nothing is bundled.
 */
(function () {
  'use strict';
  const G = globalThis;
  const ORSC = (G.ORSC = G.ORSC || {});

  ORSC.createSoundKit = function (opts) {
    opts = Object.assign({ enabled: true, volume: 0.8, ownMusic: null, ownMusicOn: 'accept', ownMusicMaxSec: 30 }, opts || {});
    let ctx = null, master = null, noise = null, noiseGain = null, filter = null, musicSrc = null, musicGain = null;
    let enabled = !!opts.enabled;
    let musicBuf = null, musicDecoding = null;

    function unlock() {
      if (!enabled) return null;
      if (!ctx) {
        const AC = G.AudioContext || G.webkitAudioContext;
        if (!AC) return null;
        ctx = new AC();
        master = ctx.createGain(); master.gain.value = opts.volume; master.connect(ctx.destination);
        // scratch noise chain
        const len = ctx.sampleRate;
        const buf = ctx.createBuffer(1, len, ctx.sampleRate);
        const d = buf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        filter = ctx.createBiquadFilter(); filter.type = 'bandpass'; filter.frequency.value = 3200; filter.Q.value = 0.8;
        noiseGain = ctx.createGain(); noiseGain.gain.value = 0;
        noise = ctx.createBufferSource(); noise.buffer = buf; noise.loop = true;
        noise.connect(filter); filter.connect(noiseGain); noiseGain.connect(master);
        noise.start();
      }
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      if (opts.ownMusic && !musicBuf && !musicDecoding) decodeMusic();
      return ctx;
    }
    function decodeMusic() {
      try {
        const copy = opts.ownMusic.slice(0);
        musicDecoding = ctx.decodeAudioData(copy).then((b) => { musicBuf = b; }).catch(() => { musicBuf = null; });
      } catch (_) { musicDecoding = null; }
    }
    function zz(...p) {
      if (!enabled || !ctx || typeof G.ORSC_zzfx !== 'function') return;
      try { G.ORSC_zzfx(ctx, master, ...p); } catch (_) {}
    }
    const kit = {
      get context() { return ctx; },
      isEnabled: () => enabled,
      setEnabled(b) { enabled = !!b; if (!enabled) kit.stopAll(); },
      setOwnMusic(arrayBuffer) { opts.ownMusic = arrayBuffer; musicBuf = null; musicDecoding = null; if (ctx && arrayBuffer) decodeMusic(); },
      unlock,
      scratchStart() { if (!enabled || !unlock()) return; noiseGain.gain.setTargetAtTime(0.06, ctx.currentTime, 0.02); },
      scratchSpeed(v) {
        if (!enabled || !ctx) return;
        const g = Math.min(0.42, 0.05 + v * 0.22);
        noiseGain.gain.setTargetAtTime(g, ctx.currentTime, 0.03);
        filter.frequency.setTargetAtTime(2600 + Math.min(2400, v * 1400), ctx.currentTime, 0.05);
      },
      scratchStop() { if (!ctx) return; noiseGain.gain.setTargetAtTime(0, ctx.currentTime, 0.05); },
      // small "tink" when one cell is uncovered
      tick(isDecision) { if (!unlock()) return; zz(0.35, 0, isDecision ? 1320 : 1760, 0, 0.01, 0.09, 0, 1.2); },
      // final chime: accept = rising 叮叮叮叮; reject = two soft low notes (no harsh buzzer); unknown = one note
      final(outcome) {
        if (!unlock()) return;
        const at = (ms, f) => setTimeout(() => f(), ms);
        if (outcome === 'accept') {
          [784, 988, 1175, 1568].forEach((f, i) => at(i * 95, () => zz(0.55, 0, f, 0, 0.03, 0.42, 0, 1.6)));
          at(420, () => zz(0.35, 0, 2093, 0, 0.02, 0.6, 0, 1.4, 0, 0, 0, 0, 0.09));
          if (opts.ownMusicOn === 'accept') at(650, () => kit.playOwnMusic());
        } else if (outcome === 'reject') {
          at(0, () => zz(0.45, 0, 392, 0.01, 0.05, 0.55, 1, 1.5));
          at(260, () => zz(0.4, 0, 330, 0.01, 0.06, 0.7, 1, 1.5));
          if (opts.ownMusicOn === 'any') at(650, () => kit.playOwnMusic());
        } else {
          zz(0.45, 0, 880, 0, 0.03, 0.4, 0, 1.4);
          if (opts.ownMusicOn === 'any') at(650, () => kit.playOwnMusic());
        }
      },
      async playOwnMusic() {
        if (!enabled || !opts.ownMusic || !unlock()) return false;
        if (!musicBuf && musicDecoding) await musicDecoding;
        if (!musicBuf) return false;
        kit.stopMusic();
        musicSrc = ctx.createBufferSource(); musicSrc.buffer = musicBuf;
        musicGain = ctx.createGain(); musicGain.gain.value = 0.9;
        musicSrc.connect(musicGain); musicGain.connect(master);
        const dur = Math.min(opts.ownMusicMaxSec, musicBuf.duration);
        const t = ctx.currentTime;
        musicGain.gain.setValueAtTime(0.9, t + Math.max(0, dur - 3));
        musicGain.gain.linearRampToValueAtTime(0.0001, t + dur);
        musicSrc.start(t, 0, dur);
        return true;
      },
      stopMusic() { try { if (musicSrc) musicSrc.stop(); } catch (_) {} musicSrc = null; },
      stopAll() { kit.scratchStop(); kit.stopMusic(); },
    };
    return kit;
  };

  // Base64 helpers for storing the user's own music file in chrome.storage.local
  ORSC.bufToB64 = function (buf) {
    const bytes = new Uint8Array(buf); let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  };
  ORSC.b64ToBuf = function (b64) {
    const s = atob(b64); const bytes = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
    return bytes.buffer;
  };
})();
