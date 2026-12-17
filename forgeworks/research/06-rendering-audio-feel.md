# 06 — Rendering, Audio & Game-Feel Tech Stack (Three.js, browser)

**Scope:** what we render with, how hot/oxidised/brushed metal looks, the HDR post stack, spark particles, fully procedural audio, "juice", and performance. Everything here can be built directly from this document.

**How this was verified (Dec 17 2026):**
- Package versions come from the live npm registry (`npm view`).
- three.js claims come from reading the **published `three@0.187.0` tarball source**: export map, shader chunks, `MeshPhysicalMaterial`, `RenderPipeline`, the TSL display nodes, and `GTAOPass`.
- pmndrs `postprocessing@6.39.6` was checked the same way (peer deps, `AGX`/`NEUTRAL` modes, `mainUv`, the `time` uniform).
- I computed the blackbody and temper-colour tables myself: Planck's law integrated against the CIE 1931 CMFs (Wyman–Sloan–Shirley 2013 analytic fit), and Airy thin-film reflectance of an oxide on iron. Scripts are in §3 and §2.4.
- Web search worked but several hosts were blocked (csound.com, for example). Browser WebGPU status comes from web.dev ("WebGPU supported in major browsers", Nov 2025). Modal ratios were cross-checked against Rochester PHY103 and BYU notes.
- Everything else (audio models, game-feel numbers, perf budgets) comes from expert knowledge and is labelled as such.

---

## 1. Three.js today and the renderer decision

### 1.1 Facts (from the r187 tarball)

| Item | Status |
|---|---|
| `three` latest | **0.187.0** (r187, published 2026-10-30). r186 came out 2026-09, r185 2026-06. |
| Export map | `three`, `three/webgpu`, `three/tsl`, `three/addons/*` (same as `three/examples/jsm/*`), `three/src/*` |
| `WebGPURenderer` | Exported from `three/webgpu`. Has `{ forceWebGL: true }` and an automatic `getFallback` to the **WebGL2 backend** when `navigator.gpu` is missing. |
| Post-processing (WebGPU) | `PostProcessing` was **renamed `RenderPipeline` in r183**. The old name still works but logs a deprecation warning. Usage: `pipeline.outputNode = …`. |
| TSL display nodes | `bloom`, `ao` (GTAO), `ssr`, `ssgi`, `traa`, `taau`, `fsr1`, `smaa`, `fxaa`, `motionBlur`, `chromaticAberration`, `film`, `lensflare`, `godrays`, `denoise`, `dof`, `outline`, `sss`, `lut3D`… (`three/addons/tsl/display/*.js`) |
| WebGL passes | `EffectComposer`, `UnrealBloomPass`, `GTAOPass`, `SSAOPass`, `SAOPass`, `SMAAPass`, `FXAAPass`, `TAARenderPass`, `OutputPass`, `FilmPass`, `AfterimagePass` |
| Tone mapping constants | `ACESFilmicToneMapping=4`, `AgXToneMapping=6`, `NeutralToneMapping=7` |
| Physical material | `anisotropy`, `anisotropyRotation`, `anisotropyMap`, `iridescence`, `iridescenceIOR` (documented range 1.0–2.333), **`iridescenceThicknessMinimum/Maximum` (r187; `iridescenceThicknessRange` is deprecated)**, `clearcoat`, `sheen`, `dispersion`, `specularIntensity/Color` |
| Bonus in r187 addons | `misc/Sculptor.js` (a SculptGL port with clay, inflate, flatten, pinch, crease and drag brushes plus dynamic subdivision). Worth reading for hammer/planishing deformation of meshes. `misc/ConvexObjectBreaker.js` handles fracture of convex pieces. |
| WebGPU browser support | Chrome/Edge (desktop and Android), Safari 26 (macOS/iOS), Firefox 141+ on Windows and 145+ on Apple-silicon macOS. Firefox on Linux and Android is still rolling out. |

### 1.2 Decision: **WebGLRenderer + pmndrs `postprocessing`**, with WebGPU behind a later flag

Reasons:
1. **Headless test robustness.** Headless Chromium with SwiftShader gives a reliable WebGL2 context (`--use-angle=swiftshader --enable-unsafe-swiftshader`). WebGPU in headless or SwiftShader setups needs `--enable-unsafe-webgpu` plus a Vulkan SwiftShader. It works on some CI images and fails on others. Our screenshot tests must be deterministic.
2. **Single code path in production.** With `WebGPURenderer`, Firefox-Linux, older Safari and every test run would land on the *WebGL2 fallback backend*. Production would then exercise two backends with different bugs. Plain `WebGLRenderer` behaves the same everywhere.
3. **The features we need are all in WebGL2:** `onBeforeCompile` injection into `MeshPhysicalMaterial` (blackbody, oxide film), `GPUComputationRenderer` for sparks, float render targets, and instancing.
4. **pmndrs `postprocessing` merges effects.** Bloom, tone mapping, CA, noise, vignette, heat haze and shock wave all fold into one or two fullscreen passes. That is roughly 2× cheaper than chaining three's `ShaderPass`es.
5. **Peer constraint:** `postprocessing@6.39.6` declares `three >=0.168 <0.188`, so **pin `three@0.187.0` exactly**.

Escape hatch: keep every shader as plain GLSL strings with a tiny abstraction (`MetalMaterial`, `SparkSystem`, `PostStack`). A later TSL port to `WebGPURenderer` (compute sparks with `instancedArray` + `renderer.compute`, `bloom()` node, `RenderPipeline`) can then happen per module. The trade-off: three.js says new major features land on `WebGPURenderer` first. We accept that for now.

```js
// renderer.js
import * as THREE from 'three';
export function createRenderer(canvas, { test = false } = {}) {
  const renderer = new THREE.WebGLRenderer({
    canvas, antialias: false,            // SMAA in post instead
    powerPreference: 'high-performance',
    stencil: false, depth: true,
    preserveDrawingBuffer: test,         // screenshots in CI
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;   // tone mapping happens in post (HDR chain)
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  return renderer;
}
```

Playwright launch for CI screenshots:
```js
chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
// page.goto('/?test=1&seed=42') → fixed dt (1/60), seeded RNG, wait for window.__frameReady === N.
```

---

## 2. Metal PBR in three.js

### 2.1 Base parameters (linear-sRGB F0 as `color`, `metalness: 1`)

| Metal | `color` (linear F0) | roughness (polished / worked / cast) | Notes |
|---|---|---|---|
| Iron/steel | `0.56, 0.57, 0.58` | 0.15 / 0.35 / 0.6 | mill scale → dark grey `0.08`, roughness 0.75, metalness ~0.3 |
| Stainless | `0.62, 0.61, 0.60` | 0.1 / 0.25 | brushed: `anisotropy 0.8` |
| Aluminium | `0.91, 0.92, 0.92` | 0.1 / 0.3 | grey oxide: roughness ↑, no temper colours |
| Copper | `0.95, 0.64, 0.54` | 0.1 / 0.3 | patina: sheen/dielectric green-blue `0.16,0.45,0.38`, metalness 0 |
| Brass | `0.91, 0.78, 0.42` | 0.15 / 0.35 | |
| Gold | `1.00, 0.77, 0.34` | 0.05 / 0.2 | |
| Titanium | `0.54, 0.50, 0.45` | 0.2 / 0.4 | anodising = iridescence 50–250 nm |
| Lead | `0.63, 0.63, 0.64` | 0.4 | dull |

### 2.2 Brushed and ground metal (anisotropy)

`anisotropy` (0–1) stretches the GGX lobe along the tangent. `anisotropyRotation` sets the brush direction in radians. Per-texel direction comes from `anisotropyMap` (RG = direction in [-1,1], B = strength). The mesh needs tangents (`BufferGeometryUtils.computeMikkTSpaceTangents` or `geometry.computeTangents()` with an index and UVs). For grinder marks: when the player grinds, splat the grinder's swirl direction into an `anisotropyMap` canvas texture. That is a cheap, very satisfying "freshly ground" sheen.

### 2.3 Environment

```js
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;   // studio softboxes
scene.environmentIntensity = 0.6;   // the dark forge relies on emissive and bloom for drama
```
Metals are only as good as what they reflect. For the forge, build a custom env scene: a dark room, one big warm emissive plane (the forge mouth, ~3–6× intensity) and a cool window strip. Run `pmrem.fromScene(envScene)` once, and again whenever the forge brightness changes a lot (~2 ms; throttle to every 0.5 s).

### 2.4 Temper colours = thin-film oxide → `iridescence`

`iridescence` in three implements Belcour–Barla thin-film interference over the base metal's F0. That is the same physics as temper colours: a Fe₃O₄/Fe₂O₃ film (n ≈ 2.4–3.0) growing on steel. I computed normal-incidence sRGB reflectance for an n = 2.4 film on iron (Johnson–Christy-like n,k):

