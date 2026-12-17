// Hot-metal surface shader: MeshPhysicalMaterial (GGX metal BRDF, env reflections,
// shadows) extended via onBeforeCompile with a per-vertex `heat` attribute:
//   heat.x = temperature °C        -> physically based blackbody emission
//   heat.y = scale / oxide 0..1    -> dark, rough, non-metallic mill scale (patchy noise)
//   heat.z = peak temper temp °C   -> thin-film oxide interference tint (straw..blue..grey)
//   heat.w = polish 0..1           -> roughness reduction, mirror finish
// Optional uniform-driven damascus / Widmanstätten pattern for patterned metals.
import * as THREE from 'three';
import { BLACKBODY_GLSL, TEMPER_GLSL } from './blackbody.js';

export const NOISE_GLSL = /* glsl */`
float fw_hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float fw_noise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(fw_hash(i + vec3(0,0,0)), fw_hash(i + vec3(1,0,0)), f.x),
                 mix(fw_hash(i + vec3(0,1,0)), fw_hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(fw_hash(i + vec3(0,0,1)), fw_hash(i + vec3(1,0,1)), f.x),
                 mix(fw_hash(i + vec3(0,1,1)), fw_hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fw_fbm(vec3 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * fw_noise(p); p *= 2.03; a *= 0.5; } return s; }
`;

/**
 * @param {object} metal  entry from METALS
 * @param {object} [opts] { pattern: 0|1|2, patternScale, glowGain, map params }
 */
