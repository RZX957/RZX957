// ─────────────────────────────────────────────────────────────────────────────
//  antKit.js — helpers shared by the Anatomy and Life-cycle chapters
//    patchAntMaterials(ant)  → per-ant uniforms: dissolve, x-ray, pale (callow)
//    buildWings(ant)         → correct, back-folded alate wings (replaces model's)
//    createComposer(...)     → HDR composer: Render → Bloom → Lens → Output
//    textures: soil, silk fibre, soft dot sprite
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { LensPass } from '../lib/lensPass.js';

// ── material patching ───────────────────────────────────────────────────────
const NOISE_GLSL = /* glsl */`
  float kh(vec3 p){ p = fract(p*0.3183099 + 0.1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
  float kn(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.0-2.0*f);
    return mix(mix(mix(kh(i),kh(i+vec3(1,0,0)),f.x), mix(kh(i+vec3(0,1,0)),kh(i+vec3(1,1,0)),f.x),f.y),
               mix(mix(kh(i+vec3(0,0,1)),kh(i+vec3(1,0,1)),f.x), mix(kh(i+vec3(0,1,1)),kh(i+vec3(1,1,1)),f.x),f.y), f.z); }
  float kfbm(vec3 p){ return 0.55*kn(p) + 0.3*kn(p*2.1) + 0.15*kn(p*4.3); }
`;

/**
 * Patch every mesh material of an ant so it supports:
 *  uDissolve (0 solid … 1 gone, glowing amber edge), uXray (fresnel ghost shell),
 *  uPale (0 normal … 1 callow/pupa cream).  Returns the shared uniforms object.
 */