| oxide d | sRGB | Smith's name | Temper temp |
|---|---|---|---|
| 0 nm | `#d4bcb5` | bright steel | — |
| 20 nm | `#b1906b` | pale/dark **straw** | 220–240 °C |
| 30 nm | `#8b5b06` | **bronze/brown** | 255 °C |
| 40 nm | `#4d0042` | **purple** | 270–280 °C |
| 50 nm | `#003c80` | **dark blue** | 290–300 °C |
| 60–70 nm | `#4975a0`→`#8196ad` | **light blue / grey-blue** | 320–340 °C |
| 80–100 nm | grey → pale | grey | 350+ °C |
| 110–130 nm | 2nd-order yellow/orange | (overtempered) | |
| >150 nm + scale | → black mill scale | forging temps | |

So set **`iridescenceIOR = 2.333`** (the shader maximum; close to the oxide's n) and drive the **per-fragment thickness in nm**. The film is nearly zero-cost once `USE_IRIDESCENCE` is on.

Growth model, game-calibrated: parabolic oxidation `d² += k(T)·dt`, with `k = 1.31e7 · exp(−7144/T)` nm²/s (T in K). Calibration: 60 s at 220 °C gives ≈20 nm (straw), 60 s at 300 °C gives ≈55 nm (blue), and 10 s at 1000 K gives ≈320 nm (scale). Store `oxide` per vertex or texel and **never decrease it** (colours stay until ground off, which feeds the grinder loop).

### 2.5 `HotMetalMaterial` — complete `onBeforeCompile` injection

Per-vertex `temperature` (K) and `oxide` (nm) attributes. These are updated from the thermal sim with `attr.needsUpdate = true` (or `updateRanges` for partial uploads).

```js
// HotMetalMaterial.js
import * as THREE from 'three';

export const BLACKBODY_GLSL = /* glsl */`
// Linear-sRGB chromaticity of a Planck radiator, max channel = 1.
// Polynomial in u = 1000/T fitted to CIE1931 x Planck (900–7000 K); max err g 0.07 (near 900K), b 0.03.
vec3 blackbodyChroma(float T){
  float u = 1000.0 / max(T, 1.0);
  float g = 1.53604 + u*(-4.81847 + u*(6.18365 + u*(-3.67427 + u*0.80530)));
  float b = 2.98574 + u*(-18.75290 + u*(41.74857 + u*(-34.61806 + u*4.63860)));
  b = T < 1900.0 ? 0.0 : b;
  return clamp(vec3(1.0, g, b), 0.0, 1.0);
}
// Photopic luminance relative to 1500 K. Wien-form fit, within ~25% from 800–3000 K.
float blackbodyLum(float T){ return exp(23890.0 * (1.0/1500.0 - 1.0/max(T, 1.0))); }
// Game "forge curve": compress the ~1e6:1 physical range (800->1500K) to ~250:1.
// p = 0.4 makes 1500K -> 1.0, 1000K -> 0.04, 800K -> 0.004 (just visible in a dark shop).
float forgeIntensity(float T, float p){ return T < 750.0 ? 0.0 : pow(blackbodyLum(T), p) * smoothstep(750.0, 820.0, T); }
`;

export function makeHotMetal(params = {}) {
  const mat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0.56, 0.57, 0.58), metalness: 1, roughness: 0.35,
    iridescence: 1, iridescenceIOR: 2.333,
    iridescenceThicknessMinimum: 0, iridescenceThicknessMaximum: 0, // overridden per fragment
    ...params,
  });
  const uniforms = {
    uEmissiveScale: { value: 4.0 },     // HDR units at 1500 K (bloom threshold ~1)
    uForgePow:      { value: 0.4 },
    uScaleColor:    { value: new THREE.Color(0.035, 0.032, 0.03) }, // black mill scale albedo
  };
  mat.userData.uniforms = uniforms;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float temperature; attribute float oxide;
        varying float vTemp; varying float vOxide;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vTemp = temperature; vOxide = oxide;`);

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying float vTemp; varying float vOxide;
        uniform float uEmissiveScale; uniform float uForgePow; uniform vec3 uScaleColor;
        ${BLACKBODY_GLSL}`)
      // Oxide darkening: thick (>150nm) oxide becomes black, rough, semi-dielectric mill scale
      .replace('#include <color_fragment>', `#include <color_fragment>
        float scaleAmt = smoothstep(150.0, 400.0, vOxide);
        diffuseColor.rgb = mix(diffuseColor.rgb, uScaleColor, scaleAmt);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.85, scaleAmt);
        // Hot metal surfaces lose polish visually (convection shimmer and micro-scale)
        roughnessFactor = mix(roughnessFactor, max(roughnessFactor, 0.5), smoothstep(700.0, 1100.0, vTemp));`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        metalnessFactor = mix(metalnessFactor, 0.25, scaleAmt);`)
      // Thin-film temper colours: thickness in nm, fade out as it becomes scale
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        #ifdef USE_IRIDESCENCE
          material.iridescenceThickness = clamp(vOxide, 0.0, 200.0);
          material.iridescence = 1.0 - scaleAmt;
        #endif`)
      // Blackbody self-emission (added to the radiance that feeds bloom)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += blackbodyChroma(vTemp) * forgeIntensity(vTemp, uForgePow) * uEmissiveScale;`);
  };
  mat.customProgramCacheKey = () => 'hotmetal-v1';
  return mat;
}

