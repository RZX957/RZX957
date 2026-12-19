// FOUNDRY mold: cavity shapes, 2.5D shallow-water (virtual pipes) fill simulation with an
// enthalpy thermal model, defects, and the meshes (mold block, live liquid surface,
// frozen casting).
//
// Physics (research/03):
//  • Virtual-pipe shallow water (O'Brien & Hodgins 1995, Mei et al. 2007, §3.5):
//      f_out += dt·A·g·Δh/l   (A = dx², l = dx  →  dt·g·dx·Δh),  scaled by
//      K = min(1, d·dx² / (Σf·dt)) so a cell never gives more than it holds.
//  • Enthalpy method (§2.1): H = c_s·T (solid), + f_l·L in the mushy range Ts..Tl
//    (lever rule), + c_l·(T−Tl) above liquidus. Pure metals: Tl = Ts + 0.5 K → the
//    latent-heat plateau falls out naturally.
//  • Mobility (§2.5, Krieger–Dougherty / dendrite coherency): m = clamp(1 − fs/0.3, 0, 1)²
//    × μ_ref/μ(T); frozen at fs ≥ 0.5.  Fronts only advance into dry cells once the lobe is
//    thicker than ~¼ of the sessile-puddle height h = 2·l_c·sin(θ/2), l_c = √(σ/ρg).
//  • Metal → mold interface h (§2.1): sand 600, steel/iron 2500, graphite 3000 W/m²K,
//    free surface εσ(T⁴−Ta⁴) + 15 W/m²K convection. Mold shell has its own heat capacity
//    (it heats up — preheat matters) and conducts sideways.
//  • Defects (§1.7): cold shut where two different fronts meet with the receiver already
//    mushy (fs > 0.08) and the donor within 20 K of liquidus; misrun = cavity left unfilled;
//    shrinkage: d −= β·Δfs·d as cells freeze (the heightfield flow feeds it — the last
//    region to freeze shows the dip); gas pores rolled when fs crosses 0.9; oxide/dross
//    inclusions carried by the flow as a concentration.
import * as THREE from 'three';

export const NX = 128, NZ = 64, DX = 0.002;               // sim grid: 256 × 128 mm, 2 mm cells
export const HX = NX * 2 - 1, HZ = NZ * 2 - 1, HDX = DX / 2; // render grid: 1 mm
export const MOLD_W = NX * DX, MOLD_D = NZ * DX;
const CW = 512, CH = 256, SPX = CW / MOLD_W;                // shape canvases: 0.5 mm / px
const G = 9.81, SIGMA = 5.670e-8, TA = 20;

export const COLD = 1, PORE = 2, INCL = 4;

// --------------------------------------------------------------------------- mold types
export const MOLD_MATERIALS = {
  castiron: { name: 'Cast-iron', h: 2500, Cm: 84000, e: 12900, k: 46, rough: 0.32, permeable: false },
  steel: { name: 'Steel', h: 2500, Cm: 76000, e: 12400, k: 40, rough: 0.28, permeable: false },
  graphite: { name: 'Graphite', h: 1800, Cm: 38000, e: 12400, k: 120, rough: 0.22, permeable: false },
  sand: { name: 'Green sand', h: 600, Cm: 28000, e: 1130, k: 0.8, rough: 0.72, permeable: true },
};

