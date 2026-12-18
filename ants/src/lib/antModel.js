// ─────────────────────────────────────────────────────────────────────────────
//  antModel.js — procedural, anatomically-structured ant for three.js
//
//  Conventions: ant faces +Z, up is +Y, feet rest on y = 0.
//  A worker is ~1.0 unit long (mandible tip → gaster tip).
//
//  Exports
//    createAnt(opts)               → articulated hero ant (IK legs, gait, antennae)
//    createAntSwarmMesh(count,opt) → InstancedMesh, legs animated on the GPU
//    bakeAntGeometry(ant)          → merged BufferGeometry (current pose, ant-local)
//    makeChitinNormalMap()         → shared micro-sculpture normal map
//    CASTES, PALETTES
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MeshSurfaceSampler } from 'three/examples/jsm/math/MeshSurfaceSampler.js';

export const PALETTES = {
  formica:   { body: 0x3b1c10, gaster: 0x24110a, leg: 0x4a2414, band: 0xa8652e },
  fire:      { body: 0x9a3a16, gaster: 0x2c120a, leg: 0xa2481e, band: 0xd0702c },
  carpenter: { body: 0x141010, gaster: 0x0e0b0a, leg: 0x2a1c16, band: 0x6b5a48 },
  leafcutter:{ body: 0x7a3a18, gaster: 0x5a2a12, leg: 0x8a4a22, band: 0xc0783a },
  honeypot:  { body: 0x5a3416, gaster: 0xd89a3a, leg: 0x6a4020, band: 0xf0c060 },
};

// Proportions per caste (multipliers on a worker template)
export const CASTES = {
  worker:  { head: 1.0,  mand: 1.0, thorax: 1.0, gaster: 1.0,  leg: 1.0,  wings: false, eye: 1.0, scale: 1.0 },
  soldier: { head: 1.65, mand: 1.7, thorax: 1.1, gaster: 1.05, leg: 1.05, wings: false, eye: 0.9, scale: 1.25 },
  queen:   { head: 1.15, mand: 1.0, thorax: 1.55,gaster: 1.9,  leg: 1.1,  wings: true,  eye: 1.1, scale: 1.6, ocelli: true },
  male:    { head: 0.7,  mand: 0.45,thorax: 1.35,gaster: 1.05, leg: 1.1,  wings: true,  eye: 1.9, scale: 1.15, ocelli: true },
};

// ── Shared textures ─────────────────────────────────────────────────────────
let _chitinNormal = null;
export function makeChitinNormalMap(size = 512) {
  if (_chitinNormal) return _chitinNormal;
  // Height field: fine punctures + reticulate micro-sculpture, then Sobel → normal
  const h = new Float32Array(size * size);
  const rnd = mulberry32(1337);
  // reticulation: sum of a few warped sine lattices
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size;
    const w = Math.sin((u * 40 + Math.sin(v * 13) * 0.8) * Math.PI) * Math.sin((v * 40 + Math.sin(u * 11) * 0.8) * Math.PI);
    h[y * size + x] = Math.abs(w) * 0.25;
  }
  // punctures (setal pits)
  for (let i = 0; i < 2600; i++) {
    const cx = rnd() * size, cy = rnd() * size, r = 1.5 + rnd() * 2.5;
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const d = Math.hypot(dx, dy); if (d > r) continue;
      const xx = (Math.floor(cx + dx) + size) % size, yy = (Math.floor(cy + dy) + size) % size;
      h[yy * size + xx] -= (1 - d / r) * 0.6;
    }
  }
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const xl = (x - 1 + size) % size, xr = (x + 1) % size, yu = (y - 1 + size) % size, yd = (y + 1) % size;
    const dx = (h[y * size + xr] - h[y * size + xl]) * 2.0;
    const dy = (h[yd * size + x] - h[yu * size + x]) * 2.0;
    const n = new THREE.Vector3(-dx, -dy, 1).normalize();
    const i = (y * size + x) * 4;
    data[i] = (n.x * 0.5 + 0.5) * 255; data[i + 1] = (n.y * 0.5 + 0.5) * 255; data[i + 2] = (n.z * 0.5 + 0.5) * 255; data[i + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  _chitinNormal = tex;
  return tex;
}