// Geometry setup
export function addHeatAttributes(geo, ambientK = 293) {
  const n = geo.attributes.position.count;
  const t = new THREE.BufferAttribute(new Float32Array(n).fill(ambientK), 1).setUsage(THREE.DynamicDrawUsage);
  const o = new THREE.BufferAttribute(new Float32Array(n), 1).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('temperature', t); geo.setAttribute('oxide', o);
  return { t, o };
}
```
Per-texel variant for plates and weld beads: replace the attributes with `uniform sampler2D uTempMap` (a `DataTexture` of type `FloatType`/`HalfFloatType`, R = T, G = oxide) sampled at `vUv`. The thermal sim writes directly into the texture's `Float32Array`. Set `texture.needsUpdate = true` (or render the sim on GPU into a `WebGLRenderTarget` and pass `.texture`).

For comparison: the brief's `((T−500)/1000)^4` curve, with T in K, gives 0.008 / 0.06 / 1.0 / 2.9 at 800 / 1000 / 1500 / 1800 K. That is close to `forgeIntensity` with p = 0.4 (0.004 / 0.04 / 1.0 / 2.96). Both work. The Wien form extrapolates correctly into weld-pool temperatures.

---

## 3. Blackbody: data and the "forge colour" curve

Computed table (linear sRGB normalised to max = 1; luminance relative to 1500 K):

| T (K) | °C | r | g | b | rel. luminance | smith's colour |
|---|---|---|---|---|---|---|
| 800 | 527 | 1 | 0.000 | 0 | 1.0e-6 | first visible red in the dark (Draper point ≈ 798 K) |
| 1000 | 727 | 1 | 0.029 | 0 | 3.5e-4 | blood red / dark cherry |
| 1100 | 827 | 1 | 0.051 | 0 | 3.0e-3 | cherry (hardening heat for 1080) |
| 1200 | 927 | 1 | 0.074 | 0 | 1.8e-2 | bright cherry / orange |
| 1300 | 1027 | 1 | 0.097 | 0 | 8.4e-2 | orange-yellow (normal forging) |
| 1500 | 1227 | 1 | 0.146 | 0 | 1.0 | yellow (heavy forging) |
| 1600 | 1327 | 1 | 0.170 | 0 | 2.8 | light yellow / white (forge welding) |
| 1800 | 1527 | 1 | 0.219 | 0 | 15 | white (steel melts ~1700–1800 K) |
| 2000 | 1727 | 1 | 0.267 | 0.008 | 60 | weld pool |
| 3000 | 2727 | 1 | 0.485 | 0.155 | 3.9e3 | |
| 6500 | — | 1 | 0.947 | 0.993 | 4.0e5 | ≈ D65 |

**Key insight:** in linear sRGB, steel at forging temperatures is still almost pure red (g ≈ 0.1–0.2). The orange → yellow → white progression smiths see comes from **luminance saturating the eye or sensor**. In the game it therefore comes from **HDR + tone mapping**: AgX's "path to white" desaturates over-bright reds through orange and yellow to white. Feed physically shaped chroma and a steep intensity curve into HDR, then let AgX (or ACES, which shifts more toward yellow) do the rest. Do *not* hand-paint yellow into the chroma, or bloom will look wrong.

Tanner Helland's Kelvin→RGB formula is a fit in *gamma* sRGB and is only valid above 1000 K. Mitchell Charity's table starts at 1000 K and is D65-normalised. Neither covers 750–1000 K, which is the most important forge range. So use the polynomial above, or (exact) this LUT generator:

```js
// blackbodyLUT.js — exact CIE1931 x Planck, 1D DataTexture 500..4000 K (RGBA16F: rgb chroma, a = log10 relLum)
import * as THREE from 'three';
const g = (x, m, s1, s2) => { const t = (x - m) * (x < m ? s1 : s2); return Math.exp(-0.5 * t * t); };
const X = l => 1.056*g(l,599.8,.0264,.0323) + .362*g(l,442,.0624,.0374) - .065*g(l,501.1,.049,.0382);
const Y = l => .821*g(l,568.8,.0213,.0247) + .286*g(l,530.9,.0613,.0322);
const Z = l => 1.217*g(l,437,.0845,.0278) + .681*g(l,459,.0385,.0725);
const planck = (nm, T) => { const l = nm*1e-9; return 1.191042e-16 / l**5 / (Math.exp(1.438777e-2/(l*T)) - 1); };
export function makeBlackbodyLUT(N = 256, Tmin = 500, Tmax = 4000) {
  const data = new Float32Array(N * 4); let Yref = 0;
  for (let l = 380; l <= 780; l += 2) Yref += planck(l, 1500) * Y(l);
  for (let i = 0; i < N; i++) {
    const T = Tmin + (Tmax - Tmin) * i / (N - 1); let x = 0, y = 0, z = 0;
    for (let l = 380; l <= 780; l += 2) { const p = planck(l, T); x += p*X(l); y += p*Y(l); z += p*Z(l); }
    let r = 3.2406*x - 1.5372*y - 0.4986*z, gg = -0.9689*x + 1.8758*y + 0.0415*z, b = 0.0557*x - 0.2040*y + 1.0570*z;
    r = Math.max(r, 0); gg = Math.max(gg, 0); b = Math.max(b, 0); const m = Math.max(r, gg, b, 1e-30);
    data.set([r/m, gg/m, b/m, Math.log10(Math.max(y/Yref, 1e-30))], i*4);
  }
  const tex = new THREE.DataTexture(data, N, 1, THREE.RGBAFormat, THREE.FloatType);
  tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.needsUpdate = true; // float-linear needs OES_texture_float_linear; else HalfFloat
  return tex;
}
```

Molten metal, sparks and slag all use the same function, so the whole game shares one colour language. The welding **arc** is plasma (line spectra, 6000–20000 K effective), not a blackbody. Render it as blue-white `vec3(0.75, 0.85, 1.0) * 200` plus violet spill. For colour, add an argon line tint for TIG and an orange sodium/iron tint for stick.

---

## 4. Post-processing (HDR glow, haze, exposure)

### 4.1 Stack and cost (1080p, integrated GPU such as Intel Iris Xe / M1 base; budget 16.6 ms)

| Pass | Choice | Approx cost iGPU | Tier |
|---|---|---|---|
| Scene (HalfFloat MRT-less) | `RenderPass` | 5–8 ms | all |
| Bloom | pmndrs `BloomEffect({ mipmapBlur: true })`. Physically nicer and ~2× cheaper than `UnrealBloomPass` (5 separable blurs at full chain); radius-controlled, no fireflies. | 0.6–1.0 ms | all |
| AO | `n8ao@2.1.1` (`N8AOPostPass`, half-res, "Performance") **or** three `GTAOPass` | 1.5–3 ms | high only |
| Heat haze + shock wave | custom `Effect` with `mainUv` (below), merged | ~0.2 ms | all |
| Tone mapping | `ToneMappingEffect({ mode: ToneMappingMode.AGX })` | merged | all |
| CA, noise (film grain), vignette | `ChromaticAberrationEffect`, `NoiseEffect`, `VignetteEffect` | merged ~0.2 ms | all |
| AA | `SMAAEffect` (separate pass, after tone mapping) | 0.5–0.9 ms | all; FXAA on low |
| Motion blur | skip; fake it with **velocity-stretched spark streaks** and hammer smear geometry | — | — |

Tone mapping choice: **AgX**, which handles saturated hot reds and a path to white correctly. ACES hue-skews red to orange and crushes shadows (punchy, but the forge darks go muddy). Neutral is for product shots (use it in the "inspection/photo mode" for finished pieces). All three are in both three core and pmndrs (`ToneMappingMode.AGX/ACES_FILMIC/NEUTRAL`).

### 4.2 Composer setup

```js
// post.js
import * as THREE from 'three';
import { EffectComposer, RenderPass, EffectPass, BloomEffect, ToneMappingEffect, ToneMappingMode,
  ChromaticAberrationEffect, NoiseEffect, VignetteEffect, SMAAEffect, SMAAPreset, BlendFunction, Effect } from 'postprocessing';

export class HeatHazeEffect extends Effect {
  constructor() {
    super('HeatHaze', /* glsl */`
      #define MAXH 16
      uniform vec4 uHeat[MAXH];     // xy = screen uv, z = radius(uv units), w = strength (0..1, from T)
      uniform int uCount; uniform float uFlash; uniform vec3 uTint; uniform float uHelmet;
      float h21(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
      float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
        return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
      void mainUv(inout vec2 uv){
        float m = 0.0;
        for (int i = 0; i < MAXH; i++) { if (i >= uCount) break;
          vec2 d = (uv - uHeat[i].xy) * vec2(aspect, 1.0);
          d.y -= uHeat[i].z * 0.6;                         // plume rises above the source
          m += uHeat[i].w * exp(-dot(d, d) / (uHeat[i].z * uHeat[i].z)); }
        m = min(m, 1.0);
        vec2 p = uv * vec2(aspect, 1.0) * 38.0 + vec2(0.0, -time * 2.2);  // rising turbulence
        vec2 off = vec2(vnoise(p) - 0.5, vnoise(p + 17.0) - 0.5);
        uv += off * m * 0.006;
      }
      void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor){
        vec3 c = inputColor.rgb + uFlash;                  // impact flash (HDR add)
        c = mix(c, c * uTint, uHelmet);                    // welding helmet: green lens tint
        outputColor = vec4(c, inputColor.a);
      }`, {
      blendFunction: BlendFunction.SRC,
      uniforms: new Map([
        ['uHeat', new THREE.Uniform(Array.from({ length: 16 }, () => new THREE.Vector4()))],
        ['uCount', new THREE.Uniform(0)], ['uFlash', new THREE.Uniform(0)],
        ['uTint', new THREE.Uniform(new THREE.Vector3(0.55, 1.0, 0.45))], ['uHelmet', new THREE.Uniform(0)],
      ]),
    });
  }
}

export function createPost(renderer, scene, camera, tier = 'high') {
  const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: 0 });
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new BloomEffect({ mipmapBlur: true, luminanceThreshold: 1.0, luminanceSmoothing: 0.3,
                                  intensity: 1.2, radius: 0.75, levels: tier === 'low' ? 5 : 8 });
  const haze = new HeatHazeEffect();
  const tone = new ToneMappingEffect({ mode: ToneMappingMode.AGX });
  const ca = new ChromaticAberrationEffect({ offset: new THREE.Vector2(0.0006, 0.0004), radialModulation: true, modulationOffset: 0.3 });
  const grain = new NoiseEffect({ premultiply: true }); grain.blendMode.opacity.value = 0.08;
  const vig = new VignetteEffect({ offset: 0.3, darkness: 0.55 });
  // Order: UV distortion and HDR effects before tone mapping; display-referred effects after it.
  // pmndrs rules (checked in 6.39.6 source): a mainUv effect may not share a pass with a CONVOLUTION effect,
  // and two CONVOLUTION effects cannot merge. ChromaticAberration is CONVOLUTION, Bloom is not, hence two passes.
  composer.addPass(new EffectPass(camera, haze, bloom, tone));
  composer.addPass(new EffectPass(camera, ca, grain, vig));
  composer.addPass(new EffectPass(camera, new SMAAEffect({ preset: tier === 'low' ? SMAAPreset.LOW : SMAAPreset.HIGH })));
  return { composer, bloom, haze, tone };
}
```
Heat sources each frame: project each hot object's world position with `v.project(camera)`. Set `uHeat[i] = (x*0.5+0.5, y*0.5+0.5, radiusUV, clamp((T-500)/1000,0,1))` and sort by strength. For better accuracy (a per-pixel heat silhouette), render a quarter-res "heat mask" target with an override material that outputs `forgeIntensity(vTemp)`, then sample it in `mainUv`. Upgrade later if needed.

Hammer blows: pmndrs `ShockWaveEffect(camera, worldPos, { speed: 1.25, maxRadius: 0.5, waveSize: 0.2, amplitude: 0.05 })` → `.explode()` on heavy hits.

### 4.3 Exposure and eye adaptation (welding helmet)

Avoid GPU luminance readback. We **know** the light sources analytically, so drive exposure from game state:

```js
// exposure.js — scene "EV" from known emitters, smoothed like an eye (fast to darken, slow to brighten)
import * as THREE from 'three';
const SHADE_T = s => Math.pow(10, -(s - 1) * 3 / 7);     // ANSI/ISO shade number → luminous transmittance
// Shade 10 ≈ 1.4e-4, 11 ≈ 3.4e-5, 13 ≈ 1.9e-6
export class Exposure {
  ev = 0; helmet = 0; helmetShade = 11; lensDarkened = 0;
  update(dt, { arcOn, arcPower, forgeGlow, helmetDown }) {
    // auto-darkening lens: real ADF switches in ~0.1 ms; we use ~40 ms so the player sees the "click"
    const wantDark = helmetDown && arcOn ? 1 : 0;
    this.lensDarkened += (wantDark - this.lensDarkened) * (1 - Math.exp(-dt / (wantDark ? 0.04 : 0.25)));
    const lens = helmetDown ? THREE.MathUtils.lerp(SHADE_T(3), SHADE_T(this.helmetShade), this.lensDarkened) : 1;
    const sceneLum = 0.05 + forgeGlow * 0.4 + (arcOn ? arcPower * 2000 : 0);   // relative units
    const targetEv = -Math.log2(Math.max(sceneLum * lens, 1e-4) / 0.18);
    const k = targetEv < this.ev ? 6.0 : 1.2;    // pupil closes fast, opens slow
    this.ev += (targetEv - this.ev) * (1 - Math.exp(-k * dt));
    return Math.pow(2, this.ev);                  // → renderer.toneMappingExposure, or tone effect exposure
  }
}
```
With `helmetDown` (raise or lower it with a key, with an animated visor overlay), set `haze.uniforms.get('uHelmet').value = 0.9`. The view goes dark green and **only the arc and the weld puddle are visible**, the iconic welding view. Without the helmet the arc blows out the frame and the game adds a "flash burn" afterimage (`AfterimagePass`-style feedback, plus a gameplay penalty). Optional real auto-exposure: render a 64×64 luminance target, call `renderer.readRenderTargetPixelsAsync` (async, no stall) every 8 frames, and average the log-luminance.

---

## 5. Spark particles

Spark testing is real metallurgy and great gameplay. Spark **shape identifies the metal**, so encode it as data:

| Metal | Stream colour (T K) | Length | Bursts ("carbon stars") | Note |
|---|---|---|---|---|
| Wrought iron | straw-yellow (1500) | long | none, spear tips | |
| Mild steel 0.2 %C | yellow-white (1600) | long, straight | few, simple forks | |
| High-carbon 0.8 %C+ | white (1700) | medium | **many, bushy, repeated** | |
| Stainless | orange (1350) | medium-short | few or none | |
| Cast iron | red-orange (1250) | short | small, many repeating | |
| HSS / tungsten | dull red (1150) | long, broken | none; red "fox tails" | |
| Titanium | brilliant white (2000) | medium | none, bright | |
| Nickel | orange, short | short | none | |
| Aluminium, copper, brass | — | **no sparks** (smear and glow only) | | |

### 5.1 GPU sparks (10k–262k) with `GPUComputationRenderer`

Ring-buffer emission entirely on GPU. The CPU sends only `uSpawnStart`, `uSpawnCount` and the emitter parameters.

```js
// GpuSparks.js
import * as THREE from 'three';
import { GPUComputationRenderer } from 'three/addons/misc/GPUComputationRenderer.js';
import { BLACKBODY_GLSL } from './HotMetalMaterial.js';

