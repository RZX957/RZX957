// PRESS station — the machine: a 300-tonne H-frame hydraulic press with chrome ram,
// moving platen on bronze gibs, ground die inserts, hydraulic cylinder, hoses, power
// pack, live pressure gauge, polycarbonate guards, a sample bench with LN₂ dewar and a
// muffle furnace. Static parts are merged per material (few draw calls).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const PRESS_DIM = {
  bedTop: 0.96,          // top face of the lower die (m)
  dieR: 0.1,
  platenHalf: [0.37, 0.21],
  uprightX: 0.37,        // inner face of the uprights
  crownBottom: 1.86,
  shieldZ: 0.245, shieldH: 0.30, shieldHalfX: 0.37,
  supportSpan: 0.12, supportTop: 0.10, // 3-point bend rollers (relative to bedTop)
  strikerLen: 0.05,
  capacityN: 300 * 9806.65,            // 300 t
  pistonArea: Math.PI * 0.15 * 0.15,   // Ø300 mm bore
};

function canvasTexture(w, h, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

class Merger {
  constructor() { this.lists = new Map(); }
  add(geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1));
    g.applyMatrix4(m);
    if (!this.lists.has(mat)) this.lists.set(mat, []);
    this.lists.get(mat).push(g);
    return g;
  }
  box(w, h, d, mat, x, y, z, rx, ry, rz) { return this.add(new THREE.BoxGeometry(w, h, d), mat, x, y, z, rx, ry, rz); }
  cyl(r, h, mat, x, y, z, rx, ry, rz, seg = 32, r2 = r) { return this.add(new THREE.CylinderGeometry(r2, r, h, seg), mat, x, y, z, rx, ry, rz); }
  build(parent, shadow = true) {
    const meshes = [];
    for (const [mat, list] of this.lists) {
      const g = mergeGeometries(list, false);
      const mesh = new THREE.Mesh(g, mat);
      mesh.castShadow = shadow; mesh.receiveShadow = true;
      parent.add(mesh); meshes.push(mesh);
    }
    return meshes;
  }
}

function gaugeFace() {
  return canvasTexture(512, 512, (g, w) => {
    const c = w / 2;
    const grd = g.createRadialGradient(c, c * 0.8, 20, c, c, c);
    grd.addColorStop(0, '#fbfaf5'); grd.addColorStop(1, '#d9d6cc');
    g.fillStyle = grd; g.beginPath(); g.arc(c, c, c, 0, Math.PI * 2); g.fill();
    const ang = (v) => (135 + 270 * v / 300) * Math.PI / 180;
    // red zone
    g.strokeStyle = '#c8281e'; g.lineWidth = 26;
    g.beginPath(); g.arc(c, c, 196, ang(270), ang(300)); g.stroke();
    g.strokeStyle = '#e2a21c'; g.beginPath(); g.arc(c, c, 196, ang(240), ang(270)); g.stroke();
    g.strokeStyle = '#111'; g.fillStyle = '#111';
    for (let v = 0; v <= 300; v += 5) {
      const a = ang(v), major = v % 50 === 0, mid = v % 10 === 0;
      const r0 = major ? 168 : mid ? 182 : 192;
      g.lineWidth = major ? 6 : mid ? 3 : 1.5;
      g.beginPath(); g.moveTo(c + Math.cos(a) * r0, c + Math.sin(a) * r0); g.lineTo(c + Math.cos(a) * 212, c + Math.sin(a) * 212); g.stroke();
      if (major) {
        g.font = 'bold 34px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(String(v), c + Math.cos(a) * 132, c + Math.sin(a) * 132);
      }
    }
    // inner kN scale
    g.font = '18px Arial'; g.fillStyle = '#444';
    for (let kn = 0; kn <= 2900; kn += 500) {
      const a = ang(kn / 9.80665);
      g.fillText(String(kn), c + Math.cos(a) * 92, c + Math.sin(a) * 92);
    }
    g.fillStyle = '#111'; g.font = 'bold 30px Arial'; g.fillText('TONNES', c, c + 70);
    g.font = '17px Arial'; g.fillStyle = '#555'; g.fillText('kN (inner)', c, c + 100);
    g.font = 'bold 20px Arial'; g.fillStyle = '#8a1a12'; g.fillText('FORGEWORKS', c, c - 80);
    g.font = '15px Arial'; g.fillStyle = '#555'; g.fillText('HYDRAULICS · CLASS 1.0', c, c - 56);
  });
}

