// FOUNDRY rendering helpers: one molten-metal material for every liquid surface
// (crucible pool, pour stream, mold fill heightfield, droplets, the revealed casting),
// a propane flame material and a few procedural textures.
//
// Molten metal is OPAQUE (research/03 §4.4): Kirchhoff -> reflectance = 1 - ε, so the
// clean liquid is a near-mirror (roughness 0.03) of F0 = 0.9·F0_solid, while oxide crust /
// dross is a rough dielectric-ish plate with HIGHER emissivity (it glows more than the
// mirror around it — exactly why liquid aluminium looks cold and its dross glows).
// Emission = fw_blackbody(T) (Planck sampled at 610/550/465 nm, log-compressed) × ε_game.
//
// Per-vertex attribute  mstate = vec4(T °C, fs solid fraction 0..1, oxide 0..1, defect 0..1)
// Per-vertex attribute  ncoord = vec3 material-space noise coordinate (advects with flow:
//                        the stream writes "distance travelled by this parcel of metal").
import * as THREE from 'three';
import { BLACKBODY_GLSL } from '../core/blackbody.js';
import { NOISE_GLSL } from '../core/hotmetal.js';

export const VORONOI_GLSL = /* glsl */`
vec2 fd_h2(vec2 p){ p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p) * 43758.5453); }
// returns (F1, F2, cell random)
vec3 fd_voro(vec2 x){
  vec2 n = floor(x), f = fract(x);
  float F1 = 8.0, F2 = 8.0, id = 0.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 g = vec2(float(i), float(j));
    vec2 o = fd_h2(n + g);
    vec2 r = g + o - f;
    float d = dot(r, r);
    if (d < F1) { F2 = F1; F1 = d; id = o.x; } else if (d < F2) { F2 = d; }
  }
  return vec3(sqrt(F1), sqrt(F2), id);
}
`;

/**
 * @param {object} metal METALS entry
 * @param {object} cast  FOUNDRY_METAL extras (glow gains, oxide colour, film...)
 * @param {object} opts  { solidRough, grain (grain size scale), skin, ncScale, doubleSide }
 */
