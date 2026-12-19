// GRIND station — spark-test signatures + a "spark FX" layer on top of the shared SparkSystem.
//
// Physics (research/04 §4.1):
//   a = g − k·|v|·v  (quadratic drag),  k = 3·ρ_air·C_d / (8·ρ_p·r)  ≈ 0.3–1.2 m⁻¹
//   design inversion: lifetime τ = (e^{kL} − 1)/(k·v0)  for a visible stream length L
//   sparks leave tangent to the rim at 0.5–0.9 × rim speed (bench Ø200 @3450 rpm = 36 m/s)
//   carbon in the droplet oxidises to CO → the droplet ruptures into a star ("burst");
//   burst frequency scales with %C. Cr/Ni/W suppress oxidation (shorter, redder, fewer bursts),
//   W gives a dull-red "fox tail", wrought iron's slag gives leaf/"spearhead" tips,
//   Ti burns violently (TiO₂) → brilliant white carriers with bursts near the end.
//
// The core SparkSystem integrates `v *= max(0, 1 − drag·|v|·dt·0.12); v.y −= g·dt` so the
// effective quadratic drag is k = 0.12·drag. We write sparks straight into its SoA arrays
// (zero allocations) and mirror a subset of carriers with lightweight "tracers" that use the
// identical integrator. Tracers fire the per-metal events the core can't express on its own:
// repeating sparkler bursts, fork splits, spear/leaf tips, fox tails and Ti white flashes.

import { METALS } from '../core/metals.js';

const K2C = -273;
// Spark-test chart (research/04 §4.2) — L in metres. T0/T1 are *display* temperatures (°C) on
// the same calibration as METALS.spark.color: the chart's 1650–2050 K steels sit in the
// yellow-white band of our blackbody shader, cast iron starts red, W dull red, Ti white.
// rate = relative volume, pBurst = expected bursts / carrier, gen = burst generations.
export const SPARK_SIG = {
  wrought: {
    L: 1.65, rate: 1.0, T0: 1130, T1: 1260, pBurst: 0.06, branches: [2, 3], gen: 1, burstAt: [0.8, 1.0],
    width: 1.4, shape: 'spear', k: [0.7, 1.1],
    desc: 'Long straight straw lines, very few forks, leaf-shaped "spearhead" swellings at the tips (slag).',
  },
  mild: {
    L: 1.75, rate: 1.0, T0: 1240, T1: 1290, pBurst: 0.22, branches: [3, 4], gen: 1, burstAt: [0.6, 1.0],
    width: 1.2, shape: 'fork', k: [0.7, 1.1],
    desc: 'Long straight yellow-white carriers ending in a few simple 3–4 way forks.',
  },
  c1045: {
    L: 1.5, rate: 0.9, T0: 1270, T1: 1320, pBurst: 0.65, branches: [4, 6], gen: 2, burstAt: [0.4, 1.0],
    width: 1.0, shape: 'star', k: [0.8, 1.2],
    desc: 'Forked carriers plus a fair number of small star bursts along the outer half.',
  },
  c1095: {
    L: 1.4, rate: 0.85, T0: 1300, T1: 1340, pBurst: 1.6, branches: [6, 10], gen: 3, burstAt: [0.15, 1.0],
    width: 0.8, shape: 'star', k: [0.9, 1.3],
    desc: 'Bushy "chrysanthemum": repeated star bursts that start right at the wheel, bursts on bursts.',
  },
  damascus: {
    L: 1.4, rate: 0.85, T0: 1290, T1: 1340, pBurst: 1.3, branches: [6, 9], gen: 3, burstAt: [0.2, 1.0],
    width: 0.85, shape: 'star', k: [0.9, 1.3], mixNickel: 0.22,
    desc: 'High-carbon bushy stars mixed with short, wavy orange nickel streaks (1095 + 15N20 layers).',
  },
  castiron: {
    L: 0.8, rate: 0.5, T0: 930, T1: 1110, pBurst: 1.1, branches: [3, 5], gen: 2, burstAt: [0.3, 1.0],
    width: 0.75, shape: 'repeat', k: [1.3, 1.9], droop: 2.2,
    desc: 'Short, low, dull-red streams that turn straw and fizz with many small repeating sparklers; heavy droop.',
  },
  stainless: {
    L: 1.25, rate: 0.55, T0: 1110, T1: 1180, pBurst: 0.1, branches: [2, 3], gen: 1, burstAt: [0.7, 1.0],
    width: 0.85, shape: 'fork', k: [0.9, 1.3],
    desc: 'Thinner, shorter orange-straw carriers, few forks (Cr/Ni suppress the carbon burst).',
  },
  titanium: {
    L: 1.2, rate: 0.7, T0: 1650, T1: 1800, pBurst: 0.55, branches: [3, 6], gen: 1, burstAt: [0.6, 1.0],
    width: 1.4, shape: 'white', k: [0.8, 1.2],
    desc: 'Brilliant dazzling WHITE, thick carriers that flare into white star bursts near the end.',
  },
  tungsten: {
    L: 0.32, rate: 0.2, T0: 790, T1: 850, pBurst: 0, branches: [0, 0], gen: 0, burstAt: [1, 1],
    width: 0.9, shape: 'foxtail', k: [1.4, 2.0],
    desc: 'Very few, short, DULL red streaks whose tips broaden and fade — the "fox tail".',
  },
  meteoric: {
    L: 0.9, rate: 0.45, T0: 1010, T1: 1070, pBurst: 0.08, branches: [2, 3], gen: 1, burstAt: [0.7, 1.0],
    width: 0.7, shape: 'wavy', k: [1.1, 1.5],
    desc: 'Iron-nickel: shortish orange streaks that waver, almost no bursts.',
  },
};