function star(g, cx, cy, R, r, n = 5) {
  g.beginPath();
  for (let i = 0; i < n * 2; i++) {
    const a = -Math.PI / 2 + i * Math.PI / n, rr = i % 2 ? r : R;
    g[i ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  g.closePath(); g.fill();
}
function rrect(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); g.fill();
}
function text(g, str, x, y, size, weight = 900) {
  g.save(); g.translate(x, y); g.scale(1, -1); // mirrored: reads right after the knock-out flip
  g.font = `${weight} ${size * 1000}px "Arial Black", Impact, sans-serif`;
  g.scale(0.001, 0.001); g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(str, 0, 0); g.restore();
}

const COIN_X = [-0.088, -0.044, 0.044, 0.088]; // central sprue cup: shortest flow path (fluidity length)

/** Mold catalogue. Coordinates in metres, mold-local (x along the mold, z toward viewer). */
export const MOLDS = {
  ingot: {
    name: 'Ingot (cast iron)', mat: 'castiron', thick: 0.045, aim: [0, 0],
    layers: [{ depth: 0.022, draft: 0.006, draw: (g) => rrect(g, -0.054, -0.028, 0.108, 0.056, 0.008) }],
    relief: [{ depth: 0.0009, draw: (g) => { text(g, 'FW', 0, -0.009, 0.017); text(g, '999.9', 0, 0.011, 0.012); } }],
  },
  bar: {
    name: 'Bar (steel)', mat: 'steel', thick: 0.04, aim: [-0.06, 0],
    layers: [{ depth: 0.016, draft: 0.003, draw: (g) => rrect(g, -0.105, -0.013, 0.21, 0.026, 0.011) }],
    relief: [{ depth: 0.0007, draw: (g) => text(g, 'FORGEWORKS', 0.012, 0, 0.0115) }],
  },
  coin: {
    name: 'Coin tray (graphite)', mat: 'graphite', thick: 0.032, aim: [0, 0],
    layers: [
      { depth: 0.014, draft: 0.005, draw: (g) => { g.beginPath(); g.arc(0, 0, 0.018, 0, 7); g.fill(); } }, // pouring cup (buffer)
      { depth: 0.0055, draft: 0.0015, draw: (g) => rrect(g, -0.092, -0.005, 0.184, 0.010, 0.0049) }, // runner: Q ≈ w·h·√(g·h) ≈ 13 mL/s each way
      { depth: 0.0038, draft: 0.001, draw: (g) => { for (const cx of COIN_X) { g.fillRect(cx - 0.003, -0.025, 0.006, 0.05); } } },
      { depth: 0.0036, draft: 0.0012, draw: (g) => { for (const cx of COIN_X) for (const s of [-1, 1]) { g.beginPath(); g.arc(cx, s * 0.034, 0.0145, 0, 7); g.fill(); } } },
    ],
    relief: [{ depth: 0.0008, draw: (g) => {
      for (const cx of COIN_X) for (const s of [-1, 1]) {
        star(g, cx, s * 0.034, 0.0085, 0.0036);
        g.lineWidth = 0.0013; g.beginPath(); g.arc(cx, s * 0.034, 0.0118, 0, 7); g.stroke();
      }
    } }],
  },
  gear: {
    name: 'Gear (steel die)', mat: 'steel', thick: 0.04, aim: [-0.028, 0],
    layers: [{ depth: 0.012, draft: 0.0015, draw: (g) => {
      const n = 14, R0 = 0.040, R1 = 0.048;
      g.beginPath();
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2, w = Math.PI * 2 / n;
        const pts = [[a, R0], [a + w * 0.18, R1], [a + w * 0.44, R1], [a + w * 0.62, R0]];
        for (const [aa, rr] of pts) g.lineTo(Math.cos(aa) * rr, Math.sin(aa) * rr);
      }
      g.closePath(); g.fill();
      g.globalCompositeOperation = 'destination-out';
      g.beginPath(); g.arc(0, 0, 0.0105, 0, 7); g.fill();
      for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2 + 0.3; g.beginPath(); g.arc(Math.cos(a) * 0.025, Math.sin(a) * 0.025, 0.0072, 0, 7); g.fill(); }
      g.globalCompositeOperation = 'source-over';
    } }],
    relief: [{ depth: 0.0006, draw: (g) => { g.lineWidth = 0.0012; g.beginPath(); g.arc(0, 0, 0.035, 0, 7); g.stroke(); } }],
  },
  sand: {
    name: 'Anvil plaque (green sand)', mat: 'sand', thick: 0.06, aim: [0.01, 0.01], sandNoise: 0.00035,
    layers: [{ depth: 0.013, draft: 0.0022, draw: (g) => {
      // anvil silhouette, drawn upside-down (z mirrored) so the casting reads upright
      const P = [[-0.085, -0.03], [-0.045, -0.03], [-0.040, -0.036], [0.075, -0.036], [0.08, -0.026], [0.05, -0.02], [0.03, -0.012],
        [0.024, 0.012], [0.045, 0.022], [0.05, 0.036], [-0.05, 0.036], [-0.045, 0.022], [-0.024, 0.012], [-0.03, -0.012], [-0.05, -0.016]];
      g.beginPath(); P.forEach(([x, z], i) => g[i ? 'lineTo' : 'moveTo'](x, -z)); g.closePath(); g.fill();
    } }],
    relief: [{ depth: 0.0009, draw: (g) => text(g, 'FW', 0.012, -0.016, 0.014) }],
  },
};
export const MOLD_IDS = Object.keys(MOLDS);

// ----------------------------------------------------------------------- shape building
function drawLayer(draw) {
  const c = document.createElement('canvas'); c.width = CW; c.height = CH;
  const g = c.getContext('2d');
  g.translate(CW / 2, CH / 2); g.scale(SPX, SPX);
  g.fillStyle = '#fff'; g.strokeStyle = '#fff';
  draw(g);
  const img = g.getImageData(0, 0, CW, CH).data;
  const a = new Float32Array(CW * CH);
  for (let i = 0; i < a.length; i++) a[i] = img[i * 4 + 3] / 255;
  return a;
}

/** Chamfer distance transform (inside distance, metres). */
function insideDistance(cov) {
  const INF = 1e9, d = new Float32Array(CW * CH), R2 = Math.SQRT2;
  for (let i = 0; i < d.length; i++) d[i] = cov[i] > 0.5 ? INF : 0;
  for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) {
    const i = y * CW + x; if (d[i] === 0) continue;
    let v = d[i];
    if (x > 0) v = Math.min(v, d[i - 1] + 1);
    if (y > 0) { v = Math.min(v, d[i - CW] + 1); if (x > 0) v = Math.min(v, d[i - CW - 1] + R2); if (x < CW - 1) v = Math.min(v, d[i - CW + 1] + R2); }
    d[i] = v;
  }
  for (let y = CH - 1; y >= 0; y--) for (let x = CW - 1; x >= 0; x--) {
    const i = y * CW + x; if (d[i] === 0) continue;
    let v = d[i];
    if (x < CW - 1) v = Math.min(v, d[i + 1] + 1);
    if (y < CH - 1) { v = Math.min(v, d[i + CW] + 1); if (x < CW - 1) v = Math.min(v, d[i + CW + 1] + R2); if (x > 0) v = Math.min(v, d[i + CW - 1] + R2); }
    d[i] = v;
  }
  // subtract half a pixel and use coverage at the rim for anti-aliasing
  for (let i = 0; i < d.length; i++) d[i] = d[i] > 0 ? (d[i] - 0.5) / SPX : (cov[i] - 0.5) / SPX;
  return d;
}

function sampleCanvas(arr, x, z) {
  const u = Math.max(0, Math.min(CW - 1.001, x * SPX + CW / 2 - 0.5));
  const v = Math.max(0, Math.min(CH - 1.001, z * SPX + CH / 2 - 0.5));
  const i0 = u | 0, j0 = v | 0, fu = u - i0, fv = v - j0;
  const a = arr[j0 * CW + i0], b = arr[j0 * CW + i0 + 1], c = arr[(j0 + 1) * CW + i0], d = arr[(j0 + 1) * CW + i0 + 1];
  return (a * (1 - fu) + b * fu) * (1 - fv) + (c * (1 - fu) + d * fu) * fv;
}

function hash2(x, z) { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); }