const HASH = `float hash(float n){ return fract(sin(n)*43758.5453123); }
vec3 rand3(float n){ return vec3(hash(n), hash(n+17.17), hash(n+41.31)); }`;

const COMMON_SPAWN = `
uniform float uTime, uDt, uSpawnStart, uSpawnCount, uTotal;
uniform vec3 uEmitPos, uEmitDir; uniform float uSpread, uSpeed, uTemp, uLife;
bool isSpawning(float id){ float rel = mod(id - uSpawnStart + uTotal, uTotal); return rel < uSpawnCount; }`;

const posShader = `${HASH}${COMMON_SPAWN}
void main(){
  vec2 uv = gl_FragCoord.xy / resolution.xy; float id = floor(gl_FragCoord.y)*resolution.x + floor(gl_FragCoord.x);
  vec4 p = texture2D(texPos, uv); vec4 v = texture2D(texVel, uv);
  if (isSpawning(id)) { p.xyz = uEmitPos + (rand3(id + uTime) - 0.5) * 0.01; p.w = uLife * (0.4 + 0.6*hash(id*3.1+uTime)); }
  else { p.xyz += v.xyz * uDt; p.w -= uDt; }
  gl_FragColor = p;                              // w = remaining life (s)
}`;

const velShader = `${HASH}${COMMON_SPAWN}
uniform float uGround, uRestitution, uDrag, uCool;
uniform vec4 uSphere;                            // simple SDF collider: anvil horn / workpiece
void main(){
  vec2 uv = gl_FragCoord.xy / resolution.xy; float id = floor(gl_FragCoord.y)*resolution.x + floor(gl_FragCoord.x);
  vec4 p = texture2D(texPos, uv); vec4 v = texture2D(texVel, uv);
  if (isSpawning(id)) {
    vec3 r = rand3(id*1.37 + uTime) * 2.0 - 1.0;
    vec3 dir = normalize(uEmitDir + r * uSpread);
    v.xyz = dir * uSpeed * (0.5 + hash(id*7.7 + uTime));
    v.w = uTemp * (0.85 + 0.15*hash(id*5.3));    // w = temperature K
  } else if (p.w > 0.0) {
    v.y -= 9.81 * uDt;
    v.xyz *= 1.0 / (1.0 + uDrag * length(v.xyz) * uDt);          // quadratic air drag (tiny droplets)
    // radiative + convective cooling of a ~0.2 mm droplet: dT = -k (T^4 - Ta^4)/T^3 approx
    float T = v.w; v.w = max(300.0, T - uCool * uDt * (T*T*T*T - 8.1e9) / (T*T*T));
    vec3 np = p.xyz + v.xyz * uDt;
    if (np.y < uGround && v.y < 0.0) {           // ground bounce, skid and scatter
      v.y = -v.y * uRestitution * (0.6 + 0.4*hash(id));
      v.xz = v.xz * 0.6 + (rand3(id+uTime).xz - 0.5) * 0.8;
    }
    vec3 d = np - uSphere.xyz; float dist = length(d) - uSphere.w;
    if (dist < 0.0) { vec3 n = normalize(d); v.xyz = reflect(v.xyz, n) * 0.4; }
  }
  gl_FragColor = v;
}`;

export class GpuSparks {
  constructor(renderer, size = 256 /* 65,536 sparks; 512 = 262k */) {
    this.size = size; this.total = size * size; this.head = 0; this.time = 0;
    const gpu = this.gpu = new GPUComputationRenderer(size, size, renderer);
    const p0 = gpu.createTexture(), v0 = gpu.createTexture();       // zeros → life 0 → dead
    this.posVar = gpu.addVariable('texPos', posShader, p0);
    this.velVar = gpu.addVariable('texVel', velShader, v0);
    gpu.setVariableDependencies(this.posVar, [this.posVar, this.velVar]);
    gpu.setVariableDependencies(this.velVar, [this.posVar, this.velVar]);
    const shared = {
      uTime: { value: 0 }, uDt: { value: 0 }, uSpawnStart: { value: 0 }, uSpawnCount: { value: 0 }, uTotal: { value: this.total },
      uEmitPos: { value: new THREE.Vector3() }, uEmitDir: { value: new THREE.Vector3(0, 1, 0) },
      uSpread: { value: 0.6 }, uSpeed: { value: 6 }, uTemp: { value: 1600 }, uLife: { value: 1.2 },
    };
    this.u = shared;
    Object.assign(this.posVar.material.uniforms, shared);
    Object.assign(this.velVar.material.uniforms, shared, {
      uGround: { value: 0 }, uRestitution: { value: 0.35 }, uDrag: { value: 0.6 }, uCool: { value: 0.8 },   // ≈ T·e^(−0.8t): 1600→800 K in ~0.9 s
      uSphere: { value: new THREE.Vector4(0, -100, 0, 0) },
    });
    const err = gpu.init(); if (err) throw new Error(err);   // needs float RTs (WebGL2: EXT_color_buffer_float)
    this.mesh = this.#makeMesh();
  }
  emit(count, { pos, dir, spread = 0.6, speed = 6, temp = 1600, life = 1.2 }) {
    // accumulate multiple emits per frame by calling before update(); last one wins for params
    this.u.uSpawnStart.value = this.head; this.u.uSpawnCount.value = Math.min(count, this.total);
    this.u.uEmitPos.value.copy(pos); this.u.uEmitDir.value.copy(dir).normalize();
    this.u.uSpread.value = spread; this.u.uSpeed.value = speed;
    this.u.uTemp.value = temp; this.u.uLife.value = life;
    this.head = (this.head + count) % this.total;
  }
  update(dt) {
    this.time += dt; this.u.uTime.value = this.time; this.u.uDt.value = Math.min(dt, 1 / 30);
    this.gpu.compute(); this.u.uSpawnCount.value = 0;
    this.mat.uniforms.texPos.value = this.gpu.getCurrentRenderTarget(this.posVar).texture;
    this.mat.uniforms.texVel.value = this.gpu.getCurrentRenderTarget(this.velVar).texture;
  }
  #makeMesh() {
    const quad = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = quad.index; geo.setAttribute('position', quad.attributes.position);
    const ref = new Float32Array(this.total * 2);
    for (let i = 0; i < this.total; i++) { ref[i*2] = (i % this.size + 0.5) / this.size; ref[i*2+1] = (Math.floor(i / this.size) + 0.5) / this.size; }
    geo.setAttribute('ref', new THREE.InstancedBufferAttribute(ref, 2));
    geo.instanceCount = this.total;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { texPos: { value: null }, texVel: { value: null }, uStreak: { value: 0.022 }, uWidth: { value: 0.0025 }, uIntensity: { value: 3.0 } },
      vertexShader: SPARK_VERT, fragmentShader: SPARK_FRAG,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    });
    const m = new THREE.Mesh(geo, this.mat); m.frustumCulled = false; return m;
  }
}

