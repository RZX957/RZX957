// PRESS station — deformable specimens.
//
//  ProfileSolid: a lathe-like revolved height-field rebuilt every frame from a few state
//  numbers. Volume is conserved exactly (research 02 §5.1: ε_h + ε_w + ε_l = 0):
//     cylinder / cube:  r(u) = Rm (1 − b u²),  u ∈ [−1, 1]  (parabolic BARREL from platen
//                       friction), V = A_f · Rm² · H · (1 − 2b/3 + b²/5)  → solve Rm
//     ball:             r(u) = Req √(1 − k u²), flat contact discs of radius Req√(1 − k),
//                       V = π Req² H (1 − k/3)
//     cube cross-section = superellipse |x|^p + |z|^p = R^p (p 10 → 4: faces bulge as
//                       material flows), area factor A_f(p) = ½∮ f(θ)² dθ
//  NotchedBar: Charpy-style V-notched bar as two halves joined at the notch plane; plastic
//  hinge + crack-opening rotation about the crack tip (see press.js bend mechanics).
//  CrackMap: crack polylines rasterised into a canvas texture in (θ, s) space.
import * as THREE from 'three';

const TAU = Math.PI * 2;

export class ProfileSolid {
  constructor(shape, R0, H0, nTheta = 96) {
    this.shape = shape; this.R0 = R0; this.H0 = H0;
    this.nT = nTheta;
    this.nCap = 7; this.nSide = 44;
    this.bevel = shape === 'ball' ? 0 : 0.0007;
    // strips: [bottom cap rings][bottom bevel 2][side][top bevel 2][top cap rings]
    this.rows = []; // {type, k}
    for (let j = 0; j <= this.nCap; j++) this.rows.push({ t: 'capB', k: j / this.nCap });
    this.rows.push({ t: 'bevB0' }, { t: 'bevB1' });
    for (let i = 0; i <= this.nSide; i++) this.rows.push({ t: 'side', k: i / this.nSide });
    this.rows.push({ t: 'bevT0' }, { t: 'bevT1' });
    for (let j = this.nCap; j >= 0; j--) this.rows.push({ t: 'capT', k: j / this.nCap });
    const strips = [[0, this.nCap], [this.nCap + 1, this.nCap + 2], [this.nCap + 3, this.nCap + 3 + this.nSide], [this.nCap + 4 + this.nSide, this.nCap + 5 + this.nSide], [this.nCap + 6 + this.nSide, this.nCap * 2 + 6 + this.nSide]];
    const cols = this.nT + 1;
    const nv = this.rows.length * cols;
    const g = new THREE.BufferGeometry();
    this.posA = new THREE.BufferAttribute(new Float32Array(nv * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.uvA = new THREE.BufferAttribute(new Float32Array(nv * 2), 2).setUsage(THREE.DynamicDrawUsage);
    this.heatA = new THREE.BufferAttribute(new Float32Array(nv * 4), 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.posA);
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nv * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('uv', this.uvA);
    g.setAttribute('heat', this.heatA);
    const idx = [];
    // strips are separate vertex rows; the bevel strip joins cap edge → side edge
    const quadRows = [];
    for (const [a, b] of strips) for (let r = a; r < b; r++) quadRows.push(r);
    // connect cap-bottom last ring → bevel, bevel → side first, side last → bevel top, bevel → cap top
    for (const r of quadRows) for (let c = 0; c < this.nT; c++) {
      const a = r * cols + c, b = a + 1, d = a + cols, e = d + 1;
      idx.push(a, d, b, b, d, e);
    }
    g.setIndex(idx);
    this.geo = g;
    this.cos = new Float32Array(cols); this.sin = new Float32Array(cols); this.f = new Float32Array(cols);
    for (let c = 0; c <= this.nT; c++) { const a = c / this.nT * TAU; this.cos[c] = Math.cos(a); this.sin[c] = Math.sin(a); }
    // organic asymmetry (no two samples barrel identically)
    this.ph = [Math.random() * TAU, Math.random() * TAU, Math.random() * TAU];
    this.reset();
  }

  reset() {
    this.H = this.H0; this.b = 0; this.k = 1; this.p = 10;
    this.V0 = this.shape === 'ball' ? 4 / 3 * Math.PI * this.R0 ** 3 : this.areaFactor(this.shape === 'cube' ? 10 : 0) * this.R0 ** 2 * this.H0;
    this.solve();
  }

  areaFactor(p) {
    if (this.shape !== 'cube') return Math.PI;
    let s = 0; const N = 128;
    for (let i = 0; i < N; i++) { const a = (i + 0.5) / N * TAU; const f = this.sec(a, p); s += f * f; }
    return 0.5 * s * TAU / N;
  }
  sec(a, p) {
    if (this.shape !== 'cube') return 1;
    const c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
    return Math.pow(Math.pow(c, p) + Math.pow(s, p), -1 / p);
  }

  /** Volume conservation → mid radius. */
  solve() {
    const H = this.H;
    if (this.shape === 'ball') {
      this.k = Math.min(1, Math.pow(H / this.H0, 1.6));
      this.Rm = Math.sqrt(this.V0 / (Math.PI * H * (1 - this.k / 3)));
      this.rEnd = this.Rm * Math.sqrt(Math.max(0, 1 - this.k));
      this.Af = Math.PI;
    } else {
      this.Af = this.areaFactor(this.p);
      const b = this.b;
      this.Rm = Math.sqrt(this.V0 / (this.Af * H * (1 - 2 * b / 3 + b * b / 5)));
      this.rEnd = this.Rm * (1 - b);
    }
  }

  rSide(u) {
    if (this.shape === 'ball') return this.Rm * Math.sqrt(Math.max(0, 1 - this.k * u * u));
    return this.Rm * (1 - this.b * u * u);
  }

  /** Set deformation state. eps = true axial strain ln(H0/H). */
  setState(H, b) {
    this.H = H; this.b = this.shape === 'ball' ? 0 : b;
    const eps = Math.log(this.H0 / H);
    this.p = this.shape === 'cube' ? Math.max(3.2, 10 - 7 * Math.min(1, eps / 1.1)) : 2;
    this.solve();
    this.eps = eps;
  }

  /** Hoop strain at the equator (free surface) — drives ductile cracking. */
  hoopStrain() { return Math.log(this.Rm / (this.shape === 'ball' ? this.R0 : this.R0)); }

  update(temps, scale, temper, polish, asym = 0) {
    const P = this.posA.array, U = this.uvA.array, Hh = this.heatA.array;
    const cols = this.nT + 1, H = this.H, bv = Math.min(this.bevel, H * 0.05);
    const ball = this.shape === 'ball';
    for (let c = 0; c < cols; c++) {
      const a = c / this.nT * TAU;
      this.f[c] = this.sec(a, this.p) * (1 + asym * (0.6 * Math.sin(2 * a + this.ph[0]) + 0.4 * Math.sin(3 * a + this.ph[1])));
    }
    const rE = this.rEnd;
    let v = 0;
    for (let r = 0; r < this.rows.length; r++) {
      const row = this.rows[r];
      let rho, y, s;
      switch (row.t) {
        case 'capB': rho = Math.max(0, rE - bv) * row.k; y = 0; s = 0; break;
        case 'bevB0': rho = Math.max(0, rE - bv); y = 0; s = 0; break;
        case 'bevB1': rho = ball ? rE : this.rSide(-1); y = bv; s = 0.005; break;
        case 'side': {
          const t = row.k;
          const uu = ball ? -Math.cos(Math.PI * t) : t * 2 - 1;
          rho = this.rSide(uu); y = bv + (uu + 1) * 0.5 * (H - 2 * bv); s = (uu + 1) * 0.5; break;
        }
        case 'bevT0': rho = ball ? rE : this.rSide(1); y = H - bv; s = 0.995; break;
        case 'bevT1': rho = Math.max(0, rE - bv); y = H; s = 1; break;
        default: rho = Math.max(0, rE - bv) * row.k; y = H; s = 1;
      }
      // per-ring tilt wobble (very slight leaning barrel)
      const lean = asym * 0.4 * Math.sin(Math.PI * s);
      const T = temps(s);
      for (let c = 0; c < cols; c++, v++) {
        const rr = rho * this.f[c];
        P[v * 3] = this.cos[c] * rr + lean * this.R0 * Math.cos(this.ph[2]);
        P[v * 3 + 1] = y;
        P[v * 3 + 2] = this.sin[c] * rr + lean * this.R0 * Math.sin(this.ph[2]);
        U[v * 2] = c / this.nT; U[v * 2 + 1] = s;
        Hh[v * 4] = T; Hh[v * 4 + 1] = scale; Hh[v * 4 + 2] = temper; Hh[v * 4 + 3] = polish;
      }
    }
    this.posA.needsUpdate = true; this.uvA.needsUpdate = true; this.heatA.needsUpdate = true;
    this.geo.computeVertexNormals();
    this.geo.computeBoundingSphere();
  }

  /** Coarse convex polyhedron of the current shape (for Voronoi fracture). Local frame. */
  polyFaces(nT = 20, nS = 10) {
    const rings = [];
    const ball = this.shape === 'ball';
    for (let i = 0; i <= nS; i++) {
      const t = i / nS;
      const u = ball ? -Math.cos(Math.PI * t) : t * 2 - 1;
      let rho = this.rSide(u);
      const y = (u + 1) * 0.5 * this.H;
      if ((i === 0 || i === nS) && ball) rho = Math.max(rho, this.R0 * 0.08);
      const ring = [];
      for (let c = 0; c < nT; c++) {
        const a = c / nT * TAU, f = this.sec(a, this.p) * rho;
        ring.push([Math.cos(a) * f, y, Math.sin(a) * f]);
      }
      rings.push(ring);
    }
    const faces = [];
    for (let i = 0; i < nS; i++) for (let c = 0; c < nT; c++) {
      const a = rings[i][c], b = rings[i][(c + 1) % nT], d = rings[i + 1][(c + 1) % nT], e = rings[i + 1][c];
      faces.push({ p: [...a, ...b, ...d, ...e], inner: false });
    }
    const bot = [], top = [];
    for (let c = nT - 1; c >= 0; c--) bot.push(...rings[0][c]);
    for (let c = 0; c < nT; c++) top.push(...rings[nS][c]);
    faces.push({ p: bot, inner: false }, { p: top, inner: false });
    return faces;
  }

  inside(x, y, z) {
    if (y <= 0 || y >= this.H) return false;
    const u = y / this.H * 2 - 1;
    const r = this.rSide(u) * this.sec(Math.atan2(z, x), this.p);
    return Math.hypot(x, z) < r * 0.97;
  }
}

// ------------------------------------------------------------------ notched bar
export class NotchedBar {
  constructor(L = 0.2, h = 0.02, b = 0.02, a = 0.004) {
    this.L = L; this.h = h; this.b = b; this.a = a;
    this.w = a * Math.tan(22.5 * Math.PI / 180) * 1.15; // 45° Charpy V
    const xs = [0, this.w * 0.5, this.w];
    let x = this.w;
    while (x < L / 2 - 1e-6) { x = Math.min(L / 2, x + 0.0012 + (x - this.w) * 0.12); xs.push(x); }
    this.xs = xs;
    const c = 0.0008; // edge chamfer
    // cross-section loop (y,z) CCW seen from +x, 8 faces with duplicated verts for hard edges
    const pts = [[c, -b / 2], [h - c, -b / 2], [h, -b / 2 + c], [h, b / 2 - c], [h - c, b / 2], [c, b / 2], [0, b / 2 - c], [0, -b / 2 + c]];
    this.faces = [];
    for (let i = 0; i < 8; i++) this.faces.push([pts[i], pts[(i + 1) % 8]]);
    this.halves = [this._half(1), this._half(-1)];
    this.alphaP = 0; this.alphaC = 0; this.crack = 0; this.yOff = 0; this.lh = 0.8 * h;
  }

  _half(sign) {
    const ns = this.xs.length;
    const pos = [], idx = [], rest = [], grp = [];
    // side faces
    for (const [p0, p1] of this.faces) {
      const base = pos.length / 3;
      for (let i = 0; i < ns; i++) for (const p of [p0, p1]) { rest.push(this.xs[i], p[0], p[1]); pos.push(0, 0, 0); }
      for (let i = 0; i < ns - 1; i++) {
        const a = base + i * 2, bb = a + 1, d = a + 2, e = a + 3;
        if (sign > 0) idx.push(a, bb, d, bb, e, d); else idx.push(a, d, bb, bb, d, e);
      }
    }
    const nSide = idx.length;
    // outer end cap (x = L/2)
    const endBase = pos.length / 3;
    const loop = this.faces.map((f) => f[0]);
    rest.push(this.L / 2, this.h / 2, 0); pos.push(0, 0, 0);
    for (const p of loop) { rest.push(this.L / 2, p[0], p[1]); pos.push(0, 0, 0); }
    for (let i = 0; i < 8; i++) { const a = endBase + 1 + i, bb = endBase + 1 + (i + 1) % 8; if (sign > 0) idx.push(endBase, a, bb); else idx.push(endBase, bb, a); }
    const nOuter = idx.length;
    // notch-plane cap (x = 0): the fracture face — from the notch tip (y = a) to the top
    const capBase = pos.length / 3;
    rest.push(0, (this.a + this.h) / 2, 0); pos.push(0, 0, 0);
    for (const p of loop) { rest.push(0, p[0], p[1]); pos.push(0, 0, 0); }
    for (let i = 0; i < 8; i++) { const a = capBase + 1 + i, bb = capBase + 1 + (i + 1) % 8; if (sign > 0) idx.push(capBase, bb, a); else idx.push(capBase, a, bb); }
    // notch: raise bottom points near x = 0 onto the V flanks
    for (let i = 0; i < rest.length; i += 3) {
      const x = rest[i];
      const ny = this.a * Math.max(0, 1 - x / this.w);
      if (rest[i + 1] < ny) rest[i + 1] = ny;
    }
    const g = new THREE.BufferGeometry();
    const P = new THREE.BufferAttribute(new Float32Array(pos), 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', P);
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(pos.length), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(pos.length / 3 * 2), 2));
    const heat = new THREE.BufferAttribute(new Float32Array(pos.length / 3 * 4), 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('heat', heat);
    g.setAttribute('lpos', new THREE.BufferAttribute(new Float32Array(rest.map((v, i) => (i % 3 === 0 ? v * sign : v))), 3));
    g.setIndex(idx);
    g.addGroup(0, nOuter, 0);
    g.addGroup(nOuter, idx.length - nOuter, 1);
    return { sign, geo: g, rest: new Float32Array(rest), P, heat, nSide, nOuter };
  }

  /** Map a bar-local point (x ≥ 0 along the half, y up from the bottom) to bent coordinates. */
  map(x, y, out) {
    const ap = this.alphaP, lh = this.lh, yn = this.yn;
    let Cx, Cy, phi;
    if (ap < 1e-5) { Cx = x; Cy = yn; phi = 0; }
    else {
      const k = ap / (lh / 2);
      if (x < lh / 2) { phi = k * x; Cx = Math.sin(phi) / k; Cy = yn + (1 - Math.cos(phi)) / k; }
      else { phi = ap; const s = x - lh / 2; Cx = Math.sin(ap) / k + s * Math.cos(ap); Cy = yn + (1 - Math.cos(ap)) / k + s * Math.sin(ap); }
    }
    const d = y - yn;
    let px = Cx - d * Math.sin(phi), py = Cy + d * Math.cos(phi);
    if (this.alphaC > 0) {
      const tx = 0, ty = this.tipY, c = Math.cos(this.alphaC), s = Math.sin(this.alphaC);
      const dx = px - tx, dy = py - ty;
      px = tx + dx * c - dy * s; py = ty + dx * s + dy * c;
    }
    out[0] = px; out[1] = py;
    return out;
  }

  /** Solve where the bottom fibre crosses the support line → vertical offset. */
  configure(alphaP, alphaC, crack, supportHalf, supportY, rollerR) {
    this.alphaP = alphaP; this.alphaC = alphaC; this.crack = crack;
    this.yn = this.h * 0.5 + (this.h - this.h * 0.5) * Math.min(1, crack) * 0.8;
    this.tipY = this.a + (this.h - this.a) * Math.min(1, crack);
    this.lh = 0.8 * this.h * (1 - 0.7 * Math.min(1, crack)) + 0.001;
    const o = [0, 0];
    // bottom fibre point at horizontal distance supportHalf (secant search on x)
    let lo = 0, hi = this.L / 2;
    for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; this.map(mid, 0, o); if (o[0] < supportHalf) lo = mid; else hi = mid; }
    this.map(lo, 0, o);
    const ang = alphaP + alphaC;
    this.yOff = supportY + rollerR * (1 / Math.cos(Math.min(ang, 1.3)) - 1) - o[1];
    this.slipped = lo >= this.L / 2 - 0.002;
    this.map(0, this.h, o);
    this.topCenter = this.yOff + o[1];
    return this.topCenter;
  }

  update(temp, scale, polish) {
    const o = [0, 0];
    for (const hf of this.halves) {
      const R = hf.rest, P = hf.P.array, Hh = hf.heat.array;
      for (let i = 0, v = 0; i < R.length; i += 3, v++) {
        this.map(R[i], R[i + 1], o);
        P[i] = o[0] * hf.sign; P[i + 1] = o[1] + this.yOff; P[i + 2] = R[i + 2];
        Hh[v * 4] = temp; Hh[v * 4 + 1] = scale; Hh[v * 4 + 2] = 20; Hh[v * 4 + 3] = polish;
      }
      hf.P.needsUpdate = true; hf.heat.needsUpdate = true;
      hf.geo.computeVertexNormals();
      hf.geo.computeBoundingSphere();
    }
  }
}

// ------------------------------------------------------------------ crack map
export class CrackMap {
  constructor(w = 512, h = 256) {
    this.c = document.createElement('canvas'); this.c.width = w; this.c.height = h;
    this.g = this.c.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.c);
    this.tex.wrapS = THREE.RepeatWrapping; this.tex.wrapT = THREE.ClampToEdgeWrapping;
    this.cracks = [];
    this.dirty = true; this.lastDraw = 0;
    this.clear();
  }
  clear() { this.cracks = []; this.g.fillStyle = '#000'; this.g.fillRect(0, 0, this.c.width, this.c.height); this.tex.needsUpdate = true; }

