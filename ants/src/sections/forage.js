// ─────────────────────────────────────────────────────────────────────────────
//  forage.js — "Roads made of scent"
//
//  A tilt-shift miniature of a forest floor with a live ant-colony-optimisation
//  simulation: two pheromone fields (to-food / to-home) on a 256² grid,
//  ~1000 GPU-animated ants, food you can drop, walls you can draw, rain that
//  washes the scent away, and a "scent vision" overlay.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LensPass } from '../lib/lensPass.js';
import { PALETTES } from '../lib/antModel.js';
import './forage.css';

// ── world constants ─────────────────────────────────────────────────────────
const S = 12;              // simulated square (world units), centred on origin
const N = 256;             // pheromone grid resolution
const CELL = S / N;
const ANT_SCALE = 0.27;    // ant model (≈1 unit long) → world
const NEST = new THREE.Vector2(-3.4, 0.6);
const NEST_R = 0.32;
const GROUND = 34;

function rng(seed) { let a = seed | 0; return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

function heightAt(x, z) {
  const dx = x - NEST.x, dz = z - NEST.y, r2 = dx * dx + dz * dz;
  let h = 0.42 * Math.exp(-r2 / 1.5);
  h -= 0.26 * Math.exp(-r2 / 0.05);
  h += 0.03 * Math.sin(x * 0.9 + 1.3) * Math.sin(z * 0.7) + 0.018 * Math.sin(x * 2.3) * Math.cos(z * 1.9);
  // terrain rises gently outside the arena (diorama rim)
  const e = Math.max(Math.abs(x), Math.abs(z)) - S / 2;
  if (e > 0) h += 0.08 * e * e * 0.25;
  return h;
}

// ── shared GLSL ─────────────────────────────────────────────────────────────
const NOISE_GLSL = /* glsl */`
  float fhash(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
  float fnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
    return mix(mix(fhash(i), fhash(i+vec2(1,0)), f.x), mix(fhash(i+vec2(0,1)), fhash(i+vec2(1,1)), f.x), f.y); }
  float ffbm(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++){ s += a*fnoise(p); p = mat2(1.6,1.2,-1.2,1.6)*p; a *= 0.5; } return s; }
`;

// ── LOD ant for the swarm (~1.6k verts instead of ~40k) ─────────────────────
function buildSwarmAntGeometry(palette = 'formica') {
  const pal = typeof palette === 'object' ? palette : (PALETTES[palette] || PALETTES.formica);
  const geos = [];
  const push = (g, leg, pivot, color) => {
    g = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    const n = g.attributes.position.count;
    g.setAttribute('aLeg', new THREE.BufferAttribute(new Float32Array(n).fill(leg), 1));
    const pv = new Float32Array(n * 3), cc = new Float32Array(n * 3), c = new THREE.Color(color);
    for (let i = 0; i < n; i++) { pv.set([pivot.x, pivot.y, pivot.z], i * 3); cc.set([c.r, c.g, c.b], i * 3); }
    g.setAttribute('aPivot', new THREE.BufferAttribute(pv, 3));
    g.setAttribute('color', new THREE.BufferAttribute(cc, 3));
    geos.push(g);
  };
  const ell = (rx, ry, rz, x, y, z, rotX = 0, ws = 12, hs = 9) => { const g = new THREE.SphereGeometry(1, ws, hs); g.scale(rx, ry, rz); g.rotateX(rotX); g.translate(x, y, z); return g; };
  const O = new THREE.Vector3();
  // gaster: egg with tergite banding via 2 tones
  const gas = ell(0.115, 0.1, 0.18, 0, 0.18, -0.3, -0.2, 14, 10);
  push(gas, 0, O, pal.gaster);
  push(ell(0.03, 0.05, 0.022, 0, 0.18, -0.07), 0, O, pal.body);            // petiole node
  push(ell(0.058, 0.06, 0.15, 0, 0.16, 0.12), 0, O, pal.body);              // mesosoma
  push(ell(0.062, 0.07, 0.07, 0, 0.185, 0.22), 0, O, pal.body);             // pronotum hump
  push(ell(0.085, 0.064, 0.092, 0, 0.17, 0.37, 0.3, 14, 10), 0, O, pal.body); // head
  push(ell(0.022, 0.026, 0.03, 0.072, 0.19, 0.38, 0, 6, 5), 0, O, 0x070504); // eyes
  push(ell(0.022, 0.026, 0.03, -0.072, 0.19, 0.38, 0, 6, 5), 0, O, 0x070504);
  // mandibles
  for (const s of [-1, 1]) { const m = new THREE.ConeGeometry(0.018, 0.09, 5); m.rotateX(Math.PI / 2); m.rotateY(-s * 0.35); m.translate(s * 0.03, 0.13, 0.47); push(m, 0, O, new THREE.Color(pal.leg).multiplyScalar(0.6).getHex()); }
  // limb segment between two points
  const seg = (a, b, r0, r1) => {
    const len = a.distanceTo(b); const g = new THREE.CylinderGeometry(r1, r0, len, 5, 1, true);
    g.translate(0, len / 2, 0);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    g.applyQuaternion(q); g.translate(a.x, a.y, a.z); return g;
  };
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  // legs: hip → knee → ankle → foot. Order L0,L1,L2,R0,R1,R2 (matches shader)
  const legs = [
    { hz: 0.22, knee: [0.2, 0.27, 0.32], ankle: [0.34, 0.08, 0.44], foot: [0.44, 0, 0.56] },
    { hz: 0.14, knee: [0.24, 0.27, 0.16], ankle: [0.42, 0.08, 0.13], foot: [0.55, 0, 0.1] },
    { hz: 0.07, knee: [0.24, 0.28, -0.08], ankle: [0.4, 0.08, -0.3], foot: [0.5, 0, -0.46] },
  ];
  let li = 0;
  for (const side of [-1, 1]) for (const L of legs) {
    const hip = V(side * 0.04, 0.12, L.hz);
    const knee = V(side * L.knee[0], L.knee[1], L.knee[2]);
    const ank = V(side * L.ankle[0], L.ankle[1], L.ankle[2]);
    const ft = V(side * L.foot[0], L.foot[1], L.foot[2]);
    const g = mergeGeometries([seg(hip, knee, 0.016, 0.012), seg(knee, ank, 0.011, 0.008), seg(ank, ft, 0.007, 0.005)].map((x) => x.toNonIndexed()));
    push(g, 1 + li, hip, pal.leg); li++;
  }
  // antennae: scape + funiculus (elbowed), with a club
  for (const side of [-1, 1]) {
    const sock = V(side * 0.03, 0.2, 0.44), elbow = V(side * 0.13, 0.31, 0.53), tip = V(side * 0.2, 0.2, 0.75);
    const club = ell(0.014, 0.014, 0.035, tip.x, tip.y, tip.z, 0, 6, 5);
    const g = mergeGeometries([seg(sock, elbow, 0.009, 0.008), seg(elbow, tip, 0.007, 0.009)].map((x) => x.toNonIndexed()).concat(club.toNonIndexed()));
    push(g, side < 0 ? 7 : 8, sock, pal.leg);
  }
  return mergeGeometries(geos, false);
}

const SWARM_GLSL = /* glsl */`
  attribute float aLeg; attribute vec3 aPivot; attribute vec2 aGait; uniform float uTime;
  vec3 antRotY(vec3 p, float a){ float c = cos(a), s = sin(a); return vec3(c*p.x + s*p.z, p.y, -s*p.x + c*p.z); }
  vec3 antRotX(vec3 p, float a){ float c = cos(a), s = sin(a); return vec3(p.x, c*p.y - s*p.z, s*p.y + c*p.z); }
  vec3 antAnim(vec3 p, inout vec3 n){
    float mv = aGait.y;
    if (aLeg > 0.5 && aLeg < 6.5) {
      float li = aLeg - 1.0; float side = li < 2.5 ? -1.0 : 1.0; float idx = mod(li, 3.0);
      float grp = mod(idx + (side < 0.0 ? 0.0 : 1.0), 2.0);       // tripod groups
      float ph = (aGait.x + grp * 0.5) * 6.2831853;
      vec3 q = p - aPivot;
      float a = -side * sin(ph) * 0.34 * mv;                       // foot forward when sin>0
      q = antRotY(q, a); n = antRotY(n, a);
      q.y += max(0.0, cos(ph)) * 0.07 * mv * smoothstep(0.05, 0.4, length(q.xz));
      return q + aPivot;
    }
    if (aLeg > 6.5) {
      float s = aLeg > 7.5 ? 1.0 : -1.0;
      vec3 q = p - aPivot;
      q = antRotX(q, sin(uTime * 4.0 + aGait.x * 31.0 + s * 1.7) * 0.22);
      q = antRotY(q, sin(uTime * 2.3 + aGait.x * 17.0 + s) * 0.18);
      return q + aPivot;
    }
    return p + vec3(0.0, sin(aGait.x * 25.13) * 0.006 * mv, 0.0);
  }
`;

function makeSwarm(count, palette) {
  const geo = buildSwarmAntGeometry(palette);
  const gait = new Float32Array(count * 2);
  const gaitAttr = new THREE.InstancedBufferAttribute(gait, 2); gaitAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aGait', gaitAttr);
  const uniforms = { uTime: { value: 0 } };
  const mat = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.42, clearcoat: 0.7, clearcoatRoughness: 0.22, envMapIntensity: 0.9 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uniforms.uTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + SWARM_GLSL)
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n vec3 _aN = objectNormal; vec3 _aP = antAnim(position, _aN); objectNormal = _aN;')
      .replace('#include <begin_vertex>', 'vec3 transformed = _aP;');
  };
  mat.customProgramCacheKey = () => 'forageSwarm';
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  depth.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uniforms.uTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + SWARM_GLSL)
      .replace('#include <begin_vertex>', 'vec3 _dn = vec3(0.0, 1.0, 0.0); vec3 transformed = antAnim(position, _dn);');
  };
  depth.customProgramCacheKey = () => 'forageSwarmDepth';
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.customDepthMaterial = depth;
  mesh.castShadow = true; mesh.frustumCulled = false;
  return { mesh, gait, gaitAttr, uniforms, vertsPerAnt: geo.attributes.position.count, dispose() { geo.dispose(); mat.dispose(); depth.dispose(); } };
}

