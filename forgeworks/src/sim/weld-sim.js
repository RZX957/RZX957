// FORGEWORKS — welding physics core (pure JS, no three.js; unit-testable in node).
//
// Units inside the solver: millimetres, seconds, watts, °C.
//
// 1) THERMAL: 2.5-D two-layer thin-plate FTCS model of a butt-jointed coupon pair
//    (research/01 §5.4):
//      ρc·d·∂T/∂t = k·d·∇²T + q''_arc − G·(T_top − T_bot) − [h(T−T∞) + εσ(T⁴−T∞⁴)]
//    Top layer d1 (≤1.5 mm, where the arc pool lives) + bottom layer d2 (the rest of the
//    plate thickness) coupled through the thickness by G = k / (d/2). This gives a real
//    top-surface pool on thick plate (the 2-D thin-plate Rosenthal solution would spread
//    the heat through all 6 mm and never melt), root penetration when the bottom layer
//    melts, and burn-through when both layers are superheated (§1.7: p ≥ t).
//    Stability: dt ≤ dx²/(4α) → substepped (steel 2, aluminium 6, copper 9 per frame).
//    Latent heat via the apparent-heat-capacity method c_eff = c + L/(T_l − T_s).
//    Arc: Gaussian surface flux q''(r) = 3q/(π r_b²)·exp(−3r²/r_b²), q = η·V·I (§2.1).
//    The seam between the two coupons conducts only where weld metal has fused it.
//
// 2) BEAD: high-res heightfield (0.25 mm texels) along the seam, built from "dimes":
//    every ripple event (MIG puddle pulse, TIG filler dab, stick crackle) deposits
//      • a swept parabolic cross-section cap (mass balance h = 1.5·A_d/w, §2.5), max-blended
//      • an OVERWRITTEN dome "ripple layer": the newest pool covers older ones, so the
//        visible part of each dime is its rear crescent → the stack-of-dimes sawtooth
//        whose crest lines are the frozen trailing edge of the pool (§2.4). The footprint
//        stretches behind with Péclet number → round dimes when slow, chevrons when fast.
//    plus undercut grooves, porosity pits, crater dishes and a stick-slag crust layer.

export const HEAT = { nx: 160, nz: 160, dx: 1.0, x0: -80, z0: -80 };   // 160×160 mm, 1 mm cells
export const BEADG = { nx: 640, nz: 128, dx: 0.25, x0: -80, z0: -16 }; // 160×32 mm band, 0.25 mm

// High-temperature averaged thermal data for the solver (research/01 §2.2 table:
// conductivity drops and ρc rises with temperature, so weld-pool sizes use these rather
// than room-temperature handbook values). Falls back to METALS (k, ρ·cp) for other metals.
export const WELD_THERMAL = {
  mild:      { k: 30,  rhoC: 4.7e6, Ts: 1470, Tl: 1520, eps: 0.8 },
  stainless: { k: 25,  rhoC: 4.8e6, Ts: 1400, Tl: 1450, eps: 0.6 },
  aluminum:  { k: 170, rhoC: 2.4e6, Ts: 582,  Tl: 652,  eps: 0.1 },
  copper:    { k: 390, rhoC: 3.4e6, Ts: 1065, Tl: 1085, eps: 0.3 },
  titanium:  { k: 12,  rhoC: 2.4e6, Ts: 1604, Tl: 1660, eps: 0.5 },
};

const SIGMA = 5.67e-14;
const smooth01 = (x) => { const t = x < 0 ? 0 : x > 1 ? 1 : x; return t * t * (3 - 2 * t); }; // W/(mm²K⁴)
const T_AMB = 20;

