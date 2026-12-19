// GRIND station — belt-grinder / buffing polish simulation.
//
// Surface state per texel (research/04 §5.4, research/06 §2.2):
//   layer 1 = deepest surviving scratches  (amplitude a1, direction θ1, grit g1)
//   layer 2 = scratches of the current grit (amplitude a2, direction θ2)
//   scale (mill scale 0..1), burn (peak temperature °C → temper tint), smudge (compound residue)
// "Each grit must remove the previous grit's scratches": a finer grit removes deeper scratches
// slowly (rate ∝ √(Ra_new/Ra_old)), so you SEE the old cross-scratches survive until you
// have worked every texel — the core polish gameplay. Roughness follows the grit table
// (80 → 0.55, 220 → 0.34, 600 → 0.18, 1200 → 0.10, rouge → 0.022 GGX).
//
// Heat: explicit 2-D conduction on a coarse grid over the blade,
//   ∂T/∂t = α∇²T + q/(ρ·c·t) − h_c(T − T_air),   α = k/(ρ·c)
// friction heat q ≈ η·μ·F·v_belt / A_contact. Low-k metals (stainless, titanium) concentrate
// heat → burn marks (temper colours) appear fast where you dwell; copper/silver spread it.
import * as THREE from 'three';
import { TEMPER_GLSL, BLACKBODY_GLSL } from '../core/blackbody.js';

export const GRITS = [
  { label: 'mill', rough: 0.70, amp: 0.55, freq: 260, cut: 0, heat: 0, sparks: 0, scale: 0 },
  { label: '80', rough: 0.55, amp: 1.0, freq: 700, cut: 1.0, heat: 1.0, sparks: 1.0, scale: 1.0 },
  { label: '220', rough: 0.34, amp: 0.55, freq: 1500, cut: 0.8, heat: 1.1, sparks: 0.5, scale: 0.3 },
  { label: '600', rough: 0.18, amp: 0.28, freq: 3000, cut: 0.65, heat: 1.25, sparks: 0.18, scale: 0.08 },
  { label: '1200', rough: 0.10, amp: 0.13, freq: 5200, cut: 0.55, heat: 1.35, sparks: 0.05, scale: 0.03 },
  { label: 'Compound', rough: 0.022, amp: 0.0, freq: 8000, cut: 0.5, heat: 1.7, sparks: 0, scale: 0.0 },
];
export const SIZE = new THREE.Vector2(0.23, 0.052); // blade bounding rect (m)
const W = 256, H = 64, GW = 46, GH = 11;

/** Drop-point knife blank outline (metres, origin bottom-left of SIZE rect). */
export function bladeShape() {
  const s = new THREE.Shape();
  s.moveTo(0.006, 0.015);
  s.lineTo(0.085, 0.013);
  s.quadraticCurveTo(0.089, 0.005, 0.099, 0.004);
  s.lineTo(0.165, 0.0045);
  s.quadraticCurveTo(0.208, 0.008, 0.226, 0.027);
  s.quadraticCurveTo(0.205, 0.044, 0.165, 0.048);
  s.lineTo(0.092, 0.048);
  s.lineTo(0.085, 0.041);
  s.lineTo(0.006, 0.038);
  s.quadraticCurveTo(0.0, 0.0265, 0.006, 0.015);
  for (const hx of [0.028, 0.058]) {
    const h = new THREE.Path();
    h.absarc(hx, 0.0265, 0.0042, 0, Math.PI * 2, true);
    s.holes.push(h);
  }
  return s;
}

export function bladeGeometry(thick = 0.0045) {
  const shape = bladeShape();
  const g = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: true, bevelThickness: 0.0007, bevelSize: 0.0007, bevelSegments: 2, curveSegments: 20 });
  g.translate(-SIZE.x / 2, -SIZE.y / 2, -thick / 2);
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + SIZE.x / 2) / SIZE.x, (p.getY(i) + SIZE.y / 2) / SIZE.y);
  uv.needsUpdate = true;
  g.computeVertexNormals();
  return g;
}