export function createHotMetalMaterial(metal, opts = {}) {
  const f0 = new THREE.Color().setRGB(...metal.pbr.f0); // working space = linear
  const mat = new THREE.MeshPhysicalMaterial({
    color: f0,
    metalness: 1.0,
    roughness: metal.pbr.rough,
    envMapIntensity: 1.0,
    specularIntensity: 1.0,
  });
  const uniforms = {
    uScaleColor: { value: new THREE.Color().setRGB(...(metal.scaleColor || [0.1, 0.1, 0.1])) },
    uGlowGain: { value: opts.glowGain ?? (metal.noGlow ? 0.4 : 2.4) },
    uPattern: { value: opts.pattern ?? (metal.pattern || 0) },
    uPatternScale: { value: opts.patternScale ?? 60.0 },
    uPatternLayers: { value: opts.patternLayers ?? 64.0 },
    uEtch: { value: opts.etch ?? 0.0 },
    uTime: { value: 0 },
    uHeatTint: { value: metal.heatTint || metal.hardenable || metal.austenitize ? 1.0 : 0.6 },
    uNoScale: { value: metal.noScale ? 1.0 : 0.0 },
    uRough0: { value: metal.pbr.rough },
  };
  mat.userData.uniforms = uniforms;
  mat.userData.metal = metal;

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    const useRest = !!opts.rest;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec4 heat;
${useRest ? 'attribute vec3 restPos;' : ''}
varying vec4 vHeat;
varying vec3 vObjPos;
varying vec3 vRest;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vHeat = heat;
vObjPos = ${useRest ? 'vec3(restPos.x, restPos.y * 0.02, restPos.z * 0.02)' : 'position'};
vRest = ${useRest ? 'restPos' : 'position * 25.0'};`);

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec4 vHeat;
varying vec3 vObjPos;
varying vec3 vRest;
uniform vec3 uScaleColor;
uniform float uGlowGain, uPattern, uPatternScale, uPatternLayers, uEtch, uTime, uHeatTint, uNoScale, uRough0;
${NOISE_GLSL}
${BLACKBODY_GLSL}
${TEMPER_GLSL}
float fw_scaleMask() {
  float s = clamp(vHeat.y, 0.0, 1.0) * (1.0 - uNoScale);
  if (s <= 0.0) return 0.0;
  float n = fw_fbm(vObjPos * 90.0) ;
  // patchy coverage: thin scale is spotty, thick scale covers everything
  return smoothstep(1.0 - s * 1.25, 1.05 - s * 1.25 + 0.25, n + s * 0.35);
}
float fw_pattern() {
  if (uPattern < 0.5) return 0.0;
  // vRest = material coordinates: x = rest arc length (m), y/z = normalised section coords (-0.5..0.5)
  vec3 q = vec3(vRest.x * uPatternScale, vRest.y, vRest.z);
  float warp = fw_fbm(vec3(q.x * 0.6, q.z * 2.0, q.y)) - 0.5;
  float layers;
  if (uPattern < 1.5) {
    // pattern-welded layers stacked through the thickness, wavy from hammering
    // hammer waviness cuts the layer stack at the surface -> woodgrain contour ladder
    float wav = warp * (2.0 + uPatternLayers * 0.22) + sin(q.x * 1.7 + q.z * 3.0) * (0.6 + uPatternLayers * 0.03)
              + (fw_fbm(vec3(q.x * 3.0, q.z * 9.0, 1.7)) - 0.5) * uPatternLayers * 0.08;
    layers = sin(3.14159 * ((q.y + 0.5) * uPatternLayers + wav));
  } else {
    // Widmanstätten: interlocking kamacite plates at three orientations
    vec3 p = vec3(q.x, q.y * 8.0, q.z * 8.0) * 1.4;
    float a = abs(sin(dot(p, vec3(0.8, 0.5, 0.3)) * 3.0 + warp * 3.0));
    float b = abs(sin(dot(p, vec3(-0.4, 0.8, 0.45)) * 3.0 + warp * 2.0));
    float c = abs(sin(dot(p, vec3(0.3, -0.5, 0.8)) * 3.0 + warp * 2.5));
    layers = min(a, min(b, c)) * 2.0 - 0.35 + (fw_noise(p * 4.0) - 0.5) * 0.3;
  }
  return layers;
}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
float fwScale = fw_scaleMask();
float fwPat = fw_pattern();
// etched pattern: nickel-rich layers stay bright, carbon layers go dark grey
diffuseColor.rgb *= mix(1.0, mix(0.22, 1.08, smoothstep(-0.55, 0.55, fwPat)), uEtch * step(0.5, uPattern));
// thin-film temper / heat tint on clean metal
vec3 fwTint = fw_temperTint(vHeat.z);
diffuseColor.rgb *= mix(vec3(1.0), fwTint, uHeatTint * (1.0 - fwScale));
diffuseColor.rgb = mix(diffuseColor.rgb, uScaleColor * (0.7 + 0.6 * fw_noise(vObjPos * 400.0)), fwScale);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
float fwPolish = clamp(vHeat.w, 0.0, 1.0);
roughnessFactor = mix(roughnessFactor, 0.035, fwPolish);
roughnessFactor = mix(roughnessFactor, 0.85, fwScale);
roughnessFactor += uEtch * step(0.5, uPattern) * 0.12 * (1.0 - smoothstep(-0.2, 0.2, fwPat));`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
metalnessFactor = mix(metalnessFactor, 0.15, fwScale);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{
  float T = vHeat.x;
  // scale is cooler on its outer face and cracks show brighter metal beneath
  float crack = smoothstep(0.62, 0.7, fw_noise(vObjPos * 160.0 + vec3(0.0, uTime * 0.02, 0.0)));
  float scaleAtten = mix(1.0, mix(0.32, 1.15, crack), fwScale);
  // surface shimmer: convective flicker on very hot metal
  float flick = 1.0 + 0.06 * (fw_noise(vObjPos * 50.0 + vec3(0.0, uTime * 1.7, 0.0)) - 0.5) * smoothstep(900.0, 1300.0, T);
  totalEmissiveRadiance += fw_blackbody(T) * uGlowGain * scaleAtten * flick;
}`);
    mat.userData.shader = shader;
  };
  mat.customProgramCacheKey = () => 'fw-hotmetal';
  return mat;
}

/** Fill a heat attribute uniformly (helper for static props). */
export function addHeatAttribute(geometry, t = 20, scale = 0, temper = 20, polish = 0) {
  const n = geometry.attributes.position.count;
  const arr = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { arr[i * 4] = t; arr[i * 4 + 1] = scale; arr[i * 4 + 2] = temper; arr[i * 4 + 3] = polish; }
  const attr = new THREE.BufferAttribute(arr, 4);
  attr.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('heat', attr);
  return attr;
}

export function tickHotMaterials(materials, time) {
  for (const m of materials) if (m.userData.uniforms) m.userData.uniforms.uTime.value = time;
}