export class WeldSim {
  constructor() {
    const N = HEAT.nx * HEAT.nz;
    this.N = N;
    this.T1 = new Float32Array(N); this.T2 = new Float32Array(N);
    this.N1 = new Float32Array(N); this.N2 = new Float32Array(N);
    this.src1 = new Float32Array(N); this.src2 = new Float32Array(N); // W per cell
    this.peak = new Float32Array(N);    // max T reached (HAZ)
    this.oxPeak = new Float32Array(N);  // max T reached while NOT under gas/slag shield -> heat tint
    this.soot = new Float32Array(N);    // >0 fume soot/smut, <0 AC cleaning "frost" band
    this.hole = new Float32Array(N);    // 1 = burnt through
    this.cond = new Float32Array(N);    // 1 conducting, 0 hole
    this.through = new Float32Array(N); // seconds both layers superheated (burn-through hazard)
    this.seam = new Float32Array(HEAT.nx);   // seam conductance per column (0.12 tacked/contact .. 1 fused)
    this.fused = new Uint8Array(HEAT.nx);    // seam column fused by weld metal
    this.root = new Uint8Array(HEAT.nx);     // full (root) penetration achieved
    this.srcList = new Int32Array(4096); this.srcN = 0;
    this.liq = new Float32Array(N);

    const B = BEADG.nx * BEADG.nz;
    this.B = B;
    this.base = new Float32Array(B);   // cross-section caps (mm)
    this.rip = new Float32Array(B);    // overwrite dome value 0..1 of last covering dime
    this.ripA = new Float32Array(B);   // ripple amplitude (mm) of last covering dime
    this.groove = new Float32Array(B); // undercut depth (mm)
    this.pit = new Float32Array(B);    // porosity pit depth (mm)
    this.mask = new Float32Array(B);   // weld metal / fusion zone 0..1
    this.slag = new Float32Array(B);   // slag crust thickness (mm)
    this.dirty = { x0: 1e9, x1: -1, z0: 1e9, z1: -1 };
    this.setup({ id: 'mild', metal: null, thickness: 6, gap: 1.2 });
  }

  setup({ id, metal, thickness = 6, gap = 1.2 }) {
    const th = WELD_THERMAL[id] || {
      k: metal?.k ?? 40, rhoC: (metal?.density ?? 7800) * (metal?.cp ?? 500),
      Ts: metal?.melt ?? 1400, Tl: metal?.liquidus ?? 1450, eps: metal?.emissivity ?? 0.4,
    };
    this.metalId = id;
    this.k = th.k;
    this.rhoC = th.rhoC * 1e-9;                     // J/(mm³K)
    this.alpha = th.k * 1e-3 / this.rhoC;           // mm²/s   α = k/(ρc)
    this.Ts = th.Ts; this.Tl = th.Tl;
    this.Tm = (th.Ts + th.Tl) / 2;
    // apparent heat capacity factor in the mushy range: 1 + ρL / (ρc (Tl − Ts))
    const rhoL = (metal?.density ?? 7800) * (metal?.latent ?? 270) * 1e3 * 1e-9; // J/mm³
    this.mushCap = 1 + rhoL / (this.rhoC * Math.max(5, th.Tl - th.Ts));
    this.eps = th.eps;
    this.thick = thickness;
    this.d1 = Math.min(thickness * 0.5, 1.5);
    this.d2 = thickness - this.d1;
    this.G = th.k * 1e-3 / (thickness * 0.5);       // W/(mm²K) through-thickness conductance
    this.gap = gap;
    // Marangoni convection stirs the pool: model as enhanced liquid conductivity (k_eff = m·k
    // for T > T_l, common in weld-pool conduction models). Capped so α·m ≤ 24 mm²/s, which
    // leaves Al/Cu (already very conductive) untouched and keeps the substep count sane.
    this.liqMul = Math.max(1, Math.min(4, 24 / this.alpha));
    // surface superheat cap (evaporation + convection): pool surface ≈ 1800–2300 K (§2.1)
    this.Tcap = th.Tl + (id === 'aluminum' ? 450 : id === 'copper' ? 600 : 650);
    this.dtMax = 0.9 * HEAT.dx * HEAT.dx / (4 * this.alpha * this.liqMul); // FTCS stability dt ≤ dx²/(4α)
    this.reset();
  }