export function createMoltenMaterial(metal, cast, opts = {}) {
  const f0 = new THREE.Color().setRGB(...metal.pbr.f0);
  const mat = new THREE.MeshPhysicalMaterial({
    color: f0, metalness: 1, roughness: 0.05, envMapIntensity: 1.25,
    side: opts.doubleSide ? THREE.DoubleSide : THREE.FrontSide,
  });
  const uniforms = {
    uTime: { value: 0 },
    uOxideColor: { value: new THREE.Color().setRGB(...cast.oxide) },
    uGlowLiquid: { value: cast.glowLiquid },
    uGlowCrust: { value: cast.glowCrust },
    uLiquidus: { value: metal.liquidus },
    uSolidRough: { value: opts.solidRough ?? 0.35 },
    uFilm: { value: cast.film ? 1 : 0 },
    uGrain: { value: opts.grain ?? 1.0 },
    uSkin: { value: opts.skin ?? cast.skin },
    uNcScale: { value: opts.ncScale ?? 1.0 },
    uFlowSpeed: { value: opts.flowSpeed ?? 0.0 },
    uSpangle: { value: cast.spangle ?? 0.3 },
    uBump: { value: opts.bump ?? 1.0 },
    uTScale: { value: 1.0 },     // post-reveal lumped cooling: T = 20 + (T0 - 20)·uTScale
  };
  mat.userData.uniforms = uniforms;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec4 mstate;
attribute vec3 ncoord;
varying vec4 vM;
varying vec3 vNC;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vM = mstate; vNC = ncoord;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec4 vM;
varying vec3 vNC;
uniform vec3 uOxideColor;
uniform float uTime, uGlowLiquid, uGlowCrust, uLiquidus, uSolidRough, uFilm, uGrain, uSkin, uNcScale, uFlowSpeed, uSpangle, uBump, uTScale;
${NOISE_GLSL}
${VORONOI_GLSL}
${BLACKBODY_GLSL}
// thin-film interference (lead/tin melt films): R = 0.5 + 0.5 cos(4π n d cosθ / λ)
vec3 fd_film(float dnm, float cosT){
  vec3 lam = vec3(650.0, 532.0, 450.0);
  vec3 ph = 12.566 * 2.0 * dnm * cosT / lam;
  return 0.5 + 0.5 * cos(ph);
}
float fdCrust; float fdFs; float fdDef; float fdGrainR; float fdH;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  float T = 20.0 + (vM.x - 20.0) * uTScale;
  fdFs = clamp(vM.y, 0.0, 1.0);
  float ox = clamp(vM.z, 0.0, 1.0);
  fdDef = clamp(vM.w, 0.0, 1.0);
  vec3 nc = vNC * uNcScale;
  // two-phase flow-map blend so the lace drifts without stretching (research/03 §4.3)
  float ph0 = fract(uTime * 0.18), ph1 = fract(uTime * 0.18 + 0.5);
  float wb = abs(ph0 - 0.5) * 2.0;
  vec2 drift = vec2(0.0, uFlowSpeed);
  vec3 va = fd_voro(nc.xy * 5.0 + nc.z * 0.37 - drift * ph0 + vec2(sin(uTime*0.05), 0.0));
  vec3 vb = fd_voro(nc.xy * 5.0 + nc.z * 0.37 - drift * ph1 + 17.3);
  float edge = mix(va.y - va.x, vb.y - vb.x, wb);           // 0 on cell borders
  float coolness = clamp((uLiquidus + 90.0 - T) / 160.0, 0.0, 1.0);
  float cover = clamp(ox * 0.95 + coolness * 0.55 * uSkin + fdFs * 0.35 * uSkin, 0.0, 1.0);
  float thr = 0.62 * (1.0 - cover);
  fdCrust = cover <= 0.001 ? 0.0 : smoothstep(thr, thr + 0.07, edge + 0.05 * fw_noise(vec3(nc.xy * 30.0, 1.0)));
  fdCrust *= (1.0 - fdFs * 0.75);
  // grains of the frozen surface (spangle / dendrite crystal pattern)
  vec3 g = fd_voro(nc.xy * 3.2 * uGrain + 3.1);
  fdGrainR = g.z;
  vec2 dq = nc.xy * 90.0 * uGrain;
  float dendAA = clamp(1.5 - 2.0 * length(fwidth(dq)), 0.0, 1.0);   // drop dendrite detail once it is sub-pixel
  float dend = fw_noise(vec3(dq, g.z * 10.0)) * dendAA;
  vec3 liquidC = diffuseColor.rgb * 0.92;
  vec3 solidC = diffuseColor.rgb * (0.86 + 0.22 * g.z * uSpangle + 0.06 * dend);
  vec3 base = mix(liquidC, solidC, fdFs);
  vec3 oxC = uOxideColor * (0.6 + 0.7 * fw_noise(vec3(nc.xy * 60.0, 2.0)));
  if (uFilm > 0.5) {
    float cosT = clamp(dot(normalize(vViewPosition), vec3(0.0, 0.0, 1.0)), 0.2, 1.0);
    float dnm = 40.0 + 160.0 * (ox * 0.7 + coolness * 0.4) + 60.0 * fw_noise(vec3(nc.xy * 8.0, uTime * 0.1));
    oxC = mix(oxC, fd_film(dnm, cosT) * 0.9, 0.75);
    base *= mix(vec3(1.0), fd_film(dnm * 0.35 * (0.3 + fdFs), cosT), 0.35 * uFilm * max(fdFs, ox));
  }
  diffuseColor.rgb = mix(base, oxC, fdCrust);
  diffuseColor.rgb *= 1.0 - 0.65 * fdDef;
  fdH = fdCrust * 0.8 + fdFs * (g.x * 0.25 + dend * 0.12) * uSpangle + fdDef * -0.6;
}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(0.07, uSolidRough * (0.75 + 0.5 * fdGrainR), fdFs);
roughnessFactor = mix(roughnessFactor, 0.82, fdCrust);
roughnessFactor = clamp(roughnessFactor + fdDef * 0.45, 0.02, 1.0);`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
metalnessFactor = mix(1.0, 0.2, fdCrust);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  // derivative bump: raised crust plates, grain relief, pits
  vec3 dpdx = dFdx(-vViewPosition), dpdy = dFdy(-vViewPosition);
  float hx = dFdx(fdH), hy = dFdy(fdH);
  vec3 r1 = cross(dpdy, normal), r2 = cross(normal, dpdx);
  float det = dot(dpdx, r1);
  // fade sub-pixel relief (it would only alias into glitter at a distance)
  float px = length(dpdx) + length(dpdy);
  float aa = clamp(0.0016 / max(px, 1e-6), 0.0, 1.0);
  vec3 grad = sign(det) * (hx * r1 + hy * r2) * 0.0007 * uBump * aa * mix(0.4, 1.0, fdFs);
  normal = normalize(abs(det) * normal - grad);
}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{
  float T = 20.0 + (vM.x - 20.0) * uTScale;
  float Tc = T - fdCrust * 35.0;               // crust is a little cooler on top...
  float eps = mix(uGlowLiquid, uGlowCrust, fdCrust); // ...but radiates far better (ε oxide >> ε metal)
  float shimmer = 1.0 + 0.08 * (fw_noise(vec3(vNC.xy * 40.0, uTime * 2.0)) - 0.5) * (1.0 - fdFs);
  totalEmissiveRadiance += fw_blackbody(Tc) * eps * shimmer * (1.0 - 0.5 * fdDef);
}`);
  };
  mat.customProgramCacheKey = () => 'fd-molten';
  return mat;
}

