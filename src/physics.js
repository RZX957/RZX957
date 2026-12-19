// Paper-ball physics. No three.js dependency so it can be unit-tested in node
// (see tests/physics.test.mjs).
//
// Flight: quadratic air drag (a 5-7 g, 7 cm crumpled ball has a terminal
// velocity of ~7 m/s), Magnus lift from spin (curve shots), wind, and a
// lumpy-ball "flutter": each ball has a body-fixed asymmetry that tumbles with
// its spin and produces a small, smoothly varying side force.
//
// Contacts: every surface is resolved with a rigid-ball impulse model
// (restitution + Coulomb friction acting at the contact point, so spin and
// linear velocity are coupled: balls bounce, skid, then roll, and rolling
// resistance from the lumps stops them). Fast balls are sub-stepped so they
// never move more than ~1/3 of their radius between collision tests, and thin
// shells (bin walls) remember which side the ball came from, so nothing
// tunnels even at 12.5 m/s.
//
// Bins are frustums described in their meridional (radius, height) plane:
// a thick slanted wall segment, a torus rim tube on top and a bottom disk.

export const PHYS = {
  g: 9.81,
  drag: 0.19,          // 0.5*rho*Cd*A/m (1/m) -> terminal velocity sqrt(g/drag) ~ 7.2 m/s
  magnus: 0.0078,      // a = magnus * (w x v)
  spinDecay: 0.35,     // air spin damping (1/s)
  flutter: 0.025,      // lumpy side force, fraction of the drag force (varies per ball)
  radius: 0.034,
  inertia: 0.5,        // I / (m r^2): between a solid ball (0.4) and a shell (0.67)
  restitution: 0.34,   // floor
  friction: 0.5,
  restMin: 0.32,       // impacts slower than this (m/s) don't bounce
  rollResist: 0.42,    // lumpy ball rolling resistance (decel = rollResist * g)
  sleepSpeed: 0.05,
  sleepSpin: 1.5,
  sleepTime: 0.35,
  substep: 0.33,       // max travel per collision sub-step, in radii
  wallThick: 0.003,    // bin wall half thickness
  rimTube: 0.008,
  binFloor: 0.006,     // inner bottom height of a bin
  missTimeout: 7,
  surf: {              // [restitution, friction]
    floor: [0.34, 0.5],
    wall: [0.36, 0.4],
    box: [0.3, 0.45],
    rim: [0.3, 0.32],
    binwall: [0.2, 0.6],
    binbottom: [0.1, 0.7],
  },
};

const v3 = (x = 0, y = 0, z = 0) => ({ x, y, z });

// small deterministic hash -> [0,1)
function hash01(x) {
  const s = Math.sin(x * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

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
    // internals
    this._sp = v3(pos.x, pos.y, pos.z); // position before the current sub-step
    this._ax = null;                    // body-fixed lump axis (lazy, from userData.seed)
    this._fl = 0;                       // per-ball flutter strength
    this._support = 1e9;                // time since last contact of any kind
    this._rimT = 1e9;                   // time since last rim contact
    this._rimStall = 0;
  }
}

export class PhysicsWorld {
  constructor() {
    this.balls = [];
    this.boxes = [];      // {min:{x,y,z}, max:{x,y,z}, tag}
    this.bins = [];       // {x, z, y, h, rTop, rBot, vx, minX, maxX, kind}
    this.room = { minX: -4, maxX: 4, minZ: -10, maxZ: 2.5, maxY: 3.2 };
    this.wind = v3();
    this.onImpact = null;   // (ball, kind, speed, bin?)
    this.onBinEnter = null; // (ball, binOrNull)
    this.iterations = 3;    // ball-ball relaxation passes per step
    this._h = 1 / 240;
  }

  add(ball) { this.balls.push(ball); return ball; }