  reset() {
    this.T1.fill(T_AMB); this.T2.fill(T_AMB); this.peak.fill(T_AMB); this.oxPeak.fill(T_AMB);
    this.soot.fill(0); this.hole.fill(0); this.cond.fill(1); this.through.fill(0);
    this.seam.fill(0.12); this.fused.fill(0); this.root.fill(0);
    this.base.fill(0); this.rip.fill(0); this.ripA.fill(0); this.groove.fill(0);
    this.pit.fill(0); this.mask.fill(0); this.slag.fill(0);
    this.maxT = T_AMB; this.hotArea = 0; this.holeCount = 0; this.newHoles = 0;
    this.prevC = null;
    // tack welds at both ends of the seam (fused, small bumps)
    for (const tx of [-76, 76]) {
      for (let i = 0; i < HEAT.nx; i++) { const x = HEAT.x0 + (i + 0.5) * HEAT.dx; if (Math.abs(x - tx) < 3) { this.seam[i] = 1; this.fused[i] = 1; } }
      this.depositDime({ cx: tx, cz: 0, px: tx - 1.5, pz: 0, R: 2.6, H: 1.3, ripA: 0.05, dirX: 1, dirZ: 0, elong: 1, slag: 0, undercut: 0, toe: 0.4, stack: false, tack: true });
      this.depositDime({ cx: tx + 1.5, cz: 0, px: tx, pz: 0, R: 2.6, H: 1.3, ripA: 0.05, dirX: 1, dirZ: 0, elong: 1, slag: 0, undercut: 0, toe: 0.4, stack: false, tack: true });
    }
    this.prevC = null;
    this.markAllDirty();
  }

  markAllDirty() { this.dirty.x0 = 0; this.dirty.x1 = BEADG.nx - 1; this.dirty.z0 = 0; this.dirty.z1 = BEADG.nz - 1; }
  clearDirty() { this.dirty.x0 = 1e9; this.dirty.x1 = -1; this.dirty.z0 = 1e9; this.dirty.z1 = -1; }
  _dirty(i0, i1, j0, j1) {
    const d = this.dirty;
    if (i0 < d.x0) d.x0 = i0; if (i1 > d.x1) d.x1 = i1; if (j0 < d.z0) d.z0 = j0; if (j1 > d.z1) d.z1 = j1;
  }

  /** bilinear temperature sample (top layer) at mm coords */
  sampleT(x, z, arr = this.T1) {
    const fx = (x - HEAT.x0) / HEAT.dx - 0.5, fz = (z - HEAT.z0) / HEAT.dx - 0.5;
    const i = Math.max(0, Math.min(HEAT.nx - 2, Math.floor(fx))), j = Math.max(0, Math.min(HEAT.nz - 2, Math.floor(fz)));
    const u = Math.max(0, Math.min(1, fx - i)), v = Math.max(0, Math.min(1, fz - j));
    const c = j * HEAT.nx + i;
    return (arr[c] * (1 - u) + arr[c + 1] * u) * (1 - v) + (arr[c + HEAT.nx] * (1 - u) + arr[c + HEAT.nx + 1] * u) * v;
  }

  beadHeightAt(x, z) {
    const i = Math.round((x - BEADG.x0) / BEADG.dx), j = Math.round((z - BEADG.z0) / BEADG.dx);
    if (i < 0 || j < 0 || i >= BEADG.nx || j >= BEADG.nz) return 0;
    const c = j * BEADG.nx + i;
    return this.base[c] + this.rip[c] * this.ripA[c] - this.groove[c] - this.pit[c] + this.slag[c];
  }

  /** Build the arc's Gaussian source list for this frame. */
  _buildSource(arc) {
    this.srcN = 0;
    this.src1.fill(0); this.src2.fill(0);
    if (!arc || !arc.on || arc.q <= 0) return;
    const rb = Math.max(1.2, arc.rb);
    const R = Math.ceil(rb * 1.8 / HEAT.dx);
    const ci = Math.floor((arc.x - HEAT.x0) / HEAT.dx), cj = Math.floor((arc.z - HEAT.z0) / HEAT.dx);
    let sum = 0;
    const list = this.srcList;
    for (let j = cj - R; j <= cj + R; j++) {
      if (j < 0 || j >= HEAT.nz) continue;
      for (let i = ci - R; i <= ci + R; i++) {
        if (i < 0 || i >= HEAT.nx) continue;
        const c = j * HEAT.nx + i;
        if (this.hole[c] > 0.5) continue;
        const x = HEAT.x0 + (i + 0.5) * HEAT.dx - arc.x, z = HEAT.z0 + (j + 0.5) * HEAT.dx - arc.z;
        const w = Math.exp(-3 * (x * x + z * z) / (rb * rb));
        if (w < 1e-3) continue;
        this.src1[c] = w; sum += w;
        if (this.srcN < list.length) list[this.srcN++] = c;
      }
    }
    if (sum <= 0) return;
    // normalise: discrete Gaussian carries exactly q watts
    const bf = arc.bottomFrac || 0;
    for (let k = 0; k < this.srcN; k++) {
      const c = list[k]; const p = this.src1[c] / sum * arc.q;
      this.src1[c] = p * (1 - bf); this.src2[c] = p * bf;
    }
  }