function gasterBandTexture(base, band) {
  const c = document.createElement('canvas'); c.width = 8; c.height = 256;
  const g = c.getContext('2d');
  const b = new THREE.Color(base), a = new THREE.Color(band);
  // 4 tergites; each ends with a translucent amber margin
  for (let y = 0; y < 256; y++) {
    const t = y / 256;
    const seg = (t * 4.2) % 1;
    const edge = THREE.MathUtils.smoothstep(seg, 0.78, 0.97);
    const col = b.clone().lerp(a, edge * 0.5);
    g.fillStyle = `#${col.getHexString()}`; g.fillRect(0, y, 8, 1);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function wingTexture() {
  const S = 512, c = document.createElement('canvas'); c.width = S; c.height = S;
  const g = c.getContext('2d');
  g.clearRect(0, 0, S, S);
  // membrane
  const grd = g.createLinearGradient(0, 0, S, 0);
  grd.addColorStop(0, 'rgba(180,170,150,0.30)'); grd.addColorStop(1, 'rgba(210,200,190,0.12)');
  g.fillStyle = grd;
  g.beginPath(); g.moveTo(0, S * 0.45);
  g.bezierCurveTo(S * 0.3, S * 0.18, S * 0.85, S * 0.2, S * 0.99, S * 0.48);
  g.bezierCurveTo(S * 0.85, S * 0.78, S * 0.3, S * 0.72, 0, S * 0.55); g.closePath(); g.fill();
  // veins
  g.strokeStyle = 'rgba(60,40,25,0.9)'; g.lineCap = 'round';
  const vein = (pts, w) => { g.lineWidth = w; g.beginPath(); g.moveTo(...pts[0]); for (let i = 1; i < pts.length; i++) g.lineTo(...pts[i]); g.stroke(); };
  vein([[0, S * .46], [S * .35, S * .3], [S * .62, S * .27]], 5);                 // costa
  vein([[0, S * .5], [S * .4, S * .42], [S * .7, S * .44], [S * .95, S * .47]], 3);
  vein([[0, S * .54], [S * .3, S * .6], [S * .6, S * .62]], 2.5);
  vein([[S * .35, S * .3], [S * .4, S * .42], [S * .3, S * .6]], 2);
  vein([[S * .62, S * .27], [S * .7, S * .44], [S * .6, S * .62]], 2);
  // pterostigma
  g.fillStyle = 'rgba(70,45,25,0.95)'; g.beginPath(); g.ellipse(S * .58, S * .28, S * .045, S * .018, -0.15, 0, Math.PI * 2); g.fill();
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; return tex;
}

function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

// ── Geometry helpers ────────────────────────────────────────────────────────
// Lathe along +Z from z0..z1 with radius profile r(t), t∈[0,1]; optional vertical shaping
function latheZ(z0, z1, rFn, { seg = 48, rings = 40, yScale = () => 1, xScale = () => 1 } = {}) {
  const pts = [];
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    pts.push(new THREE.Vector2(Math.max(1e-4, rFn(t)), THREE.MathUtils.lerp(z0, z1, t)));
  }
  const g = new THREE.LatheGeometry(pts, seg);
  g.rotateX(Math.PI / 2); // lathe Y-axis → +Z
  // LatheGeometry with rotateX(+90°) maps profile y→z (positive); flip so z grows forward
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const t = THREE.MathUtils.clamp((z - z0) / (z1 - z0), 0, 1);
    y *= yScale(t, y); x *= xScale(t);
    p.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  return g;
}
const egg = (t, a = 1) => Math.pow(Math.sin(Math.PI * t), 0.62) * (1 + a * 0.18 * (0.5 - t));

function taperedSegment(len, r0, r1, radial = 10, hs = 4) {
  const g = new THREE.CylinderGeometry(r1, r0, len, radial, hs, false);
  g.translate(0, len / 2, 0);
  // slight bulge in the middle (femora are club-like)
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const t = Math.min(1, Math.max(0, p.getY(i) / len)); const k = 1 + 0.25 * Math.sin(Math.PI * Math.pow(t, 0.7));
    p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k);
  }
  g.computeVertexNormals();
  return g;
}

function mandibleGeometry(len, width, curl, radial = 10, hs = 12) {
  const g = new THREE.CylinderGeometry(0.0025, width, len, radial, hs);
  g.translate(0, len / 2, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const t = y / len;
    z *= 0.45; // flatten
    // teeth on inner (−x) edge
    if (x < 0) x *= 1 + 0.35 * Math.max(0, Math.sin(t * Math.PI * 6)) * t;
    // bend inward around Z-axis
    const ang = -curl * t * t;
    const ny = y * Math.cos(ang) - x * Math.sin(ang);
    const nx = y * Math.sin(ang) + x * Math.cos(ang);
    p.setXYZ(i, nx, ny, z);
  }
  g.computeVertexNormals();
  return g;
}

const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
function orientSegment(mesh, from, to) {
  mesh.position.copy(from);
  _v1.subVectors(to, from).normalize();
  mesh.quaternion.setFromUnitVectors(_up, _v1);
}

// ── Hero ant ────────────────────────────────────────────────────────────────
/**
 * @param {object} o
 * @param {'worker'|'soldier'|'queen'|'male'} [o.caste]
 * @param {keyof PALETTES | object} [o.palette]
 * @param {boolean} [o.hairs=true]   setae as line segments
 * @param {number}  [o.detail=1]     0.5 = cheaper geometry
 * @returns {{group:THREE.Group, update:(dt:number, speed?:number)=>void, parts:object, materials:object, length:number, dispose:()=>void}}
 */
