// PRESS station — constitutive & fracture model for compression / 3-point-bend tests.
//
// All values come from METALS (src/core/metals.js) cross-checked against
// research/02-forging-deformation.md §5 and research/04-fracture-cutting-sparks.md §1.
//
//  Flow stress (Swift form of Hollomon, research 04 §1.1, 02 §5.2):
//     σ = K (ε0 + ε)^n            K = UTS·e^n / n^n  (Considère: engineering UTS at true strain n)
//                                 ε0 = (σy/K)^(1/n)    so σ(0) = yield
//  Thermal softening (Johnson–Cook, 02 §5.2):   × (1 − T*^m),  T* = (T − 20)/(Tm − 20)
//  Strain-rate (JC / Misaka hot sensitivity):    × (ε̇/1 s⁻¹)^msr,  msr 0.012 cold → ~0.15 hot
//  Low-temperature strengthening of BCC lattices (thermally activated Peierls stress):
//     mild steel yield at 77 K ≈ 2.4× room value; FCC metals only +20–30 %.
//  Ductile-to-brittle transition (Charpy tanh, 04 §1.3):
//     CVN(T) = L + (U − L)·½(1 + tanh((T − T0)/C))   → brittle if CVN < 0.25·U
//  Brittle bend (LEFM, 04 §1.1):  K_I = Y σ √(πa) ≥ K_IC,  σ = 6M/(b h²),  M = P S / 4
//  Plastic collapse in bend (02 §5.3):  M_p = σ_f · b · h² / 4,  P = 4 M_p / S
//  Adiabatic heating (Taylor–Quinney, 04 §1.1):  ΔT = β σ Δε / (ρ c_p),  β = 0.9
import { METALS } from '../core/metals.js';

export const LATTICE = {
  lead: 'FCC', tin: 'BCT', aluminum: 'FCC', copper: 'FCC', brass: 'FCC', bronze: 'FCC', silver: 'FCC', gold: 'FCC',
  wrought: 'BCC', mild: 'BCC', c1045: 'BCC', c1095: 'BCC', castiron: 'BCC', stainless: 'FCC', titanium: 'HCP',
  damascus: 'BCC', tungsten: 'BCC', meteoric: 'BCC',
};

// True fracture strain ε_f = ln(1/(1−RA)) (research 04 §1.6 table + materials.json elongation).
const EPS_F = {
  lead: 1.7, tin: 1.4, aluminum: 0.5, copper: 1.2, brass: 1.1, bronze: 0.32, silver: 1.1, gold: 1.6,
  wrought: 0.6, mild: 1.0, c1045: 0.7, c1095: 0.42, castiron: 0.01, stainless: 1.4, titanium: 0.34,
  damascus: 0.4, tungsten: 0.02, meteoric: 0.55,
};
// Plane-strain fracture toughness K_IC, MPa√m (materials.json; annealed values).
const KIC = {
  lead: 15, tin: 15, aluminum: 29, copper: 100, brass: 80, bronze: 40, silver: 60, gold: 100,
  wrought: 70, mild: 140, c1045: 60, c1095: 45, castiron: 18, stainless: 220, titanium: 75,
  damascus: 50, tungsten: 8, meteoric: 40,
};
// Johnson–Cook thermal-softening exponent m (02 §5.2 table; ferrous ≈ Armco 0.55..1045 1.0).
const JC_M = { copper: 1.09, brass: 1.68, aluminum: 1.34, titanium: 1.1, lead: 1.0, tin: 1.0, gold: 1.0, silver: 1.0 };
// Fracture face look (research 04 §1.4).
const LOOK = {
  castiron: 'graphitic', tungsten: 'crystalline', wrought: 'woody',
};

/** Compressive fracture strength factor for always-brittle metals: grey iron σc ≈ 3.4·σt. */
const COMP_FACTOR = { castiron: 3.4, tungsten: 1.5 };

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

export class PressMaterial {
  constructor(id) {
    this.id = id;
    const m = this.m = METALS[id] || METALS.mild;
    this.lattice = LATTICE[id] || 'FCC';
    this.E = m.E * 1e9;                          // Pa
    this.sy = m.yield * 1e6;                     // Pa
    this.uts = Math.max(m.uts, m.yield * 1.02) * 1e6;
    this.n = Math.max(0.04, m.workHarden || 0.05);
    this.K = this.uts * Math.exp(this.n) / Math.pow(this.n, this.n);
    if (this.K < this.sy * 1.01) this.K = this.sy * 1.01;
    this.mjc = JC_M[id] ?? (this.lattice === 'BCC' ? 0.85 : 1.0);
    this.rho = m.density; this.cp = m.cp; this.k = m.k;
    this.epsF0 = EPS_F[id] ?? Math.max(0.05, Math.log(1 + m.elong / 100) * 2.2);
    this.kic0 = KIC[id] ?? 40;
    this.look = LOOK[id] || 'fibrous';
    this.scatter = 1; // per-sample Weibull-ish scatter, set by newSample()
  }

  newSample() { this.scatter = 0.93 + Math.random() * 0.14; }