  /** Advance the thermal field by dt seconds. */
  step(dt, arc) {
    if (dt <= 0) return;
    this._buildSource(arc);
    let n = Math.ceil(dt / this.dtMax);
    let sdt = dt / n;
    if (n > 24) { n = 24; sdt = this.dtMax; }
    const NX = HEAT.nx, NZ = HEAT.nz, SEAM = NZ / 2;
    const a = this.alpha / (HEAT.dx * HEAT.dx);
    const cell = HEAT.dx * HEAT.dx;
    const rc1 = 1 / (this.rhoC * this.d1 * cell), rc2 = 1 / (this.rhoC * this.d2 * cell);
    const G = this.G * cell;
    const h = 15e-6 * cell, es = this.eps * SIGMA * cell; // convection + radiation per face
    const TaK4 = (T_AMB + 273.15) ** 4;
    const Ts = this.Ts, Tl = this.Tl, mush = 1 / this.mushCap;
    const cond = this.cond, seam = this.seam, s1 = this.src1, s2 = this.src2;
    const liq = this.liq;
    const lm = this.liqMul, Tcap = this.Tcap;
    // contact with the steel table: a little extra loss from the bottom face
    const hb = 40e-6 * cell;
    for (let s = 0; s < n; s++) {
      const A = this.T1, B = this.T2, OA = this.N1, OB = this.N2;
      for (let c = 0; c < this.N; c++) liq[c] = A[c] > Tl ? lm : 1;
      for (let j = 0; j < NZ; j++) {
        const row = j * NX;
        const up = j > 0 ? row - NX : row, dn = j < NZ - 1 ? row + NX : row;
        const seamDn = j === SEAM - 1, seamUp = j === SEAM;
        for (let i = 0; i < NX; i++) {
          const c = row + i;
          const t1 = A[c], t2 = B[c];
          if (cond[c] < 0.5) { OA[c] = t1 + (T_AMB - t1) * 0.02; OB[c] = t2 + (T_AMB - t2) * 0.02; continue; }
          const l = i > 0 ? c - 1 : c, r = i < NX - 1 ? c + 1 : c;
          const wl = cond[l], wr = cond[r];
          let wu = cond[up + i], wd = cond[dn + i];
          if (seamUp) wu *= seam[i];
          if (seamDn) wd *= seam[i];
          const lc = liq[c];
          const lap1 = wl * (lc > liq[l] ? lc : liq[l]) * (A[l] - t1) + wr * (lc > liq[r] ? lc : liq[r]) * (A[r] - t1)
            + wu * (lc > liq[up + i] ? lc : liq[up + i]) * (A[up + i] - t1) + wd * (lc > liq[dn + i] ? lc : liq[dn + i]) * (A[dn + i] - t1);
          const lap2 = wl * (B[l] - t2) + wr * (B[r] - t2) + wu * (B[up + i] - t2) + wd * (B[dn + i] - t2);
          const ex = G * (t1 - t2);
          const k1 = t1 + 273.15, k2 = t2 + 273.15;
          const loss1 = h * (t1 - T_AMB) + es * (k1 * k1 * k1 * k1 - TaK4);
          const loss2 = (h + hb) * (t2 - T_AMB) + es * (k2 * k2 * k2 * k2 - TaK4);
          let d1 = a * lap1 + (s1[c] - ex - loss1) * rc1;
          let d2 = a * lap2 + (s2[c] + ex - loss2) * rc2;
          if (t1 > Ts && t1 < Tl) d1 *= mush;   // latent heat plateau
          if (t2 > Ts && t2 < Tl) d2 *= mush;
          const n1 = t1 + d1 * sdt, n2 = t2 + d2 * sdt;
          OA[c] = n1 > Tcap ? Tcap : n1;
          OB[c] = n2 > Tcap ? Tcap : n2;
        }
      }
      this.T1 = OA; this.N1 = A; this.T2 = OB; this.N2 = B;
    }
    this._post(dt, arc);
  }

