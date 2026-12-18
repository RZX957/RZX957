// ─────────────────────────────────────────────────────────────────────────────
//  01 · Formicarium — a glass-fronted ant farm seen through a macro lens.
//  Procedural tunnels/chambers carved as real 3D relief, grain-level soil shader,
//  GPU-instanced ants walking the tunnel walls, a dealate queen with brood,
//  fisheye + tilt-shift + loupe + glass tap ripple.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { createAnt, createAntSwarmMesh } from '../lib/antModel.js';
import { LensPass } from '../lib/lensPass.js';
import './formicarium.css';

// ── deterministic randomness ────────────────────────────────────────────────
function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

// ── world layout (units ≈ cm) ───────────────────────────────────────────────
const W = 18, H = 11, X0 = -9, Y0 = -6;   // slab spans x∈[-9,9], y∈[-6,5]
const D_TUN = 0.5, D_AIR = 1.5, EDGE = 0.07, ANT_S = 0.5;
const groundY = (x) => 2.9 + 0.22 * Math.sin(x * 0.7) + 0.1 * Math.sin(x * 1.9 + 1)
  + 0.45 * Math.exp(-((x + 3.2) ** 2) / 0.5) + 0.38 * Math.exp(-((x - 4.4) ** 2) / 0.45); // spoil mounds at entrances

const CHAMBERS = [
  { id: 'Q', name: "Queen's chamber", note: 'egg-laying, 24/7', x: 0.6, y: -3.7, rx: 1.55, ry: 0.62 },
  { id: 'N1', name: 'Nursery', note: 'eggs & larvae', x: -4.6, y: -1.3, rx: 1.25, ry: 0.55 },
  { id: 'N2', name: 'Nursery', note: 'pupae in cocoons', x: 3.9, y: -1.7, rx: 1.15, ry: 0.52 },
  { id: 'G', name: 'Granary', note: 'stored seeds', x: -6.6, y: 0.9, rx: 0.95, ry: 0.45 },
  { id: 'M', name: 'Midden', note: 'waste & the dead', x: 7.0, y: -4.4, rx: 0.9, ry: 0.42 },
  { id: 'R', name: 'Junction', note: '', x: -1.2, y: 0.9, rx: 0.75, ry: 0.38 },
  { id: 'D', name: 'Deep gallery', note: 'cool, humid', x: -5.3, y: -4.6, rx: 1.1, ry: 0.45 },
];
const ENTRANCES = [{ id: 'E1', x: -3.2 }, { id: 'E2', x: 4.4 }];
const EDGES = [['E1', 'R'], ['R', 'N1'], ['R', 'Q'], ['E2', 'N2'], ['N2', 'Q'], ['N1', 'G'], ['N1', 'D'], ['D', 'Q'], ['N2', 'M'], ['E1', 'G'], ['R', 'N2']];

function buildNetwork() {
  const R = rng(7);
  const nodes = new Map();
  CHAMBERS.forEach((c) => nodes.set(c.id, { ...c, kind: 'chamber', links: [] }));
  ENTRANCES.forEach((e) => nodes.set(e.id, { ...e, y: groundY(e.x) + 0.15, kind: 'entrance', links: [] }));
  const attach = (n, toward) => {
    if (n.kind !== 'chamber') return new THREE.Vector2(n.x, n.y);
    const a = Math.atan2((toward.y - n.y) / n.ry, (toward.x - n.x) / n.rx);
    return new THREE.Vector2(n.x + Math.cos(a) * n.rx * 0.92, n.y + Math.sin(a) * n.ry * 0.92);
  };
  const tunnels = [];
  for (const [a, b] of EDGES) {
    const A = nodes.get(a), B = nodes.get(b);
    const pa = attach(A, B), pb = attach(B, A);
    const dir = pb.clone().sub(pa), len = dir.length(); const perp = new THREE.Vector2(-dir.y, dir.x).normalize();
    const ctrl = [pa];
    const k = Math.max(2, Math.round(len / 1.4));
    for (let i = 1; i < k; i++) ctrl.push(pa.clone().addScaledVector(dir, i / k).addScaledVector(perp, (R() - 0.5) * 0.9));
    ctrl.push(pb);
    const curve = new THREE.CatmullRomCurve3(ctrl.map((p) => new THREE.Vector3(p.x, p.y, 0)), false, 'centripetal');
    const n = Math.max(8, Math.round(curve.getLength() / 0.08));
    const pts = curve.getSpacedPoints(n).map((p) => new THREE.Vector2(p.x, p.y));
    const radii = pts.map((_, i) => 0.3 + 0.04 * Math.sin(i * 0.37 + R() * 6) + (R() - 0.5) * 0.01);
    const t = { a, b, pts, radii };
    tunnels.push(t); A.links.push({ to: b, t, rev: false }); B.links.push({ to: a, t, rev: true });
  }
  // a few blind side-galleries (dead ends) for realism
  for (let i = 0; i < 5; i++) {
    const base = tunnels[Math.floor(R() * tunnels.length)]; const p = base.pts[Math.floor(base.pts.length * (0.3 + R() * 0.4))];
    const ang = R() * Math.PI * 2, len = 0.8 + R() * 1.1, pts = [];
    for (let s = 0; s <= len; s += 0.08) pts.push(new THREE.Vector2(p.x + Math.cos(ang + Math.sin(s * 2) * 0.3) * s, p.y + Math.sin(ang + Math.sin(s * 2) * 0.3) * s));
    if (pts.every((q) => q.y < groundY(q.x) - 0.4 && q.y > Y0 + 0.4 && Math.abs(q.x) < 8.6)) tunnels.push({ a: null, b: null, pts, radii: pts.map((_, j) => 0.27 * (1 - 0.5 * (j / pts.length) ** 3)) });
  }
  return { nodes, tunnels };
}