export function createAnt(o = {}) {
  const caste = CASTES[o.caste || 'worker'];
  const pal = typeof o.palette === 'object' ? o.palette : PALETTES[o.palette || 'formica'];
  const detail = o.detail ?? 1;
  const SEG = Math.max(8, Math.round(48 * detail)), RINGS = Math.max(6, Math.round(40 * detail));
  const sd = (n, min = 3) => Math.max(min, Math.round(n * Math.min(1, detail * 1.15))); // LOD for small parts
  const normalMap = makeChitinNormalMap();

  const mkChitin = (color, extra = {}) => new THREE.MeshPhysicalMaterial({
    color, roughness: 0.38, metalness: 0.0, clearcoat: 1.0, clearcoatRoughness: 0.18,
    sheen: 0.15, sheenRoughness: 0.6, sheenColor: new THREE.Color(0x8a6040), envMapIntensity: 0.8,
    normalMap, normalScale: new THREE.Vector2(0.35, 0.35), ...extra,
  });
  const mats = {
    body: mkChitin(pal.body),
    head: mkChitin(pal.body),
    leg: mkChitin(pal.leg, { roughness: 0.45 }),
    gaster: mkChitin(0xffffff, { map: gasterBandTexture(pal.gaster, pal.band), roughness: 0.3, clearcoatRoughness: 0.1 }),
    eye: new THREE.MeshPhysicalMaterial({ color: 0x050403, roughness: 0.15, clearcoat: 1, clearcoatRoughness: 0.02, iridescence: 0.6, iridescenceIOR: 1.6, sheen: 1, sheenColor: new THREE.Color(0x4a3a2a) }),
    mandible: mkChitin(new THREE.Color(pal.leg).multiplyScalar(0.7), { roughness: 0.3 }),
    hair: new THREE.LineBasicMaterial({ color: 0xb89068, transparent: true, opacity: 0.35 }),
    wing: null,
  };
  if (o.palette === 'honeypot') { mats.gaster.transmission = 0.35; mats.gaster.thickness = 0.4; }

  const root = new THREE.Group(); root.name = 'ant';
  const body = new THREE.Group(); body.name = 'body'; root.add(body);
  const parts = { root, body, legs: [], antennae: [], mandibles: [], wings: [] };
  const hairMeshes = [];

  const H = caste.head, T = caste.thorax, G = caste.gaster, L = caste.leg;
  const bodyY = 0.15 * Math.sqrt(L);

  // Mesosoma (alitrunk): pronotum hump → mesonotum → propodeum
  const mzF = 0.30, mzB = 0.0;
  const meso = new THREE.Mesh(latheZ(mzB, mzF + (T - 1) * 0.05, (t) => {
    const r = 0.055 * T * (0.55 + 0.45 * Math.pow(Math.sin(Math.PI * t), 0.5)) * (1 + 0.25 * Math.exp(-Math.pow((t - 0.72) / 0.14, 2)));
    return r * (t < 0.03 || t > 0.97 ? 0.6 : 1);
  }, { seg: SEG, rings: RINGS, yScale: (t, y) => y > 0 ? 1 + 0.55 * Math.exp(-Math.pow((t - 0.7) / 0.18, 2)) + 0.35 * Math.exp(-Math.pow((t - 0.18) / 0.1, 2)) : 0.85 }), mats.body);
  meso.position.y = bodyY; meso.name = 'mesosoma';
  body.add(meso); parts.mesosoma = meso;

  // Petiole: stalk + upright scale (node)
  const pet = new THREE.Group(); pet.position.set(0, bodyY, -0.035); body.add(pet); parts.petiole = pet;
  const stalk = new THREE.Mesh(latheZ(-0.05, 0.03, (t) => 0.018 + 0.006 * Math.sin(Math.PI * t), { seg: sd(16), rings: sd(8, 2) }), mats.body);
  pet.add(stalk);
  const nodeG = new THREE.SphereGeometry(0.03 * Math.sqrt(T), sd(24, 6), sd(16, 4)); nodeG.scale(1.1, 1.7, 0.55);
  const node = new THREE.Mesh(nodeG, mats.body); node.position.set(0, 0.025, -0.012); pet.add(node);

  // Gaster: 4 visible tergites (subtle constrictions), raised & tilted
  const gLen = 0.36 * G, gR = 0.115 * Math.sqrt(G) * (o.caste === 'queen' ? 1.15 : 1);
  const gaster = new THREE.Mesh(latheZ(0, gLen, (t) => {
    const ridge = 1 - 0.035 * Math.max(0, Math.cos(t * Math.PI * 2 * 4.2 * 0.5 * 2));
    return gR * egg(1 - t, 1.2) * ridge;
  }, { seg: SEG, rings: RINGS * 2, yScale: (t, y) => y > 0 ? 0.92 : 0.82 }), mats.gaster);
  // UV.v of lathe runs along the profile; band texture follows tergites
  const gPivot = new THREE.Group(); gPivot.position.set(0, bodyY + 0.01, -0.075); gPivot.rotation.x = -0.18; body.add(gPivot);
  gaster.rotation.y = Math.PI; gaster.position.z = 0; // extend backwards (−Z)
  gPivot.add(gaster); parts.gaster = gPivot;

  // Head: heart-shaped capsule
  const headR = 0.085 * H;
  const headG = new THREE.SphereGeometry(headR, SEG, Math.round(SEG * 0.75));
  {
    const p = headG.attributes.position;
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      // flatten dorsoventrally, widen posteriorly, cordate notch at back-top
      y *= 0.72; x *= 1.0 + 0.12 * (-z / headR);
      const back = Math.max(0, -z / headR);
      z *= 1.12;
      z += 0.25 * headR * back * Math.exp(-Math.pow(x / (0.35 * headR), 2)) * 0.6; // occipital notch
      p.setXYZ(i, x, y, z);
    }
    headG.computeVertexNormals();
  }
  const head = new THREE.Group(); head.position.set(0, bodyY + 0.02, mzF + (T - 1) * 0.05 + headR * 0.95); head.rotation.x = 0.35; body.add(head); parts.head = head;
  head.add(new THREE.Mesh(headG, mats.head));
  // clypeus
  const clyG = new THREE.SphereGeometry(headR * 0.45, sd(24, 6), sd(12, 3)); clyG.scale(1.2, 0.5, 0.6);
  const cly = new THREE.Mesh(clyG, mats.head); cly.position.set(0, -headR * 0.15, headR * 0.92); head.add(cly);

  // Compound eyes
  const eyeR = headR * 0.28 * caste.eye;
  const eyeG = new THREE.SphereGeometry(eyeR, sd(24, 6), sd(16, 4)); eyeG.scale(0.75, 1, 1.15);
  for (const s of [-1, 1]) {
    const e = new THREE.Mesh(eyeG, mats.eye);
    e.position.set(s * headR * 0.88, headR * 0.12, headR * 0.15); head.add(e);
  }
  if (caste.ocelli) for (const [x, z] of [[0, 0.35], [-0.18, 0.15], [0.18, 0.15]]) {
    const oc = new THREE.Mesh(new THREE.SphereGeometry(headR * 0.06, sd(10, 4), sd(8, 3)), mats.eye);
    oc.position.set(x * headR, headR * 0.7, z * headR); head.add(oc);
  }

  // Mandibles
  const mLen = 0.11 * caste.mand * Math.sqrt(H), mW = 0.022 * caste.mand;
  const mGeo = mandibleGeometry(mLen, mW, 1.3, sd(10, 4), sd(12, 4));
  for (const s of [-1, 1]) {
    const mp = new THREE.Group(); mp.position.set(s * headR * 0.42, -headR * 0.28, headR * 0.95); head.add(mp);
    const m = new THREE.Mesh(mGeo, mats.mandible);
    m.rotation.set(Math.PI / 2, 0, 0); m.scale.x = s; // point forward, mirror
    mp.add(m); mp.rotation.y = s * -0.35; mp.userData.side = s; parts.mandibles.push(mp);
  }

  // Antennae: long scape + 11-segment funiculus ending in a club
  const scapeLen = 0.2 * Math.sqrt(H) * (o.caste === 'male' ? 0.6 : 1);
  for (const s of [-1, 1]) {
    const sock = new THREE.Group(); sock.position.set(s * headR * 0.32, headR * 0.15, headR * 0.82); head.add(sock);
    const scapeJ = new THREE.Group(); sock.add(scapeJ);
    const scape = new THREE.Mesh(taperedSegment(scapeLen, 0.009, 0.012, sd(8, 4), sd(4, 1)), mats.leg); scapeJ.add(scape);
    const elbow = new THREE.Group(); elbow.position.y = scapeLen; scapeJ.add(elbow);
    let parent = elbow; const beads = [];
    for (let i = 0; i < 11; i++) {
      const club = i > 7 ? 1.35 + (i - 8) * 0.12 : 1;
      const len = 0.021 * (i === 0 ? 1.6 : 1) * (o.caste === 'male' ? 1.4 : 1);
      const bg = new THREE.SphereGeometry(0.0075 * club, sd(10, 4), sd(8, 3)); bg.scale(1, len / 0.015, 1); bg.translate(0, len / 2, 0);
      const bead = new THREE.Mesh(bg, mats.leg);
      const j = new THREE.Group(); j.add(bead); parent.add(j);
      if (parent !== elbow) j.position.y = beads[beads.length - 1].len;
      beads.push({ j, len }); parent = j;
    }
    scapeJ.rotation.set(0.9, 0, -s * 0.7);   // forward, up & outward
    elbow.rotation.set(1.1, 0, s * 0.3);      // geniculate: funiculus bends forward/down
    parts.antennae.push({ side: s, sock, scapeJ, elbow, beads, seed: Math.random() * 100 });
  }

  // Legs — IK chains. Hip attach points on mesosoma underside.
  const legDefs = [
    { z: 0.235, lens: [0.05, 0.2, 0.19, 0.17], foot: [0.40, 0.40] },
    { z: 0.150, lens: [0.04, 0.24, 0.22, 0.2], foot: [0.50, 0.03] },
    { z: 0.075, lens: [0.04, 0.29, 0.28, 0.24], foot: [0.50, -0.42] },
  ];
  const groupA = new Set(['L0', 'R1', 'L2']); // tripod
  for (const side of [-1, 1]) legDefs.forEach((d, idx) => {
    const sc = L * (o.caste === 'queen' ? 1.0 : 1);
    const [lc, lf, lt, lta] = d.lens.map((v) => v * sc);
    const hip = new THREE.Vector3(side * 0.035 * T, bodyY - 0.035, d.z * (1 + (T - 1) * 0.25));
    const coxaTip = hip.clone().add(new THREE.Vector3(side * lc * 0.6, -lc * 0.7, 0));
    const rFem = 0.011 * Math.sqrt(sc), rTib = 0.008 * Math.sqrt(sc);
    const mk = (g) => { const m = new THREE.Mesh(g, mats.leg); body.add(m); return m; };
    const coxa = mk(taperedSegment(lc * 1.05, 0.018, 0.014, sd(10, 4), sd(4, 1)));
    const femur = mk(taperedSegment(lf, rFem * 1.1, rFem * 0.8, sd(10, 4), sd(4, 2)));
    const tibia = mk(taperedSegment(lt, rTib * 1.1, rTib * 0.75, sd(10, 4), sd(4, 1)));
    const tarsus = new THREE.Group(); body.add(tarsus);
    // 5 tarsomeres + claws
    let ty = 0; const tlens = [0.38, 0.18, 0.15, 0.13, 0.16].map((f) => f * lta);
    tlens.forEach((tl, k) => {
      const m = new THREE.Mesh(taperedSegment(tl, 0.0055 * (1 - k * 0.08), 0.0045 * (1 - k * 0.08), sd(6, 3), 1), mats.leg); m.position.y = ty; tarsus.add(m); ty += tl;
    });
    const knee = new THREE.Mesh(new THREE.SphereGeometry(rFem * 0.95, sd(10, 4), sd(8, 3)), mats.leg); body.add(knee);
    const ankle = new THREE.Mesh(new THREE.SphereGeometry(rTib * 0.8, sd(8, 4), sd(6, 3)), mats.leg); body.add(ankle);
    const id = (side < 0 ? 'L' : 'R') + idx;
    const rest = new THREE.Vector3(side * d.foot[0] * sc, 0.0, d.foot[1] * sc + d.z * 0.3);
    const tarsDir = new THREE.Vector3(side * 0.8, -0.3, [0.45, 0.05, -0.55][idx]).normalize();
    parts.legs.push({
      id, side, idx, hip, coxaTip, lf, lt, lta, coxa, femur, tibia, tarsus, knee, ankle,
      rest, tarsDir, phaseOff: groupA.has(id) ? 0 : 0.5, foot: rest.clone(), planted: rest.clone(),
    });
  });

  // Wings (alates)
  if (caste.wings) {
    // Back-folded alate wings lying flat over the gaster (costa outward), with slight camber.
    mats.wing = new THREE.MeshPhysicalMaterial({ map: wingTexture(), transparent: true, side: THREE.DoubleSide, roughness: 0.15, iridescence: 1, iridescenceIOR: 1.33, iridescenceThicknessMinimum: 250, iridescenceThicknessMaximum: 650, depthWrite: false, alphaTest: 0.01, clearcoat: 0.6, envMapIntensity: 1.4 });
    meso.geometry.computeBoundingBox();
    const bb = meso.geometry.boundingBox, topY = meso.position.y + bb.max.y * 0.92;
    const defs = [
      { k: 0, z: bb.max.z * 0.72, len: 0.68 * T, w: 0.2 * T, splay: 0.1, lift: 0.035, y: 0.006 },  // forewing
      { k: 1, z: bb.max.z * 0.5, len: 0.5 * T, w: 0.15 * T, splay: 0.16, lift: 0.02, y: -0.004 },  // hindwing
    ];
    for (const s of [-1, 1]) for (const d of defs) {
      const geo = new THREE.PlaneGeometry(d.len, d.w, 8, 2); geo.translate(d.len / 2, 0, 0);
      const p = geo.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(Math.PI * p.getX(i) / d.len) * 0.012 * T);
      geo.computeVertexNormals();
      const w = new THREE.Mesh(geo, mats.wing); w.renderOrder = 3;
      w.rotation.x = -Math.PI / 2; w.scale.y = -s;
      const yaw = new THREE.Group(); yaw.rotation.y = Math.PI / 2 - s * d.splay; yaw.add(w);
      const wp = new THREE.Group(); wp.rotation.x = d.lift; wp.add(yaw);
      wp.position.set(s * 0.03 * T, topY + d.y, d.z); wp.userData = { side: s, k: d.k };
      body.add(wp); parts.wings.push(wp);
    }
  }

  // Setae: short hairs sampled over body parts
  if (o.hairs !== false) {
    root.updateMatrixWorld(true);
    const addHairs = (mesh, n, len, backward = 0.4) => {
      const sampler = new MeshSurfaceSampler(mesh).build();
      const pos = new Float32Array(n * 6), p = new THREE.Vector3(), nn = new THREE.Vector3();
      for (let i = 0; i < n; i++) {
        sampler.sample(p, nn);
        const l = len * (0.5 + Math.random());
        const dir = nn.clone().add(new THREE.Vector3(0, 0.3, -backward)).normalize();
        pos.set([p.x, p.y, p.z, p.x + dir.x * l, p.y + dir.y * l, p.z + dir.z * l], i * 6);
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const ls = new THREE.LineSegments(g, mats.hair); mesh.add(ls); hairMeshes.push(ls);
    };
    addHairs(gaster, Math.round(200 * detail), 0.017);
    addHairs(meso, Math.round(70 * detail), 0.013);
    addHairs(head.children[0], Math.round(50 * detail), 0.012, -0.2);
  }

  root.scale.setScalar(caste.scale);

  // ── animation state ──
  let phase = 0, time = 0, idleBlend = 1;
  const stride = 0.17 * L;
  const lift = 0.06 * L;
  const pole = new THREE.Vector3();

  function solveLeg(leg) {
    const H0 = leg.coxaTip, A = leg.foot; // ankle target on/above ground
    // tarsus goes from ankle down/out to touch ground: ankle sits above foot contact
    const tarsDir = leg.tarsDir;
    const ankle = _v2.copy(A).addScaledVector(tarsDir, -leg.lta);
    const d0 = _v1.subVectors(ankle, H0); let d = d0.length();
    const L1 = leg.lf, L2 = leg.lt;
    d = THREE.MathUtils.clamp(d, Math.abs(L1 - L2) + 1e-3, L1 + L2 - 1e-3);
    const dir = d0.normalize();
    const a = (L1 * L1 - L2 * L2 + d * d) / (2 * d);
    const h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
    pole.set(leg.side * 1.0, 0.75, (1 - leg.idx) * 0.2).normalize();
    pole.addScaledVector(dir, -pole.dot(dir)).normalize();
    const K = new THREE.Vector3().copy(H0).addScaledVector(dir, a).addScaledVector(pole, h);
    const ankleReal = new THREE.Vector3().copy(K).addScaledVector(_v1.subVectors(ankle, K).normalize(), L2);
    orientSegment(leg.coxa, leg.hip, H0);
    orientSegment(leg.femur, H0, K);
    orientSegment(leg.tibia, K, ankleReal);
    leg.knee.position.copy(K); leg.ankle.position.copy(ankleReal);
    leg.tarsus.position.copy(ankleReal);
    leg.tarsus.quaternion.setFromUnitVectors(_up, tarsDir);
  }

  function update(dt, speed = 0) {
    time += dt;
    const moving = Math.min(1, Math.abs(speed) / 0.15);
    idleBlend += ((1 - moving) - idleBlend) * Math.min(1, dt * 4);
    const freq = Math.abs(speed) / stride; // cycles per sec
    phase = (phase + dt * freq * Math.sign(speed || 1)) % 1;
    if (phase < 0) phase += 1;
    const duty = 0.55;
    for (const leg of parts.legs) {
      const u = (phase + leg.phaseOff) % 1;
      let dz, dy;
      if (u < duty) { dz = stride / 2 - stride * (u / duty); dy = 0; }
      else { const s = (u - duty) / (1 - duty); const e = s * s * (3 - 2 * s); dz = -stride / 2 + stride * e; dy = Math.sin(Math.PI * s) * lift; }
      const k = 1 - idleBlend;
      leg.foot.set(leg.rest.x, leg.rest.y + dy * k, leg.rest.z + dz * k);
      solveLeg(leg);
    }
    // body bob + sway from gait
    body.position.y = Math.sin(phase * Math.PI * 4) * 0.004 * (1 - idleBlend);
    body.rotation.z = Math.sin(phase * Math.PI * 2) * 0.03 * (1 - idleBlend);
    gPivot.rotation.x = -0.18 + Math.sin(time * 1.3) * 0.03 + Math.sin(phase * Math.PI * 4) * 0.02 * (1 - idleBlend);
    head.rotation.y = Math.sin(time * 0.7) * 0.12 * idleBlend;
    // antennae: continuous exploratory sweeping + occasional flick
    for (const an of parts.antennae) {
      const s = an.side, t = time + an.seed;
      const flick = Math.pow(Math.max(0, Math.sin(t * 0.9)), 18);
      an.scapeJ.rotation.x = 0.85 + Math.sin(t * 2.1) * 0.22 - flick * 0.45;
      an.scapeJ.rotation.z = -s * (0.7 + Math.sin(t * 1.7 + 1) * 0.2);
      an.elbow.rotation.x = 1.05 + Math.sin(t * 2.6 + 2) * 0.25 + flick * 0.4;
      an.beads.forEach((b, i) => { if (i) b.j.rotation.x = Math.sin(t * 3 + i * 0.4) * 0.05; });
    }
    for (const m of parts.mandibles) m.rotation.y = m.userData.side * (-0.35 - Math.max(0, Math.sin(time * 1.1)) * 0.25);
  }
  update(0, 0);

  return {
    group: root, update, parts, materials: mats, palette: pal, length: (0.36 * G + 0.3 * T + 2 * headR + mLen) * caste.scale,
    dispose() { root.traverse((c) => { c.geometry?.dispose?.(); }); Object.values(mats).forEach((m) => m?.dispose?.()); },
  };
}