  /** Once per frame: peak/oxide/soot/burn-through/fusion bookkeeping. */
  _post(dt, arc) {
    const NX = HEAT.nx, N = this.N, T1 = this.T1, T2 = this.T2;
    const sh = arc && arc.shieldOn ? arc : null;
    const shR2 = sh ? arc.shieldR * arc.shieldR : 0;
    let maxT = 0, hot = 0; this.newHoles = 0;
    const Tl = this.Tl, Tm = this.Tm;
    const thrT = Tl + 60;
    for (let c = 0; c < N; c++) {
      const t = T1[c];
      if (t > maxT) maxT = t;
      if (t > 150) hot++;
      if (t > this.peak[c]) this.peak[c] = t;
      if (t > this.oxPeak[c] && t > 180) {
        let shielded = false;
        if (sh) {
          // gas envelope: circle under the cup, trailing ~2× behind the torch as the gas drifts back
          let x = HEAT.x0 + ((c % NX) + 0.5) * HEAT.dx - sh.shieldX; const z = HEAT.z0 + (((c / NX) | 0) + 0.5) * HEAT.dx - sh.shieldZ;
          if (x * (sh.shieldDir || 1) < 0) x *= 0.5;
          shielded = x * x + z * z < shR2;
        }
        if (!shielded && arc && arc.slagShield && t > 300) {
          // slag blanket protects the bead it covers (stick)
          const bi = Math.round(((c % NX) + 0.5) * HEAT.dx / BEADG.dx), bj = Math.round((HEAT.z0 + (((c / NX) | 0) + 0.5) * HEAT.dx - BEADG.z0) / BEADG.dx);
          if (bj >= 0 && bj < BEADG.nz && bi < BEADG.nx && this.slag[bj * BEADG.nx + bi] > 0.2) shielded = true;
        }
        if (!shielded) this.oxPeak[c] += (t - this.oxPeak[c]) * Math.min(1, dt * 1.6); // oxide film needs ~0.5–1 s of exposure (time-at-temperature, §2.6)
      }
      // burn-through: both layers superheated -> pool falls through (§1.7 p ≥ t)
      if (this.hole[c] < 0.5) {
        if (T2[c] > thrT && t > thrT && this._wideThrough(c)) {
          this.through[c] += dt;
          if (this.through[c] > 0.18 + this.thick * 0.05) { this.hole[c] = 1; this.cond[c] = 0; this.holeCount++; this.newHoles++; this.lastHole = c; }
        } else if (this.through[c] > 0) this.through[c] = Math.max(0, this.through[c] - dt * 0.5);
      }
    }
    this.maxT = maxT; this.hotArea = hot;
    // seam fusion: weld metal bridges both coupon edges when both sides melt
    const SEAM = HEAT.nz / 2;
    for (let i = 0; i < NX; i++) {
      const a = (SEAM - 1) * NX + i, b = SEAM * NX + i;
      if (!this.fused[i] && T1[a] > Tm && T1[b] > Tm) { this.fused[i] = 1; this.seam[i] = 1; }
      if (!this.root[i] && T2[a] > this.Ts && T2[b] > this.Ts) this.root[i] = 1;
    }
    // fume soot (MIG/stick) or AC cleaning frost (TIG aluminium) around the arc
    if (arc && arc.on && arc.soot) {
      const R = 22, ci = Math.floor((arc.x - HEAT.x0) / HEAT.dx), cj = Math.floor((arc.z - HEAT.z0) / HEAT.dx);
      for (let j = Math.max(0, cj - R); j <= Math.min(HEAT.nz - 1, cj + R); j++) {
        for (let i = Math.max(0, ci - R); i <= Math.min(NX - 1, ci + R); i++) {
          const x = i - ci, z = j - cj, r = Math.sqrt(x * x + z * z) / R;
          if (r >= 1) continue;
          const c = j * NX + i;
          if (arc.soot > 0) {
            // soot ring: settles beside the bead, not in the arc-cleaned centre
            const ring = Math.exp(-((r - 0.45) ** 2) / 0.05);
            this.soot[c] = Math.min(1, this.soot[c] + arc.soot * ring * dt);
          } else {
            const band = r < 0.4 ? 1 - r / 0.4 : 0;
            this.soot[c] = Math.max(-1, this.soot[c] + arc.soot * band * dt * 3);
          }
        }
      }
    }
  }