/** Builds floor heights (negative = cavity) at render (1 mm) and sim (2 mm) resolution. */
export function buildMoldShape(def) {
  const bHi = new Float32Array(HX * HZ);
  const layers = def.layers.map((L) => ({ ...L, dist: insideDistance(drawLayer(L.draw)) }));
  const reliefs = (def.relief || []).map((R) => ({ ...R, cov: drawLayer(R.draw) }));
  for (let l = 0; l < HZ; l++) for (let k = 0; k < HX; k++) {
    const x = (k - (HX - 1) / 2) * HDX, z = (l - (HZ - 1) / 2) * HDX;
    let depth = 0, floorK = 0;
    for (const L of layers) {
      const dd = sampleCanvas(L.dist, x, z);
      const f = Math.max(0, Math.min(1, dd / L.draft));
      // slightly rounded wall foot (fillet) — smoothstep the ramp
      const s = f * f * (3 - 2 * f) * 0.65 + f * 0.35;
      if (L.depth * s > depth) { depth = L.depth * s; floorK = f; }
    }
    if (depth > 0) {
      for (const R of reliefs) depth += R.depth * sampleCanvas(R.cov, x, z) * floorK;
      if (def.sandNoise) depth += (hash2(x * 900, z * 900) - 0.5) * def.sandNoise * floorK;
    }
    if (def.sandNoise) depth += (hash2(x * 700 + 3, z * 700) - 0.5) * def.sandNoise * 0.6; // sand everywhere is grainy
    bHi[l * HX + k] = -depth;
  }
  // sim floor = filtered render floor at coincident points
  const b = new Float32Array(NX * NZ);
  const W = [1, 2, 1];
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
    let s = 0, w = 0;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const k = i * 2 + dx, l = j * 2 + dz;
      if (k < 0 || l < 0 || k >= HX || l >= HZ) continue;
      const ww = W[dx + 1] * W[dz + 1]; s += bHi[l * HX + k] * ww; w += ww;
    }
    b[j * NX + i] = s / w;
  }
  let vol = 0, cells = 0;
  const cav = new Uint8Array(NX * NZ);
  for (let i = 0; i < b.length; i++) if (b[i] < -0.0004) { cav[i] = 1; vol += -b[i] * DX * DX; cells++; }
  return { bHi, b, cav, volume: vol, cavCells: cells, def };
}

// ------------------------------------------------------------------------------- sim
export class MoldSim {
  constructor(shape) {
    this.shape = shape;
    const N = NX * NZ;
    this.N = N;
    this.b = shape.b; this.cav = shape.cav;
    this.d = new Float32Array(N); this.H = new Float32Array(N); this.T = new Float32Array(N).fill(TA);
    this.fs = new Float32Array(N); this.ox = new Float32Array(N);
    this.Tm = new Float32Array(N).fill(TA); this.TmPeak = new Float32Array(N).fill(TA);
    this.Tb = new Float32Array(N).fill(TA); this.Es = new Float32Array(N); // mold bulk T + surface excess energy (J/m²)
    this.fL = new Float32Array(N); this.fR = new Float32Array(N); this.fU = new Float32Array(N); this.fD = new Float32Array(N);
    this.Vn = new Float32Array(N); this.En = new Float32Array(N); this.On = new Float32Array(N);
    this.def = new Uint8Array(N); this.fid = new Uint8Array(N);
    this.tSolid = new Float32Array(N); this.tWet = new Float32Array(N);
    this.top = new Float32Array(N); // display surface height
    this.tmp = new Float32Array(N);
    this.events = [];
    this.time = 0; this.flowAct = 0; this.lastInflow = -10;
    this.spilled = 0; this.poured = 0; this.gas = 0; this.damp = 0;
    this.pourSeq = 0; this.origins = [];
  }

  /** p: physical props (see castProps in foundry.js), mold: MOLD_MATERIALS entry. */
  reset(p, mold, moldT = TA) {
    this.p = p; this.mold = mold;
    this.d.fill(0); this.fs.fill(0); this.ox.fill(0); this.def.fill(0); this.fid.fill(0);
    this.fL.fill(0); this.fR.fill(0); this.fU.fill(0); this.fD.fill(0);
    this.T.fill(TA); this.H.fill(this.HofT(TA)); this.Tm.fill(moldT); this.TmPeak.fill(moldT); this.Tb.fill(moldT); this.Es.fill(0);
    this.tSolid.fill(0); this.tWet.fill(-1);
    this.time = 0; this.flowAct = 0; this.lastInflow = -10; this.spilled = 0; this.poured = 0;
    this.pourSeq = 0; this.origins.length = 0; this.events.length = 0;
    this.Hs = p.cs * p.Ts; this.Hl = this.Hs + p.L + p.cs * (p.Tl - p.Ts);
    this.firstContact = true;
    this.updateDisplay();
  }

  HofT(T) {
    const p = this.p; if (!p) return 0;
    if (T <= p.Ts) return p.cs * T;
    if (T >= p.Tl) return this.Hl + p.cl * (T - p.Tl);
    return this.Hs + (T - p.Ts) / Math.max(1e-6, p.Tl - p.Ts) * (this.Hl - this.Hs);
  }

  /** H -> T, returns fs into this._fs. */
  TofH(H) {
    const p = this.p;
    if (H <= this.Hs) { this._fs = 1; return H / p.cs; }
    if (H >= this.Hl) { this._fs = 0; return p.Tl + (H - this.Hl) / p.cl; }
    const fl = (H - this.Hs) / (this.Hl - this.Hs);
    this._fs = 1 - fl; return p.Ts + fl * (p.Tl - p.Ts);
  }

  cellAt(x, z) {
    const i = Math.round(x / DX + (NX - 1) / 2), j = Math.round(z / DX + (NZ - 1) / 2);
    if (i < 0 || j < 0 || i >= NX || j >= NZ) return -1;
    return j * NX + i;
  }
  surfaceAt(x, z) { const c = this.cellAt(x, z); return c < 0 ? null : this.b[c] + this.d[c]; }

