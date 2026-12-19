// Placeholder first-person hands built from capsules, driven by poses that
// are blended with critically-damped springs so everything feels physical.
import * as THREE from 'three';

const skin = new THREE.MeshStandardMaterial({ color: 0xd9a07c, roughness: 0.55, metalness: 0 });
const sleeveMat = new THREE.MeshStandardMaterial({ color: 0xe8661f, roughness: 0.8 });   // hi-vis work jacket
const stripeMat = new THREE.MeshStandardMaterial({ color: 0xdedede, roughness: 0.3, metalness: 0.6, emissive: 0x222222 });
const gloveCuff = new THREE.MeshStandardMaterial({ color: 0x2b2b2b, roughness: 0.7 });

function capsule(r, len, mat) {
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 4, 10), mat);
  m.castShadow = true;
  return m;
}

class Hand {
  constructor(side) {
    this.side = side; // +1 right, -1 left
    this.root = new THREE.Group();      // wrist
    // forearm + sleeve, extending back toward the elbow (+z in hand space)
    const arm = capsule(0.028, 0.26, skin);
    arm.rotation.x = Math.PI / 2; arm.position.z = 0.16; this.root.add(arm);
    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.3, 14), sleeveMat);
    sleeve.rotation.x = Math.PI / 2; sleeve.position.z = 0.34; this.root.add(sleeve);
    const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.0465, 0.0465, 0.025, 14), stripeMat);
    stripe.rotation.x = Math.PI / 2; stripe.position.z = 0.27; this.root.add(stripe);
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.031, 0.033, 0.03, 12), gloveCuff);
    cuff.rotation.x = Math.PI / 2; cuff.position.z = 0.04; this.root.add(cuff);
    // palm
    const palm = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), skin);
    palm.scale.set(0.042, 0.016, 0.048);
    palm.position.z = -0.03; palm.castShadow = true;
    this.root.add(palm);
    this.fingers = [];
    const fx = [-0.027, -0.009, 0.009, 0.027];
    const fl = [0.020, 0.024, 0.023, 0.018];
    for (let i = 0; i < 4; i++) {
      const base = new THREE.Group();
      base.position.set(fx[i] * side, 0, -0.072);
      this.root.add(base);
      let parent = base;
      const segs = [];
      for (let s = 0; s < 3; s++) {
        const len = fl[i] * (1 - s * 0.22);
        const seg = new THREE.Group();
        if (s > 0) seg.position.z = -fl[i] * (1 - (s - 1) * 0.22) - 0.004;
        const c = capsule(0.0085 - s * 0.001, len, skin);
        c.rotation.x = Math.PI / 2; c.position.z = -len / 2;
        seg.add(c);
        parent.add(seg);
        segs.push(seg);
        parent = seg;
      }
      this.fingers.push(segs);
    }
    // thumb
    this.thumb = new THREE.Group();
    this.thumb.position.set(-0.04 * side, -0.004, -0.03);
    this.root.add(this.thumb);
    const t1 = new THREE.Group(); this.thumb.add(t1);
    const tc = capsule(0.01, 0.024, skin); tc.rotation.x = Math.PI / 2; tc.position.z = -0.014; t1.add(tc);
    const t2 = new THREE.Group(); t2.position.z = -0.03; t1.add(t2);
    const tc2 = capsule(0.009, 0.018, skin); tc2.rotation.x = Math.PI / 2; tc2.position.z = -0.011; t2.add(tc2);
    this.thumbSegs = [t1, t2];
    this.thumb.rotation.y = 0.7 * side;

    // animated state (current) + spring velocities
    this.cur = { px: 0, py: 0, pz: 0, rx: 0, ry: 0, rz: 0, curl: 0, spread: 0 };
    this.vel = { px: 0, py: 0, pz: 0, rx: 0, ry: 0, rz: 0, curl: 0, spread: 0 };
    this.target = { ...this.cur };
  }

  snap(pose) { Object.assign(this.cur, pose); Object.assign(this.target, pose); for (const k in this.vel) this.vel[k] = 0; }

  update(dt, stiffness) {
    const w = stiffness;           // natural frequency
    // exact critically-damped spring step: stable for any dt / stiffness
    const e = Math.exp(-w * dt);
    for (const k in this.cur) {
      const x0 = this.cur[k] - this.target[k], v0 = this.vel[k];
      const tmp = (v0 + w * x0) * dt;
      this.cur[k] = this.target[k] + (x0 + tmp) * e;
      this.vel[k] = (v0 - w * tmp) * e;
    }
    const c = this.cur;
    this.root.position.set(c.px, c.py, c.pz);
    this.root.rotation.set(c.rx, c.ry, c.rz, 'YXZ');
    const curl = c.curl;
    this.fingers.forEach((segs, i) => {
      segs[0].rotation.x = -curl * 1.25 - 0.08;
      segs[1].rotation.x = -curl * 1.45 - 0.05;
      segs[2].rotation.x = -curl * 1.1;
      segs[0].rotation.y = (i - 1.5) * c.spread * 0.12 * this.side;
    });
    this.thumbSegs[0].rotation.x = -curl * 0.6;
    this.thumbSegs[1].rotation.x = -curl * 0.8;
    this.thumb.rotation.y = (0.7 - curl * 0.5) * this.side;
  }
}

