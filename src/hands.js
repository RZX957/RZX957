// First-person placeholder hands (hi-vis work jacket, bare hands), parented to
// the camera. Each arm is a small rig: elbow -> forearm -> wrist -> palm ->
// 3-segment tapered fingers + thumb. Poses are expressed as wrist position
// (camera space, metres) + forearm angles + wrist flex/deviation + finger
// curl/spread/thumb opposition, and every channel is driven by an exact
// critically-damped spring (stable for any dt). Channels further down the
// chain use softer springs, so wrists and fingers lag the arm: that lag is
// the overlapping action / whip that makes the throw read as weighty.
import * as THREE from 'three';

// ---------------------------------------------------------------- materials
const skin = new THREE.MeshStandardMaterial({ color: 0xd49a76, roughness: 0.62, metalness: 0, emissive: 0x2a0c04, emissiveIntensity: 0.35 });
const skinV = skin.clone(); skinV.vertexColors = true; skinV.roughness = 0.5;   // fingertips with nails baked in
const NAIL_RGB = [0xe8 / 0xd4, 0xc2 / 0x9a, 0xb0 / 0x76];                          // nail tint relative to skin
const sleeveMat = new THREE.MeshStandardMaterial({ color: 0xf06a14, roughness: 0.82, emissive: 0x3a1200, emissiveIntensity: 0.25 }); // hi-vis orange
const stripeMat = new THREE.MeshStandardMaterial({ color: 0xd8dde0, roughness: 0.22, metalness: 0.75, emissive: 0x3a3d40 });   // retro-reflective tape
const upperMat = sleeveMat.clone(); upperMat.side = THREE.DoubleSide; // crosses the near plane
const cuffMat = new THREE.MeshStandardMaterial({ color: 0x232323, roughness: 0.9 });                                            // elastic rib cuff

// ---------------------------------------------------------------- geometry helpers
// Tapered capsule along -z (base at z=0, tip at z=-len), built with a lathe.
function taperedCapsule(r0, r1, len, radial = 7, flat = 0.9) {
  const pts = [];
  const cap = 2;
  for (let i = 0; i <= cap; i++) { const a = -Math.PI / 2 + (i / cap) * Math.PI / 2; pts.push(new THREE.Vector2(Math.cos(a) * r0 + 1e-5, Math.sin(a) * r0)); }
  for (let i = 0; i <= cap; i++) { const a = (i / cap) * Math.PI / 2; pts.push(new THREE.Vector2(Math.cos(a) * r1 + 1e-5, len + Math.sin(a) * r1)); }
  const g = new THREE.LatheGeometry(pts, radial);
  g.rotateX(-Math.PI / 2);   // lathe +y -> -z
  g.scale(1.06, flat, 1);    // fingers are a little wider than thick
  return g;
}

// Rounded-box palm: a sphere pushed toward a superellipsoid, tapered to the wrist.
function palmGeometry(side) {
  const g = new THREE.SphereGeometry(1, 14, 10);
  const p = g.attributes.position;
  const sp = (v, e) => Math.sign(v) * Math.pow(Math.abs(v), e);
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    x = sp(x, 0.55); y = sp(y, 0.8); z = sp(z, 0.6);
    const toWrist = (z + 1) / 2;                 // z=+1 is the wrist end
    x *= 1 - 0.16 * toWrist;
    // thicker on the thumb side near the wrist, a little thinner at the knuckles
    const thumbSide = Math.max(0, -x * side);
    y *= 1 + 0.25 * thumbSide * toWrist - 0.12 * (1 - toWrist);
    // gentle cup: palm side concave, back of the hand arched
    y += (1 - x * x) * (y < 0 ? 0.18 : 0.12);
    p.setXYZ(i, x * 0.042, y * 0.0145, z * 0.05 - 0.05);
  }
  g.computeVertexNormals();
  return g;
}

function mesh(geo, mat, shadow = false) { const m = new THREE.Mesh(geo, mat); m.castShadow = shadow; return m; }