function hazardTex() {
  const t = canvasTexture(512, 64, (g, w, h) => {
    g.fillStyle = '#e8b40e'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#141414';
    for (let x = -h; x < w + h; x += 64) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + 32, h); g.lineTo(x + 32 + h, 0); g.lineTo(x + h, 0); g.fill(); }
    g.fillStyle = 'rgba(0,0,0,0.25)';
    for (let i = 0; i < 300; i++) g.fillRect(Math.random() * w, Math.random() * h, 2 + Math.random() * 6, 1 + Math.random() * 2);
  });
  return t;
}

function plateTex() {
  return canvasTexture(512, 128, (g, w, h) => {
    g.fillStyle = '#b9b4a6'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#3a3a3a'; g.lineWidth = 6; g.strokeRect(6, 6, w - 12, h - 12);
    g.fillStyle = '#1a1a1a'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = 'bold 54px Arial'; g.fillText('FORGEWORKS  300 t', w / 2, 52);
    g.font = '24px Arial'; g.fillText('H-FRAME HYDRAULIC PRESS · 700 bar · Ø300 BORE', w / 2, 98);
    for (const [x, y] of [[20, 20], [w - 20, 20], [20, h - 20], [w - 20, h - 20]]) { g.fillStyle = '#666'; g.beginPath(); g.arc(x, y, 6, 0, 7); g.fill(); }
  });
}

function signTex() {
  return canvasTexture(256, 320, (g, w, h) => {
    g.fillStyle = '#f2f0e8'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#c8281e'; g.fillRect(0, 0, w, 80);
    g.fillStyle = '#fff'; g.font = 'bold 50px Arial'; g.textAlign = 'center'; g.fillText('DANGER', w / 2, 58);
    g.fillStyle = '#111'; g.font = 'bold 26px Arial';
    ['FLYING', 'FRAGMENTS', '', 'KEEP GUARD', 'CLOSED', '', 'EYE PROTECTION', 'REQUIRED'].forEach((s, i) => g.fillText(s, w / 2, 120 + i * 26));
  });
}