function blankMask(shape) {
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.beginPath();
  const pts = shape.getPoints(40);
  pts.forEach((p, i) => { const x = p.x / SIZE.x * W, y = p.y / SIZE.y * H; i ? g.lineTo(x, y) : g.moveTo(x, y); });
  g.closePath(); g.fill();
  g.globalCompositeOperation = 'destination-out';
  for (const h of shape.holes) {
    g.beginPath(); h.getPoints(24).forEach((p, i) => { const x = p.x / SIZE.x * W, y = p.y / SIZE.y * H; i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.fill();
  }
  const d = g.getImageData(0, 0, W, H).data;
  const m = new Uint8Array(W * H);
  let n = 0;
  for (let i = 0; i < W * H; i++) if (d[i * 4 + 3] > 128) { m[i] = 1; n++; }
  return { m, n };
}

export class PolishSurface {
  constructor(metal) {
    this.W = W; this.H = H;
    const N = W * H;
    this.a1 = new Float32Array(N); this.th1 = new Float32Array(N); this.g1 = new Uint8Array(N);
    this.a2 = new Float32Array(N); this.th2 = new Float32Array(N);
    this.scale = new Float32Array(N); this.burn = new Float32Array(N); this.smudge = new Float32Array(N);
    this.T = new Float32Array(GW * GH); this.T2 = new Float32Array(GW * GH);
    this.texA = new THREE.DataTexture(new Uint8Array(N * 4), W, H, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.texB = new THREE.DataTexture(new Uint8Array(N * 4), W, H, THREE.RGBAFormat, THREE.UnsignedByteType);
    for (const t of [this.texA, this.texB]) { t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter; t.generateMipmaps = false; }
    const mk = blankMask(bladeShape());
    this.mask = mk.m; this.maskN = mk.n;
    this.grit = 1;
    this.setMetal(metal);
    this.reset();
  }

  setMetal(metal) {
    this.metal = metal;
    this.alpha = metal.k / (metal.density * metal.cp);         // thermal diffusivity m²/s
    this.rhoCT = metal.density * metal.cp * 0.0045;             // areal heat capacity J/m²K
    this.hardK = Math.min(2.4, Math.max(0.55, Math.pow(450 / metal.uts, 0.35))); // softer polishes faster
    this.tintK = metal.heatTint || metal.hardenable || metal.austenitize || metal.spark ? 1.0 : (metal.noScale ? 0.0 : 0.55);
  }

  reset() {
    const N = W * H;
    for (let i = 0; i < N; i++) {
      this.a1[i] = 1; this.th1[i] = Math.random() * 0.4 + 0.1; this.g1[i] = 0;
      this.a2[i] = 0; this.th2[i] = Math.PI / 2; this.scale[i] = this.metal.noScale ? 0.0 : 1.0;
      this.burn[i] = 20; this.smudge[i] = 0;
    }
    this.T.fill(20);
    this.grit = 1;
    this.dirty = true;
    this.upload();
  }

  /** Switch grit: fold the current-grit layer into layer 1 where it is the deeper one. */
  setGrit(gi) {
    if (gi === this.grit) return;
    const N = W * H;
    for (let i = 0; i < N; i++) {
      const d1 = this.a1[i] * GRITS[this.g1[i]].amp, d2 = this.a2[i] * GRITS[this.grit].amp;
      if (this.a2[i] > 0.02 && (d2 >= d1 || this.a1[i] < 0.03)) { this.a1[i] = this.a2[i]; this.th1[i] = this.th2[i]; this.g1[i] = this.grit; }
      this.a2[i] = 0;
    }
    this.grit = gi;
    this.dirty = true;
  }

  /**
   * Belt contact. off = (piece centre − belt centre) / piece length, tilt (rad) = rotation of the
   * piece in its own plane relative to the belt, bandW = belt width / piece length, pressure 0..1.
   * Across-belt coordinate of a texel (piece-length units): x_b = (u−½)·cos t − v·(h/l)·sin t − off.
   * Returns {removed, contact} for sparks / sound.
   */
  grind(dt, off, tilt, bandW, pressure, beltSpeedK) {
    const gr = GRITS[this.grit];
    const ct = Math.cos(tilt), st = Math.sin(tilt);
    // scratch direction in piece space: belt runs along belt-y → piece angle = π/2 − tilt
    let th = Math.PI / 2 - tilt; th = ((th % Math.PI) + Math.PI) % Math.PI;
    const asp = SIZE.y / SIZE.x;
    const k = gr.cut * pressure * this.hardK * beltSpeedK * dt * 1.7;
    let removed = 0, contact = 0;
    const spread = 0.5 * asp * Math.abs(st) / ct + bandW * 0.7 / ct;
    const x0 = Math.max(0, Math.floor((0.5 + off / ct - spread) * W)), x1 = Math.min(W - 1, Math.ceil((0.5 + off / ct + spread) * W));
    for (let y = 0; y < H; y++) {
      const vy = (y + 0.5) / H - 0.5;
      for (let x = x0; x <= x1; x++) {
        const i = y * W + x;
        if (!this.mask[i]) continue;
        // distance across the belt (belt frame x′) in units of piece length
        const xb = ((x + 0.5) / W - 0.5) * ct - vy * asp * st - off;
        const c = 1 - Math.min(1, Math.max(0, (Math.abs(xb) - bandW * 0.5) / (bandW * 0.15)));
        if (c <= 0) continue;
        contact += c;
        const r = k * c;
        if (this.scale[i] > 0) {
          const ds = Math.min(this.scale[i], r * (0.6 + 2.6 * gr.scale));
          this.scale[i] -= ds; removed += ds;
          if (this.scale[i] > 0.15) continue;
        }
        // remove old deeper scratches (finer grit = slower), lay down current grit's
        const g1 = this.g1[i];
        const ease = g1 >= this.grit ? 3.0 : Math.sqrt(gr.rough / GRITS[g1].rough) * 1.1 + 0.3;
        const d1 = Math.min(this.a1[i], r * ease);
        this.a1[i] -= d1; removed += d1 * GRITS[g1].amp;
        this.a2[i] += (1 - this.a2[i]) * Math.min(1, r * 3.2);
        this.th2[i] = th;
        // abrasion removes thin oxide (temper) films
        if (this.burn[i] > 20) this.burn[i] -= (this.burn[i] - 20) * Math.min(1, r * 2.2 * (gr.cut));
        if (this.grit === 5) this.smudge[i] = Math.min(1, this.smudge[i] + r * 1.6);
        else this.smudge[i] = Math.max(0, this.smudge[i] - r * 3);
      }
    }
    // frictional heat into the thermal grid: q = η μ F v / A  (game-scaled ×10)
    const qHeat = 0.3 * 0.5 * (28 * pressure) * (25 * beltSpeedK) / (0.05 * 0.045) * gr.heat * 10; // W/m²
    const dTdt = qHeat / this.rhoCT;
    for (let gy = 0; gy < GH; gy++) {
      const vy = (gy + 0.5) / GH - 0.5;
      for (let gx = 0; gx < GW; gx++) {
        const xb = ((gx + 0.5) / GW - 0.5) * ct - vy * asp * st - off;
        const c = 1 - Math.min(1, Math.max(0, (Math.abs(xb) - bandW * 0.5) / (bandW * 0.3)));
        if (c > 0) this.T[gy * GW + gx] += dTdt * c * dt;
      }
    }
    this.dirty = true;
    return { removed, contact: contact / (bandW * W * H * 0.6) };
  }

  /** Conduction + convection; records peak temperature (temper film) per texel. */
  thermal(dt, quench = 0) {
    const dx = SIZE.x / GW;
    const a = this.alpha / (dx * dx);
    const n = Math.max(1, Math.ceil(a * dt / 0.2));
    const h = dt / n;
    const hc = 0.02 + quench * 6;     // convective loss (fan) /s, quench dunk ≫
    let maxT = 20;
    for (let s = 0; s < n; s++) {
      const T = this.T, T2 = this.T2;
      for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
        const i = y * GW + x, t = T[i];
        const l = T[x > 0 ? i - 1 : i], r = T[x < GW - 1 ? i + 1 : i];
        const u = T[y > 0 ? i - GW : i], d = T[y < GH - 1 ? i + GW : i];
        T2[i] = t + h * (a * (l + r - 2 * t) + a * 0.25 * (u + d - 2 * t)) - h * hc * (t - 20);
      }
      this.T = T2; this.T2 = T;
    }
    for (let i = 0; i < GW * GH; i++) if (this.T[i] > maxT) maxT = this.T[i];
    this.maxT = maxT;
    if (maxT > 150) {
      // burn peak per texel from the bilinear-ish nearest cell
      for (let y = 0; y < H; y++) {
        const gy = Math.min(GH - 1, (y / H * GH) | 0);
        for (let x = 0; x < W; x++) {
          const i = y * W + x; if (!this.mask[i]) continue;
          const t = this.T[gy * GW + Math.min(GW - 1, (x / W * GW) | 0)];
          if (t > this.burn[i]) { this.burn[i] = t; this.dirty = true; }
        }
      }
    }
    return maxT;
  }

  wipe(u0, u1) {
    const x0 = Math.max(0, Math.floor(u0 * W)), x1 = Math.min(W, Math.ceil(u1 * W));
    for (let y = 0; y < H; y++) for (let x = x0; x < x1; x++) this.smudge[y * W + x] = 0;
    this.dirty = true;
  }

  upload() {
    if (!this.dirty) return;
    this.dirty = false;
    const A = this.texA.image.data, B = this.texB.image.data;
    const N = W * H;
    for (let i = 0; i < N; i++) {
      const j = i * 4;
      A[j] = this.a1[i] * 255; A[j + 1] = this.th1[i] / Math.PI * 255; A[j + 2] = this.g1[i] * 51; A[j + 3] = this.a2[i] * 255;
      B[j] = this.th2[i] / Math.PI * 255; B[j + 1] = this.scale[i] * 255; B[j + 2] = Math.min(255, (this.burn[i] - 20) * 0.5); B[j + 3] = this.smudge[i] * 255;
    }
    this.texA.needsUpdate = true; this.texB.needsUpdate = true;
  }

  /** Roughness of a texel as the shader sees it. */
  roughAt(i) {
    const r = Math.max(this.a1[i] * GRITS[this.g1[i]].rough, this.a2[i] * GRITS[this.grit].rough, GRITS[5].rough);
    return r + (0.82 - r) * this.scale[i];
  }

  /** Scoring statistics over the blade face. */
  stats() {
    let mirror = 0, burnt = 0, scaleLeft = 0, rSum = 0, scratchLeft = 0, n = 0;
    for (let i = 0; i < W * H; i++) {
      if (!this.mask[i]) continue;
      n++;
      const r = this.roughAt(i);
      rSum += r;
      const left = this.g1[i] < this.grit ? this.a1[i] * GRITS[this.g1[i]].amp : 0;
      if (r < 0.06 && this.scale[i] < 0.05 && left < 0.03) mirror++;
      if (this.burn[i] > 205) burnt++;
      if (this.scale[i] > 0.2) scaleLeft++;
      if (this.g1[i] < this.grit && this.a1[i] * GRITS[this.g1[i]].amp > 0.04) scratchLeft++;
    }
    return { mirror: mirror / n, burnt: burnt / n, scaleLeft: scaleLeft / n, meanRough: rSum / n, scratchLeft: scratchLeft / n };
  }

  /** Coverage of the current grit (fraction of face where it dominates) for HUD progress. */
  coverage() {
    let c = 0, n = 0;
    for (let i = 0; i < W * H; i += 3) {
      if (!this.mask[i]) continue; n++;
      if (this.scale[i] < 0.15 && (this.a1[i] < 0.08 || this.g1[i] >= this.grit) && (this.a2[i] > 0.6 || this.g1[i] === this.grit)) c++;
    }
    return c / Math.max(1, n);
  }

  /** Draw the face map into a 2D canvas (HUD). */
  drawMap(ctx2d, img, cx, bandW, tilt, pressing) {
    const d = img.data;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x, j = ((H - 1 - y) * W + x) * 4;
        if (!this.mask[i]) { d[j] = 14; d[j + 1] = 14; d[j + 2] = 16; d[j + 3] = 255; continue; }
        const r = this.roughAt(i);
        const shine = Math.pow(1 - Math.min(1, r / 0.7), 2.2);
        let R = 40 + 215 * shine, G = 44 + 211 * shine, B = 52 + 203 * shine;
        if (this.scale[i] > 0.1) { R *= 0.45; G *= 0.48; B *= 0.6; }
        const sc = this.a1[i] * GRITS[this.g1[i]].amp;
        if (this.g1[i] < this.grit && sc > 0.03) { const k = Math.min(1, sc * 4) * (((x + y) & 3) < 2 ? 1 : 0.55); R = R * (1 - k) + 255 * k; G = G * (1 - k) + 120 * k; B = B * (1 - k) + 40 * k; }   // leftover coarser scratches (orange hatch)
        if (this.burn[i] > 200) { const b = Math.min(1, (this.burn[i] - 200) / 120); R = R * (1 - b) + 60 * b; G = G * (1 - b) + 90 * b; B = B * (1 - b) + 255 * b; }
        if (this.smudge[i] > 0.1) { const s = this.smudge[i] * 0.8; R *= 1 - s; G *= 1 - s; B *= 1 - s; }
        d[j] = R; d[j + 1] = G; d[j + 2] = B; d[j + 3] = 255;
      }
    }
    ctx2d.putImageData(img, 0, 0);
    // belt band
    ctx2d.save();
    ctx2d.translate(cx * W, H / 2);
    ctx2d.rotate(-tilt * (SIZE.x / SIZE.y) * 0.25);
    ctx2d.strokeStyle = pressing ? 'rgba(255,170,60,0.95)' : 'rgba(255,255,255,0.45)';
    ctx2d.lineWidth = 2;
    ctx2d.strokeRect(-bandW * W / 2, -H / 2 - 2, bandW * W, H + 4);
    ctx2d.restore();
  }
}

