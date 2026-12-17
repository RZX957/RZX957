// GRIND station — procedural props: pedestal bench grinder (spark test), abrasive chop saw
// (cut), 2×72 belt grinder + cotton buff (polish). Static parts are merged per material to
// keep draw calls low; moving parts (wheels, saw arm, belt) are separate meshes.
// Spinning wheels use a motion-blur shader: the face texture is integrated over the arc
// swept during the camera shutter (ω·t_shutter), so a 3450 rpm wheel reads as smeared rings
// instead of strobing (wagon-wheel aliasing).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { canvasTex, rng } from '../core/environment.js';

// ---- layout (station-local metres) ----------------------------------------------------
export const L = {
  bench: { base: new THREE.Vector3(-1.45, 0, -0.45), shaftY: 1.0, R: 0.1, W: 0.025, frontZ: -0.26, backZ: -0.64, contactPhi: THREE.MathUtils.degToRad(52) },
  chop: {
    c: new THREE.Vector3(0.35, 0, -0.32), standTop: 0.615, baseTop: 0.655, bar: 0.022, zCut: -0.12, R: 0.178,
    pivot: new THREE.Vector3(0.08, 0.823, -0.16), arm: 0.27, barZ0: -0.52, barZ1: 0.045,
  },
  polish: {
    top: 0.875, beltX: 1.45, beltW: 0.05, faceZ: -0.128, pieceY: 1.2,
    drive: [-0.52, 1.0, 0.1], lowIdler: [-0.16, 0.985, 0.03], topIdler: [-0.16, 1.42, 0.035],
    buff: new THREE.Vector3(1.93, 1.12, -0.3), buffR: 0.1, buffW: 0.045,
  },
};

// ---- geometry helpers -----------------------------------------------------------------
class Merger {
  constructor() { this.lists = new Map(); }
  add(key, geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    let g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const n of Object.keys(g.attributes)) if (n !== 'position' && n !== 'normal' && n !== 'uv') g.deleteAttribute(n);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1));
    g.applyMatrix4(m);
    if (!this.lists.has(key)) this.lists.set(key, []);
    this.lists.get(key).push(g);
    return this;
  }
  box(key, sx, sy, sz, x, y, z, rx = 0, ry = 0, rz = 0) { return this.add(key, new THREE.BoxGeometry(sx, sy, sz), x, y, z, rx, ry, rz); }
  /** cylinder along an axis 'x' | 'y' | 'z' */
  cyl(key, r0, r1, len, axis, x, y, z, seg = 24) {
    const g = new THREE.CylinderGeometry(r0, r1, len, seg);
    if (axis === 'x') g.rotateZ(-Math.PI / 2); else if (axis === 'z') g.rotateX(Math.PI / 2);
    return this.add(key, g, x, y, z);
  }
  build(parent, mats) {
    const out = {};
    for (const [key, list] of this.lists) {
      const mesh = new THREE.Mesh(mergeGeometries(list), mats[key]);
      mesh.castShadow = true; mesh.receiveShadow = true;
      parent.add(mesh); out[key] = mesh;
    }
    return out;
  }
}

/** Open shell of a cylinder around +Z covering XY-plane angles phi0..phi1. */
function shellZ(r, w, phi0, phi1, seg = 32) {
  const g = new THREE.CylinderGeometry(r, r, w, seg, 1, true, phi0 + Math.PI / 2, phi1 - phi0);
  g.rotateX(Math.PI / 2);
  return g;
}
function ringZ(r0, r1, phi0, phi1, seg = 32) { return new THREE.RingGeometry(r0, r1, seg, 1, phi0, phi1 - phi0); }