  /** burn-through needs a through-molten region wider than ~2.4·t (surface tension holds smaller) */
  _wideThrough(c) {
    const NX = HEAT.nx, r = Math.max(1, Math.round(this.thick * 1.2 / HEAT.dx));
    const i = c % NX, j = (c / NX) | 0, T2 = this.T2, Tl = this.Tl;
    let n = 0;
    if (i - r >= 0 && T2[c - r] > Tl) n++;
    if (i + r < NX && T2[c + r] > Tl) n++;
    if (j - r >= 0 && T2[c - r * NX] > Tl) n++;
    if (j + r < HEAT.nz && T2[c + r * NX] > Tl) n++;
    return n >= 3;
  }

  /** Pool geometry around the arc: half-widths across the seam, centroid, molten area. */
  measurePool(x, z) {
    const Tm = this.Tm, NX = HEAT.nx;
    const ci = Math.floor((x - HEAT.x0) / HEAT.dx), cj = Math.floor((z - HEAT.z0) / HEAT.dx);
    let area = 0, sx = 0, sz = 0, tmax = 0;
    const R = 16;
    for (let j = Math.max(0, cj - R); j <= Math.min(HEAT.nz - 1, cj + R); j++) {
      for (let i = Math.max(0, ci - R); i <= Math.min(NX - 1, ci + R); i++) {
        const c = j * NX + i, t = this.T1[c];
        if (t > tmax) tmax = t;
        if (t > Tm && this.hole[c] < 0.5) {
          const f = Math.min(1, (t - Tm) / 120 + 0.5);
          area += f; sx += f * (HEAT.x0 + (i + 0.5) * HEAT.dx); sz += f * (HEAT.z0 + (j + 0.5) * HEAT.dx);
        }
      }
    }
    // width across the seam through the pool centroid (sub-cell interpolated isotherm)
    let w = 0, cx = x, cz = z;
    if (area > 0.3) {
      cx = sx / area; cz = sz / area;
      const scan = (dir) => {
        let prev = this.sampleT(cx, cz), d = 0;
        if (prev < Tm) return 0;
        for (d = 0.5; d < 18; d += 0.5) {
          const t = this.sampleT(cx, cz + dir * d);
          if (t < Tm) return d - 0.5 + 0.5 * (prev - Tm) / Math.max(1e-3, prev - t);
          prev = t;
        }
        return d;
      };
      w = scan(1) + scan(-1);
      if (w === 0) w = Math.sqrt(area) * HEAT.dx;
    }
    return { w, cx, cz, area: area * HEAT.dx * HEAT.dx, tmax };
  }