  remove(ball) {
    const i = this.balls.indexOf(ball);
    if (i < 0) return;
    this.balls.splice(i, 1);
    // wake whatever was resting on it (and whatever rests on those)
    const queue = [ball];
    while (queue.length) {
      const q = queue.pop();
      for (const o of this.balls) {
        if (!o.sleeping || o.p.y < q.p.y - 0.01) continue;
        const d = Math.hypot(o.p.x - q.p.x, o.p.y - q.p.y, o.p.z - q.p.z);
        if (d < o.r + q.r + 0.01) { this.wake(o); queue.push(o); }
      }
    }
  }

  wake(b) { if (b.sleeping) { b.sleeping = false; b.sleepT = 0; } }

  binRadiusAt(bin, y) {
    const t = Math.min(Math.max(y / bin.h, 0), 1);
    return bin.rBot + (bin.rTop - bin.rBot) * t;
  }

  step(dt) {
    this._h = dt;
    for (const bin of this.bins) {
      const x0 = bin.x;
      if (bin.vx) {
        bin.x += bin.vx * dt;
        if (bin.x > bin.maxX) { bin.x = bin.maxX; bin.vx = -Math.abs(bin.vx); }
        if (bin.x < bin.minX) { bin.x = bin.minX; bin.vx = Math.abs(bin.vx); }
      }
      bin._dx = bin.x - x0;
      bin._vx = bin._dx / dt;
    }

    for (const b of this.balls) {
      if (b.sleeping) { this._sleepingFollow(b); continue; }
      b.age += dt;
      b._support += dt;
      b._rimT += dt;
      const sp = Math.hypot(b.v.x, b.v.y, b.v.z);
      const n = Math.min(10, Math.max(1, Math.ceil(sp * dt / (b.r * PHYS.substep))));
      const h = dt / n;
      for (let i = 0; i < n; i++) {
        b._sp.x = b.p.x; b._sp.y = b.p.y; b._sp.z = b.p.z;
        this.integrate(b, h);
        this.collideStatic(b, h, true);
      }
    }

    for (let it = 0; it < this.iterations; it++) {
      for (const b of this.balls) { b._sp.x = b.p.x; b._sp.y = b.p.y; b._sp.z = b.p.z; }
      if (!this.collideBalls(dt, it === 0)) break;
      // keep pile pressure from pushing balls through walls
      for (const b of this.balls) if (!b.sleeping && b._pushed) this.collideStatic(b, dt, false);
    }

    for (const b of this.balls) {
      if (b.sleeping) continue;
      this._rimStallBreaker(b, dt);
      const bvx = b.inBin ? (b.inBin._vx || 0) : 0;   // rest relative to a moving bin
      const sp = Math.hypot(b.v.x - bvx, b.v.y, b.v.z);
      const ws = Math.hypot(b.w.x, b.w.y, b.w.z);
      const canSleep = b.age > 0.25 && b._support < 0.05 && b._rimT > 0.2;
      if (canSleep && sp < PHYS.sleepSpeed && ws < PHYS.sleepSpin * 4) {
        b.sleepT += dt;
        if (b.sleepT > PHYS.sleepTime) {
          b.sleeping = true;
          b.v.x = b.v.y = b.v.z = 0; b.w.x = b.w.y = b.w.z = 0;
        }
      } else b.sleepT = 0;
      this.checkScore(b, dt);
    }
    // balls that went to sleep this step still need resolving
    for (const b of this.balls) if (b.sleeping && b.state === 'flying') this.checkScore(b, dt);
  }

  // sleeping balls ride along inside moving bins and wake if a moving bin hits them
  _sleepingFollow(b) {
    if (b.inBin && b.inBin.vx) { b.p.x += b.inBin._dx; b.v.x = b.inBin._vx; return; }
    for (const bin of this.bins) {
      if (!bin._dx) continue;
      const s = Math.hypot(b.p.x - bin.x, b.p.z - bin.z);
      if (s < bin.rTop + b.r + PHYS.rimTube + 0.004 && b.p.y - (bin.y || 0) < bin.h + b.r + PHYS.rimTube) this.wake(b);
    }
  }

