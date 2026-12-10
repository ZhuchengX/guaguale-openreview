/*
 * OpenReview 刮刮乐 — shared scratch-card core (used by the extension AND by sim_page/).
 * Classic script (no modules) so it runs as a Chrome content script and from file://.
 * Exposes globalThis.ORSC.
 *
 * Look: copied from a common US scratch-off ticket (purple-and-gold "Sparkling 7's" style of the California Lottery,
 * looked at in a browser on 2026-12-10, nothing saved): price in the top corner, the game name in big gold letters on the
 * left, a "YOUR NUMBERS" column of coated spots on the right (here: REVIEWER RATINGS), a "WINNING NUMBERS" box (here:
 * DECISION), a "WIN UP TO …" line, a HOW TO PLAY line, and a white strip with barcode and ticket number. No lottery logo,
 * game name or artwork is copied; everything is drawn here with CSS / canvas / inline SVG. English first, Chinese under it.
 *
 * Feel (default tool 'scraper'): the pointer becomes a small scraper that turns with the stroke; its blade is a thin
 * line (≈15 px × 3 px) stamped along the path; each pass removes only part of the coating, so a spot needs 2–3 passes;
 * coating flakes fly off. One press never reveals everything. tool:'coin' keeps the earlier round brush.
 *
 * Technique credits (ideas adapted, no code copied verbatim):
 *  - destination-out erasing + "% of cleared pixels" + finish threshold:
 *      Masth0/ScratchCard (MIT) src/ScratchCard.ts @b73847c; Porcupine021/scratch-it (Unlicense) @83d376e
 *  - draw between consecutive pointer positions so fast strokes do not leave dots: Construct forum thread
 *  - setPointerCapture so the stroke keeps going outside the card: tfe-svelte-templates ScratchToReveal notes
 *  - image as scratch cursor: Tuts+ "scratch card effect in vanilla JavaScript" (theirs is a static coin)
 *  - dust particles while scratching: idea from Spectrum UI "Scratch Card" on 21st.dev (Apache-2.0; source not read)
 * Licenses of the code projects above are kept in vendor/_adapted_from/.
 */
