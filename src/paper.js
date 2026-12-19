// Procedural paper: printed page texture (front + back), a deformable sheet
// that crumples into a faceted ball, and shredded strips.
import * as THREE from 'three';
import { mulberry32, noise3, fbm3, smoothstep, clamp } from './rng.js';

export const PAGE_W = 0.21;   // A5-ish book page scaled up to A4 so it reads on phones
export const PAGE_H = 0.297;
export const BALL_R = 0.034;

const TEX_W = 1024, TEX_H = 724; // two 512x724 pages side by side (front | back)

// ---------------------------------------------------------------- texture
let grainCanvas = null;
function getGrain() {
  if (grainCanvas) return grainCanvas;
  grainCanvas = document.createElement('canvas');
  grainCanvas.width = 256; grainCanvas.height = 256;
  const g = grainCanvas.getContext('2d');
  const img = g.createImageData(256, 256);
  const rng = mulberry32(99);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 236 + rng() * 19 - (rng() < 0.004 ? 40 : 0);
    img.data[i] = v; img.data[i + 1] = v - 3; img.data[i + 2] = v - 12; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return grainCanvas;
}

function wrapLines(ctx, text, maxW) {
  const words = text.split(' ');
  const lines = [];
  let line = '';
  for (const w of words) {
    const test = line ? line + ' ' + w : w;
    if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = w; }
    else line = test;
  }
  if (line) lines.push(line);
  return lines;
}

function drawJustified(ctx, line, x, y, maxW, last) {
  const words = line.split(' ');
  if (last || words.length < 2) { ctx.fillText(line, x, y); return; }
  const total = words.reduce((s, w) => s + ctx.measureText(w).width, 0);
  const gap = (maxW - total) / (words.length - 1);
  if (gap > 18) { ctx.fillText(line, x, y); return; }
  let cx = x;
  for (const w of words) { ctx.fillText(w, cx, y); cx += ctx.measureText(w).width + gap; }
}