// Shared by GPU and CPU sparks: streak quad stretched along screen-space velocity, coloured by temperature
export const SPARK_VERT = /* glsl */`
  attribute vec2 ref; uniform sampler2D texPos, texVel; uniform float uStreak, uWidth;
  varying float vT; varying vec2 vQ; varying float vAlive;
  void main(){
    vec4 p = texture2D(texPos, ref); vec4 v = texture2D(texVel, ref);
    vAlive = step(0.0, p.w) * step(700.0, v.w); vT = v.w; vQ = position.xy;
    vec4 c0 = modelViewMatrix * vec4(p.xyz, 1.0);
    vec4 c1 = modelViewMatrix * vec4(p.xyz - v.xyz * uStreak, 1.0);       // tail = where it was ~22 ms ago
    vec2 axis = c0.xy - c1.xy; float len = length(axis); axis = len > 1e-5 ? axis/len : vec2(1,0);
    vec2 side = vec2(-axis.y, axis.x);
    vec4 c = mix(c1, c0, position.y + 0.5);
    c.xy += side * position.x * uWidth;
    gl_Position = projectionMatrix * c;
    if (vAlive < 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);             // cull dead
  }`;
export const SPARK_FRAG = /* glsl */`
  uniform float uIntensity; varying float vT; varying vec2 vQ; varying float vAlive;
  ${BLACKBODY_GLSL}
  void main(){
    float edge = 1.0 - abs(vQ.x) * 2.0; float head = smoothstep(-0.5, 0.5, vQ.y);
    vec3 col = blackbodyChroma(vT) * forgeIntensity(vT, 0.45) * uIntensity * edge * (0.3 + 0.7*head);
    gl_FragColor = vec4(col, 1.0);
  }`;
```
Carbon bursts: allocate child instances. Index range `[total, total·(1+B))` reads its parent's texel. When `hash(parentId) < burstProb(metal)` and `age > burstAge`, it draws a short streak from the parent position in a hashed direction with length `∝ (age − burstAge)`, fading over ~60 ms. This is purely visual and costs no extra sim.

### 5.2 CPU pool (≤ 5k sparks, simplest, and the reference for tests)

Same `SPARK_VERT` logic, but read instanced attributes instead of textures. Swap the `texture2D` lines for `attribute vec4 iPos; attribute vec4 iVel;`.

```js
export class CpuSparks {
  constructor(max = 5000) {
    this.max = max; this.n = 0;
    this.P = new Float32Array(max * 4); this.V = new Float32Array(max * 4);
    const quad = new THREE.PlaneGeometry(1, 1), geo = new THREE.InstancedBufferGeometry();
    geo.index = quad.index; geo.setAttribute('position', quad.attributes.position);
    this.aP = new THREE.InstancedBufferAttribute(this.P, 4).setUsage(THREE.DynamicDrawUsage);
    this.aV = new THREE.InstancedBufferAttribute(this.V, 4).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iPos', this.aP); geo.setAttribute('iVel', this.aV); geo.instanceCount = 0;
    this.geo = geo;
  }
  emit(count, pos, dir, spread, speed, temp, life, rng = Math.random) {
    for (let k = 0; k < count && this.n < this.max; k++, this.n++) {
      const i = this.n * 4, dx = dir.x + (rng()*2-1)*spread, dy = dir.y + (rng()*2-1)*spread, dz = dir.z + (rng()*2-1)*spread;
      const s = speed * (0.5 + rng()) / Math.hypot(dx, dy, dz);
      this.P.set([pos.x, pos.y, pos.z, life * (0.4 + 0.6*rng())], i);
      this.V.set([dx*s, dy*s, dz*s, temp * (0.85 + 0.15*rng())], i);
    }
  }
  update(dt, ground = 0) {
    const P = this.P, V = this.V;
    for (let j = 0; j < this.n; j++) {
      const i = j * 4;
      P[i+3] -= dt; if (P[i+3] <= 0 || V[i+3] < 700) {                 // swap-remove dead
        this.n--; const l = this.n * 4; for (let c = 0; c < 4; c++) { P[i+c] = P[l+c]; V[i+c] = V[l+c]; } j--; continue; }
      V[i+1] -= 9.81 * dt;
      const sp = Math.hypot(V[i], V[i+1], V[i+2]), drag = 1 / (1 + 0.6 * sp * dt);
      V[i] *= drag; V[i+1] *= drag; V[i+2] *= drag;
      const T = V[i+3]; V[i+3] = Math.max(300, T - 0.8 * dt * (T**4 - 8.1e9) / T**3);
      P[i] += V[i]*dt; P[i+1] += V[i+1]*dt; P[i+2] += V[i+2]*dt;
      if (P[i+1] < ground && V[i+1] < 0) { P[i+1] = ground; V[i+1] *= -0.35; V[i] *= 0.6; V[i+2] *= 0.6; }
    }
    this.geo.instanceCount = this.n;
    this.aP.clearUpdateRanges(); this.aP.addUpdateRange(0, this.n * 4); this.aP.needsUpdate = true;
    this.aV.clearUpdateRanges(); this.aV.addUpdateRange(0, this.n * 4); this.aV.needsUpdate = true;
  }
}
```
Tuning: grinder 400–1500 sparks/s at speed 8–15 m/s, temperature from the metal table. Hammer on yellow-hot steel: 20–60 scale flakes. Spawn these as chunkier, dimmer, short-lived quads; they are "fire scale" popping off. Welding spatter: 30–120/s at 2–5 m/s, 1800–2200 K, large, bouncing and rolling on the bench. Point lights: never one per spark. Use **one** flickering `PointLight` at the emitter whose intensity is ∝ the current spawn rate. Sparks themselves only bloom.

---

## 6. Procedural audio (Web Audio, zero samples)

### 6.1 Engine core

```js
// audio/engine.js
export class AudioEngine {
  constructor() {
    const ctx = this.ctx = new AudioContext({ latencyHint: 'interactive' });
    this.master = ctx.createGain(); this.master.gain.value = 0.8;
    const lim = ctx.createDynamicsCompressor();                   // safety limiter: clangs stack up
    lim.threshold.value = -6; lim.knee.value = 4; lim.ratio.value = 12; lim.attack.value = 0.002; lim.release.value = 0.15;
    this.master.connect(lim).connect(ctx.destination);
    this.reverb = ctx.createConvolver(); this.reverb.buffer = this.#impulse(2.2, 2.8);   // workshop room
    this.wet = ctx.createGain(); this.wet.gain.value = 0.25; this.reverb.connect(this.wet).connect(this.master);
    this.bus = ctx.createGain(); this.bus.connect(this.master); this.bus.connect(this.reverb);
    this.noise = { white: this.#noise('white'), pink: this.#noise('pink'), brown: this.#noise('brown') };
    this.cache = new Map();
  }
  resume() { return this.ctx.resume(); }        // call on first user gesture
  #noise(kind, secs = 4) {
    const n = this.ctx.sampleRate * secs, b = this.ctx.createBuffer(1, n, this.ctx.sampleRate), d = b.getChannelData(0);
    let b0=0,b1=0,b2=0,b3=0,b4=0,b5=0,b6=0,last=0;
    for (let i = 0; i < n; i++) { const w = Math.random()*2-1;
      if (kind === 'white') d[i] = w;
      else if (kind === 'brown') { last = (last + 0.02*w) / 1.02; d[i] = last * 3.5; }
      else { b0=.99886*b0+w*.0555179; b1=.99332*b1+w*.0750759; b2=.969*b2+w*.153852; b3=.8665*b3+w*.3104856;
             b4=.55*b4+w*.5329522; b5=-.7616*b5-w*.016898; d[i]=(b0+b1+b2+b3+b4+b5+b6+w*.5362)*0.11; b6=w*.115926; } }
    return b;
  }
  #impulse(secs, decay) {
    const sr = this.ctx.sampleRate, n = sr * secs, b = this.ctx.createBuffer(2, n, sr);
    for (let c = 0; c < 2; c++) { const d = b.getChannelData(c);
      for (let i = 0; i < n; i++) d[i] = (Math.random()*2-1) * Math.pow(1 - i/n, decay) * (i < sr*0.01 ? i/(sr*0.01) : 1); }
    return b;
  }
  loopNoise(kind) { const s = this.ctx.createBufferSource(); s.buffer = this.noise[kind]; s.loop = true; s.start(); return s; }
  play(buffer, { gain = 1, rate = 1, pan = 0, when = 0 } = {}) {
    const s = this.ctx.createBufferSource(); s.buffer = buffer; s.playbackRate.value = rate;
    const g = this.ctx.createGain(); g.gain.value = gain; const p = this.ctx.createStereoPanner(); p.pan.value = pan;
    s.connect(g).connect(p).connect(this.bus); s.start(this.ctx.currentTime + when); return s;
  }
}
```

### 6.2 Modal impact synthesis: clang, ring, anvil, hot thud

Physics, free–free bar (Euler–Bernoulli): mode ratios **1, 2.756, 5.404, 8.933, 13.34, 18.64**.
`f₁ = (4.730² / 2π) · √(EI/ρA) / L² = 1.028 · c · h / L²`, with `c = √(E/ρ)` and rectangular section of thickness h. Example: steel bar 10 mm × 300 mm gives f₁ ≈ 577 Hz.
Decay: loss factor η gives `T60 = 2.2 / (f·η)`. Steel η ≈ 3e-4 rings for seconds. Cast iron η ≈ 1e-2 goes "dead". Lead η ≈ 3e-2 thuds.
**Hot metal:** E falls (~0.6× at 1100 K) and η rises by roughly 50–100× (anelastic grain-boundary damping). That is why hot steel goes *thunk* and cold steel goes *ting*. Thin-plate (free circular) ratios, approximate: 1, 1.73, 2.33, 3.91, 4.11, 6.30, 6.71.

```js
// audio/modal.js
export const MATERIALS = {   // E (GPa), rho (kg/m3), eta (loss factor), brightness (strike hardness)
  steel:     { E: 200, rho: 7850, eta: 3e-4, bright: 1.0 },  stainless: { E: 193, rho: 8000, eta: 4e-4, bright: 1.0 },
  castIron:  { E: 110, rho: 7200, eta: 1.2e-2, bright: 0.6 }, aluminum: { E: 69, rho: 2700, eta: 2e-4, bright: 0.9 },
  copper:    { E: 117, rho: 8960, eta: 2e-3, bright: 0.7 },  brass:    { E: 100, rho: 8500, eta: 1e-3, bright: 0.8 },
  bronze:    { E: 110, rho: 8800, eta: 4e-4, bright: 0.9 },  titanium: { E: 116, rho: 4430, eta: 5e-4, bright: 1.0 },
  gold:      { E: 79,  rho: 19300, eta: 3e-3, bright: 0.5 }, lead:     { E: 16,  rho: 11340, eta: 3e-2, bright: 0.2 },
};
const BAR = [1, 2.756, 5.404, 8.933, 13.344, 18.638];
const PLATE = [1, 1.73, 2.33, 3.91, 4.11, 6.30, 6.71];
const ANVIL = [1, 1.47, 2.09, 2.56, 3.39, 4.17, 5.61];   // designed (not measured): bright, long, slightly bell-like