  /** Stream impact: volume (m³) at temperature T with oxide fraction, impact speed v (m/s). */
  addInflow(x, z, vol, T, ox, v) {
    if (!(vol > 0) || T !== T || ox !== ox) return false;
    const ci = Math.round(x / DX + (NX - 1) / 2), cj = Math.round(z / DX + (NZ - 1) / 2);
    if (!(ci >= 1 && cj >= 1) || cj < 1 || ci >= NX - 1 || cj >= NZ - 1) { this.spilled += vol; return false; }
    if (this.time - this.lastInflow > 0.5) { this.pourSeq = (this.pourSeq + 1) & 63; this.origins[this.pourSeq] = [x, z]; }
    this.lastInflow = this.time;
    this.poured += vol;
    const H = this.HofT(T);
    let wsum = 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) wsum += (di ? 0.5 : 1) * (dj ? 0.5 : 1);
    const dt = Math.max(1e-4, this._dt || 0.004);
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const c = (cj + dj) * NX + ci + di;
      const w = (di ? 0.5 : 1) * (dj ? 0.5 : 1) / wsum;
      const V0 = this.d[c] * DX * DX, add = vol * w;
      if (V0 < 1e-12) {
        this.fid[c] = (this.pourSeq << 2);
        this.tWet[c] = this.time;
        if (this.firstContact) { this.firstContact = false; this.events.push({ type: 'contact', c, x, z }); }
        if (this.Tm[c] < 100 && this.damp > 0 && Math.random() < this.damp * 0.25) this.events.push({ type: 'spit', c, x, z });
      }
      const Vt = V0 + add;
      this.H[c] = (this.H[c] * V0 + H * add) / Vt;
      this.ox[c] = (this.ox[c] * V0 + ox * add) / Vt;
      this.d[c] = Vt / (DX * DX);
    }
    // momentum: the falling jet pushes metal radially outward from the impact cell
    const c0 = cj * NX + ci, push = Math.min(4e-5, vol / dt * 0.12 * Math.min(2.5, v || 0)) || 0;
    this.fL[c0] += push; this.fR[c0] += push; this.fU[c0] += push; this.fD[c0] += push;
    return true;
  }

  /** Advance by dt (s). Fluid substeps while anything flows, then cheap thermal steps. */
  advance(dt) {
    let left = dt, n = 0;
    while (left > 1e-6 && n < (this.maxSteps || 60)) {
      const fluid = this.flowAct > 1e-8 || this.time - this.lastInflow < 0.6;
      const h = Math.min(left, fluid ? 0.003 : 0.04);
      if (fluid) { if (n >= (this.maxFluid || 24)) break; this.fluidStep(h); }
      this.thermalStep(h);
      this.time += h; left -= h; n++;
    }
    return dt - left;
  }

  fluidStep(dt) {
    this._dt = dt;
    const { b, d, fs, T, fL, fR, fU, fD, p } = this;
    const area = DX * DX;
    const damp = Math.exp(-dt * (0.9 + p.mu * 0.35));
    const kG = dt * G * DX;
    const hFront = p.hFront;
    let act = 0;
    // 1) outflow fluxes
    for (let j = 0; j < NZ; j++) {
      for (let i = 0; i < NX; i++) {
        const c = j * NX + i, di = d[c];
        if (di < 2e-6) { fL[c] = fR[c] = fU[c] = fD[c] = 0; continue; }
        // only the liquid fraction moves (it drains off its own solid skeleton / frozen skin)
        const fl = 1 - fs[c], dl = di * fl;
        let mob = (fl - 0.2) / 0.5; mob = mob <= 0 ? 0 : mob >= 1 ? 1 : mob * mob * (3 - 2 * mob);
        mob *= p.muRef / (p.muRef + 0.004 * Math.max(0, p.Tl + 120 - T[c])); // Arrhenius-ish stiffening
        if (mob <= 0) { fL[c] = fR[c] = fU[c] = fD[c] = 0; continue; }
        const s = b[c] + di;
        let l = 0, r = 0, u = 0, w = 0;
        if (i > 0) { const n = c - 1; l = fL[c] * damp + kG * (s - b[n] - d[n]) * mob; if (l < 0 || (d[n] < 2e-6 && dl < hFront)) l = 0; } else l = di > 0.0004 ? kG * di * 2 : 0;
        if (i < NX - 1) { const n = c + 1; r = fR[c] * damp + kG * (s - b[n] - d[n]) * mob; if (r < 0 || (d[n] < 2e-6 && dl < hFront)) r = 0; } else r = di > 0.0004 ? kG * di * 2 : 0;
        if (j > 0) { const n = c - NX; u = fU[c] * damp + kG * (s - b[n] - d[n]) * mob; if (u < 0 || (d[n] < 2e-6 && dl < hFront)) u = 0; } else u = di > 0.0004 ? kG * di * 2 : 0;
        if (j < NZ - 1) { const n = c + NX; w = fD[c] * damp + kG * (s - b[n] - d[n]) * mob; if (w < 0 || (d[n] < 2e-6 && dl < hFront)) w = 0; } else w = di > 0.0004 ? kG * di * 2 : 0;
        let sum = l + r + u + w;
        if (!(sum < 1)) { l = r = u = w = sum = 0; } // NaN / runaway guard
        if (sum > 0) {
          const K = Math.min(1, dl * area / (sum * dt));
          l *= K; r *= K; u *= K; w *= K; act += sum * K;
        }
        fL[c] = l; fR[c] = r; fU[c] = u; fD[c] = w;
      }
    }
    this.flowAct = act;
    if (act < 1e-10) return;
    // 2) gather: volume, enthalpy, oxide; detect cold shuts; boundary drains = spill
    const { H, ox, Vn, En, On, fid, def, tWet } = this;
    const Tlim = p.Tl + 20, recent = this.time - this.lastInflow < 1.5; // fronts meet while metal is still arriving
    for (let j = 0; j < NZ; j++) {
      for (let i = 0; i < NX; i++) {
        const c = j * NX + i;
        const V = d[c] * area;
        const out = (fL[c] + fR[c] + fU[c] + fD[c]) * dt;
        const keep = V - out;
        const Hl = this.Hl, Hc = H[c] > Hl ? H[c] : Hl;
        let vol = keep, E = H[c] * V - Hc * out, O = ox[c] * keep;
        let bestIn = 0, bestFid = -1;
        const add = (n, q) => {
          if (q <= 0) return;
          const qv = q * dt; vol += qv; E += (H[n] > Hl ? H[n] : Hl) * qv; O += ox[n] * qv;
          if (qv > bestIn) { bestIn = qv; bestFid = n; }
          if (V > 1e-9 && recent && fid[n] !== fid[c] && fs[c] > 0.08 && T[n] < Tlim && qv > area * 0.00005) def[c] |= COLD;
        };
        if (i > 0) add(c - 1, fR[c - 1]);
        if (i < NX - 1) add(c + 1, fL[c + 1]);
        if (j > 0) add(c - NX, fD[c - NX]);
        if (j < NZ - 1) add(c + NX, fU[c + NX]);
        if (i === 0 || j === 0 || i === NX - 1 || j === NZ - 1) {
          const lost = (i === 0 ? fL[c] : 0) + (i === NX - 1 ? fR[c] : 0) + (j === 0 ? fU[c] : 0) + (j === NZ - 1 ? fD[c] : 0);
          if (lost > 0) { this.spilled += lost * dt; if (Math.random() < lost * 4000 * dt) this.events.push({ type: 'drip', c }); }
        }
        Vn[c] = vol > 0 ? vol : 0;                       // also maps NaN → 0
        En[c] = vol > 1e-12 && E === E ? E / vol : H[c];
        On[c] = vol > 1e-12 && O === O ? O / vol : 0;
        if (V < 1e-12 && vol > 1e-12 && bestFid >= 0) {
          // newly wetted: inherit front id; sector by direction from this pour's origin
          const base = fid[bestFid] >> 2, o = this.origins[base];
          let sec = 0;
          if (o) {
            const x = (i - (NX - 1) / 2) * DX - o[0], z = (j - (NZ - 1) / 2) * DX - o[1];
            if (x * x + z * z > 0.018 * 0.018) sec = ((Math.atan2(z, x) / (Math.PI * 2) + 1.125) * 4 | 0) & 3;
          }
          fid[c] = (base << 2) | sec;
          tWet[c] = this.time;
        }
      }
    }
    for (let c = 0; c < this.N; c++) {
      d[c] = Vn[c] / area; H[c] = En[c]; ox[c] = On[c];
      if (Vn[c] > 0) { const Tn = this.TofH(En[c]); fs[c] = this._fs; T[c] = Tn; } // mixing changes phase without volume change
    }
  }

  thermalStep(dt) {
    const { b, d, H, T, fs, Tm, TmPeak, ox, def, p, mold } = this;
    const area = DX * DX;
    const tmp = this.tmp;
    // lateral conduction in the melt (k_liq ×3 for convection). Face area = th·DX, gradient ΔT/DX → q = k·th·ΔT·dt.
    // Pairwise limit (≤ 20 % of the smaller cell's equalisation energy) keeps big thermal steps stable and conservative.
    const kLat = p.k * 3, cA = p.rho * DX * DX * p.cs * 0.2;
    for (let c = 0; c < this.N; c++) tmp[c] = 0;
    for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
      const c = j * NX + i; if (d[c] < 5e-5) continue;
      for (let e = 0; e < 2; e++) {
        const n = e ? c + NX : c + 1;
        if (e ? j >= NZ - 1 : i >= NX - 1) continue;
        if (d[n] < 5e-5) continue;
        const th = Math.min(d[c], d[n]), dT = T[c] - T[n];
        let q = kLat * th * dT * dt;
        const lim = cA * th * Math.abs(dT);
        if (q > lim) q = lim; else if (q < -lim) q = -lim;
        tmp[c] -= q; tmp[n] += q;
      }
    }
    const h = mold.h, Cm = mold.Cm, eps = p.eps, eM = mold.e || 12000, Tb = this.Tb, Es = this.Es, tW = this.tWet, now = this.time;
    const kC = 2 / Math.sqrt(Math.PI);
    const lossK = 1 - Math.exp(-25 * dt / Cm);
    const Tl = p.Tl;
    for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
      const c = j * NX + i;
      const dc = d[c];
      // mold surface: semi-infinite solid → effective heated capacity e·2√(t/π) (Carslaw & Jaeger)
      const tc = tW[c] >= 0 ? now - tW[c] : 1e9;
      let Cs = eM * kC * Math.sqrt(tc + 0.01); if (Cs >= Cm) { Cs = Cm; if (Es[c] !== 0) { Tb[c] += Es[c] / Cm; Es[c] = 0; } }
      Tm[c] = Tb[c] + Es[c] / Cs;
      if (dc >= 2e-6) {
        // mold can't be hotter than the metal touching it (bounded semi-infinite surface)
        if (Tm[c] > T[c] && Es[c] > 0) { Es[c] = Math.max(0, (T[c] - Tb[c]) * Cs); Tm[c] = Tb[c] + Es[c] / Cs; }
        const ma = p.rho * dc; // kg/m²
        // lateral conduction (clamped to 25 % of the cell's sensible content)
        let dH = tmp[c] / area / ma;
        // metal → mold through floor + submerged walls
        let wall = 0;
        if (i > 0) wall += Math.min(Math.max(b[c - 1] - b[c], 0), dc);
        if (i < NX - 1) wall += Math.min(Math.max(b[c + 1] - b[c], 0), dc);
        if (j > 0) wall += Math.min(Math.max(b[c - NX] - b[c], 0), dc);
        if (j < NZ - 1) wall += Math.min(Math.max(b[c + NX] - b[c], 0), dc);
        const Arel = 1 + wall / DX;
        const dT = T[c] - Tm[c];
        // air gap: once a skin forms the interface conductance drops (×0.35)
        const hEff = h * (fs[c] > 0.6 ? 0.35 : 1);
        let Q = hEff * Arel * dT * dt;
        const cEff = p.cs * (fs[c] > 0.001 && fs[c] < 0.999 ? 25 : 1);
        const Ceq = 1 / (1 / (ma * cEff) + 1 / (Cs * Arel));
        const Qmax = 0.7 * Math.abs(dT) * Ceq;
        if (Q > Qmax) Q = Qmax; else if (Q < -Qmax) Q = -Qmax;
        const TK = T[c] + 273.15;
        const qTop = (eps * (0.5 + ox[c]) * SIGMA * (TK * TK * TK * TK - 293.15 ** 4) + 15 * (T[c] - TA)) * dt;
        dH += -(Q + qTop) / ma;
        H[c] += dH;
        Es[c] += Q / Arel; if (Es[c] > (T[c] - Tb[c]) * Cs) Es[c] = Math.max(0, (T[c] - Tb[c]) * Cs); Tm[c] = Tb[c] + Es[c] / Cs;
        // H -> T, fs
        const fs0 = fs[c];
        T[c] = this.TofH(H[c]);
        const f1 = this._fs;
        fs[c] = f1;
        // solidification shrinkage β = (ρs − ρl)/ρs, reversible on remelt (cast iron β < 0: graphite expansion)
        d[c] -= p.beta * (f1 - fs0) * dc;
        if (f1 > fs0) {
          if (fs0 < 0.9 && f1 >= 0.9) {
            const first = this.tSolid[c] === 0;            // defects nucleate once per cell, not on every remelt
            this.tSolid[c] = this.time;
            if (first && (this.cav[c] || dc > 0.0008)) {
              if (Math.random() < this.gas * 0.07 + (Tm[c] < 100 ? this.damp * 0.012 : 0)) { def[c] |= PORE; d[c] -= 0.0004 * Math.random(); }
              if (ox[c] > 0.15 && Math.random() < (ox[c] - 0.15) * 0.5) def[c] |= INCL;
            }
          }
        }
      } else if (dc > 0) { d[c] = 0; }
      // mold shell → ambient
      Tb[c] -= (Tb[c] - TA) * lossK; Es[c] *= 1 - lossK; Tm[c] = Tb[c] + Es[c] / Cs;
      if (Tm[c] > TmPeak[c]) TmPeak[c] = Tm[c];
    }
    this._moldDiffAcc = (this._moldDiffAcc || 0) + dt;
    if (this._moldDiffAcc > 0.05) { this.diffuseMold(this._moldDiffAcc); this._moldDiffAcc = 0; }
  }

  diffuseMold(dt) {
    const { Tb: Tm, tmp, mold } = this;
    // κ = k·t/(C_m)·dt/dx², clamped (unconditionally stable lateral spreading)
    const kap = Math.min(0.2, mold.k * 0.03 / mold.Cm * dt / (DX * DX));
    tmp.set(Tm);
    for (let j = 1; j < NZ - 1; j++) for (let i = 1; i < NX - 1; i++) {
      const c = j * NX + i;
      Tm[c] = tmp[c] + kap * (tmp[c - 1] + tmp[c + 1] + tmp[c - NX] + tmp[c + NX] - 4 * tmp[c]);
    }
  }

  /** Display surface: wet = b+d; dry next to wet = buried just under the neighbours' level. */
  updateDisplay() {
    const { b, d, top } = this;
    for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
      const c = j * NX + i;
      if (d[c] > 2e-5) { top[c] = b[c] + d[c]; continue; }
      let s = 0, n = 0;
      if (i > 0 && d[c - 1] > 2e-5) { s += b[c - 1] + d[c - 1]; n++; }
      if (i < NX - 1 && d[c + 1] > 2e-5) { s += b[c + 1] + d[c + 1]; n++; }
      if (j > 0 && d[c - NX] > 2e-5) { s += b[c - NX] + d[c - NX]; n++; }
      if (j < NZ - 1 && d[c + NX] > 2e-5) { s += b[c + NX] + d[c + NX]; n++; }
      top[c] = n ? Math.min(b[c], s / n) - 0.0012 : b[c] - 0.0025;
    }
  }

  stats() {
    const { d, cav, b, fs, T, def, ox } = this;
    let vCav = 0, vFill = 0, vAll = 0, vOver = 0, sol = 0, maxT = TA, glowA = 0, wet = 0, sumT = 0;
    let cold = 0, pores = 0, incl = 0, unfilled = 0, cavCells = 0, liquidCells = 0, sumTm = 0, maxTm = TA;
    for (let c = 0; c < this.N; c++) {
      const dc = d[c];
      if (cav[c]) {
        cavCells++;
        const dep = -b[c];
        vCav += dep; vFill += Math.min(dc, dep);
        if (dc < dep * 0.5) unfilled++;
        if (def[c] & COLD) cold++;
      } else if (dc > 2e-5) vOver += dc;
      if (dc > 2e-5) {
        wet++; vAll += dc; sol += fs[c] * dc; sumT += T[c] * dc;
        if (fs[c] < 0.5) liquidCells++;
        if (T[c] > maxT) maxT = T[c];
        if (T[c] > 560) glowA++;
        if (def[c] & PORE) pores++;
        if (def[c] & INCL) incl++;
      }
      sumTm += this.Tm[c]; if (this.Tm[c] > maxTm) maxTm = this.Tm[c];
    }
    return {
      fill: vCav > 0 ? vFill / vCav : 0, overflow: vCav > 0 ? vOver / vCav : 0,
      solid: vAll > 0 ? sol / vAll : 0, meanT: vAll > 0 ? sumT / vAll : TA, maxT, glowCells: glowA, wetCells: wet,
      coldShut: cavCells ? cold / cavCells : 0, coldCells: cold, pores, inclusions: incl, unfilled: cavCells ? unfilled / cavCells : 0,
      liquidCells, moldT: sumTm / this.N, moldMax: maxTm, volume: vAll * DX * DX,
    };
  }

  /** Shrinkage dip: how far the last-to-freeze cells sank below the cavity's mean level. */
  shrinkDip() {
    const { d, cav, b, tSolid } = this;
    const list = [];
    let meanTop = 0, n = 0, meanDep = 0;
    for (let c = 0; c < this.N; c++) if (cav[c] && d[c] > 0.0005) { list.push(c); meanTop += b[c] + d[c]; meanDep += -b[c]; n++; }
    if (n < 10) return 0;
    meanTop /= n; meanDep /= n;
    list.sort((a, c) => tSolid[c] - tSolid[a]);
    const m = Math.max(3, Math.floor(n * 0.06));
    let lastTop = 0;
    for (let k = 0; k < m; k++) lastTop += b[list[k]] + d[list[k]];
    lastTop /= m;
    return Math.max(0, meanTop - lastTop) / Math.max(0.002, meanDep);
  }
}

