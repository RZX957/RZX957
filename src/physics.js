// Paper-ball physics. No three.js dependency so it can be unit-tested in node.
// Quadratic air drag (crumpled paper has a low terminal velocity, ~6 m/s),
// Magnus lift from spin (curve shots), wind, and collisions against the
// floor, walls, boxes, waste-bin shells/rims and other balls.

export const PHYS = {
  g: 9.81,
  drag: 0.17,          // 0.5*rho*Cd*A/m  (1/m)
  magnus: 0.0065,
  restitution: 0.32,
  friction: 0.55,
  radius: 0.034,
  sleepSpeed: 0.06,
};

const v3 = (x = 0, y = 0, z = 0) => ({ x, y, z });

export class Ball {
  constructor(pos, vel, spin) {
    this.p = v3(pos.x, pos.y, pos.z);
    this.v = v3(vel.x, vel.y, vel.z);
    this.w = v3(spin.x, spin.y, spin.z); // angular velocity rad/s
    this.r = PHYS.radius;
    this.age = 0;
    this.sleeping = false;
    this.sleepT = 0;
    this.state = 'flying';  // flying | in | miss
    this.touched = { rim: false, binWall: false, floor: false, wall: false, box: false };
    this.inBin = null;
    this.userData = {};
  }
}

export class PhysicsWorld {
  constructor() {
    this.balls = [];
    this.boxes = [];      // {min:{x,y,z}, max:{x,y,z}, tag}
    this.bins = [];       // {x, z, h, rTop, rBot, vx, tag}
    this.room = { minX: -4, maxX: 4, minZ: -10, maxZ: 2.5, maxY: 3.2 };
    this.wind = v3();
    this.onImpact = null;   // (ball, kind, speed, bin?)
    this.onBinEnter = null; // (ball, bin)
  }

  add(ball) { this.balls.push(ball); return ball; }
  remove(ball) { const i = this.balls.indexOf(ball); if (i >= 0) this.balls.splice(i, 1); }

  binRadiusAt(bin, y) {
    const t = Math.min(Math.max(y / bin.h, 0), 1);
    return bin.rBot + (bin.rTop - bin.rBot) * t;
  }

  step(dt) {
    for (const bin of this.bins) {
      if (bin.vx) {
        bin.x += bin.vx * dt;
        if (bin.x > bin.maxX) { bin.x = bin.maxX; bin.vx = -Math.abs(bin.vx); }
        if (bin.x < bin.minX) { bin.x = bin.minX; bin.vx = Math.abs(bin.vx); }
      }
    }
    for (const b of this.balls) {
      if (b.sleeping) continue;
      b.age += dt;
      this.integrate(b, dt);
      this.collideStatic(b);
    }
    this.collideBalls();
    for (const b of this.balls) {
      if (b.sleeping) continue;
      this.checkScore(b, dt);
      const sp = Math.hypot(b.v.x, b.v.y, b.v.z);
      if (sp < PHYS.sleepSpeed && b.age > 0.3) {
        b.sleepT += dt;
        if (b.sleepT > 0.35) { b.sleeping = true; b.v.x = b.v.y = b.v.z = 0; b.w.x = b.w.y = b.w.z = 0; }
      } else b.sleepT = 0;
    }
  }

  integrate(b, dt) {
    const rx = b.v.x - this.wind.x, ry = b.v.y - this.wind.y, rz = b.v.z - this.wind.z;
    const sp = Math.hypot(rx, ry, rz);
    const k = PHYS.drag * sp;
    // magnus: w x v
    const mx = b.w.y * rz - b.w.z * ry;
    const my = b.w.z * rx - b.w.x * rz;
    const mz = b.w.x * ry - b.w.y * rx;
    // tiny chaotic flutter: crumpled balls are lumpy
    const fl = Math.sin(b.age * 23.0 + (b.userData.seed || 0)) * 0.25 * Math.min(sp, 6) / 6;
    b.v.x += (-k * rx + PHYS.magnus * mx + fl) * dt;
    b.v.y += (-PHYS.g - k * ry + PHYS.magnus * my) * dt;
    b.v.z += (-k * rz + PHYS.magnus * mz) * dt;
    b.p.x += b.v.x * dt; b.p.y += b.v.y * dt; b.p.z += b.v.z * dt;
    // spin decays in air
    const wd = Math.exp(-0.25 * dt);
    b.w.x *= wd; b.w.y *= wd; b.w.z *= wd;
  }