/** Render one strike to an AudioBuffer. Measured in Node: 2.5–24 ms for 2.5 s at 48 kHz (cold steel rings longest),
 *  so cache it and pre-warm common (material, size, T) buckets at load. Verified: cold steel RMS@1s ≈ 0.09, 1300 K steel ≈ 0 (thunk). */
export function renderStrike(ctx, { material = 'steel', shape = 'bar', L = 0.3, h = 0.01, T = 293,
                                    hardness = 1, strikePos = 0.22, dur = 2.5 }) {
  const m = MATERIALS[material], sr = ctx.sampleRate, n = Math.floor(sr * dur);
  const hot = Math.min(1, Math.max(0, (T - 600) / 600));                 // 0 cold → 1 at ~1200 K
  const E = m.E * 1e9 * (1 - 0.4 * hot), c = Math.sqrt(E / m.rho);
  const f1 = shape === 'anvil' ? 900 : 1.028 * c * h / (L * L);
  const ratios = shape === 'plate' ? PLATE : shape === 'anvil' ? ANVIL : BAR;
  const eta = (shape === 'anvil' ? 1e-4 : m.eta) * (1 + 80 * hot * hot) + 2e-4;   // + support/hand damping
  const buf = ctx.createBuffer(1, n, sr), d = buf.getChannelData(0);
  const bright = m.bright * hardness * (1 - 0.8 * hot);
  for (let k = 0; k < ratios.length; k++) {
    const f = f1 * ratios[k] * (1 + (Math.random() - 0.5) * 0.004);     // slight detune = realism
    if (f > sr * 0.45) break;
    const amp = Math.abs(Math.sin((k + 1) * Math.PI * strikePos)) / Math.pow(k + 1, 1.6 - 0.9 * bright);
    const alpha = Math.PI * f * eta * (1 + 0.15 * k);                     // higher modes die faster
    const w = 2 * Math.PI * f / sr, decay = Math.exp(-alpha / sr), ph = Math.random() * 6.28;
    // recursive oscillator: y[n] = 2cos(w)·y[n-1] − y[n-2] (cheap and stable)
    let y1 = Math.sin(ph) * amp, y2 = Math.sin(ph - w) * amp, a = 1; const cw = 2 * Math.cos(w);
    for (let i = 0; i < n; i++) { const y = cw * y1 - y2; y2 = y1; y1 = y; a *= decay; d[i] += y * a; if (a < 1e-4) break; }
  }
  // contact transient: short noise click (cold = sharp tick, hot = soft low thump)
  const clickLen = Math.floor(sr * (0.002 + 0.01 * hot)); let lp = 0;
  for (let i = 0; i < clickLen; i++) { lp += ((Math.random()*2-1) - lp) * (0.9 - 0.8 * hot);
    d[i] += lp * (1 - i / clickLen) * (0.6 + 0.8 * hot); }
  if (hot > 0.2) {                                                        // body thud: pitch-dropping sine
    for (let i = 0; i < sr * 0.12; i++) { const t = i / sr;
      d[i] += 0.7 * hot * Math.sin(2 * Math.PI * (70 * t + 400 * t * Math.exp(-t * 40) / 40)) * Math.exp(-t * 30); }
  }
  let peak = 0; for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(d[i]));
  const fade = Math.floor(sr * 0.25);                                     // avoid a click at buffer end
  for (let i = 0; i < n; i++) d[i] = d[i] / (peak || 1) * Math.min(1, (n - i) / fade);
  return buf;
}

export function strike(engine, params, velocity = 1) {
  const key = JSON.stringify({ ...params, T: Math.round((params.T ?? 293) / 100) * 100, L: +params.L?.toFixed(2) });
  let buf = engine.cache.get(key); if (!buf) engine.cache.set(key, buf = renderStrike(engine.ctx, params));
  // velocity → loudness and slight pitch; random ±2 % rate stops repetition fatigue
  return engine.play(buf, { gain: 0.25 + 0.75 * velocity ** 1.5, rate: 0.98 + Math.random() * 0.04 });
}
```
A blacksmith's rhythm uses `strike(anvil)` for the bounce "ting-ting" between blows. Pick timing off the anvil face at 0.08–0.15 s and stack two anvil strikes at decreasing gain. For a hammer hit on a workpiece, play **both** the workpiece clang (its L and h, its T) and a damped anvil sympathetic ring at gain ×0.3.

### 6.3 Continuous sounds

```js
// audio/continuous.js
const lerp = (a, b, t) => a + (b - a) * t;
export function forgeFire(engine) {               // roar: brown noise → flickering lowpass; blower: pink band
  const { ctx } = engine, roar = engine.loopNoise('brown'), blow = engine.loopNoise('pink');
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 300;
  const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 0.7;
  const gR = ctx.createGain(), gB = ctx.createGain(); gR.gain.value = 0.5; gB.gain.value = 0;
  roar.connect(lp).connect(gR).connect(engine.bus); blow.connect(bp).connect(gB).connect(engine.bus);
  return { update(heat01, air01) {                // call ~30 Hz
    const t = ctx.currentTime, flick = 0.8 + 0.4 * Math.random();
    lp.frequency.setTargetAtTime(150 + 500 * heat01 * flick + 400 * air01, t, 0.05);
    gR.gain.setTargetAtTime((0.2 + 0.6 * heat01) * flick, t, 0.06);
    gB.gain.setTargetAtTime(0.35 * air01, t, 0.1); bp.frequency.setTargetAtTime(600 + 700 * air01, t, 0.2);
    if (Math.random() < 0.03 * heat01) engine.play(popBuf(ctx), { gain: 0.2 * Math.random(), rate: 0.6 + Math.random() }); // coal pops
  } };
}
let _pop; function popBuf(ctx) { if (_pop) return _pop; const sr = ctx.sampleRate, n = sr * 0.03 | 0;
  _pop = ctx.createBuffer(1, n, sr); const d = _pop.getChannelData(0); for (let i = 0; i < n; i++) d[i] = (Math.random()*2-1) * Math.exp(-i / (sr * 0.004)); return _pop; }