function drawPageSide(ctx, ox, book, page, side) {
  const W = 512, H = 724, M = 50;
  const rng = page.rng;
  // paper base + grain + yellowed edges
  ctx.save();
  ctx.translate(ox, 0);
  ctx.fillStyle = ctx.createPattern(getGrain(), 'repeat');
  ctx.fillRect(0, 0, W, H);
  const edge = ctx.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, H * 0.75);
  edge.addColorStop(0, 'rgba(190,160,100,0)');
  edge.addColorStop(1, 'rgba(170,135,70,0.28)');
  ctx.fillStyle = edge; ctx.fillRect(0, 0, W, H);
  // gutter shadow (binding side)
  const gx = side === 0 ? 0 : W - 26;
  const gut = ctx.createLinearGradient(gx, 0, side === 0 ? 26 : W, 0);
  gut.addColorStop(side === 0 ? 0 : 1, 'rgba(90,70,40,0.25)');
  gut.addColorStop(side === 0 ? 1 : 0, 'rgba(90,70,40,0)');
  ctx.fillStyle = gut; ctx.fillRect(gx, 0, 26, H);

  ctx.fillStyle = '#1d1a17';
  ctx.textBaseline = 'alphabetic';
  // running head
  ctx.font = 'italic 15px "EB Garamond", Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText(side === 0 ? book.title : book.author, W / 2, 34);
  ctx.textAlign = 'left';
  let y = 72;
  const paras = side === 0 ? page.paragraphs : page.backParagraphs;
  if (side === 0 && page.chapter) {
    ctx.textAlign = 'center';
    ctx.font = '600 26px "EB Garamond", Georgia, serif';
    ctx.fillText(page.chapter, W / 2, y + 40);
    ctx.font = 'italic 19px "EB Garamond", Georgia, serif';
    ctx.fillText(page.chapterTitle, W / 2, y + 68);
    ctx.textAlign = 'left';
    y += 110;
  }
  ctx.font = '17px "EB Garamond", Georgia, serif';
  const maxW = W - M * 2;
  const LH = 21.5;
  let first = side === 0 && !!page.chapter;
  outer: for (const p of paras) {
    let lines;
    if (first) {
      // drop cap
      const capCh = p.charAt(0);
      ctx.font = '600 52px "EB Garamond", Georgia, serif';
      ctx.fillText(capCh, M, y + 30);
      const capW = ctx.measureText(capCh).width + 6;
      ctx.font = '17px "EB Garamond", Georgia, serif';
      const rest = p.slice(1);
      const head = wrapLines(ctx, rest, maxW - capW);
      const l0 = head.slice(0, 2);
      l0.forEach((l, i) => drawJustified(ctx, l, M + capW, y + i * LH, maxW - capW, false));
      y += LH * 2;
      lines = wrapLines(ctx, head.slice(2).join(' '), maxW);
      first = false;
    } else {
      lines = wrapLines(ctx, p, maxW - 22);
      if (lines.length) { lines = wrapLines(ctx, '\u2003' + p, maxW); }
    }
    for (let i = 0; i < lines.length; i++) {
      if (y > H - 64) break outer;
      drawJustified(ctx, lines[i], M, y, maxW, i === lines.length - 1);
      y += LH;
    }
  }
  // folio
  ctx.font = '15px "EB Garamond", Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText(String(page.number + side), W / 2, H - 28);
  ctx.textAlign = 'left';

  if (side === 0 && page.stamp) {
    // Omnivore scan stamp
    ctx.save();
    ctx.translate(W - 150 + rng() * 30, 120 + rng() * 380);
    ctx.rotate(-0.35 + rng() * 0.3);
    ctx.globalAlpha = 0.72;
    ctx.strokeStyle = '#b3261e'; ctx.fillStyle = '#b3261e';
    ctx.lineWidth = 4;
    ctx.strokeRect(-92, -30, 184, 60);
    ctx.font = '700 22px Oswald, Impact, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('SCANNED', 0, -2);
    ctx.font = '500 11px Oswald, Impact, sans-serif';
    ctx.fillText('OMNIVORE AI \u2022 INGESTED', 0, 18);
    ctx.restore();
  }
  if (side === 0 && page.coffee) {
    ctx.save();
    ctx.globalAlpha = 0.22;
    ctx.strokeStyle = '#6b3d14';
    ctx.lineWidth = 7;
    const cx = 80 + rng() * 350, cy = 120 + rng() * 480;
    ctx.beginPath(); ctx.arc(cx, cy, 52, 0.3, Math.PI * 1.85); ctx.stroke();
    ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(cx + 3, cy + 2, 46, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

const texPool = [];
export function makePageTexture(book, page, renderer) {
  const canvas = texPool.pop() || document.createElement('canvas');
  canvas.width = TEX_W; canvas.height = TEX_H;
  const ctx = canvas.getContext('2d');
  drawPageSide(ctx, 0, book, page, 0);
  drawPageSide(ctx, 512, book, page, 1);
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
function patchMaterial(mat) {
  mat.onBeforeCompile = (shader) => {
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
    roughness: 0.92,
    metalness: 0,
    side: THREE.DoubleSide,
    flatShading: true,
    vertexColors: true,
    envMapIntensity: 0.6,
  }));
}

// ------------------------------------------------------------ crumpling
const SEG_X = 26, SEG_Y = 36;

// Fold centres on the unit sphere. Cells between them become the facets
// of the finished ball; cell borders become the deep creases.
function fibonacciPoints(n, rng) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const y = 1 - (i + 0.5) / n * 2;
    const r = Math.sqrt(1 - y * y);
    const th = i * 2.399963 + rng() * 0.9;
    const x = Math.cos(th) * r, z = Math.sin(th) * r;
    const j = 0.35;
    const p = [x + (rng() - 0.5) * j, y + (rng() - 0.5) * j, z + (rng() - 0.5) * j];
    const l = Math.hypot(p[0], p[1], p[2]);
    pts.push([p[0] / l, p[1] / l, p[2] / l]);
  }
  return pts;
}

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
    const s = rng() * 100;
    this.flat = new Float32Array(pos.array);
    this.wrinkle = new Float32Array(n * 3);   // stage A displacement (curl + wrinkles)
    this.ball = new Float32Array(n * 3);      // final crumpled ball positions
    this.delay = new Float32Array(n);
    this.crease = new Float32Array(n);
    const folds = fibonacciPoints(16 + Math.floor(rng() * 8), rng);
    const bulge = folds.map(() => 0.75 + rng() * 0.55);
    const twist = (rng() - 0.5) * 2.2;
    const diag = Math.hypot(PAGE_W / 2, PAGE_H / 2);
    // a few random straight fold lines across the sheet for the early stage
    const lines = [];
    for (let k = 0; k < 4; k++) {
      const a = rng() * Math.PI;
      lines.push({ nx: Math.cos(a), ny: Math.sin(a), d: (rng() - 0.5) * 0.12, amp: (rng() < 0.5 ? -1 : 1) * (0.012 + rng() * 0.02) });
    }
    for (let i = 0; i < n; i++) {
      const x = this.flat[i * 3], y = this.flat[i * 3 + 1];
      const u = x / (PAGE_W / 2), v = y / (PAGE_H / 2);
      // ---- stage A: soft wrinkles + fold ridges + edges curling toward the viewer
      let z = fbm3(u * 2.2 + s, v * 2.2, s, 3) * 0.012;
      for (const L of lines) {
        const dist = x * L.nx + y * L.ny - L.d;
        z += L.amp * Math.exp(-Math.abs(dist) * 60) ; // sharp ridge
      }
      const rr = Math.hypot(x, y) / diag;
      z += rr * rr * 0.05;
      this.wrinkle[i * 3] = -x * rr * 0.08;
      this.wrinkle[i * 3 + 1] = -y * rr * 0.08;
      this.wrinkle[i * 3 + 2] = z;

      // ---- stage B: wrap the sheet around a ball, then facet it
      const theta = Math.atan2(v, u) + twist * rr + noise3(u * 1.7, v * 1.7, s + 3) * 0.6;
      const phi = Math.pow(rr, 0.85) * Math.PI * 0.93 + noise3(u * 2.3, v * 2.3, s + 9) * 0.35;
      let dx = Math.sin(phi) * Math.cos(theta);
      let dy = Math.sin(phi) * Math.sin(theta);
      let dz = Math.cos(phi);
      // nearest two fold centres -> faceted cells with creases between them
      let f1 = 9, f2 = 9, c1 = 0;
      for (let k = 0; k < folds.length; k++) {
        const f = folds[k];
        const d = (dx - f[0]) ** 2 + (dy - f[1]) ** 2 + (dz - f[2]) ** 2;
        if (d < f1) { f2 = f1; f1 = d; c1 = k; } else if (d < f2) f2 = d;
      }
      const edgeDist = Math.sqrt(f2) - Math.sqrt(f1); // 0 on a crease
      const creaseAmt = 1 - smoothstep(0, 0.22, edgeDist);
      // layered crinkles: fine wrinkles use sheet-space coords so neighbours stay coherent
      const fine = fbm3(u * 6 + s, v * 6, s * 0.5, 3);
      const R = BALL_R * (0.94 + 0.16 * bulge[c1] * (1 - creaseAmt * 0.9) - creaseAmt * 0.12 + fine * 0.16 + (rng() - 0.5) * 0.04);
      this.ball[i * 3] = dx * R;
      this.ball[i * 3 + 1] = dy * R;
      this.ball[i * 3 + 2] = dz * R;
      this.crease[i] = clamp(creaseAmt * 0.8 + Math.max(0, -fine) * 0.9 + rr * 0.25, 0, 1);
      // edges get grabbed first, centre last
      this.delay[i] = clamp((1 - rr) * 0.38 + (noise3(u * 3, v * 3, s + 20) * 0.5 + 0.5) * 0.18, 0, 0.6);
    }
  }

  // t in [0,1]: 0 = flat sheet, 1 = tight ball
  setCrumple(t) {
    this.t = t;
    const arr = this.geometry.attributes.position.array;
    const col = this.colors;
    const n = this.flat.length / 3;
    const aA = smoothstep(0.0, 0.3, t);              // wrinkle-in
    const ballScale = 1 + 1.6 * (1 - smoothstep(0.35, 1.0, t)); // loose ball -> tight ball
    const jitter = t > 0 && t < 1 ? Math.sin(t * 60) * 0.0015 : 0;
    for (let i = 0; i < n; i++) {
      const i3 = i * 3;
      const ax = this.flat[i3] + this.wrinkle[i3] * aA;
      const ay = this.flat[i3 + 1] + this.wrinkle[i3 + 1] * aA;
      const az = this.flat[i3 + 2] + this.wrinkle[i3 + 2] * aA;
      const d = this.delay[i];
      const s = smoothstep(0.18 + d, 0.18 + d + 0.42, t);
      const bx = this.ball[i3] * ballScale, by = this.ball[i3 + 1] * ballScale, bz = this.ball[i3 + 2] * ballScale;
      // arc toward the viewer as edges fold in, so the sheet folds around rather than through
      const arc = Math.sin(s * Math.PI) * 0.03;
      arr[i3] = ax + (bx - ax) * s;
      arr[i3 + 1] = ay + (by - ay) * s;
      arr[i3 + 2] = az + (bz - az) * s + arc + jitter * (this.crease[i] - 0.5);
      const shade = 1 - this.crease[i] * 0.42 * smoothstep(0.1, 1, t) ;
      col[i3] = shade; col[i3 + 1] = shade; col[i3 + 2] = shade * 0.985;
    }
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.color.needsUpdate = true;
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
    releaseTexture(this.texture);
  }
}

