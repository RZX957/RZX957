// ForgedBar — Lagrangian "spine + cross-section" bar model (research/02 §6.1, §8).
//
// A bar is N stations along a spine. Each station i carries:
//   ds  segment length (m)          a, b  section dims: a = local Y (thickness), b = local Z (width)
//   T   temperature (°C)             sc    mill-scale thickness 0..1
//   pk  temper-film peak temp (°C)   pol   polish 0..1
//   hard martensite fraction 0..1    tw    twist (rad, cumulative)   bend  bend angle (rad)
//   eps accumulated plastic strain   crack 0..1
// Volume a·b·ds is conserved exactly by every blow, twist and fold, so drawing out,
// spreading, tapering and blade curvature come out of the physics, not scripted shapes.
//
// Heat: explicit 1D conduction along the spine (substepped to satisfy dt ≤ 0.4·dx²/α),
// lumped per-station radiation εσ(T⁴−T∞⁴) + convection h(T−T∞) using the real perimeter/
// area ratio, a forge radiant source and quench media with boiling-regime h(T) curves.
import * as THREE from 'three';
import { softness } from '../core/metals.js';

const SIGMA = 5.670e-8;
const K = 28;            // vertices around the section
const SUPER = 10;        // superellipse exponent -> crisp but rounded corners

/** Flow stress (MPa) vs temperature: σ(T) = σ20 · exp(−2.1·T*), T* = (T−20)/(Tm−20).
 *  Fits the research/02 tables (mild steel 450→170 MPa@700°C→92 MPa@1100°C;
 *  copper 145→38 MPa@700°C) within ~10%. Cold work hardens via Hollomon-like term. */
export function flowStress(m, T, eps = 0) {
  const s20 = (m.yield + m.uts) * 0.5;
  const Ts = Math.max(0, Math.min(1, (T - 20) / (m.melt - 20)));
  let s = s20 * Math.exp(-2.1 * Ts);
  const recryst = 0.42 * (m.melt + 273) - 273; // ~0.4 Tm (K)
  if (T < recryst) s *= 1 + Math.min(1.5, eps) * (m.workHarden ?? 0.2) * 2.5;
  return Math.max(4, s);
}

// Quench media heat-transfer coefficient h(T_surface) W/m²K — film boiling (vapour
// jacket / Leidenfrost), nucleate boiling peak, then convection (research/02 §4.2).
export const QUENCH = {
  // film (vapour blanket) -> nucleate boiling peak -> convection. Peak h values from quenchant
  // cooling curves (ISO 9950 probe data, order-of-magnitude): water ~20k, brine ~25k, oil ~4k.
  water: { name: 'Water', Tbath: 25, h: (T) => T > 600 ? 1800 : T > 110 ? 18000 * (0.35 + 0.65 * Math.min(1, (T - 110) / 300)) : 1200, steam: 1 },
  brine: { name: 'Brine', Tbath: 25, h: (T) => T > 700 ? 6000 : T > 110 ? 24000 : 1500, steam: 1.2 },
  oil: { name: 'Canola oil', Tbath: 55, h: (T) => T > 760 ? 1500 : T > 320 ? 4200 : 600, steam: 0.25, flare: true },
};

export class ForgedBar {
  constructor(metal, { N = 160, length = 0.22, a = 0.02, b = 0.02 } = {}) {
    this.N = N;
    this.m = metal;
    const f = () => new Float32Array(N);
    Object.assign(this, { ds: f(), a: f(), b: f(), T: f(), sc: f(), pk: f(), pol: f(), hard: f(), tw: f(), bend: f(), eps: f(), crack: f(), s0: f() });
    this.T2 = f();
    for (let i = 0; i < N; i++) {
      this.ds[i] = length / N; this.a[i] = a; this.b[i] = b; this.T[i] = 20; this.pk[i] = 20;
      this.sc[i] = 0.05; this.s0[i] = (i + 0.5) * length / N;
    }
    this.a0 = a; this.b0 = b; this.L0 = length;
    this.layers = metal.pattern === 1 ? 16 : 0;
    this.blows = 0;
    this.quenchLog = null;
    this.prevCoolRate = new Float32Array(N);
    // station centre positions + frame angle in bar-local space (handle at origin, spine runs to -x)
    this.cx = f(); this.cy = f(); this.phi = f();
    this._buildGeometry();
    this.dirty = true;
  }

