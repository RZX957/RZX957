// PRESS station — real-time brittle fracture + lightweight rigid bodies.
//
//  • Voronoi fracture by convex plane clipping (research 04 §2.1): every cell is the
//    sample's convex polyhedron ∩ the bisector half-spaces of its nearest seeds.
//    Sutherland–Hodgman per face, the cut points form a convex cap polygon = the
//    fracture face (material group 1). Impact-centred seeds r = R·u^p.
//  • ShardBatch: ALL fragments live in one non-indexed BufferGeometry with two groups
//    (outer skin / fracture faces) → 2 draw calls for any number of shards; the CPU
//    transforms local vertices each frame (a few thousand verts, no allocations).
//  • Rigid bodies: semi-implicit Euler, per-support-point plane contacts with
//    restitution + Coulomb friction impulses (gives tumbling, spin and settling),
//    scalar inertia (sphere-equivalent), soft sphere separation between shards, sleeping.
import * as THREE from 'three';
import { NOISE_GLSL } from '../core/hotmetal.js';
import { BLACKBODY_GLSL } from '../core/blackbody.js';

// ------------------------------------------------------------------ polyhedron clipping
/** faces: [{p:number[] (xyz…), inner:bool}] – keeps the half-space n·x ≤ d. */
export function clipFaces(faces, nx, ny, nz, d) {
  const out = [];
  const cap = [];
  for (let f = 0; f < faces.length; f++) {
    const P = faces[f].p, m = P.length / 3;
    const np = [];
    for (let i = 0; i < m; i++) {
      const j = (i + 1) % m;
      const ax = P[i * 3], ay = P[i * 3 + 1], az = P[i * 3 + 2];
      const bx = P[j * 3], by = P[j * 3 + 1], bz = P[j * 3 + 2];
      const da = nx * ax + ny * ay + nz * az - d;
      const db = nx * bx + ny * by + nz * bz - d;
      if (da <= 0) np.push(ax, ay, az);
      if ((da <= 0) !== (db <= 0)) {
        const t = da / (da - db);
        const x = ax + (bx - ax) * t, y = ay + (by - ay) * t, z = az + (bz - az) * t;
        np.push(x, y, z); cap.push(x, y, z);
      }
    }
    if (np.length >= 9) out.push({ p: np, inner: faces[f].inner });
  }
  if (cap.length >= 9) {
    // order cap points around the plane normal
    let cx = 0, cy = 0, cz = 0; const k = cap.length / 3;
    for (let i = 0; i < k; i++) { cx += cap[i * 3]; cy += cap[i * 3 + 1]; cz += cap[i * 3 + 2]; }
    cx /= k; cy /= k; cz /= k;
    const n = new THREE.Vector3(nx, ny, nz);
    const u = new THREE.Vector3(Math.abs(nx) < 0.9 ? 1 : 0, Math.abs(nx) < 0.9 ? 0 : 1, 0).cross(n).normalize();
    const v = new THREE.Vector3().crossVectors(n, u);
    const pts = [];
    for (let i = 0; i < k; i++) {
      const x = cap[i * 3] - cx, y = cap[i * 3 + 1] - cy, z = cap[i * 3 + 2] - cz;
      pts.push({ a: Math.atan2(x * v.x + y * v.y + z * v.z, x * u.x + y * u.y + z * u.z), x: cap[i * 3], y: cap[i * 3 + 1], z: cap[i * 3 + 2] });
    }
    pts.sort((a, b) => a.a - b.a);
    const p = [];
    let lx = 1e9, ly = 1e9, lz = 1e9;
    for (const q of pts) {
      if (Math.abs(q.x - lx) + Math.abs(q.y - ly) + Math.abs(q.z - lz) < 1e-6) continue;
      p.push(q.x, q.y, q.z); lx = q.x; ly = q.y; lz = q.z;
    }
    if (p.length >= 9 && Math.abs(p[0] - lx) + Math.abs(p[1] - ly) + Math.abs(p[2] - lz) < 1e-6) p.length -= 3;
    if (p.length >= 9) out.push({ p, inner: true });
  }
  return out;
}

function facesMaxDist(faces, sx, sy, sz) {
  let m = 0;
  for (const f of faces) for (let i = 0; i < f.p.length; i += 3) {
    const d = (f.p[i] - sx) ** 2 + (f.p[i + 1] - sy) ** 2 + (f.p[i + 2] - sz) ** 2;
    if (d > m) m = d;
  }
  return Math.sqrt(m);
}

