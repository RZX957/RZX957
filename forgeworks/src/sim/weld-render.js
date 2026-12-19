// FORGEWORKS — welding render helpers: coupon geometry + shader, data textures,
// heat-tint LUTs, arc plasma materials, spatter-ball instancing.
import * as THREE from 'three';
import { BLACKBODY_GLSL } from '../core/blackbody.js';
import { NOISE_GLSL } from '../core/hotmetal.js';
import { HEAT, BEADG } from './weld-sim.js';

// ------------------------------------------------------------------------------------
// Heat-tint (thin-film oxide) colour charts, keyed by the peak temperature a texel
// reached while unshielded. research/01 §2.6: BSSA stainless chart, carbon-steel temper
// colours, AWS D17.1 titanium (silver OK → straw → bronze → violet → blue → grey → white),
// copper rose-gold → rainbow → black oxide. Alpha = film coverage (0 = bright metal).
const TINTS = {
  stainless: [[250, '#d8d4cc', 0], [290, '#E8D9A8', 0.75], [340, '#D9B86A', 0.9], [370, '#C79A3A', 1], [390, '#8E5B2E', 1], [420, '#6E3F4F', 1],
    [450, '#4E2C6E', 1], [540, '#2E4FA8', 1], [600, '#24407A', 1], [700, '#5A5A5E', 1], [900, '#2A2A2A', 1]],
  mild: [[200, '#cfcfcf', 0], [220, '#E8D9A0', 0.6], [240, '#D4B060', 0.85], [255, '#9A6A35', 1], [270, '#6A3F6E', 1], [290, '#2E3F8E', 1],
    [310, '#4F78B0', 1], [340, '#6A6E74', 1], [450, '#5A5C62', 0.9], [600, '#4a4b50', 0.8], [900, '#3a3b40', 0.75]],
  titanium: [[300, '#d0d0d0', 0], [380, '#E8DCA8', 0.7], [430, '#CDA65A', 1], [480, '#A8743A', 1], [530, '#7A4A30', 1], [580, '#6A3F8A', 1],
    [640, '#3A5AB0', 1], [720, '#7FA6D0', 1], [800, '#8A8C90', 1], [950, '#D8D8D6', 1]],
  aluminum: [[300, '#d0d0d0', 0], [450, '#b8babd', 0.35], [620, '#9a9c9f', 0.6]],
  copper: [[150, '#e0a070', 0], [200, '#E0A070', 0.6], [260, '#C06A55', 1], [300, '#8A4E8A', 1], [350, '#5A6AB0', 1], [400, '#7A8A70', 1],
    [500, '#3A2420', 1], [800, '#1E1210', 1]],
};

export function makeTintLUT(metalId) {
  const stops = TINTS[metalId] || TINTS.mild;
  const W = 256, data = new Uint8Array(W * 4);
  const col = stops.map(([, hex]) => new THREE.Color(hex)); // sRGB -> linear by Color
  for (let i = 0; i < W; i++) {
    const T = (i / (W - 1)) * 1000;
    let k = 0;
    while (k < stops.length - 1 && stops[k + 1][0] <= T) k++;
    let c, a;
    if (T <= stops[0][0]) { c = col[0]; a = 0; } else if (k >= stops.length - 1) { c = col[k]; a = stops[k][2]; } else {
      const f = (T - stops[k][0]) / (stops[k + 1][0] - stops[k][0]);
      c = col[k].clone().lerp(col[k + 1], f); a = stops[k][2] + (stops[k + 1][2] - stops[k][2]) * f;
    }
    data[i * 4] = Math.round(Math.sqrt(c.r) * 255); data[i * 4 + 1] = Math.round(Math.sqrt(c.g) * 255);
    data[i * 4 + 2] = Math.round(Math.sqrt(c.b) * 255); data[i * 4 + 3] = Math.round(a * 255);
  }
  const t = new THREE.DataTexture(data, W, 1, THREE.RGBAFormat);
  t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t; // stored as sqrt(linear) for precision; squared in shader
}

export function makeDataTex(w, h) {
  const t = new THREE.DataTexture(new Uint16Array(w * h * 4), w, h, THREE.RGBAFormat, THREE.HalfFloatType);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}

