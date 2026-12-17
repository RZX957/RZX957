// FORGEWORKS material database (game-facing).
// Values are engineering-handbook figures (room temperature unless noted), cross-checked
// against research/05-materials.md + research/materials.json. Units are in the key names.
//
// pbr.f0 is the LINEAR-space specular reflectance at normal incidence (metal "base colour").
// spark: parameters for the grinder spark-test particle system (research/04).
// sound: modal-synthesis parameters (research/06): pitch ~ sqrt(E/rho), damping = loss factor.

export const METALS = {
  lead: {
    name: 'Lead', symbol: 'Pb', tier: 0, price: 2.2,
    desc: 'Soft, heavy and dull. Melts on a kitchen stove. Perfect first casting metal.',
    pbr: { f0: [0.63, 0.63, 0.66], rough: 0.42, oxide: [0.30, 0.31, 0.33] },
    density: 11340, melt: 327, liquidus: 327, pour: 400, boil: 1749,
    forge: null, cold: true, // worked cold
    k: 35, cp: 129, latent: 23, emissivity: 0.28, E: 16, yield: 5, uts: 17, elong: 50,
    hardenable: false, brittle: false, dbtt: null,
    flow: 0.12, workHarden: 0.25, viscosity: 2.6, surfaceTension: 0.47, shrink: 2.6,
    spark: null, sound: { pitch: 0.20, damping: 0.03, bright: 0.15 },
    scaleColor: [0.25, 0.25, 0.27],
  },
  tin: {
    name: 'Tin', symbol: 'Sn', tier: 0, price: 28,
    desc: 'Bright, low-melting, and it "cries" when bent - the crackle of twin crystals.',
    pbr: { f0: [0.80, 0.80, 0.82], rough: 0.30, oxide: [0.55, 0.55, 0.55] },
    density: 7287, melt: 232, liquidus: 232, pour: 300, boil: 2602,
    forge: null, cold: true,
    k: 67, cp: 228, latent: 59, emissivity: 0.07, E: 50, yield: 14, uts: 20, elong: 57,
    hardenable: false, brittle: false, dbtt: 13, // tin pest below 13°C (slow)
    flow: 0.15, workHarden: 0.1, viscosity: 1.85, surfaceTension: 0.56, shrink: 2.8,
    spark: null, sound: { pitch: 0.45, damping: 0.012, bright: 0.3 },
    scaleColor: [0.5, 0.5, 0.5],
  },
  aluminum: {
    name: 'Aluminium 6061', symbol: 'Al', tier: 1, price: 3.0,
    desc: 'Light, bright, and gives no warning: it never glows before it slumps.',
    pbr: { f0: [0.913, 0.922, 0.924], rough: 0.28, oxide: [0.75, 0.76, 0.77] },
    density: 2700, melt: 582, liquidus: 652, pour: 720, boil: 2470,
    forge: [350, 500], ideal: 430,
    k: 167, cp: 896, latent: 397, emissivity: 0.09, E: 69, yield: 276, uts: 310, elong: 12,
    hardenable: false, brittle: false, dbtt: null,
    flow: 0.55, workHarden: 0.42, viscosity: 1.3, surfaceTension: 0.87, shrink: 6.0,
    noGlow: true, // oxide-skinned Al barely incandesces at its melting point
    spark: null, sound: { pitch: 0.95, damping: 0.0016, bright: 0.65 },
    scaleColor: [0.7, 0.7, 0.7],
  },
  copper: {
    name: 'Copper C110', symbol: 'Cu', tier: 1, price: 9.5,
    desc: 'Warm, ductile, anneals by quenching. Blushes rose-gold to rainbow with heat.',
    pbr: { f0: [0.955, 0.638, 0.538], rough: 0.25, oxide: [0.32, 0.12, 0.08] },
    density: 8940, melt: 1083, liquidus: 1085, pour: 1200, boil: 2562,
    forge: [700, 900], ideal: 800,
    k: 391, cp: 385, latent: 205, emissivity: 0.05, E: 117, yield: 69, uts: 220, elong: 45,
    hardenable: false, brittle: false, dbtt: null,
    flow: 0.4, workHarden: 0.44, viscosity: 4.0, surfaceTension: 1.30, shrink: 4.5,
    spark: null, sound: { pitch: 0.70, damping: 0.003, bright: 0.45 },
    scaleColor: [0.12, 0.05, 0.04],
  },
  brass: {
    name: 'Brass C260', symbol: 'CuZn', tier: 1, price: 7.0,
    desc: 'Cartridge brass: golden, loud, and white-smokes zinc if you overheat it.',
    pbr: { f0: [0.91, 0.78, 0.42], rough: 0.25, oxide: [0.35, 0.26, 0.12] },
    density: 8530, melt: 915, liquidus: 955, pour: 1050, boil: 1100,
    forge: [650, 820], ideal: 740,
    k: 120, cp: 375, latent: 168, emissivity: 0.05, E: 110, yield: 75, uts: 300, elong: 66,
    hardenable: false, brittle: false, dbtt: null,
    flow: 0.45, workHarden: 0.49, viscosity: 3.5, surfaceTension: 1.10, shrink: 5.5,
    spark: null, sound: { pitch: 0.85, damping: 0.0009, bright: 0.85 },
    scaleColor: [0.2, 0.14, 0.08],
  },
  bronze: {
    name: 'Tin Bronze', symbol: 'CuSn', tier: 1, price: 12,
    desc: 'The metal of bells and statues. Casts like a dream, rings for a minute.',
    pbr: { f0: [0.85, 0.60, 0.38], rough: 0.32, oxide: [0.24, 0.30, 0.22] },
    density: 8800, melt: 880, liquidus: 1000, pour: 1150, boil: 2300,
    forge: null, cold: false, // most casting bronzes are hot-short
    k: 50, cp: 380, latent: 190, emissivity: 0.08, E: 105, yield: 150, uts: 310, elong: 15,
    hardenable: false, brittle: false, dbtt: null,
    flow: 0.6, workHarden: 0.3, viscosity: 4.5, surfaceTension: 1.15, shrink: 5.0,
    spark: null, sound: { pitch: 0.75, damping: 0.0004, bright: 0.9 },
    scaleColor: [0.12, 0.10, 0.07],
  },
  silver: {
    name: 'Sterling Silver', symbol: 'Ag', tier: 2, price: 950,
    desc: 'The whitest reflector of all. Soft enough to raise into a cup.',
    pbr: { f0: [0.972, 0.960, 0.915], rough: 0.18, oxide: [0.20, 0.18, 0.18] },
    density: 10360, melt: 802, liquidus: 893, pour: 1000, boil: 2162,
    forge: [600, 750], ideal: 650,
    k: 359, cp: 240, latent: 105, emissivity: 0.03, E: 74, yield: 140, uts: 250, elong: 40,
    hardenable: false, brittle: false, dbtt: null,
    flow: 0.35, workHarden: 0.4, viscosity: 3.9, surfaceTension: 0.92, shrink: 5.0,
    spark: null, sound: { pitch: 0.62, damping: 0.002, bright: 0.6 },
    scaleColor: [0.15, 0.14, 0.14],
  },
  gold: {
    name: 'Gold 24k', symbol: 'Au', tier: 2, price: 135000,
    desc: 'Never tarnishes, never scales. A gram beats into a square metre of leaf.',
    pbr: { f0: [1.0, 0.766, 0.336], rough: 0.16, oxide: [1.0, 0.766, 0.336] },
    density: 19300, melt: 1064, liquidus: 1064, pour: 1150, boil: 2856,
    forge: [650, 850], ideal: 750, cold: true,
    k: 318, cp: 129, latent: 64, emissivity: 0.02, E: 79, yield: 30, uts: 120, elong: 45,
    hardenable: false, brittle: false, dbtt: null,
    flow: 0.2, workHarden: 0.3, viscosity: 5.1, surfaceTension: 1.14, shrink: 5.0,
    spark: null, sound: { pitch: 0.38, damping: 0.006, bright: 0.3 },
    scaleColor: [1.0, 0.766, 0.336], noScale: true,
  },
  wrought: {
    name: 'Wrought Iron', symbol: 'Fe', tier: 2, price: 4,
    desc: 'Fibrous iron with glassy slag stringers. Forge-welds like nothing else.',
    pbr: { f0: [0.53, 0.52, 0.51], rough: 0.45, oxide: [0.18, 0.17, 0.16] },
    density: 7700, melt: 1482, liquidus: 1538, pour: 1600, boil: 2862,
    forge: [870, 1300], ideal: 1150, weldHeat: 1300,
    k: 59, cp: 482, latent: 270, emissivity: 0.28, E: 193, yield: 210, uts: 340, elong: 30,
    hardenable: false, brittle: false, dbtt: -10,
    flow: 1.0, workHarden: 0.25, viscosity: 6, surfaceTension: 1.8, shrink: 3.0,
    spark: { color: 1180, length: 1.0, bursts: 0.05, branches: 2, volume: 0.6, spear: true },
    sound: { pitch: 0.95, damping: 0.0012, bright: 0.6 },
    scaleColor: [0.11, 0.10, 0.10], fracture: 'fibrous',
  },
  mild: {
    name: 'Mild Steel A36', symbol: 'Fe-0.2C', tier: 2, price: 1.1,
    desc: 'The everyday workhorse. Forgiving, weldable, won\'t harden much.',
    pbr: { f0: [0.56, 0.57, 0.58], rough: 0.38, oxide: [0.16, 0.16, 0.17] },
    density: 7850, melt: 1425, liquidus: 1510, pour: 1620, boil: 2862,
    forge: [870, 1260], ideal: 1150, weldHeat: 1280,
    k: 51, cp: 486, latent: 270, emissivity: 0.3, E: 200, yield: 250, uts: 450, elong: 25,
    hardenable: false, austenitize: 870, brittle: false, dbtt: -20,
    flow: 1.0, workHarden: 0.22, viscosity: 6, surfaceTension: 1.8, shrink: 3.0,
    spark: { color: 1250, length: 1.0, bursts: 0.25, branches: 3, volume: 0.8 },
    sound: { pitch: 1.0, damping: 0.0008, bright: 0.7 },
    scaleColor: [0.10, 0.09, 0.09], fracture: 'ductile',
  },
  c1045: {
    name: 'Medium Carbon 1045', symbol: 'Fe-0.45C', tier: 3, price: 1.6,
    desc: 'Axles, hammers and hatchets. Hardens in water.',
    pbr: { f0: [0.56, 0.57, 0.58], rough: 0.36, oxide: [0.16, 0.16, 0.17] },
    density: 7850, melt: 1410, liquidus: 1495, pour: 1600, boil: 2862,
    forge: [850, 1230], ideal: 1100, weldHeat: 1250,
    k: 49, cp: 486, latent: 270, emissivity: 0.3, E: 205, yield: 310, uts: 565, elong: 16,
    hardenable: true, austenitize: 830, quench: 'water', hardHRC: 55, brittle: false, dbtt: 0,
    flow: 1.1, workHarden: 0.2, viscosity: 6, surfaceTension: 1.8, shrink: 3.0,
    spark: { color: 1300, length: 0.85, bursts: 0.6, branches: 4, volume: 1.0 },
    sound: { pitch: 1.02, damping: 0.0007, bright: 0.72 },
    scaleColor: [0.10, 0.09, 0.09], fracture: 'ductile',
  },
  c1095: {
    name: 'High Carbon 1095', symbol: 'Fe-0.95C', tier: 3, price: 2.8,
    desc: 'Blade steel. Glass-hard after quench, snaps if you forget to temper.',
    pbr: { f0: [0.57, 0.575, 0.58], rough: 0.34, oxide: [0.15, 0.15, 0.16] },
    density: 7850, melt: 1370, liquidus: 1460, pour: 1580, boil: 2862,
    forge: [815, 1150], ideal: 1050, weldHeat: 1200,
    k: 46, cp: 461, latent: 270, emissivity: 0.3, E: 205, yield: 525, uts: 685, elong: 10,
    hardenable: true, austenitize: 800, quench: 'oil', hardHRC: 65, brittle: false, dbtt: 25,
    flow: 1.2, workHarden: 0.18, viscosity: 6, surfaceTension: 1.8, shrink: 3.0,
    spark: { color: 1320, length: 0.7, bursts: 1.0, branches: 6, volume: 1.2 },
    sound: { pitch: 1.04, damping: 0.0006, bright: 0.75 },
    scaleColor: [0.10, 0.09, 0.09], fracture: 'ductile',
  },
  castiron: {
    name: 'Grey Cast Iron', symbol: 'Fe-3.4C', tier: 3, price: 0.9,
    desc: 'Graphite flakes make it pour like water and snap like a biscuit.',
    pbr: { f0: [0.42, 0.42, 0.43], rough: 0.6, oxide: [0.16, 0.12, 0.10] },
    density: 7150, melt: 1150, liquidus: 1250, pour: 1400, boil: 2862,
    forge: null, // not forgeable - crumbles
    k: 46, cp: 490, latent: 230, emissivity: 0.6, E: 110, yield: 180, uts: 250, elong: 0.5,
    hardenable: false, brittle: true, dbtt: 400,
    flow: 3, workHarden: 0, viscosity: 5, surfaceTension: 1.6, shrink: 1.0,
    spark: { color: 1050, length: 0.35, bursts: 0.8, branches: 3, volume: 0.5, red: true },
    sound: { pitch: 0.8, damping: 0.004, bright: 0.4 },
    scaleColor: [0.12, 0.10, 0.09], fracture: 'brittle',
  },
  stainless: {
    name: 'Stainless 304', symbol: 'Fe-18Cr-8Ni', tier: 4, price: 3.5,
    desc: 'Chromium-armoured. Rainbow heat-tint, stiff under the hammer.',
    pbr: { f0: [0.67, 0.64, 0.60], rough: 0.24, oxide: [0.35, 0.30, 0.22] },
    density: 8000, melt: 1400, liquidus: 1450, pour: 1560, boil: 2862,
    forge: [925, 1260], ideal: 1150,
    k: 16.2, cp: 500, latent: 270, emissivity: 0.35, E: 193, yield: 215, uts: 505, elong: 70,
    hardenable: false, brittle: false, dbtt: null,
    flow: 1.6, workHarden: 0.45, viscosity: 6.5, surfaceTension: 1.8, shrink: 3.5,
    spark: { color: 1150, length: 0.6, bursts: 0.05, branches: 2, volume: 0.6, orange: true },
    sound: { pitch: 0.97, damping: 0.0011, bright: 0.65 },
    scaleColor: [0.25, 0.21, 0.16], fracture: 'ductile', heatTint: true,
  },
  titanium: {
    name: 'Titanium Ti-6Al-4V', symbol: 'Ti', tier: 4, price: 30,
    desc: 'Half the weight of steel, anodises blue-gold, throws brilliant white sparks.',
    pbr: { f0: [0.542, 0.497, 0.449], rough: 0.3, oxide: [0.45, 0.42, 0.40] },
    density: 4430, melt: 1604, liquidus: 1660, pour: 1750, boil: 3287,
    forge: [870, 980], ideal: 930,
    k: 6.7, cp: 526, latent: 365, emissivity: 0.3, E: 114, yield: 880, uts: 950, elong: 14,
    hardenable: false, brittle: false, dbtt: null,
    flow: 2.0, workHarden: 0.14, viscosity: 5.2, surfaceTension: 1.65, shrink: 3.0,
    spark: { color: 1650, length: 0.9, bursts: 0.5, branches: 4, volume: 1.0, white: true },
    sound: { pitch: 1.18, damping: 0.0004, bright: 0.95 },
    scaleColor: [0.55, 0.50, 0.42], fracture: 'ductile', heatTint: true,
  },
  damascus: {
    name: 'Damascus 1095/15N20', symbol: 'Fe-C/Ni', tier: 5, price: 60,
    desc: 'Hundreds of folded layers. Etch it and the pattern blooms like woodgrain.',
    pbr: { f0: [0.58, 0.58, 0.59], rough: 0.3, oxide: [0.14, 0.14, 0.15] },
    density: 7850, melt: 1380, liquidus: 1460, pour: 1580, boil: 2862,
    forge: [815, 1180], ideal: 1080, weldHeat: 1260,
    k: 45, cp: 465, latent: 270, emissivity: 0.3, E: 205, yield: 550, uts: 760, elong: 9,
    hardenable: true, austenitize: 810, quench: 'oil', hardHRC: 62, brittle: false, dbtt: 20,
    flow: 1.25, workHarden: 0.2, viscosity: 6, surfaceTension: 1.8, shrink: 3.0,
    spark: { color: 1320, length: 0.75, bursts: 0.9, branches: 5, volume: 1.1 },
    sound: { pitch: 1.03, damping: 0.0006, bright: 0.78 },
    scaleColor: [0.10, 0.09, 0.09], fracture: 'ductile', pattern: 1,
  },
  tungsten: {
    name: 'Tungsten', symbol: 'W', tier: 5, price: 45,
    desc: 'Melts at 3422°C. Heavier than gold, harder than reason, brittle when cold.',
    pbr: { f0: [0.50, 0.49, 0.46], rough: 0.32, oxide: [0.55, 0.52, 0.30] },
    density: 19250, melt: 3422, liquidus: 3422, pour: 3500, boil: 5555,
    forge: [1200, 1600], ideal: 1450,
    k: 173, cp: 132, latent: 285, emissivity: 0.35, E: 411, yield: 750, uts: 980, elong: 2,
    hardenable: false, brittle: true, dbtt: 300,
    flow: 4.0, workHarden: 0.1, viscosity: 7, surfaceTension: 2.5, shrink: 4.0,
    spark: { color: 900, length: 0.3, bursts: 0.0, branches: 0, volume: 0.25, red: true, dull: true },
    sound: { pitch: 1.12, damping: 0.0005, bright: 0.9 },
    scaleColor: [0.55, 0.50, 0.25], fracture: 'brittle',
  },
  meteoric: {
    name: 'Meteoric Iron', symbol: 'Fe-Ni', tier: 5, price: 900,
    desc: 'Iron-nickel from the sky. Etches into Widmanstätten crystal lattices.',
    pbr: { f0: [0.60, 0.60, 0.61], rough: 0.33, oxide: [0.20, 0.13, 0.09] },
    density: 7900, melt: 1430, liquidus: 1480, pour: 1600, boil: 2862,
    forge: [800, 1100], ideal: 950,
    k: 35, cp: 450, latent: 270, emissivity: 0.3, E: 200, yield: 300, uts: 500, elong: 18,
    hardenable: false, brittle: false, dbtt: -60,
    flow: 1.3, workHarden: 0.3, viscosity: 6, surfaceTension: 1.8, shrink: 3.0,
    spark: { color: 1200, length: 0.8, bursts: 0.1, branches: 2, volume: 0.7, orange: true },
    sound: { pitch: 0.99, damping: 0.0009, bright: 0.7 },
    scaleColor: [0.16, 0.10, 0.07], fracture: 'ductile', pattern: 2,
  },
};

export const METAL_IDS = Object.keys(METALS);
export function metal(id) { return METALS[id] || METALS.mild; }

/** Temperature-dependent flow stress multiplier (0 = butter, 1 = room-temp). Johnson-Cook
 *  thermal softening term (1 - T*^m) with an exponential hot-working fit. */
export function softness(m, tempC) {
  const melt = m.melt;
  const Ts = Math.max(0, Math.min(1, (tempC - 20) / (melt - 20)));
  const jc = 1 - Math.pow(Ts, 0.9); // remaining strength fraction
  return 1 / Math.max(0.03, jc * jc); // how much easier to move than cold
}

/** Can this metal be hammered at this temperature without cracking? */
export function forgeState(m, tempC) {
  if (tempC >= m.melt) return 'molten';
  if (!m.forge) return m.cold ? 'cold-work' : 'no-forge';
  if (tempC > m.forge[1] + 60) return 'burning';
  if (tempC >= m.forge[0]) return 'forge';
  if (m.cold) return 'cold-work';
  if (tempC >= m.forge[0] - 150) return 'too-cold';
  return 'cold';
}