// ---------------------------------------------------------------------------- meshes
function gridIndex(nx, nz) {
  const idx = new Uint32Array((nx - 1) * (nz - 1) * 6);
  let p = 0;
  for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const a = j * nx + i, b2 = a + 1, c = a + nx, d = c + 1;
    idx[p++] = a; idx[p++] = c; idx[p++] = b2; idx[p++] = b2; idx[p++] = c; idx[p++] = d;
  }
  return idx;
}

/** Mold block: 1 mm heightfield top (with the engraved cavity) + open box sides. */
export function buildMoldGeometry(shape, thick) {
  const n = HX * HZ;
  const pos = new Float32Array(n * 3), uv = new Float32Array(n * 2);
  for (let l = 0; l < HZ; l++) for (let k = 0; k < HX; k++) {
    const v = l * HX + k;
    const x = (k - (HX - 1) / 2) * HDX, z = (l - (HZ - 1) / 2) * HDX;
    pos[v * 3] = x; pos[v * 3 + 1] = shape.bHi[v]; pos[v * 3 + 2] = z;
    uv[v * 2] = x * 6; uv[v * 2 + 1] = z * 6;
  }
  const top = new THREE.BufferGeometry();
  top.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  top.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  top.setIndex(new THREE.BufferAttribute(gridIndex(HX, HZ), 1));
  top.computeVertexNormals();
  const hw = ((HX - 1) / 2) * HDX, hd = ((HZ - 1) / 2) * HDX;
  const sides = new THREE.BoxGeometry(hw * 2, thick, hd * 2).toNonIndexed();
  // drop the box's top face (+y): it would cover the cavity
  const sp = sides.attributes.position.array, keep = [];
  for (let f = 0; f < sp.length / 9; f++) {
    const y0 = sp[f * 9 + 1], y1 = sp[f * 9 + 4], y2 = sp[f * 9 + 7];
    if (y0 > 0 && y1 > 0 && y2 > 0) continue;
    keep.push(f);
  }
  const sideGeo = new THREE.BufferGeometry();
  const sPos = new Float32Array(keep.length * 9), sNor = new Float32Array(keep.length * 9), sUv = new Float32Array(keep.length * 6);
  keep.forEach((f, i) => {
    sPos.set(sp.subarray(f * 9, f * 9 + 9), i * 9);
    sNor.set(sides.attributes.normal.array.subarray(f * 9, f * 9 + 9), i * 9);
    sUv.set(sides.attributes.uv.array.subarray(f * 6, f * 6 + 6), i * 6);
  });
  for (let i = 0; i < sPos.length; i += 3) sPos[i + 1] -= thick / 2 + 0.00001;
  sideGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
  sideGeo.setAttribute('normal', new THREE.BufferAttribute(sNor, 3));
  sideGeo.setAttribute('uv', new THREE.BufferAttribute(sUv, 2));
  return { top, sides: sideGeo };
}