(function () {
  'use strict';
  const G = globalThis;
  if (G.ORSC && G.ORSC.__coreLoaded) return;
  const ORSC = (G.ORSC = G.ORSC || {});
  ORSC.__coreLoaded = true;
  ORSC.VERSION = '0.3.0';

  // ---------------------------------------------------------------- palette (also written to docs/assets/palette.json by tools/shoot_poster.mjs)
  ORSC.PALETTE = {
    purple: '#3B1A72', purple2: '#5B2A9E', purple3: '#24104A', gold: '#F7C948', gold2: '#C98F1C', goldDark: '#6B3E08',
    pink: '#F9D7E8', cream: '#FFF7E2', ink: '#2A1540', mute: '#CDB8F0', white: '#FFFFFF',
    coatA: '#6A35B5', coatB: '#4A2390', silverA: '#C9CCD2', accept: '#1D8A3A', reject: '#6F6A63',
  };
  const P = ORSC.PALETTE;

  // ---------------------------------------------------------------- the scraper tool (drawn here; also saved as docs/assets/scraper.svg)
  // 44×44 box, hotspot = middle of the blade edge (22, 40). Blade edge is horizontal in this drawing.
  ORSC.SCRAPER_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" width="44" height="44" viewBox="0 0 44 44">' +
    '<defs>' +
    '<linearGradient id="orscH" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#F0383E"/><stop offset=".55" stop-color="#D7141A"/><stop offset="1" stop-color="#8E0610"/></linearGradient>' +
    '<linearGradient id="orscB" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FBFCFD"/><stop offset=".5" stop-color="#D3D7DD"/><stop offset="1" stop-color="#9AA1AB"/></linearGradient>' +
    '<linearGradient id="orscF" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#FFE38A"/><stop offset=".5" stop-color="#F7C948"/><stop offset="1" stop-color="#B9831A"/></linearGradient>' +
    '</defs>' +
    '<rect x="16" y="2" width="12" height="21" rx="5" fill="url(#orscH)" stroke="#6E040B" stroke-width="1"/>' +
    '<rect x="18.2" y="4.5" width="2.2" height="15" rx="1.1" fill="#FFFFFF" opacity=".45"/>' +
    '<circle cx="22" cy="7" r="1.6" fill="#6E040B" opacity=".55"/>' +
    '<rect x="14.5" y="22" width="15" height="4" rx="1" fill="url(#orscF)" stroke="#8A5A0E" stroke-width=".8"/>' +
    '<path d="M15.5 26 L28.5 26 L33 39.6 L11 39.6 Z" fill="url(#orscB)" stroke="#5B626C" stroke-width="1" stroke-linejoin="round"/>' +
    '<path d="M17.5 28.5 L19.5 28.5 L16.5 37.5 L14.5 37.5 Z" fill="#FFFFFF" opacity=".55"/>' +
    '<rect x="11" y="39" width="22" height="1.6" fill="#4A5059"/>' +
    '</svg>';
  const TOOL_SIZE = 44, TOOL_HOT_X = 22, TOOL_HOT_Y = 40;

  // ---------------------------------------------------------------- styles
  ORSC.TICKET_CSS = `
.orsc-ticket{--pu:${P.purple};--pu2:${P.purple2};--pu3:${P.purple3};--gold:${P.gold};--gold2:${P.gold2};--gd:${P.goldDark};--pink:${P.pink};--cream:${P.cream};--ink:${P.ink};--mute:${P.mute};
  position:relative;width:var(--orsc-w,380px);box-sizing:border-box;font-family:"Helvetica Neue",Arial,-apple-system,"PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif;
  color:#fff;border-radius:12px;overflow:hidden;user-select:none;-webkit-user-select:none;line-height:1.25;text-align:left;
  background:
    radial-gradient(circle at 20% 30%,rgba(255,255,255,.6) 0 1.4px,transparent 2.4px) 0 0/44px 44px,
    radial-gradient(circle at 70% 70%,rgba(255,236,180,.5) 0 1px,transparent 2px) 0 0/29px 29px,
    radial-gradient(ellipse at 28% 26%,rgba(150,95,230,.75) 0%,rgba(150,95,230,0) 58%),
    linear-gradient(165deg,var(--pu2) 0%,var(--pu) 55%,var(--pu3) 100%);
  box-shadow:0 16px 36px rgba(20,0,40,.45),0 0 0 3px var(--gold) inset,0 0 0 5px var(--gd) inset}
.orsc-ticket *{box-sizing:border-box}
.orsc-alt{display:block;font-size:9.5px;font-weight:600;letter-spacing:0;opacity:.85;line-height:1.25}
.orsc-top{position:relative;display:flex;align-items:center;gap:8px;padding:9px 12px 0}
.orsc-price{display:flex;align-items:baseline;gap:4px;flex:0 0 auto}
.orsc-price b{font-size:21px;font-weight:900;color:#fff;-webkit-text-stroke:.6px var(--gd);text-shadow:0 2px 0 rgba(0,0,0,.35)}
.orsc-price span{font-size:10px;font-weight:800;color:#fff;opacity:.92}
.orsc-brand{flex:1;min-width:0;text-align:right;font-size:9.5px;font-weight:700;color:#fff;opacity:.9;line-height:1.2;padding-right:20px}
.orsc-brand .orsc-alt{font-size:8.5px}
.orsc-x{position:absolute;right:7px;top:7px;border:0;background:rgba(0,0,0,.3);color:#fff;font-size:14px;width:20px;height:20px;border-radius:50%;cursor:pointer;line-height:20px;padding:0}
.orsc-x:hover{background:rgba(0,0,0,.5)}
.orsc-main{display:grid;grid-template-columns:minmax(0,1fr) 190px;gap:8px;padding:6px 10px 6px 12px;align-items:start}
.orsc-art{position:relative;min-width:0;padding-top:2px}
.orsc-art::before{content:"\\2726";position:absolute;right:4px;top:52px;font-size:16px;color:#fff;text-shadow:0 0 8px #fff;opacity:.85}
.orsc-art::after{content:"\\2726";position:absolute;left:58%;top:6px;font-size:10px;color:#FFE9A6;text-shadow:0 0 6px #fff;opacity:.8}
.orsc-title{display:flex;flex-direction:column;line-height:.9;font-weight:900;text-transform:uppercase;font-family:"Arial Black","Helvetica Neue",Arial,sans-serif}
.orsc-t1,.orsc-t2{background:linear-gradient(180deg,#FFF8D6 0%,#FFE08A 28%,#F2B634 52%,#B9781A 78%,#FFE7A0 100%);-webkit-background-clip:text;background-clip:text;color:transparent;
  -webkit-text-stroke:.8px var(--gd);filter:drop-shadow(0 2px 0 rgba(20,0,40,.75)) drop-shadow(0 0 6px rgba(255,215,120,.45))}
.orsc-t1{font-size:22px;letter-spacing:.01em}
.orsc-t2{font-size:50px;letter-spacing:-.01em}
.orsc-title-sub{margin-top:5px;font-size:12px;font-weight:800;color:#FFE38A;letter-spacing:.14em}
.orsc-sub{margin:8px 0 0;font-size:10.5px;color:#EADCFF;line-height:1.3;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.orsc-prize{margin-top:10px;display:flex;flex-direction:column;line-height:1}
.orsc-prize small{font-size:12.5px;font-weight:900;color:#fff;-webkit-text-stroke:.3px var(--gd);text-shadow:0 2px 0 rgba(0,0,0,.4)}
.orsc-prize b{font-size:27px;font-weight:900;color:#FFD34D;-webkit-text-stroke:1px #7A1E00;text-shadow:0 3px 0 rgba(0,0,0,.4);font-family:"Arial Black","Helvetica Neue",Arial,sans-serif}
.orsc-prize .orsc-alt{margin-top:3px;color:#FFE9A6}
.orsc-play{display:flex;flex-direction:column;gap:5px;background:linear-gradient(180deg,#4A2390,#2E1460);border:2px solid var(--gold);border-radius:10px;padding:6px;box-shadow:0 0 0 1px var(--gd) inset}
.orsc-colhead{align-self:center;background:#fff;color:var(--pu);font-size:10px;font-weight:900;letter-spacing:.06em;border-radius:6px;padding:2px 9px 1px;text-align:center;line-height:1.15}
.orsc-colhead .orsc-alt{font-size:8.5px;color:#6B4BA8;opacity:1;font-weight:700}
.orsc-row{display:flex;flex-direction:column;gap:4px}
.orsc-cell{position:relative;display:grid;grid-template-columns:minmax(0,1fr) 80px;align-items:center;gap:6px}
.orsc-cell.big{grid-template-columns:minmax(0,1fr)}
.orsc-label{font-size:10.5px;font-weight:800;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:1.15;min-width:0}
.orsc-label .orsc-alt{font-size:8.5px;color:var(--mute);opacity:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.orsc-cell.big .orsc-label{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
.orsc-face{position:relative;height:38px;border-radius:7px;overflow:hidden;display:flex;flex-direction:column;align-items:center;justify-content:center;
  background:var(--pink);box-shadow:0 0 0 1px rgba(0,0,0,.25) inset}
.orsc-cell.big .orsc-face{height:62px;background:var(--cream)}
.orsc-text{font-weight:900;font-size:22px;line-height:1;font-variant-numeric:tabular-nums;white-space:nowrap;color:var(--ink);font-family:"Arial Black","Helvetica Neue",Arial,sans-serif}
.orsc-cap{font-size:7.5px;font-weight:800;letter-spacing:.1em;color:var(--ink);margin-top:2px;line-height:1}
.orsc-was{position:absolute;right:2px;top:2px;z-index:1;font-size:8.5px;font-weight:800;color:#fff;background:#D7141A;border-radius:999px;padding:0 4px;line-height:13px;white-space:nowrap}
.orsc-coat{position:absolute;inset:0;width:100%;height:100%;display:block;border-radius:7px;touch-action:none;transition:opacity .45s ease}
.orsc-ticket[data-tool="scraper"][data-mode="scratch"] .orsc-coat{cursor:none}
.orsc-ticket[data-tool="coin"][data-mode="scratch"] .orsc-coat{cursor:grab}
.orsc-cell.done .orsc-coat{opacity:0;pointer-events:none}
.orsc-cell.done{animation:orsc-pop .42s cubic-bezier(.2,1.6,.4,1)}
@keyframes orsc-pop{0%{transform:scale(1)}40%{transform:scale(1.06)}100%{transform:scale(1)}}
.orsc-face::after{content:"";position:absolute;inset:0;z-index:3;pointer-events:none;transform:translateX(-130%);
  background:linear-gradient(105deg,rgba(255,255,255,0) 30%,rgba(255,244,200,.95) 50%,rgba(255,255,255,0) 70%)}
.orsc-cell.done .orsc-face::after{animation:orsc-shine .75s ease .05s 1}
@keyframes orsc-shine{from{transform:translateX(-130%)}to{transform:translateX(130%)}}
.orsc-cell.done .orsc-text{animation:orsc-textpop .55s cubic-bezier(.2,1.6,.4,1)}
@keyframes orsc-textpop{0%{transform:scale(.7);text-shadow:0 0 0 rgba(247,201,72,0)}45%{transform:scale(1.16);text-shadow:0 0 14px rgba(247,201,72,.95)}100%{transform:scale(1);text-shadow:0 0 0 rgba(247,201,72,0)}}
.orsc-ticket .orsc-cell.locked .orsc-coat{cursor:not-allowed;filter:saturate(.25) brightness(.85)}
.orsc-lock{position:absolute;right:4px;top:3px;z-index:4;font-size:9px;font-weight:700;color:#3b2a55;background:rgba(255,255,255,.92);
  padding:1px 6px;border-radius:999px;pointer-events:none;white-space:nowrap;transition:opacity .3s;line-height:1.2}
.orsc-lock .orsc-alt{display:inline;margin-left:3px;font-size:8.5px}
.orsc-cell:not(.locked) .orsc-lock{opacity:0}
.orsc-rule{margin:0 12px;font-size:9.5px;line-height:1.3;color:#fff}
.orsc-rule b{color:#FFE38A;font-weight:900}
.orsc-rule .orsc-alt{font-size:9px;color:var(--mute);opacity:1}
.orsc-sec{display:flex;align-items:center;gap:8px;margin:7px 12px 0;padding:4px 6px;background:#fff;border-radius:5px;color:var(--ink)}
.orsc-sec-coat{flex:0 0 auto;min-width:88px;height:28px;padding:0 6px;border-radius:4px;display:flex;flex-direction:column;align-items:center;justify-content:center;line-height:1.05;
  font-size:9.5px;font-weight:900;letter-spacing:.04em;color:#3E434C;background:repeating-linear-gradient(45deg,#C6CAD1 0 4px,#DDE0E5 4px 8px);box-shadow:0 0 0 1px rgba(0,0,0,.1) inset}
.orsc-sec-coat .orsc-alt{font-size:8px;font-weight:700;color:#5b616b;opacity:1}
.orsc-barcode{flex:1 1 0;width:0;height:24px;min-width:0}
.orsc-serial{font:700 10px ui-monospace,Menlo,Consolas,monospace;color:var(--ink);white-space:nowrap}
.orsc-foot{display:flex;align-items:center;gap:8px;padding:7px 12px 10px;font-size:11px;color:#fff;min-height:30px}
.orsc-foot .orsc-hint{flex:1;line-height:1.25}
.orsc-foot .orsc-alt{color:var(--mute);opacity:1}
.orsc-btn{border:0;background:var(--gold);color:var(--pu3);font-weight:900;border-radius:999px;padding:6px 14px;font-size:13px;cursor:pointer;box-shadow:0 3px 0 var(--gd)}
.orsc-btn:active{transform:translateY(2px);box-shadow:0 1px 0 var(--gd)}
.orsc-btn .orsc-alt{font-size:9px}
.orsc-shownow{white-space:nowrap;animation:orscGlow 1.6s ease-in-out infinite}
@keyframes orscGlow{0%,100%{box-shadow:0 3px 0 var(--gd),0 0 0 0 rgba(247,201,72,.7)}50%{box-shadow:0 3px 0 var(--gd),0 0 0 7px rgba(247,201,72,0)}}
@media (prefers-reduced-motion:reduce){.orsc-shownow{animation:none}}
.orsc-link{border:0;background:transparent;color:#FFE38A;text-decoration:underline;cursor:pointer;font-size:11.5px;padding:0;text-align:right}
.orsc-link .orsc-alt{font-size:9px;color:var(--mute)}
.orsc-stamp{position:absolute;left:18px;top:228px;max-width:158px;text-align:center;line-height:1.05;padding:4px 10px;border:3px solid;border-radius:9px;font-weight:900;font-size:17px;letter-spacing:.06em;
  opacity:0;transform:rotate(-12deg) scale(.2);transition:opacity .3s,transform .38s cubic-bezier(.2,1.6,.4,1);pointer-events:none;background:rgba(255,255,255,.9);z-index:6;
  font-family:"Arial Black","Helvetica Neue",Arial,sans-serif}
.orsc-ticket.complete .orsc-stamp{opacity:.95;transform:rotate(-12deg) scale(1)}
.orsc-stamp::after{content:attr(data-sub);display:block;font-size:10px;letter-spacing:.2em;text-align:center;line-height:1.1;font-family:-apple-system,"PingFang SC",sans-serif}
.orsc-stamp.accept{color:${P.accept};border-color:${P.accept}}
.orsc-stamp.reject{color:${P.reject};border-color:${P.reject}}
.orsc-stamp.unknown{color:#6B3E08;border-color:#6B3E08}
.orsc-fx{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:5}
@media (prefers-reduced-motion:reduce){.orsc-cell.done,.orsc-cell.done .orsc-text,.orsc-cell.done .orsc-face::after{animation:none}.orsc-stamp{transition:none}.orsc-coat{transition:none}}
`;

  // ---------------------------------------------------------------- helpers
  const now = () => (G.performance && performance.now ? performance.now() : Date.now());
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  // element with the main (English) line and, if given, a smaller second-language (Chinese) line under it
  function bil(tag, cls, main, alt) {
    const e = el(tag, cls, main);
    if (alt) e.append(el('span', 'orsc-alt', alt));
    return e;
  }
  function hashStr(s) { let h = 2166136261; for (const ch of String(s)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
  ORSC.reduceMotion = function () {
    try { return G.matchMedia && G.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (_) { return false; }
  };

  // A made-up barcode drawn from the serial (decoration only; not any real symbology).
  ORSC.barcodeSVG = function (serial) {
    const rnd = mulberry32(hashStr(serial || 'ORSC'));
    let x = 0, bars = '';
    while (x < 200) { const w = 1 + Math.floor(rnd() * 3); if (rnd() < 0.62) bars += `<rect x="${x}" y="0" width="${w}" height="24"/>`; x += w + 1 + Math.floor(rnd() * 2); }
    return `<svg class="orsc-barcode" width="120" height="24" viewBox="0 0 200 24" preserveAspectRatio="none" aria-hidden="true"><g fill="${P.ink}">${bars}</g></svg>`;
  };

  // Paint the coating: printed latex like the ticket's — purple with sparkles; a score spot carries one gold star
  // medal, the wide decision spot a row of star medals and "SCRATCH HERE". Same seed for the same position, so accept
  // and reject cards look identical before scratching.
  function star(ctx, x, y, r, rot) {
    ctx.beginPath();
    for (let k = 0; k < 10; k++) {
      const a = rot + (k * Math.PI) / 5, rr = k % 2 ? r * 0.45 : r;
      ctx.lineTo(x + Math.sin(a) * rr, y - Math.cos(a) * rr);
    }
    ctx.closePath();
  }
  function medal(ctx, x, y, r, dpr) {
    const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
    g.addColorStop(0, '#FFF4C2'); g.addColorStop(0.45, P.gold); g.addColorStop(1, P.gold2);
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = 1.2 * dpr; ctx.strokeStyle = P.goldDark; ctx.stroke();
    ctx.fillStyle = P.purple; star(ctx, x, y + r * 0.05, r * 0.62, 0); ctx.fill();
  }
  function paintCoat(canvas, opts) {
    const dpr = Math.max(1, Math.min(3, G.devicePixelRatio || 1));
    const r = canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round((r.width || canvas.clientWidth || 100) * dpr));
    const h = Math.max(1, Math.round((r.height || canvas.clientHeight || 40) * dpr));
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, '#7A45C6'); g.addColorStop(0.45, P.coatA); g.addColorStop(0.55, '#8A5AD4'); g.addColorStop(1, P.coatB);
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    const rnd = mulberry32(opts.seed || 7);
    for (let i = 0; i < (w * h) / (60 * dpr); i++) { // latex grain
      ctx.fillStyle = rnd() < 0.5 ? 'rgba(255,255,255,.16)' : 'rgba(20,0,40,.14)';
      ctx.fillRect(rnd() * w, rnd() * h, dpr, dpr);
    }
    for (let i = 0; i < Math.max(3, (w * h) / (900 * dpr * dpr)); i++) { // sparkles
      const x = rnd() * w, y = rnd() * h, s = (1.2 + rnd() * 2.4) * dpr;
      ctx.fillStyle = rnd() < 0.7 ? 'rgba(255,255,255,.75)' : 'rgba(255,226,140,.8)';
      ctx.beginPath(); ctx.moveTo(x, y - s); ctx.lineTo(x + s * 0.3, y - s * 0.3); ctx.lineTo(x + s, y); ctx.lineTo(x + s * 0.3, y + s * 0.3);
      ctx.lineTo(x, y + s); ctx.lineTo(x - s * 0.3, y + s * 0.3); ctx.lineTo(x - s, y); ctx.lineTo(x - s * 0.3, y - s * 0.3); ctx.closePath(); ctx.fill();
    }
    if (opts.kind === 'wide') {
      const n = Math.max(3, Math.min(7, Math.round(w / (46 * dpr))));
      const rr = Math.min(h * 0.2, (w / n) * 0.3);
      ctx.globalAlpha = 0.55;
      for (let k = 0; k < n; k++) medal(ctx, (w / n) * (k + 0.5), h * 0.22, rr, dpr);
      ctx.globalAlpha = 1;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = `900 ${16 * dpr}px "Arial Black","Helvetica Neue",Arial,sans-serif`;
      ctx.lineWidth = 3.2 * dpr; ctx.strokeStyle = P.goldDark;
      ctx.strokeText(opts.center || '', w / 2, h * 0.6);
      ctx.fillStyle = '#FFE38A'; ctx.fillText(opts.center || '', w / 2, h * 0.6);
      if (opts.centerSub) {
        ctx.font = `800 ${9.5 * dpr}px -apple-system,"PingFang SC",sans-serif`;
        ctx.fillStyle = 'rgba(255,255,255,.88)'; ctx.fillText(opts.centerSub, w / 2, h * 0.84);
      }
    } else {
      medal(ctx, w / 2, h / 2, Math.min(h * 0.38, w * 0.3), dpr);
    }
    return { ctx, dpr };
  }

  // ---------------------------------------------------------------- ticket
  /**
   * Mount a ticket into `root` (an Element or ShadowRoot).
   * opts.units: [{id,label,text,kind:'score'|'decision'}] — decision units go in their own big row.
   * opts.mode: 'scratch' | 'instant'
   * opts.tool: 'scraper' (default, small scraper, several passes) | 'coin' (earlier round brush)
   * opts.order: 'free' | 'decision_last' (decision coat locked until all other units are revealed)
   *             | 'in_turn' (each Rating opens after the one before it, then the decision)
   * opts.offer: null | { values: ['0','2'], text } — after a revealed Rating shows one of these values, a "Show me now" button
   *             appears (once); pressing it reveals the rest. Logged as show_now_offer / show_now_click and in summary.showNow.
   * opts.outcome: 'accept' | 'reject' | 'unknown' — used only after the full reveal (stamp, sound, confetti)
   * opts.sound: a SoundKit from ORSC.createSoundKit(), or null
   * opts.onEvent(e), opts.onSample(s), opts.onComplete(summary)
   */
  ORSC.mountTicket = function (root, opts) {
    const tool = opts && opts.tool === 'coin' ? 'coin' : 'scraper';
    opts = Object.assign(
      { title: ORSC.en('title'), brand: ORSC.en('brand'), faceValue: '$0', rule: '', serial: '', subtitle: '', units: [], topPrize: null,
        mode: 'scratch', order: 'free', threshold: tool === 'coin' ? 0.55 : 0.68,
        brush: 17, blade: 15, bladeThick: 3, passAlpha: 0.6, particles: true,
        outcome: 'unknown', stampText: null, sound: null, celebrate: true, closable: false,
        skipText: ORSC.en('skip'), instantText: ORSC.en('instant') },
      opts || {}
    );
    opts.tool = tool;
    const doc = root.ownerDocument || document;
    if (!root.querySelector || !root.querySelector('style[data-orsc]')) {
      const st = doc.createElement('style'); st.setAttribute('data-orsc', '1'); st.textContent = ORSC.TICKET_CSS;
      root.appendChild(st);
    }
    const t0 = now();
    const startedAt = new Date().toISOString();
    const T = () => Math.round(now() - t0);
    const emit = (type, extra) => {
      const e = Object.assign({ type, t: T() }, extra || {});
      if (opts.onEvent) try { opts.onEvent(e); } catch (_) {}
      return e;
    };
    const reduce = ORSC.reduceMotion();

    const ticket = el('div', 'orsc-ticket');
    ticket.setAttribute('role', 'region');
    ticket.setAttribute('aria-label', opts.title);
    ticket.dataset.mode = opts.mode;
    ticket.dataset.tool = tool;
    const scoreUnits = opts.units.filter((u) => u.kind !== 'decision');
    const decUnits = opts.units.filter((u) => u.kind === 'decision');
    const subOf = (main, given) => (given != null ? given : ORSC.zhOf(main));

    // top strip: price, where it is from, a one-line tagline, close button
    const top = el('div', 'orsc-top');
    const price = el('div', 'orsc-price');
    price.append(el('b', '', opts.faceValue), el('span', '', 'OpenReview'));
    top.append(price, bil('div', 'orsc-brand', opts.brand, subOf(opts.brand, opts.brandSub)));
    let closeBtn = null;
    if (opts.closable) { closeBtn = el('button', 'orsc-x', '×'); closeBtn.title = ORSC.bi('close'); top.append(closeBtn); }
    ticket.append(top);

    const main = el('div', 'orsc-main');
    // left: the game name in big gold letters, the paper title, the top prize
    const art = el('div', 'orsc-art');
    const title = el('div', 'orsc-title');
    const words = String(opts.title).trim().split(/\s+/);
    if (words.length > 1) title.append(el('span', 'orsc-t1', words.slice(0, -1).join(' ')), el('span', 'orsc-t2', words[words.length - 1]));
    else title.append(el('span', 'orsc-t2', opts.title));
    art.append(title);
    const titleSub = subOf(opts.title, opts.titleSub);
    if (titleSub) art.append(el('div', 'orsc-title-sub', titleSub));
    if (opts.subtitle) art.append(el('p', 'orsc-sub', opts.subtitle));
    if (decUnits.length && opts.topPrize !== '') {
      const tp = opts.topPrize || ORSC.en('prize_oral');
      const prize = el('div', 'orsc-prize');
      prize.append(el('small', '', ORSC.en('win_up_to')), el('b', '', tp));
      if (ORSC.SHOW_ZH) prize.append(el('span', 'orsc-alt', ORSC.zh('win_up_to') + ' · ' + (ORSC.zhOf(tp) || tp)));
      art.append(prize);
    }
    main.append(art);

    // right: the play column ("YOUR NUMBERS" -> reviewer ratings, "WINNING NUMBERS" -> decision)
    const play = el('div', 'orsc-play');
    const rowS = el('div', 'orsc-row scores');
    const rowD = el('div', 'orsc-row');
    const head = (key) => bil('div', 'orsc-colhead', ORSC.en(key), ORSC.zh(key));
    if (scoreUnits.length) play.append(head('col_ratings'), rowS);
    if (decUnits.length) play.append(head(decUnits[0].label === ORSC.en('label_chair') ? 'col_meta' : 'col_decision'), rowD);
    main.append(play);
    ticket.append(main);

    const rule = el('p', 'orsc-rule');
    const ruleKey = opts.mode === 'instant' ? 'rule_instant'
      : !decUnits.length ? 'rule_scores' : scoreUnits.length ? (opts.order === 'in_turn' ? 'rule_turn' : opts.order === 'decision_last' ? 'rule_last' : 'rule_free') : 'rule_decision';
    const ruleMain = opts.rule || ORSC.en(ruleKey), ruleSub = opts.rule ? (opts.ruleSub || ORSC.zhOf(opts.rule)) : ORSC.zh(ruleKey);
    if (ORSC.en('rule_head')) rule.append(el('b', '', ORSC.en('rule_head') + ': '));
    rule.append(doc.createTextNode(ruleMain));
    if (ruleSub) rule.append(el('span', 'orsc-alt', ORSC.zh('rule_head') + '：' + ruleSub));
    ticket.append(rule);

    const sec = el('div', 'orsc-sec');
    sec.append(bil('div', 'orsc-sec-coat', ORSC.en('security'), ORSC.zh('security')));
    sec.insertAdjacentHTML('beforeend', ORSC.barcodeSVG(opts.serial));
    sec.append(el('span', 'orsc-serial', opts.serial));
    ticket.append(sec);

    const foot = el('div', 'orsc-foot');
    const hintKey = opts.mode === 'instant' ? 'hint_instant' : tool === 'scraper' ? 'hint_scraper' : 'hint_coin';
    const hint = bil('span', 'orsc-hint', ORSC.en(hintKey), ORSC.zh(hintKey));
    foot.append(hint);
    let instantBtn = null, skipBtn = null;
    if (opts.mode === 'instant') { instantBtn = bil('button', 'orsc-btn', opts.instantText, subOf(opts.instantText, opts.instantTextSub)); foot.append(instantBtn); }
    else if (opts.skipText) { skipBtn = bil('button', 'orsc-link', opts.skipText, subOf(opts.skipText, opts.skipTextSub)); foot.append(skipBtn); }
    ticket.append(foot);
    const stamp = el('div', 'orsc-stamp ' + opts.outcome, opts.stampText || '');
    const stampSub = () => subOf(opts.stampText || '', opts.stampTextSub);
    stamp.dataset.sub = stampSub();
    stamp.setAttribute('aria-hidden', 'true');
    ticket.append(stamp);
    const fx = el('canvas', 'orsc-fx');
    ticket.append(fx);
    root.appendChild(ticket);

    // build cells
    const cells = [];
    const mkCell = (u, idx, parent, big) => {
      const cell = el('div', 'orsc-cell' + (big ? ' big' : ''));
      cell.dataset.unit = u.id;
      const label = bil('div', 'orsc-label', u.label || '', u.labelSub != null ? u.labelSub : ORSC.zhOf(u.label || ''));
      const face = el('div', 'orsc-face');
      const text = el('span', 'orsc-text');
      for (const ch of String(u.text)) { const s = el('span', 'orsc-ch', ch); text.append(s); }
      face.append(text);
      const n = String(u.text).trim();
      if (!big && /^\d+$/.test(n) && +n <= 10) face.append(el('span', 'orsc-cap', ORSC.NUM_WORDS[+n]));
      if (u.was != null && u.was !== '') { const w = el('span', 'orsc-was', ORSC.en('was', { v: u.was })); w.title = ORSC.bi('was', { v: u.was }); face.append(w); }
      const coat = el('canvas', 'orsc-coat');
      coat.setAttribute('aria-label', (u.label || '') + ' · ' + ORSC.bi('coat_aria'));
      face.append(coat);
      const lockKey = opts.order === 'in_turn' && u.kind !== 'decision' ? 'lock_turn' : 'lock';
      const lock = bil('div', 'orsc-lock', ORSC.en(lockKey), ORSC.zh(lockKey));
      face.append(lock);
      cell.append(label, face);
      parent.append(cell);
      const c = { u, idx, cell, face, text, coat, ctx: null, dpr: 1, pct: 0, done: false, locked: false,
        firstTouch: null, firstLegible: null, revealT: null, mask: '', maskTrace: [], lastPctLogged: -1, strokes: 0 };
      cells.push(c);
      return c;
    };
    scoreUnits.forEach((u, i) => mkCell(u, i, rowS, false));
    decUnits.forEach((u, i) => mkCell(u, scoreUnits.length + i, rowD, true));

    // fit text inside its face (hidden under the coat, so no leak before scratching)
    const fit = (c) => {
      let fs = c.u.kind === 'decision' ? 24 : 22;
      c.text.style.fontSize = fs + 'px';
      const maxW = c.face.clientWidth - 14;
      let guard = 0;
      while (c.text.scrollWidth > maxW && fs > 11 && guard++ < 40) { fs -= 1; c.text.style.fontSize = fs + 'px'; }
    };

    const state = { complete: false, completeT: null, skipped: false, units: cells };
    const inTurn = opts.order === 'in_turn';
    const decisionLast = (opts.order === 'decision_last' || inTurn) && scoreUnits.length > 0;
    const updateLocks = () => {
      if (!decisionLast && !inTurn) return;
      const sc = cells.filter((c) => c.u.kind !== 'decision');
      const othersDone = sc.every((c) => c.done);
      cells.forEach((c) => {
        let lk = false;
        if (c.u.kind === 'decision') lk = decisionLast && !othersDone;
        else if (inTurn) { const i = sc.indexOf(c); lk = i > 0 && !sc[i - 1].done; }
        c.locked = lk && !c.done; c.cell.classList.toggle('locked', c.locked);
      });
    };
    // "Show me now": offered once, after a revealed Rating shows one of opts.offer.values
    const offerVals = opts.offer && Array.isArray(opts.offer.values) ? opts.offer.values.map((v) => String(v).trim()) : null;
    state.showNow = offerVals ? { values: offerVals, offered: false, step: null, unit: null, value: null, offerT: null, clicked: false, clickT: null, clickStep: null } : null;
    let offerBtn = null;
    const doneScores = () => cells.filter((x) => x.u.kind !== 'decision' && x.done).length;
    function maybeOffer(c, why) {
      if (!offerVals || state.complete || offerBtn || c.u.kind === 'decision') return;
      if (why === 'all' || why === 'instant' || why === 'skip' || why === 'show_now') return;
      const v = (String(c.u.text).trim().match(/^-?\d+(?:\.\d+)?/) || [''])[0];
      if (!v || !offerVals.includes(v)) return;
      const step = doneScores();
      Object.assign(state.showNow, { offered: true, step, unit: c.u.id, value: v, offerT: T() });
      offerBtn = bil('button', 'orsc-btn orsc-shownow', (opts.offer && opts.offer.text) || ORSC.en('show_now'), ORSC.zh('show_now'));
      foot.append(offerBtn);
      emit('show_now_offer', { u: c.u.id, step, value: v });
      offerBtn.addEventListener('click', () => {
        if (state.complete) return;
        if (opts.sound) try { opts.sound.unlock(); } catch (_) {}
        Object.assign(state.showNow, { clicked: true, clickT: T(), clickStep: doneScores() });
        emit('show_now_click', { step: state.showNow.clickStep });
        revealAll('show_now');
      });
    }
    const coatOpts = (c) => (c.u.kind === 'decision' ? { seed: 11 + c.idx * 17, kind: 'wide', center: ORSC.en('coat_center'), centerSub: ORSC.zh('coat_center') } : { seed: 11 + c.idx * 17, kind: 'spot' });
    const paintAll = () => {
      cells.forEach((c) => { fit(c); if (!c.done) { const p = paintCoat(c.coat, coatOpts(c)); c.ctx = p.ctx; c.dpr = p.dpr; } });
      sizeFx();
    };
    const raf = G.requestAnimationFrame ? G.requestAnimationFrame.bind(G) : (f) => setTimeout(f, 16);
    raf(() => { paintAll(); updateLocks(); emit('shown', { mode: opts.mode, order: opts.order, tool, threshold: opts.threshold, startedAt }); });

    // ------------------------------------------------ coating flakes (particles)
    const parts = [];
    let fxCtx = null, fxDpr = 1, fxRunning = false, lastFx = 0;
    function sizeFx() {
      fxDpr = Math.max(1, Math.min(3, G.devicePixelRatio || 1));
      const r = ticket.getBoundingClientRect();
      fx.width = Math.max(1, Math.round(r.width * fxDpr)); fx.height = Math.max(1, Math.round(r.height * fxDpr));
      fxCtx = fx.getContext('2d');
    }
    const FLAKE = ['#B9A3E3', '#8C6BCB', '#E6DDF7', '#C9CCD2', '#6A35B5', '#F7C948'];
    const flakeRnd = mulberry32(4242);
    function spawnFlakes(clientX, clientY, vx, vy, n) {
      if (reduce || !opts.particles || tool !== 'scraper' || !fxCtx) return;
      const r = ticket.getBoundingClientRect();
      for (let i = 0; i < n; i++) {
        if (parts.length > 160) parts.shift();
        const sp = 0.05 + flakeRnd() * 0.16;
        const ang = Math.atan2(-vy, -vx) + (flakeRnd() - 0.5) * 1.6;
        parts.push({ x: clientX - r.left + (flakeRnd() - 0.5) * 10, y: clientY - r.top + (flakeRnd() - 0.5) * 4,
          vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 0.06, life: 0, max: 420 + flakeRnd() * 520,
          s: 1 + flakeRnd() * 1.8, rot: flakeRnd() * 6.28, vr: (flakeRnd() - 0.5) * 0.02, c: FLAKE[Math.floor(flakeRnd() * FLAKE.length)] });
      }
      if (!fxRunning) { fxRunning = true; lastFx = now(); raf(stepFx); }
    }
    const SPARK = ['#F7C948', '#FFE38A', '#FFB21A', '#FFF6C8', '#D7141A'];
    function spawnSparkles(target, big) {
      if (reduce || !opts.particles || !fxCtx) return;
      const r = ticket.getBoundingClientRect(), b = target.getBoundingClientRect();
      const cx = b.left + b.width / 2 - r.left, cy = b.top + b.height / 2 - r.top;
      const n = big ? 26 : 12;
      for (let i = 0; i < n; i++) {
        if (parts.length > 200) parts.shift();
        const ang = flakeRnd() * Math.PI * 2, sp = (big ? 0.12 : 0.08) + flakeRnd() * 0.14;
        parts.push({ spark: true, x: cx + (flakeRnd() - 0.5) * b.width * 0.5, y: cy + (flakeRnd() - 0.5) * b.height * 0.4,
          vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 0.08, life: 0, max: 520 + flakeRnd() * 420,
          s: (big ? 2.4 : 1.8) + flakeRnd() * 2, rot: flakeRnd() * 6.28, vr: (flakeRnd() - 0.5) * 0.01, c: SPARK[Math.floor(flakeRnd() * SPARK.length)] });
      }
      if (!fxRunning) { fxRunning = true; lastFx = now(); raf(stepFx); }
    }
    function stepFx() {
      const tn = now(), dt = Math.min(48, tn - lastFx); lastFx = tn;
      fxCtx.setTransform(1, 0, 0, 1, 0, 0);
      fxCtx.clearRect(0, 0, fx.width, fx.height);
      fxCtx.setTransform(fxDpr, 0, 0, fxDpr, 0, 0);
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i];
        p.life += dt; if (p.life > p.max) { parts.splice(i, 1); continue; }
        p.vy += 0.0009 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
        fxCtx.save(); fxCtx.globalAlpha = Math.max(0, 1 - p.life / p.max); fxCtx.translate(p.x, p.y); fxCtx.rotate(p.rot);
        fxCtx.fillStyle = p.c;
        if (p.spark) { // four-point star
          const k = p.s, q = k * 0.32;
          fxCtx.beginPath(); fxCtx.moveTo(0, -k); fxCtx.lineTo(q, -q); fxCtx.lineTo(k, 0); fxCtx.lineTo(q, q); fxCtx.lineTo(0, k);
          fxCtx.lineTo(-q, q); fxCtx.lineTo(-k, 0); fxCtx.lineTo(-q, -q); fxCtx.closePath(); fxCtx.fill();
        } else fxCtx.fillRect(-p.s, -p.s * 0.6, p.s * 2, p.s * 1.2);
        fxCtx.restore();
      }
      if (parts.length) raf(stepFx); else { fxRunning = false; fxCtx.setTransform(1, 0, 0, 1, 0, 0); fxCtx.clearRect(0, 0, fx.width, fx.height); }
    }

    // ------------------------------------------------ the scraper cursor (a page-level element so it is never clipped)
    let toolEl = null, toolShown = false, toolAxis = -0.35, toolX = 0, toolY = 0, toolDown = false;
    let ax2c = Math.cos(2 * toolAxis), ax2s = Math.sin(2 * toolAxis);
    if (tool === 'scraper' && opts.mode === 'scratch') {
      toolEl = doc.createElement('div');
      toolEl.className = 'orsc-tool';
      toolEl.setAttribute('aria-hidden', 'true');
      toolEl.style.cssText = `position:fixed;left:0;top:0;width:${TOOL_SIZE}px;height:${TOOL_SIZE}px;pointer-events:none;z-index:2147483647;` +
        `display:none;transform-origin:${TOOL_HOT_X}px ${TOOL_HOT_Y}px;filter:drop-shadow(1px 3px 2px rgba(0,0,0,.35));will-change:transform;margin:0;padding:0;border:0;background:none`;
      toolEl.innerHTML = ORSC.SCRAPER_SVG;
      (doc.body || doc.documentElement).appendChild(toolEl);
    }
    function placeTool() {
      if (!toolEl) return;
      const deg = (toolAxis * 180) / Math.PI;
      toolEl.style.transform = `translate(${toolX - TOOL_HOT_X}px,${toolY - TOOL_HOT_Y}px) rotate(${deg.toFixed(1)}deg) scale(${toolDown ? 0.93 : 1})`;
      toolEl.dataset.angle = deg.toFixed(1);
    }
    function showTool(on, ev) {
      if (!toolEl) return;
      if (ev) { toolX = ev.clientX; toolY = ev.clientY; }
      toolShown = on; toolEl.style.display = on ? 'block' : 'none';
      if (on) placeTool();
    }
    // blade axis = perpendicular to the stroke, folded into (-90°, 90°] and smoothed (doubled-angle average)
    function steerTool(dx, dy) {
      if (Math.hypot(dx, dy) < 0.8) return;
      let a = Math.atan2(dy, dx) + Math.PI / 2;
      ax2c = ax2c * 0.65 + Math.cos(2 * a) * 0.35; ax2s = ax2s * 0.65 + Math.sin(2 * a) * 0.35;
      toolAxis = Math.atan2(ax2s, ax2c) / 2;
    }

    // ------------------------------------------------ coverage + per-character mask
    // a pixel counts as cleared when less than ~35% of the coating is left on it (the text reads clearly)
    const CLEAR_ALPHA = 90;
    function coverage(c) {
      if (!c.ctx || c.done) return { pct: c.done ? 1 : 0, mask: c.done ? String(c.u.text) : c.mask };
      const w = c.coat.width, h = c.coat.height;
      let data;
      try { data = c.ctx.getImageData(0, 0, w, h).data; } catch (_) { return { pct: c.pct, mask: c.mask }; }
      const step = Math.max(2, Math.round(3 * c.dpr));
      let clear = 0, tot = 0;
      for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) { tot++; if (data[(y * w + x) * 4 + 3] < CLEAR_ALPHA) clear++; }
      const pct = tot ? clear / tot : 0;
      const cr = c.coat.getBoundingClientRect();
      const sx = w / (cr.width || 1), sy = h / (cr.height || 1);
      let mask = '';
      for (const s of c.text.children) {
        const ch = s.textContent;
        if (ch.trim() === '') { mask += ch; continue; }
        const b = s.getBoundingClientRect();
        let seen = 0, n = 0;
        for (let iy = 1; iy <= 3; iy++) for (let ix = 1; ix <= 3; ix++) {
          const px = Math.round((b.left - cr.left + (b.width * ix) / 4) * sx);
          const py = Math.round((b.top - cr.top + (b.height * iy) / 4) * sy);
          if (px < 0 || py < 0 || px >= w || py >= h) { seen++; n++; continue; }
          n++; if (data[(py * w + px) * 4 + 3] < CLEAR_ALPHA) seen++;
        }
        mask += seen / n >= 0.6 ? ch : '·';
      }
      return { pct, mask };
    }

    function refresh(c) {
      const { pct, mask } = coverage(c);
      c.pct = pct;
      if (Math.abs(pct - c.lastPctLogged) >= 0.01) {
        c.lastPctLogged = pct;
        if (opts.onSample) try { opts.onSample({ t: T(), kind: 'pct', u: c.u.id, p: +pct.toFixed(3) }); } catch (_) {}
      }
      if (mask !== c.mask) {
        c.mask = mask; c.maskTrace.push([T(), mask]);
        const vis = [...mask].filter((x) => x.trim() && x !== '·').length;
        const tot = [...String(c.u.text)].filter((x) => x.trim()).length;
        if (c.firstLegible == null && tot && vis / tot >= 0.8) { c.firstLegible = T(); emit('unit_legible', { u: c.u.id, mask }); }
      }
      if (!c.done && pct >= opts.threshold) revealUnit(c, 'threshold');
    }

    // ------------------------------------------------ reveal
    function revealUnit(c, why, at) {
      if (c.done) return;
      c.done = true; c.revealT = at != null ? at : T(); c.pct = 1;
      if (c.firstTouch == null && why !== 'threshold') c.firstTouch = c.revealT;
      if (c.firstLegible == null) c.firstLegible = c.revealT;
      c.mask = String(c.u.text); c.maskTrace.push([c.revealT, c.mask]);
      c.cell.classList.add('done');
      c.cell.classList.remove('locked');
      emit('unit_reveal', { u: c.u.id, why, text: String(c.u.text) });
      if (why !== 'all' && why !== 'instant' && why !== 'skip' && why !== 'show_now') spawnSparkles(c.face, c.u.kind === 'decision');
      if (opts.sound && why !== 'all') try { opts.sound.tick(c.u.kind === 'decision'); } catch (_) {}
      updateLocks();
      if (cells.every((x) => x.done)) complete(why);
      else maybeOffer(c, why);
    }
    function complete(why) {
      if (state.complete) return;
      state.complete = true; state.completeT = T();
      ticket.classList.add('complete');
      showTool(false);
      if (opts.stampText) { stamp.textContent = opts.stampText; stamp.dataset.sub = stampSub(); }
      hint.textContent = '';
      hint.append(doc.createTextNode(opts.doneHint || ORSC.en('hint_done')));
      { const z = opts.doneHint ? ORSC.zhOf(opts.doneHint) : ORSC.zh('hint_done'); if (z) hint.append(el('span', 'orsc-alt', z)); }
      if (skipBtn) skipBtn.remove();
      if (offerBtn) offerBtn.remove();
      if (instantBtn) instantBtn.remove();
      if (opts.sound) try { opts.sound.scratchStop(); opts.sound.final(opts.outcome); } catch (_) {}
      if (opts.celebrate && opts.outcome === 'accept') ORSC.celebrate(ticket);
      const summary = ORSC.summarize(state, opts, startedAt);
      emit('complete', { why });
      if (opts.onComplete) try { opts.onComplete(summary); } catch (_) {}
    }
    function revealAll(why) {
      if (state.complete) return;
      if (why === 'skip') state.skipped = true;
      const at = T(); // one timestamp for every cell revealed together (一次全显示 / 直接看)
      cells.forEach((c) => { if (!c.done) revealUnit(c, why === 'instant' || why === 'skip' || why === 'show_now' ? why : 'all', at); });
      complete(why);
    }

    // ------------------------------------------------ pointer / scratching
    if (opts.mode === 'scratch') {
      cells.forEach((c) => {
        let drawing = false, last = null, lastSampleT = -1e9, lastMoveT = 0, pendingRefresh = false;
        const rnd = mulberry32(97 + c.idx);
        const pos = (ev) => {
          const r = c.coat.getBoundingClientRect();
          return { x: (ev.clientX - r.left) * (c.coat.width / r.width), y: (ev.clientY - r.top) * (c.coat.height / r.height),
            nx: (ev.clientX - r.left) / r.width, ny: (ev.clientY - r.top) / r.height, cx: ev.clientX, cy: ev.clientY };
        };
        // coin: round soft brush (earlier behaviour)
        const strokeCoin = (a, b) => {
          const ctx = c.ctx; const rad = opts.brush * c.dpr;
          ctx.save();
          ctx.globalCompositeOperation = 'destination-out';
          ctx.shadowColor = 'rgba(0,0,0,1)'; ctx.shadowBlur = rad * 0.7;
          ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = rad * 1.5; ctx.strokeStyle = 'rgba(0,0,0,1)';
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x + 0.01, b.y); ctx.stroke();
          ctx.restore();
        };
        // scraper: stamp a thin blade along the path; each pass removes part of the coating; blade ends chip
        const stampBlade = (ctx, x, y) => {
          const d = c.dpr, L = opts.blade * d * (0.86 + 0.28 * rnd()), TH = opts.bladeThick * d;
          ctx.save();
          ctx.translate(x, y); ctx.rotate(toolAxis);
          ctx.globalAlpha = opts.passAlpha * (0.8 + 0.4 * rnd());
          ctx.fillRect(-L / 2, -TH / 2 + (rnd() - 0.5) * 0.8 * d, L, TH);
          if (rnd() < 0.3) {
            ctx.globalAlpha = 0.9;
            ctx.beginPath();
            ctx.arc((rnd() < 0.5 ? -1 : 1) * (L / 2) * (0.85 + 0.25 * rnd()), (rnd() - 0.5) * TH * 1.6, (0.6 + rnd() * 1.1) * d, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        };
        const strokeScraper = (a, b) => {
          const ctx = c.ctx;
          ctx.save();
          ctx.globalCompositeOperation = 'destination-out'; ctx.fillStyle = '#000';
          const len = Math.hypot(b.x - a.x, b.y - a.y);
          const gap = opts.bladeThick * c.dpr * 0.9;
          const n = Math.max(1, Math.ceil(len / gap));
          for (let i = 1; i <= n; i++) stampBlade(ctx, a.x + ((b.x - a.x) * i) / n, a.y + ((b.y - a.y) * i) / n);
          ctx.restore();
        };
        const stroke = (a, b, first) => {
          if (!c.ctx) return;
          if (tool === 'coin') strokeCoin(a, b);
          else if (first) { const ctx = c.ctx; ctx.save(); ctx.globalCompositeOperation = 'destination-out'; ctx.fillStyle = '#000'; stampBlade(ctx, a.x, a.y); ctx.restore(); }
          else strokeScraper(a, b);
        };
        const scheduleRefresh = () => {
          if (pendingRefresh) return; pendingRefresh = true;
          setTimeout(() => { pendingRefresh = false; refresh(c); }, 110);
        };
        c.coat.addEventListener('pointerenter', (ev) => { if (!c.done && !c.locked) showTool(true, ev); });
        c.coat.addEventListener('pointerleave', () => { if (!drawing) showTool(false); });
        c.coat.addEventListener('pointerdown', (ev) => {
          if (c.done) return;
          if (opts.sound) try { opts.sound.unlock(); } catch (_) {}
          if (c.locked) { emit('locked_touch', { u: c.u.id }); c.cell.animate && c.cell.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-4px)' }, { transform: 'translateX(4px)' }, { transform: 'translateX(0)' }], { duration: 220 }); return; }
          ev.preventDefault();
          try { c.coat.setPointerCapture(ev.pointerId); } catch (_) {}
          drawing = true; last = pos(ev); lastMoveT = now(); c.strokes++;
          toolDown = true; showTool(true, ev);
          if (c.firstTouch == null) { c.firstTouch = T(); emit('unit_first_touch', { u: c.u.id }); }
          emit('stroke_start', { u: c.u.id, x: +last.nx.toFixed(3), y: +last.ny.toFixed(3) });
          stroke(last, last, true);
          if (opts.sound) try { opts.sound.scratchStart(); } catch (_) {}
          scheduleRefresh();
        });
        c.coat.addEventListener('pointermove', (ev) => {
          if (toolEl && !c.done && !c.locked) { toolX = ev.clientX; toolY = ev.clientY; if (!toolShown) showTool(true, ev); }
          if (!drawing || c.done) { if (toolEl && toolShown) placeTool(); return; }
          const p = pos(ev);
          const tn = now(), dt = Math.max(1, tn - lastMoveT);
          const dxc = p.cx - (last.cx != null ? last.cx : p.cx), dyc = p.cy - (last.cy != null ? last.cy : p.cy);
          const v = Math.hypot(dxc, dyc) / dt; // px per ms (CSS px)
          if (tool === 'scraper') steerTool(dxc, dyc);
          stroke(last, p, false);
          placeTool();
          if (tool === 'scraper') spawnFlakes(p.cx, p.cy, dxc / dt, dyc / dt, Math.min(4, Math.ceil(Math.hypot(dxc, dyc) / 7)));
          if (opts.sound) try { opts.sound.scratchSpeed(v); } catch (_) {}
          if (tn - lastSampleT >= 40 && opts.onSample) {
            lastSampleT = tn;
            try { opts.onSample({ t: T(), kind: 'xy', u: c.u.id, x: +p.nx.toFixed(3), y: +p.ny.toFixed(3), v: +v.toFixed(3) }); } catch (_) {}
          }
          last = p; lastMoveT = tn;
          scheduleRefresh();
        });
        const end = (ev) => {
          if (!drawing) return;
          drawing = false; toolDown = false; placeTool();
          try { c.coat.releasePointerCapture(ev.pointerId); } catch (_) {}
          if (opts.sound) try { opts.sound.scratchStop(); } catch (_) {}
          emit('stroke_end', { u: c.u.id });
          refresh(c);
          const r = c.coat.getBoundingClientRect();
          if (ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom || c.done) showTool(false);
        };
        c.coat.addEventListener('pointerup', end);
        c.coat.addEventListener('pointercancel', end);
        c.coat.addEventListener('lostpointercapture', end);
      });
    } else {
      cells.forEach((c) => { c.coat.style.cursor = 'default'; });
    }
    if (instantBtn) instantBtn.addEventListener('click', () => { if (opts.sound) try { opts.sound.unlock(); } catch (_) {} emit('instant_click'); revealAll('instant'); });
    if (skipBtn) skipBtn.addEventListener('click', () => { if (opts.sound) try { opts.sound.unlock(); } catch (_) {} emit('skip_click'); revealAll('skip'); });
    if (closeBtn) closeBtn.addEventListener('click', () => { emit('close_click'); showTool(false); if (opts.onClose) opts.onClose(); });

    // repaint on resize (only coats not yet touched, so progress is never lost)
    let ro = null;
    if (G.ResizeObserver) {
      ro = new ResizeObserver(() => {
        cells.forEach((c) => { fit(c); if (!c.done && c.firstTouch == null) { const p = paintCoat(c.coat, coatOpts(c)); c.ctx = p.ctx; c.dpr = p.dpr; } });
        sizeFx();
      });
      ro.observe(ticket);
    }

    return {
      el: ticket,
      state,
      revealAll,
      destroy() { if (ro) ro.disconnect(); if (toolEl) toolEl.remove(); ticket.remove(); },
      summary: () => ORSC.summarize(state, opts, startedAt),
      debug: () => ({ tool, particles: parts.length, toolShown, toolAngle: +((toolAxis * 180) / Math.PI).toFixed(1), threshold: opts.threshold }),
    };
  };

  ORSC.summarize = function (state, opts, startedAt) {
    return {
      startedAt,
      mode: opts.mode,
      order: opts.order,
      tool: opts.tool || 'scraper',
      threshold: opts.threshold,
      complete: state.complete,
      completeT: state.completeT,
      skipped: state.skipped,
      showNow: state.showNow ? Object.assign({}, state.showNow) : null,
      units: state.units.map((c) => ({
        id: c.u.id, kind: c.u.kind || 'score', label: c.u.label, text: String(c.u.text),
        firstTouchT: c.firstTouch, firstLegibleT: c.firstLegible, revealT: c.revealT,
        finalPct: +c.pct.toFixed(3), strokes: c.strokes, maskTrace: c.maskTrace,
      })),
    };
  };

  // ---------------------------------------------------------------- confetti
  // canvas-confetti's default instance uses a Blob Web Worker (global option useWorker:true), which a page's CSP could
  // block inside a content script. Make our own instance on our own canvas with useWorker:false.
  let cannon = null, cannonCanvas = null, cannonTimer = null;
  function getCannon() {
    if (typeof G.confetti !== 'function' || typeof G.confetti.create !== 'function' || !document.body) return null;
    if (!cannonCanvas || !cannonCanvas.isConnected) {
      cannonCanvas = document.createElement('canvas');
      cannonCanvas.setAttribute('aria-hidden', 'true');
      cannonCanvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:2147483647';
      document.body.appendChild(cannonCanvas);
      cannon = G.confetti.create(cannonCanvas, { resize: true, useWorker: false });
    }
    clearTimeout(cannonTimer);
    cannonTimer = setTimeout(() => { try { cannon && cannon.reset(); } catch (_) {} if (cannonCanvas) cannonCanvas.remove(); cannonCanvas = null; cannon = null; }, 6000);
    return cannon;
  }
  ORSC.celebrate = function (anchorEl) {
    if (ORSC.reduceMotion()) return;
    const cf = getCannon();
    if (!cf) return;
    let ox = 0.5, oy = 0.6;
    try {
      const r = anchorEl.getBoundingClientRect();
      ox = (r.left + r.width / 2) / (G.innerWidth || 1); oy = (r.top + r.height * 0.45) / (G.innerHeight || 1);
    } catch (_) {}
    const colors = [P.gold, '#ffd56b', '#ffffff', P.purple2, P.pink, P.accept];
    const o = { colors, disableForReducedMotion: true };
    try {
      cf(Object.assign({ particleCount: 120, spread: 70, startVelocity: 38, origin: { x: ox, y: oy } }, o));
      setTimeout(() => cf(Object.assign({ particleCount: 60, angle: 60, spread: 55, origin: { x: Math.max(0, ox - 0.25), y: oy + 0.1 } }, o)), 180);
      setTimeout(() => cf(Object.assign({ particleCount: 60, angle: 120, spread: 55, origin: { x: Math.min(1, ox + 0.25), y: oy + 0.1 } }, o)), 300);
    } catch (_) {}
  };

  // ---------------------------------------------------------------- text frames for later model experiments
  /**
   * Turn the same units into a sequence of text frames, revealing units one after another
   * (scores first, decision last), `chunk` characters at a time, left to right.
   * Hidden units are shown as a fixed placeholder so their length does not leak before revealing starts.
   * Not an experiment — just the shared reveal protocol, so a model can later be fed the same steps.
   */
  ORSC.textSteps = function (units, chunk) {
    chunk = Math.max(1, chunk || 3);
    const ordered = units.filter((u) => u.kind !== 'decision').concat(units.filter((u) => u.kind === 'decision'));
    const shown = {}; ordered.forEach((u) => (shown[u.id] = 0));
    const render = () => ordered.map((u) => {
      const s = [...String(u.text)];
      const k = shown[u.id];
      const view = k === 0 ? '[未揭开]' : s.map((ch, i) => (i < k || !ch.trim() ? ch : '·')).join('');
      return { id: u.id, label: u.label, view };
    });
    const frames = [{ step: 0, units: render() }];
    ordered.forEach((u) => {
      const n = [...String(u.text)].length;
      while (shown[u.id] < n) { shown[u.id] = Math.min(n, shown[u.id] + chunk); frames.push({ step: frames.length, units: render() }); }
    });
    return frames;
  };
})();