// ── Baking (for voxelisers / splats) ────────────────────────────────────────
/** Merge all meshes of an ant (current pose) into one geometry in the ant root's local space.
 *  Adds a `color` attribute from each material's colour (gaster banding sampled from its map). */
export function bakeAntGeometry(ant) {
  const root = ant.group; root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const pal = ant.palette || PALETTES.formica, gA = new THREE.Color(pal.gaster), gB = new THREE.Color(pal.band);
  const geos = [];
  root.traverse((m) => {
    if (!m.isMesh || m.material?.transparent) return;
    const g = m.geometry.clone().toNonIndexed();
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
    const c = new THREE.Color(m.material.color);
    const col = new Float32Array(g.attributes.position.count * 3);
    const isG = !!m.material.map; const uv = g.attributes.uv;
    for (let i = 0; i < g.attributes.position.count; i++) {
      let cc = c;
      if (isG) { const v = uv.getY(i); const seg = (v * 4.2) % 1; const e = THREE.MathUtils.smoothstep(seg, 0.78, 0.97); cc = gA.clone().lerp(gB, e * 0.5); }
      col[i * 3] = cc.r; col[i * 3 + 1] = cc.g; col[i * 3 + 2] = cc.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geos.push(g);
  });
  return mergeGeometries(geos, false);
}

// ── GPU swarm ───────────────────────────────────────────────────────────────
/**
 * Instanced ants whose legs/antennae animate in the vertex shader.
 * Per-instance: set matrices as usual (mesh.setMatrixAt). Gait phase/speed live in
 * the instanced attribute `aGait` (vec2: phaseOffset, strideRate cycles/sec * 1).
 * Call `swarm.setGait(i, rate)` to change how fast instance i walks (0 = idle).
 * Call `swarm.update(dt)` every frame.
 */
export function createAntSwarmMesh(count, { palette = 'formica', caste = 'worker', material } = {}) {
  const pal = PALETTES[palette] || PALETTES.formica;
  const geos = [];
  const tag = (g, leg, pivot, color) => {
    g = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal'].includes(k)) g.deleteAttribute(k);
    const n = g.attributes.position.count;
    g.setAttribute('aLeg', new THREE.BufferAttribute(new Float32Array(n).fill(leg), 1));
    const pv = new Float32Array(n * 3); for (let i = 0; i < n; i++) pv.set([pivot.x, pivot.y, pivot.z], i * 3);
    g.setAttribute('aPivot', new THREE.BufferAttribute(pv, 3));
    const c = new THREE.Color(color), cc = new Float32Array(n * 3); for (let i = 0; i < n; i++) cc.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(cc, 3));
    geos.push(g);
  };
  // Build from a low-detail hero ant at rest (reuse its exact shapes)
  const ref = createAnt({ caste, palette, hairs: false, detail: 0.18 });
  ref.group.scale.setScalar(1); ref.group.updateMatrixWorld(true);
  const legMeshes = new Map();
  ref.parts.legs.forEach((leg, li) => { [leg.coxa, leg.femur, leg.tibia, leg.knee, leg.ankle].forEach((m) => legMeshes.set(m, { li, hip: leg.hip })); leg.tarsus.children.forEach((m) => legMeshes.set(m, { li, hip: leg.hip })); });
  const antMeshes = new Map();
  ref.parts.antennae.forEach((a, ai) => a.sock.traverse((m) => { if (m.isMesh) antMeshes.set(m, { ai, p: a.sock.getWorldPosition(new THREE.Vector3()) }); }));
  ref.group.traverse((m) => {
    if (!m.isMesh || m.material.transparent) return;
    const g = m.geometry.clone(); g.applyMatrix4(m.matrixWorld);
    const color = m.material.map ? pal.gaster : m.material.color.getHex();
    if (legMeshes.has(m)) { const { li, hip } = legMeshes.get(m); tag(g, 1 + li, hip, pal.leg); }
    else if (antMeshes.has(m)) { const { ai, p } = antMeshes.get(m); tag(g, 7 + ai, p, pal.leg); }
    else tag(g, 0, new THREE.Vector3(), color);
  });
  ref.dispose();
  const geo = mergeGeometries(geos, false);
  geo.computeBoundingSphere();

  const gait = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) { gait[i * 2] = Math.random(); gait[i * 2 + 1] = 0; }
  const gaitAttr = new THREE.InstancedBufferAttribute(gait, 2); gaitAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aGait', gaitAttr);
  const phaseArr = new Float32Array(count); for (let i = 0; i < count; i++) phaseArr[i] = Math.random(); const phaseAttr = new THREE.InstancedBufferAttribute(phaseArr, 1); phaseAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aPhase', phaseAttr);

  const mat = material || new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.42, clearcoat: 1, clearcoatRoughness: 0.12, envMapIntensity: 0.7 });
  const uniforms = { uTime: { value: 0 } };
  const inject = (sh, isDepth) => {
    sh.uniforms.uTime = uniforms.uTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float aLeg; attribute vec3 aPivot; attribute vec2 aGait; attribute float aPhase; uniform float uTime;
        vec3 rotY(vec3 p, float a){ float c=cos(a), s=sin(a); return vec3(c*p.x+s*p.z, p.y, -s*p.x+c*p.z); }
        vec3 rotX(vec3 p, float a){ float c=cos(a), s=sin(a); return vec3(p.x, c*p.y-s*p.z, s*p.y+c*p.z); }
        vec3 antAnimate(vec3 p, inout vec3 n){
          float moving = clamp(aGait.y, 0.0, 1.0);
          if (aLeg > 0.5 && aLeg < 6.5) {
            float li = aLeg - 1.0; float side = li < 2.5 ? -1.0 : 1.0; float idx = mod(li, 3.0);
            float grp = mod(idx + (side < 0.0 ? 0.0 : 1.0), 2.0);
            float ph = (aPhase + grp * 0.5) * 6.2831853;
            vec3 q = p - aPivot;
            float swing = sin(ph) * 0.38 * moving;
            float liftAmt = max(0.0, -cos(ph)) * 0.05 * moving * smoothstep(0.0, 0.25, length(q.xz));
            q = rotY(q, swing * side * -1.0 * (idx == 1.0 ? 1.0 : 1.0));
            n = rotY(n, swing * side * -1.0);
            q.y += liftAmt;
            return q + aPivot;
          }
          if (aLeg > 6.5) {
            vec3 q = p - aPivot; float s = aLeg > 7.5 ? 1.0 : -1.0;
            float a = sin(uTime * 3.1 + aGait.x * 20.0 + s) * 0.25;
            q = rotX(q, a); return q + aPivot;
          }
          float bob = sin(aPhase * 12.566) * 0.004 * moving; return p + vec3(0.0, bob, 0.0);
        }`)
    if (isDepth) sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', 'vec3 _antN = vec3(0.0, 1.0, 0.0); vec3 transformed = antAnimate(position, _antN);');
    else sh.vertexShader = sh.vertexShader
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n vec3 _antN = objectNormal; vec3 _antP = antAnimate(position, _antN); objectNormal = _antN;')
      .replace('#include <begin_vertex>', 'vec3 transformed = _antP;');
  };
  mat.onBeforeCompile = (sh) => inject(sh, false);
  mat.customProgramCacheKey = () => 'antSwarm';
  const depthMat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  depthMat.onBeforeCompile = (sh) => inject(sh, true); depthMat.customProgramCacheKey = () => 'antSwarmDepth';

  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.castShadow = true; mesh.receiveShadow = true;
  mesh.customDepthMaterial = depthMat;
  const stride = 0.17;
  return {
    mesh,
    /** speed in units/sec (ant-local scale) — 0 for idle */
    setGait(i, speed) { gait[i * 2 + 1] = Math.min(1, Math.abs(speed) / 0.12); gaitAttr.array[i * 2 + 1] = gait[i * 2 + 1]; this._spd[i] = speed; gaitAttr.needsUpdate = true; },
    _spd: new Float32Array(count),
    update(dt) {
      uniforms.uTime.value += dt;
      for (let i = 0; i < count; i++) phaseArr[i] = (phaseArr[i] + dt * Math.abs(this._spd[i]) / stride) % 1;
      phaseAttr.needsUpdate = true;
    },
    dispose() { geo.dispose(); mat.dispose(); depthMat.dispose(); },
  };
}