  // Resolve contact with outward normal n (unit), penetration depth pen.
  contact(b, nx, ny, nz, pen, kind, bin, rest = PHYS.restitution) {
    b.p.x += nx * pen; b.p.y += ny * pen; b.p.z += nz * pen;
    const vn = b.v.x * nx + b.v.y * ny + b.v.z * nz;
    if (vn >= 0) return;
    // tangential velocity
    const tx = b.v.x - vn * nx, ty = b.v.y - vn * ny, tz = b.v.z - vn * nz;
    const f = 1 - PHYS.friction * Math.min(1, -vn * 0.9 + 0.15);
    const e = -vn < 0.35 ? 0 : rest;
    b.v.x = tx * f - vn * e * nx;
    b.v.y = ty * f - vn * e * ny;
    b.v.z = tz * f - vn * e * nz;
    // impart spin from friction (rolling-ish)
    const r = b.r;
    b.w.x = (ny * tz - nz * ty) / r * 0.6 + b.w.x * 0.3;
    b.w.y = (nz * tx - nx * tz) / r * 0.6 + b.w.y * 0.3;
    b.w.z = (nx * ty - ny * tx) / r * 0.6 + b.w.z * 0.3;
    if (kind === 'rim') b.touched.rim = true;
    else if (kind === 'binwall') b.touched.binWall = true;
    else if (kind === 'floor') b.touched.floor = true;
    else if (kind === 'wall') b.touched.wall = true;
    else if (kind === 'box') b.touched.box = true;
    if (-vn > 0.25 && this.onImpact) this.onImpact(b, kind, -vn, bin);
  }

  collideStatic(b) {
    const r = b.r, p = b.p, R = this.room;
    if (p.y < r) this.contact(b, 0, 1, 0, r - p.y, 'floor');
    if (p.y > R.maxY - r) this.contact(b, 0, -1, 0, p.y - (R.maxY - r), 'wall');
    if (p.x < R.minX + r) this.contact(b, 1, 0, 0, R.minX + r - p.x, 'wall');
    if (p.x > R.maxX - r) this.contact(b, -1, 0, 0, p.x - (R.maxX - r), 'wall');
    if (p.z < R.minZ + r) this.contact(b, 0, 0, 1, R.minZ + r - p.z, 'wall');
    if (p.z > R.maxZ - r) this.contact(b, 0, 0, -1, p.z - (R.maxZ - r), 'wall');

    for (const bx of this.boxes) {
      const cx = Math.max(bx.min.x, Math.min(p.x, bx.max.x));
      const cy = Math.max(bx.min.y, Math.min(p.y, bx.max.y));
      const cz = Math.max(bx.min.z, Math.min(p.z, bx.max.z));
      let dx = p.x - cx, dy = p.y - cy, dz = p.z - cz;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < r * r) {
        let d = Math.sqrt(d2);
        if (d < 1e-6) { dx = 0; dy = 1; dz = 0; d = 1; this.contact(b, 0, 1, 0, r, 'box'); continue; }
        this.contact(b, dx / d, dy / d, dz / d, r - d, 'box');
      }
    }