/** Dust colours for non-ferrous metals (no exothermic burn → no sparks, the wheel loads up). */
export function dustColor(metal) {
  const f = metal.pbr.f0;
  return [f[0] * 0.55, f[1] * 0.55, f[2] * 0.55];
}

/** Returns the spark signature for a metal id, or null for non-sparking metals. */
export function sparkSignature(id) {
  if (SPARK_SIG[id]) return SPARK_SIG[id];
  const m = METALS[id];
  if (!m || !m.spark) return null;
  const s = m.spark; // generic fallback from the material DB
  return {
    L: 1.6 * s.length, rate: s.volume, T0: s.color, T1: s.color + 80, pBurst: s.bursts, branches: [s.branches, s.branches + 2],
    gen: s.bursts > 0.8 ? 2 : 1, burstAt: [0.5, 1.0], width: 1, shape: s.bursts > 0.5 ? 'star' : 'fork', k: [0.8, 1.2],
    desc: 'Steel-like sparks.',
  };
}

// Nickel-ish secondary population (damascus 15N20 layers): short wavy orange, no bursts.
const NICKEL = { L: 0.35, rate: 1, T0: 1000, T1: 1030, pBurst: 0, branches: [0, 0], gen: 0, burstAt: [1, 1], width: 0.55, shape: 'wavy', k: [1.6, 2.2] };

export const CARRIER_COOL = 0.37; // tag: carriers get this exact cool value (oxidation heating pass)

const TR_CAP = 6000;

export class SparkFX {
  constructor(sparks) {
    this.S = sparks;
    // tracer SoA
    this.n = 0;
    this.p = new Float32Array(TR_CAP * 3);
    this.v = new Float32Array(TR_CAP * 3);
    this.age = new Float32Array(TR_CAP);
    this.life = new Float32Array(TR_CAP);
    this.drag = new Float32Array(TR_CAP);
    this.T = new Float32Array(TR_CAP);
    this.size = new Float32Array(TR_CAP);
    this.evt = new Float32Array(TR_CAP * 4);   // up to 4 scheduled event times (age), -1 = none
    this.kind = new Uint8Array(TR_CAP);        // shape enum
    this.br = new Uint8Array(TR_CAP);          // branches
    this.gen = new Uint8Array(TR_CAP);
    this.phase = new Float32Array(TR_CAP);
    this.heatRate = 0;                         // °C/s oxidation heating for carriers (T1 > T0)
    this.intensity = 1;
    this.emitted = 0;
  }

  /** Raw write into the shared spark SoA. Returns index or −1. */
  push(px, py, pz, vx, vy, vz, T, life, size, drag, cool, burstAt = -1, branches = 0) {
    const S = this.S;
    if (S.n >= S.cap) return -1;
    const i = S.n++;
    const i3 = i * 3;
    S.pos[i3] = px; S.pos[i3 + 1] = py; S.pos[i3 + 2] = pz;
    S.vel[i3] = vx; S.vel[i3 + 1] = vy; S.vel[i3 + 2] = vz;
    S.temp[i] = T; S.life[i] = 0; S.maxLife[i] = life; S.size[i] = size;
    S.drag[i] = drag; S.cool[i] = cool; S.bounces[i] = 0;
    S.burstAt[i] = burstAt; S.branches[i] = branches;
    return i;
  }