  /**
   * kind: 'shear' (±45° ductile), 'split' (axial brittle), 'rim' (short meridional).
   * aspect = circumference / height of the sample (to keep physical angles in uv space)
   */
  generate(kind, count, aspect) {
    this.cracks = [];
    for (let i = 0; i < count; i++) {
      const u0 = (i + Math.random() * 0.7) / count;
      const v0 = 0.5 + (Math.random() - 0.5) * (kind === 'split' ? 0.3 : 0.18);
      const ang0 = kind === 'shear' ? (Math.random() < 0.5 ? 1 : -1) * Math.PI / 4 : Math.PI / 2 + (Math.random() - 0.5) * 0.25;
      const len = kind === 'rim' ? 0.25 + Math.random() * 0.15 : kind === 'shear' ? 0.5 + Math.random() * 0.3 : 0.85;
      const arms = [];
      for (const dir of [1, -1]) {
        const pts = [[u0, v0]];
        let u = u0, v = v0, ang = ang0, l = 0;
        const step = 0.035;
        while (l < len / 2) {
          ang += (Math.random() - 0.5) * 0.5;
          if (kind === 'shear') ang += (ang0 - ang) * 0.3; else ang += (ang0 - ang) * 0.25;
          u += Math.cos(ang) * step * dir / aspect; v += Math.sin(ang) * step * dir;
          if (v < 0.04 || v > 0.96) break;
          pts.push([u, v]); l += step;
        }
        arms.push(pts);
      }
      this.cracks.push({ arms, thr: i / count * 0.6 + Math.random() * 0.25, grow: 0, open: 0, branchAt: Math.random() });
    }
  }