export function patchAntMaterials(ant, { paleColor = 0xf2e4cc, edgeColor = 0xffa040, hairScale = 0.55, hairOpacity = 0.32 } = {}) {
  const U = {
    uDissolve: { value: 0 },
    uXray: { value: 0 },
    uPale: { value: 0 },
    uPaleColor: { value: new THREE.Color(paleColor) },
    uEdgeColor: { value: new THREE.Color(edgeColor).multiplyScalar(6) },
    uXrayColor: { value: new THREE.Color(0x9cc8ff) },
  };
  const seen = new Set();
  ant.group.traverse((o) => {
    if (!o.isMesh || seen.has(o.material)) return;
    const m = o.material; seen.add(m);
    m.userData.baseTransparent = m.transparent;
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vKPos;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvKPos = (modelMatrix * vec4(transformed, 1.0)).xyz - (modelMatrix * vec4(0.0,0.0,0.0,1.0)).xyz + position*0.3;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec3 vKPos; uniform float uDissolve, uXray, uPale; uniform vec3 uPaleColor, uEdgeColor, uXrayColor;
          ${NOISE_GLSL}`)
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
          float kN = kfbm(vKPos * 42.0);
          float kT = uDissolve * 1.08 - 0.04;
          if (kN < kT) discard;`)
        .replace('#include <map_fragment>', `#include <map_fragment>
          diffuseColor.rgb = mix(diffuseColor.rgb, uPaleColor, uPale);`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          float kEdge = (uDissolve > 0.001) ? 1.0 - smoothstep(0.0, 0.05, kN - kT) : 0.0;
          totalEmissiveRadiance += uEdgeColor * kEdge;`)
        .replace('#include <opaque_fragment>', `#include <opaque_fragment>
          if (uXray > 0.001) {
            float fr = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 2.2);
            gl_FragColor.rgb = mix(gl_FragColor.rgb, uXrayColor * (0.08 + fr * 1.6), uXray);
            gl_FragColor.a = mix(gl_FragColor.a, 0.03 + fr * 0.55, uXray);
          }`);
    };
    m.customProgramCacheKey = () => 'antKit-v1';
    m.needsUpdate = true;
  });
  ant.kit = U;
  // hair line materials: scale opacity by dissolve/xray
  const hairs = [];
  ant.group.traverse((o) => { if (o.isLineSegments) hairs.push(o); });
  // upstream setae are long & bright for macro work: shorten to 55% and tone them down
  hairs.forEach((h) => {
    const p = h.geometry.attributes.position;
    for (let i = 0; i < p.count; i += 2) {
      p.setXYZ(i + 1, p.getX(i) + (p.getX(i + 1) - p.getX(i)) * hairScale, p.getY(i) + (p.getY(i + 1) - p.getY(i)) * hairScale, p.getZ(i) + (p.getZ(i + 1) - p.getZ(i)) * hairScale);
    }
    p.needsUpdate = true;
    h.material.color.set(0xb89068);
  });
  const baseOpacity = hairOpacity;
  ant.setXray = (on) => {
    seen.forEach((m) => {
      const want = on || m.userData.baseTransparent;
      if (m.transparent !== want) { m.transparent = want; m.needsUpdate = true; }
      m.depthWrite = !on && !m.userData.baseTransparent;
    });
  };
  ant.syncHairs = () => { hairs.forEach((h) => { h.material.opacity = baseOpacity * (1 - U.uDissolve.value) * (1 - U.uXray.value) * (1 - U.uPale.value * 0.6); h.visible = h.material.opacity > 0.01; }); };
  ant.allMaterials = seen;
  return U;
}

// ── wings ───────────────────────────────────────────────────────────────────
let _wingTex = null;
function wingTexture() {
  if (_wingTex) return _wingTex;
  const W = 1024, H = 384, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  // wing outline (base at x=0, tip at x=W). Leading edge (costa) along the top.
  const outline = new Path2D();
  outline.moveTo(0, H * 0.42);
  outline.bezierCurveTo(W * 0.25, H * 0.08, W * 0.75, H * 0.02, W * 0.97, H * 0.32);
  outline.bezierCurveTo(W * 1.01, H * 0.5, W * 0.9, H * 0.78, W * 0.6, H * 0.86);
  outline.bezierCurveTo(W * 0.35, H * 0.92, W * 0.1, H * 0.75, 0, H * 0.58);
  outline.closePath();
  const grd = g.createLinearGradient(0, 0, W, 0);
  grd.addColorStop(0, 'rgba(120,96,70,0.45)'); grd.addColorStop(0.3, 'rgba(200,185,165,0.14)'); grd.addColorStop(1, 'rgba(225,215,200,0.07)');
  g.fillStyle = grd; g.fill(outline);
  g.save(); g.clip(outline);
  // microtrichia speckle
  for (let i = 0; i < 9000; i++) { g.fillStyle = `rgba(90,70,50,${Math.random() * 0.12})`; g.fillRect(Math.random() * W, Math.random() * H, 1.2, 1.2); }
  g.strokeStyle = 'rgba(70,46,26,0.95)'; g.lineCap = 'round'; g.lineJoin = 'round';
  const vein = (pts, w) => { g.lineWidth = w; g.beginPath(); g.moveTo(pts[0][0] * W, pts[0][1] * H); for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0] * W, pts[i][1] * H); g.stroke(); };
  vein([[0, .44], [.2, .22], [.42, .14], [.56, .14]], 9);          // costa + subcosta
  vein([[0, .5], [.25, .4], [.42, .36], [.62, .4], [.9, .44]], 5); // radius
  vein([[0, .54], [.3, .58], [.5, .6], [.7, .66]], 4.5);           // media
  vein([[0, .57], [.22, .7], [.4, .76]], 4);                       // cubitus
  vein([[.42, .14], [.42, .36], [.5, .6]], 3.5);
  vein([[.56, .14], [.62, .4], [.7, .66]], 3);
  vein([[.3, .58], [.25, .4]], 3);
  vein([[.62, .4], [.78, .3]], 2.5);
  g.restore();
  // pterostigma
  g.fillStyle = 'rgba(64,38,18,0.95)'; g.beginPath(); g.ellipse(W * .5, H * .15, W * .06, H * .045, -0.05, 0, Math.PI * 2); g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; _wingTex = t;
  return t;
}

/** Hide the model's wings and attach correctly-oriented, back-folded wings to parts.body. */
export function buildWings(ant, casteName) {
  ant.parts.wings.forEach((w) => { w.visible = false; });
  if (!['queen', 'male'].includes(casteName)) return [];
  const T = casteName === 'queen' ? 1.55 : 1.35;
  const meso = ant.parts.mesosoma; meso.geometry.computeBoundingBox();
  const bb = meso.geometry.boundingBox;
  const topY = meso.position.y + bb.max.y * 0.92;
  const mat = new THREE.MeshPhysicalMaterial({
    map: wingTexture(), transparent: true, side: THREE.DoubleSide, roughness: 0.15, metalness: 0,
    iridescence: 1, iridescenceIOR: 1.33, iridescenceThicknessMinimum: 250, iridescenceThicknessMaximum: 650,
    depthWrite: false, alphaTest: 0.01, clearcoat: 0.6, envMapIntensity: 1.4,
  });
  const out = [];
  const defs = [
    { z: bb.max.z * 0.72, len: 0.68 * T, w: 0.2 * T, splay: 0.1, lift: 0.035, y: 0.006 }, // forewing
    { z: bb.max.z * 0.5, len: 0.5 * T, w: 0.15 * T, splay: 0.16, lift: 0.02, y: -0.004 }, // hindwing
  ];
  for (const s of [-1, 1]) for (const d of defs) {
    const geo = new THREE.PlaneGeometry(d.len, d.w, 8, 2); geo.translate(d.len / 2, 0, 0);
    // gentle camber
    const p = geo.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(Math.PI * p.getX(i) / d.len) * 0.012 * T);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, mat); mesh.renderOrder = 3;
    mesh.rotation.x = -Math.PI / 2; mesh.scale.y = -s;  // lie flat, costa outward
    const yaw = new THREE.Group(); yaw.rotation.y = Math.PI / 2 - s * d.splay; yaw.add(mesh);
    const lift = new THREE.Group(); lift.rotation.x = d.lift; lift.add(yaw);
    lift.position.set(s * 0.03 * T, topY + d.y, d.z);
    ant.parts.body.add(lift);
    out.push(lift);
  }
  ant.kitWings = out;
  return out;
}

// ── composer ────────────────────────────────────────────────────────────────
export function createComposer(renderer, scene, camera, { lens = {}, bloom = {} } = {}) {
  const size = renderer.getSize(new THREE.Vector2());
  const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  // firefly clamp: razor-sharp HDR speculars otherwise bloom across the whole frame
  const clampPass = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, uMax: { value: 3.0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: 'uniform sampler2D tDiffuse; uniform float uMax; varying vec2 vUv; void main(){ vec4 c = texture2D(tDiffuse, vUv); c.rgb = clamp(c.rgb, 0.0, uMax); if (any(isnan(c.rgb))) c.rgb = vec3(0.0); gl_FragColor = c; }',
  });
  composer.addPass(clampPass);
  const bloomPass = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), bloom.strength ?? 0.35, bloom.radius ?? 0.6, bloom.threshold ?? 0.9);
  composer.addPass(bloomPass);
  const lensPass = new LensPass(lens);
  composer.addPass(lensPass);
  composer.addPass(new OutputPass());
  return {
    composer, bloomPass, lensPass,
    setSize(w, h, pr) {
      composer.setPixelRatio(pr); composer.setSize(w, h);
      lensPass.setSize(w * pr, h * pr);
    },
    render(dt) { lensPass.tick(dt); composer.render(dt); },
    dispose() { composer.dispose?.(); rt.dispose(); },
  };
}

/** Standard renderer + resize plumbing for a stage. */
export function createStageRenderer(stageEl, ctx) {
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', alpha: false });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const pr = Math.min(window.devicePixelRatio || 1, ctx?.quality === 'low' ? 1.25 : 2);
  renderer.setPixelRatio(pr);
  renderer.setSize(Math.max(1, stageEl.clientWidth), Math.max(1, stageEl.clientHeight), false);
  // let vertical swipes scroll the page on touch devices (style.css sets touch-action:none on stage canvases)
  renderer.domElement.style.touchAction = 'pan-y';
  stageEl.appendChild(renderer.domElement);
  return { renderer, pr };
}

// ── textures ────────────────────────────────────────────────────────────────
function rng(seed) { let a = seed | 0; return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

let _dot = null;
export function softDotTexture() {
  if (_dot) return _dot;
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.35, 'rgba(255,255,255,0.45)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
  _dot = new THREE.CanvasTexture(c); return _dot;
}

/** Silk fibre texture: thousands of fine crossing strands (albedo) + matching bump. */
export function silkTextures(size = 512) {
  const r = rng(7);
  const mk = (alb) => { const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d'); g.fillStyle = alb ? '#d9c39a' : '#606060'; g.fillRect(0, 0, size, size); return [c, g]; };
  const [ca, ga] = mk(true), [cb, gb] = mk(false);
  for (let i = 0; i < 2600; i++) {
    const x = r() * size, y = r() * size, a = (r() - 0.5) * 1.2 + (r() < 0.5 ? 0 : Math.PI / 2) * 0.35, l = 20 + r() * 120;
    const x2 = x + Math.cos(a) * l, y2 = y + Math.sin(a) * l * 0.6;
    const cx = (x + x2) / 2 + (r() - 0.5) * 30, cy = (y + y2) / 2 + (r() - 0.5) * 30;
    const v = 200 + r() * 55;
    for (const [g, col] of [[ga, `rgba(${v},${v - 18},${v - 60},${0.25 + r() * 0.4})`], [gb, `rgba(255,255,255,${0.2 + r() * 0.35})`]]) {
      g.strokeStyle = col; g.lineWidth = 0.6 + r() * 1.1;
      for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) {
        g.beginPath(); g.moveTo(x + ox, y + oy); g.quadraticCurveTo(cx + ox, cy + oy, x2 + ox, y2 + oy); g.stroke();
      }
    }
  }
  const map = new THREE.CanvasTexture(ca); map.colorSpace = THREE.SRGBColorSpace; map.wrapS = map.wrapT = THREE.RepeatWrapping; map.anisotropy = 8;
  const bump = new THREE.CanvasTexture(cb); bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  return { map, bump };
}

/** Soil albedo + bump: crumbs, grit and organic flecks. */
export function soilTextures(size = 1024, seed = 3) {
  const r = rng(seed);
  const ca = document.createElement('canvas'), cb = document.createElement('canvas');
  ca.width = ca.height = cb.width = cb.height = size;
  const ga = ca.getContext('2d'), gb = cb.getContext('2d');
  ga.fillStyle = '#3a2618'; ga.fillRect(0, 0, size, size);
  gb.fillStyle = '#404040'; gb.fillRect(0, 0, size, size);
  const blob = (g, x, y, rad, col) => { for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) { g.fillStyle = col; g.beginPath(); g.ellipse(x + ox, y + oy, rad, rad * (0.6 + r() * 0.5), r() * 3, 0, Math.PI * 2); g.fill(); } };
  // large tonal patches
  for (let i = 0; i < 260; i++) { const x = r() * size, y = r() * size, rad = 20 + r() * 80; const l = 30 + r() * 30; blob(ga, x, y, rad, `rgba(${l + 20},${l},${l - 12},0.18)`); }
  // crumbs
  for (let i = 0; i < 7000; i++) {
    const x = r() * size, y = r() * size, rad = 0.8 + Math.pow(r(), 4) * 7;
    const l = 30 + r() * 38, warm = r();
    blob(ga, x, y, rad, `rgba(${l + 14 + warm * 10},${l + 4},${l - 6},${0.25 + r() * 0.45})`);
    blob(gb, x, y, rad, `rgba(255,255,255,${0.25 + r() * 0.5})`);
    if (rad > 3) blob(gb, x + rad * 0.3, y + rad * 0.3, rad * 0.6, 'rgba(0,0,0,0.25)');
  }
  // quartz grains (glints)
  for (let i = 0; i < 160; i++) { const x = r() * size, y = r() * size, rad = 0.6 + r() * 1.4; blob(ga, x, y, rad, `rgba(${150 + r() * 40},${135 + r() * 30},${115 + r() * 30},0.55)`); blob(gb, x, y, rad, 'rgba(255,255,255,0.7)'); }
  // rootlets
  ga.strokeStyle = 'rgba(120,80,50,0.35)';
  for (let i = 0; i < 40; i++) { ga.lineWidth = 0.8 + r() * 1.5; ga.beginPath(); let x = r() * size, y = r() * size; ga.moveTo(x, y); for (let k = 0; k < 8; k++) { x += (r() - 0.5) * 60; y += (r() - 0.5) * 60; ga.lineTo(x, y); } ga.stroke(); }
  const map = new THREE.CanvasTexture(ca); map.colorSpace = THREE.SRGBColorSpace; map.wrapS = map.wrapT = THREE.RepeatWrapping; map.anisotropy = 8;
  const bump = new THREE.CanvasTexture(cb); bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  return { map, bump };
}

/** Irregular crumb geometry (displaced icosahedron). */
export function crumbGeometry(seed = 1, detail = 1) {
  const r = rng(seed);
  const g = new THREE.IcosahedronGeometry(1, detail);
  const p = g.attributes.position; const map = new Map();
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    if (!map.has(key)) map.set(key, 0.7 + r() * 0.45);
    const k = map.get(key); p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.75, p.getZ(i) * k);
  }
  g.computeVertexNormals();
  return g;
}

export const easeInOut = (t) => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
export const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Dark photo-studio environment: black room with warm softboxes and a cool strip.
 *  Gives clean clearcoat highlights without washing dark materials out. */
export function studioEnvironment(renderer, { key = 0xffe0bc, rim = 0xffb070, fill = 0x9ab8ff, intensity = 1 } = {}) {
  const env = new THREE.Scene();
  env.background = new THREE.Color(0x050403);
  const box = (w, h, color, pos, look, k) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k * intensity), side: THREE.DoubleSide }));
    m.position.set(...pos); m.lookAt(...look); env.add(m);
  };
  box(4, 3, key, [-4, 6, 3], [0, 0, 0], 6);       // key softbox
  box(1.2, 6, rim, [3, 3, -5], [0, 0, 0], 5);     // rim strip
  box(5, 1.5, fill, [-6, 1, -3], [0, 0, 0], 1.2); // cool fill
  box(8, 8, 0x2a1a10, [0, -6, 0], [0, 0, 0], 0.5);// warm bounce floor
  const pm = new THREE.PMREMGenerator(renderer);
  const tex = pm.fromScene(env, 0.02).texture;
  pm.dispose();
  return tex;
}

/** Minimal clock (THREE.Clock is deprecated). */
export class Ticker {
  constructor() { this.last = 0; this.elapsedTime = 0; this.running = false; }
  start() { this.running = true; this.last = performance.now(); }
  stop() { this.running = false; }
  getDelta() { const n = performance.now(); const d = this.running ? (n - this.last) / 1000 : 0; this.last = n; this.elapsedTime += d; return d; }
}