// ------------------------------------------------------------------------------------
/** One geometry for both coupons: displaced top grid (dense near the seam) + sides + bottom. mm units. */
export function buildCouponGeometry(thick, gap) {
  const xs = []; for (let i = 0; i <= 320; i++) xs.push(-80 + i * 0.5);
  const zs = [];
  for (let z = -80; z < -16; z += 4) zs.push(z);
  for (let z = -16; z < 16; z += 0.5) zs.push(z);
  for (let z = 16; z <= 80; z += 4) zs.push(z);
  const pos = [], top = [], nrm = [], idx = [];
  for (const z of zs) for (const x of xs) { pos.push(x, thick, z); nrm.push(0, 1, 0); top.push(1); }
  const W = xs.length;
  for (let j = 0; j < zs.length - 1; j++) for (let i = 0; i < W - 1; i++) {
    const a = j * W + i, b = a + 1, c = a + W, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const quad = (p0, p1, p2, p3, n) => {
    const base = pos.length / 3;
    for (const p of [p0, p1, p2, p3]) { pos.push(...p); nrm.push(...n); top.push(0); }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  const g = gap / 2, t = thick;
  for (const [z0, z1] of [[-80, -g], [g, 80]]) {
    quad([-80, 0, z1], [80, 0, z1], [80, t, z1], [-80, t, z1], [0, 0, 1]);        // +z face
    quad([80, 0, z0], [-80, 0, z0], [-80, t, z0], [80, t, z0], [0, 0, -1]);       // -z face
    quad([80, 0, z1], [80, 0, z0], [80, t, z0], [80, t, z1], [1, 0, 0]);          // +x
    quad([-80, 0, z0], [-80, 0, z1], [-80, t, z1], [-80, t, z0], [-1, 0, 0]);     // -x
    quad([-80, 0, z0], [80, 0, z0], [80, 0, z1], [-80, 0, z1], [0, -1, 0]);       // bottom
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('aTop', new THREE.Float32BufferAttribute(top, 1));
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  geo.boundingSphere.radius += 20;
  return geo;
}

/**
 * Coupon material: MeshPhysical GGX metal + per-texel weld data.
 *  uHeat (160²): r = top-layer T °C, g = unshielded peak T (oxide tint), b = soot(+)/frost(−), a = hole
 *  uBead (640×128): r = bead height mm, g = weld-metal mask, b = pit depth, a = slag mm
 */
export function createCouponMaterial(heatTex, beadTex, tintTex) {
  const mat = new THREE.MeshPhysicalMaterial({ color: 0x888888, metalness: 1, roughness: 0.35, envMapIntensity: 1.0 });
  const u = {
    uHeat: { value: heatTex }, uBead: { value: beadTex }, uTint: { value: tintTex },
    uTs: { value: 1470 }, uTl: { value: 1520 }, uTime: { value: 0 },
    uArc: { value: new THREE.Vector4(0, 0, 0, 2) },          // x, z, dimple depth, radius (mm)
    uArcDir: { value: new THREE.Vector2(1, 0) },
    uMill: { value: 1 }, uGlow: { value: 1 }, uGap: { value: 1.2 }, uThick: { value: 6 },
    uAl: { value: 0 }, uWeldCol: { value: new THREE.Color(0.6, 0.6, 0.6) },
    uSlagHot: { value: 0 }, uFresh: { value: 1 },
  };
  mat.userData.uniforms = u;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute float aTop;
uniform sampler2D uHeat, uBead; uniform float uTs, uTl; uniform vec4 uArc;
varying vec3 vP; varying float vTop;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vP = position; vTop = aTop;
if (aTop > 0.5) {
  vec2 bu = vec2((position.x - ${BEADG.x0.toFixed(1)}) / ${(BEADG.nx * BEADG.dx).toFixed(1)}, (position.z - ${BEADG.z0.toFixed(1)}) / ${(BEADG.nz * BEADG.dx).toFixed(1)});
  float hb = 0.0;
  if (bu.y > 0.0 && bu.y < 1.0) { vec4 b = texture2D(uBead, bu); hb = b.r + b.a; }
  vec4 ht = texture2D(uHeat, vec2((position.x + 80.0) / 160.0, (position.z + 80.0) / 160.0));
  float liq = smoothstep(uTs, uTl + 40.0, ht.r);
  hb += liq * 0.22;                                   // convex liquid meniscus
  vec2 d = position.xz - uArc.xy;
  hb -= uArc.z * exp(-dot(d, d) / (uArc.w * uArc.w)) * (0.3 + 0.7 * liq); // arc-pressure dimple
  transformed.y += hb; vP.y += hb;
}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D uHeat, uBead, uTint;
uniform float uTs, uTl, uTime, uMill, uGlow, uGap, uThick, uAl, uSlagHot, uFresh;
uniform vec4 uArc; uniform vec2 uArcDir; uniform vec3 uWeldCol;
varying vec3 vP; varying float vTop;
${NOISE_GLSL}
${BLACKBODY_GLSL}
float fwBeadH(vec2 uv) { vec4 b = texture2D(uBead, uv); return b.r + b.a; }
`)
      .replace('#include <color_fragment>', `#include <color_fragment>
vec4 fwH = texture2D(uHeat, vec2((vP.x + 80.0) / 160.0, (vP.z + 80.0) / 160.0));
float fwT = fwH.r;
vec2 fwBU = vec2((vP.x - ${BEADG.x0.toFixed(1)}) / ${(BEADG.nx * BEADG.dx).toFixed(1)}, (vP.z - ${BEADG.z0.toFixed(1)}) / ${(BEADG.nz * BEADG.dx).toFixed(1)});
float fwInBand = (vTop > 0.5 && fwBU.y > 0.002 && fwBU.y < 0.998) ? 1.0 : 0.0;
vec4 fwB = fwInBand > 0.5 ? texture2D(uBead, fwBU) : vec4(0.0);
float fwLiq = smoothstep(uTs, uTl, fwT);
if (vTop > 0.5 && fwH.a > 0.5) discard;                                    // burn-through hole
if (vTop > 0.5 && abs(vP.z) < uGap * 0.5 && fwB.g < 0.5 && fwLiq < 0.3) discard; // open root gap
float fwSide = 1.0 - vTop;
// --- surface classes ------------------------------------------------------------
float fwN = fw_noise(vec3(vP.xz * 0.35, 1.0));
float fwMill = uMill * smoothstep(19.0, 23.0, abs(vP.z) + (fwN - 0.5) * 5.0);  // ground band near the seam
fwMill = max(fwMill, uMill * fwSide * 0.9);
float fwWeld = clamp(fwB.g, 0.0, 1.0);
float fwSlag = smoothstep(0.05, 0.25, fwB.a);
vec3 fwBase = diffuseColor.rgb;
// ground band: bright, brushed across the seam
float fwStreak = fw_noise(vec3(vP.x * 0.08, vP.z * 4.0, 3.0));
vec3 fwPlate = fwBase * (0.9 + 0.18 * fwStreak);
// heat-tint film (LUT stores sqrt(linear))
vec4 fwTintS = texture2D(uTint, vec2(clamp(fwH.g / 1000.0, 0.0, 1.0), 0.5));
vec3 fwTintC = fwTintS.rgb * fwTintS.rgb;
// thin-film shimmer: colour shifts slightly with view angle
float fwNV = clamp(dot(normalize(vViewPosition), vec3(0.0, 0.0, 1.0)), 0.0, 1.0);
fwTintC *= 0.85 + 0.3 * fwNV;
fwPlate = mix(fwPlate, fwTintC, fwTintS.a * 0.92);
// weld metal: slightly different grain; MIG silicate islands appear as glassy dark specks
vec3 fwWeldC = mix(fwPlate, mix(fwBase * (0.8 + 0.12 * fw_noise(vec3(vP.xz * 2.0, 3.0))), fwTintC, fwTintS.a * 0.55), fwWeld);
float fwSil = smoothstep(0.80, 0.86, fw_noise(vec3(vP.xz * 1.3, 7.0))) * fwWeld * uFresh;
fwWeldC = mix(fwWeldC, vec3(0.12, 0.09, 0.05), fwSil * 0.8);
vec3 fwMillC = vec3(0.045, 0.048, 0.055) * (0.7 + 0.6 * fw_noise(vec3(vP.xz * 2.2, 5.0)));
vec3 fwC = mix(fwWeldC, fwMillC, fwMill * (1.0 - fwWeld));
// soot (+) / AC cleaning frost (−)
float fwSoot = max(fwH.b, 0.0), fwFrost = max(-fwH.b, 0.0);
fwC = mix(fwC, vec3(0.018, 0.016, 0.014), clamp(fwSoot, 0.0, 1.0) * 0.75 * (1.0 - fwWeld * 0.6));
fwC = mix(fwC, vec3(0.75, 0.76, 0.78), fwFrost * 0.6);
// porosity pits read dark
fwC *= 1.0 - clamp(fwB.b * 2.5, 0.0, 0.85);
// liquid pool
fwC = mix(fwC, fwBase * 1.15, fwLiq);
// slag crust: dark glassy brown-black with fine cracks
float fwCrack = smoothstep(0.47, 0.5, abs(fw_noise(vec3(vP.xz * 0.9, 11.0)) - 0.5) * 2.0 + 0.0);
vec3 fwSlagC = vec3(0.05, 0.042, 0.035) * (0.75 + 0.5 * fw_noise(vec3(vP.xz * 3.0, 2.0)));
fwC = mix(fwC, fwSlagC, fwSlag * (1.0 - fwLiq));
diffuseColor.rgb = fwC;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
float fwR = mix(max(roughnessFactor, 0.3) + 0.18 * fwStreak, 0.62, fwMill * (1.0 - fwWeld));
fwR = mix(fwR, 0.1 + 0.12 * fwN, fwWeld);
fwR = mix(fwR, 0.06, fwSil * 0.7);
fwR = mix(fwR, 0.85, clamp(fwSoot, 0.0, 1.0) * 0.8);
fwR = mix(fwR, 0.7, fwFrost * 0.7);
fwR = mix(fwR, 0.3, fwSlag);
fwR = mix(fwR, 0.05, fwLiq);
roughnessFactor = fwR;`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
float fwM = mix(1.0, 0.45, fwMill * (1.0 - fwWeld));
fwM = mix(fwM, 0.2, clamp(fwSoot, 0.0, 1.0) * 0.8);
fwM = mix(fwM, 0.0, fwSlag * (1.0 - fwLiq));
fwM = mix(fwM, 0.0, fwSil * 0.6);
metalnessFactor = fwM;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
if (vTop > 0.5) {
  vec3 fwNW = vec3(0.0, 1.0, 0.0);
  if (fwInBand > 0.5) {
    const vec2 tx = vec2(${(1 / BEADG.nx).toFixed(6)}, ${(1 / BEADG.nz).toFixed(6)});
    float hx = fwBeadH(fwBU + vec2(tx.x, 0.0)) - fwBeadH(fwBU - vec2(tx.x, 0.0));
    float hz = fwBeadH(fwBU + vec2(0.0, tx.y)) - fwBeadH(fwBU - vec2(0.0, tx.y));
    fwNW = normalize(vec3(-hx / ${(2 * BEADG.dx).toFixed(3)}, 1.0, -hz / ${(2 * BEADG.dx).toFixed(3)}));
  }
  // liquid surface: capillary waves + arc-driven ring waves
  vec2 fwD = vP.xz - uArc.xy; float fwR0 = length(fwD) + 1e-3;
  float fwWave = sin(fwR0 * 3.2 - uTime * 26.0) * exp(-fwR0 * 0.25);
  vec2 fwCap = vec2(fw_noise(vec3(vP.xz * 1.4, uTime * 3.0)), fw_noise(vec3(vP.xz * 1.4 + 9.0, uTime * 3.0))) - 0.5;
  fwNW.xz += (fwCap * 0.5 + (fwD / fwR0) * fwWave * 0.18) * fwLiq;
  // mill-scale micro relief + grinding scratches across the seam
  fwNW.x += (fw_noise(vec3(vP.x * 0.6, vP.z * 9.0, 4.0)) - 0.5) * 0.06 * (1.0 - fwMill) * (1.0 - fwWeld);
  fwNW.xz += (vec2(fw_noise(vec3(vP.xz * 3.0, 8.0)), fw_noise(vec3(vP.xz * 3.0, 12.0))) - 0.5) * 0.12 * fwMill;
  normal = normalize((viewMatrix * vec4(normalize(fwNW), 0.0)).xyz);
}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{
  // blackbody incandescence of the plate + pool; aluminium oxide skin barely glows
  float e = uGlow;
  // floating oxide islands drift outward on the pool (Marangoni, dγ/dT < 0)
  vec2 fwD2 = vP.xz - uArc.xy; float fwr = length(fwD2) + 1e-3;
  float fwIsl = smoothstep(0.62, 0.72, fw_noise(vec3(fwD2 / fwr * 2.5 + vec2(0.0, 0.0), fwr * 0.9 - uTime * 2.2)));
  e *= mix(1.0, 2.6 - 1.3 * fwIsl, fwLiq);
  e *= mix(1.0, 0.75 + 0.5 * fwCrack, fwSlag);
  totalEmissiveRadiance += fw_blackbody(fwT) * e;
}`);
    mat.userData.shader = sh;
  };
  mat.customProgramCacheKey = () => 'fw-weld-coupon';
  return mat;
}

// ------------------------------------------------------------------------------------
/** Arc plasma column: additive bell around the electrode axis (local +Y up, height 1). */
export function createArcColumn() {
  const pts = [];
  for (let i = 0; i <= 12; i++) { const y = i / 12; pts.push(new THREE.Vector2(0.18 + 0.85 * Math.pow(1 - y, 2.2), y)); }
  const geo = new THREE.LatheGeometry(pts, 20);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(0.75, 0.85, 1.0) }, uI: { value: 0 }, uFringe: { value: new THREE.Color(0.6, 0.4, 1.0) } },
    vertexShader: `varying vec3 vN; varying vec3 vV; varying float vY;
      void main(){ vY = position.y; vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 uColor, uFringe; uniform float uI; varying vec3 vN; varying vec3 vV; varying float vY;
      void main(){ float f = abs(dot(vN, vV)); float core = pow(f, 3.0); float rim = pow(1.0 - f, 2.0);
        vec3 c = uColor * core * (1.0 + 2.5 * (1.0 - vY)) + uFringe * rim * 0.25;
        gl_FragColor = vec4(c * uI, 1.0); }`,
    blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
  const m = new THREE.Mesh(geo, mat);
  m.renderOrder = 12; m.frustumCulled = false;
  return m;
}