  /**
   * Deposit one ripple "dime".
   * o: {cx,cz: dime centre, px,pz: previous centre (swept cap from there), R: pool half-width,
   *     H: crown height, ripA: ripple amplitude, dirX/dirZ travel dir, elong: tail stretch
   *     (Péclet), slag: crust thickness, undercut: groove depth, toe: wetting 0 cold..1 hot,
   *     stack: sit on cold existing metal}
   */
  depositDime(o) {
    const bx = BEADG.dx, NX = BEADG.nx;
    const R = Math.max(0.8, o.R);
    const ext = R * (1.35 + o.elong);
    let px = o.px, pz = o.pz;
    if (px === undefined || px === null || Math.hypot(o.cx - px, o.cz - pz) > R * 2.5) { px = o.cx; pz = o.cz; }
    const minX = Math.min(o.cx, px) - ext, maxX = Math.max(o.cx, px) + ext;
    const minZ = Math.min(o.cz, pz) - R * 1.6, maxZ = Math.max(o.cz, pz) + R * 1.6;
    const i0 = Math.max(0, Math.floor((minX - BEADG.x0) / bx)), i1 = Math.min(NX - 1, Math.ceil((maxX - BEADG.x0) / bx));
    const j0 = Math.max(0, Math.floor((minZ - BEADG.z0) / bx)), j1 = Math.min(BEADG.nz - 1, Math.ceil((maxZ - BEADG.z0) / bx));
    if (i0 > i1 || j0 > j1) return;
    this._dirty(i0, i1, j0, j1);
    const sx = o.cx - px, sz = o.cz - pz, sl2 = sx * sx + sz * sz;
    let dx = o.dirX, dz = o.dirZ; const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl;
    // stack on top of an earlier, already solid pass
    let stackH = 0;
    if (o.stack) {
      const c0 = Math.round((o.cz - BEADG.z0) / bx) * NX + Math.round((o.cx - BEADG.x0) / bx);
      // only on an earlier, already-solidified pass (the current pass's fresh metal is still molten)
      if (c0 >= 0 && c0 < this.B && this.base[c0] > 0.3 && this.sampleT(o.cx, o.cz) < this.Ts - 150) stackH = this.base[c0] * 0.75;
    }
    const H = o.H, toeK = 1.0 + (1 - o.toe) * 2.5; // cold -> steep convex toes (cold lap)
    const tail = 1 + o.elong;
    for (let j = j0; j <= j1; j++) {
      const z = BEADG.z0 + (j + 0.5) * bx;
      for (let i = i0; i <= i1; i++) {
        const x = BEADG.x0 + (i + 0.5) * bx;
        const c = j * NX + i;
        // --- swept cross-section cap (distance to segment prev->current)
        let t = sl2 > 1e-6 ? ((x - px) * sx + (z - pz) * sz) / sl2 : 1;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const qx = x - (px + sx * t), qz = z - (pz + sz * t);
        const dseg = Math.sqrt(qx * qx + qz * qz) / R;
        if (dseg < 1.25) {
          let cap = 0;
          if (H > 0) {
            // parabolic crown; hot/wetted puddles flatten into the toes (toe angle 120–150°),
            // cold puddles stand proud with steep, ropey toes (cold lap)
            const e = 0.45 / toeK + 0.75;
            if (dseg < 1) cap = H * Math.pow(1 - dseg * dseg, e);
            const wet = 0.12 * H * (1 - toeK / 3.5);                        // wetted foot blending into the plate
            if (dseg < 1.25) cap += wet * (1 - smooth01((dseg - 0.7) / 0.55));
          }
          const v = stackH * (1 - smooth01((dseg - 0.75) / 0.5)) + cap;
          if (v > this.base[c]) {
            if (stackH > 0) this.pit[c] *= 0.3;
            this.base[c] = v;
          }
          // fusion zone / weld metal mask
          const m = dseg < 0.92 ? 1 : Math.max(0, (1.12 - dseg) / 0.2);
          if (m > this.mask[c]) this.mask[c] = m;
          if (dseg < 1) this.groove[c] *= dseg; // refilled
          // undercut groove just outside the toes
          if (o.undercut > 0 && dseg > 0.95 && dseg < 1.25) {
            const g = o.undercut * Math.exp(-((dseg - 1.08) ** 2) / 0.003);
            if (g > this.groove[c]) this.groove[c] = g;
          }
          // slag blanket (stick): covers the bead and a little beyond the toes
          if (o.slag > 0 && dseg < 1.15) {
            const s = o.slag * Math.pow(Math.max(0, 1 - (dseg / 1.15) ** 2), 0.35);
            if (s > this.slag[c]) this.slag[c] = s;
          }
        }
        // --- ripple overwrite dome (newest pool on top), stretched behind with Péclet
        const rx = x - o.cx, rz = z - o.cz;
        let along = rx * dx + rz * dz, lat = -rx * dz + rz * dx;
        if (along < 0) along /= tail;
        const r2 = (along * along + lat * lat) / (R * R);
        if (r2 < 1) {
          this.rip[c] = 1 - r2;
          this.ripA[c] = o.ripA;
        }
      }
    }
    this.prevC = { x: o.cx, z: o.cz };
  }