// --------------------------------------------------------------- shredding
// Splits a page into vertical strips that share the page texture.
export function makeShredStrips(sheet, count = 14) {
  const strips = [];
  const w = PAGE_W / count;
  for (let i = 0; i < count; i++) {
    const g = new THREE.PlaneGeometry(w * 0.96, PAGE_H, 1, 10);
    const uv = g.attributes.uv;
    for (let k = 0; k < uv.count; k++) {
      uv.setX(k, (i + uv.getX(k)) / count);
    }
    const n = g.attributes.position.count;
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
    const m = new THREE.Mesh(g, sheet.material);
    m.castShadow = true;
    m.position.x = -PAGE_W / 2 + w * (i + 0.5);
    m.userData.base = new Float32Array(g.attributes.position.array);
    m.userData.phase = Math.random() * 6.28;
    strips.push(m);
  }
  return strips;
}

// Curl a strip a bit (called per frame while it falls)
export function curlStrip(strip, amt, time) {
  const pos = strip.geometry.attributes.position;
  const base = strip.userData.base;
  const ph = strip.userData.phase;
  for (let k = 0; k < pos.count; k++) {
    const y = base[k * 3 + 1];
    const yy = (y / PAGE_H + 0.5);
    pos.array[k * 3 + 2] = Math.sin(yy * 9 + ph + time * 3) * 0.012 * amt + yy * yy * 0.03 * amt;
    pos.array[k * 3] = base[k * 3] + Math.sin(yy * 5 + ph) * 0.004 * amt;
  }
  pos.needsUpdate = true;
}
