// Procedural paper: printed page texture (front + back), a deformable sheet
// that crumples into a faceted ball, and shredded strips.
//
// Crumple model (all evaluated per frame from precomputed per-vertex data, so
// every t is deterministic and there is no per-frame allocation):
//   1. wrinkle field  - a sum of straight ridge "tents" (d-cone like creases
//                       that fade out at their ends). Soft bumps early, sharp
//                       V creases later, so wrinkles visibly *sharpen*.
//   2. folds          - a seeded chain of bend deformers (flap folds from the
//                       hands' sides, corners, top/bottom, sometimes the middle).
//                       Each is an isometric bend with a rounded crease of
//                       radius r, applied in space, so later folds fold the
//                       already-folded layers together like real paper.
//   3. wrap           - the folded packet is bent around a sphere whose
//                       curvature grows (x first - hands squeeze from the
//                       sides - then y). Arc-length preserving, layers keep
//                       their order, no straight-line morph through the sheet.
//   4. crush          - radial compaction onto a seeded lumpy polyhedron of
//                       radius ~BALL_R, centred on the mesh origin at t = 1.
import * as THREE from 'three';
import { mulberry32, noise3, smoothstep, clamp } from './rng.js';

export const PAGE_W = 0.21;   // A5-ish book page scaled up to A4 so it reads on phones
export const PAGE_H = 0.297;
export const BALL_R = 0.034;

const TEX_W = 1024, TEX_H = 724; // two 512x724 pages side by side (front | back)
const PW = 512, PH = 724;
const SERIF = '"EB Garamond", Georgia, "Times New Roman", serif';

// ---------------------------------------------------------------- shared canvases
function mkCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

let grainCanvas = null;
function getGrain() {
  // neutral, multiplied over the paper tone: fine speckle + short fibres
  if (grainCanvas) return grainCanvas;
  const S = 256;
  grainCanvas = mkCanvas(S, S);
  const g = grainCanvas.getContext('2d');
  const img = g.createImageData(S, S);
  const rng = mulberry32(99);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const v = 243 + rng() * 12 - (rng() < 0.003 ? 30 : 0);
    d[i] = v; d[i + 1] = v; d[i + 2] = v; d[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  g.globalAlpha = 0.05;
  g.strokeStyle = '#6a5a40';
  g.lineWidth = 0.6;
  for (let k = 0; k < 220; k++) {
    const x = rng() * S, y = rng() * S, a = rng() * Math.PI, l = 3 + rng() * 9;
    g.beginPath(); g.moveTo(x, y);
    g.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + (rng() - 0.5) * 3, y + Math.sin(a) * l * 0.5 + (rng() - 0.5) * 3, x + Math.cos(a) * l, y + Math.sin(a) * l);
    g.stroke();
  }
  return grainCanvas;
}

let speckCanvas = null;
function getSpeck() {
  // alpha speckle used with destination-out to break up the ink (worn type,
  // uneven inking) - mostly transparent with sparse tiny holes
  if (speckCanvas) return speckCanvas;
  const S = 128;
  speckCanvas = mkCanvas(S, S);
  const g = speckCanvas.getContext('2d');
  const img = g.createImageData(S, S);
  const rng = mulberry32(4242);
  for (let i = 0; i < img.data.length; i += 4) {
    const r = rng();
    img.data[i + 3] = r < 0.05 ? 150 + rng() * 105 : r < 0.25 ? rng() * 60 : 0;
  }
  g.putImageData(img, 0, 0);
  return speckCanvas;
}

let fibreNormal = null;
function getFibreNormal() {
  // tangent-space normal map of paper fibre, shared by every sheet
  if (fibreNormal) return fibreNormal;
  const S = 256;
  const hc = mkCanvas(S, S);
  const g = hc.getContext('2d');
  const rng = mulberry32(777);
  g.fillStyle = '#808080'; g.fillRect(0, 0, S, S);
  for (let k = 0; k < 1400; k++) {
    const x = rng() * S, y = rng() * S, a = rng() * Math.PI * 2, l = 4 + rng() * 22;
    const v = rng() < 0.5 ? 160 + rng() * 60 : 40 + rng() * 60;
    g.strokeStyle = `rgba(${v | 0},${v | 0},${v | 0},${0.12 + rng() * 0.2})`;
    g.lineWidth = 0.6 + rng() * 1.4;
    g.beginPath(); g.moveTo(x, y);
    g.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + (rng() - 0.5) * 6, y + Math.sin(a) * l * 0.5 + (rng() - 0.5) * 6, x + Math.cos(a) * l, y + Math.sin(a) * l);
    g.stroke();
    // wrap around for tiling
    if (x > S - 30 || y > S - 30) { g.save(); g.translate(x > S - 30 ? -S : 0, y > S - 30 ? -S : 0); g.stroke(); g.restore(); }
  }
  const src = g.getImageData(0, 0, S, S).data;
  const out = g.createImageData(S, S);
  const hAt = (x, y) => src[(((y + S) % S) * S + ((x + S) % S)) * 4] / 255;
  const strength = 2.2;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const dx = (hAt(x + 1, y) - hAt(x - 1, y)) * strength;
      const dy = (hAt(x, y + 1) - hAt(x, y - 1)) * strength;
      const l = Math.hypot(dx, dy, 1);
      const o = (y * S + x) * 4;
      out.data[o] = (-dx / l * 0.5 + 0.5) * 255;
      out.data[o + 1] = (dy / l * 0.5 + 0.5) * 255;
      out.data[o + 2] = (1 / l * 0.5 + 0.5) * 255;
      out.data[o + 3] = 255;
    }
  }
  const nc = mkCanvas(S, S);
  nc.getContext('2d').putImageData(out, 0, 0);
  const tex = new THREE.CanvasTexture(nc);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 4.2);
  tex.colorSpace = THREE.NoColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  fibreNormal = tex;
  return tex;
}

let textCanvas = null, textCtx = null, blurCanvas = null, blurCtx = null;
function getTextLayer() {
  if (!textCanvas) {
    textCanvas = mkCanvas(TEX_W, TEX_H);
    textCtx = textCanvas.getContext('2d');
    blurCanvas = mkCanvas(TEX_W / 4, TEX_H / 4);
    blurCtx = blurCanvas.getContext('2d');
  }
  textCtx.setTransform(1, 0, 0, 1, 0, 0);
  textCtx.globalAlpha = 1;
  textCtx.globalCompositeOperation = 'source-over';
  textCtx.clearRect(0, 0, TEX_W, TEX_H);
  return textCtx;
}

// ---------------------------------------------------------------- typesetting
const INK = '#1e1915';
function setSpacing(ctx, px) { if ('letterSpacing' in ctx) ctx.letterSpacing = px + 'px'; }

// Split a word for hyphenation: prefer a vowel->consonant boundary.
const VOW = /[aeiouy]/i;
function hyphenSplit(ctx, word, room) {
  const core = word.replace(/[^A-Za-z]+$/, '');
  if (core.length < 5 || /[^A-Za-z]/.test(core)) return -1;
  // pass 0: between two consonants (VC|CV), pass 1: before a consonant (V|CV)
  for (let pass = 0; pass < 2; pass++) {
    for (let k = core.length - 2; k >= 2; k--) {
      const a = core[k - 1], b = core[k];
      if (VOW.test(b)) continue;
      if (pass === 0 ? VOW.test(a) : !VOW.test(a)) continue;
      if (!VOW.test(core.slice(0, k)) || !VOW.test(core.slice(k))) continue;
      if (/^(th|sh|ch|ph|wh|ck|ng)$/i.test(a + b)) continue; // keep digraphs together
      if (ctx.measureText(word.slice(0, k) + '-').width <= room) return k;
    }
  }
  return -1;
}