  /**
   * Emit `count` carriers for a signature.
   * o: { px,py,pz (origin), dx,dy,dz (unit tangent), ax,ay,az (unit axis for out-of-plane spread),
   *      speed:[a,b] (m/s), spreadIn, spreadOut, jitterAxis (m), lenScale, sizeScale, rateScale }
   */
  emit(sig, count, o) {
    if (!sig || count <= 0) return;
    // in-plane normal = axis × tangent
    const nx = o.ay * o.dz - o.az * o.dy, ny = o.az * o.dx - o.ax * o.dz, nz = o.ax * o.dy - o.ay * o.dx;
    for (let c = 0; c < count; c++) {
      const s = sig.mixNickel && Math.random() < sig.mixNickel ? NICKEL : sig;
      const a = (Math.random() - 0.5) * 2 * o.spreadIn + (o.biasIn || 0);
      const b = (Math.random() + Math.random() - 1) * o.spreadOut;
      let dx = o.dx + nx * a + o.ax * b, dy = o.dy + ny * a + o.ay * b, dz = o.dz + nz * a + o.az * b;
      const dl = 1 / Math.hypot(dx, dy, dz); dx *= dl; dy *= dl; dz *= dl;
      const v0 = o.speed[0] + Math.random() * (o.speed[1] - o.speed[0]);
      // drag from particle size (log-normal-ish): k ∝ 1/r
      const k = s.k[0] + Math.random() * (s.k[1] - s.k[0]);
      const L = s.L * (o.lenScale || 1) * (0.55 + Math.random() * 0.6);
      // τ = (e^{kL} − 1)/(k·v0) + droop tail
      const life = (Math.exp(k * L) - 1) / (k * v0) + (0.04 + Math.random() * 0.1) * (s.droop || 1);
      const drag = k / 0.12;
      const T = s.T0 + Math.random() * (s.T1 - s.T0) * 0.4;
      const size = 0.0021 * s.width * (o.sizeScale || 1) * (0.6 + Math.random() * 0.8);
      const j = (Math.random() - 0.5) * 2 * (o.jitterAxis || 0);
      const vx = dx * v0, vy = dy * v0, vz = dz * v0;
      // continuous emission: each spark left the wheel at a random instant within this frame,
      // so pre-advance it (prevents every spark stacking on the contact point)
      const sub = Math.random() * (o.dt || 0);
      const px = o.px + o.ax * j + vx * sub, py = o.py + o.ay * j + vy * sub, pz = o.pz + o.az * j + vz * sub;
      const idx = this.push(px, py, pz, vx, vy, vz, T, life, size, drag, CARRIER_COOL);
      if (idx < 0) return;
      this.emitted++;
      this._maybeTrace(s, px, py, pz, vx, vy, vz, life, drag, T, size, o.dt || 0);
    }
  }

  _maybeTrace(s, px, py, pz, vx, vy, vz, life, drag, T, size, dt) {
    const shape = s.shape;
    let ev0 = -1, ev1 = -1, ev2 = -1, ev3 = -1, kind = 0;
    if (shape === 'fork' || shape === 'wavy') {
      if (Math.random() < s.pBurst) { kind = 1; ev0 = life * (s.burstAt[0] + Math.random() * (s.burstAt[1] - s.burstAt[0])) * 0.97; }
      if (shape === 'wavy' && kind === 0) { kind = 6; ev0 = life * 0.3; ev1 = life * 0.55; ev2 = life * 0.8; }
    } else if (shape === 'star' || shape === 'repeat' || shape === 'white') {
      // Poisson number of bursts with mean pBurst ("repeating" sparklers when > 1)
      let nb = 0; let L = Math.exp(-s.pBurst), p = Math.random();
      while (p > L && nb < 4) { nb++; p *= Math.random(); }
      if (nb > 0) {
        kind = shape === 'star' ? 2 : shape === 'repeat' ? 3 : 4;
        const t = [];
        for (let q = 0; q < nb; q++) t.push(life * (s.burstAt[0] + Math.random() * (s.burstAt[1] - s.burstAt[0])) * 0.97);
        t.sort((x, y) => x - y);
        ev0 = t[0] ?? -1; ev1 = t[1] ?? -1; ev2 = t[2] ?? -1; ev3 = t[3] ?? -1;
      }
    } else if (shape === 'spear') {
      kind = 5; ev0 = life * (0.8 + Math.random() * 0.1);
      if (Math.random() < s.pBurst) ev1 = life * 0.9;
    } else if (shape === 'foxtail') {
      kind = 7; ev0 = life * 0.55; ev1 = life * 0.75;
    }
    if (kind === 0 || this.n >= TR_CAP) return;
    const i = this.n++;
    const i3 = i * 3;
    this.p[i3] = px; this.p[i3 + 1] = py; this.p[i3 + 2] = pz;
    this.v[i3] = vx; this.v[i3 + 1] = vy; this.v[i3 + 2] = vz;
    this.age[i] = 0; this.life[i] = life; this.drag[i] = drag; this.T[i] = T; this.size[i] = size;
    this.evt[i * 4] = ev0; this.evt[i * 4 + 1] = ev1; this.evt[i * 4 + 2] = ev2; this.evt[i * 4 + 3] = ev3;
    this.kind[i] = kind;
    this.br[i] = Math.max(2, Math.round(s.branches[0] + Math.random() * (s.branches[1] - s.branches[0])));
    this.gen[i] = s.gen;
    this.phase[i] = Math.random() * 6.28;
    // the core integrates the new spark once this frame; keep tracer in lock-step
    if (dt > 0) this._step(i, dt);
  }