// ---- textures -------------------------------------------------------------------------
function grain(g, w, h, base, spread, n, seed) {
  const r = rng(seed);
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  for (let i = 0; i < n; i++) {
    const v = r();
    const c = spread(v, r);
    g.fillStyle = c; g.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 2);
  }
}
function arcText(g, text, cx, cy, rad, start, size, color) {
  g.save(); g.fillStyle = color; g.font = `bold ${size}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  let a = start;
  for (const ch of text) {
    const cw = g.measureText(ch).width;
    a += cw / 2 / rad;
    g.save(); g.translate(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad); g.rotate(a + Math.PI / 2); g.fillText(ch, 0, 0); g.restore();
    a += cw / 2 / rad + 0.01;
  }
  g.restore();
}

function benchFaceTex() {
  return canvasTex(512, 512, (g, w) => {
    grain(g, w, w, '#77736c', (v) => `rgba(${v < 0.5 ? 30 : 210},${v < 0.5 ? 28 : 205},${v < 0.5 ? 26 : 195},0.35)`, 26000, 5);
    const c = w / 2;
    // blotter (paper label) — the classic printed ring on a vitrified wheel
    g.fillStyle = '#1d4f9a'; g.beginPath(); g.arc(c, c, w * 0.3, 0, 7); g.fill();
    g.fillStyle = '#e9e4d6'; g.beginPath(); g.arc(c, c, w * 0.27, 0, 7); g.fill();
    g.fillStyle = '#c4261d'; g.beginPath(); g.arc(c, c, w * 0.2, 0, 7); g.fill();
    arcText(g, 'A36-P5-V  ·  MAX 3600 RPM  ·  Ø200 ', c, c, w * 0.235, -1.6, 17, '#1d2a44');
    g.fillStyle = '#9aa0a6'; g.beginPath(); g.arc(c, c, w * 0.12, 0, 7); g.fill();
    g.fillStyle = '#3a3c40'; g.beginPath(); g.arc(c, c, w * 0.05, 0, 7); g.fill();
    // a dressing scuff and chalk mark (they smear into rings when spinning)
    g.strokeStyle = 'rgba(240,240,230,0.7)'; g.lineWidth = 9; g.beginPath(); g.arc(c, c, w * 0.42, 0.3, 0.75); g.stroke();
    g.fillStyle = 'rgba(20,18,16,0.6)'; g.beginPath(); g.arc(c + w * 0.38, c + w * 0.1, 14, 0, 7); g.fill();
  });
}
function rimTex(base, seed) {
  return canvasTex(512, 64, (g, w, h) => {
    grain(g, w, h, base, (v) => `rgba(${v * 255 | 0},${v * 250 | 0},${v * 240 | 0},0.45)`, 9000, seed);
    g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(w * 0.3, 0, 10, h);
  });
}
function cutFaceTex() {
  return canvasTex(512, 512, (g, w) => {
    grain(g, w, w, '#1e1b19', (v) => `rgba(${70 + v * 60 | 0},${60 + v * 50 | 0},${50 + v * 40 | 0},0.25)`, 18000, 9);
    const c = w / 2;
    // fibreglass mesh weave
    g.strokeStyle = 'rgba(160,150,120,0.08)'; g.lineWidth = 2;
    for (let i = 0; i < w; i += 10) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, w); g.stroke(); g.beginPath(); g.moveTo(0, i); g.lineTo(w, i); g.stroke(); }
    g.fillStyle = '#b5161b'; g.beginPath(); g.arc(c, c, w * 0.26, 0, 7); g.fill();
    g.fillStyle = '#f2efe6'; g.beginPath(); g.arc(c, c, w * 0.21, 0, 7); g.fill();
    arcText(g, 'METAL CUT-OFF · 355×3.2×25.4 · 80 m/s · ', c, c, w * 0.235, -1.6, 15, '#fff');
    g.fillStyle = '#222'; g.font = 'bold 30px sans-serif'; g.textAlign = 'center'; g.fillText('A24R', c, c - 40); g.fillText('BF', c, c + 55);
    g.fillStyle = '#8d9196'; g.beginPath(); g.arc(c, c, w * 0.09, 0, 7); g.fill();
    g.fillStyle = '#26282b'; g.beginPath(); g.arc(c, c, w * 0.035, 0, 7); g.fill();
  });
}
function buffFaceTex() {
  return canvasTex(512, 512, (g, w) => {
    grain(g, w, w, '#ece4cf', (v) => `rgba(${180 + v * 70 | 0},${170 + v * 70 | 0},${140 + v * 60 | 0},0.3)`, 20000, 13);
    const c = w / 2;
    g.strokeStyle = 'rgba(110,90,60,0.55)'; g.lineWidth = 2; g.setLineDash([5, 4]);
    for (let r = 0.18; r < 0.5; r += 0.05) { g.beginPath(); g.arc(c, c, w * r, 0, 7); g.stroke(); }
    g.setLineDash([]);
    g.fillStyle = 'rgba(70,40,30,0.5)'; g.beginPath(); g.arc(c, c, w * 0.47, 0.2, 1.4); g.arc(c, c, w * 0.40, 1.4, 0.2, true); g.fill(); // rouge loading
    g.fillStyle = '#8d9196'; g.beginPath(); g.arc(c, c, w * 0.1, 0, 7); g.fill();
  });
}
function beltTex(blur) {
  return canvasTex(64, 512, (g, w, h) => {
    grain(g, w, h, '#9a9a9a', (v) => `rgba(${v * 255 | 0},${v * 255 | 0},${v * 255 | 0},0.55)`, blur ? 0 : 9000, 21);
    if (blur) {
      const r = rng(4);
      for (let x = 0; x < w; x++) { const v = 120 + r() * 80 | 0; g.fillStyle = `rgba(${v},${v},${v},0.6)`; g.fillRect(x, 0, 1, h); }
    } else {
      g.fillStyle = 'rgba(30,30,30,0.6)'; g.fillRect(0, h * 0.5, w, 6); // the splice
      g.fillStyle = 'rgba(255,255,255,0.5)'; g.font = 'bold 14px sans-serif'; g.save(); g.translate(w / 2, h * 0.25); g.rotate(Math.PI / 2); g.fillText('CERAMIC', -30, 5); g.restore();
    }
  }, { repeat: [1, 1] });
}

/** Motion-blurred spinning material. kind 'face' (polar UVs) | 'rim' (u = around). */
export function spinMaterial(map, kind, params = {}) {
  const m = new THREE.MeshStandardMaterial({ map, roughness: params.roughness ?? 0.85, metalness: params.metalness ?? 0.0, color: params.color ?? 0xffffff });
  const uBlur = { value: 0 };
  m.userData.uBlur = uBlur;
  const body = kind === 'face'
    ? `vec2 c0 = vMapUv - 0.5; float a = -uBlur * (float(i) + jit) / 12.0; float cs = cos(a), sn = sin(a);
       acc += texture2D(map, vec2(c0.x * cs - c0.y * sn, c0.x * sn + c0.y * cs) + 0.5);`
    : `acc += texture2D(map, vMapUv + vec2(-uBlur * (float(i) + jit) / (12.0 * 6.2832), 0.0));`;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uBlur = uBlur;
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uBlur;')
      .replace('#include <map_fragment>', `#ifdef USE_MAP
  float jit = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  vec4 acc = vec4(0.0);
  for (int i = 0; i < 12; i++) { ${body} }
  diffuseColor *= acc / 12.0;
#endif`);
  };
  m.customProgramCacheKey = () => 'fw-spin-' + kind;
  return m;
}