// Greedy line breaking with occasional hyphenation. Returns arrays of words.
function breakLines(ctx, words, widthFor, space) {
  const lines = [];
  let cur = [], curW = 0, li = 0;
  let maxW = widthFor(0);
  for (let wi = 0; wi < words.length; wi++) {
    let w = words[wi];
    const ww = ctx.measureText(w).width;
    const need = cur.length ? curW + space + ww : ww;
    if (need <= maxW || !cur.length) { cur.push(w); curW = need; continue; }
    // overflow: try to hyphenate if the line would be loose
    const room = maxW - curW - space;
    if (room > space * 2) {
      const k = hyphenSplit(ctx, w, room);
      if (k > 0) {
        cur.push(w.slice(0, k) + '-');
        lines.push(cur);
        li++; maxW = widthFor(li);
        w = w.slice(k);
        cur = [w]; curW = ctx.measureText(w).width;
        continue;
      }
    }
    lines.push(cur);
    li++; maxW = widthFor(li);
    cur = [w]; curW = ww;
  }
  if (cur.length) lines.push(cur);
  return lines;
}

// Justified line drawn word by word with subtle letterpress ink variance.
function drawLine(ctx, words, x, y, maxW, justify, rng, space) {
  let total = 0;
  const n = words.length;
  for (let i = 0; i < n; i++) total += ctx.measureText(words[i]).width;
  let gap = space;
  if (justify && n > 1) {
    gap = (maxW - total) / (n - 1);
    if (gap > space * 3.4) gap = space * 1.15; // hopeless line: leave it ragged
  }
  const lineInk = 0.9 + rng() * 0.1;
  let cx = x;
  for (let i = 0; i < n; i++) {
    const w = words[i];
    ctx.globalAlpha = lineInk * (rng() < 0.03 ? 0.84 + rng() * 0.1 : 0.94 + rng() * 0.06);
    ctx.fillText(w, cx, y + (rng() - 0.5) * 0.5);
    cx += ctx.measureText(w).width + gap;
  }
  ctx.globalAlpha = 1;
}