// ---------------------------------------------------------------------------------------
// Polish material: MeshPhysicalMaterial (GGX + env) with the surface state driving per-pixel
// roughness, procedural scratch grooves (normal perturbation), anisotropy along the scratch
// direction, mill scale, temper tint (thin-film oxide), and compound smudge.
export function createPolishMaterial(metal, surf) {
  const f0 = new THREE.Color().setRGB(...metal.pbr.f0);
  const mat = new THREE.MeshPhysicalMaterial({ color: f0, metalness: 1, roughness: 0.5, anisotropy: 1.0, envMapIntensity: 1.0 });
  const u = {
    uSA: { value: surf.texA }, uSB: { value: surf.texB },
    uSize: { value: SIZE.clone() }, uGrit: { value: 1 },
    uRough: { value: GRITS.map((g) => g.rough) }, uAmp: { value: GRITS.map((g) => g.amp) }, uFreq: { value: GRITS.map((g) => g.freq) },
    uScaleColor: { value: new THREE.Color().setRGB(...(metal.scaleColor || [0.1, 0.1, 0.1])) },
    uTintK: { value: surf.tintK }, uGlint: { value: 0 },
  };
  mat.userData.uniforms = u;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 fwObjN; varying vec2 fwUv;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nfwObjN = normal; fwUv = uv;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 fwObjN; varying vec2 fwUv;
uniform sampler2D uSA, uSB; uniform vec2 uSize; uniform float uGrit, uTintK, uGlint;
uniform float uRough[6]; uniform float uAmp[6]; uniform float uFreq[6];
uniform vec3 uScaleColor;
${TEMPER_GLSL}
${BLACKBODY_GLSL}
float fw_h1(float x){ return fract(sin(x * 127.1 + 3.7) * 43758.5453); }
float fw_vn1(float x){ float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(fw_h1(i), fw_h1(i + 1.0), f); }
float fw_h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
// parallel abrasive grooves: random depth per line, lines start/stop along their length
float fw_scr(vec2 p, vec2 d, float freq, float seed) {
  vec2 n = vec2(-d.y, d.x);
  float s = dot(p, n) * freq;
  float id = floor(s), f = fract(s);
  float depth = fw_h1(id + seed);
  depth *= depth;
  depth *= smoothstep(0.25, 0.75, fw_vn1(dot(p, d) * freq * 0.03 + id * 7.13 + seed));
  float g = max(0.0, 1.0 - abs(f - 0.5) * (2.0 + 6.0 * fw_h1(id * 1.7 + seed)));
  return depth * g * g;
}
vec2 fw_grad(vec2 p, float th, float freq, float seed) {
  vec2 d = vec2(cos(th), sin(th)); vec2 n = vec2(-d.y, d.x);
  float e = 0.18 / freq;
  float g = (fw_scr(p + n * e, d, freq, seed) - fw_scr(p - n * e, d, freq, seed));
  return n * g;
}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
float fwFace = step(0.6, fwObjN.z);
vec4 fwA = texture2D(uSA, fwUv);
vec4 fwB = texture2D(uSB, fwUv);
int fwG1 = int(floor(fwA.b * 5.0 + 0.5));
int fwG2 = int(uGrit + 0.5);
float fwA1 = fwA.r, fwA2 = fwA.a;
float fwTh1 = fwA.g * 3.14159, fwTh2 = fwB.r * 3.14159;
float fwScale = fwB.g * fwFace;
float fwBurn = 20.0 + fwB.b * 2.0 * 255.0;
float fwSmudge = fwB.a * fwFace;
if (fwFace < 0.5) { fwA1 = 0.0; fwA2 = 1.0; fwG2 = 2; fwTh2 = 0.0; fwBurn = 20.0; }
vec2 fwP = fwUv * uSize;
float fwR1 = fwA1 * uRough[fwG1], fwR2 = fwA2 * uRough[fwG2];
float fwRough = max(max(fwR1, fwR2), uRough[5]);
// scratch grooves: fade when finer than a pixel (anisotropy carries it there)
float fwF1 = uFreq[fwG1], fwF2 = uFreq[fwG2];
float fwPx1 = length(fwidth(fwP)) * fwF1, fwPx2 = length(fwidth(fwP)) * fwF2;
vec2 fwGr = fw_grad(fwP, fwTh1, fwF1, 1.3) * fwA1 * uAmp[fwG1] * (1.0 - smoothstep(0.25, 0.9, fwPx1))
          + fw_grad(fwP, fwTh2, fwF2, 5.1) * fwA2 * uAmp[fwG2] * (1.0 - smoothstep(0.25, 0.9, fwPx2));
fwGr *= (1.0 - fwScale) * (1.0 - fwSmudge * 0.7);
// dominant scratch direction → anisotropy
float fwD1 = fwA1 * uAmp[fwG1], fwD2 = fwA2 * uAmp[fwG2];
float fwTh = fwD1 > fwD2 ? fwTh1 : fwTh2;
float fwAn = clamp((fwRough - 0.025) * 2.2, 0.0, 0.9) * (1.0 - fwScale);
vec2 fwAniso = vec2(cos(fwTh), sin(fwTh)) * fwAn;
// mill scale, temper film, compound residue
diffuseColor.rgb *= mix(vec3(1.0), fw_temperTint(fwBurn), uTintK * (1.0 - fwScale));
float fwN = fw_h2(floor(fwP * 900.0));
diffuseColor.rgb = mix(diffuseColor.rgb, uScaleColor * (0.6 + 0.7 * fwN), fwScale);
diffuseColor.rgb *= mix(1.0, 0.07, fwSmudge * 0.92);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(fwRough, 0.85, fwScale);
roughnessFactor = mix(roughnessFactor, 0.55, fwSmudge);`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
metalnessFactor = mix(metalnessFactor, 0.25, fwScale);
metalnessFactor = mix(metalnessFactor, 0.35, fwSmudge);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
normal = normalize(normal + (tbn[0] * fwGr.x + tbn[1] * fwGr.y) * 1.6);`)
      .replace('vec2 anisotropyV = anisotropyVector;', 'vec2 anisotropyV = fwAniso;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance += vec3(1.0, 0.95, 0.85) * uGlint * (1.0 - fwRough * 4.0) * fwFace * pow(max(0.0, sin(fwP.x * 30.0 - uGlint * 20.0)), 40.0);`);
  };
  mat.customProgramCacheKey = () => 'fw-polish';
  return mat;
}