  _lazyInit(b) {
    const seed = b.userData.seed ?? (Math.random() * 1000);
    const u = hash01(seed), v = hash01(seed + 17.3);
    const th = u * Math.PI * 2, z = v * 2 - 1, q = Math.sqrt(1 - z * z);
    b._ax = v3(q * Math.cos(th), z, q * Math.sin(th));
    b._fl = PHYS.flutter * (0.55 + 0.9 * hash01(seed + 5.1));
  }

  integrate(b, dt) {
    if (!b._ax) this._lazyInit(b);
    const rx = b.v.x - this.wind.x, ry = b.v.y - this.wind.y, rz = b.v.z - this.wind.z;
    const sp = Math.hypot(rx, ry, rz);
    const k = PHYS.drag * sp;
    const w = b.w;
    // Magnus: w x v
    const M = PHYS.magnus;
    let ax = M * (w.y * rz - w.z * ry);
    let ay = M * (w.z * rx - w.x * rz) - PHYS.g;
    let az = M * (w.x * ry - w.y * rx);
    ax -= k * rx; ay -= k * ry; az -= k * rz;
    // lumpy flutter: body-fixed asymmetry, projected perpendicular to the airflow
    const a = b._ax;
    if (sp > 0.3) {
      const ux = rx / sp, uy = ry / sp, uz = rz / sp;
      const d = a.x * ux + a.y * uy + a.z * uz;
      const f = b._fl * k * sp;
      ax += f * (a.x - d * ux); ay += f * (a.y - d * uy); az += f * (a.z - d * uz);
    }
    b.v.x += ax * dt; b.v.y += ay * dt; b.v.z += az * dt;
    b.p.x += b.v.x * dt; b.p.y += b.v.y * dt; b.p.z += b.v.z * dt;
    // tumble the lump axis with the spin
    const nx = a.x + (w.y * a.z - w.z * a.y) * dt;
    const ny = a.y + (w.z * a.x - w.x * a.z) * dt;
    const nz = a.z + (w.x * a.y - w.y * a.x) * dt;
    const il = 1 / (Math.hypot(nx, ny, nz) || 1);
    a.x = nx * il; a.y = ny * il; a.z = nz * il;
    const wd = Math.exp(-PHYS.spinDecay * dt);
    w.x *= wd; w.y *= wd; w.z *= wd;
  }