// ── cavity SDF → relief depth ───────────────────────────────────────────────
function buildDepthField(net, GX, GY) {
  const sdf = new Float32Array(GX * GY).fill(10);
  const cx = (i) => X0 + (i / (GX - 1)) * W, cy = (j) => Y0 + (j / (GY - 1)) * H;
  const toI = (x) => Math.round(((x - X0) / W) * (GX - 1)), toJ = (y) => Math.round(((y - Y0) / H) * (GY - 1));
  const pad = 0.45;
  for (const t of net.tunnels) for (let s = 0; s < t.pts.length - 1; s++) {
    const a = t.pts[s], b = t.pts[s + 1], r = t.radii[s];
    const i0 = Math.max(0, toI(Math.min(a.x, b.x) - pad)), i1 = Math.min(GX - 1, toI(Math.max(a.x, b.x) + pad));
    const j0 = Math.max(0, toJ(Math.min(a.y, b.y) - pad)), j1 = Math.min(GY - 1, toJ(Math.max(a.y, b.y) + pad));
    const bax = b.x - a.x, bay = b.y - a.y, bb = bax * bax + bay * bay;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const px = cx(i) - a.x, py = cy(j) - a.y; const h = Math.max(0, Math.min(1, (px * bax + py * bay) / bb));
      const d = Math.hypot(px - bax * h, py - bay * h) - r; const k = j * GX + i; if (d < sdf[k]) sdf[k] = d;
    }
  }
  for (const c of CHAMBERS) {
    const i0 = Math.max(0, toI(c.x - c.rx - pad)), i1 = Math.min(GX - 1, toI(c.x + c.rx + pad));
    const j0 = Math.max(0, toJ(c.y - c.ry - pad)), j1 = Math.min(GY - 1, toJ(c.y + c.ry + pad));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const px = (cx(i) - c.x) / c.rx, py = (cy(j) - c.y) / c.ry; const k0 = Math.hypot(px, py);
      // flatten the floor a little: chambers have level floors
      const d = (k0 - 1) * Math.min(c.rx, c.ry) * 1.1; const k = j * GX + i; if (d < sdf[k]) sdf[k] = d;
    }
  }
  return { sdf, cx, cy };
}

// smooth noise (CPU) for relief roughness
function makeNoise(seed) {
  const R = rng(seed), P = new Uint8Array(512), G = new Float32Array(256);
  for (let i = 0; i < 256; i++) { P[i] = i; G[i] = R() * 2 - 1; }
  for (let i = 255; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [P[i], P[j]] = [P[j], P[i]]; }
  for (let i = 0; i < 256; i++) P[i + 256] = P[i];
  const f = (t) => t * t * (3 - 2 * t);
  const n2 = (x, y) => { const xi = Math.floor(x) & 255, yi = Math.floor(y) & 255, xf = x - Math.floor(x), yf = y - Math.floor(y);
    const a = G[P[P[xi] + yi]], b = G[P[P[xi + 1] + yi]], c = G[P[P[xi] + yi + 1]], d = G[P[P[xi + 1] + yi + 1]];
    const u = f(xf), v = f(yf); return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v; };
  return (x, y, oct = 4) => { let s = 0, a = 0.5, fr = 1; for (let o = 0; o < oct; o++) { s += a * n2(x * fr, y * fr); fr *= 2.03; a *= 0.5; } return s; };
}