  addPore(x, z, r, depth) {
    const bx = BEADG.dx, NX = BEADG.nx;
    const i0 = Math.max(0, Math.floor((x - r - BEADG.x0) / bx)), i1 = Math.min(NX - 1, Math.ceil((x + r - BEADG.x0) / bx));
    const j0 = Math.max(0, Math.floor((z - r - BEADG.z0) / bx)), j1 = Math.min(BEADG.nz - 1, Math.ceil((z + r - BEADG.z0) / bx));
    if (i0 > i1 || j0 > j1) return;
    this._dirty(i0, i1, j0, j1);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const px = BEADG.x0 + (i + 0.5) * bx - x, pz = BEADG.z0 + (j + 0.5) * bx - z;
      const q = 1 - (px * px + pz * pz) / (r * r);
      if (q <= 0) continue;
      const c = j * NX + i;
      const d = depth * Math.sqrt(q);
      if (d > this.pit[c]) this.pit[c] = d;
    }
  }

  /** Crater dish left by an abrupt stop (§2.4) */
  carveCrater(x, z, R, depth) {
    const bx = BEADG.dx, NX = BEADG.nx;
    const i0 = Math.max(0, Math.floor((x - R - BEADG.x0) / bx)), i1 = Math.min(NX - 1, Math.ceil((x + R - BEADG.x0) / bx));
    const j0 = Math.max(0, Math.floor((z - R - BEADG.z0) / bx)), j1 = Math.min(BEADG.nz - 1, Math.ceil((z + R - BEADG.z0) / bx));
    if (i0 > i1 || j0 > j1) return;
    this._dirty(i0, i1, j0, j1);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const px = BEADG.x0 + (i + 0.5) * bx - x, pz = BEADG.z0 + (j + 0.5) * bx - z;
      const q = 1 - (px * px + pz * pz) / (R * R);
      if (q <= 0) continue;
      const c = j * NX + i;
      // concentric frozen rings inside the crater
      const r = Math.sqrt(px * px + pz * pz) / R;
      this.base[c] = Math.max(0, this.base[c] - depth * q);
      this.rip[c] = 0.5 + 0.5 * Math.cos(r * 18); this.ripA[c] = 0.04;
    }
  }

  /** Remove slag between xa..xb (mm along the seam). Returns texel count removed + centroid. */
  removeSlag(xa, xb) {
    const bx = BEADG.dx, NX = BEADG.nx;
    const i0 = Math.max(0, Math.floor((xa - BEADG.x0) / bx)), i1 = Math.min(NX - 1, Math.ceil((xb - BEADG.x0) / bx));
    let n = 0, sz = 0, vol = 0;
    for (let j = 0; j < BEADG.nz; j++) for (let i = i0; i <= i1; i++) {
      const c = j * NX + i;
      if (this.slag[c] > 0) { n++; sz += BEADG.z0 + (j + 0.5) * bx; vol += this.slag[c]; this.slag[c] = 0; }
    }
    if (n) this._dirty(i0, i1, 0, BEADG.nz - 1);
    return { n, z: n ? sz / n : 0, vol: vol * bx * bx };
  }

  slagAt(x, z, r = 3) {
    const bx = BEADG.dx, NX = BEADG.nx;
    let best = 0;
    for (let dz = -r; dz <= r; dz += 0.5) for (let dx = -r; dx <= r; dx += 0.5) {
      const i = Math.round((x + dx - BEADG.x0) / bx), j = Math.round((z + dz - BEADG.z0) / bx);
      if (i < 0 || j < 0 || i >= NX || j >= BEADG.nz) continue;
      best = Math.max(best, this.slag[j * NX + i]);
    }
    return best;
  }

  totalSlag() { let s = 0; for (let c = 0; c < this.B; c++) if (this.slag[c] > 0.05) s++; return s; }

  /** Uniform cooling boost (quench rag / air blast). */
  quench(dt, rate) {
    const f = Math.exp(-dt * rate);
    for (let c = 0; c < this.N; c++) { this.T1[c] = T_AMB + (this.T1[c] - T_AMB) * f; this.T2[c] = T_AMB + (this.T2[c] - T_AMB) * f; }
  }

  preheat(tempC) {
    for (let c = 0; c < this.N; c++) {
      this.T1[c] = Math.max(this.T1[c], tempC); this.T2[c] = Math.max(this.T2[c], tempC);
      if (tempC > this.peak[c]) this.peak[c] = tempC;
    }
  }
}