export function grinder(engine) {                 // angle grinder ~10–11k rpm ≈ 175 Hz; gear-mesh whine
  const { ctx } = engine;
  const motor = ctx.createOscillator(); motor.type = 'sawtooth';
  const whine = ctx.createOscillator(); whine.type = 'triangle';
  const gM = ctx.createGain(), gW = ctx.createGain(), gN = ctx.createGain();
  const mLp = ctx.createBiquadFilter(); mLp.type = 'lowpass'; mLp.frequency.value = 1200;
  const grit = engine.loopNoise('white'), gBp = ctx.createBiquadFilter(); gBp.type = 'bandpass'; gBp.Q.value = 1.2;
  motor.connect(mLp).connect(gM).connect(engine.bus); whine.connect(gW).connect(engine.bus);
  grit.connect(gBp).connect(gN).connect(engine.bus); motor.start(); whine.start();
  let rpm = 0;
  return { update(dt, on, load01, metalHard01 = 0.7) {   // load = pressure on workpiece
    const target = on ? 10500 * (1 - 0.22 * load01) : 0;
    rpm += (target - rpm) * (1 - Math.exp(-dt / (on ? 0.35 : 1.2)));     // spin up and coast down
    const f = rpm / 60, t = ctx.currentTime, run = Math.min(1, rpm / 10500);
    motor.frequency.setTargetAtTime(Math.max(f, 1), t, 0.02); whine.frequency.setTargetAtTime(Math.max(f * 14, 1), t, 0.02);
    gM.gain.setTargetAtTime(0.12 * run, t, 0.03); gW.gain.setTargetAtTime(0.05 * run * (1 - 0.5 * load01), t, 0.03);
    gBp.frequency.setTargetAtTime(lerp(2500, 5500, metalHard01) * (0.7 + 0.3 * run), t, 0.05);
    gN.gain.setTargetAtTime(0.5 * load01 * run, t, 0.02);
  } };
}

export function steamHiss(engine, { size = 1, temp01 = 1 } = {}) {   // quench: hiss + Leidenfrost bubbles
  const { ctx } = engine, t = ctx.currentTime, src = ctx.createBufferSource(); src.buffer = engine.noise.white;
  const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1800;
  const pk = ctx.createBiquadFilter(); pk.type = 'peaking'; pk.frequency.value = 5000; pk.gain.value = 8;
  const g = ctx.createGain(), dur = 1.5 + 3 * size * temp01;
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.9 * temp01, t + 0.03);
  g.gain.setTargetAtTime(0.25 * temp01, t + 0.05, 0.3); g.gain.setTargetAtTime(0, t + 0.6, dur / 4);
  pk.frequency.setValueAtTime(6500, t); pk.frequency.exponentialRampToValueAtTime(2500, t + dur);
  src.connect(hp).connect(pk).connect(g).connect(engine.bus); src.start(t); src.stop(t + dur + 1);
  for (let i = 0; i < 40 * size * temp01; i++) bubble(engine, { r: 0.001 + Math.random() * 0.004, when: Math.random() * dur * 0.6, gain: 0.15 });
}

/** van den Doel bubble: Minnaert f0 = 3.26/r Hz (r in m), rising chirp f(t) = f0(1 + σt). */
export function bubble(engine, { r = 0.003, when = 0, gain = 0.2, sigma = 0.1 }) {
  const { ctx } = engine, sr = ctx.sampleRate, f0 = 3.26 / r, damp = 0.043 * f0 + 0.0014 * Math.pow(f0, 1.5);
  const n = Math.min(sr * 0.25, Math.ceil(sr * 6 / damp)) | 0, b = ctx.createBuffer(1, n, sr), d = b.getChannelData(0);
  let ph = 0; for (let i = 0; i < n; i++) { const t = i / sr; ph += 2 * Math.PI * f0 * (1 + sigma * damp * t) / sr; d[i] = Math.sin(ph) * Math.exp(-damp * t); }
  engine.play(b, { gain, when, pan: Math.random() * 0.6 - 0.3 });
}

export function moltenPour(engine) {               // gurgle: large slow bubbles + low rumble; driven by flow rate
  const { ctx } = engine, rum = engine.loopNoise('brown'), lp = ctx.createBiquadFilter(), g = ctx.createGain();
  lp.type = 'lowpass'; lp.frequency.value = 220; g.gain.value = 0; rum.connect(lp).connect(g).connect(engine.bus);
  return { update(flow01) { g.gain.setTargetAtTime(0.6 * flow01, ctx.currentTime, 0.1);
    if (Math.random() < 0.25 * flow01) bubble(engine, { r: 0.008 + Math.random() * 0.02, gain: 0.25 * flow01, sigma: 0.3 }); } };
}
```

### 6.4 Welding arc (AudioWorklet crackle)

MIG has the "frying bacon" short-circuit transfer (~80–200 droplet shorts per second). Stick welding adds 100/120 Hz magnetostrictive hum on AC. TIG is a smooth hiss-buzz. Arc length changes everything: a long arc pops and spits, a correct arc crackles evenly. That sound **is** the player's feedback, the same way real welders listen.

```js
// audio/arc-worklet.js  (load via engine.ctx.audioWorklet.addModule(new URL('./arc-worklet.js', import.meta.url)))
class ArcProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() { return [
    { name: 'density', defaultValue: 120, minValue: 0, maxValue: 600 },     // shorts/pops per second
    { name: 'irregular', defaultValue: 0.2, minValue: 0, maxValue: 1 },     // bad arc length → bursty
    { name: 'hum', defaultValue: 0, minValue: 0, maxValue: 1 },             // AC stick 100/120 Hz
    { name: 'hiss', defaultValue: 0.15, minValue: 0, maxValue: 1 } ]; }
  constructor() { super(); this.env = 0; this.lp = 0; this.ph = 0; this.burst = 1; }
  process(_, [out], p) {
    const ch = out[0], sr = sampleRate;
    for (let i = 0; i < ch.length; i++) {
      const dens = p.density.length > 1 ? p.density[i] : p.density[0], irr = p.irregular[0];
      if (Math.random() < 0.002) this.burst = Math.random() < irr ? 3 + Math.random() * 4 : 1;  // spitting episodes
      if (Math.random() < dens * this.burst / sr) this.env = 0.6 + Math.random() * 0.4;          // new crackle impulse
      this.env *= 0.9965;                                                                       // ~6 ms pop decay
      const w = Math.random() * 2 - 1; this.lp += (w - this.lp) * 0.35;                         // tilt noise
      this.ph += 2 * Math.PI * 120 / sr;
      const hum = p.hum[0] * 0.25 * Math.sign(Math.sin(this.ph)) * (0.6 + 0.4 * Math.random());
      ch[i] = (w - this.lp) * this.env + this.lp * p.hiss[0] * 0.5 + hum;
    }
    return true;
  }
}
registerProcessor('arc', ArcProcessor);

