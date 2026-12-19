// FOUNDRY crucible + pour: tilt→head LUT, lumped enthalpy melt, dross field, the
// ballistic pour stream skinned into a tube, and instanced droplets.
//
// research/03 §3.3:
//  1. Free surface stays horizontal; headAboveLip(V, θ) is precomputed by voxel-integrating
//     the crucible interior for 64 tilt steps (sorted heights → volume quantiles).
//  2. Weir outflow over the lip: Q = C_d·(2/3)·w·√(2g)·h^{3/2}, w = 2√(2·R·h), C_d = 0.6;
//     exit speed v₀ ≈ 0.75·√(2gh) along the lip.
//  3. Stream segments carry the Q they were born with, fall ballistically, and the tube
//     radius follows continuity r = √(Q/(π|v|)) — the stream necks as it accelerates, a
//     Plateau–Rayleigh varicose wobble r(1 + a·sin(2πs/λ − ωt)), λ ≈ 9r grows with fall.
//     When Q drops below Q_min the lip dribbles a bead string of droplets.
import * as THREE from 'three';

const G = 9.81;
export const CRU = { Ri: 0.046, Hi: 0.108, floorY: 0.012, rimY: 0.12 };

// ----------------------------------------------------------------- tilt / head LUT
export class CrucibleLUT {
  constructor(Ri = CRU.Ri, Hi = CRU.Hi, steps = 64, maxTilt = 2.3) {
    this.Ri = Ri; this.Hi = Hi; this.steps = steps; this.maxTilt = maxTilt; this.Q = 64;
    this.capacity = Math.PI * Ri * Ri * Hi;
    const pts = [];
    const n = 22, nh = 26;
    for (let ix = 0; ix < n; ix++) for (let iz = 0; iz < n; iz++) {
      const x = ((ix + 0.5) / n * 2 - 1) * Ri, z = ((iz + 0.5) / n * 2 - 1) * Ri;
      if (x * x + z * z > Ri * Ri) continue;
      for (let ia = 0; ia < nh; ia++) pts.push(x, (ia + 0.5) / nh * Hi);
    }
    const np = pts.length / 2;
    const ys = new Float32Array(np);
    this.table = new Float32Array(steps * (this.Q + 1));
    for (let s = 0; s < steps; s++) {
      const th = s / (steps - 1) * maxTilt, c = Math.cos(th), sn = Math.sin(th);
      for (let k = 0; k < np; k++) ys[k] = pts[k * 2 + 1] * c - pts[k * 2] * sn;
      ys.sort();
      for (let q = 0; q <= this.Q; q++) {
        const f = q / this.Q;
        this.table[s * (this.Q + 1) + q] = ys[Math.min(np - 1, Math.floor(f * (np - 1)))] + (q === 0 ? -1e-4 : 0);
      }
    }
  }
  /** Free-surface height (relative to the interior floor centre) for fill fraction φ at tilt θ. */
  level(phi, th) {
    const s = Math.max(0, Math.min(this.steps - 1.001, th / this.maxTilt * (this.steps - 1)));
    const q = Math.max(0, Math.min(this.Q - 0.001, phi * this.Q));
    const s0 = s | 0, q0 = q | 0, fs = s - s0, fq = q - q0, T = this.table, W = this.Q + 1;
    const a = T[s0 * W + q0] * (1 - fq) + T[s0 * W + q0 + 1] * fq;
    const b = T[(s0 + 1) * W + q0] * (1 - fq) + T[(s0 + 1) * W + q0 + 1] * fq;
    return a * (1 - fs) + b * fs;
  }
  lipY(th) { return this.Hi * Math.cos(th) - this.Ri * Math.sin(th); }
  head(volume, th) { return this.level(volume / this.capacity, th) - this.lipY(th); }
  /** Weir discharge (m³/s) for head h (m). */
  static weir(h, Ri = CRU.Ri) {
    if (h <= 0) return 0;
    const w = 2 * Math.sqrt(2 * Ri * Math.min(h, Ri));
    return 0.6 * (2 / 3) * w * Math.sqrt(2 * G) * Math.pow(h, 1.5);
  }
}