  /** progress 0..1 overall → each crack grows once progress passes its threshold. */
  set(progress, open) {
    let changed = false;
    for (const c of this.cracks) {
      const g = Math.max(0, Math.min(1, (progress - c.thr) / 0.35));
      const o = g > 0 ? open : 0;
      if (Math.abs(g - c.grow) > 0.015 || Math.abs(o - c.open) > 0.02) { c.grow = g; c.open = o; changed = true; }
    }
    if (changed) this.dirty = true;
  }

  draw(now) {
    if (!this.dirty || now - this.lastDraw < 0.05) return;
    this.dirty = false; this.lastDraw = now;
    const g = this.g, W = this.c.width, H = this.c.height;
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    g.lineCap = 'round'; g.lineJoin = 'round';
    for (const c of this.cracks) {
      if (c.grow <= 0) continue;
      for (const pass of [0, 1]) {
        g.strokeStyle = pass ? '#fff' : 'rgba(255,255,255,0.28)';
        g.lineWidth = (pass ? 1.6 : 5) + c.open * (pass ? 7 : 12);
        for (const arm of c.arms) {
          const n = Math.max(2, Math.ceil(arm.length * c.grow));
          for (const off of [-1, 0, 1]) {
            g.beginPath();
            for (let i = 0; i < n; i++) {
              const x = (arm[i][0] + off) * W, y = (1 - arm[i][1]) * H;
              if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
            }
            g.stroke();
          }
        }
      }
    }
    this.tex.needsUpdate = true;
  }
}