/** Live liquid heightfield in the cavity (sim resolution). */
export class LiquidSurface {
  constructor(material) {
    const n = NX * NZ;
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(n * 3); this.nor = new Float32Array(n * 3);
    this.st = new Float32Array(n * 4); const nc = new Float32Array(n * 3);
    for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
      const v = j * NX + i, x = (i - (NX - 1) / 2) * DX, z = (j - (NZ - 1) / 2) * DX;
      this.pos[v * 3] = x; this.pos[v * 3 + 2] = z; this.pos[v * 3 + 1] = -0.05;
      nc[v * 3] = x * 18; nc[v * 3 + 1] = z * 18; nc[v * 3 + 2] = 0;
      this.nor[v * 3 + 1] = 1;
    }
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('normal', new THREE.BufferAttribute(this.nor, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('mstate', new THREE.BufferAttribute(this.st, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('ncoord', new THREE.BufferAttribute(nc, 3));
    g.setIndex(new THREE.BufferAttribute(gridIndex(NX, NZ), 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 0.2);
    this.geo = g;
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false; this.mesh.receiveShadow = true;
  }

  update(sim) {
    sim.updateDisplay();
    const { top, T, fs, ox, def, d } = sim;
    const P = this.pos, Nn = this.nor, S = this.st;
    for (let c = 0; c < NX * NZ; c++) {
      P[c * 3 + 1] = top[c];
      S[c * 4] = d[c] > 2e-5 ? T[c] : 20; S[c * 4 + 1] = fs[c]; S[c * 4 + 2] = ox[c];
      S[c * 4 + 3] = (def[c] & PORE ? 1 : 0) || (def[c] & COLD ? 0.7 : 0) || (def[c] & INCL ? 0.35 : 0);
    }
    for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
      const c = j * NX + i;
      const hl = top[i > 0 ? c - 1 : c], hr = top[i < NX - 1 ? c + 1 : c];
      const hu = top[j > 0 ? c - NX : c], hd = top[j < NZ - 1 ? c + NX : c];
      let nx = hl - hr, ny = 2 * DX, nz = hu - hd;
      const inv = 1 / Math.hypot(nx, ny, nz);
      Nn[c * 3] = nx * inv; Nn[c * 3 + 1] = ny * inv; Nn[c * 3 + 2] = nz * inv;
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.normal.needsUpdate = true;
    this.geo.attributes.mstate.needsUpdate = true;
  }
}

/**
 * Casting mesh from the frozen heightfield: top = (bilinear) display surface, bottom = the
 * 1 mm mold floor (so lettering / coin faces / the gear outline are crisp), zero-thickness
 * where the two meet → a closed, rounded shell. Fine relief is blurred where the
 * metallostatic head can't beat capillary back-pressure (ρ·g·h < 2σ/r, research §2.4).
 */
export function buildCastingGeometry(sim, shape, p) {
  sim.updateDisplay();
  const { top, T, ox, def } = sim;
  const n = HX * HZ;
  const thick = new Float32Array(n), topY = new Float32Array(n);
  const bil = (arr, k, l) => {
    const i0 = k >> 1, j0 = l >> 1, fi = (k & 1) * 0.5, fj = (l & 1) * 0.5;
    const i1 = Math.min(NX - 1, i0 + 1), j1 = Math.min(NZ - 1, j0 + 1);
    return (arr[j0 * NX + i0] * (1 - fi) + arr[j0 * NX + i1] * fi) * (1 - fj) + (arr[j1 * NX + i0] * (1 - fi) + arr[j1 * NX + i1] * fi) * fj;
  };
  const near = (k, l) => (Math.min(NZ - 1, (l + 1) >> 1)) * NX + Math.min(NX - 1, (k + 1) >> 1);
  // detail crispness from metallostatic head vs capillary pressure at r ≈ 0.6 mm
  const crispK = (headM) => Math.max(0.25, Math.min(1, p.rho * G * headM / (2 * p.sigma / 0.0006) + 0.3));
  // blurred mold floor for washed-out detail
  const bBlur = new Float32Array(n);
  for (let l = 0; l < HZ; l++) for (let k = 0; k < HX; k++) {
    let s = 0, w = 0;
    for (let dl = -2; dl <= 2; dl++) for (let dk = -2; dk <= 2; dk++) {
      const kk = k + dk, ll = l + dl; if (kk < 0 || ll < 0 || kk >= HX || ll >= HZ) continue;
      s += shape.bHi[ll * HX + kk]; w++;
    }
    bBlur[l * HX + k] = s / w;
  }
  const bot = new Float32Array(n);
  for (let l = 0; l < HZ; l++) for (let k = 0; k < HX; k++) {
    const v = l * HX + k;
    const t = bil(top, k, l);
    const head = Math.max(0, t - shape.bHi[v]);
    const cr = crispK(head);
    const bb = shape.bHi[v] * cr + bBlur[v] * (1 - cr);
    bot[v] = bb;
    topY[v] = t;
    thick[v] = t - bb > 0.00012 ? t - bb : 0;
  }
  const verts = [], idxMap = new Int32Array(n).fill(-1), idxMapB = new Int32Array(n).fill(-1);
  const pos = [], st = [], nc = [];
  let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
  // only vertices touching metal
  const used = new Uint8Array(n);
  for (let l = 0; l < HZ - 1; l++) for (let k = 0; k < HX - 1; k++) {
    const a = l * HX + k;
    if (thick[a] || thick[a + 1] || thick[a + HX] || thick[a + HX + 1]) { used[a] = used[a + 1] = used[a + HX] = used[a + HX + 1] = 1; }
  }
  for (let l = 0; l < HZ; l++) for (let k = 0; k < HX; k++) {
    const v = l * HX + k; if (!used[v]) continue;
    const x = (k - (HX - 1) / 2) * HDX, z = (l - (HZ - 1) / 2) * HDX;
    const c = near(k, l);
    const yT = thick[v] ? topY[v] : bot[v];
    const dv = def[c] & PORE ? 1 : def[c] & COLD ? 0.75 : def[c] & INCL ? 0.3 : 0;
    idxMap[v] = pos.length / 3;
    pos.push(x, yT, z); st.push(T[c], 1, Math.min(1, ox[c] * 0.8), dv); nc.push(x * 18, z * 18, 0);
    idxMapB[v] = pos.length / 3;
    pos.push(x, bot[v], z); st.push(T[c], 1, 0, 0); nc.push(x * 18 + 7, z * 18, 0);
    if (thick[v]) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z); }
  }
  const index = [];
  for (let l = 0; l < HZ - 1; l++) for (let k = 0; k < HX - 1; k++) {
    const a = l * HX + k, b2 = a + 1, c = a + HX, d = c + 1;
    if (!used[a]) continue;
    if (thick[a] || thick[c] || thick[b2]) {
      index.push(idxMap[a], idxMap[c], idxMap[b2]);
      index.push(idxMapB[a], idxMapB[b2], idxMapB[c]);
    }
    if (thick[b2] || thick[c] || thick[d]) {
      index.push(idxMap[b2], idxMap[c], idxMap[d]);
      index.push(idxMapB[b2], idxMapB[d], idxMapB[c]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('mstate', new THREE.BufferAttribute(new Float32Array(st), 4));
  g.setAttribute('ncoord', new THREE.BufferAttribute(new Float32Array(nc), 3));
  g.setIndex(index);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  // volume & mass
  let vol = 0;
  for (let v = 0; v < n; v++) vol += thick[v] * HDX * HDX;
  return { geometry: g, volume: vol, bounds: { minX, maxX, minZ, maxZ }, tris: index.length / 3 };
}
