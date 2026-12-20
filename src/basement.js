// Rough basement dressing: PBR canvas textures (colour + roughness + normal
// maps from a procedural height field), wet puddles, exposed pipes and beams,
// caged bulbs that flicker, cardboard junk. Placeholder art, all procedural.
import * as THREE from 'three';
import { mulberry32, fbm3 } from './rng.js';

// ---------------------------------------------------------------- helpers
function mkCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

function toTex(canvas, repeat, srgb) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat[0], repeat[1]);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// Height (0..255 grey canvas) -> tangent-space normal map canvas (tileable Sobel).
function normalFromHeight(hc, strength) {
  const w = hc.width, h = hc.height;
  const src = hc.getContext('2d').getImageData(0, 0, w, h).data;
  const out = mkCanvas(w, h);
  const g = out.getContext('2d');
  const img = g.createImageData(w, h);
  const H = (x, y) => src[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (H(x + 1, y) - H(x - 1, y)) * strength;
      const dy = (H(x, y + 1) - H(x, y - 1)) * strength;
      const l = Math.hypot(dx, dy, 1);
      const i = (y * w + x) * 4;
      img.data[i] = (-dx / l * 0.5 + 0.5) * 255;
      img.data[i + 1] = (dy / l * 0.5 + 0.5) * 255;
      img.data[i + 2] = (1 / l * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return out;
}

// Fill a canvas from a per-pixel function (tileable fbm uses wrapped coords).
function pixelFill(c, fn) {
  const g = c.getContext('2d');
  const img = g.createImageData(c.width, c.height);
  for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
    const v = fn(x, y);
    const i = (y * c.width + x) * 4;
    img.data[i] = v[0]; img.data[i + 1] = v[1]; img.data[i + 2] = v[2]; img.data[i + 3] = v[3] ?? 255;
  }
  g.putImageData(img, 0, 0);
}

// tileable fbm by sampling a torus-ish wrap: blend 4 offsets
function tfbm(x, y, w, h, f, seed) {
  const u = x / w, v = y / h;
  const a = fbm3(u * f, v * f, seed, 4), b = fbm3((u - 1) * f, v * f, seed, 4);
  const c = fbm3(u * f, (v - 1) * f, seed, 4), d = fbm3((u - 1) * f, (v - 1) * f, seed, 4);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

function crackPaths(g, rng, w, h, n, color, width) {
  g.strokeStyle = color; g.lineCap = 'round';
  for (let k = 0; k < n; k++) {
    let x = rng() * w, y = rng() * h, a = rng() * Math.PI * 2;
    const len = 20 + rng() * 60;
    g.lineWidth = width * (0.5 + rng());
    g.beginPath(); g.moveTo(x, y);
    for (let i = 0; i < len; i++) {
      a += (rng() - 0.5) * 0.9;
      x += Math.cos(a) * 4; y += Math.sin(a) * 4;
      g.lineTo(x, y);
      if (rng() < 0.04) { // branch
        const bx = x, by = y; let ba = a + (rng() < 0.5 ? 1 : -1) * (0.6 + rng());
        g.moveTo(bx, by);
        let cx = bx, cy = by;
        for (let j = 0; j < 8 + rng() * 14; j++) { ba += (rng() - 0.5) * 0.8; cx += Math.cos(ba) * 3; cy += Math.sin(ba) * 3; g.lineTo(cx, cy); }
        g.moveTo(x, y);
      }
    }
    g.stroke();
  }
}

// ---------------------------------------------------------------- materials
export function concreteMaterial(size = 512) {
  const rng = mulberry32(41);
  const W = size, Hh = size;
  const height = mkCanvas(W, Hh), color = mkCanvas(W, Hh), rough = mkCanvas(W, Hh);
  const seed = 3.7;
  // base height: coarse aggregate + pitting
  pixelFill(height, (x, y) => {
    const n = tfbm(x, y, W, Hh, 6, seed) * 0.5 + tfbm(x, y, W, Hh, 24, seed + 9) * 0.35;
    const pit = rng() < 0.012 ? -0.5 : 0;
    const v = Math.max(0, Math.min(255, (0.55 + n * 0.5 + pit) * 255));
    return [v, v, v];
  });
  const hg = height.getContext('2d');
  crackPaths(hg, rng, W, Hh, 10, 'rgba(0,0,0,0.85)', 1.6);
  // expansion joint
  hg.fillStyle = 'rgba(0,0,0,0.9)'; hg.fillRect(0, 0, W, 3); hg.fillRect(0, 0, 3, Hh);

  // colour: dirty grey with oil stains, rust bleed, efflorescence
  pixelFill(color, (x, y) => {
    const n = tfbm(x, y, W, Hh, 5, seed + 2), m = tfbm(x, y, W, Hh, 18, seed + 5);
    const b = 92 + n * 40 + m * 18 + (rng() - 0.5) * 16;
    return [b * 1.02, b, b * 0.95];
  });
  const cg = color.getContext('2d');
  for (let i = 0; i < 28; i++) {
    const x = rng() * W, y = rng() * Hh, r = 15 + rng() * 80;
    const gr = cg.createRadialGradient(x, y, 0, x, y, r);
    const kind = rng();
    const col = kind < 0.5 ? `rgba(20,16,12,${0.25 + rng() * 0.35})` : kind < 0.75 ? `rgba(110,60,25,${0.12 + rng() * 0.15})` : `rgba(200,200,190,${0.08 + rng() * 0.1})`;
    gr.addColorStop(0, col); gr.addColorStop(1, 'rgba(0,0,0,0)');
    cg.fillStyle = gr; cg.beginPath(); cg.ellipse(x, y, r, r * (0.5 + rng() * 0.6), rng() * 3, 0, Math.PI * 2); cg.fill();
  }
  // bake cracks/pits darkness in via multiply with the height field
  cg.globalCompositeOperation = 'multiply'; cg.globalAlpha = 0.6; cg.drawImage(height, 0, 0);
  cg.globalCompositeOperation = 'source-over'; cg.globalAlpha = 1;

  // roughness: mostly rough, damp patches smoother
  pixelFill(rough, (x, y) => {
    const n = tfbm(x, y, W, Hh, 3, seed + 11);
    const v = Math.max(0.35, Math.min(1, 0.86 + n * 0.5)) * 255;
    return [v, v, v];
  });
  const normal = normalFromHeight(height, 2.6);
  return new THREE.MeshStandardMaterial({
    map: toTex(color, [3, 5], true),
    roughnessMap: toTex(rough, [3, 5], false),
    normalMap: toTex(normal, [3, 5], false),
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughness: 1, metalness: 0,
  });
}

export function blockWallMaterial(size = 512) {
  const rng = mulberry32(77);
  const W = size, Hh = size;
  const s = W / 512;
  const height = mkCanvas(W, Hh), color = mkCanvas(W, Hh), rough = mkCanvas(W, Hh);
  const bh = 64 * s, bw = 128 * s, mortar = 5 * s;
  // height: blocks raised, mortar recessed, pitted surface
  pixelFill(height, (x, y) => {
    const row = Math.floor(y / bh);
    const off = row % 2 ? bw / 2 : 0;
    const lx = (x + off) % bw, ly = y % bh;
    const edge = Math.min(lx, bw - lx, ly, bh - ly);
    let v = edge < mortar ? 0.25 : 0.7 + Math.min(1, (edge - mortar) / (6 * s)) * 0.1;
    v += tfbm(x, y, W, Hh, 30, 4.4) * 0.12 + (rng() < 0.01 ? -0.25 : 0);
    v = Math.max(0, Math.min(1, v)) * 255;
    return [v, v, v];
  });
  // colour: old institutional paint (pale green-grey) with water stains,
  // drips, peeling patches showing grey block, black mould at the base
  pixelFill(color, (x, y) => {
    const n = tfbm(x, y, W, Hh, 4, 8.1);
    const base = [128 + n * 20, 138 + n * 18, 126 + n * 16];
    return base;
  });
  const cg = color.getContext('2d');
  // mortar lines darker
  cg.globalCompositeOperation = 'multiply'; cg.drawImage(height, 0, 0); cg.globalCompositeOperation = 'source-over';
  cg.fillStyle = 'rgba(130,140,128,0.55)'; cg.globalCompositeOperation = 'color'; cg.fillRect(0, 0, W, Hh); cg.globalCompositeOperation = 'source-over';
  // drips / water stains
  for (let i = 0; i < 26; i++) {
    const x = rng() * W, y0 = rng() * Hh * 0.4, len = Hh * (0.3 + rng() * 0.7), wd = 2 + rng() * 10;
    const gr = cg.createLinearGradient(0, y0, 0, y0 + len);
    gr.addColorStop(0, 'rgba(70,58,40,0)'); gr.addColorStop(0.15, `rgba(70,58,40,${0.2 + rng() * 0.25})`); gr.addColorStop(1, 'rgba(70,58,40,0)');
    cg.fillStyle = gr; cg.fillRect(x, y0, wd, len);
  }
  // peeling paint
  for (let i = 0; i < 14; i++) {
    const x = rng() * W, y = rng() * Hh, r = 8 + rng() * 30;
    cg.fillStyle = `rgba(150,150,146,${0.6 + rng() * 0.3})`;
    cg.beginPath();
    for (let k = 0; k < 9; k++) { const a = k / 9 * Math.PI * 2; const rr = r * (0.5 + rng() * 0.7); cg[k ? 'lineTo' : 'moveTo'](x + Math.cos(a) * rr, y + Math.sin(a) * rr * 0.8); }
    cg.closePath(); cg.fill();
    cg.strokeStyle = 'rgba(40,40,36,0.35)'; cg.lineWidth = 1; cg.stroke();
  }
  // mould + grime band near the floor (bottom of texture = floor side)
  const gr = cg.createLinearGradient(0, Hh * 0.55, 0, Hh);
  gr.addColorStop(0, 'rgba(25,30,20,0)'); gr.addColorStop(1, 'rgba(25,30,20,0.55)');
  cg.fillStyle = gr; cg.fillRect(0, 0, W, Hh);
  pixelFill(rough, (x, y) => { const v = (0.78 + tfbm(x, y, W, Hh, 6, 2.2) * 0.3) * 255; return [v, v, v]; });
  const normal = normalFromHeight(height, 3.2);
  return new THREE.MeshStandardMaterial({
    map: toTex(color, [5, 1.6], true),
    roughnessMap: toTex(rough, [5, 1.6], false),
    normalMap: toTex(normal, [5, 1.6], false),
    normalScale: new THREE.Vector2(1.2, 1.2),
    roughness: 1,
  });
}

function rustMaterial(base = [92, 64, 44], seed = 1) {
  const rng = mulberry32(seed);
  const c = mkCanvas(256, 64);
  pixelFill(c, (x, y) => {
    const n = tfbm(x, y, 256, 64, 8, seed), m = rng();
    return [base[0] + n * 40 + m * 14, base[1] + n * 26 + m * 10, base[2] + n * 16 + m * 8];
  });
  return new THREE.MeshStandardMaterial({ map: toTex(c, [4, 1], true), roughness: 0.75, metalness: 0.55 });
}

function cardboardMaterial() {
  const rng = mulberry32(5);
  const c = mkCanvas(256, 256);
  const g = c.getContext('2d');
  g.fillStyle = '#9a7449'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1400; i++) { g.fillStyle = `rgba(${60 + rng() * 60},${40 + rng() * 40},20,${rng() * 0.12})`; g.fillRect(rng() * 256, rng() * 256, 1 + rng() * 30, 1); }
  g.fillStyle = 'rgba(120,90,50,0.8)'; g.fillRect(0, 118, 256, 20); // tape
  g.fillStyle = 'rgba(30,20,15,0.75)'; g.font = '700 26px Oswald, Impact, sans-serif';
  g.fillText('SCANNED \u2014 DISCARD', 22, 196);
  g.font = '16px "Special Elite", monospace'; g.fillText('OMNIVORE AI / LOT ' + (1000 + Math.floor(rng() * 8999)), 22, 222);
  g.strokeStyle = 'rgba(30,20,15,0.6)'; g.lineWidth = 3; g.strokeRect(14, 170, 228, 62);
  // water damage
  const gr = g.createRadialGradient(40, 250, 0, 40, 250, 120); gr.addColorStop(0, 'rgba(50,35,20,0.45)'); gr.addColorStop(1, 'rgba(50,35,20,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({ map: t, roughness: 0.95 });
}

function puddleAlpha(rng) {
  const c = mkCanvas(128, 128);
  pixelFill(c, (x, y) => {
    const dx = (x - 64) / 64, dy = (y - 64) / 64;
    const r = Math.hypot(dx, dy) + fbm3(dx * 2.5, dy * 2.5, rng() * 10, 3) * 0.55;
    const a = Math.max(0, Math.min(1, (0.85 - r) * 5)) * 255;
    return [a, a, a, 255];
  });
  return new THREE.CanvasTexture(c);
}

// ---------------------------------------------------------------- dressing
export function buildBasement(world) {
  const S = world.scene;
  const rng = mulberry32(19);
  const steel = new THREE.MeshStandardMaterial({ color: 0x3a3d40, roughness: 0.55, metalness: 0.85 });
  const rust = rustMaterial([88, 58, 40], 3);
  const copper = rustMaterial([110, 70, 45], 9); copper.metalness = 0.8;
  const pvc = new THREE.MeshStandardMaterial({ color: 0x8b8d84, roughness: 0.6 });
  const out = { flarePoints: [], bulbs: [], update: null };

  // ceiling I-beams across the room + pipes running the length
  for (let z = -9; z <= 1.5; z += 1.75) {
    const web = new THREE.Mesh(new THREE.BoxGeometry(8, 0.22, 0.02), rust);
    web.position.set(0, 3.07, z); S.add(web);
    for (const dy of [-0.11, 0.11]) {
      const fl = new THREE.Mesh(new THREE.BoxGeometry(8, 0.015, 0.12), rust);
      fl.position.set(0, 3.07 + dy, z); S.add(fl);
    }
  }
  const pipes = [
    { x: -2.6, y: 2.8, r: 0.07, m: rust }, { x: -2.35, y: 2.85, r: 0.035, m: copper },
    { x: 2.2, y: 2.78, r: 0.11, m: pvc }, { x: 2.55, y: 2.88, r: 0.03, m: copper }, { x: 0.9, y: 2.92, r: 0.045, m: steel },
  ];
  for (const p of pipes) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(p.r, p.r, 12.4, 12), p.m);
    m.rotation.x = Math.PI / 2; m.position.set(p.x, p.y, -3.75); m.castShadow = false; S.add(m);
    for (let z = -9.5; z < 2.5; z += 1.75) { // clamps / joints
      const j = new THREE.Mesh(new THREE.CylinderGeometry(p.r * 1.25, p.r * 1.25, 0.06, 12), steel);
      j.rotation.x = Math.PI / 2; j.position.set(p.x, p.y, z + 0.2); S.add(j);
      const hang = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 3.2 - p.y, 4), steel);
      hang.position.set(p.x, (3.2 + p.y) / 2, z + 0.2); S.add(hang);
    }
  }
  // sheet-metal duct
  const duct = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.35, 12.4), new THREE.MeshStandardMaterial({ color: 0x8d9398, roughness: 0.35, metalness: 0.9 }));
  duct.position.set(-1.0, 2.86, -3.75); S.add(duct);

  // caged bare bulbs on cords: warm pools of light, one of them dying
  const bulbMat = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffc27a, emissiveIntensity: 9, toneMapped: true });
  const cage = new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.5, metalness: 0.8, wireframe: true });
  const spots = [{ x: 0.15, z: -1.7, drop: 0.7, i: 3.2 }, { x: -1.2, z: -4.6, drop: 0.55, i: 3.6 }, { x: 1.3, z: -7.3, drop: 0.6, i: 3, dying: true }];
  for (const b of spots) {
    const y = 3.2 - b.drop;
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, b.drop, 4), new THREE.MeshBasicMaterial({ color: 0x111111 }));
    cord.position.set(b.x, 3.2 - b.drop / 2, b.z); S.add(cord);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 10), bulbMat.clone());
    bulb.position.set(b.x, y - 0.05, b.z); S.add(bulb);
    const cg = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.75), cage);
    cg.position.copy(bulb.position); cg.rotation.x = Math.PI; S.add(cg);
    const light = new THREE.PointLight(0xffb867, b.i, 6.5, 1.6);
    light.position.copy(bulb.position);
    S.add(light);
    out.bulbs.push({ light, bulb, base: b.i, dying: !!b.dying, t: rng() * 10 });
    out.flarePoints.push(bulb.position.clone());
  }

  // wet puddles: glossy decals that catch the bulbs' highlights
  const wet = new THREE.MeshStandardMaterial({ color: 0x1a1a1c, roughness: 0.04, metalness: 0.2, transparent: true, depthWrite: false, envMapIntensity: 2.2 });
  const puddles = [[0.6, -1.4, 0.9, 0.5], [-1.1, -3.2, 1.3, 0.7], [0.9, -5.4, 1.0, 0.6], [-0.4, -7.6, 1.6, 0.8], [1.8, 0.9, 0.7, 0.4]];
  for (const [x, z, sx, sz] of puddles) {
    const m = wet.clone(); m.alphaMap = puddleAlpha(rng); m.opacity = 0.85;
    const p = new THREE.Mesh(new THREE.PlaneGeometry(sx, sz), m);
    p.rotation.x = -Math.PI / 2; p.rotation.z = rng() * Math.PI; p.position.set(x, 0.003, z);
    p.receiveShadow = true; S.add(p);
  }
  // floor drain
  const drain = new THREE.Mesh(new THREE.CircleGeometry(0.14, 20), new THREE.MeshStandardMaterial({ color: 0x1b1b1b, roughness: 0.4, metalness: 0.9, wireframe: false }));
  drain.rotation.x = -Math.PI / 2; drain.position.set(-0.4, 0.004, -7.6); S.add(drain);
  for (let i = -3; i <= 3; i++) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.006, 0.012), steel);
    bar.position.set(-0.4, 0.007, -7.6 + i * 0.035); S.add(bar);
  }

  // junk: cardboard boxes of discarded books, pallets, mop bucket
  const card = cardboardMaterial();
  const stack = (x, z, n, rot) => {
    let y = 0;
    for (let i = 0; i < n; i++) {
      const w = 0.45 + rng() * 0.15, h = 0.3 + rng() * 0.12, d = 0.35 + rng() * 0.1;
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), card);
      b.position.set(x + (rng() - 0.5) * 0.06, y + h / 2, z + (rng() - 0.5) * 0.06);
      b.rotation.y = rot + (rng() - 0.5) * 0.25;
      b.castShadow = true; b.receiveShadow = true; S.add(b);
      world.addBox(b);
      y += h;
    }
  };
  stack(-3.2, 1.2, 3, 0.2); stack(-2.6, 1.6, 2, -0.3); stack(3.1, 1.4, 3, 0.1);
  stack(-3.2, -9.3, 4, 0.05); stack(-2.6, -9.4, 2, 0.4); stack(2.9, -9.3, 3, -0.2);
  const wood = new THREE.MeshStandardMaterial({ color: 0x7a6040, roughness: 0.9 });
  const pallet = (x, z, ry) => {
    const g = new THREE.Group();
    for (let i = 0; i < 5; i++) { const s = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.022, 0.14), wood); s.position.set(0, 0.13, -0.4 + i * 0.2); g.add(s); }
    for (const zz of [-0.4, 0, 0.4]) { const s = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.1, 0.1), wood); s.position.set(0, 0.06, zz); g.add(s); }
    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    g.position.set(x, 0, z); g.rotation.y = ry; S.add(g);
  };
  pallet(2.6, -9.0, 0.3);
  // leaning pallet against the left wall
  const lp = new THREE.Group(); S.add(lp);
  const bucket = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.14, 0.3, 16, 1, true), new THREE.MeshStandardMaterial({ color: 0xb8961c, roughness: 0.6, side: THREE.DoubleSide }));
  bucket.position.set(2.2, 0.15, 1.7); bucket.castShadow = true; S.add(bucket);
  const water = new THREE.Mesh(new THREE.CircleGeometry(0.15, 16), new THREE.MeshStandardMaterial({ color: 0x2d2a1e, roughness: 0.05 }));
  water.rotation.x = -Math.PI / 2; water.position.set(2.2, 0.22, 1.7); S.add(water);
  const mop = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.3, 6), wood);
  mop.position.set(2.25, 0.75, 1.65); mop.rotation.z = 0.25; S.add(mop);
  // scattered dead books on the floor
  const bookCols = [0x5a1f1f, 0x1f2f4a, 0x2f3f2a, 0x4a3a1f, 0x222222];
  for (let i = 0; i < 9; i++) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.035, 0.23), new THREE.MeshStandardMaterial({ color: bookCols[i % 5], roughness: 0.8 }));
    const side = rng() < 0.5 ? -1 : 1;
    b.position.set(side * (2.4 + rng() * 0.9), 0.018 + (rng() < 0.3 ? 0.035 : 0), -1 - rng() * 8);
    b.rotation.y = rng() * Math.PI; b.castShadow = true; b.receiveShadow = true; S.add(b);
  }

  out.update = (dt, t) => {
    for (const b of out.bulbs) {
      b.t += dt;
      let k = 1 + Math.sin(b.t * 11) * 0.015 + Math.sin(b.t * 2.3) * 0.02;
      if (b.dying) {
        // sputters: random brownouts
        const s = Math.sin(b.t * 0.7) * Math.sin(b.t * 1.9);
        if (s > 0.55) k *= Math.random() < 0.5 ? 0.15 : 0.6 + Math.random() * 0.4;
      }
      b.light.intensity = b.base * k;
      b.bulb.material.emissiveIntensity = 9 * k;
      b.k = k;
    }
  };
  return out;
}
