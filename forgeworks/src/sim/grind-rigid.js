// GRIND station — tiny rigid-body solver for a dropped offcut (oriented box).
// Corner-contact impulses against horizontal support planes (floor + AABB tops):
//   j = −(1+e)·v_n / (1/m + n·((I⁻¹(r×n))×r)),  Coulomb friction |j_t| ≤ μ·j
// Inertia of a solid box: I = m/12·(b²+c², a²+c², a²+b²). Fixed 240 Hz substeps.
import * as THREE from 'three';

const _q = new THREE.Quaternion();
const _qi = new THREE.Quaternion();
const _r = new THREE.Vector3();
const _vc = new THREE.Vector3();
const _t = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const CORNERS = [];
for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) CORNERS.push(new THREE.Vector3(x, y, z));

export class RigidBox {
  constructor(half, density) {
    this.half = half.clone();
    const a = half.x * 2, b = half.y * 2, c = half.z * 2;
    this.mass = density * a * b * c;
    this.invM = 1 / this.mass;
    this.invI = new THREE.Vector3(12 / (this.mass * (b * b + c * c)), 12 / (this.mass * (a * a + c * c)), 12 / (this.mass * (a * a + b * b)));
    this.pos = new THREE.Vector3();
    this.quat = new THREE.Quaternion();
    this.vel = new THREE.Vector3();
    this.w = new THREE.Vector3();
    this.e = 0.32; this.mu = 0.45;
    this.sleeping = false; this._still = 0;
    this.supports = [];   // [{min,max}] world AABBs (tops act as planes)
    this.floorY = 0;
  }

  /** world inverse inertia applied to vector v (in place) */
  _applyInvI(v) {
    _qi.copy(this.quat).invert();
    v.applyQuaternion(_qi);
    v.x *= this.invI.x; v.y *= this.invI.y; v.z *= this.invI.z;
    return v.applyQuaternion(this.quat);
  }

  _impulse(r, J) {
    this.vel.addScaledVector(J, this.invM);
    _a.crossVectors(r, J);
    this.w.add(this._applyInvI(_a));
  }

  _ground(x, z, y) {
    let g = this.floorY;
    for (const s of this.supports) {
      if (x > s.min.x && x < s.max.x && z > s.min.z && z < s.max.z && y > s.max.y - 0.04) g = Math.max(g, s.max.y);
    }
    return g;
  }

  /** Advance; returns the largest normal impact speed this call (for sound). */
  step(dt) {
    if (this.sleeping) return 0;
    let impact = 0;
    const N = Math.max(1, Math.ceil(dt / (1 / 240)));
    const h = dt / N;
    for (let s = 0; s < N; s++) {
      this.vel.y -= 9.81 * h;
      // integrate
      this.pos.addScaledVector(this.vel, h);
      const wl = this.w.length();
      if (wl > 1e-6) { _q.setFromAxisAngle(_t.copy(this.w).divideScalar(wl), wl * h); this.quat.premultiply(_q).normalize(); }
      this.w.multiplyScalar(Math.exp(-h * 0.25));
      // contacts
      let deepest = 0;
      for (let it = 0; it < 2; it++) {
        for (const c of CORNERS) {
          _r.set(c.x * this.half.x, c.y * this.half.y, c.z * this.half.z).applyQuaternion(this.quat);
          const wx = this.pos.x + _r.x, wy = this.pos.y + _r.y, wz = this.pos.z + _r.z;
          const g = this._ground(wx, wz, wy);
          const pen = g - wy;
          if (pen <= 0) continue;
          if (it === 0) deepest = Math.max(deepest, pen);
          _vc.crossVectors(this.w, _r).add(this.vel);
          const vn = _vc.y;
          if (vn >= 0) continue;
          if (it === 0) impact = Math.max(impact, -vn);
          // normal impulse
          _a.crossVectors(_r, UP); this._applyInvI(_a); _b.crossVectors(_a, _r);
          const kn = this.invM + _b.y;
          const e = -vn > 0.6 ? this.e : 0;
          const jn = -(1 + e) * vn / kn / 4;     // shared among ~4 corners
          _t.set(0, jn, 0);
          this._impulse(_r, _t);
          // friction
          _vc.crossVectors(this.w, _r).add(this.vel);
          _t.set(_vc.x, 0, _vc.z);
          const vt = _t.length();
          if (vt > 1e-5) {
            _t.divideScalar(vt);
            _a.crossVectors(_r, _t); this._applyInvI(_a); _b.crossVectors(_a, _r);
            const kt = this.invM + _b.dot(_t);
            const jt = Math.min(vt / kt / 4, this.mu * jn);
            _t.multiplyScalar(-jt);
            this._impulse(_r, _t);
          }
        }
      }
      if (deepest > 0) this.pos.y += deepest * 0.6;
    }
    // sleep
    if (this.vel.lengthSq() < 0.0009 && this.w.lengthSq() < 0.01) { this._still += dt; if (this._still > 0.6) { this.sleeping = true; this.vel.set(0, 0, 0); this.w.set(0, 0, 0); } } else this._still = 0;
    return impact;
  }
}