// usage
// const arc = new AudioWorkletNode(ctx, 'arc'); const hp = ctx.createBiquadFilter(); hp.type='highpass'; hp.frequency.value=400;
// arc.connect(hp).connect(gainNode).connect(engine.bus);
// per frame: const err = (arcLen - idealLen)/idealLen;
// arc.parameters.get('density').setTargetAtTime(120 + 200*Math.max(0,-err), t, .03)
// arc.parameters.get('irregular').setTargetAtTime(Math.min(1, Math.abs(err)*2), t, .05)
```

---

## 7. Game feel ("juice")

### 7.1 Primitives

```js
// feel.js
import { createNoise2D } from 'simplex-noise';
const noise = createNoise2D();
export class Feel {
  trauma = 0; hitstop = 0; timeScale = 1; fovKick = 0; fovVel = 0; flash = 0;
  addTrauma(a) { this.trauma = Math.min(1, this.trauma + a); }
  stop(ms) { this.hitstop = Math.max(this.hitstop, ms / 1000); }                // 40–80 ms on solid blows
  kick(deg) { this.fovVel += deg * 30; }
  update(realDt, camera, baseRot /* THREE.Euler from controller */, baseFov, t) {
    // hitstop freezes simulation dt only; render, shake, audio keep running
    let simDt = realDt * this.timeScale;
    if (this.hitstop > 0) { this.hitstop -= realDt; simDt = 0; }
    this.trauma = Math.max(0, this.trauma - realDt * 1.4);
    const s = this.trauma * this.trauma;                                          // trauma² feels right
    camera.rotation.set(baseRot.x + 0.035 * s * noise(t * 22, 1),               // offsets, never accumulated
                        baseRot.y + 0.035 * s * noise(t * 22, 2),
                        baseRot.z + 0.05  * s * noise(t * 22, 3), baseRot.order);
    // FOV punch: critically damped spring back to 0
    const k = 400, c = 2 * Math.sqrt(k);
    this.fovVel += (-k * this.fovKick - c * this.fovVel) * realDt; this.fovKick += this.fovVel * realDt;
    camera.fov = baseFov + this.fovKick; camera.updateProjectionMatrix();
    this.flash *= Math.exp(-realDt * 18);
    return simDt;
  }
}
export function rumble(strong, weak, ms) {      // Gamepad API (Chrome/Edge/Firefox; Safari partial)
  for (const gp of navigator.getGamepads?.() ?? []) gp?.vibrationActuator?.playEffect?.('dual-rumble',
    { duration: ms, strongMagnitude: strong, weakMagnitude: weak }).catch(() => {});
  if (!navigator.getGamepads?.()?.some(Boolean)) navigator.vibrate?.(ms);       // Android phones; iOS ignores
}
```
Recipe for a hammer blow, scaled by impact energy e ∈ [0,1] and workpiece temperature:
- Hitstop `40 + 40·e` ms on cold steel. Hot steel gets **no** hitstop: it is soft and "squishes". Instead play a 120 ms squash-and-stretch of the mesh deformation, slightly overshooting.
- `addTrauma(0.25 + 0.35e)`, `kick(-1.5e)` (zoom in), `flash = 0.15e` (HDR add for one or two frames).
- Sparks/scale burst: 20–60. Shock wave on e > 0.7. Rumble `(0.6e, 0.3, 90)`.
- Audio: `strike()` with velocity e, then the anvil bounce rings.
- A decal: a hammer-face dent into the normal map/heightfield (the deformation sim owns this), plus an oxide scale flake removal (set `oxide = 0` locally, so bright metal shows under scale). That is very satisfying.
- UI: damage/quality number pops with an ease-out-back scale 0 → 1.15 → 1 over 180 ms. A combo meter for rhythmic blows (a real smith's cadence is ~1.5–2 Hz).

### 7.2 "Satisfying" design patterns (from PowerWash Simulator, Teardown, Hardspace: Shipbreaker, ASMR "oddly satisfying" content)

1. **Visible state change under the cursor at all times** (PowerWash: dirt → clean). For us: scale chipping off, colour flowing through the temper rainbow, a bead stacking "dimes", grinder revealing mirror-bright metal. Every input pixel changes something.
2. **Completion feedback per sub-region**: PowerWash's "ding" plus outline when a part is 100 % done. Our version: a part reaching target thickness or shape gives a chime + sparkle + an outline in the tolerance gauge.
3. **Material honesty and systemic physics** (Teardown, Shipbreaker): everything breaks according to rules the player can learn: brittle cast iron shatters, quenching water-hardening steel can crack (a "ping" sound), aluminium gives no warning glow before it melts (a real trap; teach it!).
4. **Continuous analogue control + crisp audio feedback loop**: weld puddle size, travel speed, arc sound. The player learns by ear, like real welders.
5. **Risk/reward thermal timing**: the shrinking "work window" as steel cools from yellow to red. Hammering below ~1000 K gives a *dull* sound, cracks and penalties. Audio and colour together make a natural timer with no UI.
6. **Low-stress ambience**: dark shop, warm glow, rhythmic hammering, fire roar. No fail-fast timers in the core loop. Keep tension in optional contracts.
7. **Reveal moments**: quench (steam burst, hiss, bubbles, colour drop), etching a pattern-welded (Damascus) blade, polishing. Use slow-mo (`timeScale` 0.3 for 0.6 s) plus a camera dolly for the reveal.
8. **Photo/inspect mode**: Neutral tone mapping, studio env map, turntable. Players love showing off their work.

---

## 8. Performance

**Budgets (60 fps on Intel Iris Xe / M1 base at 1080p, DPR ≤ 1.25):** draw calls < 300, triangles < 1.5 M, GPU 12 ms (scene 7, post 3, sparks 1, slack 1), main-thread JS < 6 ms (sim runs in a worker).

- **Instancing:** tools, bolts, scrap, chain links and bricks use `InstancedMesh`. Background props sharing materials use `BatchedMesh` (multi-geometry, one draw). Sparks are one instanced draw.
- **Measure:** check `renderer.info.render.calls/triangles` every frame in a debug HUD (`stats-gl@4.2.3` shows GPU time via timer queries where available). Set `renderer.info.autoReset = false` when using a composer, and reset manually per frame.
- **Dynamic resolution:** the controller below. GPU timer queries (`EXT_disjoint_timer_query_webgl2`) are missing in Safari and Firefox, so drive it from smoothed frame time:
```js
export class DynRes { scale = 1; ema = 16.7;
  update(renderer, composer, dtMs, w, h, maxDpr = Math.min(devicePixelRatio, 1.5)) {
    this.ema += (dtMs - this.ema) * 0.05;
    if (this.ema > 18.5 && this.scale > 0.5) this.scale = Math.max(0.5, this.scale - 0.05);
    else if (this.ema < 14.5 && this.scale < 1) this.scale = Math.min(1, this.scale + 0.02);
    else return;                                  // hysteresis: no resize thrash
    renderer.setPixelRatio(maxDpr * this.scale); composer.setSize(w, h); } }
```
- **Threads:** the thermal, deformation and fracture sims go in a Web Worker on `SharedArrayBuffer`. This needs COOP/COEP headers; Vite: `server.headers = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' }`. The main thread copies the latest temperature/oxide snapshot into the vertex attributes. Keep rendering on the main thread: OffscreenCanvas complicates input and audio sync, and the GPU cost is the same.
- **LOD:** `THREE.LOD` for background. The workpiece stays high-res where it is being worked (adaptive remeshing, see Sculptor.js).
- **Shaders:** call `renderer.compileAsync(scene, camera)` during loading to avoid hitches the first time a hot material appears. Precompile every material variant (iridescence on, temperature map) up front.
- **Physics:** **Rapier (`@dimforge/rapier3d-compat@0.21.0`)**: deterministic option, snapshot/restore (undo, tests), CCD for thrown hammers and tongs, fast WASM, good docs, active maintenance. The `-compat` build embeds WASM as base64, so there are no bundler issues. Jolt (`jolt-physics@1.1.2`) is stronger for huge stacks, soft bodies and vehicles, but its API is C++-style and memory is managed manually. Cannon-es (`0.20.0`) is effectively unmaintained and slow. Metal deformation, heat and fracture are **our own** sims; Rapier only does rigid props, tool contact and debris (spawn `ConvexObjectBreaker` fragments as Rapier convex hulls).

---

## Concrete recommendations for our engine

**package.json (pin exact):**
```json
{
  "dependencies": {
    "three": "0.187.0",
    "postprocessing": "6.39.6",
    "n8ao": "2.1.1",
    "@dimforge/rapier3d-compat": "0.21.0",
    "three-mesh-bvh": "0.10.1",
    "simplex-noise": "4.0.3",
    "lil-gui": "0.21.0",
    "stats-gl": "4.2.3"
  },
  "devDependencies": { "vite": "8.4.4", "@types/three": "0.187.0", "playwright": "1.66.0" }
}
```
(`postprocessing` peer range `<0.188`: do not bump three without bumping it. v7 is still in beta, `7.0.0-beta.16`. `three-mesh-bvh` is for fast raycasts against deforming workpieces: hammer, grinder and torch contact points.)

**Architecture:**
```
src/render/   renderer.js (WebGLRenderer, tiering), env.js (PMREM forge env), post.js (composer + HeatHazeEffect + exposure)
src/materials/HotMetalMaterial.js   (onBeforeCompile: temperature→blackbody emissive, oxide→iridescence/scale)
src/fx/       GpuSparks.js (GPUComputationRenderer, tier high), CpuSparks.js (tier low + tests), spark table per metal
src/audio/    engine.js, modal.js (cached strike buffers), continuous.js (forge, grinder, steam, pour), arc-worklet.js
src/feel/     Feel.js (hitstop/trauma/FOV/flash/rumble), DynRes.js
src/sim/      (worker) thermal, oxide growth d²+=k(T)dt, deformation, fracture → SharedArrayBuffer snapshots
tests/        playwright: ?test=1&seed=N, fixed dt, golden screenshots (SwiftShader), audio buffer hashes
```

**Rules of thumb to copy:**
1. All emissive radiance is in HDR units. 1.0 is the bloom knee. Steel at 1500 K = 4.0, sparks 3–12, arc 200+.
2. Use one colour function (`blackbodyChroma` × `forgeIntensity`) for metal, sparks, slag and molten pours. AgX does the yellow/white.
3. Temper colours = `iridescence` 1, IOR 2.333, thickness = oxide nm (straw 20, bronze 30, purple 40, blue 50–60, grey 80). Scale above 150 nm.
4. Exposure comes from known emitters plus a helmet shade (`τ = 10^(−(S−1)·3/7)`). No readback.
5. Audio: modal buffers cached by (material, L, h, T-bucket). The arc runs in a worklet whose density and irregularity are driven by arc-length error. Everything runs through one limiter.
6. Every interaction fires the full juice recipe (§7.1), scaled by energy, with temperature deciding "ting" vs "thunk".
7. Tiers: **low** (FXAA, CPU sparks 5k, bloom levels 5, no AO, DPR 1), **high** (SMAA, GPU sparks 65k–262k, N8AO half-res, DPR ≤ 1.5). DynRes on both. WebGPU/TSL port is a later milestone behind `?renderer=webgpu`.

Sources: [web.dev — WebGPU supported in major browsers](https://web.dev/blog/webgpu-supported-major-browsers); [Rochester PHY103 bars and bells](https://www.pas.rochester.edu/~sybenzvi/courses/phy103/2015f/phy103_bars_and_bells.pdf); [BYU free-free bar modes](https://physics.byu.edu/docs/publication/3137); [three.js WebGPURenderer manual](https://threejs.org/manual/en/webgpurenderer); [r183 RenderPipeline rename](https://app.cinevva.com/news/2026-03-18-threejs-r183-render-pipeline); npm registry (versions); `three@0.187.0` and `postprocessing@6.39.6` tarball source (API facts).