    for (const bin of this.bins) this.collideBin(b, bin);
  }

  collideBin(b, bin) {
    const r = b.r, p = b.p;
    const dx = p.x - bin.x, dz = p.z - bin.z;
    const d = Math.hypot(dx, dz) || 1e-6;
    const ux = dx / d, uz = dz / d;
    const y = p.y - (bin.y || 0);
    if (y > bin.h + r * 2 || y < -r || d > bin.rTop + r * 3) return;
    const th = 0.006; // wall half-thickness
    // rim (torus): closest point on the rim circle
    const rimX = bin.x + ux * bin.rTop, rimZ = bin.z + uz * bin.rTop, rimY = (bin.y || 0) + bin.h;
    let ex = p.x - rimX, ey = p.y - rimY, ez = p.z - rimZ;
    let ed = Math.hypot(ex, ey, ez);
    const tube = 0.008;
    if (ed < r + tube) {
      if (ed < 1e-6) { ex = 0; ey = 1; ez = 0; ed = 1; }
      this.contact(b, ex / ed, ey / ed, ez / ed, r + tube - ed, 'rim', bin, 0.45);
      return;
    }
    if (y < 0 || y > bin.h) return;
    const wr = this.binRadiusAt(bin, y);
    const inside = d < wr;
    // wall slope normal (frustum): approximately radial
    if (inside) {
      if (d > wr - r - th) this.contact(b, -ux, 0, -uz, d - (wr - r - th), 'binwall', bin, 0.2);
      // bottom
      if (y < r + 0.01) this.contact(b, 0, 1, 0, r + 0.01 - y, 'binbottom', bin, 0.15);
    } else {
      if (d < wr + r + th) this.contact(b, ux, 0, uz, wr + r + th - d, 'binwall', bin, 0.35);
    }
  }

  collideBalls() {
    const B = this.balls;
    for (let i = 0; i < B.length; i++) {
      const a = B[i];
      for (let j = i + 1; j < B.length; j++) {
        const c = B[j];
        if (a.sleeping && c.sleeping) continue;
        const dx = c.p.x - a.p.x, dy = c.p.y - a.p.y, dz = c.p.z - a.p.z;
        const rr = a.r + c.r;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= rr * rr || d2 < 1e-10) continue;
        const d = Math.sqrt(d2);
        const nx = dx / d, ny = dy / d, nz = dz / d;
        const pen = rr - d;
        const wa = a.sleeping ? 0 : 1, wc = c.sleeping ? 0 : 1;
        const ws = wa + wc;
        a.p.x -= nx * pen * wa / ws; a.p.y -= ny * pen * wa / ws; a.p.z -= nz * pen * wa / ws;
        c.p.x += nx * pen * wc / ws; c.p.y += ny * pen * wc / ws; c.p.z += nz * pen * wc / ws;
        const rv = (c.v.x - a.v.x) * nx + (c.v.y - a.v.y) * ny + (c.v.z - a.v.z) * nz;
        if (rv < 0) {
          const jimp = -(1 + 0.25) * rv / ws;
          a.v.x -= jimp * nx * wa; a.v.y -= jimp * ny * wa; a.v.z -= jimp * nz * wa;
          c.v.x += jimp * nx * wc; c.v.y += jimp * ny * wc; c.v.z += jimp * nz * wc;
          if (-rv > 0.8) {
            // wake a sleeping ball that got hit hard
            if (a.sleeping) { a.sleeping = false; a.sleepT = 0; }
            if (c.sleeping) { c.sleeping = false; c.sleepT = 0; }
            if (this.onImpact) this.onImpact(a, 'ball', -rv);
          }
        }
      }
    }
  }

  checkScore(b, dt) {
    if (b.state !== 'flying') return;
    for (const bin of this.bins) {
      const y = b.p.y - (bin.y || 0);
      const d = Math.hypot(b.p.x - bin.x, b.p.z - bin.z);
      if (y < bin.h * 0.8 && y > 0 && d < this.binRadiusAt(bin, y) - b.r * 0.3) {
        b.state = 'in'; b.inBin = bin;
        if (this.onBinEnter) this.onBinEnter(b, bin);
        return;
      }
    }
    if (b.age > 6 || (b.sleeping) || (b.sleepT > 0.2 && b.age > 0.6)) {
      b.state = 'miss';
      if (this.onBinEnter) this.onBinEnter(b, null);
    }
  }
}