/** Wheel mesh: cylinder about the given axis with face + rim spin materials. */
function wheelMesh(r, w, axis, faceMat, rimMat, seg = 48) {
  const g = new THREE.CylinderGeometry(r, r, w, seg, 1, false);
  if (axis === 'x') g.rotateZ(-Math.PI / 2); else if (axis === 'z') g.rotateX(Math.PI / 2);
  const mesh = new THREE.Mesh(g, [rimMat, faceMat, faceMat]);
  mesh.castShadow = true; mesh.receiveShadow = true;
  return mesh;
}

// convex hull (monotone chain) of 2D points [[a,b],...]
function hull(pts) {
  pts.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const p of pts) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  up.pop(); lo.pop();
  return lo.concat(up);
}

function beltGeometry(x, w, circles) {
  const pts = [];
  for (const [z, y, r] of circles) for (let k = 0; k < 48; k++) { const a = k / 48 * Math.PI * 2; pts.push([z + Math.cos(a) * (r + 0.0015), y + Math.sin(a) * (r + 0.0015)]); }
  const hp = hull(pts);
  hp.push(hp[0]);
  const n = hp.length;
  const pos = [], nor = [], uv = [], idx = [];
  let acc = 0;
  for (let i = 0; i < n; i++) {
    const p = hp[i], q = hp[(i + 1) % n], o = hp[(i - 1 + n) % n];
    if (i > 0) acc += Math.hypot(p[0] - o[0], p[1] - o[1]);
    // outward normal (hull is CCW in (z,y))
    let tz = q[0] - o[0], ty = q[1] - o[1]; const tl = Math.hypot(tz, ty) || 1; tz /= tl; ty /= tl;
    const nz = ty, ny = -tz;
    for (const s of [-1, 1]) { pos.push(x + s * w / 2, p[1], p[0]); nor.push(0, ny, nz); uv.push(s < 0 ? 0 : 1, acc * 3); }
  }
  for (let i = 0; i < n - 1; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

// ---- builder --------------------------------------------------------------------------
export function buildProps(group) {
  const mats = {
    green: new THREE.MeshStandardMaterial({ color: 0x35574a, roughness: 0.42, metalness: 0.35 }),
    iron: new THREE.MeshStandardMaterial({ color: 0x2b2c2e, roughness: 0.62, metalness: 0.7 }),
    bright: new THREE.MeshStandardMaterial({ color: 0xc8ccd0, roughness: 0.22, metalness: 1.0 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x3a3c3f, roughness: 0.45, metalness: 0.9 }),
    yellow: new THREE.MeshStandardMaterial({ color: 0xd49a18, roughness: 0.38, metalness: 0.15 }),
    red: new THREE.MeshStandardMaterial({ color: 0x9c1f18, roughness: 0.4, metalness: 0.25 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x121212, roughness: 0.85, metalness: 0.0 }),
    wood: new THREE.MeshStandardMaterial({ color: 0x5c3f27, roughness: 0.75, metalness: 0.0 }),
  };
  mats.guardIn = new THREE.MeshStandardMaterial({ color: 0x35574a, roughness: 0.5, metalness: 0.35, side: THREE.DoubleSide });
  mats.yellowDS = new THREE.MeshStandardMaterial({ color: 0xd49a18, roughness: 0.38, metalness: 0.15, side: THREE.DoubleSide });
  const M = new Merger();

  // ============ pedestal bench grinder ============
  const B = L.bench, bx = B.base.x, bz = B.base.z, sy = B.shaftY;
  M.box('iron', 0.44, 0.03, 0.44, bx, 0.015, bz);
  M.cyl('iron', 0.06, 0.13, 0.12, 'y', bx, 0.09, bz);
  M.cyl('green', 0.052, 0.058, 0.72, 'y', bx, 0.5, bz);
  M.box('green', 0.2, 0.025, 0.22, bx, 0.875, bz);
  M.box('green', 0.12, 0.06, 0.16, bx, 0.9, bz);
  M.cyl('green', 0.088, 0.088, 0.25, 'z', bx, sy, bz, 32);           // motor
  M.cyl('dark', 0.078, 0.078, 0.02, 'z', bx, sy, bz + 0.135, 32);     // end bells
  M.cyl('dark', 0.078, 0.078, 0.02, 'z', bx, sy, bz - 0.135, 32);
  M.cyl('bright', 0.008, 0.008, 0.46, 'z', bx, sy, bz);               // shaft
  M.box('red', 0.03, 0.045, 0.012, bx + 0.07, 0.905, bz + 0.105);     // switch
  M.box('bright', 0.05, 0.028, 0.002, bx, sy + 0.04, bz + 0.088);     // name plate
  for (const wz of [B.frontZ, B.backZ]) {
    const s = Math.sign(wz - bz);
    M.cyl('bright', 0.032, 0.032, 0.006, 'z', bx, sy, wz + s * 0.016);
    M.cyl('bright', 0.032, 0.032, 0.006, 'z', bx, sy, wz - s * 0.016);
    M.cyl('dark', 0.014, 0.014, 0.012, 'z', bx, sy, wz + s * 0.024, 6); // nut
    // guard: shell open over the front-right quadrant, inner side plate, outer lip
    M.add('guardIn', shellZ(0.118, 0.044, THREE.MathUtils.degToRad(84), THREE.MathUtils.degToRad(352)), bx, sy, wz);
    M.add('guardIn', ringZ(0.035, 0.118, THREE.MathUtils.degToRad(84), THREE.MathUtils.degToRad(352)), bx, sy, wz - s * 0.022);
    M.add('guardIn', ringZ(0.103, 0.118, THREE.MathUtils.degToRad(84), THREE.MathUtils.degToRad(352)), bx, sy, wz + s * 0.022);
    // spark deflector tongue
    M.box('dark', 0.05, 0.004, 0.05, bx + Math.cos(1.47) * 0.125, sy + Math.sin(1.47) * 0.125, wz, 0, 0, 1.47 - Math.PI / 2);
  }
  // tool rest under the sample (tilted to the contact angle)
  const ca = B.contactPhi;
  const trx = bx + Math.cos(ca) * 0.135 + Math.sin(ca) * 0.016, try_ = sy + Math.sin(ca) * 0.135 - Math.cos(ca) * 0.016;
  M.box('dark', 0.05, 0.006, 0.045, trx, try_, B.frontZ, 0, 0, ca);
  M.box('dark', 0.012, 0.09, 0.012, trx + 0.01, try_ - 0.05, B.frontZ - 0.02);

  // ============ abrasive chop saw on a steel stand ============
  const C = L.chop, cx = C.c.x;
  M.box('dark', 0.72, 0.03, 0.5, cx, C.standTop - 0.015, -0.315);
  for (const [lx, lz] of [[-0.33, -0.54], [0.33, -0.54], [-0.33, -0.09], [0.33, -0.09]]) M.box('dark', 0.04, C.standTop - 0.03, 0.04, cx + lx, (C.standTop - 0.03) / 2, lz);
  M.box('dark', 0.68, 0.02, 0.44, cx, 0.16, -0.315);
  M.box('yellow', 0.5, 0.04, 0.36, cx - 0.04, C.standTop + 0.02, -0.32);       // saw base
  M.box('iron', 0.5, 0.004, 0.36, cx - 0.04, C.baseTop + 0.001, -0.32);
  M.box('rubber', 0.012, 0.004, 0.06, cx, C.baseTop + 0.003, C.zCut);            // wheel slot (dark)
  // vise: fixed jaw (-x), moving jaw (+x), screw + T-handle
  const hb = C.bar / 2;
  M.box('iron', 0.03, 0.05, 0.12, cx - hb - 0.015, C.baseTop + 0.025, -0.3);
  M.box('iron', 0.03, 0.05, 0.12, cx + hb + 0.015, C.baseTop + 0.025, -0.3);
  M.box('dark', 0.006, 0.04, 0.1, cx + hb + 0.001, C.baseTop + 0.024, -0.3);
  M.cyl('bright', 0.007, 0.007, 0.26, 'x', cx + 0.15, C.baseTop + 0.02, -0.3);
  M.cyl('bright', 0.005, 0.005, 0.12, 'z', cx + 0.28, C.baseTop + 0.02, -0.3);
  M.box('yellow', 0.04, 0.09, 0.06, C.pivot.x, C.pivot.y - 0.06, C.pivot.z);   // pivot tower
  M.cyl('bright', 0.016, 0.016, 0.08, 'z', C.pivot.x, C.pivot.y, C.pivot.z);

  // ============ polish bench, 2×72 belt grinder, buffer ============
  const P = L.polish, BX = P.beltX;
  M.box('wood', 1.0, 0.05, 0.62, 1.55, P.top - 0.025, -0.35);
  for (const [lx, lz] of [[1.08, -0.63], [2.02, -0.63], [1.08, -0.07], [2.02, -0.07]]) M.box('dark', 0.05, P.top - 0.05, 0.05, lx, (P.top - 0.05) / 2, lz);
  M.box('dark', 0.95, 0.02, 0.55, 1.55, 0.18, -0.35);
  M.box('red', 0.32, 0.02, 0.5, BX - 0.06, P.top + 0.01, -0.36);                // grinder base plate
  M.cyl('red', 0.082, 0.082, 0.24, 'x', BX - 0.19, P.drive[1], P.drive[0], 32);  // motor
  M.cyl('dark', 0.07, 0.07, 0.03, 'x', BX - 0.325, P.drive[1], P.drive[0], 32);
  M.box('red', 0.16, 0.1 - 0.012, 0.14, BX - 0.19, P.top + 0.06, P.drive[0]);   // motor foot
  M.box('red', 0.025, 0.04, 0.32, BX - 0.04, P.drive[1] - 0.04, -0.34);          // chassis bar
  M.box('red', 0.03, 0.5, 0.03, BX - 0.04, 1.2, -0.2);                           // tool arm
  M.box('red', 0.03, 0.04, 0.1, BX - 0.04, P.topIdler[1], -0.17);
  M.box('red', 0.03, 0.04, 0.1, BX - 0.04, P.lowIdler[1], -0.17);
  M.box('bright', 0.052, 0.4, 0.006, BX, 1.2, P.faceZ - 0.009);                  // platen
  M.cyl('bright', 0.006, 0.006, 0.06, 'x', BX - 0.02, P.topIdler[1], P.topIdler[0]);
  M.cyl('bright', 0.006, 0.006, 0.06, 'x', BX - 0.02, P.lowIdler[1], P.lowIdler[0]);
  M.box('dark', 0.12, 0.006, 0.08, BX, 1.12, P.faceZ + 0.045);                    // work rest
  M.box('dark', 0.012, 0.06, 0.012, BX, 1.09, P.faceZ + 0.02);
  // tension handle
  M.cyl('rubber', 0.012, 0.012, 0.1, 'z', BX - 0.04, 1.47, -0.25);
  // buffer: motor + arbor
  const bu = P.buff;
  M.cyl('green', 0.07, 0.07, 0.18, 'x', bu.x - 0.17, bu.y, bu.z, 32);
  M.box('green', 0.14, bu.y - P.top - 0.07, 0.1, bu.x - 0.17, P.top + (bu.y - P.top - 0.07) / 2, bu.z);
  M.cyl('bright', 0.007, 0.007, 0.14, 'x', bu.x - 0.05, bu.y, bu.z);
  M.cyl('bright', 0.03, 0.03, 0.006, 'x', bu.x - 0.026, bu.y, bu.z);
  M.cyl('bright', 0.03, 0.03, 0.006, 'x', bu.x + 0.026, bu.y, bu.z);
  // a water quench pot for the blade
  M.cyl('dark', 0.06, 0.055, 0.12, 'y', 1.2, P.top + 0.06, -0.12, 24);
  const water = new THREE.Mesh(new THREE.CircleGeometry(0.055, 24), new THREE.MeshPhysicalMaterial({ color: 0x0b1214, roughness: 0.05, metalness: 0, transmission: 0, envMapIntensity: 1.2 }));
  water.rotation.x = -Math.PI / 2; water.position.set(1.2, P.top + 0.105, -0.12);
  group.add(water);

  const statics = M.build(group, mats);

  // ---- moving parts ----
  const out = { mats, statics };
  // bench grinder wheels
  const bFace = spinMaterial(benchFaceTex(), 'face', { roughness: 0.9 });
  const bRim = spinMaterial(rimTex('#6f6a62', 7), 'rim', { roughness: 0.95 });
  out.benchFaceMat = bFace; out.benchRimMat = bRim;
  out.benchWheels = [];
  for (const wz of [B.frontZ, B.backZ]) {
    const w = wheelMesh(B.R, B.W, 'z', bFace, bRim);
    w.position.set(bx, sy, wz); group.add(w); out.benchWheels.push(w);
  }
  // chop saw arm (pivot group, rotation.z = arm angle)
  const arm = new THREE.Group();
  arm.position.copy(C.pivot);
  group.add(arm);
  const AM = new Merger();
  const hub = new THREE.Vector3(C.arm, 0, C.zCut - C.pivot.z);
  AM.box('yellow', C.arm + 0.02, 0.05, 0.04, C.arm / 2, 0.0, -0.005);                  // arm beam
  AM.cyl('yellow', 0.085, 0.085, 0.2, 'z', hub.x, 0.0, hub.z - 0.13, 32);             // motor
  AM.cyl('dark', 0.075, 0.075, 0.04, 'z', hub.x, 0.0, hub.z - 0.25, 32);
  for (let k = 0; k < 8; k++) AM.box('dark', 0.004, 0.16, 0.012, hub.x + (k - 3.5) * 0.018, 0, hub.z - 0.262);
  AM.add('yellowDS', shellZ(0.195, 0.05, 0, Math.PI), hub.x, 0, hub.z);               // upper guard
  AM.add('yellowDS', ringZ(0.03, 0.195, 0, Math.PI), hub.x, 0, hub.z + 0.025);
  AM.add('yellowDS', ringZ(0.03, 0.195, 0, Math.PI), hub.x, 0, hub.z - 0.025);
  AM.box('yellow', 0.18, 0.04, 0.04, hub.x + 0.16, 0.07, hub.z + 0.0, 0, 0, -0.35);  // handle arm
  AM.cyl('rubber', 0.016, 0.016, 0.14, 'z', hub.x + 0.255, 0.105, hub.z);               // grip
  AM.box('red', 0.012, 0.028, 0.02, hub.x + 0.235, 0.08, hub.z);                        // trigger
  AM.cyl('bright', 0.03, 0.03, 0.01, 'z', hub.x, 0, hub.z + 0.006);                     // flange
  AM.cyl('dark', 0.012, 0.012, 0.012, 'z', hub.x, 0, hub.z + 0.012, 6);
  AM.build(arm, mats);
  const cFace = spinMaterial(cutFaceTex(), 'face', { roughness: 0.7 });
  const cRim = spinMaterial(rimTex('#2a2522', 3), 'rim', { roughness: 0.9 });
  out.cutFaceMat = cFace; out.cutRimMat = cRim;
  const cw = wheelMesh(C.R, 0.0032, 'z', cFace, cRim, 64);
  cw.position.copy(hub);
  arm.add(cw);
  out.arm = arm; out.cutWheel = cw; out.hubLocal = hub;

  // belt + pulleys
  const beltSharp = beltTex(false), beltBlur = beltTex(true);
  const beltMat = new THREE.MeshStandardMaterial({ map: beltSharp, color: 0x8a2a1c, roughness: 0.92, metalness: 0, side: THREE.DoubleSide });
  const belt = new THREE.Mesh(beltGeometry(BX, P.beltW, [P.drive, P.lowIdler, P.topIdler]), beltMat);
  belt.castShadow = true; belt.receiveShadow = true;
  group.add(belt);
  out.belt = belt; out.beltMat = beltMat; out.beltSharp = beltSharp; out.beltBlur = beltBlur;
  out.pulleys = [];
  for (const [z, y, r] of [P.drive, P.lowIdler, P.topIdler]) {
    const g = new THREE.CylinderGeometry(r, r, P.beltW + 0.006, 32); g.rotateZ(-Math.PI / 2);
    const m = new THREE.Mesh(g, mats.dark); m.position.set(BX, y, z); group.add(m); out.pulleys.push(m);
  }
  // buff
  const buFace = spinMaterial(buffFaceTex(), 'face', { roughness: 1.0 });
  const buRim = spinMaterial(rimTex('#e6dcc4', 17), 'rim', { roughness: 1.0 });
  out.buffFaceMat = buFace; out.buffRimMat = buRim;
  const buff = wheelMesh(P.buffR, P.buffW, 'x', buFace, buRim);
  buff.position.copy(bu); group.add(buff); out.buff = buff;

  // collision boxes (local)
  out.boxes = [
    { min: new THREE.Vector3(bx - 0.22, 0, bz - 0.22), max: new THREE.Vector3(bx + 0.22, 0.03, bz + 0.22) },
    { min: new THREE.Vector3(bx - 0.1, 0.85, bz - 0.13), max: new THREE.Vector3(bx + 0.1, 1.09, bz + 0.13) },
    { min: new THREE.Vector3(cx - 0.36, C.standTop - 0.03, -0.565), max: new THREE.Vector3(cx + 0.36, C.standTop, -0.065) },
    { min: new THREE.Vector3(cx - 0.29, C.standTop, -0.5), max: new THREE.Vector3(cx + 0.21, C.baseTop, -0.14) },
    { min: new THREE.Vector3(1.05, P.top - 0.05, -0.66), max: new THREE.Vector3(2.05, P.top, -0.04) },
  ];
  return out;
}