  get length() { let L = 0; for (let i = 0; i < this.N; i++) L += this.ds[i]; return L; }
  get volume() { let V = 0; for (let i = 0; i < this.N; i++) V += this.a[i] * this.b[i] * this.ds[i]; return V; }
  get mass() { return this.volume * this.m.density; }
  maxT() { let t = -1e9; for (let i = 0; i < this.N; i++) t = Math.max(t, this.T[i]); return t; }
  meanT() { let t = 0; for (let i = 0; i < this.N; i++) t += this.T[i]; return t / this.N; }

  // ------------------------------------------------------------------ geometry
  _buildGeometry() {
    const N = this.N;
    const ringVerts = N * K;
    const capVerts = 2 * (K + 1);
    const nv = ringVerts + capVerts;
    const g = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(new Float32Array(nv * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.heatAttr = new THREE.BufferAttribute(new Float32Array(nv * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.restAttr = new THREE.BufferAttribute(new Float32Array(nv * 3), 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.posAttr);
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nv * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('heat', this.heatAttr);
    g.setAttribute('restPos', this.restAttr);
    const idx = [];
    for (let i = 0; i < N - 1; i++) for (let k = 0; k < K; k++) {
      const a = i * K + k, b = i * K + (k + 1) % K, c = (i + 1) * K + k, d = (i + 1) * K + (k + 1) % K;
      idx.push(a, c, b, b, c, d);
    }
    // caps: tip (station 0) and handle (station N-1); duplicated ring for crisp normals
    for (let cap = 0; cap < 2; cap++) {
      const base = ringVerts + cap * (K + 1);
      const center = base + K;
      for (let k = 0; k < K; k++) {
        const a = base + k, b = base + (k + 1) % K;
        if (cap === 0) idx.push(center, a, b); else idx.push(center, b, a);
      }
    }
    g.setIndex(idx);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(-0.3, 0, 0), 1.2);
    this.geometry = g;
    // precomputed superellipse unit ring
    this.ringY = new Float32Array(K); this.ringZ = new Float32Array(K);
    for (let k = 0; k < K; k++) {
      const th = (k / K) * Math.PI * 2;
      const c = Math.cos(th), s = Math.sin(th);
      this.ringY[k] = Math.sign(s) * Math.pow(Math.abs(s), 2 / SUPER) * 0.5;
      this.ringZ[k] = Math.sign(c) * Math.pow(Math.abs(c), 2 / SUPER) * 0.5;
    }
  }

  /** Recompute spine + all vertex data. ~5k verts, cheap; call when dirty or heat changes. */
  rebuild() {
    const N = this.N, P = this.posAttr.array, H = this.heatAttr.array, R = this.restAttr.array;
    // spine from handle (i = N-1, origin) toward tip, bending in the local XY plane
    let x = 0, y = 0, phi = 0;
    for (let i = N - 1; i >= 0; i--) {
      const half = this.ds[i] * 0.5;
      x -= Math.cos(phi) * half; y -= Math.sin(phi) * half;
      this.cx[i] = x; this.cy[i] = y; this.phi[i] = phi;
      phi += this.bend[i];
      x -= Math.cos(phi) * half; y -= Math.sin(phi) * half;
    }
    const ringVerts = N * K;
    // bottom-align sections on the side that faces the anvil (roll 0..3), so hammering
    // moves only the top surface like a real bar lying on the face
    let aMax = 0, bMax = 0;
    for (let i = 0; i < N; i++) { aMax = Math.max(aMax, this.a[i]); bMax = Math.max(bMax, this.b[i]); }
    const roll = this.alignRoll ?? -1;
    const writeRing = (base, i, scale) => {
      const offY = roll === 0 ? (this.a[i] - aMax) / 2 : roll === 2 ? (aMax - this.a[i]) / 2 : 0;
      const offZ = roll === 1 ? (bMax - this.b[i]) / 2 : roll === 3 ? (this.b[i] - bMax) / 2 : 0;
      const ph = this.phi[i], cphi = Math.cos(ph), sphi = Math.sin(ph);
      // local frame: tangent t = (-cos, -sin, 0); up n = (-sin, cos, 0); side = (0,0,1)
      const nx = -sphi, ny = cphi;
      const tw = this.tw[i], ct = Math.cos(tw), st = Math.sin(tw);
      const ai = this.a[i] * scale, bi = this.b[i] * scale;
      const tT = this.T[i], sc = this.sc[i], pk = this.pk[i], pol = this.pol[i];
      for (let k = 0; k < K; k++) {
        const ly = this.ringY[k] * ai + offY, lz = this.ringZ[k] * bi + offZ;
        const ry = ly * ct - lz * st, rz = ly * st + lz * ct; // twist about the spine
        const v = base + k;
        P[v * 3] = this.cx[i] + nx * ry; P[v * 3 + 1] = this.cy[i] + ny * ry; P[v * 3 + 2] = rz;
        // corners/edges run a little cooler (more surface per volume)
        const corner = Math.abs(this.ringY[k] * this.ringZ[k]) * 4;
        H[v * 4] = tT - corner * 18 * Math.max(0, (tT - 300) / 1000);
        H[v * 4 + 1] = sc; H[v * 4 + 2] = pk; H[v * 4 + 3] = pol;
        R[v * 3] = this.s0[i]; R[v * 3 + 1] = this.ringY[k]; R[v * 3 + 2] = this.ringZ[k];
      }
    };
    for (let i = 0; i < N; i++) writeRing(i * K, i, 1);
    // caps
    for (let cap = 0; cap < 2; cap++) {
      const i = cap === 0 ? 0 : N - 1;
      const base = ringVerts + cap * (K + 1);
      writeRing(base, i, 1);
      const c = base + K;
      const oY = roll === 0 ? (this.a[i] - aMax) / 2 : roll === 2 ? (aMax - this.a[i]) / 2 : 0;
      const oZ = roll === 1 ? (bMax - this.b[i]) / 2 : roll === 3 ? (this.b[i] - bMax) / 2 : 0;
      P[c * 3] = this.cx[i] - Math.sin(this.phi[i]) * oY; P[c * 3 + 1] = this.cy[i] + Math.cos(this.phi[i]) * oY; P[c * 3 + 2] = oZ;
      // push the cap out to the end of the segment
      const ph = this.phi[i], half = this.ds[i] * 0.5 * (cap === 0 ? 1 : -1);
      for (let k = 0; k <= K; k++) { const v = base + k; P[v * 3] -= Math.cos(ph) * half; P[v * 3 + 1] -= Math.sin(ph) * half; }
      H[c * 4] = this.T[i]; H[c * 4 + 1] = this.sc[i]; H[c * 4 + 2] = this.pk[i]; H[c * 4 + 3] = this.pol[i];
      R[c * 3] = this.s0[i]; R[c * 3 + 1] = 0; R[c * 3 + 2] = 0;
    }
    this.posAttr.needsUpdate = true; this.heatAttr.needsUpdate = true; this.restAttr.needsUpdate = true;
    this.geometry.computeVertexNormals();
    this.dirty = false;
  }

  /** Update only the heat attribute (cheap; geometry unchanged). */
  refreshHeat() {
    const N = this.N, H = this.heatAttr.array;
    for (let i = 0; i < N; i++) {
      const tT = this.T[i], sc = this.sc[i], pk = this.pk[i], pol = this.pol[i];
      const k1 = Math.max(0, (tT - 300) / 1000) * 18;
      for (let k = 0; k < K; k++) {
        const v = i * K + k;
        H[v * 4] = tT - Math.abs(this.ringY[k] * this.ringZ[k]) * 4 * k1;
        H[v * 4 + 1] = sc; H[v * 4 + 2] = pk; H[v * 4 + 3] = pol;
      }
    }
    const base = N * K;
    for (let cap = 0; cap < 2; cap++) {
      const i = cap === 0 ? 0 : N - 1;
      for (let k = 0; k <= K; k++) { const v = base + cap * (K + 1) + k; H[v * 4] = this.T[i]; H[v * 4 + 1] = this.sc[i]; H[v * 4 + 2] = this.pk[i]; H[v * 4 + 3] = this.pol[i]; }
    }
    this.heatAttr.needsUpdate = true;
  }

  /** Station index nearest a bar-local point. */
  stationAt(local) {
    let best = 0, bd = 1e9;
    for (let i = 0; i < this.N; i++) {
      const d = (this.cx[i] - local.x) ** 2 + (this.cy[i] - local.y) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }

  // ------------------------------------------------------------------ thermal
  /**
   * env(i) -> { Tinf, h, forgeT, view }  per-station environment:
   *   Tinf ambient/bath temperature, h convective coefficient, forgeT radiant source °C, view 0..1
   * Returns summary {quenchFlux (W), maxRate}.
   */
  stepThermal(dt, env) {
    const m = this.m, N = this.N;
    const rhoC = m.density * m.cp;
    const alpha = m.k / rhoC;
    let dxMin = 1e9; for (let i = 0; i < N; i++) dxMin = Math.min(dxMin, this.ds[i]);
    const sub = Math.max(1, Math.ceil(dt / (0.4 * dxMin * dxMin / alpha)));
    const h = dt / sub;
    let quenchFlux = 0;
    const T = this.T, T2 = this.T2;
    const envs = new Array(N);
    for (let i = 0; i < N; i++) envs[i] = env(i);
    for (let s = 0; s < sub; s++) {
      for (let i = 0; i < N; i++) {
        const A = this.a[i] * this.b[i];
        const P = 2 * (this.a[i] + this.b[i]) * 0.93;
        const ds = this.ds[i];
        // axial conduction (finite volume, harmonic face areas)
        let q = 0;
        if (i > 0) { const Af = Math.min(A, this.a[i - 1] * this.b[i - 1]); q += m.k * Af * (T[i - 1] - T[i]) / (0.5 * (ds + this.ds[i - 1])); }
        if (i < N - 1) { const Af = Math.min(A, this.a[i + 1] * this.b[i + 1]); q += m.k * Af * (T[i + 1] - T[i]) / (0.5 * (ds + this.ds[i + 1])); }
        const e = envs[i];
        const Tk = T[i] + 273.15, Ta = e.Tinf + 273.15;
        const eps = m.emissivity + (0.85 - m.emissivity) * Math.min(1, this.sc[i] * 1.5 + 0.35);
        let surf = ds * P + ((i === 0 || i === N - 1) ? A : 0);
        let qs = -e.h * (T[i] - e.Tinf) - eps * SIGMA * (Tk ** 4 - Ta ** 4) * (e.submerged ? 0 : 1);
        if (e.forgeT) { const Tf = e.forgeT + 273.15; qs += e.view * 0.9 * SIGMA * (Tf ** 4 - Tk ** 4); }
        if (e.submerged) quenchFlux += e.h * (T[i] - e.Tinf) * ds * P;
        q += qs * surf;
        T2[i] = T[i] + q * h / (rhoC * A * ds);
      }
      T.set(T2);
    }
    // metallurgy that depends on cooling history
    for (let i = 0; i < N; i++) {
      // scale growth: parabolic-ish oxidation, strongly Arrhenius (research/02 §3)
      if (!m.noScale && T[i] > 570) this.sc[i] = Math.min(1, this.sc[i] + dt * 0.022 * Math.exp((T[i] - 1000) / 125));
      // temper film: only shows on clean metal that has stayed below the scale regime
      const heating = !this.prevT || T[i] > this.prevT[i];
      if (heating && T[i] < 620 && this.sc[i] < 0.15 && T[i] > this.pk[i]) this.pk[i] = T[i];
      if (T[i] > 620) this.pk[i] = 20; // re-heated past temper range: colours burn off into scale
      // recovery/recrystallisation: hot metal anneals out its work hardening
      if (T[i] > 0.45 * (m.melt + 273) - 273) this.eps[i] *= Math.exp(-dt * 2);
      // martensite: crossing ~550 °C fast enough from above austenitising temperature
      if (m.hardenable) {
        if (T[i] > (m.austenitize || 800)) { this.hard[i] = 0; this.aust = true; this._wasAust = this._wasAust || new Uint8Array(N); this._wasAust[i] = 1; }
        if (this._wasAust && this._wasAust[i] && T[i] < 550) {
          const rate = (this.prevT ? (this.prevT[i] - T[i]) / dt : 0);
          const crit = m.quench === 'oil' ? 70 : 180; // K/s at the pearlite nose
          this.hard[i] = Math.max(this.hard[i], Math.min(1, Math.max(0, (rate - crit * 0.4) / (crit * 0.6))));
          this._wasAust[i] = 0;
        }
      }
    }
    this.prevT = this.prevT || new Float32Array(N);
    this.prevT.set(T);
    return { quenchFlux };
  }

  // ------------------------------------------------------------------ mechanics
  /**
   * Hammer blow (research/02 §1, §8 blow model):
   *   Δa = η·E·G / (σ_flow · b · L_contact)      reduction of the struck dimension
   *   b' = b·(a/a')^S                             spread (S: 0.4 flat face, 0.12 peen across)
   *   ds' = ds·(a·b)/(a'·b')                      volume conservation -> elongation
   * axis: 'a' struck dimension is local Y (roll 0/180) or 'b' (roll 90/270).
   */
  strike(center, energy, tool, axis, mask) {
    const m = this.m, N = this.N;
    const Lc = tool === 'peen' ? 0.012 : 0.032;
    const S = tool === 'peen' ? 0.12 : 0.40;
    const G = 3.0; // game-time multiplier: ~3 blows of real smithing per click
    let sTot = 0;
    for (let i = 0; i <= center; i++) sTot += this.ds[i];
    sTot -= this.ds[center] * 0.5;
    const res = { moved: 0, cracked: false, minFlow: 1e9, sumT: 0, n: 0, scale: 0, maxT: 0 };
    let s = 0;
    for (let i = 0; i < N; i++) {
      const si = s + this.ds[i] * 0.5; s += this.ds[i];
      const d = (si - sTot) / (Lc * 0.5);
      const kern = Math.exp(-d * d * 1.4);
      if (kern < 0.04 || (mask && !mask[i])) continue;
      const T = this.T[i];
      const flow = flowStress(m, T, this.eps[i]) * 1e6;
      const A = this.a[i], B = this.b[i];
      const hit = axis === 'a' ? A : B, other = axis === 'a' ? B : A;
      const eta = T > 500 ? 0.7 : 0.45;
      let da = eta * energy * G / (flow * other * Lc) * kern;
      da = Math.min(da, hit * 0.35 * kern, Math.max(0, hit - 0.0012));
      if (da <= 0) continue;
      const h2 = hit - da;
      const o2 = other * Math.pow(hit / h2, S);
      const ds2 = this.ds[i] * (hit * other) / (h2 * o2);
      if (axis === 'a') { this.a[i] = h2; this.b[i] = o2; } else { this.b[i] = h2; this.a[i] = o2; }
      this.ds[i] = ds2;
      const strain = Math.log(hit / h2);
      this.eps[i] += strain;
      // adiabatic heating of cold-worked metal: ΔT ≈ 0.9·σ·ε/(ρc)
      this.T[i] += 0.9 * flow * strain / (m.density * m.cp);
      res.moved += da * kern;
      res.minFlow = Math.min(res.minFlow, flow / 1e6);
      res.sumT += T; res.n++; res.maxT = Math.max(res.maxT, T);
      // scale spalls off under the blow
      if (this.sc[i] > 0.12 && kern > 0.25) { res.scale += this.sc[i] * kern; this.sc[i] *= 0.15; }
      // cracking: forging below the window, hot-short brittle metals, glass-hard martensite
      const fmin = m.forge ? m.forge[0] : -1e9;
      let crackRisk = 0;
      if (m.brittle && T < (m.dbtt ?? 300)) crackRisk = 0.6;
      else if (!m.cold && m.forge && T < fmin - 120 && this.eps[i] > 0.4) crackRisk = 0.15;
      if (this.hard[i] > 0.6 && T < 250) crackRisk = 1;
      if (crackRisk > 0 && Math.random() < crackRisk * kern) { this.crack[i] = Math.min(1, this.crack[i] + 0.5); res.cracked = true; res.crackAt = i; }
    }
    this.blows++;
    this.dirty = true;
    return res;
  }

  /** Bend at station i (over the anvil edge / horn): angle ∝ E / (σ·b·a²)  (plastic hinge M = σ·b·a²/4). */
  bendAt(i, energy, sign = 1) {
    const flow = flowStress(this.m, this.T[i], this.eps[i]) * 1e6;
    const Mp = flow * this.b[i] * this.a[i] ** 2 / 4;
    const ang = Math.min(0.35, energy * 0.08 / Mp);
    // spread the bend over a few hot stations
    for (let k = -3; k <= 3; k++) {
      const j = i + k; if (j < 0 || j >= this.N) continue;
      this.bend[j] += sign * ang * Math.exp(-k * k / 4) / 3.5;
    }
    this.dirty = true;
    return ang;
  }

  /** Twist a hot zone: rate distributed by inverse flow stress so only the hot section twists. */
  twist(dAngle) {
    const N = this.N, w = new Float32Array(N);
    let sum = 0;
    for (let i = 0; i < N - 8; i++) { const f = 1 / flowStress(this.m, this.T[i], this.eps[i]); const hot = this.T[i] > (this.m.forge ? this.m.forge[0] - 50 : 300) ? 1 : 0.02; w[i] = f * hot; sum += w[i]; }
    if (sum <= 0) return 0;
    // accumulate as cumulative rotation from the handle toward the tip
    let acc = 0;
    for (let i = N - 1; i >= 0; i--) { acc += dAngle * w[i] / sum; this.tw[i] += acc; }
    this.dirty = true;
    return dAngle;
  }

  /** Fold (pattern welding): tip half folds back onto the handle half, layers double. */
  fold() {
    const N = this.N, half = N / 2;
    const L = this.length;
    const pick = (arr, u) => { // sample array at normalized length u (0 tip .. 1 handle)
      let s = 0, target = u * L;
      for (let i = 0; i < N; i++) { if (s + this.ds[i] >= target) return arr[i]; s += this.ds[i]; }
      return arr[N - 1];
    };
    const na = new Float32Array(N), nb = new Float32Array(N), nT = new Float32Array(N), nsc = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const u = 0.5 + 0.5 * (i + 0.5) / N;          // handle half
      const uf = 0.5 - 0.5 * (i + 0.5) / N;          // folded tip half (mirrored)
      na[i] = pick(this.a, u) + pick(this.a, uf);
      nb[i] = (pick(this.b, u) + pick(this.b, uf)) * 0.5;
      nT[i] = (pick(this.T, u) + pick(this.T, uf)) * 0.5;
      nsc[i] = 0.1;
    }
    const V = this.volume;
    let V2 = 0;
    for (let i = 0; i < N; i++) { this.a[i] = na[i]; this.b[i] = nb[i]; this.T[i] = nT[i]; this.sc[i] = nsc[i]; this.tw[i] = 0; this.bend[i] = 0; this.ds[i] = L / 2 / N; V2 += na[i] * nb[i] * this.ds[i]; }
    // exact volume fix-up
    const f = V / V2; for (let i = 0; i < N; i++) this.ds[i] *= f;
    this.layers *= 2;
    this.dirty = true;
    void half;
  }

  /** Remove scale (wire brush / grinder). */
  clean(amount = 1, polish = 0.25) {
    for (let i = 0; i < this.N; i++) { this.sc[i] = Math.max(0, this.sc[i] - amount); this.pol[i] = Math.max(this.pol[i], polish); this.pk[i] = Math.min(this.pk[i], Math.max(20, this.T[i])); }
    this.dirty = true;
  }

  /** Snap the bar at station i: everything from the tip to i is lost. */
  snapAt(i) {
    const keep = this.N - 1 - i;
    if (keep < 10) return;
    // compress the remaining part into the full station count by resampling
    const N = this.N;
    const src = { ds: this.ds.slice(), a: this.a.slice(), b: this.b.slice(), T: this.T.slice(), sc: this.sc.slice(), pk: this.pk.slice(), pol: this.pol.slice(), hard: this.hard.slice(), tw: this.tw.slice(), bend: this.bend.slice(), eps: this.eps.slice(), s0: this.s0.slice() };
    for (let j = 0; j < N; j++) {
      const k = i + 1 + Math.floor(j * keep / N);
      const scale = keep / N;
      for (const key of Object.keys(src)) this[key][j] = src[key][k];
      this.ds[j] = src.ds[k] * scale; this.bend[j] = src.bend[k] * scale; this.crack[j] = 0;
    }
    this.dirty = true;
  }

  /** Average hardness HRC estimate (with temper softening). */
  hardnessHRC() {
    const m = this.m;
    let s = 0;
    for (let i = 0; i < this.N; i++) {
      const base = 12 + (m.uts / 9);   // rough annealed HRC-equivalent
      const hq = (m.hardHRC || base) * this.hard[i] + Math.min(25, base * 0.7) * (1 - this.hard[i]);
      const temper = Math.max(0, Math.min(1, (this.pk[i] - 150) / 400));
      s += hq - this.hard[i] * temper * 14;
    }
    return s / this.N;
  }
}

export { K as SECTION_VERTS, softness };