  // Resolve contact with outward unit normal n and penetration pen.
  // sv = surface velocity (moving bins). Impulses act at the contact point.
  contact(b, nx, ny, nz, pen, kind, bin = null, dt = this._h, primary = true, svx = 0) {
    b.p.x += nx * pen; b.p.y += ny * pen; b.p.z += nz * pen;
    b._support = 0;
    if (kind === 'rim') { b.touched.rim = true; b._rimT = 0; }
    else if (kind === 'binwall') b.touched.binWall = true;
    else if (kind === 'floor') b.touched.floor = true;
    else if (kind === 'wall') b.touched.wall = true;
    else if (kind === 'box') b.touched.box = true;

    const rvx = b.v.x - svx, rvy = b.v.y, rvz = b.v.z;
    const vn = rvx * nx + rvy * ny + rvz * nz;
    const [rest, mu] = PHYS.surf[kind] || PHYS.surf.box;
    const r = b.r, w = b.w;
    let jn = 0;
    if (vn < 0) {
      const e = -vn < PHYS.restMin ? 0 : rest;
      jn = -(1 + e) * vn;
      b.v.x += jn * nx; b.v.y += jn * ny; b.v.z += jn * nz;
      if (-vn > 0.25 && this.onImpact) this.onImpact(b, kind, -vn, bin);
    }
    if (!primary && jn === 0) return;
    // contact point slip velocity: v + w x (-r n)
    const cx = b.v.x - svx - r * (w.y * nz - w.z * ny);
    const cy = b.v.y - r * (w.z * nx - w.x * nz);
    const cz = b.v.z - r * (w.x * ny - w.y * nx);
    const cn = cx * nx + cy * ny + cz * nz;
    let tx = cx - cn * nx, ty = cy - cn * ny, tz = cz - cn * nz;
    const tl = Math.hypot(tx, ty, tz);
    // normal load this sub-step: impact impulse, or the share of gravity pressing in
    const load = jn + Math.max(0, ny) * PHYS.g * dt * (primary ? 1 : 0);
    if (tl > 1e-6) {
      tx /= tl; ty /= tl; tz /= tl;
      const K = 1 + 1 / PHYS.inertia;
      const jt = Math.min(mu * load, tl / K);
      b.v.x -= jt * tx; b.v.y -= jt * ty; b.v.z -= jt * tz;
      const s = jt / (PHYS.inertia * r);       // dw = jt (n x t) / (I r)
      w.x += s * (ny * tz - nz * ty);
      w.y += s * (nz * tx - nx * tz);
      w.z += s * (nx * ty - ny * tx);
    }
    // rolling resistance of a lumpy ball on supporting surfaces
    if (primary && ny > 0.3 && -vn < 0.6) {
      const ux = b.v.x - svx, uy = b.v.y, uz = b.v.z;
      const un = ux * nx + uy * ny + uz * nz;
      const qx = ux - un * nx, qy = uy - un * ny, qz = uz - un * nz;
      const ql = Math.hypot(qx, qy, qz);
      const crr = kind === 'rim' ? 0.05 : PHYS.rollResist;
      if (ql > 1e-6) {
        const f = Math.max(0, ql - crr * PHYS.g * ny * dt) / ql;
        b.v.x = svx + un * nx + qx * f; b.v.y = un * ny + qy * f; b.v.z = un * nz + qz * f;
        w.x *= f; w.y *= f; w.z *= f;
        // lumps knock a rolling ball slightly off its line
        if (ql > 0.12 && kind !== 'rim') {
          const a = b._ax || v3(1, 0, 0);
          const da = a.x * nx + a.y * ny + a.z * nz;
          const lj = 0.9 * PHYS.g * dt * Math.min(1, ql);
          b.v.x += (a.x - da * nx) * lj; b.v.z += (a.z - da * nz) * lj;
        }
      } else { w.x *= 0.9; w.y *= 0.9; w.z *= 0.9; }
    }
  }

  collideStatic(b, dt, primary) {
    const r = b.r, p = b.p, R = this.room;
    for (const bin of this.bins) this.collideBin(b, bin, dt, primary);

    for (const bx of this.boxes) {
      if (b._ignore && b._ignore.includes(bx)) continue;
      if (p.x < bx.min.x - r || p.x > bx.max.x + r || p.y < bx.min.y - r || p.y > bx.max.y + r ||
          p.z < bx.min.z - r || p.z > bx.max.z + r) continue;
      const cx = Math.max(bx.min.x, Math.min(p.x, bx.max.x));
      const cy = Math.max(bx.min.y, Math.min(p.y, bx.max.y));
      const cz = Math.max(bx.min.z, Math.min(p.z, bx.max.z));
      const dx = p.x - cx, dy = p.y - cy, dz = p.z - cz;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 >= r * r) continue;
      if (d2 > 1e-12) {
        const d = Math.sqrt(d2);
        this.contact(b, dx / d, dy / d, dz / d, r - d, 'box', null, dt, primary);
      } else {
        // centre inside the box: leave through the face it entered (previous position).
        // A ball that was already inside before this sub-step spawned inside it (bad box
        // data, e.g. a stale bounding box): ignore that box rather than teleporting.
        const sp = b._sp;
        if (sp.x > bx.min.x && sp.x < bx.max.x && sp.y > bx.min.y && sp.y < bx.max.y && sp.z > bx.min.z && sp.z < bx.max.z) {
          (b._ignore || (b._ignore = [])).push(bx);
          continue;
        }
        const pen = [
          [p.x - bx.min.x + r, -1, 0, 0, sp.x < bx.min.x], [bx.max.x - p.x + r, 1, 0, 0, sp.x > bx.max.x],
          [p.y - bx.min.y + r, 0, -1, 0, sp.y < bx.min.y], [bx.max.y - p.y + r, 0, 1, 0, sp.y > bx.max.y],
          [p.z - bx.min.z + r, 0, 0, -1, sp.z < bx.min.z], [bx.max.z - p.z + r, 0, 0, 1, sp.z > bx.max.z],
        ];
        let best = null;
        for (const c of pen) if (c[4] && (!best || c[0] < best[0])) best = c;
        if (!best) for (const c of pen) if (!best || c[0] < best[0]) best = c;
        this.contact(b, best[1], best[2], best[3], best[0], 'box', null, dt, primary);
      }
    }