  _step(i, dt) {
    const i3 = i * 3;
    let vx = this.v[i3], vy = this.v[i3 + 1], vz = this.v[i3 + 2];
    const sp = Math.hypot(vx, vy, vz);
    const d = Math.max(0, 1 - this.drag[i] * sp * dt * 0.12);
    vx *= d; vy = vy * d - 9.81 * dt; vz *= d;
    this.v[i3] = vx; this.v[i3 + 1] = vy; this.v[i3 + 2] = vz;
    this.p[i3] += vx * dt; this.p[i3 + 1] += vy * dt; this.p[i3 + 2] += vz * dt;
    this.age[i] += dt;
    // oxidation heating mirrored (T rises in flight then cools at the end)
    const k = this.age[i] / this.life[i];
    this.T[i] += dt * (this.heatRate * (1 - k) - CARRIER_COOL * (120 + 900 * k * k));
  }

  _kill(i) {
    const j = --this.n;
    if (i === j) return;
    for (let q = 0; q < 3; q++) { this.p[i * 3 + q] = this.p[j * 3 + q]; this.v[i * 3 + q] = this.v[j * 3 + q]; }
    for (let q = 0; q < 4; q++) this.evt[i * 4 + q] = this.evt[j * 4 + q];
    this.age[i] = this.age[j]; this.life[i] = this.life[j]; this.drag[i] = this.drag[j]; this.T[i] = this.T[j];
    this.size[i] = this.size[j]; this.kind[i] = this.kind[j]; this.br[i] = this.br[j]; this.gen[i] = this.gen[j]; this.phase[i] = this.phase[j];
  }

  // ---- burst shapes -------------------------------------------------------------------
  _star(i, rays, spdA, spdB, lifeA, lifeB, sizeK, dT, gen, flash) {
    const i3 = i * 3;
    const px = this.p[i3], py = this.p[i3 + 1], pz = this.p[i3 + 2];
    const vx = this.v[i3] * 0.3, vy = this.v[i3 + 1] * 0.3, vz = this.v[i3 + 2] * 0.3;
    const T = this.T[i] + dT;
    for (let r = 0; r < rays; r++) {
      const u = Math.random() * 2 - 1, th = Math.random() * 6.2832, s = Math.sqrt(1 - u * u);
      const sp = spdA + Math.random() * (spdB - spdA);
      const sub = gen > 1 && Math.random() < (gen > 2 ? 0.35 : 0.2);
      const life = lifeA + Math.random() * (lifeB - lifeA);
      this.push(px, py, pz, vx + s * Math.cos(th) * sp, vy + u * sp, vz + s * Math.sin(th) * sp,
        T, life, this.size[i] * sizeK, 2.4, 1.6, sub ? life * (0.5 + Math.random() * 0.3) : -1, sub ? 2 + (gen > 2 ? 1 : 0) : 0);
    }
    if (flash) this.push(px, py, pz, vx * 0.2, vy * 0.2, vz * 0.2, T + 350, 0.014 + Math.random() * 0.01, this.size[i] * flash, 0, 0.5);
  }