// Poses in camera space (metres). Wrist position + rotation.
const P = {
  rest:     { px: 0.2, py: -0.36, pz: -0.3, rx: 0.4, ry: 0.0, rz: 0.3, curl: 0.35, spread: 0 },
  grip:     { px: 0.155, py: -0.06, pz: -0.42, rx: 0.2, ry: 0.15, rz: 1.35, curl: 0.25, spread: 0.3 },
  hold:     { px: 0.075, py: -0.17, pz: -0.37, rx: 0.15, ry: 0.15, rz: 0.15, curl: 0.62, spread: 0 },
  windup:   { px: 0.11, py: -0.12, pz: -0.25, rx: -0.75, ry: 0.15, rz: 0.15, curl: 0.62, spread: 0 },
  release:  { px: 0.03, py: -0.05, pz: -0.56, rx: 0.75, ry: -0.05, rz: 0.05, curl: 0.0, spread: 1 },
  follow:   { px: 0.0, py: -0.22, pz: -0.5, rx: 1.0, ry: -0.2, rz: -0.1, curl: 0.15, spread: 0.6 },
  push:     { px: 0.05, py: -0.12, pz: -0.4, rx: 0.1, ry: 0.0, rz: 0.4, curl: 0.0, spread: 0.6 },
};

function mirror(p) { return { ...p, px: -p.px, ry: -p.ry, rz: -p.rz }; }

export class Hands {
  constructor(camera) {
    this.group = new THREE.Group();
    camera.add(this.group);
    this.right = new Hand(1);
    this.left = new Hand(-1);
    this.group.add(this.right.root, this.left.root);
    this.right.snap(P.rest); this.left.snap(mirror(P.rest));
    this.stiffR = 14; this.stiffL = 14;
    this.mode = 'rest';
    this.timeline = null;
    // where the held ball sits relative to the right wrist
    this.ballAnchor = new THREE.Object3D();
    this.ballAnchor.position.set(-0.005, 0.045, -0.072);
    this.right.root.add(this.ballAnchor);
    this.aimYaw = 0;
    this.crumpleT = 0;
    this.squeeze = 0;
  }

  setMode(mode) {
    this.mode = mode;
    this.timeline = null;
    const R = this.right.target, L = this.left.target;
    if (mode === 'rest') { Object.assign(R, P.rest); Object.assign(L, mirror(P.rest)); this.stiffR = this.stiffL = 10; }
    if (mode === 'grip') { Object.assign(R, P.grip); Object.assign(L, mirror(P.grip)); this.stiffR = this.stiffL = 16; }
    if (mode === 'hold') { Object.assign(R, P.hold); Object.assign(L, mirror(P.rest)); this.stiffR = 16; this.stiffL = 9; }
    if (mode === 'push') { Object.assign(R, P.push); Object.assign(L, mirror(P.push)); this.stiffR = this.stiffL = 14; }
  }

  // Throw animation: windup -> release (onRelease callback) -> follow -> rest
  throwAnim(aimYaw, power, onRelease, onDone) {
    this.mode = 'throw';
    const yaw = aimYaw;
    const pw = Math.min(1, power);
    this.timeline = {
      t: 0, released: false, onRelease, onDone,
      keys: [
        { at: 0.0, pose: { ...P.windup, px: P.windup.px + yaw * 0.06, ry: 0.15 - yaw * 0.6 }, stiff: 38 },
        { at: 0.09, pose: { ...P.release, px: P.release.px + yaw * 0.16, ry: -yaw * 0.9, py: P.release.py + pw * 0.03 }, stiff: 60 },
        { at: 0.24, pose: { ...P.follow, px: P.follow.px + yaw * 0.18, ry: -yaw }, stiff: 22 },
        { at: 0.6, pose: P.rest, stiff: 9 },
      ],
      releaseAt: 0.135,
      end: 0.75,
    };
    Object.assign(this.left.target, mirror(P.rest));
  }

  setCrumple(t, squeezePulse) {
    // hands close in as the paper collapses; fingers curl
    this.crumpleT = t;
    const R = this.right.target, L = this.left.target;
    const close = Math.min(1, t * 1.25);
    const pulse = squeezePulse * 0.012;
    R.px = P.grip.px - close * 0.095 - pulse;
    R.py = P.grip.py - close * 0.02;
    R.pz = P.grip.pz + close * 0.03;
    R.curl = 0.25 + close * 0.6 + squeezePulse * 0.15;
    R.rz = P.grip.rz - close * 0.25;
    L.px = -R.px; L.py = R.py; L.pz = R.pz; L.curl = R.curl; L.rz = -R.rz; L.rx = R.rx; L.ry = -R.ry;
  }

  update(dt) {
    const tl = this.timeline;
    if (tl) {
      tl.t += dt;
      let k = tl.keys[0];
      for (const key of tl.keys) if (tl.t >= key.at) k = key;
      Object.assign(this.right.target, k.pose);
      this.stiffR = k.stiff;
      if (!tl.released && tl.t >= tl.releaseAt) { tl.released = true; tl.onRelease && tl.onRelease(); }
      if (tl.t >= tl.end) { this.timeline = null; this.mode = 'rest'; tl.onDone && tl.onDone(); }
    }
    this.right.update(dt, this.stiffR);
    this.left.update(dt, this.stiffL);
  }

  getBallWorldPosition(out) {
    this.ballAnchor.updateWorldMatrix(true, false);
    return this.ballAnchor.getWorldPosition(out);
  }
}