// Merge static parts into one geometry (fewer draw calls on phones). parts: [geometry, matrix?, rgb?]
const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
function xf(px, py, pz, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  return new THREE.Matrix4().compose(_p.set(px, py, pz), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz));
}
function merge(parts) {
  let nv = 0, ni = 0;
  const gs = parts.map(([g, m, c]) => {
    const h = g.clone();
    if (m) h.applyMatrix4(m);
    nv += h.attributes.position.count; ni += h.index ? h.index.count : h.attributes.position.count;
    return [h, c];
  });
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = new Float32Array(nv * 3);
  const idx = new (nv > 65535 ? Uint32Array : Uint16Array)(ni);
  let vo = 0, io = 0;
  for (const [h, c] of gs) {
    const n = h.attributes.position.count;
    pos.set(h.attributes.position.array, vo * 3);
    nor.set(h.attributes.normal.array, vo * 3);
    for (let i = 0; i < n; i++) { col[(vo + i) * 3] = c ? c[0] : 1; col[(vo + i) * 3 + 1] = c ? c[1] : 1; col[(vo + i) * 3 + 2] = c ? c[2] : 1; }
    if (h.index) { const a = h.index.array; for (let i = 0; i < a.length; i++) idx[io + i] = a[i] + vo; io += a.length; }
    else { for (let i = 0; i < n; i++) idx[io + i] = vo + i; io += n; }
    vo += n;
    h.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

// finger table: x across the palm (index nearest the thumb), base z, segment lengths, radius
const FINGERS = [
  { x: -0.0275, z: -0.094, len: [0.040, 0.025, 0.019], r: 0.0092, curl: 1.0, fan: -1.2 },
  { x: -0.0092, z: -0.098, len: [0.044, 0.028, 0.020], r: 0.0096, curl: 1.0, fan: -0.35 },
  { x: 0.0092, z: -0.096, len: [0.041, 0.026, 0.019], r: 0.0090, curl: 1.05, fan: 0.35 },
  { x: 0.0265, z: -0.089, len: [0.032, 0.020, 0.017], r: 0.0078, curl: 1.12, fan: 1.2 },
];

const FA = 0.24; // forearm length (elbow -> wrist)
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const REF_PITCH = -0.145; // camera pitch the throw keys were authored for (landscape)

// ---------------------------------------------------------------- one arm
const CH = ['px', 'py', 'pz', 'rx', 'ry', 'rz', 'wf', 'wd', 'curl', 'spread', 'thumb'];
// spring stiffness multiplier per channel: the chain gets softer toward the fingertips
const CH_K = { px: 1, py: 1, pz: 1, rx: 1, ry: 1, rz: 0.85, wf: 0.72, wd: 0.72, curl: 0.62, spread: 0.6, thumb: 0.62 };

class Hand {
  constructor(side) {
    this.side = side; // +1 right, -1 left
    this.root = new THREE.Group();        // elbow pivot; forearm points down -z
    this.root.rotation.order = 'YXZ';

    // --- sleeve (elbow region -> 7 cm short of the wrist), with soft fabric folds
    const sl = new THREE.CylinderGeometry(0.039, 0.05, 0.23, 16, 5, true);
    sl.rotateX(Math.PI / 2); // +y -> +z ; top (narrow) toward -z
    {
      const p = sl.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        const a = Math.atan2(y, x);
        const k = 1 + 0.045 * Math.sin(a * 3 + z * 55) * Math.sin(z * 31 + 1.3) + 0.02 * Math.sin(a * 5 - z * 80);
        p.setXYZ(i, x * k, y * k, z);
      }
      sl.computeVertexNormals();
    }
    // sleeve + rounded elbow cap in one mesh
    this.root.add(mesh(merge([
      [sl, xf(0, 0, -FA + 0.05 + 0.115)],
      [new THREE.SphereGeometry(0.05, 12, 8), xf(0, 0, 0.012)],
    ]), sleeveMat, true));
    const stripes = [];
    for (const zz of [-FA + 0.095, -FA + 0.135]) {
      const r = 0.039 + (0.05 - 0.039) * ((zz - (-FA + 0.05)) / 0.23) + 0.0033;
      stripes.push([new THREE.CylinderGeometry(r, r, 0.016, 16, 1, true), xf(0, 0, zz, Math.PI / 2)]);
    }
    this.root.add(mesh(merge(stripes), stripeMat));
    // upper arm (aimed at a fixed shoulder each frame)
    const ua = new THREE.CylinderGeometry(0.05, 0.058, 1, 14, 1, true);
    ua.translate(0, 0.5, 0); ua.rotateX(Math.PI / 2); // unit length along +z from the elbow
    this.upper = mesh(ua, upperMat, true);
    this.shoulder = new THREE.Vector3(0.19 * side, -0.27, 0.07);
    const cuff = mesh(new THREE.CylinderGeometry(0.0335, 0.038, 0.022, 14, 1, true), cuffMat);
    cuff.rotation.x = Math.PI / 2; cuff.position.z = -FA + 0.058; this.root.add(cuff);
    // forearm skin (wrist is elliptical: wider than thick)
    const fa = mesh(taperedCapsule(0.031, 0.0245, 0.085, 10, 0.78), skin, true);
    fa.position.z = -FA + 0.08; fa.scale.x = 1.12; this.root.add(fa);

    // --- wrist -> hand
    this.wrist = new THREE.Group();
    this.wrist.position.z = -FA;
    this.wrist.rotation.order = 'XYZ';
    this.root.add(this.wrist);
    this.hand = new THREE.Group();
    this.wrist.add(this.hand);

    // palm + thenar (thumb muscle) pad + knuckle bumps, one mesh
    const palmParts = [
      [palmGeometry(side)],
      [new THREE.SphereGeometry(1, 9, 7), xf(-0.021 * side, -0.006, -0.032, 0, 0.35 * side, 0, 0.017, 0.012, 0.028)],
    ];
    const kg = new THREE.SphereGeometry(1, 6, 4);
    for (const f of FINGERS) palmParts.push([kg, xf(f.x * side, 0.0065, f.z + 0.004, 0, 0, 0, f.r * 1.1, f.r * 0.8, f.r * 1.05)]);
    const palm = mesh(merge(palmParts), skin, true);
    palm.geometry.deleteAttribute('color');
    this.hand.add(palm);

    // fingers
    this.fingers = [];
    const nailGeo = new THREE.SphereGeometry(1, 6, 4);
    for (const f of FINGERS) {
      const base = new THREE.Group();
      base.position.set(f.x * side, -0.001, f.z);
      this.hand.add(base);
      let parent = base;
      const segs = [];
      for (let s = 0; s < 3; s++) {
        const seg = new THREE.Group();
        if (s > 0) seg.position.z = -f.len[s - 1];
        const r0 = f.r * (1 - s * 0.11), r1 = f.r * (1 - (s + 1) * 0.11) * (s === 2 ? 0.92 : 1);
        if (s < 2) seg.add(mesh(taperedCapsule(r0, r1, f.len[s]), skin));
        else {
          seg.add(mesh(merge([
            [taperedCapsule(r0, r1, f.len[s])],
            [nailGeo, xf(0, r1 * 0.72, -f.len[2] * 0.62, 0, 0, 0, r1 * 0.78, r1 * 0.28, f.len[2] * 0.42), NAIL_RGB],
          ]), skinV));
        }
        parent.add(seg);
        segs.push(seg);
        parent = seg;
      }
      this.fingers.push({ segs, def: f });
    }
    // thumb: CMC joint inside the thenar, two visible phalanges
    this.thumb = new THREE.Group();
    this.thumb.position.set(-0.026 * side, -0.009, -0.026);
    this.thumb.rotation.order = 'YXZ';
    this.hand.add(this.thumb);
    const t0 = mesh(taperedCapsule(0.0125, 0.0108, 0.026, 8), skin);
    this.thumb.add(t0);
    const t1 = new THREE.Group(); t1.position.z = -0.026; this.thumb.add(t1);
    t1.add(mesh(taperedCapsule(0.0108, 0.0098, 0.026, 7), skin));
    const t2 = new THREE.Group(); t2.position.z = -0.026; t1.add(t2);
    t2.add(mesh(merge([
      [taperedCapsule(0.0098, 0.0088, 0.024, 7)],
      [nailGeo, xf(0, 0.0072, -0.015, 0, 0, 0, 0.0072, 0.0026, 0.0095), NAIL_RGB],
    ]), skinV));
    this.thumbSegs = [t1, t2];

    this.cur = {}; this.vel = {}; this.target = {};
    for (const k of CH) { this.cur[k] = 0; this.vel[k] = 0; this.target[k] = 0; }
    this.offset = {}; for (const k of CH) this.offset[k] = 0; // additive (idle sway, pulses)
    this._dir = new THREE.Vector3();
    this._ua = new THREE.Vector3();
  }

  snap(pose) { for (const k of CH) { this.cur[k] = this.target[k] = pose[k] ?? 0; this.vel[k] = 0; } }
  setTarget(pose) { for (const k of CH) if (pose[k] !== undefined) this.target[k] = pose[k]; }

  update(dt, w) {
    // exact critically-damped spring step for every channel
    for (const k of CH) {
      const wk = w * CH_K[k];
      const e = Math.exp(-wk * dt);
      const tgt = this.target[k] + this.offset[k];
      const x0 = this.cur[k] - tgt, v0 = this.vel[k];
      const tmp = (v0 + wk * x0) * dt;
      this.cur[k] = tgt + (x0 + tmp) * e;
      this.vel[k] = (v0 - wk * tmp) * e;
    }
    this.apply();
  }

  apply() {
    const c = this.cur, s = this.side;
    // forearm direction from the angles; the elbow sits FA behind the wrist
    this.root.rotation.set(c.rx, c.ry, c.rz);
    const cx = Math.cos(c.rx), sx = Math.sin(c.rx), sy = Math.sin(c.ry), cy = Math.cos(c.ry);
    const d = this._dir.set(-cx * sy, sx, -cx * cy); // R_y R_x (0,0,-1)
    this.root.position.set(c.px - d.x * FA, c.py - d.y * FA, c.pz - d.z * FA);
    const e = this.root.position, sh = this.shoulder;
    const len = Math.max(0.05, e.distanceTo(sh));
    this.upper.position.copy(e);
    this.upper.scale.set(1, 1, len);
    this._ua.subVectors(sh, e).divideScalar(len);
    this.upper.quaternion.setFromUnitVectors(Z_AXIS, this._ua);
    this.wrist.rotation.set(c.wf, c.wd * s, 0);
    const curl = c.curl, sp = c.spread;
    for (const { segs, def } of this.fingers) {
      const k = curl * def.curl;
      segs[0].rotation.set(-k * 1.2 - 0.06, def.fan * (0.05 + sp * 0.11) * s, 0);
      segs[1].rotation.x = -k * 1.55 - 0.08 + sp * 0.06;
      segs[2].rotation.x = -k * 1.05 - 0.05 + sp * 0.04;
    }
    // thumb: opposition swings it under the palm toward the fingertips
    const o = c.thumb;
    this.thumb.rotation.set(-0.25 - o * 0.55 - curl * 0.15, (0.75 - o * 0.55 + sp * 0.25) * s, (-0.5 - o * 0.6) * s);
    this.thumbSegs[0].rotation.x = -0.1 - o * 0.35 - curl * 0.3;
    this.thumbSegs[1].rotation.x = -0.1 - o * 0.3 - curl * 0.35;
  }
}

// ---------------------------------------------------------------- poses (right hand, camera space)
// px,py,pz = wrist; rx = forearm pitch (+ up), ry = yaw (+ toward the left), rz = roll
// (0 = palm down, -pi/2 = palm facing left / thumb up, -pi = palm up);
// wf = wrist flex (+ cocked back, - snapped toward the palm); wd = deviation toward the thumb.
const P = {
  rest:    { px: 0.215, py: -0.2, pz: -0.34, rx: 0.5, ry: 0.38, rz: -0.85, wf: -0.12, wd: 0.0, curl: 0.45, spread: 0.08, thumb: 0.3 },
  // grip / ball: py and pz are relative to the held page centre (ball: to the crumpled ball)
  grip:    { px: 0.122, py: 0.0, pz: 0.075, rx: 0.12, ry: 0.06, rz: -1.68, wf: 0.05, wd: 0.0, curl: 0.45, spread: 0.12, thumb: 0.45 },
  ball:    { px: 0.098, py: -0.045, pz: 0.075, rx: 0.42, ry: 0.32, rz: -1.15, wf: -0.1, wd: 0.2, curl: 0.5, spread: 0.0, thumb: 0.8 },
  hold:    { px: 0.165, py: -0.2, pz: -0.37, rx: 0.62, ry: 0.36, rz: -1.75, wf: -0.25, wd: 0.15, curl: 0.52, spread: 0.0, thumb: 0.7 },
  push:    { px: -0.09, py: -0.17, pz: -0.5, rx: 0.08, ry: 0.72, rz: -0.3, wf: 0.35, wd: 0.0, curl: 0.12, spread: 0.6, thumb: 0.3 }, // shove the page toward the shredder (front-left)
  // throw keys
  windup:  { px: 0.2, py: -0.06, pz: -0.3, rx: 1.3, ry: 0.32, rz: -0.6, wf: 0.75, wd: 0.05, curl: 0.55, spread: 0.0, thumb: 0.8 },
  release: { px: 0.025, py: -0.035, pz: -0.59, rx: 0.62, ry: 0.42, rz: -0.35, wf: 0.0, wd: -0.15, curl: 0.3, spread: 0.45, thumb: 0.35 },
  snap:    { px: 0.015, py: -0.065, pz: -0.6, rx: 0.12, ry: 0.55, rz: 0.1, wf: -0.6, wd: -0.25, curl: 0.06, spread: 1.0, thumb: 0.05 },
  follow:  { px: 0.03, py: -0.165, pz: -0.5, rx: -0.22, ry: 0.52, rz: 0.3, wf: -0.25, wd: -0.25, curl: 0.2, spread: 0.55, thumb: 0.2 },
};

function mirror(p) { return { ...p, px: -p.px, ry: -p.ry, rz: -p.rz }; }
function lerpPose(a, b, t) { const o = {}; for (const k of CH) o[k] = a[k] + (b[k] - a[k]) * t; return o; }

export class Hands {
  constructor(camera) {
    this.camera = camera;
    this.group = new THREE.Group();
    camera.add(this.group);
    this.right = new Hand(1);
    this.left = new Hand(-1);
    this.group.add(this.right.root, this.left.root, this.right.upper, this.left.upper);
    this.right.snap(P.rest); this.left.snap(mirror(P.rest));
    this.stiffR = 12; this.stiffL = 12;
    this.mode = 'rest';
    this.timeline = null;
    this.time = 0;
    // held ball centre: on the palm side, cradled by the finger bases
    this.ballAnchor = new THREE.Object3D();
    this.ballAnchor.position.set(0.002, -0.046, -0.07);
    this.right.wrist.add(this.ballAnchor);
    this.aimYaw = 0;
    this.crumpleT = 0;
    this.squeeze = 0;
    // Where the held page centre is (camera space). The game can share its own vector:
    // hands.sheetPos = game.sheetPos. Otherwise it is estimated from the aspect ratio.
    this.sheetPos = null;
    this._sheet = new THREE.Vector3();
    this._v = new THREE.Vector3();
    this._prevAnchor = new THREE.Vector3();
  }

  // narrow (portrait) screens: pull the hands in so they stay on screen
  _xScale() {
    const a = this.camera.aspect || 1.6;
    const hw = Math.tan((this.camera.fov || 55) * Math.PI / 360) * a; // horizontal half-extent at 1 m
    return Math.min(1, Math.max(0.55, hw / 0.83));
  }

  _sheetCentre() {
    if (this.sheetPos) return this._sheet.copy(this.sheetPos);
    const k = Math.max(0, Math.min(1, ((this.camera.aspect || 1.6) - 0.9) / 0.3));
    return this._sheet.set(0, -0.1 - 0.09 * k, -0.4 - 0.03 * k);
  }

  _fit(p, mirrorIt = false) {
    const o = { ...p, px: p.px * this._xScale() };
    return mirrorIt ? mirror(o) : o;
  }

  // grip/ball poses are authored relative to the page centre
  _onSheet(p, mirrorIt = false) {
    const S = this._sheetCentre();
    const o = { ...p, px: S.x + p.px, py: S.y + p.py, pz: S.z + p.pz };
    return mirrorIt ? mirror(o) : o;
  }

  setMode(mode) {
    // a throw that has already released keeps its follow-through and ends at rest anyway
    if (mode === 'rest' && this.timeline && this.timeline.released) return;
    this._flushRelease();
    this.mode = mode;
    this.timeline = null;
    const R = this.right, Lh = this.left;
    if (mode === 'rest') { R.setTarget(this._fit(P.rest)); Lh.setTarget(this._fit(P.rest, true)); this.stiffR = this.stiffL = 9; }
    if (mode === 'grip') { R.setTarget(this._onSheet(P.grip)); Lh.setTarget(this._onSheet(P.grip, true)); this.stiffR = 15; this.stiffL = 14; }
    if (mode === 'hold') { R.setTarget(this._fit(P.hold)); Lh.setTarget(this._fit(P.rest, true)); this.stiffR = 13; this.stiffL = 8; }
    if (mode === 'push') { R.setTarget(this._fit(P.push)); Lh.setTarget(this._fit({ ...P.rest, px: 0.24, pz: -0.36 }, true)); this.stiffR = 13; this.stiffL = 9; }
  }

  // never strand a ball: an interrupted throw releases immediately (and still reports done)
  _flushRelease() {
    const tl = this.timeline;
    if (!tl) return;
    this.timeline = null;
    if (!tl.released) { tl.released = true; tl.releaseT = tl.t; tl.onRelease && tl.onRelease(); }
    tl.onDone && tl.onDone();
  }

  // Throw: anticipation (wind-up) -> fast forearm swing + wrist snap -> release at
  // peak forward hand speed -> follow-through -> overlapping settle back to rest.
  // onRelease fires exactly once (~0.13 s), onDone at ~0.7 s.
  throwAnim(aimYaw, power, onRelease, onDone) {
    this._flushRelease();
    this.mode = 'throw';
    this.aimYaw = aimYaw;
    const pw = Math.min(1, Math.max(0, power));
    const yaw = aimYaw;
    const R = this.right;
    const f = (p) => this._fit(p);
    // keep the release point fixed relative to the body whatever the camera pitch
    // (portrait layouts look further down): shift the swing keys in camera space
    const comp = this._pitchCompensation();
    const aim = (p, k, c = 1) => ({ ...p, px: p.px + yaw * 0.16 * k, ry: p.ry - yaw * 0.85 * k, py: p.py + comp.y * c, pz: p.pz + comp.z * c });
    const start = {}; for (const k of CH) start[k] = R.cur[k];
    const windup = aim(f({ ...P.windup, rx: P.windup.rx + 0.2 * pw, wf: P.windup.wf * (0.65 + 0.45 * pw), pz: P.windup.pz + 0.03 * pw }), 0.35, 0.5);
    const release = aim({ ...P.release, py: P.release.py + 0.012 * pw }, 1);   // body-relative: not squeezed by aspect
    const snap = aim({ ...P.snap, wf: P.snap.wf * (0.75 + 0.35 * pw), rx: P.snap.rx - 0.1 * pw }, 1.1);
    const follow = aim(f({ ...P.follow, rx: P.follow.rx - 0.15 * pw, py: P.follow.py - 0.03 * pw }), 1.1, 0.6);
    const rest = f(P.rest);
    this.timeline = {
      t: 0, released: false, onRelease, onDone, pw,
      keys: [
        { at: 0.0, pose: start },
        { at: 0.03, pose: { ...lerpPose(start, windup, 0.55), rz: start.rz + (windup.rz - start.rz) * 0.9 } },
        { at: 0.072, pose: windup },
        { at: 0.135, pose: release },
        { at: 0.19, pose: snap },
        { at: 0.36, pose: follow },
        { at: 0.62, pose: lerpPose(follow, rest, 0.7) },
        { at: 0.8, pose: rest },
      ],
      // stiffness envelope: snappy through the swing, loose in the settle
      stiff: [[0, 70], [0.2, 70], [0.3, 30], [0.5, 14], [0.8, 9]],
      releaseMin: 0.112, releaseMax: 0.16,
      end: 0.7,
      prevFwd: -1e9,
    };
    this._anchorLocal(this._prevAnchor);
    // the free arm drifts forward a little for balance, then relaxes
    this.left.setTarget(this._fit({ ...P.rest, px: 0.17, py: -0.15, pz: -0.37, rx: 0.4, curl: 0.3 }, true));
    this.stiffL = 7;
  }

  setCrumple(t, squeezePulse) {
    // hands close in as the paper collapses; fingers curl round the ball; rhythmic squeezes
    this.crumpleT = t;
    const close = Math.min(1, t * 1.2);
    const e = close * close * (3 - 2 * close);
    const pose = lerpPose(this._onSheet(P.grip), this._onSheet(P.ball), e);
    const pulse = squeezePulse || 0;
    const sq = Math.max(0, pulse);
    pose.px -= sq * 0.009 * (1 - 0.4 * e);
    pose.curl = Math.min(1, pose.curl + sq * 0.12);
    pose.wd += sq * 0.06;
    pose.rx += pulse * 0.025;
    pose.thumb += sq * 0.1;
    this.squeeze = sq;
    this.right.setTarget(pose);
    this.left.setTarget(mirror(pose));
    this.stiffR = this.stiffL = 18 + e * 6;
  }

  _pitchCompensation() {
    const cam = this.camera;
    if (!cam.quaternion) return { y: 0, z: 0 };
    const pitch = new THREE.Euler().setFromQuaternion(cam.quaternion, 'YXZ').x;
    // reference body point (release spot) relative to the eye, world axes
    const ry = -0.073, rz = -0.54;
    const toCam = (a) => ({ y: ry * Math.cos(a) + rz * Math.sin(a), z: -ry * Math.sin(a) + rz * Math.cos(a) });
    const now = toCam(pitch), ref = toCam(REF_PITCH); // R_x(-pitch) * offset
    const clamp = (v) => Math.max(-0.14, Math.min(0.14, v));
    return { y: clamp(now.y - ref.y), z: clamp(now.z - ref.z) };
  }

  _anchorLocal(out) {
    const R = this.right;
    R.root.updateMatrix(); R.wrist.updateMatrix();
    return out.copy(this.ballAnchor.position).applyMatrix4(R.wrist.matrix).applyMatrix4(R.root.matrix);
  }

  _evalKeys(keys, t) {
    let i = 0;
    while (i < keys.length - 2 && t > keys[i + 1].at) i++;
    const k0 = keys[Math.max(0, i - 1)], k1 = keys[i], k2 = keys[i + 1], k3 = keys[Math.min(keys.length - 1, i + 2)];
    const u = Math.min(1, Math.max(0, (t - k1.at) / (k2.at - k1.at)));
    const out = {};
    const u2 = u * u, u3 = u2 * u;
    const dt = k2.at - k1.at;
    for (const k of CH) {
      const p1 = k1.pose[k], p2 = k2.pose[k];
      // Catmull-Rom tangents on a non-uniform timeline
      const m1 = k1 === k0 ? 0 : (p2 - k0.pose[k]) / (k2.at - k0.at) * dt;
      const m2 = k3 === k2 ? 0 : (k3.pose[k] - p1) / (k3.at - k1.at) * dt;
      out[k] = (2 * u3 - 3 * u2 + 1) * p1 + (u3 - 2 * u2 + u) * m1 + (-2 * u3 + 3 * u2) * p2 + (u3 - u2) * m2;
    }
    return out;
  }

  update(dt) {
    if (!(dt > 0)) return;
    // sub-step so springs, the key curves and release detection behave at low frame rates
    const n = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = dt / n;
    for (let i = 0; i < n; i++) this._step(h);
  }

  _step(dt) {
    this.time += dt;
    const tl = this.timeline;
    const R = this.right, Lh = this.left;
    if (tl) {
      tl.t += dt;
      R.setTarget(this._evalKeys(tl.keys, tl.t));
      const S = tl.stiff;
      let j = 0; while (j < S.length - 2 && tl.t > S[j + 1][0]) j++;
      const u = Math.min(1, Math.max(0, (tl.t - S[j][0]) / (S[j + 1][0] - S[j][0])));
      this.stiffR = S[j][1] + (S[j + 1][1] - S[j][1]) * u;
      if (tl.t > 0.32 && this.stiffL < 8) { Lh.setTarget(this._fit(P.rest, true)); this.stiffL = 8; }
    }
    // idle life: breathing sway, slightly out of phase between hands; quieter mid-throw
    const calm = tl && tl.t < 0.4 ? 0.15 : 1;
    const t = this.time;
    for (const [hd, ph] of [[R, 0], [Lh, 1.7]]) {
      const o = hd.offset;
      o.py = Math.sin(t * 1.25 + ph) * 0.0035 * calm;
      o.px = Math.sin(t * 0.7 + ph * 2.1) * 0.002 * calm * hd.side;
      o.rx = Math.sin(t * 1.25 + ph + 0.6) * 0.012 * calm;
      o.rz = Math.sin(t * 0.9 + ph) * 0.02 * calm * hd.side;
      o.curl = Math.sin(t * 0.55 + ph) * 0.03 * calm;
    }
    R.update(dt, this.stiffR);
    Lh.update(dt, this.stiffL);

    if (tl) {
      // release exactly once, when the hand's forward speed peaks
      const a = this._anchorLocal(this._v);
      const yaw = this.aimYaw;
      const dirx = Math.sin(yaw) * 0.81, diry = 0.59, dirz = -Math.cos(yaw) * 0.81;
      const fwd = ((a.x - this._prevAnchor.x) * dirx + (a.y - this._prevAnchor.y) * diry + (a.z - this._prevAnchor.z) * dirz) / dt;
      this._prevAnchor.copy(a);
      if (!tl.released) {
        if ((tl.t >= tl.releaseMin && fwd < tl.prevFwd) || tl.t >= tl.releaseMax) {
          tl.released = true;
          tl.releaseT = tl.t;
          tl.onRelease && tl.onRelease();
        }
        tl.prevFwd = fwd;
      }
      if (tl.t >= tl.end && tl.released) {
        this.timeline = null; this.mode = 'rest';
        R.setTarget(this._fit(P.rest)); this.stiffR = 9;
        tl.onDone && tl.onDone();
      }
    }
  }

  getBallWorldPosition(out) {
    this.ballAnchor.updateWorldMatrix(true, false);
    return this.ballAnchor.getWorldPosition(out);
  }
}