/** Voronoi cells of a convex polyhedron. seeds: Vector3[] (same frame as faces). */
export function voronoiCells(baseFaces, seeds) {
  const cells = [];
  for (let i = 0; i < seeds.length; i++) {
    const s = seeds[i];
    const others = seeds.filter((_, j) => j !== i).sort((a, b) => a.distanceToSquared(s) - b.distanceToSquared(s));
    let faces = baseFaces;
    for (const o of others) {
      const dist = o.distanceTo(s);
      if (dist * 0.5 > facesMaxDist(faces, s.x, s.y, s.z)) break;
      const nx = (o.x - s.x) / dist, ny = (o.y - s.y) / dist, nz = (o.z - s.z) / dist;
      const d = nx * (o.x + s.x) * 0.5 + ny * (o.y + s.y) * 0.5 + nz * (o.z + s.z) * 0.5;
      faces = clipFaces(faces, nx, ny, nz, d);
      if (faces.length < 4) break;
    }
    if (faces.length >= 4) cells.push(faces);
  }
  return cells;
}

/**
 * Turn a convex face list into body render data.
 * smoothNormal(x,y,z, fnx,fny,fnz, out) optionally supplies outer-skin normals.
 */
export function facesToBody(faces, smoothNormal) {
  // centroid + volume via tetrahedra from the vertex average
  let ax = 0, ay = 0, az = 0, cnt = 0;
  for (const f of faces) for (let i = 0; i < f.p.length; i += 3) { ax += f.p[i]; ay += f.p[i + 1]; az += f.p[i + 2]; cnt++; }
  ax /= cnt; ay /= cnt; az /= cnt;
  let vol = 0, cx = 0, cy = 0, cz = 0;
  const tris = []; // [x0..z2, inner]
  for (const f of faces) {
    const P = f.p, m = P.length / 3;
    // face centroid for orientation
    let fx = 0, fy = 0, fz = 0;
    for (let i = 0; i < m; i++) { fx += P[i * 3]; fy += P[i * 3 + 1]; fz += P[i * 3 + 2]; }
    fx /= m; fy /= m; fz /= m;
    for (let i = 1; i < m - 1; i++) {
      let a = 0, b = i, c = i + 1;
      const e1x = P[b * 3] - P[a * 3], e1y = P[b * 3 + 1] - P[a * 3 + 1], e1z = P[b * 3 + 2] - P[a * 3 + 2];
      const e2x = P[c * 3] - P[a * 3], e2y = P[c * 3 + 1] - P[a * 3 + 1], e2z = P[c * 3 + 2] - P[a * 3 + 2];
      let nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
      const len = Math.hypot(nx, ny, nz);
      if (len < 1e-12) continue;
      if (nx * (fx - ax) + ny * (fy - ay) + nz * (fz - az) < 0) { const t = b; b = c; c = t; nx = -nx; ny = -ny; nz = -nz; }
      tris.push([P[a * 3], P[a * 3 + 1], P[a * 3 + 2], P[b * 3], P[b * 3 + 1], P[b * 3 + 2], P[c * 3], P[c * 3 + 1], P[c * 3 + 2], nx / len, ny / len, nz / len, f.inner]);
      // signed tetra volume against the average point
      const ux = P[a * 3] - ax, uy = P[a * 3 + 1] - ay, uz = P[a * 3 + 2] - az;
      const vx = P[b * 3] - ax, vy = P[b * 3 + 1] - ay, vz = P[b * 3 + 2] - az;
      const wx = P[c * 3] - ax, wy = P[c * 3 + 1] - ay, wz = P[c * 3 + 2] - az;
      const v6 = ux * (vy * wz - vz * wy) - uy * (vx * wz - vz * wx) + uz * (vx * wy - vy * wx);
      vol += v6 / 6;
      cx += v6 / 6 * (ax + (P[a * 3] + P[b * 3] + P[c * 3] - 3 * ax) / 4 + 0);
      cy += v6 / 6 * (ay + (P[a * 3 + 1] + P[b * 3 + 1] + P[c * 3 + 1] - 3 * ay) / 4);
      cz += v6 / 6 * (az + (P[a * 3 + 2] + P[b * 3 + 2] + P[c * 3 + 2] - 3 * az) / 4);
    }
  }
  vol = Math.abs(vol);
  const com = vol > 1e-12 ? new THREE.Vector3(Math.abs(cx / vol) > 0 ? cx / vol : ax, cy / vol, cz / vol) : new THREE.Vector3(ax, ay, az);
  if (!(vol > 1e-12) || !isFinite(com.x)) com.set(ax, ay, az);
  const outer = [], outerN = [], outerL = [], inner = [], innerN = [], innerL = [];
  const sn = new THREE.Vector3();
  for (const t of tris) {
    const dst = t[12] ? inner : outer, dn = t[12] ? innerN : outerN, dl = t[12] ? innerL : outerL;
    for (let k = 0; k < 3; k++) {
      const x = t[k * 3], y = t[k * 3 + 1], z = t[k * 3 + 2];
      dst.push(x - com.x, y - com.y, z - com.z);
      dl.push(x, y, z);
      if (!t[12] && smoothNormal) { smoothNormal(x, y, z, t[9], t[10], t[11], sn); dn.push(sn.x, sn.y, sn.z); }
      else dn.push(t[9], t[10], t[11]);
    }
  }
  // support points: unique vertices
  const sup = [];
  const seen = new Set();
  for (const f of faces) for (let i = 0; i < f.p.length; i += 3) {
    const key = `${Math.round(f.p[i] * 2e4)},${Math.round(f.p[i + 1] * 2e4)},${Math.round(f.p[i + 2] * 2e4)}`;
    if (seen.has(key)) continue; seen.add(key);
    sup.push(f.p[i] - com.x, f.p[i + 1] - com.y, f.p[i + 2] - com.z);
  }
  return {
    com, volume: vol,
    outer: new Float32Array(outer), outerN: new Float32Array(outerN), outerL: new Float32Array(outerL),
    inner: new Float32Array(inner), innerN: new Float32Array(innerN), innerL: new Float32Array(innerL),
    supports: new Float32Array(sup.length > 90 ? decimate(sup, 90) : sup),
  };
}