// ── procedural rocks / textures ─────────────────────────────────────────────
function rockGeometry(seed, detail = 2) {
  const r = rng(seed);
  const g = new THREE.IcosahedronGeometry(1, detail);
  const p = g.attributes.position; const v = new THREE.Vector3();
  const f = [r() * 3 + 1, r() * 3 + 1, r() * 3 + 1], ph = [r() * 6, r() * 6, r() * 6];
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const d = 1 + 0.18 * Math.sin(v.x * f[0] + ph[0]) * Math.sin(v.y * f[1] + ph[1]) + 0.12 * Math.sin(v.z * f[2] * 2 + ph[2]) + 0.05 * Math.sin((v.x + v.z) * 9 + ph[0]);
    v.multiplyScalar(d); v.y *= 0.62; if (v.y < -0.25) v.y = -0.25 + (v.y + 0.25) * 0.2;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

function leafTexture(kind) {
  const W = 256, H = 512, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  const cols = [['#7a3a14', '#b8641f', '#d99a3a'], ['#5d4a1e', '#8c7530', '#b59a4a'], ['#3e2a18', '#6b4426', '#8a5a32'], ['#6a5a1a', '#a08a2a', '#c8b048']][kind % 4];
  const grd = g.createLinearGradient(0, 0, W, H); grd.addColorStop(0, cols[0]); grd.addColorStop(0.5, cols[1]); grd.addColorStop(1, cols[2]);
  g.fillStyle = grd;
  g.beginPath(); g.moveTo(W / 2, H * 0.02);
  g.bezierCurveTo(W * 1.02, H * 0.25, W * 0.95, H * 0.7, W / 2, H * 0.92);
  g.bezierCurveTo(W * 0.05, H * 0.7, -W * 0.02, H * 0.25, W / 2, H * 0.02); g.fill();
  // blotches / decay
  for (let i = 0; i < 70; i++) { g.fillStyle = `rgba(${30 + Math.random() * 40},${15 + Math.random() * 20},5,${Math.random() * 0.25})`; g.beginPath(); g.arc(W * (0.2 + Math.random() * 0.6), H * (0.1 + Math.random() * 0.8), 3 + Math.random() * 16, 0, 7); g.fill(); }
  g.globalCompositeOperation = 'source-atop';
  g.strokeStyle = 'rgba(40,20,8,0.55)'; g.lineWidth = 4; g.beginPath(); g.moveTo(W / 2, H * 0.02); g.lineTo(W / 2, H); g.stroke();
  g.lineWidth = 1.6;
  for (let i = 1; i < 9; i++) { const y = H * (0.08 + i * 0.09); for (const s of [-1, 1]) { g.beginPath(); g.moveTo(W / 2, y); g.quadraticCurveTo(W / 2 + s * W * 0.22, y - H * 0.03, W / 2 + s * W * 0.44, y - H * 0.08); g.stroke(); } }
  g.globalCompositeOperation = 'source-over';
  // petiole
  g.strokeStyle = cols[0]; g.lineWidth = 6; g.beginPath(); g.moveTo(W / 2, H * 0.9); g.lineTo(W / 2, H); g.stroke();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

// ── the chapter ─────────────────────────────────────────────────────────────
export default async function mount(stage, ctx = {}) {
  const low = ctx.quality === 'low';
  const MAX_ANTS = low ? 700 : 1500;
  let antTarget = low ? 420 : 900;

  // ── renderer / scene ──
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, low ? 1 : 2));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  stage.appendChild(renderer.domElement);
  stage.classList.add('scene-forage');

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x2a1d12);
  scene.fog = new THREE.FogExp2(0x3a2a1c, 0.018);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.35;

  const camera = new THREE.PerspectiveCamera(30, 1, 0.5, 120);
  const camTarget = new THREE.Vector3(0.2, 0, -0.1);
  const cam = { dist: 13.2, el: 0.76, az: -0.1, tDist: 13.2, px: 0, py: 0, sx: 0, sy: 0 };

  // lights: low golden-hour key + sky fill
  const sun = new THREE.DirectionalLight(0xffd6a0, 3.4);
  sun.position.set(-9, 11, 6.5); sun.target.position.set(0, 0, 0);
  sun.castShadow = true; sun.shadow.mapSize.set(low ? 1024 : 2048, low ? 1024 : 2048);
  Object.assign(sun.shadow.camera, { left: -10, right: 10, top: 10, bottom: -10, near: 1, far: 40 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02; sun.shadow.radius = 4;
  scene.add(sun, sun.target);
  scene.add(new THREE.HemisphereLight(0xbfd2ff, 0x3a2614, 0.75));

  // ── pheromone texture + ground ──
  const texData = new Uint8Array(N * N * 4);
  const pherTex = new THREE.DataTexture(texData, N, N, THREE.RGBAFormat);
  pherTex.magFilter = THREE.LinearFilter; pherTex.minFilter = THREE.LinearFilter; pherTex.needsUpdate = true;
  const gU = { uPher: { value: pherTex }, uScent: { value: 0 }, uTime: { value: 0 }, uWet: { value: 0 }, uNest: { value: NEST.clone() }, uS: { value: S } };

  const groundGeo = new THREE.PlaneGeometry(GROUND, GROUND, low ? 220 : 400, low ? 220 : 400);
  groundGeo.rotateX(-Math.PI / 2);
  { const p = groundGeo.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, heightAt(p.getX(i), p.getZ(i))); groundGeo.computeVertexNormals(); }
  const groundMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0 });
  groundMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, gU);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n varying vec3 vWPos;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWPos; uniform sampler2D uPher; uniform float uScent, uTime, uWet, uS; uniform vec2 uNest;
        ${NOISE_GLSL}
        vec3 soilColor(vec2 wp, out float hh){
          float big = ffbm(wp * 0.32);
          float mid = ffbm(wp * 1.9 + 7.0);
          float fine = fnoise(wp * 26.0);
          // round, jittered specks (sand grains / organic bits) instead of square cells
          vec2 gp = wp * 55.0; vec2 gi = floor(gp); vec2 gf = fract(gp) - 0.5 - (vec2(fhash(gi + 1.7), fhash(gi + 9.2)) - 0.5) * 0.5;
          float grain = fhash(gi) > 0.9 ? smoothstep(0.32, 0.12, length(gf)) : 0.0;
          vec2 dp = wp * 38.0; vec2 di = floor(dp); vec2 df = fract(dp) - 0.5 - (vec2(fhash(di + 4.1), fhash(di + 2.3)) - 0.5) * 0.5;
          float bit = fhash(di + 3.1) > 0.95 ? smoothstep(0.3, 0.1, length(df * vec2(1.0, 1.8))) : 0.0;
          vec3 dark = vec3(0.085, 0.052, 0.032), loam = vec3(0.17, 0.11, 0.068), dry = vec3(0.30, 0.215, 0.14);
          vec3 c = mix(dark, loam, smoothstep(0.28, 0.72, big));
          c = mix(c, dry, smoothstep(0.52, 0.8, mid) * 0.55);
          c *= 0.82 + 0.36 * fine;
          c = mix(c, vec3(0.42, 0.36, 0.27), grain * 0.6);
          c = mix(c, vec3(0.025, 0.016, 0.01), bit * 0.75);
          float rim = smoothstep(4.6, 7.5, max(abs(wp.x), abs(wp.y)));
          float moss = rim * smoothstep(0.42, 0.68, ffbm(wp * 0.7 + 3.0));
          c = mix(c, vec3(0.06, 0.085, 0.025) * (0.7 + 0.6 * fnoise(wp * 18.0)), moss * 0.85);
          float r = length(wp - uNest);
          float mound = 1.0 - smoothstep(0.5, 1.9, r);
          vec3 exc = vec3(0.30, 0.205, 0.13) * (0.7 + 0.5 * fnoise(wp * 38.0));
          c = mix(c, exc, mound * 0.85);
          float hole = 1.0 - smoothstep(0.14, 0.36, r);
          c = mix(c, vec3(0.006, 0.004, 0.003), hole);
          hh = big * 0.5 + mid * 0.22 + fine * 0.035 + grain * 0.035 - bit * 0.02 + mound * fnoise(wp * 30.0) * 0.1 - moss * fnoise(wp*60.0)*0.04;
          return c;
        }
        vec3 bumpN(vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float fd){
          vec3 vSigmaX = dFdx(surf_pos), vSigmaY = dFdy(surf_pos);
          vec3 R1 = cross(vSigmaY, surf_norm), R2 = cross(surf_norm, vSigmaX);
          float fDet = dot(vSigmaX, R1) * fd;
          vec3 vGrad = sign(fDet) * (dHdxy.x * R1 + dHdxy.y * R2);
          return normalize(abs(fDet) * surf_norm - vGrad);
        }`)
      .replace('#include <map_fragment>', `
        float hh; vec3 soil = soilColor(vWPos.xz, hh);
        vec2 suv = (vWPos.xz + uS * 0.5) / uS;
        float inSim = step(0.0, suv.x) * step(suv.x, 1.0) * step(0.0, suv.y) * step(suv.y, 1.0);
        vec4 ph = texture2D(uPher, clamp(suv, 0.0, 1.0)) * inSim;
        float trail = clamp(ph.r + ph.g * 0.6, 0.0, 1.0);
        soil *= 1.0 - 0.16 * trail * (1.0 - uScent);               // trodden paths darken
        soil *= mix(1.0, 0.55, uWet);                               // rain-soaked
        soil *= mix(1.0, 0.24, uScent);                             // scent vision dims the world
        diffuseColor.rgb = soil;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix(roughnessFactor, 0.32, uWet * 0.9);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n normal = bumpN(-vViewPosition, normal, vec2(dFdx(hh), dFdy(hh)) * 0.7, faceDirection);')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        {
          float flow = 0.75 + 0.25 * sin(uTime * 3.0 + (vWPos.x + vWPos.z) * 6.0);
          vec3 amber = vec3(1.0, 0.48, 0.08), teal = vec3(0.1, 0.75, 0.95);
          totalEmissiveRadiance += uScent * (amber * pow(ph.r, 1.6) * 1.5 * flow + teal * pow(ph.g, 2.2) * 0.32 * (1.0 - ph.r));
          totalEmissiveRadiance += uScent * vec3(0.6, 0.6, 0.65) * ph.b * 0.12;
        }`);
  };
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.receiveShadow = true;
  scene.add(ground);

  // ── obstacle grid ──
  const staticObs = new Uint8Array(N * N);
  const wallObs = new Uint8Array(N * N);
  const obs = new Uint8Array(N * N);
  const toCell = (x) => Math.floor((x + S / 2) / CELL);
  const stampObs = (arr, x, z, r) => {
    const cx = toCell(x), cz = toCell(z), rc = Math.ceil(r / CELL);
    for (let j = -rc; j <= rc; j++) for (let i = -rc; i <= rc; i++) {
      const gx = cx + i, gz = cz + j; if (gx < 0 || gz < 0 || gx >= N || gz >= N) continue;
      if ((i * i + j * j) * CELL * CELL <= r * r) arr[gz * N + gx] = 1;
    }
  };
  const rebuildObs = () => { for (let i = 0; i < N * N; i++) obs[i] = staticObs[i] | wallObs[i]; };
  const nearNest = (x, z, r) => Math.hypot(x - NEST.x, z - NEST.y) < r;

  // ── set dressing ──
  const R = rng(7);
  const rockGeos = [rockGeometry(11), rockGeometry(23), rockGeometry(37)];
  const rockMat = new THREE.MeshStandardMaterial({ roughness: 0.86, metalness: 0.0, color: 0xffffff });
  const pebbleSpecs = [];
  for (let i = 0; i < (low ? 220 : 380); i++) {
    const big = R() < 0.14;
    const s = big ? 0.14 + R() * 0.22 : 0.025 + Math.pow(R(), 2) * 0.1;
    let x, z, tries = 0;
    do { x = (R() - 0.5) * (S + 8); z = (R() - 0.5) * (S + 6); tries++; } while (tries < 20 && (nearNest(x, z, 1.9) || (big && Math.abs(x) < 5.5 && Math.abs(z) < 5.5 && R() < 0.5)));
    pebbleSpecs.push({ x, z, s, g: i % 3, rot: R() * 6.28, tilt: (R() - 0.5) * 0.5, c: R() });
  }
  const pebbleMeshes = rockGeos.map((g) => { const m = new THREE.InstancedMesh(g, rockMat, pebbleSpecs.length); m.count = 0; m.castShadow = true; m.receiveShadow = true; scene.add(m); return m; });
  {
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), col = new THREE.Color();
    for (const p of pebbleSpecs) {
      const mesh = pebbleMeshes[p.g]; const i = mesh.count++;
      e.set(p.tilt, p.rot, p.tilt * 0.5); q.setFromEuler(e);
      m4.compose(new THREE.Vector3(p.x, heightAt(p.x, p.z) + p.s * 0.28, p.z), q, new THREE.Vector3(p.s * (0.8 + p.c * 0.5), p.s, p.s * (1.1 - p.c * 0.3)));
      mesh.setMatrixAt(i, m4);
      const tone = [0x8a7f72, 0x6e6257, 0xa59684, 0x5b5048, 0x9a8a70][Math.floor(p.c * 5)];
      mesh.setColorAt(i, col.setHex(tone).multiplyScalar(0.42 + p.c * 0.25));
      if (p.s > 0.09) stampObs(staticObs, p.x, p.z, p.s * 0.95);
    }
    pebbleMeshes.forEach((m) => { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; });
  }

  // fine grit (sand grains, husks)
  {
    const n = low ? 1500 : 4000;
    const grit = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ roughness: 0.9 }), n);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), col = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const x = (R() - 0.5) * (S + 6), z = (R() - 0.5) * (S + 5), s = 0.008 + R() * 0.022;
      q.setFromEuler(new THREE.Euler(R() * 6, R() * 6, R() * 6));
      m4.compose(new THREE.Vector3(x, heightAt(x, z) + s * 0.3, z), q, new THREE.Vector3(s, s * 0.7, s * 1.3));
      grit.setMatrixAt(i, m4); grit.setColorAt(i, col.setHSL(0.07 + R() * 0.04, 0.25 + R() * 0.3, 0.12 + R() * 0.3));
    }
    grit.receiveShadow = true; scene.add(grit);
  }

  // excavated soil pellets on the mound
  {
    const n = low ? 400 : 900;
    const pel = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ roughness: 0.95 }), n);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), col = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const a = R() * Math.PI * 2, r = 0.34 + Math.pow(R(), 1.6) * 1.5;
      const x = NEST.x + Math.cos(a) * r, z = NEST.y + Math.sin(a) * r, s = 0.022 + R() * 0.03;
      q.setFromEuler(new THREE.Euler(R() * 6, R() * 6, R() * 6));
      m4.compose(new THREE.Vector3(x, heightAt(x, z) + s * 0.4, z), q, new THREE.Vector3(s, s * 0.8, s));
      pel.setMatrixAt(i, m4); pel.setColorAt(i, col.setHSL(0.075, 0.4, 0.16 + R() * 0.14));
    }
    pel.castShadow = true; pel.receiveShadow = true; scene.add(pel);
  }

  // twigs (obstacles the colony must route around)
  const barkMat = new THREE.MeshStandardMaterial({ color: 0x4a3322, roughness: 0.92 });
  const twigDefs = [
    [[-0.9, -2.2], [-0.4, -0.7], [0.1, 0.7], 0.075],
    [[2.6, 3.9], [4.0, 4.4], [5.6, 4.0], 0.06],
    [[-5.4, -3.6], [-3.6, -3.3], [-2.0, -4.2], 0.05],
    [[5.2, -4.8], [6.4, -3.2], [7.4, -2.6], 0.08],
  ];
  for (const [a, b, c, r] of twigDefs) {
    const pts = [a, b, c].map(([x, z]) => new THREE.Vector3(x, 0, z));
    const curve = new THREE.CatmullRomCurve3(pts);
    const sp = curve.getSpacedPoints(40);
    sp.forEach((p) => { p.y = heightAt(p.x, p.z) + r * 0.85; });
    const curve2 = new THREE.CatmullRomCurve3(sp);
    const tg = new THREE.TubeGeometry(curve2, 60, r, 9, false);
    // knobbly bark
    const pp = tg.attributes.position, nn = tg.attributes.normal;
    for (let i = 0; i < pp.count; i++) { const k = 1 + 0.12 * Math.sin(pp.getX(i) * 31 + pp.getZ(i) * 17) * Math.sin(pp.getY(i) * 70); pp.setXYZ(i, pp.getX(i) + nn.getX(i) * r * (k - 1), pp.getY(i) + nn.getY(i) * r * (k - 1), pp.getZ(i) + nn.getZ(i) * r * (k - 1)); }
    tg.computeVertexNormals();
    const tw = new THREE.Mesh(tg, barkMat); tw.castShadow = true; tw.receiveShadow = true; scene.add(tw);
    // end caps (cut wood)
    for (const t of [0, 1]) {
      const cap = new THREE.Mesh(new THREE.CircleGeometry(r * 0.98, 12), new THREE.MeshStandardMaterial({ color: 0x9a7a52, roughness: 0.9 }));
      const p = curve2.getPointAt(t), d = curve2.getTangentAt(t).multiplyScalar(t ? 1 : -1);
      cap.position.copy(p); cap.lookAt(p.clone().add(d)); scene.add(cap);
    }
    sp.forEach((p) => stampObs(staticObs, p.x, p.z, r + 0.05));
  }

  // fallen leaves (mostly around the rim)
  const leafTexs = [0, 1, 2, 3].map(leafTexture);
  const leafSpots = [[-6.4, 3.2, 1.4], [6.6, 2.0, 1.1], [-2.0, 5.6, 1.2], [3.8, -5.8, 1.3], [-6.8, -1.8, 1.0], [7.2, 5.6, 1.5], [-7.5, 5.8, 1.6], [1.4, 6.6, 1.0], [-4.6, -6.0, 1.3], [8.2, -1.0, 1.2], [1.2, -2.2, 0.75]];
  leafSpots.forEach(([x, z, s], i) => {
    const g = new THREE.PlaneGeometry(0.5 * s, 1.0 * s, 10, 16); g.rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    for (let k = 0; k < p.count; k++) { const lx = p.getX(k) / (0.25 * s), lz = p.getZ(k) / (0.5 * s); p.setY(k, (lx * lx) * 0.06 * s + Math.sin(lz * 2.2 + i) * 0.03 * s + 0.012); }
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: leafTexs[i % 4], alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.75 }));
    m.position.set(x, heightAt(x, z), z); m.rotation.y = i * 1.7;
    m.castShadow = true; m.receiveShadow = true; scene.add(m);
    if (Math.abs(x) < S / 2 && Math.abs(z) < S / 2) {
      const dir = new THREE.Vector2(Math.sin(m.rotation.y), Math.cos(m.rotation.y));
      for (let t = -0.45; t <= 0.45; t += 0.05) stampObs(staticObs, x + dir.x * t * s, z + dir.y * t * s, 0.2 * s * Math.cos(t * 2.8));
    }
  });

  // grass tufts at the rim
  const grassU = { uTime: { value: 0 } };
  {
    const blade = new THREE.PlaneGeometry(1, 1, 1, 4); blade.translate(0, 0.5, 0);
    { const p = blade.attributes.position; for (let i = 0; i < p.count; i++) { const t = p.getY(i); p.setX(i, p.getX(i) * (1 - t * 0.92)); p.setZ(i, t * t * 0.25); } blade.computeVertexNormals(); }
    const n = low ? 2500 : 6500;
    const gm = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.7 });
    gm.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = grassU.uTime;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n uniform float uTime; varying float vT;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vT = position.y;
          #ifdef USE_INSTANCING
            vec3 ip = instanceMatrix[3].xyz;
            float sway = sin(uTime * 1.6 + ip.x * 1.3 + ip.z * 0.7) * 0.5 + sin(uTime * 3.1 + ip.z * 2.0) * 0.2;
            transformed.x += sway * 0.14 * position.y * position.y;
          #endif`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n varying float vT;')
        .replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= mix(0.25, 1.25, vT);');
    };
    const grass = new THREE.InstancedMesh(blade, gm, n);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), col = new THREE.Color();
    let i = 0;
    while (i < n) {
      // clump centres around the rim band, a few inside near edges
      let cx, cz;
      do { cx = (R() - 0.5) * 26; cz = (R() - 0.5) * 22; } while (Math.max(Math.abs(cx) / 1.0, Math.abs(cz) / 0.9) < 5.6);
      const k = 30 + Math.floor(R() * 60);
      for (let j = 0; j < k && i < n; j++, i++) {
        const a = R() * 6.28, rr = Math.pow(R(), 0.7) * 0.5;
        const x = cx + Math.cos(a) * rr, z = cz + Math.sin(a) * rr;
        const h = 0.35 + R() * 0.9 * (1 - rr);
        q.setFromEuler(new THREE.Euler((R() - 0.5) * 0.5 + Math.cos(a) * 0.3, R() * 6.28, (R() - 0.5) * 0.5 + Math.sin(a) * 0.3));
        m4.compose(new THREE.Vector3(x, heightAt(x, z) - 0.02, z), q, new THREE.Vector3(0.035 + R() * 0.03, h, 1));
        grass.setMatrixAt(i, m4);
        grass.setColorAt(i, col.setHSL(0.17 + R() * 0.08, 0.45 + R() * 0.25, 0.22 + R() * 0.18));
      }
    }
    grass.castShadow = true; grass.receiveShadow = true; scene.add(grass);
  }
  rebuildObs();

  // ── food ──
  const seedGeo = new THREE.SphereGeometry(1, 10, 7); seedGeo.scale(0.034, 0.027, 0.048);
  const sugarGeo = new THREE.BoxGeometry(0.05, 0.045, 0.05);
  const seedMat = new THREE.MeshPhysicalMaterial({ roughness: 0.35, clearcoat: 0.6, color: 0xffffff });
  const sugarMat = new THREE.MeshPhysicalMaterial({ roughness: 0.15, transmission: 0.35, thickness: 0.05, color: 0xffffff, clearcoat: 1 });
  const MAX_PILES = 14, PIECES = 80;
  const seedMesh = new THREE.InstancedMesh(seedGeo, seedMat, MAX_PILES * PIECES);
  const sugarMesh = new THREE.InstancedMesh(sugarGeo, sugarMat, MAX_PILES * PIECES);
  [seedMesh, sugarMesh].forEach((m) => { m.count = 0; m.castShadow = true; m.receiveShadow = true; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(m); });
  const piles = [];
  const PILE_MAX = 240;
  function addPile(x, z, kind = R() < 0.6 ? 'seed' : 'sugar') {
    if (piles.length >= MAX_PILES) piles.shift();
    const pieces = [];
    for (let i = 0; i < PIECES; i++) {
      const rr = 0.3 * Math.sqrt(R()), a = R() * 6.28;
      const y = (1 - rr / 0.3) * 0.13 + R() * 0.03;
      pieces.push({ x: Math.cos(a) * rr, z: Math.sin(a) * rr, y, rx: R() * 6, ry: R() * 6, rz: R() * 6, c: R() });
    }
    pieces.sort((a, b) => a.y - b.y);
    piles.push({ x, z, kind, amount: PILE_MAX, pieces, pulse: 1 });
    rebuildFood();
  }
  function rebuildFood() {
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), col = new THREE.Color(), one = new THREE.Vector3(1, 1, 1);
    seedMesh.count = 0; sugarMesh.count = 0;
    for (const p of piles) {
      const mesh = p.kind === 'seed' ? seedMesh : sugarMesh;
      const k = Math.ceil(PIECES * p.amount / PILE_MAX);
      const h0 = heightAt(p.x, p.z);
      for (let i = 0; i < k; i++) {
        const s = p.pieces[i];
        e.set(s.rx, s.ry, s.rz); q.setFromEuler(e);
        m4.compose(new THREE.Vector3(p.x + s.x, h0 + s.y + 0.02, p.z + s.z), q, one);
        const id = mesh.count++;
        mesh.setMatrixAt(id, m4);
        if (p.kind === 'seed') mesh.setColorAt(id, col.setHSL(0.1 + s.c * 0.04, 0.7, 0.42 + s.c * 0.18));
        else mesh.setColorAt(id, col.setHSL(0.1, 0.1, 0.85 + s.c * 0.12));
      }
    }
    [seedMesh, sugarMesh].forEach((m) => { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; });
  }

  // ── walls drawn by the visitor ──
  const MAX_STONES = 2400;
  const stoneMesh = new THREE.InstancedMesh(rockGeos[1], rockMat, MAX_STONES);
  stoneMesh.count = 0; stoneMesh.castShadow = true; stoneMesh.receiveShadow = true; scene.add(stoneMesh);
  const stones = [];
  const STONE_R = 0.12;
  function writeStone(i, s) {
    const m4 = new THREE.Matrix4().compose(new THREE.Vector3(s.x, heightAt(s.x, s.z) + s.r * 0.35 + (s.y || 0), s.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(s.t, s.a, 0)), new THREE.Vector3(s.r * 1.15, s.r * 1.05, s.r));
    stoneMesh.setMatrixAt(i, m4);
    stoneMesh.setColorAt(i, new THREE.Color().setHSL(0.07 + s.c * 0.03, 0.18 + s.c * 0.12, 0.1 + s.c * 0.12));
  }
  function addStone(x, z) {
    if (stones.length >= MAX_STONES || Math.abs(x) > S / 2 - 0.1 || Math.abs(z) > S / 2 - 0.1 || nearNest(x, z, 0.75)) return;
    const s = { x: x + (R() - 0.5) * 0.07, z: z + (R() - 0.5) * 0.07, r: STONE_R * (0.6 + R() * 0.7), a: R() * 6.28, t: (R() - 0.5) * 0.5, c: R() };
    stones.push(s); writeStone(stoneMesh.count++, s);
    if (R() < 0.35 && stones.length < MAX_STONES) { // a smaller stone resting on top
      const t = { x: s.x + (R() - 0.5) * 0.06, z: s.z + (R() - 0.5) * 0.06, r: s.r * 0.6, a: R() * 6.28, t: (R() - 0.5) * 0.8, c: R(), y: s.r * 0.55 };
      stones.push(t); writeStone(stoneMesh.count++, t);
    }
    stoneMesh.instanceMatrix.needsUpdate = true; stoneMesh.instanceColor.needsUpdate = true;
    stampObs(wallObs, x, z, s.r * 1.1); stampObs(obs, x, z, s.r * 1.1);
    const cx = toCell(x), cz = toCell(z), rc = 4;
    for (let j = -rc; j <= rc; j++) for (let i = -rc; i <= rc; i++) { const id = (cz + j) * N + cx + i; if (id >= 0 && id < N * N && obs[id]) { fFood[id] = 0; fHome[id] = 0; } }
  }
  function eraseAt(x, z, r = 0.38) {
    let changed = false;
    for (let i = stones.length - 1; i >= 0; i--) if (Math.hypot(stones[i].x - x, stones[i].z - z) < r) { stones.splice(i, 1); changed = true; }
    if (changed) {
      wallObs.fill(0); stoneMesh.count = 0;
      stones.forEach((s) => { writeStone(stoneMesh.count++, s); stampObs(wallObs, s.x, s.z, s.r * 1.1); });
      stoneMesh.instanceMatrix.needsUpdate = true; if (stoneMesh.instanceColor) stoneMesh.instanceColor.needsUpdate = true;
      rebuildObs();
    }
    const before = piles.length;
    for (let i = piles.length - 1; i >= 0; i--) if (Math.hypot(piles[i].x - x, piles[i].z - z) < r + 0.2) piles.splice(i, 1);
    if (piles.length !== before) rebuildFood();
    // wipe scent locally
    const cx = toCell(x), cz = toCell(z), rc = Math.ceil(r / CELL);
    for (let j = -rc; j <= rc; j++) for (let i = -rc; i <= rc; i++) { const gx = cx + i, gz = cz + j; if (gx < 0 || gz < 0 || gx >= N || gz >= N) continue; if (i * i + j * j <= rc * rc) { fFood[gz * N + gx] = 0; fHome[gz * N + gx] = 0; } }
  }

  // ── simulation state ──
  const fFood = new Float32Array(N * N), fHome = new Float32Array(N * N), fTmp = new Float32Array(N * N);
  const ax = new Float32Array(MAX_ANTS), az = new Float32Array(MAX_ANTS), aa = new Float32Array(MAX_ANTS);
  const carry = new Uint8Array(MAX_ANTS), state = new Uint8Array(MAX_ANTS); // state 0 = in nest, 1 = out
  const timer = new Float32Array(MAX_ANTS), wait = new Float32Array(MAX_ANTS), spd = new Float32Array(MAX_ANTS), phase = new Float32Array(MAX_ANTS), moving = new Float32Array(MAX_ANTS);
  const P = { halfLife: 14, simSpeed: 1, scent: 0 };
  const stats = { collected: 0, carrying: 0, strength: 0 };
  let released = 0, releaseAcc = 0, rain = 0, wet = 0, simTime = 0;

  function resetAnts() {
    for (let i = 0; i < MAX_ANTS; i++) {
      ax[i] = NEST.x; az[i] = NEST.y; aa[i] = R() * 6.28; carry[i] = 0; state[i] = 0; timer[i] = 0;
      wait[i] = R() * 2; spd[i] = 0.78 + R() * 0.26; phase[i] = R(); moving[i] = 0;
    }
    released = 0;
  }
  resetAnts();

  const sample = (f, x, z) => {
    const gx = toCell(x), gz = toCell(z);
    if (gx < 1 || gz < 1 || gx >= N - 1 || gz >= N - 1) return -1;
    const id = gz * N + gx; if (obs[id]) return -1;
    return f[id];
  };
  const angDiff = (a, b) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };

  const SD = 0.3, SA = 0.6, DT = 1 / 60;
  function step() {
    simTime += DT;
    const evap = 1 - Math.pow(0.5, DT / P.halfLife);
    // release ants from the nest
    releaseAcc += DT * 55;
    let carrying = 0;
    for (let i = 0; i < antTarget; i++) {
      if (state[i] === 0) {
        wait[i] -= DT;
        if (wait[i] <= 0 && releaseAcc >= 1) {
          releaseAcc -= 1; state[i] = 1; const a = R() * 6.28; aa[i] = a;
          ax[i] = NEST.x + Math.cos(a) * NEST_R * 0.6; az[i] = NEST.y + Math.sin(a) * NEST_R * 0.6; timer[i] = 0; carry[i] = 0;
        }
        moving[i] = 0; continue;
      }
      const c = carry[i];
      const f = c ? fHome : fFood;
      let a = aa[i];
      const x = ax[i], z = az[i];
      const L = sample(f, x + Math.cos(a + SA) * SD, z + Math.sin(a + SA) * SD);
      const C = sample(f, x + Math.cos(a) * SD, z + Math.sin(a) * SD);
      const Rr = sample(f, x + Math.cos(a - SA) * SD, z + Math.sin(a - SA) * SD);
      const best = Math.max(L, C, Rr);
      if (best > 0.02) {
        if (C >= L && C >= Rr) { /* keep heading */ }
        else if (L > Rr) a += 0.22 + R() * 0.12;
        else a -= 0.22 + R() * 0.12;
        a += (R() - 0.5) * 0.12;
      } else {
        a += (R() - 0.5) * (c ? 0.25 : 0.42); // correlated random walk
        if (!c) { const dn = Math.hypot(x - NEST.x, z - NEST.y); if (dn < 3.5) a += angDiff(a, Math.atan2(z - NEST.y, x - NEST.x)) * 0.025; }
        if (L < 0) a -= 0.4; if (Rr < 0) a += 0.4;
      }
      if (c) {
        // path integration: a gentle pull home, strong near the nest
        const dn = Math.hypot(NEST.x - x, NEST.y - z);
        const toN = Math.atan2(NEST.y - z, NEST.x - x);
        a += angDiff(a, toN) * (dn < 1.4 ? 0.3 : 0.035);
        if (dn < NEST_R) {
          carry[i] = 0; stats.collected++; state[i] = 0; wait[i] = 0.6 + R() * 1.6; timer[i] = 0;
          moving[i] = 0; continue;
        }
      } else {
        // smell food directly when close
        for (let k = 0; k < piles.length; k++) {
          const p = piles[k]; if (p.amount <= 0) continue;
          const d = Math.hypot(p.x - x, p.z - z);
          if (d < 1.5) { a += angDiff(a, Math.atan2(p.z - z, p.x - x)) * (d < 0.8 ? 0.3 : 0.08); }
          if (d < 0.34) {
            carry[i] = 1; p.amount--; p.dirty = true; a += Math.PI; timer[i] = 0; break;
          }
        }
        if (timer[i] > 70) { // give up, head home
          a += angDiff(a, Math.atan2(NEST.y - z, NEST.x - x)) * 0.05;
        }
      }
      // move
      const v = spd[i] * (c ? 0.92 : 1);
      const nx = x + Math.cos(a) * v * DT, nz = z + Math.sin(a) * v * DT;
      const gx = toCell(nx), gz = toCell(nz);
      if (gx < 1 || gz < 1 || gx >= N - 1 || gz >= N - 1 || obs[gz * N + gx]) {
        a += Math.PI * (0.5 + R()) * (R() < 0.5 ? 1 : -1);
        moving[i] = 0.3;
      } else {
        ax[i] = nx; az[i] = nz; moving[i] = 1;
        const id = gz * N + gx;
        const dep = 0.9 * Math.exp(-timer[i] / 30);
        if (c) fFood[id] = Math.min(6, fFood[id] + dep); else fHome[id] = Math.min(6, fHome[id] + dep * 0.6);
      }
      aa[i] = a; timer[i] += DT;
      if (c) carrying++;
      phase[i] = (phase[i] + DT * Math.min(spd[i] / ANT_SCALE / 0.17, 9.5) * moving[i]) % 1;
    }
    // ants above the target count return home and stay
    for (let i = antTarget; i < MAX_ANTS; i++) { state[i] = 0; }
    stats.carrying = carrying;
    // evaporate + diffuse (every other step)
    const diffuse = (Math.round(simTime / DT) & 1) === 0;
    for (const f of [fFood, fHome]) {
      if (diffuse) {
        const D = 0.18;
        for (let zz = 1; zz < N - 1; zz++) {
          const row = zz * N;
          for (let xx = 1; xx < N - 1; xx++) {
            const id = row + xx;
            fTmp[id] = obs[id] ? 0 : (f[id] * (1 - D) + D * 0.25 * (f[id - 1] + f[id + 1] + f[id - N] + f[id + N])) * (1 - evap * 2);
          }
        }
        f.set(fTmp);
      }
      if (rain > 0) for (let k = 0; k < N * N; k++) f[k] *= 0.93;
    }
    // pile depletion
    for (let k = piles.length - 1; k >= 0; k--) if (piles[k].amount <= 0) { piles.splice(k, 1); rebuildFood(); }
  }

  function uploadField() {
    let sum = 0;
    for (let k = 0, j = 0; k < N * N; k++, j += 4) {
      const a = fFood[k], b = fHome[k];
      sum += a;
      texData[j] = 255 * (1 - Math.exp(-a * 0.55));
      texData[j + 1] = 255 * (1 - Math.exp(-b * 0.22));
      texData[j + 2] = obs[k] * 255;
      texData[j + 3] = 255;
    }
    stats.strength = sum;
    pherTex.needsUpdate = true;
  }

  // ── swarm + carried crumbs ──
  const swarm = makeSwarm(MAX_ANTS, { body: 0x7a2c12, gaster: 0x1c0d07, leg: 0x6a3016, band: 0xa8652e });
  scene.add(swarm.mesh);
  const crumbs = new THREE.InstancedMesh(seedGeo, seedMat, MAX_ANTS);
  crumbs.instanceMatrix.setUsage(THREE.DynamicDrawUsage); crumbs.castShadow = true;
  { const col = new THREE.Color(); for (let i = 0; i < MAX_ANTS; i++) crumbs.setColorAt(i, col.setHSL(0.1 + R() * 0.03, 0.7, 0.5)); }
  scene.add(crumbs);

  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _p = new THREE.Vector3(), _s = new THREE.Vector3(), ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
  function writeAnts() {
    for (let i = 0; i < MAX_ANTS; i++) {
      if (i >= antTarget || state[i] === 0) { swarm.mesh.setMatrixAt(i, ZERO); crumbs.setMatrixAt(i, ZERO); continue; }
      const x = ax[i], z = az[i], a = aa[i];
      const fx = Math.cos(a), fz = Math.sin(a);
      const h = heightAt(x, z), hf = heightAt(x + fx * 0.1, z + fz * 0.1), hb = heightAt(x - fx * 0.1, z - fz * 0.1);
      _e.set(-Math.atan2(hf - hb, 0.2), Math.PI / 2 - a, 0);
      _q.setFromEuler(_e);
      _p.set(x, h, z); _s.setScalar(ANT_SCALE * (0.92 + (i % 7) * 0.025));
      _m.compose(_p, _q, _s); swarm.mesh.setMatrixAt(i, _m);
      swarm.gait[i * 2] = phase[i]; swarm.gait[i * 2 + 1] += (moving[i] - swarm.gait[i * 2 + 1]) * 0.2;
      if (carry[i]) {
        _p.set(x + fx * 0.105, h + 0.035, z + fz * 0.105); _s.setScalar(1.05);
        _m.compose(_p, _q, _s); crumbs.setMatrixAt(i, _m);
      } else crumbs.setMatrixAt(i, ZERO);
    }
    swarm.mesh.instanceMatrix.needsUpdate = true; swarm.gaitAttr.needsUpdate = true;
    crumbs.instanceMatrix.needsUpdate = true;
  }

  // ── rain ──
  const RAIN_N = low ? 700 : 1600;
  const rainPos = new Float32Array(RAIN_N * 6);
  const rainGeo = new THREE.BufferGeometry(); rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  const rainMat = new THREE.LineBasicMaterial({ color: 0xcfe0ff, transparent: true, opacity: 0, depthWrite: false });
  const rainLines = new THREE.LineSegments(rainGeo, rainMat); rainLines.frustumCulled = false; scene.add(rainLines);
  const rainV = new Float32Array(RAIN_N);
  for (let i = 0; i < RAIN_N; i++) { rainV[i] = 9 + R() * 5; const x = (R() - 0.5) * 18, y = R() * 9, z = (R() - 0.5) * 16; rainPos.set([x, y, z, x - 0.04, y + 0.35, z + 0.02], i * 6); }
  function updateRain(dt) {
    rainMat.opacity += ((rain > 0 ? 0.55 : 0) - rainMat.opacity) * Math.min(1, dt * 6);
    rainLines.visible = rainMat.opacity > 0.01;
    if (!rainLines.visible) return;
    for (let i = 0; i < RAIN_N; i++) {
      const o = i * 6; let y = rainPos[o + 1] - rainV[i] * dt;
      if (y < heightAt(rainPos[o], rainPos[o + 2])) y += 9;
      rainPos[o + 1] = y; rainPos[o + 4] = y + 0.35;
    }
    rainGeo.attributes.position.needsUpdate = true;
  }

  // ── post-processing ──
  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType }));
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.32, 0.55, 0.92);
  if (!low) composer.addPass(bloom);
  const lens = new LensPass({ uFisheye: 0.16, uZoom: 1.25, uCA: 0.45, uFocusY: 0.46, uFocusWidth: 0.075, uFocusFalloff: 0.28, uMaxBlur: low ? 12 : 20, uGlass: 0.12, uVignette: 0.85, uGrain: 0.035, uSaturation: 1.28, uWarm: 0.05 });
  composer.addPass(lens);
  composer.addPass(new OutputPass());

  // ── UI ──
  const ui = document.createElement('div');
  ui.className = 'forage-ui';
  ui.innerHTML = `
    <div class="hud forage-panel">
      <p class="hud-title"><span>Scent lab</span><span class="forage-live"><i></i>live</span></p>
      <div class="forage-group"><span class="forage-lbl">Tool</span>
        <div class="chips" data-tools>
          <button class="chip active" data-tool="food">🌾 Food</button>
          <button class="chip" data-tool="wall">🪨 Wall</button>
          <button class="chip" data-tool="erase">✕ Erase</button>
        </div>
      </div>
      <div class="forage-group"><span class="forage-lbl">View</span>
        <div class="chips">
          <button class="chip" data-scent>Scent vision</button>
        </div>
      </div>
      <label class="ctrl"><span>Evaporation</span><input type="range" min="0" max="1" step="0.01" value="0.45" data-k="evap"><output></output></label>
      <label class="ctrl"><span>Ants</span><input type="range" min="50" max="${MAX_ANTS}" step="10" value="${antTarget}" data-k="ants"><output></output></label>
      <label class="ctrl"><span>Sim speed</span><input type="range" min="0.25" max="4" step="0.25" value="1" data-k="speed"><output></output></label>
      <label class="ctrl"><span>Focus</span><input type="range" min="0.2" max="0.8" step="0.01" value="0.46" data-k="focus"><output></output></label>
      <div class="forage-btns">
        <button class="btn" data-rain>☔ Rain</button>
        <button class="btn btn--ghost" data-reset>Reset</button>
      </div>
    </div>
    <div class="hud forage-stats">
      <div><b data-s="collected">0</b><span>food delivered</span></div>
      <div><b data-s="carrying">0</b><span>ants carrying</span></div>
      <div><b data-s="strength">0</b><span>trail strength</span><i class="forage-meter"><i data-s="meter"></i></i></div>
    </div>
    <div class="forage-legend" data-legend>
      <span><i style="--c:#ffa040"></i>to-food trail</span><span><i style="--c:#3cc8f0"></i>to-home trail</span>
    </div>
    <p class="tip forage-tip"><span class="kbd">Click</span> drop food · <span class="kbd">Shift</span>+drag build walls · <span class="kbd">Ctrl</span>+scroll zoom</p>
    <div class="forage-rainfx"></div>`;
  stage.appendChild(ui);
  const $ = (s) => ui.querySelector(s);
  let tool = 'food';
  ui.querySelectorAll('[data-tool]').forEach((b) => b.addEventListener('click', () => {
    tool = b.dataset.tool; ui.querySelectorAll('[data-tool]').forEach((x) => x.classList.toggle('active', x === b));
    stage.dataset.tool = tool;
  }));
  stage.dataset.tool = tool;
  const scentBtn = $('[data-scent]');
  scentBtn.addEventListener('click', () => { P.scent = P.scent ? 0 : 1; scentBtn.classList.toggle('active', !!P.scent); ui.classList.toggle('scent-on', !!P.scent); });
  const setSlider = (inp) => {
    const v = parseFloat(inp.value), k = inp.dataset.k, out = inp.parentElement.querySelector('output');
    inp.style.setProperty('--p', `${((v - inp.min) / (inp.max - inp.min)) * 100}%`);
    if (k === 'evap') { P.halfLife = 60 * Math.pow(3 / 60, v); out.textContent = `${P.halfLife.toFixed(0)}s`; }
    if (k === 'ants') { antTarget = v | 0; out.textContent = v; }
    if (k === 'speed') { P.simSpeed = v; out.textContent = `${v}×`; }
    if (k === 'focus') { lens.set('uFocusY', v); out.textContent = v.toFixed(2); }
  };
  ui.querySelectorAll('input[type=range]').forEach((inp) => { setSlider(inp); inp.addEventListener('input', () => setSlider(inp)); });
  const rainFx = $('.forage-rainfx');
  $('[data-rain]').addEventListener('click', () => { rain = 2.4; rainFx.classList.remove('go'); void rainFx.offsetWidth; rainFx.classList.add('go'); });
  $('[data-reset]').addEventListener('click', () => {
    fFood.fill(0); fHome.fill(0); stones.length = 0; stoneMesh.count = 0; wallObs.fill(0); rebuildObs();
    piles.length = 0; seedPiles(); resetAnts(); stats.collected = 0;
  });
  const statEls = { collected: $('[data-s=collected]'), carrying: $('[data-s=carrying]'), strength: $('[data-s=strength]'), meter: $('[data-s=meter]') };

  function seedPiles() {
    addPile(1.9, 2.5, 'seed');
    addPile(1.6, -2.7, 'sugar');
    addPile(3.7, 0.1, 'seed');
  }
  seedPiles();

  // ── pointer ──
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), hit = new THREE.Vector3();
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const cursor = new THREE.Mesh(new THREE.RingGeometry(0.28, 0.32, 40), new THREE.MeshBasicMaterial({ color: 0xffd08a, transparent: true, opacity: 0.0, depthWrite: false }));
  cursor.rotation.x = -Math.PI / 2; scene.add(cursor);
  let down = null, lastStone = null, hover = false;
  const pick = (e) => {
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    return ray.ray.intersectPlane(plane, hit) ? hit : null;
  };
  const el = renderer.domElement;
  const onMove = (e) => {
    const r = el.getBoundingClientRect();
    cam.px = ((e.clientX - r.left) / r.width - 0.5); cam.py = ((e.clientY - r.top) / r.height - 0.5);
    lens.uniforms.uMouse.value.set((e.clientX - r.left) / r.width, 1 - (e.clientY - r.top) / r.height);
    const p = pick(e); hover = !!p;
    if (p) { cursor.position.set(p.x, heightAt(p.x, p.z) + 0.02, p.z); }
    if (!down || !p) return;
    const walling = down.shift || tool === 'wall';
    if (walling) {
      if (!lastStone) { addStone(p.x, p.z); lastStone = p.clone(); }
      const d = lastStone.distanceTo(p);
      const stepLen = 0.13;
      if (d >= stepLen) {
        const n = Math.floor(d / stepLen);
        for (let k = 1; k <= n; k++) { const t = k / n; addStone(lastStone.x + (p.x - lastStone.x) * t, lastStone.z + (p.z - lastStone.z) * t); }
        lastStone.copy(p);
      }
    } else if (tool === 'erase') eraseAt(p.x, p.z);
  };
  const onDown = (e) => {
    if (e.button !== 0) return;
    down = { x: e.clientX, y: e.clientY, shift: e.shiftKey }; lastStone = null;
    el.setPointerCapture?.(e.pointerId);
    onMove(e);
  };
  const onUp = (e) => {
    if (!down) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    const p = pick(e);
    if (p && moved < 6 && !down.shift) {
      if (tool === 'food') {
        if (Math.abs(p.x) < S / 2 - 0.4 && Math.abs(p.z) < S / 2 - 0.4 && !nearNest(p.x, p.z, 1.0)) {
          // clear obstacles under the pile so it stays reachable
          const cx = toCell(p.x), cz = toCell(p.z);
          for (let j = -6; j <= 6; j++) for (let i = -6; i <= 6; i++) { const id = (cz + j) * N + cx + i; if (id >= 0 && id < N * N) obs[id] = 0; }
          addPile(p.x, p.z);
          const v = new THREE.Vector3(p.x, 0, p.z).project(camera);
          lens.uniforms.uRipple?.value.set(v.x * 0.5 + 0.5, v.y * 0.5 + 0.5, lens.uniforms.uTime.value, 0.25);
        }
      } else if (tool === 'erase') eraseAt(p.x, p.z);
    }
    down = null; lastStone = null;
  };
  const onWheel = (e) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    cam.tDist = THREE.MathUtils.clamp(cam.tDist * (1 + e.deltaY * 0.0015), 8.5, 21);
  };
  const onLeave = () => { hover = false; cam.px = 0; cam.py = 0; };
  el.addEventListener('pointermove', onMove);
  el.addEventListener('pointerdown', onDown);
  el.addEventListener('pointerup', onUp);
  el.addEventListener('pointerleave', onLeave);
  el.addEventListener('wheel', onWheel, { passive: false });
  const onKey = (e) => { if (!running) return; if (e.key === 's' && !e.metaKey && !e.ctrlKey && document.activeElement === document.body && stage.matches(':hover')) scentBtn.click(); };
  addEventListener('keydown', onKey);

  // ── sizing ──
  const resize = () => {
    const w = Math.max(1, stage.clientWidth), h = Math.max(1, stage.clientHeight);
    renderer.setSize(w, h, false);
    composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h);
    camera.aspect = w / h;
    const portrait = w / h < 1;
    camera.fov = portrait ? 44 : 30;
    camTarget.set(portrait ? -1.3 : 0.2, 0, portrait ? 0.2 : -0.1);
    cam.az = portrait ? 0.0 : -0.1;
    if (portrait && cam.tDist === 13.2) cam.tDist = cam.dist = 14.5;
    camera.updateProjectionMatrix();
  };
  const ro = new ResizeObserver(resize); ro.observe(stage); resize();

  // ── loop ──
  let lastT = performance.now();
  let running = false, acc = 0, uiT = 0, fieldT = 0;
  function updateCamera(dt) {
    cam.dist += (cam.tDist - cam.dist) * Math.min(1, dt * 5);
    cam.sx += (cam.px - cam.sx) * Math.min(1, dt * 2.5); cam.sy += (cam.py - cam.sy) * Math.min(1, dt * 2.5);
    const az = cam.az + cam.sx * 0.12, el2 = cam.el - cam.sy * 0.06;
    camera.position.set(camTarget.x + Math.sin(az) * Math.cos(el2) * cam.dist, camTarget.y + Math.sin(el2) * cam.dist, camTarget.z + Math.cos(az) * Math.cos(el2) * cam.dist);
    camera.lookAt(camTarget);
  }
  function frame() {
    const now = performance.now(); const dt = Math.min((now - lastT) / 1000, 1 / 20); lastT = now;
    acc += dt * P.simSpeed;
    let n = 0;
    while (acc >= DT && n < 6) { step(); acc -= DT; n++; }
    if (n === 6) acc = 0;
    if (rain > 0) { rain -= dt; wet = Math.min(1, wet + dt * 1.5); } else wet = Math.max(0, wet - dt * 0.18);
    gU.uWet.value = wet; gU.uTime.value += dt; grassU.uTime.value += dt; swarm.uniforms.uTime.value += dt;
    gU.uScent.value += (P.scent - gU.uScent.value) * Math.min(1, dt * 4);
    bloom.strength = 0.3 + gU.uScent.value * 0.25;
    fieldT += dt; if (fieldT > 1 / 30) { uploadField(); fieldT = 0; }
    for (const p of piles) if (p.dirty) { p.dirty = false; rebuildFood(); break; }
    writeAnts();
    updateRain(dt);
    cursor.material.opacity += ((hover ? 0.5 : 0) - cursor.material.opacity) * Math.min(1, dt * 8);
    cursor.scale.setScalar(tool === 'food' ? 1 : tool === 'wall' ? 0.45 : 1.25);
    cursor.material.color.setHex(tool === 'erase' ? 0xff7060 : tool === 'wall' ? 0xc8c0b0 : 0xffd08a);
    updateCamera(dt);
    lens.tick(dt);
    composer.render(dt);
    uiT += dt;
    if (uiT > 0.2) { uiT = 0; updateStatsUI(); }
  }
  function updateStatsUI() {
    statEls.collected.textContent = stats.collected.toLocaleString();
    statEls.carrying.textContent = stats.carrying;
    const s = Math.min(100, Math.round(Math.log10(1 + stats.strength) * 22));
    statEls.strength.textContent = s;
    statEls.meter.style.width = `${s}%`;
  }

  // warm-up so the colony is already busy when the visitor arrives
  // (chunked so mounting never blocks the main thread for long)
  let warm = low ? 600 : 1000, disposed = false;
  const warmChunk = () => {
    if (disposed || warm <= 0) return;
    const n = Math.min(40, warm); for (let k = 0; k < n; k++) step(); warm -= n;
    uploadField(); writeAnts();
    if (warm > 0) setTimeout(warmChunk, 16);
  };
  for (let k = 0; k < 60; k++) step();
  uploadField(); writeAnts();
  setTimeout(warmChunk, 50);

  const api = {
    start() { if (running) return; running = true; lastT = performance.now(); renderer.setAnimationLoop(frame); },
    stop() { running = false; renderer.setAnimationLoop(null); },
    dispose() {
      disposed = true; api.stop(); ro.disconnect(); removeEventListener('keydown', onKey);
      el.removeEventListener('wheel', onWheel);
      scene.traverse((o) => { o.geometry?.dispose?.(); const m = o.material; (Array.isArray(m) ? m : m ? [m] : []).forEach((mm) => { Object.values(mm).forEach((v) => v?.isTexture && v.dispose()); mm.dispose(); }); });
      swarm.dispose(); pherTex.dispose(); composer.dispose?.(); pmrem.dispose(); renderer.dispose();
      ui.remove(); el.remove();
    },
  };
  window.__forage = {
    step(n = 60) { for (let k = 0; k < n; k++) step(); uploadField(); writeAnts(); },
    setScent(v) { P.scent = v; gU.uScent.value = v; scentBtn.classList.toggle('active', !!v); ui.classList.toggle('scent-on', !!v); },
    addPile, addStone, eraseAt, stats, P, swarm, lens, cam, camera,
    debug() { let out = 0, o = 0; for (let i = 0; i < antTarget; i++) out += state[i]; for (let i = 0; i < N * N; i++) o += obs[i]; let fh = 0; for (let i = 0; i < N * N; i++) fh += fHome[i]; return { out, obsCells: o, fh, ant0: [ax[0], az[0], state[0], wait[0]], releaseAcc, antTarget, simTime }; },
    render() { writeAnts(); updateCamera(1); updateRain(0.016); gU.uWet.value = wet; composer.render(0.016); updateStatsUI(); },
    rain(t = 1.2) { rain = 2.4; wet = 1; for (let k = 0; k < 20; k++) updateRain(t / 20); },
  };
  return api;
}