/** Update the per-metal uniforms of a molten material (metal switch without recompiling). */
export function setMoltenMetal(mat, metal, cast) {
  mat.color.setRGB(...metal.pbr.f0);
  const u = mat.userData.uniforms;
  u.uOxideColor.value.setRGB(...cast.oxide);
  u.uGlowLiquid.value = cast.glowLiquid;
  u.uGlowCrust.value = cast.glowCrust;
  u.uLiquidus.value = metal.liquidus;
  u.uFilm.value = cast.film ? 1 : 0;
  u.uSpangle.value = cast.spangle ?? 0.3;
  if (u.uSkin) u.uSkin.value = cast.skin;
}

/** Additive propane flame: blue inner cone, orange/yellow tips, fbm turbulence. */
export function createFlameMaterial(opts = {}) {
  const uniforms = {
    uTime: { value: 0 },
    uPower: { value: 1 },       // throttle 0..1
    uAir: { value: 0 },         // blower 0..1 (oxidising: bluer, louder)
    uMode: { value: opts.mode ?? 0 }, // 0 swirl shell, 1 vent plume, 2 burner cone, 3 zinc flare
    uScroll: { value: opts.scroll ?? 1.0 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */`
      varying vec2 vUv; varying vec3 vP;
      void main(){ vUv = uv; vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */`
      uniform float uTime, uPower, uAir, uMode, uScroll;
      varying vec2 vUv; varying vec3 vP;
      ${NOISE_GLSL}
      void main(){
        float t = uTime;
        float v = vUv.y, u = vUv.x;
        float n, shape; vec3 col;
        if (uMode < 0.5) {
          // helical swirl around the crucible: tangential burner entry
          n = fw_fbm(vec3(u * 9.0 - t * 2.6 * uScroll + v * 4.0, v * 3.0 - t * 1.4, t * 0.7));
          shape = smoothstep(1.0, 0.15, v) * smoothstep(0.0, 0.12, v);
          float k = clamp(n * 1.5 - 0.35 + uPower * 0.35, 0.0, 1.0);
          col = mix(vec3(0.25, 0.45, 1.6), vec3(2.6, 0.95, 0.25), smoothstep(0.3, 0.95, v + (1.0 - uAir) * 0.25 - n * 0.3));
          col *= k * shape * (0.4 + uPower * 1.6);
        } else if (uMode < 1.5) {
          // vent plume: tall licking flame, orange with blue root
          float w = abs(u - 0.5) * 2.0;
          n = fw_fbm(vec3(u * 4.0, v * 3.0 - t * 4.0, t * 0.9));
          float h = uPower * (0.55 + 0.45 * n) + 0.1;
          shape = smoothstep(h, h * 0.35, v) * smoothstep(1.0, 0.15 + v * 0.5, w + (n - 0.5) * 0.6);
          col = mix(vec3(0.3, 0.5, 1.8), vec3(3.0, 1.15, 0.3), smoothstep(0.0, 0.25, v) * (1.0 - uAir * 0.55));
          col *= shape * (0.6 + n);
        } else if (uMode < 2.5) {
          // burner cone: crisp blue
          n = fw_noise(vec3(u * 12.0, v * 8.0 - t * 18.0, t));
          shape = smoothstep(1.0, 0.2, v) * (0.6 + 0.4 * n);
          col = vec3(0.35, 0.55, 2.2) * shape * (0.3 + uPower);
        } else {
          // zinc flare: blue-green-white tongues (Cu-Zn), uPower = intensity
          float w = abs(u - 0.5) * 2.0;
          n = fw_fbm(vec3(u * 5.0, v * 2.5 - t * 3.0, t * 1.3));
          shape = smoothstep(0.9, 0.0, v) * smoothstep(1.0, 0.0, w + (n - 0.5) * 0.9);
          col = mix(vec3(0.5, 1.6, 1.3), vec3(1.4, 1.6, 1.8), n) * shape * uPower * 1.4;
        }
        gl_FragColor = vec4(col, 1.0);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  mat.userData.uniforms = uniforms;
  return mat;
}

function canvasTexture(w, h, draw, srgb = true, repeat = [1, 1]) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

/** Mottled refractory / castable lining (kaowool + castable). */
export function refractoryTexture() {
  return canvasTexture(256, 256, (g, w, h) => {
    const r = rng(41);
    g.fillStyle = '#b9a48a'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 5000; i++) {
      const v = 140 + r() * 80 | 0;
      g.fillStyle = `rgba(${v},${v * 0.86 | 0},${v * 0.7 | 0},${0.25 + r() * 0.4})`;
      const s = 1 + r() * 3; g.fillRect(r() * w, r() * h, s, s);
    }
    for (let i = 0; i < 40; i++) { // cracks
      g.strokeStyle = `rgba(60,40,30,${0.2 + r() * 0.3})`; g.lineWidth = 0.8;
      let x = r() * w, y = r() * h; g.beginPath(); g.moveTo(x, y);
      for (let k = 0; k < 6; k++) { x += (r() - 0.5) * 30; y += (r() - 0.5) * 30; g.lineTo(x, y); }
      g.stroke();
    }
  });
}

/** Painted, heat-blistered steel drum. */
export function drumTexture() {
  return canvasTexture(512, 256, (g, w, h) => {
    const r = rng(77);
    g.fillStyle = '#3c2f2a'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) {
      const v = 30 + r() * 50 | 0;
      g.fillStyle = `rgba(${v + 25},${v + 8},${v},${0.15 + r() * 0.2})`;
      g.fillRect(r() * w, r() * h, 2, 2);
    }
    for (let i = 0; i < 60; i++) { // rust/scorch blooms
      const x = r() * w, y = r() * h, rad = 6 + r() * 40;
      const gr = g.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, r() < 0.5 ? 'rgba(110,50,20,0.45)' : 'rgba(10,8,8,0.5)');
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, rad, 0, 6.3); g.fill();
    }
    // rolled ribs
    for (const yy of [0.18, 0.5, 0.82]) { g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, yy * h - 3, w, 2); g.fillStyle = 'rgba(255,220,200,0.08)'; g.fillRect(0, yy * h, w, 2); }
  }, true, [2, 1]);
}