function decimate(arr, max) {
  const n = arr.length / 3, step = n / max, out = [];
  for (let i = 0; i < max; i++) { const k = Math.floor(i * step); out.push(arr[k * 3], arr[k * 3 + 1], arr[k * 3 + 2]); }
  return out;
}

// ------------------------------------------------------------------ rigid body
const _m = new THREE.Matrix3();
const _q = new THREE.Quaternion();
const _m4 = new THREE.Matrix4();
const _r = new THREE.Vector3(), _vp = new THREE.Vector3(), _t = new THREE.Vector3(), _rn = new THREE.Vector3();

export class Body {
  constructor(data, density, temp) {
    Object.assign(this, data);
    this.pos = data.com.clone();
    this.q = new THREE.Quaternion();
    this.v = new THREE.Vector3();
    this.w = new THREE.Vector3();
    let r2 = 0;
    const S = this.supports;
    for (let i = 0; i < S.length; i += 3) r2 = Math.max(r2, S[i] ** 2 + S[i + 1] ** 2 + S[i + 2] ** 2);
    this.radius = Math.sqrt(r2) || 0.005;
    this.mass = Math.max(1e-4, density * Math.max(this.volume, 1e-9));
    // sphere-equivalent inertia using the volume radius (stable, spins nicely)
    const rv = Math.cbrt(Math.max(this.volume, 1e-9) * 3 / (4 * Math.PI));
    this.invI = 1 / (0.4 * this.mass * Math.max(rv, this.radius * 0.6) ** 2);
    this.temp = temp;
    this.sleep = false; this.still = 0;
    this.lastHit = 0;
    this.offOuter = 0; this.offInner = 0;
  }
}