    if (p.y < r) this.contact(b, 0, 1, 0, r - p.y, 'floor', null, dt, primary);
    if (p.y > R.maxY - r) this.contact(b, 0, -1, 0, p.y - (R.maxY - r), 'wall', null, dt, primary);
    if (p.x < R.minX + r) this.contact(b, 1, 0, 0, R.minX + r - p.x, 'wall', null, dt, primary);
    if (p.x > R.maxX - r) this.contact(b, -1, 0, 0, p.x - (R.maxX - r), 'wall', null, dt, primary);
    if (p.z < R.minZ + r) this.contact(b, 0, 0, 1, R.minZ + r - p.z, 'wall', null, dt, primary);
    if (p.z > R.maxZ - r) this.contact(b, 0, 0, -1, p.z - (R.maxZ - r), 'wall', null, dt, primary);
  }

  // Bin = frustum shell. Work in the meridional plane: s = radial distance, y = height.
  collideBin(b, bin, dt, primary) {
    const r = b.r, p = b.p, by = bin.y || 0;
    const tube = PHYS.rimTube, th = PHYS.wallThick;
    let y = p.y - by;
    if (y > bin.h + r + tube || y < -r) return;
    let dx = p.x - bin.x, dz = p.z - bin.z;
    let s = Math.hypot(dx, dz);
    if (s > bin.rTop + r + tube + 0.002) return;
    let ux = 1, uz = 0;
    if (s > 1e-7) { ux = dx / s; uz = dz / s; }
    const svx = bin._vx || 0;

    // --- rim: torus tube around (rTop, h)
    {
      const es = s - bin.rTop, ey = y - bin.h;
      const ed = Math.hypot(es, ey);
      if (ed < r + tube) {
        let ns = es, ny = ey, nd = ed;
        if (nd < 1e-7) { ns = 0; ny = 1; nd = 1; }
        ns /= nd; ny /= nd;
        this.contact(b, ns * ux, ny, ns * uz, r + tube - ed, 'rim', bin, dt, primary, svx);
        y = p.y - by; dx = p.x - bin.x; dz = p.z - bin.z; s = Math.hypot(dx, dz);
      }
    }

    // --- slanted wall: segment A(rBot, 0) -> B(rTop, h), thickness th
    const As = bin.rBot, Ay = 0;
    const Ts = bin.rTop - bin.rBot, Ty = bin.h;
    const L = Math.hypot(Ts, Ty);
    const ts = Ts / L, ty = Ty / L;
    const ls = -ty, ly = ts;                      // in-plane normal pointing toward the axis
    const sideNow = (s - As) * ls + (y - Ay) * ly; // > 0 inside
    // which side was the ball on before this sub-step?
    const spx = b._sp.x - bin.x, spz = b._sp.z - bin.z;
    const sPrev = Math.hypot(spx, spz), yPrev = b._sp.y - by;
    const sidePrev = (sPrev - As) * ls + (yPrev - Ay) * ly;
    const tProj = ((s - As) * ts + (y - Ay) * ty) / L;
    const t = Math.min(1, Math.max(0, tProj));
    if (t < 0.999) {
      const qs = As + Ts * t, qy = Ay + Ty * t;
      let ds = s - qs, dy = y - qy;
      const dd = Math.hypot(ds, dy);
      const crossed = tProj > 0 && tProj < 1 && sidePrev * sideNow < 0 && Math.abs(sidePrev) > 1e-6;
      if (crossed) {
        const sg = Math.sign(sidePrev);
        this.contact(b, sg * ls * ux, sg * ly, sg * ls * uz, r + th + Math.abs(sideNow), 'binwall', bin, dt, primary, svx);
      } else if (dd < r + th) {
        if (dd < 1e-7) { ds = Math.sign(sidePrev || 1) * ls; dy = Math.sign(sidePrev || 1) * ly; } else { ds /= dd; dy /= dd; }
        this.contact(b, ds * ux, dy, ds * uz, r + th - dd, 'binwall', bin, dt, primary, svx);
      }
      y = p.y - by; s = Math.hypot(p.x - bin.x, p.z - bin.z);
    }

    // --- bottom (only reachable from the inside)
    const floorY = PHYS.binFloor;
    if (y < floorY + r && s < this.binRadiusAt(bin, y) && (sidePrev > 0 || sideNow > 0)) {
      this.contact(b, 0, 1, 0, floorY + r - y, 'binbottom', bin, dt, primary, svx);
    }
  }

  // Ball-ball: positional relaxation + impulses. Sleeping balls act as static.
  collideBalls(dt, first) {
    const B = this.balls;
    let any = false;
    for (const b of B) b._pushed = false;
    for (let i = 0; i < B.length; i++) {
      const a = B[i];
      for (let j = i + 1; j < B.length; j++) {
        const c = B[j];
        if (a.sleeping && c.sleeping) continue;
        const rr = a.r + c.r;
        const dx = c.p.x - a.p.x; if (dx > rr || dx < -rr) continue;
        const dy = c.p.y - a.p.y; if (dy > rr || dy < -rr) continue;
        const dz = c.p.z - a.p.z; if (dz > rr || dz < -rr) continue;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= rr * rr) continue;
        let d = Math.sqrt(d2), nx, ny, nz;
        if (d < 1e-7) { nx = 0; ny = 1; nz = 0; d = 0; } else { nx = dx / d; ny = dy / d; nz = dz / d; }
        let wa = a.sleeping ? 0 : 1, wc = c.sleeping ? 0 : 1;
        const rv0 = (c.v.x - a.v.x) * nx + (c.v.y - a.v.y) * ny + (c.v.z - a.v.z) * nz;
        // a hard hit wakes a sleeper
        if (-rv0 > 0.6) {
          if (a.sleeping) { this.wake(a); wa = 1; }
          if (c.sleeping) { this.wake(c); wc = 1; }
        }
        const ws = wa + wc;
        if (!ws) continue;
        any = true;
        const pen = (rr - d) * 0.9;
        a.p.x -= nx * pen * wa / ws; a.p.y -= ny * pen * wa / ws; a.p.z -= nz * pen * wa / ws;
        c.p.x += nx * pen * wc / ws; c.p.y += ny * pen * wc / ws; c.p.z += nz * pen * wc / ws;
        if (wa) a._pushed = true;
        if (wc) c._pushed = true;
        a._support = 0; c._support = 0;
        if (rv0 < 0) {
          const e = -rv0 > 0.6 ? 0.22 : 0;
          const jn = -(1 + e) * rv0 / ws;
          a.v.x -= jn * nx * wa; a.v.y -= jn * ny * wa; a.v.z -= jn * nz * wa;
          c.v.x += jn * nx * wc; c.v.y += jn * ny * wc; c.v.z += jn * nz * wc;
          // friction on the relative tangential velocity (paper on paper grips)
          const tx0 = (c.v.x - a.v.x), ty0 = (c.v.y - a.v.y), tz0 = (c.v.z - a.v.z);
          const tn = tx0 * nx + ty0 * ny + tz0 * nz;
          const tx = tx0 - tn * nx, ty = ty0 - tn * ny, tz = tz0 - tn * nz;
          const tl = Math.hypot(tx, ty, tz);
          if (tl > 1e-6) {
            const jt = Math.min(0.5 * (jn * ws + PHYS.g * dt), tl) / ws * 0.6;
            a.v.x += jt * tx / tl * wa; a.v.y += jt * ty / tl * wa; a.v.z += jt * tz / tl * wa;
            c.v.x -= jt * tx / tl * wc; c.v.y -= jt * ty / tl * wc; c.v.z -= jt * tz / tl * wc;
          }
          if (first && -rv0 > 0.5 && this.onImpact) this.onImpact(wa ? a : c, 'ball', -rv0, null);
        }
      }
    }
    return any;
  }

  // A ball perched on the rim with almost no motion is in an unstable balance:
  // let gravity win (roll in if its centre is inside the rim circle, out otherwise).
  _rimStallBreaker(b, dt) {
    if (b._rimT > 0.02) { b._rimStall = 0; return; }
    const sp = Math.hypot(b.v.x, b.v.y, b.v.z);
    if (sp > 0.35) { b._rimStall = 0; return; }
    b._rimStall += dt;
    if (b._rimStall < 0.12) return;
    let best = null, bd = 1e9;
    for (const bin of this.bins) {
      const s = Math.hypot(b.p.x - bin.x, b.p.z - bin.z);
      const dd = Math.abs(s - bin.rTop);
      if (dd < bd) { bd = dd; best = bin; }
    }
    if (!best) return;
    const dx = b.p.x - best.x, dz = b.p.z - best.z, s = Math.hypot(dx, dz) || 1;
    let dir = Math.sign(best.rTop - s);   // +1 = inward
    if (Math.abs(best.rTop - s) < 0.002) dir = hash01((b.userData.seed || 0) + 3.3) < 0.5 ? 1 : -1;
    const push = 2.5 * dt;                  // gentle acceleration, not a kick
    b.v.x -= dir * dx / s * push; b.v.z -= dir * dz / s * push;
  }

  checkScore(b) {
    if (b.state !== 'flying') return;
    for (const bin of this.bins) {
      const y = b.p.y - (bin.y || 0);
      const s = Math.hypot(b.p.x - bin.x, b.p.z - bin.z);
      const inside = y > 0 && y < bin.h - b.r && s < this.binRadiusAt(bin, y) - b.r * 0.25;
      // settled on top of an over-full bin
      const onPile = (b.sleeping || b.sleepT > 0.15) && b._rimT > 0.2 && y > 0 && y < bin.h + b.r * 3 && s < bin.rTop - b.r * 0.5;
      if (inside || onPile) {
        b.state = 'in'; b.inBin = bin;
        if (this.onBinEnter) this.onBinEnter(b, bin);
        return;
      }
    }
    const settled = b.sleeping || (b.sleepT > 0.2 && b.age > 0.6);
    // after touching the floor, a ball without the energy to climb over any rim can
    // never score (nothing in the room adds energy): call the miss right away
    let dead = false;
    if (b.touched.floor && b.p.y < 0.3 && this.bins.length) {
      let top = 0;
      for (const bin of this.bins) top = Math.max(top, (bin.y || 0) + bin.h + b.r + PHYS.rimTube);
      const e = 0.5 * (b.v.x * b.v.x + b.v.y * b.v.y + b.v.z * b.v.z) + PHYS.g * b.p.y;
      dead = e < PHYS.g * top;
    }
    if (settled || dead || b.age > PHYS.missTimeout || b.p.y < -1) {
      b.state = 'miss';
      if (this.onBinEnter) this.onBinEnter(b, null);
    }
  }
}