// ------------------------------------------------------------------- lumped melt model
/** Charge + crucible as one lump: G(T) = m·H(T) + C_cru·T (enthalpy method, research §2.1). */
export class Melt {
  constructor() { this.m = 0; this.C = 650; this.G = 0; this.T = 20; this.fl = 0; }
  setup(p, massKg, T = 20) {
    this.p = p; this.m = massKg; this.T = T;
    this.Hs = p.cs * p.Ts; this.Hl = this.Hs + p.L + p.cs * (p.Tl - p.Ts);
    this.G = this.GofT(T); this.update();
  }
  Hof(T) {
    const p = this.p;
    if (T <= p.Ts) return p.cs * T;
    if (T >= p.Tl) return this.Hl + p.cl * (T - p.Tl);
    return this.Hs + (T - p.Ts) / (p.Tl - p.Ts) * (this.Hl - this.Hs);
  }
  GofT(T) { return this.m * this.Hof(T) + this.C * T; }
  update() {
    const p = this.p, Gs = this.GofT(p.Ts), Gl = this.GofT(p.Tl);
    if (this.G <= Gs) { this.T = this.G / (this.m * p.cs + this.C); this.fl = 0; } else if (this.G >= Gl) { this.T = p.Tl + (this.G - Gl) / (this.m * p.cl + this.C); this.fl = 1; } else {
      const k = (this.G - Gs) / (Gl - Gs);
      this.T = p.Ts + k * (p.Tl - p.Ts);
      this.fl = k; // fraction of the latent + mushy enthalpy delivered
    }
  }
  addHeat(J) { this.G += J; this.update(); }
  removeMass(kg) { this.m = Math.max(0, this.m - kg); this.G = this.GofT(this.T); }
  get liquidVolume() { return this.m * this.fl / this.p.rho; }
}

// ------------------------------------------------------------------------- dross
export class DrossField {
  constructor(n = 24) { this.n = n; this.a = new Float32Array(n * n); this.b = new Float32Array(n * n); this.seed = Math.random() * 100; }
  clear() { this.a.fill(0); }
  /** add amount (coverage units) with a lumpy spatial pattern biased toward the rim */
  grow(amount) {
    const n = this.n, a = this.a, s = this.seed;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = (i + 0.5) / n * 2 - 1, z = (j + 0.5) / n * 2 - 1, r = Math.hypot(x, z);
      if (r > 1.05) continue;
      const lump = 0.55 + 0.45 * Math.sin(x * 7.1 + s) * Math.sin(z * 6.3 + s * 1.3) + 0.35 * r;
      a[j * n + i] = Math.min(1, a[j * n + i] + amount * Math.max(0.1, lump));
    }
  }
  /** convection drifts dross outward to the crucible wall + slight diffusion */
  relax(dt) {
    const n = this.n, a = this.a, b = this.b;
    b.set(a);
    const k = Math.min(0.2, dt * 0.15);
    for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) {
      const c = j * n + i;
      a[c] = b[c] + k * (b[c - 1] + b[c + 1] + b[c - n] + b[c + n] - 4 * b[c]);
    }
  }
  sample(xn, zn) { // xn,zn in -1..1
    const n = this.n;
    const u = Math.max(0, Math.min(n - 1.001, (xn * 0.5 + 0.5) * n - 0.5)), v = Math.max(0, Math.min(n - 1.001, (zn * 0.5 + 0.5) * n - 0.5));
    const i = u | 0, j = v | 0, fu = u - i, fv = v - j, a = this.a;
    return (a[j * n + i] * (1 - fu) + a[j * n + i + 1] * fu) * (1 - fv) + (a[(j + 1) * n + i] * (1 - fu) + a[(j + 1) * n + i + 1] * fu) * fv;
  }
  /** skimmer: remove dross in a disc (normalized radius r), returns removed coverage */
  skim(xn, zn, r) {
    const n = this.n, a = this.a;
    let rem = 0;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = (i + 0.5) / n * 2 - 1, z = (j + 0.5) / n * 2 - 1;
      const d = Math.hypot(x - xn, z - zn) / r;
      if (d > 1) continue;
      const c = j * n + i, take = a[c] * (d < 0.6 ? 0.95 : 0.95 * (1 - (d - 0.6) / 0.4));
      a[c] -= take; rem += take;
    }
    return rem / (n * n * 0.785);
  }
  mean() {
    const n = this.n; let s = 0, c = 0;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = (i + 0.5) / n * 2 - 1, z = (j + 0.5) / n * 2 - 1;
      if (x * x + z * z > 1) continue; s += this.a[j * n + i]; c++;
    }
    return c ? s / c : 0;
  }
}