  _fork(i, n) {
    const i3 = i * 3;
    const px = this.p[i3], py = this.p[i3 + 1], pz = this.p[i3 + 2];
    const vx = this.v[i3], vy = this.v[i3 + 1], vz = this.v[i3 + 2];
    const sp = Math.hypot(vx, vy, vz) + 1e-6;
    const rem = Math.max(0.05, this.life[i] - this.age[i]);
    for (let r = 0; r < n; r++) {
      const ang = 0.18 + Math.random() * 0.35;
      // random perpendicular
      let qx = Math.random() - 0.5, qy = Math.random() - 0.5, qz = Math.random() - 0.5;
      const dd = (qx * vx + qy * vy + qz * vz) / (sp * sp);
      qx -= vx * dd; qy -= vy * dd; qz -= vz * dd;
      const ql = Math.hypot(qx, qy, qz) + 1e-6;
      const f = Math.tan(ang) * sp / ql;
      const k = 0.75 + Math.random() * 0.25;
      this.push(px, py, pz, (vx + qx * f) * k, (vy + qy * f) * k, (vz + qz * f) * k,
        this.T[i] + 60, rem * (0.9 + Math.random() * 0.8) + 0.04, this.size[i] * 0.75, this.drag[i], 1.0);
    }
  }

  update(dt) {
    if (dt <= 0) return;
    // oxidation heating for live carriers in the core (tagged by their cool value)
    const S = this.S;
    if (this.heatRate > 0) {
      for (let i = 0; i < S.n; i++) {
        if (S.cool[i] === CARRIER_COOL) S.temp[i] += dt * this.heatRate * (1 - S.life[i] / S.maxLife[i]);
      }
    }
    for (let i = this.n - 1; i >= 0; i--) {
      this._step(i, dt);
      const a = this.age[i];
      if (a >= this.life[i] || this.p[i * 3 + 1] < 0.005) { this._kill(i); continue; }
      const e = i * 4;
      for (let q = 0; q < 4; q++) {
        const t = this.evt[e + q];
        if (t < 0 || a < t) continue;
        this.evt[e + q] = -1;
        this._fire(i, q);
      }
    }
  }

  _fire(i, q) {
    switch (this.kind[i]) {
      case 1: this._fork(i, this.br[i]); break;                                        // fork
      case 2: this._star(i, this.br[i], 1.0, 3.2, 0.025, 0.075, 0.55, 70, this.gen[i], q === 0 ? 1.5 : 0); break; // star / chrysanthemum
      case 3: this._star(i, this.br[i], 0.8, 2.4, 0.02, 0.055, 0.6, 160, this.gen[i], 1.2); break; // cast-iron sparklers
      case 4: this._star(i, this.br[i], 1.6, 4.5, 0.04, 0.1, 0.7, 150, 1, 2.6); break;    // titanium white flash
      case 5: { // spear / leaf: a swelling fat bright blob detached at the tip
        const i3 = i * 3;
        if (q === 0) {
          for (let k = 0; k < 3; k++) {
            const f = 0.55 + k * 0.12;
            this.push(this.p[i3], this.p[i3 + 1], this.p[i3 + 2], this.v[i3] * f, this.v[i3 + 1] * f, this.v[i3 + 2] * f,
              this.T[i] + 140, 0.05 + k * 0.025, this.size[i] * (1.6 + k * 0.5), this.drag[i] * 0.6, 1.2);
          }
        } else this._fork(i, 2);
        break;
      }
      case 6: { // wavy nickel streak: small sideways kinks
        const i3 = i * 3;
        const s = (Math.sin(this.phase[i] + q * 2.1) > 0 ? 1 : -1) * 0.9;
        this.v[i3] += s * this.v[i3 + 1] * 0.25; this.v[i3 + 1] -= s * this.v[i3] * 0.25;
        this.push(this.p[i3], this.p[i3 + 1], this.p[i3 + 2], this.v[i3], this.v[i3 + 1], this.v[i3 + 2],
          this.T[i], Math.max(0.03, (this.life[i] - this.age[i]) * 0.6), this.size[i] * 0.8, this.drag[i], 1.0);
        break;
      }
      case 7: { // fox tail: broadening, dimming, slowing tip
        const i3 = i * 3;
        const rem = Math.max(0.05, this.life[i] - this.age[i]);
        for (let k = 0; k < 4; k++) {
          const sp = 0.35 + Math.random() * 0.3;
          this.push(this.p[i3], this.p[i3 + 1], this.p[i3 + 2],
            this.v[i3] * sp + (Math.random() - 0.5) * 0.8, this.v[i3 + 1] * sp + (Math.random() - 0.5) * 0.8, this.v[i3 + 2] * sp + (Math.random() - 0.5) * 0.8,
            this.T[i] - 40 - q * 30, rem * (1.2 + Math.random()), this.size[i] * (1.8 + q * 0.8 + Math.random()), this.drag[i] * 0.5, 0.7);
        }
        break;
      }
      default: break;
    }
  }

  clear() { this.n = 0; }
}
