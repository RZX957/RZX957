// Physically based incandescence.
// Planck's law is sampled at three wavelengths that approximate the sRGB primaries
// (R 610nm, G 550nm, B 465nm). The *ratios* between the channels give the true
// chromaticity of a glowing body; the absolute radiance spans ~7 orders of magnitude
// between 500°C and 1300°C, so it is compressed with a power curve for display.
// A sensor-like Draper point (~480-525°C, first visible dull red) falls out naturally.
//
//   lnB(λ,T) = -5 ln λ - ln(exp(C2/(λT)) - 1)      (C1 constant cancels in ratios)
//   C2 = h c / k = 0.014388 m·K
//
import * as THREE from 'three';

const C2 = 0.014388;
const LR = 610e-9, LG = 550e-9, LB = 465e-9;
const CHROMA_EXP = 0.8;    // slight perceptual warm->yellow shift (eye adaptation)
const RADIANCE_EXP = 0.35; // dynamic range compression
const REF_K = 1273.15;     // 1000°C maps to intensity 1

function lnPlanck(lambda, T) {
  const x = C2 / (lambda * T);
  const lnDen = x > 20 ? x : Math.log(Math.expm1(x));
  return -5 * Math.log(lambda) - lnDen;
}
const LN_REF = lnPlanck(LR, REF_K);

/** Linear-RGB incandescent emission for a temperature in °C. Returns {r,g,b} (HDR). */
export function blackbody(tempC, out = new THREE.Color(), gain = 1) {
  const T = tempC + 273.15;
  if (tempC < 380) return out.setRGB(0, 0, 0);
  const lr = lnPlanck(LR, T), lg = lnPlanck(LG, T), lb = lnPlanck(LB, T);
  const intensity = Math.exp(RADIANCE_EXP * (lr - LN_REF)) * gain;
  const g = Math.pow(Math.exp(lg - lr), CHROMA_EXP);
  const b = Math.pow(Math.exp(lb - lr), CHROMA_EXP);
  return out.setRGB(intensity, g * intensity, b * intensity);
}

/** Normalised colour only (max channel = 1), handy for lights. */
export function blackbodyChroma(tempC, out = new THREE.Color()) {
  blackbody(Math.max(tempC, 400), out);
  const m = Math.max(out.r, out.g, out.b, 1e-6);
  return out.multiplyScalar(1 / m);
}

/** Smith's colour names (dim workshop light). */
export const HEAT_NAMES = [
  [0, 'Cold'], [200, 'Warm'], [430, 'Black heat'], [525, 'Faint red'], [630, 'Blood red'],
  [700, 'Dark cherry'], [760, 'Cherry red'], [840, 'Bright cherry'], [900, 'Orange'],
  [1000, 'Bright orange'], [1090, 'Yellow'], [1200, 'Bright yellow'], [1300, 'White / welding heat'],
  [1450, 'Sparkling white'],
];
export function heatName(tempC) {
  let n = HEAT_NAMES[0][1];
  for (const [t, name] of HEAT_NAMES) if (tempC >= t) n = name;
  return n;
}

// GLSL version — identical maths, include in any shader.
export const BLACKBODY_GLSL = /* glsl */`
float fw_lnPlanck(float lambda, float T) {
  float x = 0.014388 / (lambda * T);
  float lnDen = x > 20.0 ? x : log(exp(x) - 1.0);
  return -5.0 * log(lambda) - lnDen;
}
// tempC in Celsius -> HDR linear rgb
vec3 fw_blackbody(float tempC) {
  if (tempC < 380.0) return vec3(0.0);
  float T = tempC + 273.15;
  float lr = fw_lnPlanck(610e-9, T);
  float lg = fw_lnPlanck(550e-9, T);
  float lb = fw_lnPlanck(465e-9, T);
  float lnRef = ${LN_REF.toFixed(6)};
  float I = exp(${RADIANCE_EXP.toFixed(3)} * (lr - lnRef));
  float g = pow(exp(lg - lr), ${CHROMA_EXP.toFixed(3)});
  float b = pow(exp(lb - lr), ${CHROMA_EXP.toFixed(3)});
  // fade-in near the Draper point so the first glow is gradual
  float fade = smoothstep(380.0, 560.0, tempC);
  return vec3(1.0, g, b) * I * fade;
}
`;

// Thin-film oxide (temper / heat-tint) colours for clean steel, keyed by the peak
// temperature reached. Sourced from classic tempering charts (see research/02, 05).
export const TEMPER_STOPS = [
  [150, [0.80, 0.80, 0.80]],   // bright metal (no film) - multiplier on base
  [200, [0.98, 0.90, 0.60]],   // pale straw
  [220, [0.95, 0.80, 0.42]],   // straw
  [240, [0.85, 0.60, 0.25]],   // dark straw / bronze
  [255, [0.70, 0.40, 0.18]],   // brown
  [265, [0.62, 0.28, 0.30]],   // purple-brown
  [275, [0.45, 0.18, 0.45]],   // purple
  [290, [0.18, 0.20, 0.62]],   // dark blue
  [310, [0.22, 0.38, 0.75]],   // blue
  [330, [0.45, 0.60, 0.80]],   // light blue
  [360, [0.55, 0.58, 0.60]],   // grey
  [450, [0.38, 0.38, 0.40]],   // dull grey oxide
];
export const TEMPER_GLSL = /* glsl */`
vec3 fw_temperTint(float peakC) {
  vec3 c = vec3(1.0);
  ${TEMPER_STOPS.map((s, i) => {
    if (i === 0) return `if (peakC < ${s[0].toFixed(1)}) return vec3(1.0);`;
    const p = TEMPER_STOPS[i - 1];
    const pc = i === 1 ? '1.0,1.0,1.0' : p[1].map(v => (v / 0.8).toFixed(3)).join(',');
    const cc = s[1].map(v => (v / 0.8).toFixed(3)).join(',');
    return `if (peakC < ${s[0].toFixed(1)}) return mix(vec3(${pc}), vec3(${cc}), (peakC - ${p[0].toFixed(1)}) / ${(s[0] - p[0]).toFixed(1)});`;
  }).join('\n  ')}
  return vec3(${TEMPER_STOPS[TEMPER_STOPS.length - 1][1].map(v => (v / 0.8).toFixed(3)).join(',')});
}
`;