/** planes: [{n:Vector3, d, test(p)->bool, e, mu, tag}] — contact when n·p < d. */
export function stepBodies(bodies, dt, planes, onImpact) {
  const g = 9.81;
  for (const b of bodies) {
    if (b.sleep) continue;
    b.v.y -= g * dt;
    b.v.multiplyScalar(Math.exp(-dt * 0.05));
    b.w.multiplyScalar(Math.exp(-dt * 0.35));
    b.pos.addScaledVector(b.v, dt);
    const wl = b.w.length();
    if (wl > 1e-6) { _q.setFromAxisAngle(_t.copy(b.w).multiplyScalar(1 / wl), wl * dt); b.q.premultiply(_q).normalize(); }
    _m.setFromMatrix4(_m4.makeRotationFromQuaternion(b.q));
    const me = _m.elements;
    const S = b.supports;
    let contact = false;
    for (const pl of planes) {
      // deepest support point against this plane
      let best = 0, bi = -1;
      for (let i = 0; i < S.length; i += 3) {
        const lx = S[i], ly = S[i + 1], lz = S[i + 2];
        const wx = me[0] * lx + me[3] * ly + me[6] * lz + b.pos.x;
        const wy = me[1] * lx + me[4] * ly + me[7] * lz + b.pos.y;
        const wz = me[2] * lx + me[5] * ly + me[8] * lz + b.pos.z;
        const pen = pl.d - (pl.n.x * wx + pl.n.y * wy + pl.n.z * wz);
        if (pen > best && pl.test(wx, wy, wz, pen)) { best = pen; bi = i; }
      }
      if (bi < 0) continue;
      contact = true;
      const lx = S[bi], ly = S[bi + 1], lz = S[bi + 2];
      _r.set(me[0] * lx + me[3] * ly + me[6] * lz, me[1] * lx + me[4] * ly + me[7] * lz, me[2] * lx + me[5] * ly + me[8] * lz);
      b.pos.addScaledVector(pl.n, best * 0.9);
      _vp.crossVectors(b.w, _r).add(b.v);
      if (pl.vel) _vp.sub(pl.vel);
      const vn = _vp.dot(pl.n);
      if (vn < 0) {
        _rn.crossVectors(_r, pl.n);
        const k = 1 / b.mass + b.invI * _rn.lengthSq();
        const e = vn < -0.8 ? pl.e : 0;
        const jn = -(1 + e) * vn / k;
        b.v.addScaledVector(pl.n, jn / b.mass);
        b.w.addScaledVector(_rn, jn * b.invI);
        // friction
        _vp.crossVectors(b.w, _r).add(b.v);
        if (pl.vel) _vp.sub(pl.vel);
        _t.copy(_vp).addScaledVector(pl.n, -_vp.dot(pl.n));
        const vt = _t.length();
        if (vt > 1e-5) {
          _t.multiplyScalar(1 / vt);
          _rn.crossVectors(_r, _t);
          const kt = 1 / b.mass + b.invI * _rn.lengthSq();
          const jt = Math.min(vt / kt, pl.mu * jn);
          b.v.addScaledVector(_t, -jt / b.mass);
          b.w.addScaledVector(_rn, -jt * b.invI);
        }
        if (-vn > 0.7 && onImpact) onImpact(b, -vn, pl, _r);
      }
    }
    if (contact && b.v.lengthSq() < 0.004 && b.w.lengthSq() < 0.3) { b.still += dt; if (b.still > 0.5) { b.sleep = true; b.v.set(0, 0, 0); b.w.set(0, 0, 0); } }
    else b.still = 0;
  }
  // soft separation between shards (keeps piles from interpenetrating badly)
  for (let i = 0; i < bodies.length; i++) {
    const a = bodies[i];
    for (let j = i + 1; j < bodies.length; j++) {
      const c = bodies[j];
      if (a.sleep && c.sleep) continue;
      const dx = c.pos.x - a.pos.x, dy = c.pos.y - a.pos.y, dz = c.pos.z - a.pos.z;
      const rr = (a.radius + c.radius) * 0.55;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 >= rr * rr || d2 < 1e-12) continue;
      const d = Math.sqrt(d2), pen = rr - d;
      const nx = dx / d, ny = dy / d, nz = dz / d;
      const wa = c.mass / (a.mass + c.mass), wc = 1 - wa;
      if (!a.sleep) { a.pos.x -= nx * pen * wa; a.pos.y -= ny * pen * wa; a.pos.z -= nz * pen * wa; }
      if (!c.sleep) { c.pos.x += nx * pen * wc; c.pos.y += ny * pen * wc; c.pos.z += nz * pen * wc; }
      const rv = (c.v.x - a.v.x) * nx + (c.v.y - a.v.y) * ny + (c.v.z - a.v.z) * nz;
      if (rv < 0) {
        const jj = -rv * 1.3 / (1 / a.mass + 1 / c.mass);
        if (!a.sleep) a.v.addScaledVector(_t.set(nx, ny, nz), -jj / a.mass);
        if (!c.sleep) c.v.addScaledVector(_t.set(nx, ny, nz), jj / c.mass);
        if (a.sleep && -rv > 0.5) a.sleep = false;
        if (c.sleep && -rv > 0.5) c.sleep = false;
      }
    }
  }
}