/** Build every prop. Returns handles for the moving / animated parts. */
export function buildPressProps(group) {
  const D = PRESS_DIM;
  const M = {
    paint: new THREE.MeshPhysicalMaterial({ color: 0x1f4152, roughness: 0.42, metalness: 0.25, clearcoat: 0.7, clearcoatRoughness: 0.28 }),
    paintDark: new THREE.MeshPhysicalMaterial({ color: 0x15232b, roughness: 0.55, metalness: 0.3, clearcoat: 0.4 }),
    steel: new THREE.MeshStandardMaterial({ color: 0x9a9da0, metalness: 1, roughness: 0.32 }),
    ground: new THREE.MeshStandardMaterial({ color: 0xc4c6c8, metalness: 1, roughness: 0.16 }),
    chrome: new THREE.MeshStandardMaterial({ color: 0xf0f2f5, metalness: 1, roughness: 0.045, envMapIntensity: 1.6 }),
    black: new THREE.MeshStandardMaterial({ color: 0x0d0d0e, roughness: 0.62, metalness: 0.1 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x121212, roughness: 0.85 }),
    bronze: new THREE.MeshStandardMaterial({ color: 0xb08040, metalness: 1, roughness: 0.35 }),
    red: new THREE.MeshStandardMaterial({ color: 0xb01810, roughness: 0.4, metalness: 0.1 }),
    motor: new THREE.MeshPhysicalMaterial({ color: 0x3d5a3c, roughness: 0.5, metalness: 0.3, clearcoat: 0.4 }),
    stainless: new THREE.MeshStandardMaterial({ color: 0xc8c4bc, metalness: 1, roughness: 0.22 }),
    wood: new THREE.MeshStandardMaterial({ color: 0x4a3322, roughness: 0.8 }),
    alu: new THREE.MeshStandardMaterial({ color: 0xb8bcc2, metalness: 1, roughness: 0.38 }),
    brick: new THREE.MeshStandardMaterial({ color: 0xc9c2b4, roughness: 0.9 }),
  };
  const S = new Merger();
  const bedTop = D.bedTop;
  // ---- H-frame uprights (floor to crown) with feet
  for (const sx of [-1, 1]) {
    const x = sx * (D.uprightX + 0.08);
    S.box(0.16, 2.14, 0.42, M.paint, x, 1.07, 0);
    S.box(0.24, 0.06, 0.6, M.paintDark, x, 0.03, 0);           // foot
    S.box(0.18, 1.5, 0.02, M.paintDark, x, 1.2, 0.215);         // front flange
    S.box(0.18, 1.5, 0.02, M.paintDark, x, 1.2, -0.215);
    // anchor bolts
    for (const dz of [-0.22, 0.22]) S.cyl(0.018, 0.05, M.steel, x + sx * 0.08, 0.085, dz, 0, 0, 0, 6);
    // guide ways (hardened strips the platen gibs run on)
    S.box(0.012, 0.86, 0.12, M.ground, sx * (D.uprightX + 0.006), 1.40, 0);
    // tie-bolt heads on the crown & bed
    for (const dz of [-0.14, 0.14]) for (const y of [0.76, 2.0]) {
      S.cyl(0.03, 0.03, M.steel, x, y, dz + Math.sign(dz) * 0.07, Math.PI / 2, 0, 0, 6);
    }
  }
  // ---- bed weldment, bolster with T-slots, lower die
  S.box(2 * D.uprightX, 0.28, 0.44, M.paint, 0, 0.76, 0);
  S.box(0.74, 0.04, 0.42, M.steel, 0, 0.92, 0);
  for (const dz of [-0.12, 0, 0.12]) S.box(0.74, 0.004, 0.022, M.black, 0, 0.9405, dz);
  S.cyl(D.dieR, 0.02, M.ground, 0, bedTop - 0.01, 0, 0, 0, 0, 48);
  S.cyl(D.dieR + 0.004, 0.008, M.steel, 0, bedTop - 0.016, 0, 0, 0, 0, 48);
  // ---- crown
  S.box(2 * D.uprightX + 0.32, 0.28, 0.5, M.paint, 0, D.crownBottom + 0.14, 0);
  S.box(2 * D.uprightX + 0.34, 0.03, 0.52, M.paintDark, 0, D.crownBottom + 0.015, 0);
  // ---- hydraulic cylinder on top of the crown
  const cy0 = D.crownBottom + 0.28;
  S.cyl(0.17, 0.05, M.paintDark, 0, cy0 + 0.025, 0, 0, 0, 0, 40);   // mounting flange
  S.cyl(0.15, 0.42, M.paint, 0, cy0 + 0.26, 0, 0, 0, 0, 40);       // barrel
  S.cyl(0.165, 0.06, M.paintDark, 0, cy0 + 0.48, 0, 0, 0, 0, 40);   // end cap
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * Math.PI * 2;
    S.cyl(0.011, 0.5, M.steel, Math.cos(a) * 0.162, cy0 + 0.27, Math.sin(a) * 0.162, 0, 0, 0, 8);
    S.cyl(0.018, 0.02, M.steel, Math.cos(a) * 0.162, cy0 + 0.52, Math.sin(a) * 0.162, 0, 0, 0, 6);
  }
  // ports + bleed valve
  S.box(0.08, 0.05, 0.06, M.steel, 0.09, cy0 + 0.535, 0.06);
  S.box(0.08, 0.05, 0.06, M.steel, -0.09, cy0 + 0.535, 0.06);
  S.cyl(0.012, 0.04, M.bronze, 0, cy0 + 0.53, -0.08, 0, 0, 0, 8);
  // nameplate on the crown front
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.105), new THREE.MeshStandardMaterial({ map: plateTex(), metalness: 0.6, roughness: 0.45 }));
  plate.position.set(0, D.crownBottom + 0.15, 0.252); group.add(plate);

  // ---- hoses (cylinder ports → power pack)
  const hose = (pts, r) => S.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), 64, r, 10), M.rubber);
  hose([[0.09, cy0 + 0.56, 0.06], [0.2, cy0 + 0.66, 0.08], [0.5, cy0 + 0.55, 0.05], [0.66, 1.9, -0.02], [0.72, 1.2, -0.08], [0.82, 0.72, -0.1], [0.92, 0.56, -0.08]], 0.016);
  hose([[-0.09, cy0 + 0.56, 0.06], [-0.18, cy0 + 0.7, 0.0], [0.3, cy0 + 0.72, -0.12], [0.62, 2.1, -0.16], [0.7, 1.3, -0.17], [0.86, 0.7, -0.18], [1.02, 0.56, -0.16]], 0.016);
  for (const [x, y, z] of [[0.09, cy0 + 0.575, 0.06], [-0.09, cy0 + 0.575, 0.06], [0.92, 0.565, -0.08], [1.02, 0.565, -0.16]]) S.cyl(0.022, 0.04, M.steel, x, y, z, 0, 0, 0, 6);
  // gauge line (thin steel tube) from gauge to pump
  S.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0.5, 1.38, 0.2], [0.58, 1.36, 0.16], [0.6, 1.0, 0.1], [0.75, 0.62, 0.05], [0.9, 0.58, 0.04]].map((p) => new THREE.Vector3(...p))), 40, 0.005, 6), M.stainless);

  // ---- power pack (tank, motor, valve block, lever)
  const px = 1.05;
  S.box(0.5, 0.36, 0.42, M.paint, px, 0.22, -0.08);
  S.box(0.52, 0.02, 0.44, M.paintDark, px, 0.41, -0.08);
  for (const dx of [-0.2, 0.2]) for (const dz of [-0.24, 0.08]) S.box(0.05, 0.04, 0.05, M.black, px + dx, 0.02, dz);
  S.cyl(0.085, 0.32, M.motor, px - 0.02, 0.51, -0.12, 0, 0, Math.PI / 2, 28);
  for (let i = 0; i < 9; i++) S.cyl(0.092, 0.006, M.motor, px - 0.14 + i * 0.03, 0.51, -0.12, 0, 0, Math.PI / 2, 24);
  S.cyl(0.08, 0.05, M.black, px + 0.165, 0.51, -0.12, 0, 0, Math.PI / 2, 24); // fan cowl
  S.box(0.1, 0.07, 0.07, M.paintDark, px - 0.02, 0.6, -0.12);                 // terminal box
  S.box(0.16, 0.1, 0.12, M.steel, px - 0.12, 0.47, 0.07);                     // valve block
  S.cyl(0.008, 0.16, M.steel, px - 0.12, 0.58, 0.1, 0.5, 0, 0, 8);            // lever
  S.add(new THREE.SphereGeometry(0.022, 16, 10), M.red, px - 0.12, 0.655, 0.14);
  S.cyl(0.02, 0.012, M.chrome, px + 0.16, 0.25, 0.135, Math.PI / 2, 0, 0, 16); // sight glass rim
  // ---- polycarbonate guard frame (front & back)
  const g0 = bedTop - 0.01;
  for (const sz of [-1, 1]) {
    const z = sz * D.shieldZ;
    S.box(2 * D.shieldHalfX + 0.04, 0.02, 0.02, M.alu, 0, g0 + D.shieldH, z);
    S.box(2 * D.shieldHalfX + 0.04, 0.02, 0.02, M.alu, 0, g0, z);
    for (const sx of [-1, 1]) S.box(0.02, D.shieldH, 0.02, M.alu, sx * (D.shieldHalfX + 0.01), g0 + D.shieldH / 2, z);
  }
  // ---- floor mat
  S.box(1.5, 0.012, 0.9, M.rubber, 0, 0.006, 0.75);
  // ---- sample bench with LN₂ dewar and muffle furnace
  const bx = -1.3;
  S.box(0.8, 0.04, 0.55, M.wood, bx, 0.84, 0.05);
  for (const dx of [-0.36, 0.36]) for (const dz of [-0.22, 0.32]) S.box(0.04, 0.82, 0.04, M.steel, bx + dx, 0.41, dz);
  S.box(0.76, 0.02, 0.5, M.steel, bx, 0.2, 0.05);
  // dewar
  S.cyl(0.085, 0.3, M.stainless, bx - 0.25, 0.86 + 0.15, -0.08, 0, 0, 0, 32);
  S.cyl(0.04, 0.05, M.stainless, bx - 0.25, 1.185, -0.08, 0, 0, 0, 24);
  S.cyl(0.05, 0.02, M.black, bx - 0.25, 1.22, -0.08, 0, 0, 0, 24);
  S.add(new THREE.TorusGeometry(0.06, 0.008, 8, 24), M.stainless, bx - 0.25, 1.15, -0.08, Math.PI / 2, 0, 0);
  // furnace body (door opening faces +z)
  const fx = bx + 0.12, fy = 0.86, fz = -0.08;
  S.box(0.34, 0.03, 0.32, M.paintDark, fx, fy + 0.015, fz);
  S.box(0.34, 0.27, 0.03, M.paintDark, fx, fy + 0.165, fz - 0.145);
  S.box(0.03, 0.27, 0.32, M.paintDark, fx - 0.155, fy + 0.165, fz);
  S.box(0.03, 0.27, 0.32, M.paintDark, fx + 0.155, fy + 0.165, fz);
  S.box(0.34, 0.03, 0.32, M.paintDark, fx, fy + 0.315, fz);
  S.box(0.34, 0.06, 0.03, M.paintDark, fx, fy + 0.06, fz + 0.145);
  S.box(0.34, 0.07, 0.03, M.paintDark, fx, fy + 0.265, fz + 0.145);
  S.box(0.24, 0.13, 0.015, M.brick, fx, fy + 0.165, fz - 0.125);
  S.box(0.1, 0.06, 0.02, M.black, fx + 0.1, fy + 0.27, fz + 0.165);  // controller
  // tongs leaning on the bench
  S.cyl(0.006, 0.55, M.steel, bx + 0.42, 0.6, 0.3, 0, 0, 0.12, 6);
  S.cyl(0.006, 0.55, M.steel, bx + 0.43, 0.6, 0.31, 0, 0, 0.16, 6);
  const staticMeshes = S.build(group);

  // furnace glowing interior (emissive, animated intensity)
  const furnaceGlowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.36, 0.08) });
  const furnaceGlow = new THREE.Mesh(new THREE.PlaneGeometry(0.27, 0.15), furnaceGlowMat);
  furnaceGlow.position.set(fx, fy + 0.165, fz - 0.115); group.add(furnaceGlow);
  // warning sign on the right upright
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.13, 0.16), new THREE.MeshStandardMaterial({ map: signTex(), roughness: 0.6 }));
  sign.position.set(-(D.uprightX + 0.08), 1.62, 0.227); group.add(sign);

  // ---- polycarbonate shields (toggleable meshes)
  const polyMat = new THREE.MeshPhysicalMaterial({ color: 0xdfe8f0, metalness: 0, roughness: 0.04, transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.4, clearcoat: 1 });
  const shieldGeo = new THREE.PlaneGeometry(2 * D.shieldHalfX, D.shieldH);
  const shields = [-1, 1].map((sz) => {
    const m = new THREE.Mesh(shieldGeo, polyMat);
    m.position.set(0, g0 + D.shieldH / 2, sz * D.shieldZ); m.renderOrder = 5;
    group.add(m); return m;
  });

  // ---- moving assembly: ram rod, platen, gibs, upper die, striker
  const R = new Merger();
  // local y = 0 at upper die bottom face
  R.cyl(D.dieR, 0.025, M.ground, 0, 0.0125, 0, 0, 0, 0, 48);
  R.box(2 * D.platenHalf[0] - 0.01, 0.1, 2 * D.platenHalf[1], M.paint, 0, 0.075, 0);
  R.box(2 * D.platenHalf[0] + 0.004, 0.012, 2 * D.platenHalf[1] + 0.004, M.paintDark, 0, 0.031, 0);
  for (const sx of [-1, 1]) R.box(0.02, 0.12, 0.13, M.bronze, sx * (D.uprightX - 0.012), 0.075, 0);
  R.cyl(0.11, 0.03, M.steel, 0, 0.14, 0, 0, 0, 0, 40);         // rod clamp flange
  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; R.cyl(0.012, 0.03, M.steel, Math.cos(a) * 0.095, 0.16, Math.sin(a) * 0.095, 0, 0, 0, 6); }
  R.cyl(0.075, 1.0, M.chrome, 0, 0.65, 0, 0, 0, 0, 48);      // chrome ram rod (reflects!)
  const ram = new THREE.Group(); group.add(ram);
  const ramMeshes = R.build(ram);
  const hazard = new THREE.Mesh(new THREE.PlaneGeometry(2 * D.platenHalf[0] - 0.02, 0.05), new THREE.MeshStandardMaterial({ map: hazardTex(), roughness: 0.5, metalness: 0.1 }));
  hazard.position.set(0, 0.075, D.platenHalf[1] + 0.0015); ram.add(hazard);
  // striker (3-point bend nose): wedge + hardened roller
  const striker = new THREE.Group();
  const stM = new Merger();
  stM.box(0.04, D.strikerLen - 0.01, 0.07, M.steel, 0, -(D.strikerLen - 0.01) / 2, 0);
  stM.cyl(0.01, 0.07, M.ground, 0, -D.strikerLen + 0.01, 0, Math.PI / 2, 0, 0, 24);
  stM.build(striker);
  ram.add(striker);

  // ---- 3-point bend support rig on the lower die
  const supports = new THREE.Group();
  const sM = new Merger();
  sM.box(0.2, 0.012, 0.09, M.steel, 0, 0.006, 0);
  for (const sx of [-1, 1]) {
    sM.box(0.03, D.supportTop - 0.02, 0.08, M.steel, sx * D.supportSpan / 2, 0.012 + (D.supportTop - 0.022) / 2, 0);
    sM.cyl(0.01, 0.085, M.ground, sx * D.supportSpan / 2, D.supportTop - 0.01, 0, Math.PI / 2, 0, 0, 24);
  }
  sM.build(supports);
  supports.position.y = bedTop; group.add(supports);

  // ---- pressure gauge on the right upright, turned a little toward the operator
  const gauge = new THREE.Group();
  gauge.position.set(D.uprightX + 0.08, 1.38, 0.255);
  gauge.rotation.y = -0.32;
  group.add(gauge);
  const gM = new Merger();
  gM.cyl(0.09, 0.05, M.black, 0, 0, -0.025, Math.PI / 2, 0, 0, 40);
  gM.add(new THREE.TorusGeometry(0.088, 0.008, 10, 48), M.chrome, 0, 0, 0.002);
  gM.cyl(0.012, 0.05, M.steel, 0, -0.1, -0.03, 0, 0, 0, 8);
  gM.build(gauge);
  const face = new THREE.Mesh(new THREE.CircleGeometry(0.084, 64), new THREE.MeshStandardMaterial({ map: gaugeFace(), roughness: 0.55 }));
  face.position.z = 0.001; gauge.add(face);
  const needle = new THREE.Group(); needle.position.z = 0.006; gauge.add(needle);
  const nGeo = new THREE.BufferGeometry();
  nGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.0035, -0.012, 0, 0.0035, -0.012, 0, 0.0008, 0.072, 0, -0.0035, -0.012, 0, 0.0008, 0.072, 0, -0.0008, 0.072, 0]), 3));
  nGeo.computeVertexNormals();
  const needleMat = new THREE.MeshStandardMaterial({ color: 0xd0201a, roughness: 0.4, side: THREE.DoubleSide, emissive: 0x200000 });
  needle.add(new THREE.Mesh(nGeo, needleMat));
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.006, 16), new THREE.MeshStandardMaterial({ color: 0x111111, metalness: 0.5, roughness: 0.3 }));
  hub.rotation.x = Math.PI / 2; needle.add(hub);
  // max-drag (peak hold) pointer
  const peak = new THREE.Group(); peak.position.z = 0.004; gauge.add(peak);
  const pGeo = new THREE.PlaneGeometry(0.003, 0.03); pGeo.translate(0, 0.062, 0);
  peak.add(new THREE.Mesh(pGeo, new THREE.MeshStandardMaterial({ color: 0x202020, roughness: 0.5 })));
  const glass = new THREE.Mesh(new THREE.CircleGeometry(0.086, 48), new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.08, roughness: 0.02, metalness: 0, clearcoat: 1, depthWrite: false }));
  glass.position.z = 0.012; gauge.add(glass);

  // ---- sample tray on the bench (instanced, coloured by metal)
  const tray = new THREE.Group(); tray.position.set(bx + 0.18, 0.86, 0.18); group.add(tray);

  return { ram, striker, supports, shields, gauge, needle, peak, furnaceGlow, furnaceGlowMat, tray, M, staticMeshes, ramMeshes, bench: { x: bx, furnace: new THREE.Vector3(fx, fy + 0.165, fz + 0.12), dewar: new THREE.Vector3(bx - 0.25, 1.2, -0.08) } };
}