  /** Homologous temperature for JC (0 at/below room temperature). */
  Tstar(T) { return clamp((T - 20) / (this.m.melt - 20), 0, 0.995); }
  /** 0 at room temperature → 1 at liquid nitrogen (−196 °C). */
  lowT(T) { return clamp((20 - T) / 216, 0, 1.2); }
  cryoMul(T) {
    const l = this.lowT(T);
    return 1 + l * (this.lattice === 'BCC' ? 1.4 : this.lattice === 'HCP' ? 0.55 : this.lattice === 'BCT' ? 0.4 : 0.25);
  }
  thermal(T) { return Math.max(0.015, 1 - Math.pow(this.Tstar(T), this.mjc)); }
  hotness(T) { return smooth(0.32, 0.6, this.Tstar(T)); }

  /** Charpy upper-shelf fraction (tanh DBTT model). 1 = fully ductile. */
  cvnRatio(T) {
    const m = this.m;
    if (this.id === 'castiron') return 0.02;
    if (m.dbtt == null || this.lattice !== 'BCC') return 1;
    const C = this.id === 'tungsten' ? 60 : 25;
    return 0.5 * (1 + Math.tanh((T - m.dbtt) / C));
  }

  isBrittle(T) {
    if (this.id === 'castiron') return true;
    if (this.m.brittle) return this.cvnRatio(T - 120) < 0.5; // W: ductile only well above its DBTT
    return this.cvnRatio(T) < 0.25;
  }

  /** Yield stress at temperature (Pa). */
  yieldAt(T) { return this.sy * this.cryoMul(T) * this.thermal(T); }

  /** Flow stress σ(ε, T, ε̇) in Pa (Swift + JC thermal + rate). */
  flow(eps, T, rate) {
    const hot = this.hotness(T);
    const A = this.yieldAt(T);
    const n = this.n * (1 - 0.8 * hot);                       // dynamic recrystallisation kills hardening hot
    const K = Math.max(A * 1.01, this.K * Math.sqrt(this.cryoMul(T)) * this.thermal(T));
    const e0 = Math.pow(A / K, 1 / n);
    const msr = 0.012 + 0.14 * hot;
    const rf = clamp(Math.pow(Math.max(rate, 1e-4), msr), 0.3, 1.8);
    return K * Math.pow(e0 + Math.max(0, eps), n) * rf;
  }

  /** Compressive fracture stress for brittle state (Pa), with per-sample scatter. */
  fractureStress(T) {
    const f = COMP_FACTOR[this.id];
    if (f) return this.uts * f * this.scatter * Math.max(0.12, 1 - 0.9 * this.Tstar(T));
    // a cryo-embrittled ductile metal: cleaves just after yielding
    return this.yieldAt(T) * 1.1 * this.scatter;
  }
  /** Plastic strain a brittle sample tolerates before it lets go. */
  brittleStrain(T) {
    if (this.id === 'castiron') return 0.006 * this.scatter;
    if (this.id === 'tungsten') return 0.012 * this.scatter;
    return (0.025 + 0.05 * this.cvnRatio(T)) * this.scatter;
  }

  /** True fracture strain for ductile damage (JC D5 term: hot metal is far more ductile). */
  epsF(T) {
    let e = this.epsF0 * (1 + 2.5 * this.Tstar(T));
    if (this.id === 'bronze' && T > 450) e *= 0.35;           // hot-short casting bronze
    if (this.id === 'tungsten' && !this.isBrittle(T)) e = 0.6;
    return e * this.scatter;
  }

  /** K_IC(T) MPa√m: BCC metals drop to a lower shelf (~25) below the DBTT. */
  kic(T) {
    if (this.lattice !== 'BCC' || this.id === 'castiron' || this.id === 'tungsten') return this.kic0 * this.scatter;
    const r = this.cvnRatio(T);
    return (22 + (this.kic0 - 22) * r) * this.scatter;
  }

  /** Adiabatic temperature rise for a plastic increment (Taylor–Quinney β = 0.9). */
  adiabatic(sigma, dEps) { return 0.9 * sigma * dEps / (this.rho * this.cp); }

  describe(T) {
    const brittle = this.isBrittle(T);
    if (brittle) {
      if (this.id === 'castiron') return 'Brittle: graphite flakes — will shatter';
      if (T < -100) return 'Below DBTT: cleaves like glass';
      return 'Brittle at this temperature — stores energy, then explodes';
    }
    if (this.hotness(T) > 0.3) return 'Hot: flows like clay, barrels heavily';
    if (this.epsF(T) < 0.6) return 'Limited ductility — watch for 45° shear cracks';
    return 'Ductile: barrels and flows, work-hardens';
  }

  lookAt(T) {
    if (this.look === 'graphitic') return 'graphitic';
    return this.isBrittle(T) ? 'crystalline' : 'fibrous';
  }
}

/** Default "heated" temperature for each metal (its smithing heat, or ~0.6 Tm if not forgeable). */
export function heatedTemp(m) {
  if (m.ideal) return m.ideal;
  if (m.forge) return (m.forge[0] + m.forge[1]) / 2;
  return Math.round(Math.min(m.melt * 0.62, 760));
}