function ornament(ctx, cx, y, w, color) {
  ctx.save();
  ctx.strokeStyle = color; ctx.fillStyle = color;
  ctx.lineWidth = 0.9;
  ctx.beginPath(); ctx.moveTo(cx - w, y); ctx.lineTo(cx - 7, y); ctx.moveTo(cx + 7, y); ctx.lineTo(cx + w, y); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx, y - 4); ctx.lineTo(cx + 4.5, y); ctx.lineTo(cx, y + 4); ctx.lineTo(cx - 4.5, y); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.arc(cx - w - 3, y, 1.4, 0, Math.PI * 2); ctx.arc(cx + w + 3, y, 1.4, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

// Typeset one side's text into the (transparent) text layer.
function typesetSide(ctx, ox, book, page, side, rng) {
  const st = book.style || { age: 0.4, size: 18, chapterStyle: 0, folioTop: false, redHeads: false };
  const recto = side === 0;
  const inner = 58, outer = 46;
  const x0 = ox + (recto ? inner : outer);
  const x1 = ox + PW - (recto ? outer : inner);
  const maxW = x1 - x0;
  const cxp = (x0 + x1) / 2;
  const size = st.size;
  const LH = Math.round(size * 1.28 * 10) / 10;
  const body = `${size.toFixed(1)}px ${SERIF}`;
  const red = st.redHeads ? '#8f2b1c' : INK;
  // registration error of the second colour (whole sheet shifts together)
  const regX = st.redHeads ? (rng() - 0.5) * 2.4 : 0, regY = st.redHeads ? (rng() - 0.5) * 1.6 : 0;
  const opener = recto && !!page.chapter;
  ctx.fillStyle = INK;
  ctx.textBaseline = 'alphabetic';
  const folio = String(page.number + side);
  // ---- running head + folio
  if (!opener) {
    ctx.font = `13px ${SERIF}`;
    setSpacing(ctx, 2.2);
    ctx.textAlign = 'center';
    const head = (recto ? (page.runningHead || book.title) : book.author).toUpperCase();
    ctx.globalAlpha = 0.9;
    ctx.fillText(head, cxp, 40);
    setSpacing(ctx, 0);
    if (st.folioTop) {
      ctx.font = `15px ${SERIF}`;
      ctx.textAlign = recto ? 'right' : 'left';
      ctx.fillText(folio, recto ? x1 : x0, 40);
    }
    ctx.globalAlpha = 1;
  }
  if (opener || !st.folioTop) {
    ctx.font = `15px ${SERIF}`;
    ctx.textAlign = 'center';
    ctx.fillText(folio, cxp, PH - 30);
  }
  ctx.textAlign = 'left';

  let y = 82;
  // ---- chapter opener
  if (opener) {
    ctx.save();
    ctx.translate(regX, regY);
    ctx.fillStyle = red;
    ctx.textAlign = 'center';
    if (st.chapterStyle === 0) {
      y = 150;
      ctx.font = `15px ${SERIF}`;
      setSpacing(ctx, 4);
      ctx.fillText(('Chapter ' + page.chapterWord).toUpperCase(), cxp, y);
      setSpacing(ctx, 0);
      ornament(ctx, cxp, y + 18, 42, red);
      ctx.fillStyle = INK;
      ctx.font = `italic 25px ${SERIF}`;
      ctx.fillText(page.chapterTitle, cxp, y + 54);
      y += 92;
    } else if (st.chapterStyle === 1) {
      y = 140;
      ctx.font = `600 52px ${SERIF}`;
      ctx.fillText(String(page.chapterNum), cxp, y);
      ctx.fillStyle = INK;
      ctx.font = `italic 22px ${SERIF}`;
      ctx.fillText(page.chapterTitle, cxp, y + 40);
      ctx.fillRect(cxp - 18, y + 56, 36, 1);
      y += 92;
    } else {
      y = 130;
      ctx.font = `600 27px ${SERIF}`;
      ctx.fillText(page.chapter, cxp, y);
      ctx.fillStyle = INK;
      ctx.font = `italic 20px ${SERIF}`;
      ctx.fillText(page.chapterTitle, cxp, y + 30);
      ornament(ctx, cxp, y + 50, 30, red);
      y += 86;
    }
    ctx.restore();
    if (page.epigraph) {
      ctx.font = `italic ${(size - 2.5).toFixed(1)}px ${SERIF}`;
      const ew = maxW - 90;
      const elines = breakLines(ctx, page.epigraph.text.split(' '), () => ew, 4);
      ctx.globalAlpha = 0.92;
      for (let i = 0; i < elines.length && i < 4; i++) {
        drawLine(ctx, elines[i], x0 + 45, y, ew, i < elines.length - 1, rng, 4);
        y += LH - 3;
      }
      ctx.font = `${(size - 5).toFixed(1)}px ${SERIF}`;
      setSpacing(ctx, 1.2);
      ctx.textAlign = 'right';
      ctx.fillText('\u2014 ' + page.epigraph.source.toUpperCase(), x1 - 45, y + 3);
      setSpacing(ctx, 0);
      ctx.textAlign = 'left';
      ctx.globalAlpha = 1;
      y += LH + 10;
    }
    y += 6;
  }

  // ---- footnote (reserve room at the foot first)
  let bottom = PH - 62;
  const fn = page.footnote && page.footnote.side === side ? page.footnote : null;
  let fnLines = null;
  if (fn) {
    ctx.font = `${(size - 4.5).toFixed(1)}px ${SERIF}`;
    fnLines = breakLines(ctx, ('* ' + fn.text).split(' '), () => maxW, 3.5);
    if (fnLines.length > 3) fnLines.length = 3;
    bottom -= fnLines.length * (size - 2) + 16;
  }

  // ---- body text
  ctx.font = body;
  const space = ctx.measureText(' ').width;
  const indent = Math.round(size * 1.3);
  const paras = recto ? page.paragraphs : page.backParagraphs;
  const brk = page.sectionBreak && page.sectionBreak.side === side ? page.sectionBreak.at : -1;
  let noIndent = opener || !!page.chapter && false;
  let pi = 0;
  outer: for (; pi < paras.length; pi++) {
    let text = paras[pi];
    if (fn && fn.para === pi) text = text.replace(/([.!?\u2026\u201D])(\s|$)/, '$1*$2');
    if (pi === brk) {
      y += LH * 0.35;
      if (y > bottom - LH * 2) break;
      ctx.globalAlpha = 0.9;
      ctx.textAlign = 'center';
      ctx.fillText('*        *        *', cxp, y);
      ctx.textAlign = 'left';
      ctx.globalAlpha = 1;
      y += LH * 1.35;
      noIndent = true;
    }
    let words = text.split(' ');
    if (opener && pi === 0) {
      // drop cap over three lines + small caps lead-in
      const capCh = words[0].charAt(0) === '\u201C' ? words[0].charAt(1) : words[0].charAt(0);
      words[0] = words[0].replace(capCh, '');
      if (!words[0] || words[0] === '\u201C') words.shift();
      const capPx = Math.round((LH * 2 + size * 0.68) / 0.68);
      ctx.save();
      ctx.translate(regX, regY);
      ctx.fillStyle = red;
      ctx.font = `600 ${capPx}px ${SERIF}`;
      ctx.fillText(capCh, x0 - 2, y + LH * 2);
      const capW = ctx.measureText(capCh).width + 5;
      ctx.restore();
      // lead-in words in small caps on the first line
      const nLead = Math.min(words.length, 2 + Math.floor(rng() * 2));
      ctx.font = `${(size * 0.8).toFixed(1)}px ${SERIF}`;
      setSpacing(ctx, 1);
      let lx = x0 + capW;
      for (let i = 0; i < nLead; i++) {
        const w = words[i].toUpperCase();
        ctx.fillText(w, lx, y);
        lx += ctx.measureText(w).width + space;
      }
      setSpacing(ctx, 0);
      ctx.font = body;
      words = words.slice(nLead);
      const startX = lx - x0;
      const lines = breakLines(ctx, words, (i) => (i === 0 ? maxW - startX : i < 3 ? maxW - capW : maxW), space);
      for (let i = 0; i < lines.length; i++) {
        if (y > bottom) break outer;
        const lx0 = i === 0 ? x0 + startX : i < 3 ? x0 + capW : x0;
        const lw = i === 0 ? maxW - startX : i < 3 ? maxW - capW : maxW;
        drawLine(ctx, lines[i], lx0, y, lw, i < lines.length - 1, rng, space);
        y += LH;
      }
      noIndent = false;
      continue;
    }
    const ind = noIndent ? 0 : indent;
    noIndent = false;
    const lines = breakLines(ctx, words, (i) => (i === 0 ? maxW - ind : maxW), space);
    for (let i = 0; i < lines.length; i++) {
      if (y > bottom) break outer;
      drawLine(ctx, lines[i], i === 0 ? x0 + ind : x0, y, i === 0 ? maxW - ind : maxW, i < lines.length - 1, rng, space);
      y += LH;
    }
  }
  // ---- footnote block
  if (fnLines) {
    let fy = bottom + 14;
    ctx.globalAlpha = 0.8;
    ctx.fillRect(x0, fy - (size - 2) + 1, 70, 0.9);
    ctx.globalAlpha = 1;
    fy += 6;
    ctx.font = `${(size - 4.5).toFixed(1)}px ${SERIF}`;
    for (let i = 0; i < fnLines.length; i++) {
      drawLine(ctx, fnLines[i], x0, fy, maxW, i < fnLines.length - 1, rng, 3.5);
      fy += size - 2;
    }
  }
}

// Paper tone, ageing, foxing, gutter shading.
function paintPaper(ctx, ox, book, side, rng) {
  const age = book.style ? book.style.age : 0.4;
  ctx.save();
  ctx.translate(ox, 0);
  ctx.beginPath(); ctx.rect(0, 0, PW, PH); ctx.clip();
  const r = 247 - age * 14, g = 242 - age * 22, b = 229 - age * 42;
  ctx.fillStyle = `rgb(${r | 0},${g | 0},${b | 0})`;
  ctx.fillRect(0, 0, PW, PH);
  ctx.globalCompositeOperation = 'multiply';
  const pat = ctx.createPattern(getGrain(), 'repeat');
  ctx.fillStyle = pat;
  ctx.save(); ctx.translate(rng() * 256, rng() * 256); ctx.fillRect(-256, -256, PW + 512, PH + 512); ctx.restore();
  // large-scale mottling
  for (let k = 0; k < 5; k++) {
    const x = rng() * PW, y = rng() * PH, rad = 80 + rng() * 220;
    const gr = ctx.createRadialGradient(x, y, 0, x, y, rad);
    gr.addColorStop(0, `rgba(205,180,135,${0.05 + age * 0.08})`);
    gr.addColorStop(1, 'rgba(205,180,135,0)');
    ctx.fillStyle = gr; ctx.fillRect(0, 0, PW, PH);
  }
  // edge toning: fore-edge, head and tail darken first (oxidation)
  const tone = 0.1 + age * 0.32;
  const fore = side === 0 ? PW : 0;
  let gr = ctx.createLinearGradient(fore, 0, side === 0 ? PW - 70 : 70, 0);
  gr.addColorStop(0, `rgba(170,128,62,${tone})`); gr.addColorStop(1, 'rgba(170,128,62,0)');
  ctx.fillStyle = gr; ctx.fillRect(0, 0, PW, PH);
  gr = ctx.createLinearGradient(0, 0, 0, 60);
  gr.addColorStop(0, `rgba(170,128,62,${tone * 0.9})`); gr.addColorStop(1, 'rgba(170,128,62,0)');
  ctx.fillStyle = gr; ctx.fillRect(0, 0, PW, 60);
  gr = ctx.createLinearGradient(0, PH, 0, PH - 60);
  gr.addColorStop(0, `rgba(170,128,62,${tone * 0.9})`); gr.addColorStop(1, 'rgba(170,128,62,0)');
  ctx.fillStyle = gr; ctx.fillRect(0, PH - 60, PW, 60);
  // gutter shadow (binding side: left of the recto, right of the verso)
  const gx = side === 0 ? 0 : PW;
  gr = ctx.createLinearGradient(gx, 0, side === 0 ? 34 : PW - 34, 0);
  gr.addColorStop(0, 'rgba(110,85,50,0.3)'); gr.addColorStop(0.35, 'rgba(110,85,50,0.1)'); gr.addColorStop(1, 'rgba(110,85,50,0)');
  ctx.fillStyle = gr; ctx.fillRect(side === 0 ? 0 : PW - 34, 0, 34, PH);
  // foxing on old books
  if (age > 0.45) {
    const nf = Math.floor((age - 0.45) * 40 * rng());
    for (let k = 0; k < nf; k++) {
      const x = rng() * PW, y = rng() * PH, rad = 1 + rng() * rng() * 7;
      const fg = ctx.createRadialGradient(x, y, 0, x, y, rad * 2.2);
      fg.addColorStop(0, 'rgba(150,95,45,0.45)'); fg.addColorStop(0.45, 'rgba(160,110,60,0.18)'); fg.addColorStop(1, 'rgba(160,110,60,0)');
      ctx.fillStyle = fg; ctx.fillRect(x - rad * 2.2, y - rad * 2.2, rad * 4.4, rad * 4.4);
    }
  }
  ctx.restore();
}

function drawStamp(ctx, rng, ox) {
  // rubber stamp: uneven ink, double border, slightly smeared
  const sc = mkStampCanvas();
  const g = sc.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = 'source-over';
  g.clearRect(0, 0, sc.width, sc.height);
  g.translate(sc.width / 2, sc.height / 2);
  g.strokeStyle = g.fillStyle = '#b02a1e';
  g.lineWidth = 4; g.strokeRect(-100, -38, 200, 76);
  g.lineWidth = 1.5; g.strokeRect(-93, -31, 186, 62);
  g.textAlign = 'center';
  g.font = '700 28px Oswald, Impact, sans-serif';
  g.fillText('SCANNED', 0, 2);
  g.font = '500 11px Oswald, Impact, sans-serif';
  if ('letterSpacing' in g) g.letterSpacing = '1.5px';
  g.fillText('OMNIVORE AI \u2022 INGESTED', 0, 20);
  const code = 'No ' + (100000 + Math.floor(rng() * 899999)) + ' \u00B7 ' + (10 + Math.floor(rng() * 13)) + ':' + String(Math.floor(rng() * 60)).padStart(2, '0');
  g.font = '500 9px Oswald, Impact, sans-serif';
  g.fillText(code, 0, -19);
  if ('letterSpacing' in g) g.letterSpacing = '0px';
  g.setTransform(1, 0, 0, 1, 0, 0);
  // knock out ink unevenly
  g.globalCompositeOperation = 'destination-out';
  g.globalAlpha = 0.9;
  g.fillStyle = g.createPattern(getSpeck(), 'repeat');
  g.fillRect(0, 0, sc.width, sc.height);
  const fade = g.createLinearGradient(0, 0, sc.width, sc.height * 0.6);
  const f = rng();
  fade.addColorStop(0, `rgba(0,0,0,${0.5 * f})`); fade.addColorStop(1, `rgba(0,0,0,${0.5 * (1 - f)})`);
  g.fillStyle = fade; g.globalAlpha = 1; g.fillRect(0, 0, sc.width, sc.height);
  g.globalCompositeOperation = 'source-over';
  ctx.save();
  ctx.translate(ox + PW - 150 + rng() * 40, 140 + rng() * 380);
  ctx.rotate(-0.35 + rng() * 0.3);
  ctx.globalCompositeOperation = 'multiply';
  ctx.globalAlpha = 0.8;
  ctx.drawImage(sc, -sc.width / 2, -sc.height / 2);
  ctx.globalAlpha = 0.18;
  ctx.drawImage(sc, -sc.width / 2 + 1.5, -sc.height / 2 + 1); // double strike
  ctx.restore();
}
let stampCanvas = null;
function mkStampCanvas() { return stampCanvas || (stampCanvas = mkCanvas(230, 100)); }

function drawCoffee(ctx, rng, ox) {
  const cx = ox + 90 + rng() * 330, cy = 130 + rng() * 470, R = 44 + rng() * 14;
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  // stain body
  const gr = ctx.createRadialGradient(cx, cy, R * 0.2, cx, cy, R);
  gr.addColorStop(0, 'rgba(176,120,60,0.08)'); gr.addColorStop(0.85, 'rgba(160,100,45,0.14)'); gr.addColorStop(1, 'rgba(120,70,25,0.0)');
  ctx.fillStyle = gr;
  ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
  // darker dried rim, slightly irregular and broken
  ctx.strokeStyle = 'rgba(120,68,24,0.42)';
  const a0 = rng() * 6.28, span = 4.2 + rng() * 2;
  for (let pass = 0; pass < 2; pass++) {
    ctx.lineWidth = pass ? 1.2 : 3;
    ctx.globalAlpha = pass ? 0.7 : 0.55;
    ctx.beginPath();
    for (let a = 0; a <= span; a += 0.08) {
      const rr = R * (1 + 0.025 * Math.sin(a * 5 + pass) + 0.015 * Math.sin(a * 13)) - pass * 3;
      const px = cx + Math.cos(a0 + a) * rr, py = cy + Math.sin(a0 + a) * rr;
      a === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function drawPencil(ctx, rng, ox, side) {
  // a reader's faint pencil mark: margin bracket or underline
  ctx.save();
  ctx.strokeStyle = 'rgba(90,90,95,0.45)';
  ctx.lineWidth = 1.1;
  ctx.lineCap = 'round';
  const y0 = 140 + rng() * 380, len = 30 + rng() * 90;
  ctx.beginPath();
  if (rng() < 0.6) {
    const x = ox + (side === 0 ? PW - 30 : 28) + (rng() - 0.5) * 6;
    ctx.moveTo(x - 4, y0); ctx.quadraticCurveTo(x, y0 + 2, x + 0.5, y0 + 8);
    ctx.lineTo(x + 1, y0 + len - 8); ctx.quadraticCurveTo(x, y0 + len, x - 4, y0 + len);
  } else {
    const x = ox + 70 + rng() * 150;
    ctx.moveTo(x, y0); ctx.bezierCurveTo(x + 50, y0 + 1.5, x + 120, y0 - 1, x + 140 + rng() * 80, y0 + 1);
  }
  ctx.stroke();
  ctx.restore();
}

function drawPage(ctx, book, page) {
  const rng = page.rng;
  const tctx = getTextLayer();
  typesetSide(tctx, 0, book, page, 0, rng);
  typesetSide(tctx, PW, book, page, 1, rng);
  // worn type / uneven inking
  tctx.globalCompositeOperation = 'destination-out';
  tctx.globalAlpha = 0.55;
  tctx.fillStyle = tctx.createPattern(getSpeck(), 'repeat');
  tctx.save(); tctx.translate(-rng() * 128, -rng() * 128); tctx.fillRect(0, 0, TEX_W + 128, TEX_H + 128); tctx.restore();
  tctx.globalCompositeOperation = 'source-over';
  tctx.globalAlpha = 1;
  // paper
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  paintPaper(ctx, 0, book, 0, rng);
  paintPaper(ctx, PW, book, 1, rng);
  // show-through: the other side's text, mirrored about the sheet's spine
  // (front column x <-> back column TEX_W - x) and softened by downsampling.
  blurCtx.clearRect(0, 0, blurCanvas.width, blurCanvas.height);
  blurCtx.drawImage(textCanvas, 0, 0, blurCanvas.width, blurCanvas.height);
  const age = book.style ? book.style.age : 0.4;
  ctx.save();
  ctx.translate(TEX_W, 0); ctx.scale(-1, 1);
  ctx.globalAlpha = 0.055 + age * 0.035;
  ctx.drawImage(blurCanvas, 0, 0, TEX_W, TEX_H);
  ctx.restore();
  // ink: slight spread/doubling (impression), then the crisp print
  // (also emboldens the thin Garamond so it survives mipmapping on phones)
  ctx.globalAlpha = 0.5;
  ctx.drawImage(textCanvas, 0.5, 0.15);
  ctx.globalAlpha = 0.25;
  ctx.drawImage(textCanvas, -0.25, 0.4);
  ctx.globalAlpha = 1;
  ctx.drawImage(textCanvas, 0, 0);
  // the world's marks on top
  if (page.pencil ?? rng() < 0.14) drawPencil(ctx, rng, rng() < 0.5 ? 0 : PW, rng() < 0.5 ? 0 : 1);
  if (page.coffee) drawCoffee(ctx, rng, rng() < 0.7 ? 0 : PW);
  if (page.stamp) drawStamp(ctx, rng, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}

const texPool = [];
export function makePageTexture(book, page, renderer) {
  const canvas = texPool.pop() || document.createElement('canvas');
  canvas.width = TEX_W; canvas.height = TEX_H;
  const ctx = canvas.getContext('2d');
  drawPage(ctx, book, page);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 1;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.userData.canvas = canvas;
  return tex;
}
export function releaseTexture(tex) {
  if (!tex) return;
  if (tex.userData.canvas && texPool.length < 6) texPool.push(tex.userData.canvas);
  tex.dispose();
}

// --------------------------------------------------------------- material
// Normals: smooth interpolated vertex normals on the soft early sheet, blended
// toward per-pixel facet normals (dFdx/dFdy) as creases sharpen, driven by
// mat.userData.uFacet (0..1).
const SMOOTH_NORMAL = '\tvec3 normal = normalize( vNormal );\n\t#ifdef DOUBLE_SIDED\n\t\tnormal *= faceDirection;\n\t#endif';
function patchMaterial(mat) {
  mat.userData.uFacet = { value: 0 };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uFacet = mat.userData.uFacet;
    const nfb = THREE.ShaderChunk.normal_fragment_begin;
    if (nfb && nfb.indexOf(SMOOTH_NORMAL) >= 0) {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uFacet;')
        .replace('#include <normal_fragment_begin>', nfb.replace(SMOOTH_NORMAL, SMOOTH_NORMAL +
          '\n\tvec3 pfN = normalize( cross( dFdx( vViewPosition ), dFdy( vViewPosition ) ) );' +
          '\n\tnormal = normalize( mix( normal, pfN, uFacet ) + pfN * 0.001 );'));
    }
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `#ifdef USE_MAP
        vec2 puv = vMapUv;
        puv.x = gl_FrontFacing ? puv.x * 0.5 : 1.0 - puv.x * 0.5;
        vec4 sampledDiffuseColor = texture2D( map, puv );
        diffuseColor *= sampledDiffuseColor;
      #endif`
    );
  };
  mat.customProgramCacheKey = () => 'paper2side';
  return mat;
}

export function makePaperMaterial(tex) {
  return patchMaterial(new THREE.MeshStandardMaterial({
    map: tex,
    normalMap: getFibreNormal(),
    normalScale: new THREE.Vector2(0.22, 0.22),
    roughness: 0.9,
    metalness: 0,
    side: THREE.DoubleSide,
    flatShading: false,
    vertexColors: true,
    envMapIntensity: 0.6,
  }));
}

// ------------------------------------------------------------ crumpling
const SEG_X = 30, SEG_Y = 42;
const HX = PAGE_W / 2, HY = PAGE_H / 2;
const FOLD_STRIDE = 11; // ox, oy, ax, ay, bx, by, nz, theta, r, t0, t1
const WRAP_C = Math.PI * 1.04; // the tube closes (slightly overlapping) at t = 1
const SEAM = 0.0035;            // overlapping edges at the seam sit on separate layers

// Visit only the grid vertices inside a tent's bounding box. T holds tents
// as [cx, cy, dirx, diry, length, halfWidth, height]; fn(i, d, win, height).
const GX = SEG_X + 1, DXG = PAGE_W / SEG_X, DYG = PAGE_H / SEG_Y;
function forTents(T, count, fade, fn) {
  for (let j = 0; j < count; j++) {
    const o = j * 7;
    const cx = T[o], cy = T[o + 1], ax = T[o + 2], ay = T[o + 3], L = T[o + 4] * 0.5, w = T[o + 5], hgt = T[o + 6];
    const ex = Math.abs(ax) * L + Math.abs(ay) * w, ey = Math.abs(ay) * L + Math.abs(ax) * w;
    const ix0 = Math.max(0, Math.ceil((cx - ex + HX) / DXG)), ix1 = Math.min(SEG_X, Math.floor((cx + ex + HX) / DXG));
    const iy0 = Math.max(0, Math.ceil((HY - (cy + ey)) / DYG)), iy1 = Math.min(SEG_Y, Math.floor((HY - (cy - ey)) / DYG));
    for (let iy = iy0; iy <= iy1; iy++) {
      const dy = HY - iy * DYG - cy;
      for (let ix = ix0; ix <= ix1; ix++) {
        const dx = -HX + ix * DXG - cx;
        const along = dx * ax + dy * ay;
        const al = along < 0 ? -along : along;
        if (al >= L) continue;
        let d = (dy * ax - dx * ay) / w;
        if (d < 0) d = -d;
        if (d >= 1) continue;
        const win = Math.min(1, (L - al) / (L * fade));
        fn(iy * GX + ix, d, win, hgt);
      }
    }
  }
}

const easeIO = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

export class PaperSheet {
  constructor(book, page, renderer, seed) {
    this.book = book; this.page = page;
    this.seed = seed;
    this.texture = makePageTexture(book, page, renderer);
    this.material = makePaperMaterial(this.texture);
    this.geometry = new THREE.PlaneGeometry(PAGE_W, PAGE_H, SEG_X, SEG_Y);
    const n = this.geometry.attributes.position.count;
    this.colors = new Float32Array(n * 3).fill(1);
    this.geometry.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));
    this.geometry.attributes.position.setUsage(THREE.DynamicDrawUsage);
    this.geometry.attributes.color.setUsage(THREE.DynamicDrawUsage);
    this.geometry.attributes.normal.setUsage(THREE.DynamicDrawUsage);
    this.index = this.geometry.index.array;
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = false;
    this.mesh.frustumCulled = false;
    this.t = 0;
    this._precompute();
    this.setCrumple(0);
  }

  _precompute() {
    const pos = this.geometry.attributes.position;
    const n = pos.count;
    const rng = mulberry32(this.seed);
    const s0 = rng() * 100;
    this.flat = new Float32Array(pos.array);
    this.hSoft = new Float32Array(n);
    this.hSharp = new Float32Array(n);
    this.hLate = new Float32Array(n);
    this.hPleat = new Float32Array(n);
    this.swirl = new Float32Array(n * 3);
    this.creaseAO = new Float32Array(n);
    this.jit = new Float32Array(n);
    this.mul = new Float32Array(n);   // final radius of each vertex in the ball
    this.depth = new Float32Array(n);
    this.bandAO = new Float32Array(n);

    // ---- 1. wrinkle field: ridge tents
    const NR = 30 + Math.floor(rng() * 16);
    const ridges = new Float32Array(NR * 7);
    for (let j = 0; j < NR; j++) {
      const ang = rng() < 0.55 ? Math.PI / 2 + (rng() - 0.5) * 0.9 : rng() * Math.PI; // biased vertical: hands squeeze along x
      const w = 0.007 + rng() * rng() * 0.03;
      ridges[j * 7] = (rng() * 2 - 1) * HX * 1.15;
      ridges[j * 7 + 1] = (rng() * 2 - 1) * HY * 1.15;
      ridges[j * 7 + 2] = Math.cos(ang);
      ridges[j * 7 + 3] = Math.sin(ang);
      ridges[j * 7 + 4] = 0.04 + rng() * 0.15;          // length
      ridges[j * 7 + 5] = w;                             // half width
      ridges[j * 7 + 6] = (rng() < 0.5 ? -1 : 1) * w * (0.25 + rng() * 0.4); // height
    }
    // second, denser generation of creases that only appears while the
    // ball is being compacted (smaller facets, steeper flanks)
    const NL = 85 + Math.floor(rng() * 30);
    const late = new Float32Array(NL * 7);
    for (let j = 0; j < NL; j++) {
      const ang = rng() * Math.PI;
      const w = 0.005 + rng() * 0.014;
      late[j * 7] = (rng() * 2 - 1) * HX * 1.1;
      late[j * 7 + 1] = (rng() * 2 - 1) * HY * 1.1;
      late[j * 7 + 2] = Math.cos(ang);
      late[j * 7 + 3] = Math.sin(ang);
      late[j * 7 + 4] = 0.03 + rng() * 0.09;
      late[j * 7 + 5] = w;
      late[j * 7 + 6] = (rng() < 0.5 ? -1 : 1) * w * (0.55 + rng() * 0.6);
    }
    const hLate = this.hLate;
    forTents(late, NL, 0.5, (i, d, win, a) => { hLate[i] += a * win * (1 - d); });
    // horizontal pleats: the vertical squeeze of the hands buckles the tube
    // into rough accordion folds (keeps the drawn-in ends from smearing)
    const NPL = 26 + Math.floor(rng() * 12);
    const pl = new Float32Array(NPL * 7);
    for (let j = 0; j < NPL; j++) {
      const ang = (rng() - 0.5) * 0.8;
      const w = 0.007 + rng() * 0.012;
      pl[j * 7] = (rng() * 2 - 1) * HX; pl[j * 7 + 1] = (rng() * 2 - 1) * HY * 1.05;
      pl[j * 7 + 2] = Math.cos(ang); pl[j * 7 + 3] = Math.sin(ang);
      pl[j * 7 + 4] = 0.06 + rng() * 0.14; pl[j * 7 + 5] = w;
      pl[j * 7 + 6] = (rng() < 0.5 ? -1 : 1) * w * (0.55 + rng() * 0.45);
    }
    const hPl = this.hPleat;
    forTents(pl, NPL, 0.5, (i, d, win, a) => { hPl[i] += a * win * (1 - d); });
    const hSoftA = this.hSoft, hSharpA = this.hSharp, crA = this.creaseAO;
    forTents(ridges, NR, 0.45, (i, d, win, h) => {
      const a = h * win, tent = 1 - d;
      hSharpA[i] += a * tent;
      hSoftA[i] += a * tent * tent * (3 - 2 * tent);
      if (d < 0.35 && a < 0) crA[i] += (1 - d / 0.35) * win;
    });
    for (let i = 0; i < n; i++) {
      const x = this.flat[i * 3], y = this.flat[i * 3 + 1];
      if (crA[i] > 1) crA[i] = 1;
      this.jit[i] = (rng() - 0.5) * 0.0024 + noise3(x * 90 + s0, y * 90, s0) * 0.001;
    }

    // ---- 2. folds (applied in order, frames in flat sheet space)
    const folds = [];
    const addFold = (ox, oy, ang, side, theta, r, t0, t1) => {
      // axis direction a, moving side direction b (perpendicular, in-plane)
      const ax = Math.cos(ang), ay = Math.sin(ang);
      let bx = -ay, by = ax;
      if (side < 0) { bx = -bx; by = -by; }
      folds.push(ox, oy, ax, ay, bx, by, rng() < 0.5 ? 1 : -1, theta, r, t0, t1);
    };
    // corners (small flaps, early)
    const nc = 1 + Math.floor(rng() * 2.4);
    for (let k = 0; k < nc; k++) {
      const sx = rng() < 0.5 ? -1 : 1, sy = rng() < 0.5 ? -1 : 1;
      const cut = 0.035 + rng() * 0.04;
      const ang = Math.atan2(sy * HY, -sx * HX) + (rng() - 0.5) * 0.7; // roughly perpendicular to the diagonal
      const ox = sx * (HX - cut * 0.8), oy = sy * (HY - cut * 0.8);
      const ax = Math.cos(ang), ay = Math.sin(ang);
      const side = (-ay * sx * HX + ax * sy * HY) > 0 ? 1 : -1;  // corner is the moving side
      const t0 = 0.04 + rng() * 0.18;
      addFold(ox, oy, ang, side, (0.7 + rng() * 0.26) * Math.PI, 0.0045 + rng() * 0.0015, t0, t0 + 0.25 + rng() * 0.2);
    }
    // left / right flaps (the hands push the sides in)
    for (const sx of [-1, 1]) {
      const w = 0.03 + rng() * 0.04;
      const ang = Math.PI / 2 + (rng() - 0.5) * 0.6;
      const ox = sx * (HX - w), oy = (rng() - 0.5) * 0.08;
      const side = (-Math.sin(ang) * sx) > 0 ? 1 : -1;
      const t0 = 0.06 + rng() * 0.12;
      addFold(ox, oy, ang, side, (0.78 + rng() * 0.19) * Math.PI, 0.0055 + rng() * 0.0015, t0, t0 + 0.42 + rng() * 0.2);
    }
    // top / bottom flaps
    for (const sy of [-1, 1]) {
      if (rng() < 0.2) continue;
      const w = 0.03 + rng() * 0.035;
      const ang = (rng() - 0.5) * 0.7;
      const ox = (rng() - 0.5) * 0.06, oy = sy * (HY - w);
      const side = (Math.cos(ang) * sy) > 0 ? 1 : -1;
      const t0 = 0.18 + rng() * 0.18;
      addFold(ox, oy, ang, side, (0.75 + rng() * 0.22) * Math.PI, 0.007 + rng() * 0.002, t0, t0 + 0.28 + rng() * 0.2);
    }
    // a soft buckle through the middle (large radius: no sharp crease)
    if (rng() < 0.7) {
      const ang = Math.PI / 2 + (rng() - 0.5) * 1.2;
      const t0 = 0.05 + rng() * 0.15;
      addFold((rng() - 0.5) * 0.05, (rng() - 0.5) * 0.06, ang, rng() < 0.5 ? 1 : -1, (0.12 + rng() * 0.18) * Math.PI, 0.025 + rng() * 0.02, t0, t0 + 0.4);
    }
    this.folds = new Float32Array(folds);
    this.nFolds = folds.length / FOLD_STRIDE;
    this.foldTheta = new Float32Array(this.nFolds);

    // ---- 3. wrap curvature from the fully folded packet's extent
    this.kxEnd = 1; this.kyEnd = 1;
    this._stage(1, false);
    const arr = pos.array;
    let cx = 0, cy = 0;
    for (let i = 0; i < n; i++) { cx += arr[i * 3]; cy += arr[i * 3 + 1]; }
    cx /= n; cy /= n;
    const ex = new Float32Array(n), ey = new Float32Array(n);
    for (let i = 0; i < n; i++) { ex[i] = Math.abs(arr[i * 3] - cx); ey[i] = Math.abs(arr[i * 3 + 1] - cy); }
    ex.sort(); ey.sort();
    const px = Math.max(0.03, ex[Math.floor(n * 0.96)]), py = Math.max(0.03, ey[Math.floor(n * 0.96)]);
    // x: the sheet curls into a tube (hands squeeze the sides)
    const R = px / WRAP_C;
    this.kxEnd = 1 / R;
    // y: the tube's ends are drawn in like a bag. Pick the meridian radius Ry
    // that closes the ends to ~12% of the tube radius at the packet's top/bottom.
    const g = (Ry) => (R - Ry) + Ry * Math.cos(py / Ry) - 0.12 * R;
    let lo = py / (0.95 * Math.PI), hi = 40 * R;
    if (g(lo) > 0) hi = lo;
    else for (let it = 0; it < 40; it++) { const mid = (lo + hi) * 0.5; if (g(mid) > 0) hi = mid; else lo = mid; }
    this.kyEnd = 1 / hi;

    // ---- 4. final crush: lumpy polyhedron + radial compaction
    this._stage(1, true, false); // wrapped + recentred, no crush yet
    const rad = new Float32Array(n);
    for (let i = 0; i < n; i++) rad[i] = Math.hypot(arr[i * 3], arr[i * 3 + 1], arr[i * 3 + 2]);
    // outer radius of the tube-ish body as a smooth function of latitude, so
    // the compaction makes it round (not an egg) while keeping layers ordered
    const NB = 24;
    const bmax = new Float32Array(NB);
    const latBin = (i) => {
      const r = rad[i] || 1e-9;
      const la = Math.asin(clamp(arr[i * 3 + 1] / r, -1, 1));
      return clamp((la / Math.PI + 0.5) * NB - 0.5, 0, NB - 1);
    };
    const bsum = new Float32Array(NB), bcnt = new Float32Array(NB);
    for (let i = 0; i < n; i++) { const b = Math.round(latBin(i)); if (rad[i] > bmax[b]) bmax[b] = rad[i]; bsum[b] += rad[i]; bcnt[b]++; }
    for (let b = 0; b < NB; b++) if (bcnt[b] > 0) bmax[b] = bsum[b] / bcnt[b] + 0.55 * (bmax[b] - bsum[b] / bcnt[b]);
    for (let pass = 0; pass < 2; pass++) for (let b = 0; b < NB; b++) {
      if (bmax[b] > 0) continue;
      bmax[b] = Math.max(b > 0 ? bmax[b - 1] : 0, b < NB - 1 ? bmax[b + 1] : 0);
    }
    for (let pass = 0; pass < 3; pass++) {
      const tmp = Float32Array.from(bmax);
      for (let b = 0; b < NB; b++) bmax[b] = 0.25 * tmp[Math.max(0, b - 1)] + 0.5 * tmp[b] + 0.25 * tmp[Math.min(NB - 1, b + 1)];
    }
    const rOuter = (i) => { const f = latBin(i), b0 = Math.floor(f), b1 = Math.min(NB - 1, b0 + 1), w = f - b0; return Math.max(1e-3, bmax[b0] * (1 - w) + bmax[b1] * w); };
    const NP = 42 + Math.floor(rng() * 18);
    const planes = [];
    for (let k = 0; k < NP; k++) {
      const yy = 1 - (k + 0.5) / NP * 2, rr = Math.sqrt(1 - yy * yy), th = k * 2.399963 + rng() * 1.2;
      let vx = Math.cos(th) * rr + (rng() - 0.5) * 0.5, vy = yy + (rng() - 0.5) * 0.5, vz = Math.sin(th) * rr + (rng() - 0.5) * 0.5;
      const l = Math.hypot(vx, vy, vz);
      planes.push(vx / l, vy / l, vz / l, 0.8 + rng() * 0.18);
    }
    const dents = [];
    for (let k = 0; k < 6; k++) {
      let vx = rng() - 0.5, vy = rng() - 0.5, vz = rng() - 0.5;
      const l = Math.hypot(vx, vy, vz);
      dents.push(vx / l, vy / l, vz / l, 0.04 + rng() * 0.05);
    }
    for (let i = 0; i < n; i++) {
      const r = rad[i];
      if (r < 1e-6) { this.mul[i] = BALL_R * 0.5; continue; }
      const R90 = rOuter(i);
      const dx = arr[i * 3] / r, dy = arr[i * 3 + 1] / r, dz = arr[i * 3 + 2] / r;
      let L = 1.1;
      for (let k = 0; k < planes.length; k += 4) {
        const c = dx * planes[k] + dy * planes[k + 1] + dz * planes[k + 2];
        if (c > 0.15) { const v = planes[k + 3] / c; if (v < L) L = v; }
      }
      for (let k = 0; k < dents.length; k += 4) {
        const c = Math.abs(dx * dents[k] + dy * dents[k + 1] + dz * dents[k + 2]);
        if (c < 0.16) L -= dents[k + 3] * (1 - c / 0.16);
      }
      L *= 1 + 0.07 * noise3(dx * 1.8 + s0, dy * 1.8, dz * 1.8);
      // soft-clamp so stray tips never poke far out of the ball
      let q = r / R90;
      if (q > 0.7) q = 0.7 + 0.3 * Math.tanh((q - 0.7) / 0.3);
      const q2 = 0.5 + 0.5 * q; // compact the inside a bit (hands squeeze it solid)
      this.mul[i] = BALL_R * L * q2; // target radius at t = 1
      this.depth[i] = clamp(1 - r / R90, 0, 1);
      // smooth 3D turbulence of the final shape: scrambles any regular
      // pattern left by the wrap into lumps and pushed-in pockets
      const px3 = dx * 2.3 + s0, py3 = dy * 2.3, pz3 = dz * 2.3;
      const amp = BALL_R * 0.11;
      this.swirl[i * 3] = noise3(px3, py3, pz3 + 11) * amp;
      this.swirl[i * 3 + 1] = noise3(px3 + 7, py3, pz3) * amp;
      this.swirl[i * 3 + 2] = noise3(px3, py3 + 5, pz3) * amp;
    }
  }

  // Evaluate the crumple pipeline at t into the position/colour buffers.
  // wrap=false stops after the folds (used once while precomputing).
  _stage(t, wrap, crush = true) {
    const arr = this.geometry.attributes.position.array;
    const col = this.colors;
    const flat = this.flat, hSoft = this.hSoft, hSharp = this.hSharp, hLate = this.hLate, jit = this.jit;
    const F = this.folds, nF = this.nFolds, TH = this.foldTheta;
    const n = flat.length / 3;
    const aW = smoothstep(0, 0.32, t);
    const aL = smoothstep(0.3, 0.95, t);
    const aP = smoothstep(0.15, 0.85, t);
    const hPleat = this.hPleat;
    const sh = smoothstep(0.08, 0.5, t);
    const aJ = smoothstep(0.25, 0.9, t);
    const contr = 1 - 0.04 * aW - 0.03 * aL;
    const contrY = contr - 0.2 * aP;
    for (let k = 0; k < nF; k++) {
      const o = k * FOLD_STRIDE;
      TH[k] = F[o + 7] * easeIO((t - F[o + 9]) / (F[o + 10] - F[o + 9]));
    }
    let sx = 0, sy = 0;
    for (let i = 0; i < n; i++) {
      const i3 = i * 3;
      let x = flat[i3] * contr, y = flat[i3 + 1] * contrY;
      let z = (hSoft[i] + (hSharp[i] - hSoft[i]) * sh) * aW + hLate[i] * aL + hPleat[i] * aP + jit[i] * aJ;
      let band = 0;
      for (let k = 0; k < nF; k++) {
        const th = TH[k];
        if (th <= 0) continue;
        const o = k * FOLD_STRIDE;
        const rx = x - F[o], ry = y - F[o + 1];
        const d = rx * F[o + 4] + ry * F[o + 5];
        if (d <= 0) continue;
        const nz = F[o + 6], r = F[o + 8];
        const a = rx * F[o + 2] + ry * F[o + 3];
        const hh = z * nz;
        const R = r - hh;
        const L = th * r;
        let dd, hn;
        if (d < L) {
          const phi = d / r;
          dd = R * Math.sin(phi); hn = r - R * Math.cos(phi);
          if (r < 0.012) band += th * 0.12;
        } else {
          const c = Math.cos(th), s = Math.sin(th);
          dd = R * s + (d - L) * c; hn = r - R * c + (d - L) * s;
        }
        x = F[o] + F[o + 2] * a + F[o + 4] * dd;
        y = F[o + 1] + F[o + 3] * a + F[o + 5] * dd;
        z = hn * nz;
      }
      arr[i3] = x; arr[i3 + 1] = y; arr[i3 + 2] = z;
      this.bandAO[i] = band;
      sx += x; sy += y;
    }
    const cx = sx / n, cy = sy / n;
    const mul = this.mul, depth = this.depth, creaseAO = this.creaseAO, bandAO = this.bandAO;
    if (!wrap) return;
    // ---- curl into a tube, draw the ends in, recentre, crush
    const fx = Math.pow(smoothstep(0.0, 1.0, t), 1.3);
    const fy = Math.pow(smoothstep(0.05, 0.95, t), 1.1);
    const kx = this.kxEnd * fx, ky = this.kyEnd * fy;
    const Rb = kx > 1e-6 ? Math.min(0.12, 1 / kx) : 0.12;
    const wxy = smoothstep(0.2, 1, t), wz = smoothstep(0.45, 1, t);
    const wc = crush ? smoothstep(0.4, 1, t) : 0;
    const Cx = cx, Cy = cy, Cz = -Rb;
    const shadeT = smoothstep(0.05, 0.6, t);
    const SEAM_A = 0.86 * Math.PI, SEAM_B = 1.04 * Math.PI;
    for (let i = 0; i < n; i++) {
      const i3 = i * 3;
      const u = arr[i3] - cx, v = arr[i3 + 1] - cy;
      let h = arr[i3 + 2];
      const th = u * kx;
      const ath = th < 0 ? -th : th;
      if (ath > SEAM_A) h += (u > 0 ? SEAM : -SEAM) * smoothstep(SEAM_A, SEAM_B, ath);
      // meridian bend (ends drawn toward the tube axis)
      const be = v * ky;
      let dRad, vert;
      if (be > -1e-4 && be < 1e-4) { dRad = -v * be * 0.5 + h; vert = v; }
      else {
        const cb = Math.cos(be), sb = Math.sin(be), iy = 1 / ky;
        dRad = (cb - 1) * iy + h * cb;
        vert = (iy + h) * sb;
      }
      // tube around a vertical axis at z = -1/kx
      let X, Z;
      if (ath < 1e-4) { X = u + dRad * th; Z = dRad - u * th * 0.5; }
      else {
        const ct = Math.cos(th), st = Math.sin(th), ix = 1 / kx;
        X = (ix + dRad) * st;
        Z = (ct - 1) * ix + dRad * ct;
      }
      let x = cx + X, y = cy + vert, z = Z;
      // crush: move radially toward the precomputed lumpy ball radius
      if (wc > 0) {
        const vx = x - Cx, vy = y - Cy, vz = z - Cz;
        const r = Math.sqrt(vx * vx + vy * vy + vz * vz);
        if (r > 1e-7) {
          const m = 1 + (mul[i] / r - 1) * wc;
          x = Cx + vx * m; y = Cy + vy * m; z = Cz + vz * m;
        }
      }
      x -= Cx * wxy; y -= Cy * wxy; z -= Cz * wz;
      if (wc > 0) { const sw = this.swirl; x += sw[i3] * wc; y += sw[i3 + 1] * wc; z += sw[i3 + 2] * wc; }
      arr[i3] = x; arr[i3 + 1] = y; arr[i3 + 2] = z;
      // crease + fold + depth occlusion
      let shade = 1 - creaseAO[i] * 0.14 * sh * aW - (bandAO[i] > 0.3 ? 0.3 : bandAO[i]) * shadeT - depth[i] * 0.5 * wc;
      if (shade < 0.35) shade = 0.35;
      col[i3] = shade; col[i3 + 1] = shade; col[i3 + 2] = shade * 0.985;
    }
  }

  // t in [0,1]: 0 = flat sheet, 1 = tight ball
  setCrumple(t) {
    t = t <= 0 ? 0 : t >= 1 ? 1 : t;
    this.t = t;
    this._stage(t, true);
    const facet = smoothstep(0.1, 0.6, t);
    this.material.userData.uFacet.value = facet;
    if (facet < 1) this._normals();
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.color.needsUpdate = true;
  }

  // smooth vertex normals without allocation (area weighted)
  _normals() {
    const p = this.geometry.attributes.position.array;
    const nAttr = this.geometry.attributes.normal;
    const nr = nAttr.array;
    const idx = this.index;
    nr.fill(0);
    for (let f = 0; f < idx.length; f += 3) {
      const a = idx[f] * 3, b = idx[f + 1] * 3, c = idx[f + 2] * 3;
      const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
      const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      nr[a] += nx; nr[a + 1] += ny; nr[a + 2] += nz;
      nr[b] += nx; nr[b + 1] += ny; nr[b + 2] += nz;
      nr[c] += nx; nr[c + 1] += ny; nr[c + 2] += nz;
    }
    for (let i = 0; i < nr.length; i += 3) {
      const l = Math.sqrt(nr[i] * nr[i] + nr[i + 1] * nr[i + 1] + nr[i + 2] * nr[i + 2]) || 1;
      nr[i] /= l; nr[i + 1] /= l; nr[i + 2] /= l;
    }
    nAttr.needsUpdate = true;
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
    releaseTexture(this.texture);
  }
}

// --------------------------------------------------------------- shredding
// Splits a page into vertical strips that share the page texture. Edges are
// ragged (cut by worn blades) and the texture follows the jitter.
export function makeShredStrips(sheet, count = 14) {
  const strips = [];
  const w = PAGE_W / count;
  const rng = mulberry32((sheet.seed || 1) ^ 0x5bd1e995);
  const SY = 18;
  for (let i = 0; i < count; i++) {
    const g = new THREE.PlaneGeometry(w * 0.97, PAGE_H, 2, SY);
    const p = g.attributes.position, uv = g.attributes.uv;
    for (let k = 0; k < p.count; k++) {
      const col = k % 3;
      let x = p.getX(k);
      if (col !== 1) x += (rng() - 0.5) * w * 0.12; // ragged cut edge
      else x += (rng() - 0.5) * w * 0.04;
      p.setX(k, x);
      uv.setX(k, (i + 0.5 + x / w) / count);
    }
    const n = p.count;
    const cols = new Float32Array(n * 3);
    for (let k = 0; k < n; k++) {
      const v = k % 3 === 1 ? 1 : 0.9; // slightly darker torn fibre edges
      cols[k * 3] = v; cols[k * 3 + 1] = v; cols[k * 3 + 2] = v * 0.98;
    }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    p.setUsage(THREE.DynamicDrawUsage);
    g.attributes.normal.setUsage(THREE.DynamicDrawUsage);
    const m = new THREE.Mesh(g, sheet.material);
    m.castShadow = true;
    m.position.x = -PAGE_W / 2 + w * (i + 0.5);
    m.userData.base = new Float32Array(p.array);
    m.userData.phase = rng() * 6.28;
    m.userData.curl = 0.6 + rng() * 0.8;           // curl tightness
    m.userData.twist = (rng() - 0.5) * 2.4;        // helical twist
    m.userData.side = rng() < 0.5 ? -1 : 1;
    m.userData.halfW = w * 0.5;
    strips.push(m);
  }
  return strips;
}

// Curl a strip (called per frame while it spills out). Real shreds curl
// along their length (paper fibre memory) and twist a little.
export function curlStrip(strip, amt, time) {
  const pos = strip.geometry.attributes.position;
  const a = pos.array;
  const base = strip.userData.base;
  const ph = strip.userData.phase;
  const ck = (strip.userData.curl || 1) * amt * 2.4;    // curvature (1/m)
  const tw = (strip.userData.twist || 0) * amt;
  const sd = strip.userData.side || 1;
  const hw = strip.userData.halfW || 0.0075;
  const wob = Math.sin(time * 3 + ph) * 0.004 * Math.min(1, amt);
  for (let k = 0; k < pos.count; k++) {
    const bx = base[k * 3], by = base[k * 3 + 1];
    const yy = by / PAGE_H + 0.5;                 // 0 at the cut end .. 1
    const sArc = yy * PAGE_H;
    // bend along the length around an axis parallel to x
    const phi = sArc * ck * yy;                     // tighter towards the free end
    let y, z;
    if (Math.abs(ck * yy) < 1e-4) { y = sArc; z = 0; }
    else { const R = 1 / (ck * yy); y = Math.sin(phi) * R; z = (1 - Math.cos(phi)) * R; }
    // twist about the strip's own axis
    const ang = tw * yy + Math.sin(yy * 7 + ph) * 0.15 * amt;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    a[k * 3] = bx * ca + Math.sin(yy * 5 + ph) * 0.004 * amt * sd;
    a[k * 3 + 1] = y - PAGE_H / 2;
    a[k * 3 + 2] = bx * sa + hw * Math.abs(sa) + z * 0.6 + wob * yy;
  }
  pos.needsUpdate = true;
  strip.geometry.computeVertexNormals();
}