// ── soil material: grain-level procedural shading ───────────────────────────
function soilMaterial() {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uDTun = { value: D_TUN }; sh.uniforms.uDAir = { value: D_AIR };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSoil;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSoil = transformed;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', /* glsl */`#include <common>
        varying vec3 vSoil; uniform float uDTun, uDAir;
        float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
        vec2 h22(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); p3 += dot(p3, p3.yzx+33.33); return fract((p3.xx+p3.yz)*p3.zy); }
        float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h12(i),h12(i+vec2(1,0)),f.x),mix(h12(i+vec2(0,1)),h12(i+vec2(1,1)),f.x),f.y); }
        float fbm(vec2 p){ float s=0., a=.5; for(int i=0;i<5;i++){ s+=a*vn(p); p*=2.07; a*=.5; } return s; }
        // voronoi: x = F1, y = cell hash, z = F2-F1
        vec3 vor(vec2 x){ vec2 n=floor(x), f=fract(x); float F1=8., F2=8.; float id=0.;
          for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ vec2 g=vec2(i,j); vec2 o=h22(n+g); vec2 r=g+o-f; float d=dot(r,r);
            if(d<F1){ F2=F1; F1=d; id=h12(n+g); } else if(d<F2){ F2=d; } }
          return vec3(sqrt(F1), id, sqrt(F2)-sqrt(F1)); }
        float soilH; float soilCav;
        vec3 soilAlbedo(vec3 p){
          float y = p.y;
          float warp = fbm(p.xy * 0.45) * 2.0;
          // strata: dark humus on top → loam → ochre sand → reddish clay bands
          vec3 humus = vec3(0.105, 0.072, 0.050), loam = vec3(0.235, 0.160, 0.105), sand = vec3(0.47, 0.35, 0.22), clay = vec3(0.42, 0.20, 0.11);
          vec3 c = mix(loam, humus, smoothstep(1.6, 3.0, y + warp * 0.4));
          c = mix(c, sand, smoothstep(-0.2, -2.6, y + warp * 0.6) * 0.75);
          float band = smoothstep(0.55, 0.85, sin(y * 1.15 + warp * 1.6) * 0.5 + 0.5) * smoothstep(1.0, -1.0, y);
          c = mix(c, clay, band * 0.55);
          // damp patches & large-scale tonal variation
          float damp = smoothstep(0.45, 0.75, fbm(p.xy * 0.35 + 11.0));
          c *= mix(1.0, 0.62, damp);
          c *= 0.82 + 0.36 * fbm(p.xy * 1.1 + 4.0);
          // grains
          vec3 v = vor(p.xy * 26.0 + warp);
          float gv = 0.72 + 0.56 * v.y;
          c *= gv;
          float quartz = step(0.985, v.y);
          c = mix(c, vec3(0.5, 0.46, 0.4), quartz * 0.3);
          float mica = step(0.992, h12(floor(p.xy * 26.0 + warp) + 7.0));
          c += vec3(0.22, 0.2, 0.15) * mica;
          float gap = smoothstep(0.0, 0.10, v.z);
          c *= 0.55 + 0.45 * gap;
          // fine grit
          vec3 v2 = vor(p.xy * 71.0);
          c *= 0.85 + 0.3 * v2.y;
          // pebbles pressed against the glass
          vec3 pv = vor(p.xy * 1.9 + 3.1);
          float pr = 0.17 + 0.1 * fract(pv.y * 13.0);
          float peb = 0.0;
          float pebRing = 0.0;
          vec3 pebC = mix(vec3(0.16, 0.13, 0.11), vec3(0.42, 0.26, 0.16), h12(vec2(pv.y * 91.0)));
          pebC = mix(pebC, vec3(0.30, 0.29, 0.27), step(0.5, fract(pv.y * 7.0)) * 0.6);
          pebC *= 0.75 + 0.45 * fbm(p.xy * 14.0) ;
          c *= 1.0 - pebRing * 0.45;
          c = mix(c, pebC, peb);
          soilH = (1.0 - v.x) * 0.55 + gap * 0.25 + (1.0 - v2.x) * 0.2 + peb * sqrt(max(0.0, 1.0 - pv.x / pr)) * 4.0;
          // cavity depth: darken & desaturate deep inside tunnels
          float dz = -p.z;
          float isAir = smoothstep(uDTun + 0.1, uDTun + 0.4, dz);
          soilCav = smoothstep(0.0, uDTun, dz);
          c *= mix(1.0, 0.88, soilCav); c = mix(c, c * vec3(1.08, 1.0, 0.9), soilCav);
          c = mix(c, c * vec3(0.55, 0.5, 0.48), isAir);
          // loose crumbs on cavity floors
          return c;
        }
      `)
      .replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb = soilAlbedo(vSoil);')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix(0.82, 1.0, soilCav);')
      .replace('#include <normal_fragment_maps>', /* glsl */`#include <normal_fragment_maps>
        {
          vec3 vSigmaX = dFdx(-vViewPosition), vSigmaY = dFdy(-vViewPosition);
          vec3 R1 = cross(vSigmaY, normal), R2 = cross(normal, vSigmaX);
          float fDet = dot(vSigmaX, R1);
          float hb = soilH * 0.012;
          vec2 dH = vec2(dFdx(hb), dFdy(hb));
          vec3 grad = sign(fDet) * (dH.x * R1 + dH.y * R2);
          normal = normalize(abs(fDet) * normal - grad);
        }`)
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n reflectedLight.indirectDiffuse *= mix(1.0, 0.75, soilCav); reflectedLight.indirectSpecular *= mix(1.0, 0.3, soilCav);');
  };
  mat.customProgramCacheKey = () => 'formicariumSoil';
  return mat;
}

// ── walk graph for ants ─────────────────────────────────────────────────────
// Each walk is an array of samples {x,y,ux,uy,z}. ux/uy = surface normal ("up" for the ant).
function tunnelWalk(t, rev, side) {
  const n = t.pts.length, out = [];
  for (let i = 0; i < n; i++) {
    const k = rev ? n - 1 - i : i;
    const a = t.pts[Math.max(0, k - 1)], b = t.pts[Math.min(n - 1, k + 1)];
    let tx = b.x - a.x, ty = b.y - a.y; const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
    let nx = -ty, ny = tx; if (ny < 0 || (Math.abs(ny) < 0.05 && nx * side < 0)) { nx = -nx; ny = -ny; }
    const r = t.radii[k] - EDGE * 0.5;
    out.push({ x: t.pts[k].x - nx * r, y: t.pts[k].y - ny * r, ux: nx, uy: ny, z: -D_TUN * 0.5 });
  }
  return out;
}
function chamberArc(c, a0, a1) {
  let da = a1 - a0; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
  const n = Math.max(3, Math.round(Math.abs(da) * Math.max(c.rx, c.ry) / 0.08)), out = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + da * (i / n), ex = Math.cos(a), ey = Math.sin(a);
    let nx = -ex / c.rx, ny = -ey / c.ry; const l = Math.hypot(nx, ny); nx /= l; ny /= l;
    out.push({ x: c.x + ex * c.rx - nx * -EDGE * 0.5 + nx * EDGE * 0.5 - nx * EDGE * 0.5, y: c.y + ey * c.ry + ny * EDGE * 0.5, ux: nx, uy: ny, z: -D_TUN * 0.5 });
  }
  return out;
}
function surfaceWalk(x0, x1) {
  const n = Math.max(3, Math.round(Math.abs(x1 - x0) / 0.08)), out = [];
  for (let i = 0; i <= n; i++) {
    const x = x0 + (x1 - x0) * (i / n), y = groundY(x); const dy = (groundY(x + 0.02) - groundY(x - 0.02)) / 0.04;
    const l = Math.hypot(dy, 1); out.push({ x, y: y + 0.03, ux: -dy / l, uy: 1 / l, z: -0.35 - 0.5 * Math.sin(x * 3.1) ** 2 });
  }
  return out;
}

// ── brood, seeds, debris ────────────────────────────────────────────────────
function scatterOnFloor(c, count, R, spread = 0.8) {
  const pts = [];
  for (let i = 0; i < count; i++) {
    const a = -Math.PI / 2 + (R() - 0.5) * 2.2 * spread;
    const ex = Math.cos(a), ey = Math.sin(a);
    const lift = R() * 0.06 + Math.abs(R() - 0.5) * 0.1 * (1 - Math.abs(ex));
    pts.push(new THREE.Vector3(c.x + ex * c.rx * 0.9, c.y + ey * c.ry * 0.88 + lift + 0.04, -D_TUN * (0.15 + R() * 0.7)));
  }
  return pts;
}

function makeBrood(scene, R) {
  const group = new THREE.Group(); scene.add(group);
  const dummy = new THREE.Object3D();
  const place = (geo, mat, pts, sizeFn, rotFn) => {
    const m = new THREE.InstancedMesh(geo, mat, pts.length);
    pts.forEach((p, i) => { dummy.position.copy(p); dummy.rotation.set(...rotFn(i)); dummy.scale.setScalar(sizeFn(i)); dummy.updateMatrix(); m.setMatrixAt(i, dummy.matrix); });
    m.castShadow = true; m.receiveShadow = true; group.add(m); return m;
  };
  const byId = Object.fromEntries(CHAMBERS.map((c) => [c.id, c]));
  // eggs: tiny, glossy, translucent
  const eggG = new THREE.SphereGeometry(0.05, 12, 8); eggG.scale(1, 1.45, 1);
  const eggM = new THREE.MeshPhysicalMaterial({ color: 0xd8ccb4, roughness: 0.18, transmission: 0.25, thickness: 0.05, clearcoat: 1, sheen: 0.5, sheenColor: new THREE.Color(0xffffff) });
  place(eggG, eggM, scatterOnFloor(byId.N1, 70, R, 0.35).map((p) => p.add(new THREE.Vector3(-0.45, 0, 0))), () => 0.8 + R() * 0.4, () => [R() * 3, R() * 3, R() * 3]);
  place(eggG, eggM, scatterOnFloor(byId.Q, 40, R, 0.35).map((p) => p.add(new THREE.Vector3(0.75, 0, 0))), () => 0.8 + R() * 0.4, () => [R() * 3, R() * 3, R() * 3]);
  // larvae: C-shaped, segmented cream grubs
  const larG = new THREE.TorusGeometry(0.085, 0.058, 10, 18, Math.PI * 1.35);
  { const p = larG.attributes.position; for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getY(i), p.getX(i)); const s = 1 + 0.12 * Math.sin(a * 9) ; const t = (a + Math.PI) / (Math.PI * 2); const tap = 0.6 + 0.6 * Math.sin(Math.PI * Math.min(1, t * 1.2)); p.setZ(i, p.getZ(i) * s * tap); } larG.computeVertexNormals(); }
  const larM = new THREE.MeshPhysicalMaterial({ color: 0xd8c8a4, roughness: 0.35, transmission: 0.15, thickness: 0.1, sheen: 1, sheenColor: new THREE.Color(0xfff2d8), clearcoat: 0.6 });
  place(larG, larM, scatterOnFloor(byId.N1, 34, R, 0.45).map((p) => p.add(new THREE.Vector3(0.45, 0.02, 0))), () => 0.7 + R() * 0.7, () => [R() * 0.6, R() * 6, R() * 6]);
  // cocoons
  const cocG = new THREE.SphereGeometry(0.085, 16, 12); cocG.scale(1, 1, 2.0);
  const cocM = new THREE.MeshPhysicalMaterial({ color: 0xc9a77a, roughness: 0.75, sheen: 1, sheenRoughness: 0.4, sheenColor: new THREE.Color(0xfff0d0) });
  place(cocG, cocM, scatterOnFloor(byId.N2, 42, R, 0.6), () => 0.8 + R() * 0.35, () => [0, R() * 6, 0]);
  // seeds in the granary + on the surface
  const seedG = new THREE.SphereGeometry(0.09, 14, 10); seedG.scale(0.75, 0.6, 1.25);
  const seedM = new THREE.MeshPhysicalMaterial({ color: 0x8a5a2a, roughness: 0.35, clearcoat: 0.8 });
  const surfaceSeeds = []; for (let i = 0; i < 26; i++) { const x = 0.5 + R() * 2.2; surfaceSeeds.push(new THREE.Vector3(x, groundY(x) + 0.05, -0.3 - R() * 0.8)); }
  place(seedG, seedM, [...scatterOnFloor(byId.G, 46, R, 0.6), ...surfaceSeeds], () => 0.8 + R() * 0.5, () => [R() * 6, R() * 6, R() * 6]);
  // midden debris: husks, dark fragments, a dead nestmate's parts
  const debG = new THREE.IcosahedronGeometry(0.06, 0);
  const debM = new THREE.MeshStandardMaterial({ color: 0x2a1c14, roughness: 0.9 });
  place(debG, debM, scatterOnFloor(byId.M, 50, R, 0.7), () => 0.5 + R() * 0.9, () => [R() * 6, R() * 6, R() * 6]);
  return group;
}

// ═════════════════════════════════════════════════════════════════════════════
export default async function mount(stage, ctx) {
  const low = ctx.quality === 'low';
  const R = rng(42);

  // renderer
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', alpha: false });
  const maxDpr = ctx.dpr ?? Math.min(devicePixelRatio, low ? 1.25 : 1.75);
  let dpr = maxDpr; const perf = { acc: 0, n: 0, cool: 2 };
  renderer.setPixelRatio(dpr);
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  stage.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x070504);
  scene.fog = new THREE.Fog(0x070504, 30, 60);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.35;

  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  const camBase = new THREE.Vector3(0, -0.4, 13);
  camera.position.set(0, 1.5, 30);

  // lights
  const key = new THREE.DirectionalLight(0xffd2a0, 2.6); key.position.set(-5, 9, 9); key.castShadow = true;
  key.shadow.mapSize.set(low ? 1024 : 2048, low ? 1024 : 2048);
  Object.assign(key.shadow.camera, { left: -10, right: 10, top: 7, bottom: -7, near: 1, far: 30 }); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02; key.shadow.radius = 4;
  scene.add(key);
  const hemi = new THREE.HemisphereLight(0xffe6c8, 0x1a0f08, 0.55); scene.add(hemi);
  const rim = new THREE.DirectionalLight(0x9fb4ff, 0.35); rim.position.set(6, -4, 6); scene.add(rim);
  const glow = new THREE.PointLight(0xff9a4a, 2.5, 5, 2); glow.position.set(0.6, -3.5, 0.6); scene.add(glow); // warm pool on the queen

  // network + relief
  const net = buildNetwork();
  const GX = low ? 330 : 620, GY = Math.round(GX * H / W);
  const field = buildDepthField(net, GX, GY);
  const noise = makeNoise(3);
  const geo = new THREE.PlaneGeometry(W, H, GX - 1, GY - 1);
  {
    const pos = geo.attributes.position;
    // PlaneGeometry vertices go row by row from top-left; map to grid indices
    for (let v = 0; v < pos.count; v++) {
      const ix = v % GX, iyTop = Math.floor(v / GX), iy = GY - 1 - iyTop;
      const x = X0 + (ix / (GX - 1)) * W, y = Y0 + (iy / (GY - 1)) * H;
      pos.setX(v, x); pos.setY(v, y);
      const air = y - groundY(x);
      const sdT = field.sdf[iy * GX + ix] + noise(x * 5.5, y * 5.5, 3) * 0.09;
      let z = 0;
      const rough = noise(x * 2.3, y * 2.3, 4);
      if (air > -0.02) {
        const s = Math.min(1, (air + 0.02) / 0.35);
        z = -(D_TUN + (D_AIR - D_TUN) * s) * Math.sin(Math.min(1, (air + 0.02) / 0.12) * Math.PI / 2) - 0.0;
        z = Math.min(z, sdT < 0 ? -D_TUN : z);
      } else if (sdT < 0) {
        const s = Math.min(1, -sdT / EDGE);
        z = -D_TUN * Math.sin(s * Math.PI / 2) + rough * 0.06 * s;
      }
      // crumbly edges + glass-pressed micro relief
      z += rough * 0.018 + noise(x * 9, y * 9, 2) * 0.008;
      pos.setZ(v, Math.min(0.02, z));
    }
    geo.computeVertexNormals();
  }
  const soil = new THREE.Mesh(geo, soilMaterial()); soil.receiveShadow = true; soil.castShadow = true; scene.add(soil);

  // back wall of the air gap + frame
  const wood = new THREE.MeshStandardMaterial({ color: 0x2a1a10, roughness: 0.55, metalness: 0.0 });
  const frameT = 0.55;
  const fr = new THREE.Group(); scene.add(fr);
  [[0, Y0 + H + frameT / 2, W + frameT * 2, frameT], [0, Y0 - frameT / 2, W + frameT * 2, frameT], [X0 - frameT / 2, Y0 + H / 2, frameT, H], [X0 + W + frameT / 2, Y0 + H / 2, frameT, H]]
    .forEach(([x, y, w, h]) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 2.2), wood); m.position.set(x, y, -0.6); m.castShadow = true; m.receiveShadow = true; fr.add(m); });

  // glass pane + condensation
  const glassMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.07, envMapIntensity: 1.2, depthWrite: false });
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(W, H), glassMat); glass.position.set(0, Y0 + H / 2, 0.06); glass.renderOrder = 5; scene.add(glass);
  {
    const n = low ? 220 : 520; const dropG = new THREE.SphereGeometry(1, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2); dropG.rotateX(Math.PI / 2);
    const dropM = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.02, transparent: true, opacity: 0.14, clearcoat: 1, envMapIntensity: 2, depthWrite: false });
    const drops = new THREE.InstancedMesh(dropG, dropM, n); const d = new THREE.Object3D();
    for (let i = 0; i < n; i++) {
      const y = Y0 + H - Math.pow(R(), 2.2) * 3.2, x = X0 + R() * W, s = 0.01 + Math.pow(R(), 4) * 0.045;
      d.position.set(x, y, 0.065); d.scale.set(s, s * (1 + R() * 0.3), s * 0.5); d.rotation.z = R() * 3; d.updateMatrix(); drops.setMatrixAt(i, d.matrix);
    }
    drops.renderOrder = 6; scene.add(drops);
  }

  // brood & stores
  makeBrood(scene, R);

  // surface props: a twig and a cotton water-plug
  {
    const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(-7.6, groundY(-7.6) + 0.1, -0.5), new THREE.Vector3(-6.4, groundY(-6.4) + 0.25, -0.7), new THREE.Vector3(-5.3, groundY(-5.3) + 0.12, -0.6)]);
    const tw = new THREE.Mesh(new THREE.TubeGeometry(curve, 40, 0.07, 8), new THREE.MeshStandardMaterial({ color: 0x3a2a1c, roughness: 0.85 }));
    tw.castShadow = true; scene.add(tw);
    const leafShape = new THREE.Shape(); leafShape.moveTo(0, 0); leafShape.quadraticCurveTo(0.35, 0.3, 0, 0.9); leafShape.quadraticCurveTo(-0.35, 0.3, 0, 0);
    const lg = new THREE.ShapeGeometry(leafShape, 12); const leaf = new THREE.Mesh(lg, new THREE.MeshStandardMaterial({ color: 0x4f6a2a, roughness: 0.6, side: THREE.DoubleSide }));
    leaf.position.set(6.3, groundY(6.3) + 0.04, -0.6); leaf.rotation.set(-Math.PI / 2 + 0.25, 0, 1.0); leaf.castShadow = true; scene.add(leaf);
  }

  // ── ants: GPU swarm walking the tunnel graph ──
  const N = low ? 60 : 110;
  const swarm = createAntSwarmMesh(N, { palette: 'formica' });
  swarm.mesh.castShadow = true; scene.add(swarm.mesh);
  const crumbG = new THREE.SphereGeometry(0.13, 10, 8); crumbG.scale(0.8, 0.65, 1.2);
  const crumbs = new THREE.InstancedMesh(crumbG, new THREE.MeshPhysicalMaterial({ color: 0x9a6a32, roughness: 0.4, clearcoat: 0.6 }), N);
  crumbs.castShadow = true; scene.add(crumbs);

  const nodes = net.nodes;
  const ants = [];
  const nodeIds = [...nodes.keys()];
  function planFrom(a) {
    const node = nodes.get(a.node);
    const path = [];
    if (node.kind === 'entrance' && R() < 0.45) {
      // forage on the surface and come back
      const x1 = THREE.MathUtils.clamp(node.x + (R() - 0.5) * 9, -8.4, 8.4);
      path.push(...surfaceWalk(node.x, x1), ...surfaceWalk(x1, node.x));
      a.pause = 0.5 + R() * 1.5; a.carryNext = x1 > 0.3 && x1 < 2.9;
    } else {
      const link = node.links[Math.floor(R() * node.links.length)];
      const walk = tunnelWalk(link.t, link.rev, a.side);
      const next = nodes.get(link.to);
      if (node.kind === 'chamber') {
        const s = walk[0]; const a0 = a.arcAngle ?? -Math.PI / 2; const a1 = Math.atan2((s.y - node.y) / node.ry, (s.x - node.x) / node.rx);
        path.push(...chamberArc(node, a0, a1));
      }
      path.push(...walk);
      if (next.kind === 'chamber') {
        const e = walk[walk.length - 1]; const a0 = Math.atan2((e.y - next.y) / next.ry, (e.x - next.x) / next.rx);
        const a1 = -Math.PI / 2 + (R() - 0.5) * 2.0; a.arcAngle = a1;
        path.push(...chamberArc(next, a0, a1));
        a.pause = 0.8 + R() * 4;
      } else a.pause = 0.2;
      a.node = link.to;
      if (a.carryNext && next.id === 'G') a.dropAt = true;
    }
    a.path = path; a.seg = 0; a.t = 0;
  }
  for (let i = 0; i < N; i++) {
    const a = { node: nodeIds[Math.floor(R() * nodeIds.length)], side: R() < 0.5 ? -1 : 1, speed: 0.55 + R() * 0.35, pause: R() * 2, carry: false, alarm: 0, arcAngle: -Math.PI / 2 + (R() - 0.5) * 2 };
    planFrom(a);
    // start somewhere along its path
    a.seg = Math.floor(R() * Math.max(1, a.path.length - 1)); a.pause = R() < 0.3 ? R() * 2 : 0;
    a.carry = R() < 0.18;
    ants.push(a);
  }

  const m4 = new THREE.Matrix4(), cm = new THREE.Matrix4(), q = new THREE.Quaternion();
  const vF = new THREE.Vector3(), vU = new THREE.Vector3(), vX = new THREE.Vector3(), vP = new THREE.Vector3(), vS = new THREE.Vector3(ANT_S, ANT_S, ANT_S);
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  const crumbOff = new THREE.Matrix4().makeTranslation(0, 0.13, 0.62);
  const prevF = ants.map(() => new THREE.Vector3(1, 0, 0));
  function stepAnts(dt) {
    for (let i = 0; i < N; i++) {
      const a = ants[i];
      let moving = 0;
      if (a.pause > 0) { a.pause -= dt * (a.alarm > 0 ? 6 : 1); }
      else {
        const spd = a.speed * (a.alarm > 0 ? 2.6 : 1);
        let left = spd * dt;
        while (left > 0 && a.seg < a.path.length - 1) {
          const p0 = a.path[a.seg], p1 = a.path[a.seg + 1];
          const L = Math.hypot(p1.x - p0.x, p1.y - p0.y) || 1e-4;
          const rem = (1 - a.t) * L;
          if (left < rem) { a.t += left / L; left = 0; } else { left -= rem; a.seg++; a.t = 0; }
        }
        moving = spd;
        if (a.seg >= a.path.length - 1) { if (a.dropAt) { a.carry = false; a.dropAt = false; } if (a.carryNext) { a.carry = true; a.carryNext = false; } planFrom(a); }
      }
      a.alarm = Math.max(0, a.alarm - dt);
      const p0 = a.path[Math.min(a.seg, a.path.length - 1)], p1 = a.path[Math.min(a.seg + 1, a.path.length - 1)];
      const t = a.t;
      vP.set(p0.x + (p1.x - p0.x) * t, p0.y + (p1.y - p0.y) * t, p0.z + (p1.z - p0.z) * t);
      vU.set(p0.ux + (p1.ux - p0.ux) * t, p0.uy + (p1.uy - p0.uy) * t, 0.0).normalize();
      vF.set(p1.x - p0.x, p1.y - p0.y, 0);
      if (vF.lengthSq() < 1e-8) vF.copy(prevF[i]); vF.normalize();
      prevF[i].lerp(vF, Math.min(1, dt * 10)).normalize();
      vF.copy(prevF[i]);
      vF.addScaledVector(vU, -vF.dot(vU)).normalize();
      vX.crossVectors(vU, vF).normalize();
      m4.makeBasis(vX, vU, vF); q.setFromRotationMatrix(m4);
      m4.compose(vP, q, vS);
      swarm.mesh.setMatrixAt(i, m4);
      swarm.setGait(i, moving / ANT_S);
      if (a.carry) { cm.multiplyMatrices(m4, crumbOff); crumbs.setMatrixAt(i, cm); } else crumbs.setMatrixAt(i, hidden);
    }
    swarm.mesh.instanceMatrix.needsUpdate = true; crumbs.instanceMatrix.needsUpdate = true;
    swarm.update(dt);
  }

  // ── hero ants: dealate queen + attendants (articulated, full detail) ──
  const Q = CHAMBERS[0];
  const queen = createAnt({ caste: 'queen', palette: 'formica', detail: low ? 0.6 : 1 });
  queen.parts.wings.forEach((w) => (w.visible = false)); // mated queens tear off their wings
  queen.group.scale.multiplyScalar(ANT_S * 1.05);
  queen.group.position.set(Q.x - 0.15, Q.y - Q.ry * 0.93 + EDGE * 0.4, -D_TUN * 0.5);
  queen.group.rotation.y = Math.PI / 2 - 0.25;
  queen.group.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  scene.add(queen.group);
  const attendants = [0, 1].map((k) => {
    const a = createAnt({ caste: 'worker', palette: 'formica', detail: low ? 0.5 : 0.8 });
    a.group.scale.multiplyScalar(ANT_S);
    a.group.position.set(Q.x + (k ? 0.75 : -1.0), Q.y - Q.ry * 0.86 + EDGE * 0.4 + (k ? 0.05 : 0.0), -D_TUN * (k ? 0.3 : 0.65));
    a.group.rotation.y = k ? -Math.PI / 2 - 0.3 : Math.PI / 2 + 0.2;
    a.group.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    scene.add(a.group); return a;
  });

  // ── floating dust motes (between camera and glass → bokeh) ──
  const dustN = low ? 50 : 110;
  const dustGeo = new THREE.BufferGeometry();
  { const p = new Float32Array(dustN * 3), s = new Float32Array(dustN); for (let i = 0; i < dustN; i++) { p.set([(R() - 0.5) * 22, (R() - 0.5) * 13, 2.5 + R() * 8], i * 3); s[i] = R(); } dustGeo.setAttribute('position', new THREE.BufferAttribute(p, 3)); dustGeo.setAttribute('seed', new THREE.BufferAttribute(s, 1)); }
  const dustMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uPR: { value: dpr }, uColor: { value: new THREE.Color(0xffd9a8) } },
    vertexShader: `attribute float seed; uniform float uTime, uPR; varying float vA;
      void main(){ vec3 p = position; p.x += sin(uTime*0.07 + seed*40.0)*0.6; p.y += sin(uTime*0.05 + seed*20.0)*0.4 + mod(uTime*0.02*seed, 1.0);
        vec4 mv = modelViewMatrix * vec4(p,1.0); gl_Position = projectionMatrix * mv;
        gl_PointSize = (2.0 + seed*5.0) * uPR * (12.0 / -mv.z); vA = 0.25 + 0.5*fract(seed*7.3); }`,
    fragmentShader: `uniform vec3 uColor; varying float vA; void main(){ float d = length(gl_PointCoord-0.5); float a = smoothstep(0.5, 0.0, d); gl_FragColor = vec4(uColor * a * vA * 0.5, 1.0); }`,
  });
  scene.add(new THREE.Points(dustGeo, dustMat));

  // ── post ──
  const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: low ? 0 : 4 });
  const composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.22, 0.55, 0.9); composer.addPass(bloom);
  const lens = new LensPass({ uFisheye: 0.28, uZoom: 1.14, uCA: 0.6, uMaxBlur: low ? 8 : 12, uFocusWidth: 0.12, uFocusFalloff: 0.32, uGlass: 0.45, uVignette: 1.0, uGrain: 0.05, uPorthole: 1.0 });
  composer.addPass(lens);
  composer.addPass(new OutputPass());

  // ── overlay UI ──
  const ui = document.createElement('div'); ui.className = 'fc-ui';
  ui.innerHTML = `
    <div class="hud fc-panel">
      <p class="hud-title"><span>Lens</span><button class="fc-collapse" aria-label="Collapse lens panel">–</button></p>
      <div class="fc-body">
        <label class="ctrl"><span>Fisheye</span><input type="range" min="0" max="1" step="0.01" value="0.28" data-u="uFisheye"><output></output></label>
        <label class="ctrl"><span>Tilt-shift</span><input type="range" min="0" max="24" step="0.1" value="${low ? 8 : 12}" data-u="uMaxBlur"><output></output></label>
        <label class="ctrl"><span>Focus band</span><input type="range" min="0.02" max="0.4" step="0.005" value="0.12" data-u="uFocusWidth"><output></output></label>
        <label class="ctrl"><span>Peer closer</span><input type="range" min="0" max="1" step="0.01" value="0" data-k="zoom"><output></output></label>
        <div class="chips fc-toggles">
          <button class="chip active" data-t="loupe">Loupe</button>
          <button class="chip active" data-t="follow">Follow focus</button>
          <button class="chip active" data-t="labels">Labels</button>
        </div>
        <p class="hud-title fc-sub">Light</p>
        <div class="chips fc-light">
          <button class="chip active" data-l="lamp">Lamp</button>
          <button class="chip" data-l="red">Red lamp</button>
          <button class="chip" data-l="moon">Moonlight</button>
        </div>
        <p class="tip fc-fact"></p>
      </div>
    </div>
    <p class="tip fc-tip">Move to focus · <span class="kbd">Click</span> tap the glass · <span class="kbd">Scroll</span> to descend</p>`;
  stage.appendChild(ui);
  const labelsEl = document.createElement('div'); labelsEl.className = 'fc-labels'; stage.appendChild(labelsEl);
  const labelItems = CHAMBERS.filter((c) => c.note).map((c) => {
    const el = document.createElement('div'); el.className = 'label-3d fc-label';
    el.innerHTML = `<b>${c.name}</b><small>${c.note}</small>`; labelsEl.appendChild(el);
    return { el, p: new THREE.Vector3(c.x, c.y + c.ry + 0.18, 0) };
  });
  {
    const el = document.createElement('div'); el.className = 'label-3d fc-label'; el.innerHTML = '<b>Spoil heap</b><small>excavated soil</small>'; labelsEl.appendChild(el);
    labelItems.push({ el, p: new THREE.Vector3(-3.2, groundY(-3.2) + 0.55, 0) });
  }
  const facts = {
    lamp: 'Ants spend most of their lives in darkness. They find their way by smell, touch and vibration.',
    red: 'Most ants can\'t see red light. Keepers use red lamps to watch colonies without disturbing them.',
    moon: 'Many species forage at night. Some navigate by the pattern of polarised moonlight.',
  };
  const factEl = ui.querySelector('.fc-fact'); factEl.textContent = facts.lamp;

  const state = { zoom: 0, loupe: !ctx.isMobile, follow: true, labels: true, light: 'lamp', intro: 0 };
  const setP = (inp) => inp.style.setProperty('--p', `${((inp.value - inp.min) / (inp.max - inp.min)) * 100}%`);
  ui.querySelectorAll('input[type=range]').forEach((inp) => {
    const out = inp.parentElement.querySelector('output');
    const upd = () => { setP(inp); out.textContent = (+inp.value).toFixed(inp.step < 0.1 ? 2 : 0); if (inp.dataset.u) lens.set(inp.dataset.u, +inp.value); if (inp.dataset.k) state[inp.dataset.k] = +inp.value; };
    inp.addEventListener('input', upd); upd();
  });
  ui.querySelectorAll('[data-t]').forEach((b) => {
    if (b.dataset.t === 'loupe' && !state.loupe) b.classList.remove('active');
    b.addEventListener('click', () => { state[b.dataset.t] = !state[b.dataset.t]; b.classList.toggle('active', state[b.dataset.t]); labelsEl.style.opacity = state.labels ? '' : '0'; });
  });
  const lightPresets = {
    lamp: { key: [0xffd2a0, 2.6], hemi: [0xffe6c8, 0x1a0f08, 0.55], rim: [0x9fb4ff, 0.35], glow: [0xff9a4a, 2.5], env: 0.35, exp: 1.05, sat: 1.08, warm: 0.06 },
    red: { key: [0xff3a1c, 2.0], hemi: [0xb02010, 0x080101, 0.3], rim: [0xff5030, 0.25], glow: [0xff3010, 2.2], env: 0.08, exp: 0.9, sat: 1.0, warm: 0.0 },
    moon: { key: [0x9fb8ff, 1.3], hemi: [0x6080c0, 0x05060a, 0.35], rim: [0x80a0ff, 0.6], glow: [0xffb070, 1.2], env: 0.22, exp: 1.0, sat: 0.8, warm: 0.0 },
  };
  let lightTarget = lightPresets.lamp;
  ui.querySelectorAll('[data-l]').forEach((b) => b.addEventListener('click', () => {
    ui.querySelectorAll('[data-l]').forEach((x) => x.classList.toggle('active', x === b));
    state.light = b.dataset.l; lightTarget = lightPresets[state.light]; factEl.textContent = facts[state.light];
  }));
  const panel = ui.querySelector('.fc-panel');
  ui.querySelector('.fc-collapse').addEventListener('click', (e) => { panel.classList.toggle('collapsed'); e.currentTarget.textContent = panel.classList.contains('collapsed') ? '+' : '–'; });
  if (ctx.isMobile) panel.classList.add('collapsed');

  // pointer
  const pointer = { x: 0.5, y: 0.5, sx: 0.5, sy: 0.5, inside: false };
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), D_TUN * 0.5), hit = new THREE.Vector3();
  const onMove = (e) => { const r = stage.getBoundingClientRect(); pointer.x = (e.clientX - r.left) / r.width; pointer.y = 1 - (e.clientY - r.top) / r.height; pointer.inside = true; };
  const onLeave = () => { pointer.inside = false; };
  const onClick = (e) => {
    if (e.target.closest('.hud')) return;
    const r = stage.getBoundingClientRect(); const u = (e.clientX - r.left) / r.width, v = 1 - (e.clientY - r.top) / r.height;
    lens.uniforms.uRipple.value.set(u, v, lens.uniforms.uTime.value, 1);
    // undistort the click (approx.) and find the glass point → alarm nearby ants
    const src = barrel(u, v);
    ndc.set(src[0] * 2 - 1, src[1] * 2 - 1); ray.setFromCamera(ndc, camera);
    if (ray.ray.intersectPlane(plane, hit)) for (const a of ants) {
      const p = a.path[Math.min(a.seg, a.path.length - 1)]; const d = Math.hypot(p.x - hit.x, p.y - hit.y);
      if (d < 2.2) { a.alarm = 2.5 * (1 - d / 2.2) + 0.6; a.pause = 0; if (R() < 0.6) { a.path = a.path.slice(0, a.seg + 1).reverse(); a.seg = 0; a.t = 0; } }
    }
  };
  stage.addEventListener('pointermove', onMove); stage.addEventListener('pointerleave', onLeave); stage.addEventListener('click', onClick);

  // CPU copy of the shader's barrel for label placement + click undistort
  function barrel(u, v) {
    const asp = size.w / size.h, k = lens.uniforms.uFisheye.value * (1 + lens.uniforms.uPorthole.value * 0.6), z = lens.uniforms.uZoom.value;
    let cx = (u - 0.5) * asp, cy = v - 0.5; const r2 = cx * cx + cy * cy; const f = (1 + k * r2 + k * 0.35 * r2 * r2) / z;
    cx *= f; cy *= f; return [cx / asp + 0.5, cy + 0.5];
  }
  function unbarrel(u, v) { // invert by fixed-point iteration
    let x = u, y = v; for (let i = 0; i < 8; i++) { const [bx, by] = barrel(x, y); x += u - bx; y += v - by; } return [x, y];
  }

  // sizing
  const size = { w: 1, h: 1 }; const pan = { x: 0, y: 0 };
  function resize() {
    const w = stage.clientWidth, h = stage.clientHeight; if (!w || !h) return;
    size.w = w; size.h = h;
    renderer.setSize(w, h, false); composer.setSize(w, h); composer.setPixelRatio(dpr);
    lens.setSize(w * dpr, h * dpr); bloom.resolution.set(w * dpr, h * dpr);
    camera.aspect = w / h;
    // fit the slab: wider screens see the whole width, tall ones crop the sides
    const tanH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const viewW = THREE.MathUtils.clamp(camera.aspect * 5.2, 4.2, 9.5);   // macro: show part of the slab
    camBase.z = (viewW / 2) / tanH / camera.aspect;
    pan.x = Math.max(0, W / 2 - viewW / 2 - 0.3); pan.y = Math.max(0, H / 2 - (camBase.z * tanH) - 0.2);
    camera.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(resize); ro.observe(stage); resize();

  // ── loop ──
  let running = false, last = performance.now(), elapsed = 0, captureCb = null;
  const camTarget = new THREE.Vector3(), lookAt = new THREE.Vector3();
  const tmpC = new THREE.Color();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now; elapsed += dt;
    if (window.__formicarium) window.__formicarium.frames = (window.__formicarium.frames || 0) + 1;
    // adaptive resolution: hold ~50fps by trading pixels (never in screenshot/dev-fixed mode)
    if (!ctx.dpr) {
      perf.acc += dt * 1000; perf.n++; perf.cool -= dt;
      if (perf.n >= 45 && perf.cool <= 0) {
        const ms = perf.acc / perf.n; perf.acc = 0; perf.n = 0;
        const next = ms > 22 ? Math.max(0.6, dpr * 0.8) : ms < 12 ? Math.min(maxDpr, dpr * 1.15) : dpr;
        if (Math.abs(next - dpr) > 0.04) { dpr = next; renderer.setPixelRatio(dpr); resize(); perf.cool = 1.5; }
      }
    }
    // intro: pull from the porthole into the glass
    state.intro = Math.min(1, state.intro + dt / 3.2); const ie = 1 - Math.pow(1 - state.intro, 3);
    lens.set('uPorthole', 1 - ie);
    pointer.sx += (pointer.x - pointer.sx) * Math.min(1, dt * 3); pointer.sy += (pointer.y - pointer.sy) * Math.min(1, dt * 3);
    // camera: parallax + peer-closer dolly toward the pointer
    const z = THREE.MathUtils.lerp(camBase.z, camBase.z * 0.45, state.zoom);
    const px = (pointer.sx - 0.5) * 2, py = (pointer.sy - 0.5) * 2;   // −1…1
    const ex = (v) => Math.sign(v) * Math.pow(Math.abs(v), 1.4);       // soft centre, faster at edges
    const cx = ex(px) * (pan.x + state.zoom * 2.5), cy = Y0 + H / 2 - 0.3 + ex(py) * (pan.y + state.zoom * 1.5);
    camTarget.set(cx + px * 0.8, cy + py * 0.5, THREE.MathUtils.lerp(34, z, ie));
    camera.position.lerp(camTarget, Math.min(1, dt * 1.8));
    lookAt.lerp(vX.set(cx, cy, 0), Math.min(1, dt * 1.8));
    camera.lookAt(lookAt);
    // lens follows
    lens.uniforms.uMouse.value.set(pointer.sx, pointer.sy);
    if (state.follow) lens.set('uFocusY', THREE.MathUtils.lerp(lens.uniforms.uFocusY.value, pointer.inside ? pointer.sy : 0.42, Math.min(1, dt * 2.5)));
    const lu = lens.uniforms.uLoupe.value; lu.x = pointer.x; lu.y = pointer.y;
    lu.z += ((state.loupe && pointer.inside && ie > 0.95 ? 1 : 0) - lu.z) * Math.min(1, dt * 6);
    lens.set('uLoupeRadius', 0.15); lens.set('uLoupeMag', 2.1);
    lens.tick(dt);
    // lights
    const L = lightTarget, k = Math.min(1, dt * 3);
    key.color.lerp(tmpC.set(L.key[0]), k); key.intensity += (L.key[1] - key.intensity) * k;
    hemi.color.lerp(tmpC.set(L.hemi[0]), k); hemi.groundColor.lerp(tmpC.set(L.hemi[1]), k); hemi.intensity += (L.hemi[2] - hemi.intensity) * k;
    rim.color.lerp(tmpC.set(L.rim[0]), k); rim.intensity += (L.rim[1] - rim.intensity) * k;
    glow.color.lerp(tmpC.set(L.glow[0]), k); glow.intensity += (L.glow[1] - glow.intensity) * k;
    scene.environmentIntensity += (L.env - scene.environmentIntensity) * k;
    renderer.toneMappingExposure += (L.exp - renderer.toneMappingExposure) * k;
    lens.set('uSaturation', lens.uniforms.uSaturation.value + (L.sat - lens.uniforms.uSaturation.value) * k);
    lens.set('uWarm', lens.uniforms.uWarm.value + (L.warm - lens.uniforms.uWarm.value) * k);
    // sim
    stepAnts(dt);
    queen.update(dt, 0);
    attendants.forEach((a, i) => a.update(dt, Math.sin(elapsed * 0.6 + i * 2) > 0.6 ? 0.12 : 0));
    // queen's gaster pulses (egg laying)
    queen.parts.gaster.scale.setScalar(1 + Math.sin(elapsed * 1.4) * 0.015);
    dustMat.uniforms.uTime.value = elapsed;
    composer.render(dt);
    if (captureCb) { const cb = captureCb; captureCb = null; cb(renderer.domElement.toDataURL('image/jpeg', 0.92)); }
    // labels
    if (state.labels) {
      for (const it of labelItems) {
        vP.copy(it.p).project(camera);
        const [u, v] = unbarrel(vP.x * 0.5 + 0.5, vP.y * 0.5 + 0.5);
        const vis = u > 0.03 && u < 0.97 && v > 0.08 && v < 0.92 && ie > 0.9;
        it.el.style.transform = `translate(${u * size.w}px, ${(1 - v) * size.h}px) translate(-50%, -100%)`;
        it.el.style.opacity = vis ? '' : '0';
      }
    }
  }

  window.__formicarium = { capture: () => new Promise((r) => { captureCb = r; }), lens, state, camera, pointer, scene, soil, swarm, ants, setPointer: (x, y) => { pointer.x = pointer.sx = x; pointer.y = pointer.sy = y; pointer.inside = true; }, skipIntro: () => { state.intro = 1; camera.position.set(0, Y0 + H / 2 - 0.3, camBase.z); lookAt.set(0, Y0 + H / 2 - 0.3, 0); } };

  return {
    start() { if (running) return; running = true; last = performance.now(); renderer.setAnimationLoop(frame); },
    stop() { running = false; renderer.setAnimationLoop(null); },
    dispose() {
      this.stop(); ro.disconnect();
      stage.removeEventListener('pointermove', onMove); stage.removeEventListener('pointerleave', onLeave); stage.removeEventListener('click', onClick);
      scene.traverse((o) => { o.geometry?.dispose?.(); if (o.material) [].concat(o.material).forEach((m) => m.dispose()); });
      composer.dispose?.(); rt.dispose(); pmrem.dispose(); renderer.dispose(); renderer.domElement.remove(); ui.remove(); labelsEl.remove();
    },
  };
}