// ------------------------------------------------------------------ shard batch
export class ShardBatch {
  constructor(parent, outerMat, innerMat, maxVerts = 60000) {
    this.max = maxVerts;
    const g = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(maxVerts * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.nrm = new THREE.BufferAttribute(new Float32Array(maxVerts * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.heat = new THREE.BufferAttribute(new Float32Array(maxVerts * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.lpos = new THREE.BufferAttribute(new Float32Array(maxVerts * 3), 3);
    g.setAttribute('position', this.pos);
    g.setAttribute('normal', this.nrm);
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(maxVerts * 2), 2));
    g.setAttribute('heat', this.heat);
    g.setAttribute('lpos', this.lpos);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4);
    this.geo = g;
    this.mesh = new THREE.Mesh(g, [outerMat, innerMat]);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true; this.mesh.receiveShadow = true;
    this.mesh.visible = false;
    parent.add(this.mesh);
    this.bodies = [];
    this.outerCount = 0; this.innerCount = 0;
  }

  /** bodies positions are in the PARENT's local frame. */
  set(bodies, polish = 0.4, scale = 0) {
    let no = 0, ni = 0;
    const fit = [];
    for (const b of bodies) {
      if (no + ni + (b.outer.length + b.inner.length) / 3 > this.max) break;
      fit.push(b); no += b.outer.length / 3; ni += b.inner.length / 3;
    }
    this.bodies = fit;
    this.outerCount = no; this.innerCount = ni;
    let oo = 0, oi = no;
    const L = this.lpos.array, H = this.heat.array;
    for (const b of fit) {
      b.offOuter = oo; b.offInner = oi;
      L.set(b.outerL, oo * 3); L.set(b.innerL, oi * 3);
      const vo = b.outer.length / 3, vi = b.inner.length / 3;
      for (let k = 0; k < vo; k++) { const h = (oo + k) * 4; H[h] = b.temp; H[h + 1] = scale; H[h + 2] = 20; H[h + 3] = polish; }
      for (let k = 0; k < vi; k++) { const h = (oi + k) * 4; H[h] = b.temp; H[h + 1] = 0; H[h + 2] = 20; H[h + 3] = 0; }
      oo += vo; oi += vi;
    }
    this.lpos.needsUpdate = true; this.heat.needsUpdate = true;
    this.geo.clearGroups();
    this.geo.addGroup(0, no, 0);
    this.geo.addGroup(no, ni, 1);
    this.geo.setDrawRange(0, no + ni);
    this.mesh.visible = fit.length > 0;
    this.update(true);
  }

  clear() { this.bodies = []; this.mesh.visible = false; }

  update(heatDirty = false) {
    const P = this.pos.array, N = this.nrm.array, H = this.heat.array;
    const m4 = new THREE.Matrix4();
    for (const b of this.bodies) {
      m4.makeRotationFromQuaternion(b.q);
      const e = m4.elements;
      const px = b.pos.x, py = b.pos.y, pz = b.pos.z;
      for (let pass = 0; pass < 2; pass++) {
        const src = pass ? b.inner : b.outer, sn = pass ? b.innerN : b.outerN, off = pass ? b.offInner : b.offOuter;
        for (let i = 0, n = src.length; i < n; i += 3) {
          const x = src[i], y = src[i + 1], z = src[i + 2], o = off * 3 + i;
          P[o] = e[0] * x + e[4] * y + e[8] * z + px;
          P[o + 1] = e[1] * x + e[5] * y + e[9] * z + py;
          P[o + 2] = e[2] * x + e[6] * y + e[10] * z + pz;
          const a = sn[i], bb = sn[i + 1], c = sn[i + 2];
          N[o] = e[0] * a + e[4] * bb + e[8] * c;
          N[o + 1] = e[1] * a + e[5] * bb + e[9] * c;
          N[o + 2] = e[2] * a + e[6] * bb + e[10] * c;
        }
        if (heatDirty) {
          const cnt = src.length / 3;
          for (let k = 0; k < cnt; k++) H[(off + k) * 4] = b.temp;
        }
      }
    }
    const n = this.outerCount + this.innerCount;
    this.pos.clearUpdateRanges(); this.pos.addUpdateRange(0, n * 3); this.pos.needsUpdate = true;
    this.nrm.clearUpdateRanges(); this.nrm.addUpdateRange(0, n * 3); this.nrm.needsUpdate = true;
    if (heatDirty) { this.heat.clearUpdateRanges(); this.heat.addUpdateRange(0, n * 4); this.heat.needsUpdate = true; }
  }
}

// ------------------------------------------------------------------ fracture-face material
/**
 * mode 0 = brittle cleavage: per-grain Voronoi facets, each tilted 5–25° → crystalline glints
 * mode 1 = ductile: dull grey microvoid dimples (low-frequency bumpy normal, rough, darker)
 * mode 2 = grey cast iron: dark charcoal graphite face with faint flake sparkle
 * (research 04 §1.4). Glows with the per-vertex heat.x temperature.
 */
export function createFractureMaterial(metal, mode, grainScale = 900) {
  const f0 = metal.pbr.f0;
  const col = new THREE.Color();
  if (mode === 2) col.setRGB(0.16, 0.16, 0.17);
  else if (mode === 1) col.setRGB(f0[0] * 0.55, f0[1] * 0.55, f0[2] * 0.55);
  else col.setRGB(f0[0] * 0.95, f0[1] * 0.95, f0[2] * 0.97);
  const mat = new THREE.MeshPhysicalMaterial({
    color: col, metalness: mode === 2 ? 0.35 : mode === 1 ? 0.75 : 1.0,
    roughness: mode === 1 ? 0.78 : 0.3, envMapIntensity: 1.0,
  });
  const uniforms = { uGrain: { value: grainScale }, uMode: { value: mode } };
  mat.userData.uniforms = uniforms;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 heat;\nattribute vec3 lpos;\nvarying vec4 vHeatF;\nvarying vec3 vL;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHeatF = heat; vL = lpos;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec4 vHeatF; varying vec3 vL; uniform float uGrain, uMode;
${NOISE_GLSL}
${BLACKBODY_GLSL}
vec3 fwp_hash3(vec3 p) {
  p = vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6)));
  return fract(sin(p) * 43758.5453);
}
vec4 fwp_vor(vec3 x) {
  vec3 i = floor(x), f = fract(x); float d1 = 8.0, d2 = 8.0; vec3 id = vec3(0.0);
  for (int a = -1; a <= 1; a++) for (int b = -1; b <= 1; b++) for (int c = -1; c <= 1; c++) {
    vec3 g = vec3(float(a), float(b), float(c));
    vec3 r = g + fwp_hash3(i + g) - f; float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; id = i + g; } else if (d < d2) d2 = d;
  }
  return vec4(fwp_hash3(id * 1.7 + 3.1), sqrt(d2) - sqrt(d1));
}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
vec4 fwV = fwp_vor(vL * uGrain);
float fwEdge = smoothstep(0.0, 0.1, fwV.w);
if (uMode < 0.5) diffuseColor.rgb *= mix(0.5, 1.15, fwV.x) * mix(0.55, 1.0, fwEdge);
else if (uMode < 1.5) diffuseColor.rgb *= 0.7 + 0.45 * fw_fbm(vL * uGrain * 0.5);
else diffuseColor.rgb *= mix(0.55, 1.35, fwV.x * fwV.x);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
if (uMode < 0.5) roughnessFactor = mix(0.14, 0.4, fwV.y);
else if (uMode > 1.5) roughnessFactor = mix(0.3, 0.9, fwV.y);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  vec3 tilt = fwV.xyz - 0.5; float s = 0.6;
  if (uMode > 0.5 && uMode < 1.5) {
    vec3 q = vL * uGrain * 0.9; float e = 0.25;
    tilt = vec3(fw_noise(q + vec3(e,0,0)) - fw_noise(q - vec3(e,0,0)), fw_noise(q + vec3(0,e,0)) - fw_noise(q - vec3(0,e,0)), fw_noise(q + vec3(0,0,e)) - fw_noise(q - vec3(0,0,e)));
    s = 2.2;
  } else if (uMode > 1.5) s = 0.4;
  normal = normalize(normal + tilt * s);
}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance += fw_blackbody(vHeatF.x) * 2.2;`);
  };
  mat.customProgramCacheKey = () => 'fw-press-fracture';
  return mat;
}
