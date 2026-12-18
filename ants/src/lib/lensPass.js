// ─────────────────────────────────────────────────────────────────────────────
//  lensPass.js — "looking through glass at a miniature world"
//
//  One full-screen pass that combines:
//    • barrel (fisheye) distortion with spectral chromatic aberration
//    • tilt-shift: golden-angle bokeh blur outside a focus band (+ optional depth)
//    • glass layer: smudges, micro-scratches, edge refraction & a specular sheen
//    • circular porthole mask (optional), vignette, film grain, warm grade
//  Works on linear HDR input — put it before OutputPass.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

export const LensShader = {
  name: 'LensShader',
  uniforms: {
    tDiffuse: { value: null },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uTime: { value: 0 },
    uFisheye: { value: 0.35 },        // barrel strength (0 … 1)
    uZoom: { value: 1.0 },            // compensates for distortion crop
    uCA: { value: 0.6 },              // chromatic aberration amount
    uFocusY: { value: 0.5 },          // tilt-shift band centre (0 bottom … 1 top)
    uFocusWidth: { value: 0.12 },     // half-width of the sharp band
    uFocusFalloff: { value: 0.35 },   // distance over which blur ramps to max
    uMaxBlur: { value: 14.0 },        // px at 1080p
    uFocusAngle: { value: 0.0 },      // tilt the focus band (radians)
    uGlass: { value: 0.6 },           // smudges/scratches visibility
    uVignette: { value: 0.9 },
    uGrain: { value: 0.045 },
    uPorthole: { value: 0.0 },        // 0 = full frame, 1 = round lens
    uMouse: { value: new THREE.Vector2(0.5, 0.5) },
    uSaturation: { value: 1.08 },
    uWarm: { value: 0.06 },
    uLoupe: { value: new THREE.Vector3(0.5, 0.5, 0) }, // x, y (uv), enabled 0…1
    uLoupeRadius: { value: 0.16 },    // fraction of screen height
    uLoupeMag: { value: 2.0 },
    uRipple: { value: new THREE.Vector4(0.5, 0.5, -10, 0) }, // x, y, startTime, strength
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
  `,
  fragmentShader: /* glsl */`
    precision highp float;
    uniform sampler2D tDiffuse; uniform vec2 uResolution; uniform float uTime;
    uniform float uFisheye, uZoom, uCA, uFocusY, uFocusWidth, uFocusFalloff, uMaxBlur, uFocusAngle;
    uniform float uGlass, uVignette, uGrain, uPorthole, uSaturation, uWarm; uniform vec2 uMouse;
    uniform vec3 uLoupe; uniform float uLoupeRadius, uLoupeMag; uniform vec4 uRipple;
    varying vec2 vUv;

    float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
    float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
      return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
    float fbm(vec2 p){ float a=0.5, s=0.0; for(int i=0;i<5;i++){ s+=a*noise(p); p*=2.03; a*=0.5; } return s; }

    vec2 barrel(vec2 uv, float k){
      vec2 c = uv - 0.5; float asp = uResolution.x/uResolution.y;
      c.x *= asp; float r2 = dot(c,c);
      c *= (1.0 + k*r2 + k*0.35*r2*r2) / uZoom;
      c.x /= asp; return c + 0.5;
    }

    float blurAmount(vec2 uv){
      vec2 c = uv - vec2(0.5, uFocusY);
      float d = abs(-sin(uFocusAngle)*c.x + cos(uFocusAngle)*c.y);
      return smoothstep(uFocusWidth, uFocusWidth + uFocusFalloff, d);
    }

    // golden-angle bokeh with highlight weighting
    vec3 bokeh(vec2 uv, float radiusPx){
      vec2 px = 1.0 / uResolution;
      vec3 acc = vec3(0.0); float wsum = 0.0;
      const int N = 48; const float GA = 2.39996323;
      float scale = radiusPx * (uResolution.y / 1080.0);
      for (int i = 0; i < N; i++){
        float fi = float(i);
        float r = sqrt((fi + 0.5) / float(N));
        float th = fi * GA;
        vec2 o = vec2(cos(th), sin(th)) * r * scale * px;
        vec3 s = texture2D(tDiffuse, uv + o).rgb;
        float lum = dot(s, vec3(0.299, 0.587, 0.114));
        float w = 1.0 + 4.0 * smoothstep(0.7, 2.5, lum); // bright spots bloom into discs
        acc += s * w; wsum += w;
      }
      return acc / wsum;
    }

    void main(){
      vec2 uv = vUv;
      float asp = uResolution.x/uResolution.y;
      // ── glass-tap ripple (a damped ring travelling outwards)
      float rt = uTime - uRipple.z;
      if (rt > 0.0 && rt < 2.5 && uRipple.w > 0.0) {
        vec2 rd = (uv - uRipple.xy) * vec2(asp, 1.0); float rl = length(rd);
        float wave = sin((rl - rt * 0.55) * 60.0) * exp(-rt * 2.2) * exp(-abs(rl - rt * 0.55) * 18.0);
        uv += (rd / max(rl, 1e-4)) * wave * 0.006 * uRipple.w / vec2(asp, 1.0);
      }
      // ── magnifying loupe
      vec2 ld = (uv - uLoupe.xy) * vec2(asp, 1.0);
      float lr = length(ld) / uLoupeRadius;
      float inLoupe = uLoupe.z * (1.0 - smoothstep(0.985, 1.0, lr));
      float loupeEdge = uLoupe.z * smoothstep(0.80, 1.0, lr) * (1.0 - smoothstep(1.0, 1.02, lr));
      if (inLoupe > 0.0) {
        float m = uLoupeMag * (1.0 - 0.35 * lr * lr);          // stronger at centre → convex lens
        vec2 luv = uLoupe.xy + (uv - uLoupe.xy) / m;
        uv = mix(uv, luv, inLoupe);
      }
      // ── porthole geometry
      vec2 pc = (uv - 0.5) * vec2(asp, 1.0);
      float pr = length(pc);
      float rimR = 0.48;
      float inLens = 1.0 - smoothstep(rimR - 0.004, rimR + 0.004, pr);
      float rim = smoothstep(rimR - 0.07, rimR, pr) * inLens;

      // ── fisheye with spectral CA (3 taps per channel set, sampled at distinct k)
      float k = uFisheye * (1.0 + uPorthole * 0.6) + rim * uPorthole * 0.8;
      float ca = uCA * 0.018 * (0.3 + length(uv-0.5)*1.6);
      vec2 uvR = barrel(uv, k + ca);
      vec2 uvG = barrel(uv, k);
      vec2 uvB = barrel(uv, k - ca);

      float b = blurAmount(uv) * (1.0 - inLoupe);
      float rad = b * uMaxBlur;
      vec3 col;
      if (rad > 0.6) {
        col.r = bokeh(uvR, rad).r;
        col.g = bokeh(uvG, rad).g;
        col.b = bokeh(uvB, rad).b;
      } else {
        col = vec3(texture2D(tDiffuse, uvR).r, texture2D(tDiffuse, uvG).g, texture2D(tDiffuse, uvB).b);
      }
      // outside the distorted frame → dark glass edge
      vec2 e = step(vec2(0.0), uvG) * step(uvG, vec2(1.0));
      col *= e.x * e.y;

      // ── glass layer: smudges (fbm), fingerprints arcs, fine scratches, specular sheen
      float sm = fbm(uv * vec2(asp, 1.0) * 3.0 + 7.1);
      float smudge = smoothstep(0.55, 0.85, sm);
      vec2 fp = (uv - vec2(0.78, 0.28)) * vec2(asp, 1.0);
      float print = smoothstep(0.17, 0.0, length(fp)) * (0.5 + 0.5*sin(length(fp)*420.0 + fbm(fp*30.0)*6.0));
      float scratch = 0.0;
      for (int i = 0; i < 3; i++){
        float fi = float(i);
        vec2 sp = uv * vec2(asp,1.0) * (90.0 + fi*40.0);
        sp = mat2(cos(fi*1.7), -sin(fi*1.7), sin(fi*1.7), cos(fi*1.7)) * sp;
        float line = smoothstep(0.985, 1.0, noise(vec2(sp.x*0.02, sp.y)));
        scratch += line * smoothstep(0.4, 0.8, noise(sp*0.01 + fi));
      }
      vec2 lightDir = normalize(uMouse - 0.5 + vec2(0.001));
      float sheen = pow(max(0.0, 1.0 - abs(dot(uv - 0.5 - lightDir*0.15, vec2(0.7, 0.7)) * 3.2)), 6.0);
      vec3 glassTint = vec3(1.0, 0.96, 0.9);
      float glassAmt = uGlass * (smudge * 0.06 + print * 0.05 + scratch * 0.18 + sheen * 0.05);
      col = mix(col, col * 0.85 + glassTint * 0.35, glassAmt);
      col += glassTint * sheen * 0.035 * uGlass;

      // ── loupe rim: dark bevel, inner glint, outer drop shadow
      if (uLoupe.z > 0.0) {
        vec2 lp = ld / uLoupeRadius;
        float glint = pow(max(0.0, dot(normalize(lp + 1e-4), normalize(vec2(-0.5, 0.85)))), 10.0);
        col *= 1.0 - 0.55 * loupeEdge;
        col += vec3(1.0, 0.9, 0.75) * glint * smoothstep(0.88, 0.98, lr) * (1.0 - smoothstep(0.98, 1.0, lr)) * 0.9 * uLoupe.z;
        float ring = smoothstep(0.985, 1.0, lr) * (1.0 - smoothstep(1.0, 1.035, lr));
        col = mix(col, vec3(0.75, 0.6, 0.42) * 0.35, ring * uLoupe.z);
        float shadow = smoothstep(1.0, 1.02, lr) * (1.0 - smoothstep(1.02, 1.25, lr));
        col *= 1.0 - shadow * 0.45 * uLoupe.z;
      }

      // ── porthole rim (refractive dark brass ring + caustic highlight)
      if (uPorthole > 0.0) {
        float ring = smoothstep(rimR - 0.002, rimR + 0.01, pr);
        float hl = pow(max(0.0, dot(normalize(pc + 1e-4), normalize(vec2(-0.6, 0.8)))), 8.0) * smoothstep(rimR - 0.03, rimR - 0.002, pr) * inLens;
        col = mix(col, col * (1.0 - rim * 0.8), uPorthole);
        col += vec3(1.0, 0.85, 0.6) * hl * 0.6 * uPorthole;
        col = mix(col, vec3(0.018, 0.013, 0.01), ring * uPorthole);
      }

      // ── grade: saturation, warm split-tone
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l), col, uSaturation);
      col *= mix(vec3(1.0), vec3(1.06, 1.0, 0.9), uWarm * 8.0 * smoothstep(0.0, 1.0, l));
      col += vec3(0.010, 0.006, 0.0) * uWarm * 10.0 * (1.0 - smoothstep(0.0, 0.3, l));

      // ── vignette (optical, follows fisheye)
      float v = smoothstep(1.05, 0.25, length((uv - 0.5) * vec2(asp*0.85, 1.0)) * 1.15);
      col *= mix(1.0, v, uVignette);

      // ── grain (luma-weighted, animated)
      float g = hash(uv * uResolution + fract(uTime * 13.7) * 100.0) - 0.5;
      col += g * uGrain * (0.4 + 0.6 * (1.0 - l));

      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }
  `,
};

export class LensPass extends ShaderPass {
  constructor(opts = {}) {
    super(LensShader);
    for (const [k, v] of Object.entries(opts)) if (this.uniforms[k]) this.uniforms[k].value = v;
  }
  setSize(w, h) { this.uniforms.uResolution.value.set(w, h); }
  tick(dt) { this.uniforms.uTime.value += dt; }
  set(name, v) { if (this.uniforms[name]) this.uniforms[name].value = v; }
}