/** Moulding sand: fine grain, some dark spent sand. */
export function sandTexture() {
  return canvasTexture(256, 256, (g, w, h) => {
    const r = rng(5);
    g.fillStyle = '#7d6648'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 16000; i++) {
      const v = r();
      const c = v < 0.5 ? [120, 98, 70] : v < 0.85 ? [150, 125, 92] : [60, 50, 40];
      g.fillStyle = `rgba(${c[0]},${c[1]},${c[2]},${0.35 + r() * 0.5})`;
      g.fillRect(r() * w, r() * h, 1 + r() * 1.5, 1 + r() * 1.5);
    }
  }, true, [3, 3]);
}

/** Wood planks for flasks. */
export function woodTexture() {
  return canvasTexture(256, 64, (g, w, h) => {
    const r = rng(9);
    g.fillStyle = '#5a3c24'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 70; i++) {
      g.strokeStyle = `rgba(${30 + r() * 30},${18 + r() * 15},10,${0.25 + r() * 0.3})`; g.lineWidth = 0.6 + r();
      const y = r() * h; g.beginPath(); g.moveTo(0, y);
      for (let x = 0; x <= w; x += 16) g.lineTo(x, y + Math.sin(x * 0.05 + i) * 2);
      g.stroke();
    }
  });
}