/** Camera-facing glow sprite with an HDR core and a soft halo. Size in parent units. */
export function createGlowSprite() {
  const mat = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(0.75, 0.85, 1.0) }, uCore: { value: 0 }, uHalo: { value: 0 }, uHaloCol: { value: new THREE.Color(0.55, 0.45, 1.0) } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv * 2.0 - 1.0;
      vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
      vec3 s = vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), 1.0);
      mv.xy += position.xy * s.xy * (length((viewMatrix * vec4(1.0,0.0,0.0,0.0)).xyz));
      gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 uColor, uHaloCol; uniform float uCore, uHalo; varying vec2 vUv;
      void main(){ float r2 = dot(vUv, vUv); if (r2 > 1.0) discard;
        vec3 c = uColor * uCore * exp(-r2 * 900.0) + uHaloCol * uHalo * exp(-r2 * 14.0) * (1.0 - r2);
        gl_FragColor = vec4(c, 1.0); }`,
    blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, depthTest: true,
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  m.renderOrder = 13; m.frustumCulled = false;
  return m;
}

/** Instanced hot spatter balls / burnt flux beads that stick to plate and table. */
export function createSpatterBalls(cap = 600) {
  const geo = new THREE.IcosahedronGeometry(1, 1);
  const temps = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('iTemp', temps);
  const mat = new THREE.MeshStandardMaterial({ color: 0x2a2826, roughness: 0.45, metalness: 0.6 });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float iTemp; varying float vTemp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTemp = iTemp;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying float vTemp;\n${BLACKBODY_GLSL}`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += fw_blackbody(vTemp) * 1.5;');
  };
  mat.customProgramCacheKey = () => 'fw-weld-spatter';
  const mesh = new THREE.InstancedMesh(geo, mat, cap);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.count = 0; mesh.frustumCulled = false;
  return { mesh, temps, cap };
}