// ------------------------------------------------------------------------- stream
const RAD = 10;
const _tx = new THREE.Vector3(), _ax = new THREE.Vector3(), _bx = new THREE.Vector3(), _Z = new THREE.Vector3(0, 0, 1);
export class PourStream {
  constructor(material, cap = 120) {
    this.cap = cap;
    this.p = new Float32Array(cap * 3); this.v = new Float32Array(cap * 3);
    this.Q = new Float32Array(cap); this.T = new Float32Array(cap); this.ox = new Float32Array(cap);
    this.m = new Float32Array(cap); this.age = new Float32Array(cap); this.alive = new Uint8Array(cap);
    this.head = 0; this.count = 0; this.seq = 0;
    const nv = (cap + 1) * RAD;
    this.pos = new Float32Array(nv * 3); this.nor = new Float32Array(nv * 3);
    this.st = new Float32Array(nv * 4); this.nc = new Float32Array(nv * 3);
    const idx = new Uint32Array(cap * RAD * 6);
    let k = 0;
    for (let r = 0; r < cap; r++) for (let s = 0; s < RAD; s++) {
      const a = r * RAD + s, b = r * RAD + (s + 1) % RAD, c = a + RAD, d = b + RAD;
      idx[k++] = a; idx[k++] = c; idx[k++] = b; idx[k++] = b; idx[k++] = c; idx[k++] = d;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('normal', new THREE.BufferAttribute(this.nor, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('mstate', new THREE.BufferAttribute(this.st, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('ncoord', new THREE.BufferAttribute(this.nc, 3).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.setDrawRange(0, 0);
    this.geo = g;
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false;
    this.order = new Int32Array(cap);
    this.mid = new THREE.Vector3(); this.flowing = false;
  }

  clear() { this.alive.fill(0); this.count = 0; this.geo.setDrawRange(0, 0); }

  /** age: time already elapsed since emission within this frame (pre-integrated). */
  emit(px, py, pz, vx, vy, vz, Q, T, ox, dm, age = 0) {
    const i = this.head; this.head = (this.head + 1) % this.cap;
    this.p[i * 3] = px + vx * age; this.p[i * 3 + 1] = py + vy * age - 0.5 * G * age * age; this.p[i * 3 + 2] = pz + vz * age;
    this.v[i * 3] = vx; this.v[i * 3 + 1] = vy - G * age; this.v[i * 3 + 2] = vz;
    this.Q[i] = Q; this.T[i] = T; this.ox[i] = ox; this.age[i] = age; this.alive[i] = 1;
    this.seq += dm; this.m[i] = this.seq;
  }

  /** integrate; hit(x,y,z,i) → true when the segment has landed (consumed). */
  update(dt, hit) {
    let n = 0;
    for (let k = 0; k < this.cap; k++) {
      const i = (this.head - 1 - k + this.cap * 2) % this.cap;
      if (!this.alive[i]) continue;
      this.v[i * 3 + 1] -= G * dt;
      this.p[i * 3] += this.v[i * 3] * dt; this.p[i * 3 + 1] += this.v[i * 3 + 1] * dt; this.p[i * 3 + 2] += this.v[i * 3 + 2] * dt;
      this.age[i] += dt;
      if (hit(this.p[i * 3], this.p[i * 3 + 1], this.p[i * 3 + 2], i) || this.age[i] > 2) { this.alive[i] = 0; continue; }
      this.order[n++] = i;
    }
    this.count = n;
  }

  /** Skin the live segments (newest first, starting at the lip point) into a tube. */
  buildMesh(time, lip, oxideSkin) {
    const n = this.count;
    if (n < 2) { this.geo.setDrawRange(0, 0); this.flowing = false; return; }
    const P = this.pos, N = this.nor, S = this.st, C = this.nc, ord = this.order;
    let rings = 0, qSum = 0;
    this.mid.set(0, 0, 0);
    const tx = _tx, ax = _ax, bx = _bx, Z = _Z;
    for (let r = 0; r < n; r++) {
      const i = ord[r];
      const ip = ord[Math.max(0, r - 1)], inx = ord[Math.min(n - 1, r + 1)];
      tx.set(this.p[ip * 3] - this.p[inx * 3], this.p[ip * 3 + 1] - this.p[inx * 3 + 1], this.p[ip * 3 + 2] - this.p[inx * 3 + 2]);
      if (tx.lengthSq() < 1e-12) tx.set(0, 1, 0); tx.normalize();
      ax.crossVectors(tx, Z); if (ax.lengthSq() < 1e-8) ax.set(1, 0, 0); ax.normalize();
      bx.crossVectors(ax, tx).normalize();
      const sp = Math.hypot(this.v[i * 3], this.v[i * 3 + 1], this.v[i * 3 + 2]);
      let rad = this.Q[i] > 1e-8 ? Math.sqrt(this.Q[i] / (Math.PI * Math.max(0.15, sp))) : 0;
      rad = Math.min(0.011, rad);
      // ends taper to a point (gives a clean pinch at the impact and at breaks)
      if (r === n - 1 || (r < n - 1 && this.Q[ord[r + 1]] <= 1e-8)) rad *= 0.35;
      const age = this.age[i];
      const fall = Math.max(0, lip.y - this.p[i * 3 + 1]);
      const lam = Math.max(0.004, 9 * rad);
      const amp = Math.min(0.28, fall * 1.4) * (1 - 0.55 * oxideSkin);
      const wob = 1 + amp * Math.sin(this.m[i] / lam * 6.283 - time * 20);
      const sheet = Math.exp(-age / 0.035); // flat weir sheet at the lip → round jet
      const ra = rad * wob * (1 - 0.35 * sheet), rb = rad * wob * (1 + 1.3 * sheet);
      const base = rings * RAD;
      for (let s = 0; s < RAD; s++) {
        const a = s / RAD * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
        const v = base + s;
        const ia = 1 / Math.max(ra, 1e-5), ib = 1 / Math.max(rb, 1e-5);
        const nx = ax.x * ca * ia + bx.x * sa * ib, ny = ax.y * ca * ia + bx.y * sa * ib, nz = ax.z * ca * ia + bx.z * sa * ib;
        P[v * 3] = this.p[i * 3] + (ax.x * ca * ra + bx.x * sa * rb);
        P[v * 3 + 1] = this.p[i * 3 + 1] + (ax.y * ca * ra + bx.y * sa * rb);
        P[v * 3 + 2] = this.p[i * 3 + 2] + (ax.z * ca * ra + bx.z * sa * rb);
        const il = 1 / (Math.hypot(nx, ny, nz) || 1);
        N[v * 3] = nx * il; N[v * 3 + 1] = ny * il; N[v * 3 + 2] = nz * il;
        S[v * 4] = this.T[i]; S[v * 4 + 1] = 0; S[v * 4 + 2] = Math.min(1, this.ox[i] * 1.5 + oxideSkin * 0.15); S[v * 4 + 3] = 0;
        C[v * 3] = ca * 0.35; C[v * 3 + 1] = this.m[i] * 22 + sa * 0.35; C[v * 3 + 2] = 0;
      }
      rings++; qSum += this.Q[i];
      this.mid.x += this.p[i * 3]; this.mid.y += this.p[i * 3 + 1]; this.mid.z += this.p[i * 3 + 2];
    }
    this.mid.multiplyScalar(1 / n);
    this.flowing = qSum > 0;
    this.geo.setDrawRange(0, (rings - 1) * RAD * 6);
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.normal.needsUpdate = true;
    this.geo.attributes.mstate.needsUpdate = true;
    this.geo.attributes.ncoord.needsUpdate = true;
  }
}

// ------------------------------------------------------------------------ droplets
export class Droplets {
  constructor(material, cap = 180) {
    this.cap = cap; this.n = 0;
    this.p = new Float32Array(cap * 3); this.v = new Float32Array(cap * 3);
    this.r = new Float32Array(cap); this.T = new Float32Array(cap); this.ox = new Float32Array(cap);
    const geo = new THREE.IcosahedronGeometry(1, 2);
    const pa = geo.attributes.position;
    const nc = new Float32Array(pa.count * 3);
    for (let i = 0; i < pa.count; i++) { nc[i * 3] = pa.getX(i) * 0.4; nc[i * 3 + 1] = pa.getY(i) * 0.4 + pa.getZ(i) * 0.2; }
    geo.setAttribute('ncoord', new THREE.BufferAttribute(nc, 3));
    this.st = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('mstate', this.st);
    this.mesh = new THREE.InstancedMesh(geo, material, cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0; this.mesh.frustumCulled = false;
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._s = new THREE.Vector3(); this._d = new THREE.Vector3(); this._up = new THREE.Vector3(0, 1, 0); this._pp = new THREE.Vector3();
  }
  clear() { this.n = 0; this.mesh.count = 0; }
  emit(x, y, z, vx, vy, vz, r, T, ox = 0) {
    if (this.n >= this.cap) return;
    const i = this.n++;
    this.p[i * 3] = x; this.p[i * 3 + 1] = y; this.p[i * 3 + 2] = z;
    this.v[i * 3] = vx; this.v[i * 3 + 1] = vy; this.v[i * 3 + 2] = vz;
    this.r[i] = r; this.T[i] = T; this.ox[i] = ox;
  }
  /** land(x,y,z,i) → true when the droplet is consumed */
  update(dt, land) {
    for (let i = this.n - 1; i >= 0; i--) {
      this.v[i * 3 + 1] -= G * dt;
      this.p[i * 3] += this.v[i * 3] * dt; this.p[i * 3 + 1] += this.v[i * 3 + 1] * dt; this.p[i * 3 + 2] += this.v[i * 3 + 2] * dt;
      // radiative cooling of a small droplet (fast for iron, slow for Al, research §2.1)
      this.T[i] -= dt * Math.max(0, this.T[i] - 20) * 0.08;
      if (land(this.p[i * 3], this.p[i * 3 + 1], this.p[i * 3 + 2], i) || this.p[i * 3 + 1] < -1) {
        const j = --this.n;
        if (i !== j) {
          for (let q = 0; q < 3; q++) { this.p[i * 3 + q] = this.p[j * 3 + q]; this.v[i * 3 + q] = this.v[j * 3 + q]; }
          this.r[i] = this.r[j]; this.T[i] = this.T[j]; this.ox[i] = this.ox[j];
        }
      }
    }
    const S = this.st.array;
    for (let i = 0; i < this.n; i++) {
      this._d.set(this.v[i * 3], this.v[i * 3 + 1], this.v[i * 3 + 2]);
      const sp = this._d.length();
      if (sp > 1e-4) this._q.setFromUnitVectors(this._up, this._d.multiplyScalar(1 / sp)); else this._q.identity();
      const r = this.r[i];
      this._s.set(r * (1 - Math.min(0.25, sp * 0.03)), r * (1 + Math.min(0.8, sp * 0.12)), r * (1 - Math.min(0.25, sp * 0.03)));
      this._pp.set(this.p[i * 3], this.p[i * 3 + 1], this.p[i * 3 + 2]);
      this._m.compose(this._pp, this._q, this._s);
      this.mesh.setMatrixAt(i, this._m);
      S[i * 4] = this.T[i]; S[i * 4 + 1] = 0; S[i * 4 + 2] = this.ox[i]; S[i * 4 + 3] = 0;
    }
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.st.needsUpdate = true;
  }
}
