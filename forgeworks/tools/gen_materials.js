// Generator for forgeworks/research/materials.json
// Run: node gen_materials.js <outpath>
'use strict';
const fs = require('fs');
const out = process.argv[2];

// ---------- helpers ----------
const lin2srgb = c => { c = Math.max(0, Math.min(1, c)); return c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055; };
const hex = rgb => '#' + rgb.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('').toUpperCase();
const linToHex = l => hex(l.map(c => lin2srgb(c) * 255));
const r3 = x => Math.round(x * 1000) / 1000;
const sig = (x, n = 4) => Number(x.toPrecision(n));

// ---------- temper colour chart (plain carbon steel, oxide film on bright surface, ~short soak) ----------
const TEMPER = [
  [180, 'very pale yellow', '#F4EDC8', 'barely visible tint; minimal hardness loss'],
  [190, 'faint straw', '#F1E3A6', 'razors, surgical edges'],
  [200, 'pale straw', '#EDD98C', 'scrapers, lathe tools, razors'],
  [210, 'light straw', '#E9CC74', 'engraving tools, hammer faces'],
  [220, 'straw', '#E4BC5E', 'drills, milling cutters, files'],
  [230, 'dark straw', '#DBA84A', 'taps, punches, dies'],
  [240, 'bronze / brown-yellow', '#C98C3C', 'knife blades, shear blades'],
  [250, 'brown', '#B06F35', 'cold chisels, twist drills'],
  [260, 'brown-purple', '#9A5440', 'axes, wood chisels'],
  [270, 'purple', '#87436A', 'plane irons, center punches'],
  [280, 'dark purple', '#6E3B85', 'table knives, cold chisels'],
  [290, 'dark blue', '#46408F', 'screwdrivers, springs'],
  [300, 'full blue', '#2F4A9F', 'springs, swords, saws'],
  [310, 'bright blue', '#3560AE', 'springs, wood saws'],
  [320, 'pale blue', '#5279B8', 'springs (tough)'],
  [330, 'light blue', '#6E8DB8', 'structural springs'],
  [340, 'grey-blue', '#8398AE', 'toughness over hardness'],
  [350, 'blue-grey', '#8F9DA8', 'little hardness left in plain carbon steel'],
  [360, 'grey', '#979EA3', 'colour fades; tempering by colour no longer reliable'],
  [370, 'green-grey', '#9EA29F', 'end of visible temper sequence']
];
const temperColorChart = TEMPER.map(([t, label, h, use]) => ({ temp_C: t, label, hex: h, typical_use: use }));
const steelTemper = TEMPER.map(([t, label, h]) => [t, label, h]);
const shiftTemper = d => TEMPER.map(([t, label, h]) => [t + d, label, h]);

// ---------- blackbody reference ----------
// Planck spectral radiance x approx photopic V(lambda) -> relative luminance (1000 C = 1).
function planck(lnm, T) { const l = lnm * 1e-9, h = 6.62607e-34, c = 2.99792e8, k = 1.380649e-23; return (2 * h * c * c) / (l ** 5) / (Math.exp(h * c / (l * k * T)) - 1); }
function V(lnm) { const um = lnm / 1000; return 1.019 * Math.exp(-285.4 * (um - 0.559) ** 2); }
function lum(Tc) { const T = Tc + 273.15; let s = 0; for (let l = 380; l <= 780; l += 1) s += planck(l, T) * V(l); return s; }
function chroma(Tc) { // Tanner Helland approximation of normalized blackbody chromaticity (sRGB)
  const t = (Tc + 273.15) / 100; let r, g, b;
  r = t <= 66 ? 255 : 329.698727446 * Math.pow(t - 60, -0.1332047592);
  g = t <= 66 ? 99.4708025861 * Math.log(t) - 161.1195681661 : 288.1221695283 * Math.pow(t - 60, -0.0755148492);
  b = t >= 66 ? 255 : (t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307);
  return hex([r, g, b]);
}
const PERCEIVED = {
  400: ['no visible glow', '#000000'],
  500: ['faint red in total darkness only (Draper point ~525 C)', '#1C0402'],
  600: ['dull / blood red (visible in dim shop)', '#4A0A02'],
  700: ['dark cherry red', '#7A1404'],
  800: ['cherry red (near critical temp of carbon steel)', '#B32408'],
  900: ['bright cherry / red-orange', '#DA3F0C'],
  1000: ['orange', '#F26518'],
  1100: ['orange-yellow (good forging heat)', '#FF8A28'],
  1200: ['yellow (heavy forging heat)', '#FFB444'],
  1300: ['light yellow / lemon (forge-welding heat)', '#FFD36E'],
  1400: ['yellow-white, sparkling (steel burning)', '#FFE69A'],
  1500: ['white (iron near melting)', '#FFF1C2'],
  1600: ['white (molten steel)', '#FFF6D8'],
  1700: ['white', '#FFF8E2'],
  1800: ['white', '#FFFAEA'],
  1900: ['brilliant white', '#FFFBEF'],
  2000: ['dazzling white', '#FFFCF3'],
  2100: ['dazzling white', '#FFFCF5'],
  2200: ['dazzling white', '#FFFDF6'],
  2300: ['dazzling white', '#FFFDF7'],
  2400: ['dazzling white (arc-like)', '#FFFDF8'],
  2500: ['dazzling white (arc-like)', '#FFFEF9'],
  2600: ['blinding white', '#FFFEFA'],
  2700: ['blinding white', '#FFFEFB'],
  2800: ['blinding white', '#FFFEFC'],
  2900: ['blinding white', '#FFFEFD'],
  3000: ['blinding white (incandescent filament / tungsten near its working limit)', '#FFFEFE']
};
const L1000 = lum(1000);
const blackbody = [];
for (let T = 400; T <= 3000; T += 100) {
  const K = T + 273.15;
  blackbody.push({
    temp_C: T,
    label: PERCEIVED[T][0],
    perceived_hex: PERCEIVED[T][1],
    chromaticity_hex: chroma(T),
    relative_luminance_vs_1000C: sig(lum(T) / L1000, 3),
    radiant_exitance_W_m2: sig(5.670374e-8 * K ** 4, 3)
  });
}

// ---------- material builder ----------
const AIRCOOL = 'air';
const materials = {};
function M(id, o) {
  // derived quantities
  const rho = o.density_kg_m3, k = o.thermal_conductivity_W_mK, cp = o.specific_heat_J_kgK, E = o.youngs_modulus_GPa;
  o.derived = {
    thermal_diffusivity_m2_s: sig(k / (rho * cp), 3),
    volumetric_heat_capacity_J_m3K: sig(rho * cp, 3),
    bar_wave_speed_m_s: Math.round(Math.sqrt(E * 1e9 / rho)),
    specific_stiffness_MNm_kg: sig(E * 1e3 / rho, 3)
  };
  if (o.pbr && o.pbr.baseColor_linear) o.pbr.baseColor_srgb_hex = linToHex(o.pbr.baseColor_linear);
  materials[id] = Object.assign({ id }, o);
}

const FE_OXIDE = {
  name: 'FeO/Fe3O4 mill scale (hot); Fe2O3 / FeO(OH) rust (cold, wet)',
  colors: [['temper film (straw->blue)', '#D9B45A'], ['black forge scale', '#2A2A2D'], ['scale flake (still hot)', '#3B2B25'], ['fresh orange rust', '#B7410E'], ['old brown rust', '#6E3A1E'], ['oil-black / blued finish', '#1E2433']],
  forms_at_C: { temper_film: 180, scale_wustite: 570, heavy_scale: 900, burning_sparkle: 1400 }
};
const FE_FLAME = { color_hex: '#FFB347', note: 'Iron filings in a flame give gold-orange sparkles; iron salts add little colour.' };

// ===================== FERROUS =====================
M('pure_iron', {
  name: 'Pure Iron (Armco-type, ~99.8% Fe)', category: 'ferrous', composition: 'Fe >= 99.8%, C < 0.01%',
  magnetic: true, cold_workable: true, working_mode: 'hot or cold',
  density_kg_m3: 7874, solidus_C: 1538, liquidus_C: 1538, melting_point_C: 1538, boiling_point_C: 2862,
  forging_min_C: 870, forging_max_C: 1290, annealing_C: 850, hardening_quench: 'none', austenitize_C: null,
  critical_temps_C: { A2_curie: 770, A3_alpha_to_gamma: 912, A4_gamma_to_delta: 1394 }, curie_C: 770,
  thermal_conductivity_W_mK: 80.4, specific_heat_J_kgK: 449, latent_heat_fusion_kJ_kg: 247, thermal_expansion_per_K: 11.8e-6,
  youngs_modulus_GPa: 211, shear_modulus_GPa: 82, poisson: 0.29,
  yield_strength_MPa: { annealed: 130 }, uts_MPa: { annealed: 270 }, elongation_pct: { annealed: 45 },
  hardness: { HB_annealed: 70 }, fracture_toughness_MPa_sqrtm: 150, ductile_brittle: 'ductile', dbtt_C: -50,
  work_hardening_n: 0.26, emissivity: { polished: 0.07, oxidized: 0.80, hot_scale: 0.88 },
  pbr: { baseColor_linear: [0.562, 0.565, 0.578], roughness_polished: 0.08, roughness_raw: 0.55, roughness_cast: 0.75, anisotropy_brushed: 0.7 },
  oxide: FE_OXIDE, temper_colors: steelTemper,
  spark: { produces_sparks: true, color_hex: '#FFC864', carrier_length_rel: 0.95, bursts_per_line: 0, burst_branches: 0, volume_rel: 0.5, description: 'Long, smooth straw-yellow carrier lines with no carbon bursts; lines swell slightly and end in a dull tip.' },
  acoustic: { speed_of_sound_m_s: 5950, damping_loss_factor: 0.001, ring_character: 'Clear mid ring, a little softer than hardened steel (magneto-mechanical damping).' },
  molten: { pour_temp_C: 1620, viscosity_mPa_s: 6.0, surface_tension_N_m: 1.87, shrinkage_pct: 2.0, shrinkage_volumetric_solidification_pct: 3.4, color_note: 'Blinding white-yellow; spits sparks of burning droplets.' },
  welding: { forge_weld_C: [1200, 1350], flux: 'borax (often optional, clean iron welds well)', processes: ['forge', 'oxy-acetylene', 'TIG', 'MIG', 'stick'], preheat_C: 0, notes: 'Excellent weldability; cannot be hardened.' },
  flame_test_color: FE_FLAME, price_usd_per_kg: 3,
  lore: 'The soft grey soul of all steels: forgiving, endlessly malleable, magnetic until it blushes cherry red.',
  game: { tier: 1, rarity: 'common' }
});

M('wrought_iron', {
  name: 'Wrought Iron (puddled, with slag fibres)', category: 'ferrous', composition: 'Fe ~99%, siliceous slag 1-3% as stringers, C < 0.08%',
  magnetic: true, cold_workable: true, working_mode: 'hot (cold-bends along grain only)',
  density_kg_m3: 7700, solidus_C: 1482, liquidus_C: 1538, melting_point_C: 1538, boiling_point_C: 2862,
  forging_min_C: 900, forging_max_C: 1300, annealing_C: 870, hardening_quench: 'none', austenitize_C: null,
  critical_temps_C: { A2_curie: 770, A3_alpha_to_gamma: 910 }, curie_C: 770,
  thermal_conductivity_W_mK: 59, specific_heat_J_kgK: 460, latent_heat_fusion_kJ_kg: 247, thermal_expansion_per_K: 12.0e-6,
  youngs_modulus_GPa: 193, shear_modulus_GPa: 75, poisson: 0.29,
  yield_strength_MPa: { annealed: 210, transverse: 160 }, uts_MPa: { annealed: 340, transverse: 270 }, elongation_pct: { annealed: 25, transverse: 6 },
  hardness: { HB_annealed: 100 }, fracture_toughness_MPa_sqrtm: 70, ductile_brittle: 'ductile_anisotropic', dbtt_C: -10,
  anisotropy: { note: 'Splits along slag fibres if worked too cold (below ~900 C) - "cold short" seams open up like wood grain.', transverse_strength_rel: 0.8 },
  work_hardening_n: 0.20, emissivity: { polished: 0.12, oxidized: 0.85, hot_scale: 0.9 },
  pbr: { baseColor_linear: [0.53, 0.53, 0.535], roughness_polished: 0.18, roughness_raw: 0.7, roughness_cast: null, anisotropy_brushed: 0.75 },
  oxide: FE_OXIDE, temper_colors: steelTemper,
  etch: { reagent: 'ferric chloride / acid', pattern: 'wood-grain', colors: [['iron', '#9A9EA3'], ['slag stringers', '#2C2A28']] },
  spark: { produces_sparks: true, color_hex: '#FFC060', carrier_length_rel: 1.0, bursts_per_line: 0, burst_branches: 0, volume_rel: 0.45, description: 'Long straw carrier lines that brighten toward the end into a spear/leaf point; essentially no forks.' },
  acoustic: { speed_of_sound_m_s: 5800, damping_loss_factor: 0.0015, ring_character: 'Dull-ish clank; slag fibres scatter energy, shorter sustain than steel.' },
  molten: { pour_temp_C: null, viscosity_mPa_s: 6.0, surface_tension_N_m: 1.85, shrinkage_pct: null, shrinkage_volumetric_solidification_pct: 3.4, color_note: 'Historically never fully molten: made as a pasty bloom in the puddling furnace. Melting it destroys the slag structure (becomes plain low-carbon iron).' },
  welding: { forge_weld_C: [1250, 1350], flux: 'self-fluxing slag; borax optional', processes: ['forge', 'oxy-acetylene', 'stick'], preheat_C: 0, notes: 'Legendary forge-welder - the slag acts as its own flux.' },
  flame_test_color: FE_FLAME, price_usd_per_kg: 8,
  lore: 'Fibrous Victorian iron reclaimed from old bridges and chains; etch it and it reveals grain like driftwood.',
  game: { tier: 1, rarity: 'uncommon' }
});

M('mild_steel_1018', {
  name: 'Mild Steel (AISI 1018 / ASTM A36)', category: 'ferrous', composition: 'Fe, C 0.15-0.20 (A36 <= 0.26), Mn 0.6-0.9',
  magnetic: true, cold_workable: true, working_mode: 'hot or cold',
  density_kg_m3: 7870, solidus_C: 1480, liquidus_C: 1520, melting_point_C: 1520, boiling_point_C: 2862,
  forging_min_C: 870, forging_max_C: 1260, annealing_C: 870, hardening_quench: 'water', hardenability: 'very low (case-harden for real hardness)',
  austenitize_C: 900, critical_temps_C: { A1: 727, A2_curie: 770, A3: 850 }, curie_C: 770,
  thermal_conductivity_W_mK: 51.9, specific_heat_J_kgK: 486, latent_heat_fusion_kJ_kg: 270, thermal_expansion_per_K: 11.7e-6,
  youngs_modulus_GPa: 205, shear_modulus_GPa: 80, poisson: 0.29,
  yield_strength_MPa: { annealed: 285, cold_worked: 370, hardened: 500 }, uts_MPa: { annealed: 420, cold_worked: 440, hardened: 650 },
  elongation_pct: { annealed: 37, cold_worked: 15 },
  hardness: { HB_annealed: 116, HB_cold_worked: 126, HRC_hardened: 30, HRC_case_hardened: 60 },
  fracture_toughness_MPa_sqrtm: 140, ductile_brittle: 'ductile', dbtt_C: -20,
  work_hardening_n: 0.25, emissivity: { polished: 0.07, oxidized: 0.80, hot_scale: 0.88 },
  pbr: { baseColor_linear: [0.562, 0.565, 0.578], roughness_polished: 0.07, roughness_raw: 0.6, roughness_cast: 0.75, anisotropy_brushed: 0.8, mill_scale_baseColor_linear: [0.05, 0.05, 0.055], mill_scale_metalness: 0.0 },
  oxide: FE_OXIDE, temper_colors: steelTemper,
  spark: { produces_sparks: true, color_hex: '#FFD27A', carrier_length_rel: 0.9, bursts_per_line: 1, burst_branches: 3, volume_rel: 0.6, description: 'Long straw-yellow streaks with occasional single forked carbon bursts (sprigs) near the end.' },
  acoustic: { speed_of_sound_m_s: 5920, damping_loss_factor: 0.0004, ring_character: 'Classic steel ring on the anvil horn; bright, sustained when hot-worked piece is struck cold.' },
  molten: { pour_temp_C: 1620, viscosity_mPa_s: 6.0, surface_tension_N_m: 1.8, shrinkage_pct: 2.0, shrinkage_volumetric_solidification_pct: 2.8, color_note: 'Brilliant white; oxidizing stream throws showers of sparks.' },
  welding: { forge_weld_C: [1150, 1300], flux: 'borax', processes: ['forge', 'MIG', 'TIG', 'stick', 'flux-core', 'oxy-acetylene', 'resistance'], preheat_C: 0, notes: 'The easiest metal to weld; benchmark for bead behaviour.' },
  flame_test_color: FE_FLAME, price_usd_per_kg: 1.2,
  lore: 'The workhorse: beams, brackets and practice hooks. Forgiving at any colour from orange to yellow.',
  game: { tier: 1, rarity: 'common' }
});

M('medium_carbon_1045', {
  name: 'Medium Carbon Steel (AISI 1045)', category: 'ferrous', composition: 'Fe, C 0.43-0.50, Mn 0.6-0.9',
  magnetic: true, cold_workable: true, working_mode: 'hot (cold-bends when annealed)',
  density_kg_m3: 7850, solidus_C: 1460, liquidus_C: 1500, melting_point_C: 1500, boiling_point_C: 2862,
  forging_min_C: 850, forging_max_C: 1230, annealing_C: 830, hardening_quench: 'water', austenitize_C: 845,
  critical_temps_C: { A1: 727, A2_curie: 770, A3: 780 }, curie_C: 770,
  thermal_conductivity_W_mK: 49.8, specific_heat_J_kgK: 486, latent_heat_fusion_kJ_kg: 270, thermal_expansion_per_K: 11.2e-6,
  youngs_modulus_GPa: 206, shear_modulus_GPa: 80, poisson: 0.29,
  yield_strength_MPa: { annealed: 310, normalized: 405, hardened: 1500 }, uts_MPa: { annealed: 565, normalized: 655, hardened: 1800 },
  elongation_pct: { annealed: 25, normalized: 16, hardened: 3 },
  hardness: { HB_annealed: 163, HB_normalized: 190, HRC_hardened: 57, HRC_tempered_400C: 45 },
  fracture_toughness_MPa_sqrtm: { annealed: 60, hardened: 30 }, ductile_brittle: 'ductile_annealed_brittle_hardened', dbtt_C: 0,
  work_hardening_n: 0.17, emissivity: { polished: 0.07, oxidized: 0.80, hot_scale: 0.88 },
  pbr: { baseColor_linear: [0.56, 0.562, 0.574], roughness_polished: 0.06, roughness_raw: 0.6, roughness_cast: 0.75, anisotropy_brushed: 0.8 },
  oxide: FE_OXIDE, temper_colors: steelTemper,
  spark: { produces_sparks: true, color_hex: '#FFDF90', carrier_length_rel: 0.75, bursts_per_line: 2, burst_branches: 5, volume_rel: 0.75, description: 'Straw-white lines, shorter than mild steel, with frequent forked star bursts; some secondary forking.' },
  acoustic: { speed_of_sound_m_s: 5900, damping_loss_factor: 0.0003, ring_character: 'Brighter, longer ring than mild steel, especially when hardened.' },
  molten: { pour_temp_C: 1600, viscosity_mPa_s: 6.0, surface_tension_N_m: 1.75, shrinkage_pct: 2.1, shrinkage_volumetric_solidification_pct: 3.2, color_note: 'Brilliant white.' },
  welding: { forge_weld_C: [1150, 1260], flux: 'borax', processes: ['forge', 'MIG', 'TIG', 'stick'], preheat_C: 200, notes: 'Preheat 150-260 C and slow cool, or the HAZ goes martensitic and cracks.' },
  flame_test_color: FE_FLAME, price_usd_per_kg: 1.5,
  lore: 'Hammer heads, axles and axes: hard enough to bite, tough enough to survive.',
  game: { tier: 2, rarity: 'common' }
});

M('high_carbon_1095', {
  name: 'High Carbon Steel (AISI 1095)', category: 'ferrous', composition: 'Fe, C 0.90-1.03, Mn 0.3-0.5',
  magnetic: true, cold_workable: false, working_mode: 'hot only (cracks if forged below ~800 C)',
  density_kg_m3: 7850, solidus_C: 1400, liquidus_C: 1475, melting_point_C: 1475, boiling_point_C: 2862,
  forging_min_C: 815, forging_max_C: 1150, annealing_C: 760, spheroidize_C: 710, normalize_C: 860, hardening_quench: 'oil', quench_note: 'Fast oil (Parks 50 / warm canola) or brine for thin edges; water risks cracking.',
  austenitize_C: 805, critical_temps_C: { A1: 727, A2_curie: 770, Acm: 790 }, curie_C: 770,
  thermal_conductivity_W_mK: 46.7, specific_heat_J_kgK: 470, latent_heat_fusion_kJ_kg: 265, thermal_expansion_per_K: 11.0e-6,
  youngs_modulus_GPa: 205, shear_modulus_GPa: 80, poisson: 0.29,
  yield_strength_MPa: { annealed: 525, hardened: 1900 }, uts_MPa: { annealed: 655, hardened: 2100 },
  elongation_pct: { annealed: 10, hardened: 1 },
  hardness: { HB_annealed: 192, HRC_as_quenched: 66, HRC_tempered_200C: 60 },
  fracture_toughness_MPa_sqrtm: { annealed: 45, hardened: 18 }, ductile_brittle: 'ductile_annealed_brittle_hardened', dbtt_C: 40,
  work_hardening_n: 0.12, emissivity: { polished: 0.07, oxidized: 0.80, hot_scale: 0.88 },
  pbr: { baseColor_linear: [0.555, 0.558, 0.57], roughness_polished: 0.04, roughness_raw: 0.6, roughness_cast: 0.75, anisotropy_brushed: 0.85 },
  oxide: FE_OXIDE, temper_colors: steelTemper,
  decarb: { onset_C: 870, note: 'Holds at yellow heat burn carbon out of the skin; leaves a soft surface. Grain grows fast above ~1100 C.' },
  spark: { produces_sparks: true, color_hex: '#FFF0B0', carrier_length_rel: 0.55, bursts_per_line: 4, burst_branches: 10, volume_rel: 1.0, description: 'Short, dense, bushy white-yellow stream; carbon bursts start right at the wheel with secondary and tertiary star explosions.' },
  acoustic: { speed_of_sound_m_s: 5880, damping_loss_factor: 0.0002, ring_character: 'Hardened blade sings: high, pure, long sustain. Annealed it is merely bright.' },
  molten: { pour_temp_C: 1560, viscosity_mPa_s: 6.2, surface_tension_N_m: 1.7, shrinkage_pct: 2.2, shrinkage_volumetric_solidification_pct: 4.0, color_note: 'Brilliant white.' },
  welding: { forge_weld_C: [1100, 1200], flux: 'borax', processes: ['forge', 'TIG', 'stick (low-H)'], preheat_C: 275, notes: 'Weldable only with preheat and post-heat; forge welds at lower heat than mild steel or carbon burns away.' },
  flame_test_color: FE_FLAME, price_usd_per_kg: 4,
  lore: 'The bladesmith\'s steel: unforgiving to forge, glorious to harden, rings like a bell when done right.',
  game: { tier: 3, rarity: 'uncommon' }
});

M('tool_steel_o1', {
  name: 'Oil-Hardening Tool Steel (AISI O1)', category: 'ferrous', composition: 'Fe, C 0.90, Mn 1.2, Cr 0.5, W 0.5, V 0.2',
  magnetic: true, cold_workable: false, working_mode: 'hot only',
  density_kg_m3: 7810, solidus_C: 1420, liquidus_C: 1480, melting_point_C: 1480, boiling_point_C: 2862,
  forging_min_C: 845, forging_max_C: 1065, annealing_C: 775, hardening_quench: 'oil', austenitize_C: 815,
  critical_temps_C: { A1: 730, A2_curie: 765, Acm: 780 }, curie_C: 765,
  thermal_conductivity_W_mK: 32, specific_heat_J_kgK: 460, latent_heat_fusion_kJ_kg: 265, thermal_expansion_per_K: 11.2e-6,
  youngs_modulus_GPa: 214, shear_modulus_GPa: 83, poisson: 0.29,
  yield_strength_MPa: { annealed: 400, hardened: 1800 }, uts_MPa: { annealed: 690, hardened: 2200 },
  elongation_pct: { annealed: 20, hardened: 1 },
  hardness: { HB_annealed: 200, HRC_as_quenched: 64, HRC_tempered_200C: 60 },
  fracture_toughness_MPa_sqrtm: { annealed: 40, hardened: 20 }, ductile_brittle: 'ductile_annealed_brittle_hardened', dbtt_C: 40,
  work_hardening_n: 0.15, emissivity: { polished: 0.07, oxidized: 0.80, hot_scale: 0.88 },
  pbr: { baseColor_linear: [0.555, 0.556, 0.566], roughness_polished: 0.04, roughness_raw: 0.55, roughness_cast: 0.75, anisotropy_brushed: 0.85 },
  oxide: FE_OXIDE, temper_colors: steelTemper,
  spark: { produces_sparks: true, color_hex: '#FFE6A0', carrier_length_rel: 0.5, bursts_per_line: 3, burst_branches: 8, volume_rel: 0.85, description: 'Fairly short, dense stream with fine bright carbon bursts; slight orange tint from W near the tips.' },
  acoustic: { speed_of_sound_m_s: 5900, damping_loss_factor: 0.0002, ring_character: 'Very bright, long ring when hardened.' },
  molten: { pour_temp_C: 1560, viscosity_mPa_s: 6.2, surface_tension_N_m: 1.7, shrinkage_pct: 2.2, shrinkage_volumetric_solidification_pct: 4.0, color_note: 'Brilliant white.' },
  welding: { forge_weld_C: [1100, 1180], flux: 'borax', processes: ['TIG', 'stick (low-H)'], preheat_C: 250, notes: 'Preheat 200-300 C, weld, then immediately anneal.' },
  flame_test_color: FE_FLAME, price_usd_per_kg: 10,
  lore: 'Ground flat stock beloved by toolmakers: forgiving in oil, takes a razor edge.',
  game: { tier: 3, rarity: 'uncommon' }
});

M('tool_steel_d2', {
  name: 'Air-Hardening Tool Steel (AISI D2)', category: 'ferrous', composition: 'Fe, C 1.5, Cr 12, Mo 0.8, V 0.9',
  magnetic: true, cold_workable: false, working_mode: 'hot only, narrow window',
  density_kg_m3: 7700, solidus_C: 1395, liquidus_C: 1450, melting_point_C: 1450, boiling_point_C: 2862,
  forging_min_C: 925, forging_max_C: 1040, annealing_C: 885, hardening_quench: 'air', austenitize_C: 1020,
  critical_temps_C: { A1: 790, A2_curie: 740 }, curie_C: 740,
  thermal_conductivity_W_mK: 20, specific_heat_J_kgK: 460, latent_heat_fusion_kJ_kg: 260, thermal_expansion_per_K: 10.4e-6,
  youngs_modulus_GPa: 210, shear_modulus_GPa: 81, poisson: 0.29,
  yield_strength_MPa: { annealed: 450, hardened: 2000 }, uts_MPa: { annealed: 750, hardened: 2200 },
  elongation_pct: { annealed: 15, hardened: 0.5 },
  hardness: { HB_annealed: 230, HRC_as_quenched: 63, HRC_tempered_200C: 61 },
  fracture_toughness_MPa_sqrtm: { annealed: 30, hardened: 21 }, ductile_brittle: 'brittle_when_hardened', dbtt_C: 60,
  work_hardening_n: 0.12, emissivity: { polished: 0.08, oxidized: 0.70, hot_scale: 0.85 },
  pbr: { baseColor_linear: [0.56, 0.56, 0.565], roughness_polished: 0.04, roughness_raw: 0.5, roughness_cast: 0.75, anisotropy_brushed: 0.85 },
  oxide: Object.assign({}, FE_OXIDE, { name: 'Cr-rich thin scale; semi-stainless (rusts slowly)' }),
  temper_colors: shiftTemper(30),
  temper_note: 'High-Cr film grows slower: colours appear ~20-40 C later than plain carbon steel.',
  spark: { produces_sparks: true, color_hex: '#F29A48', carrier_length_rel: 0.35, bursts_per_line: 1, burst_branches: 3, volume_rel: 0.4, description: 'Short, sparse orange-red lines with a few small bursts; chromium suppresses the carbon explosions.' },
  acoustic: { speed_of_sound_m_s: 5900, damping_loss_factor: 0.0002, ring_character: 'Bright, glassy ring.' },
  molten: { pour_temp_C: 1550, viscosity_mPa_s: 6.5, surface_tension_N_m: 1.65, shrinkage_pct: 2.2, shrinkage_volumetric_solidification_pct: 4.0, color_note: 'Brilliant white with a green-tinged slag (chromium oxide).' },
  welding: { forge_weld_C: null, flux: null, processes: ['TIG (tool-steel filler)'], preheat_C: 450, notes: 'Very crack-prone; preheat 400-500 C; Cr oxide prevents forge welding without special prep.' },
  flame_test_color: FE_FLAME, price_usd_per_kg: 12,
  lore: '"Semi-stainless" die steel; holds an edge forever, fights the hammer every blow.',
  game: { tier: 4, rarity: 'uncommon' }
});

M('stainless_304', {
  name: 'Austenitic Stainless Steel (AISI 304)', category: 'ferrous_stainless', composition: 'Fe, Cr 18-20, Ni 8-10.5, C <= 0.08',
  magnetic: false, magnetic_note: 'Paramagnetic when annealed; cold work forms a little martensite and makes it weakly magnetic.',
  cold_workable: true, working_mode: 'hot or cold (work-hardens fast)',
  density_kg_m3: 8000, solidus_C: 1400, liquidus_C: 1450, melting_point_C: 1450, boiling_point_C: 2860,
  forging_min_C: 925, forging_max_C: 1260, annealing_C: 1065, anneal_note: 'Solution anneal 1010-1120 C then water quench (quench softens it, opposite of carbon steel).',
  hardening_quench: 'none', hardening_note: 'Not heat-treatable; hardens only by cold work.', austenitize_C: null, sensitization_range_C: [425, 815], curie_C: null,
  thermal_conductivity_W_mK: 16.2, specific_heat_J_kgK: 500, latent_heat_fusion_kJ_kg: 270, thermal_expansion_per_K: 17.3e-6,
  youngs_modulus_GPa: 193, shear_modulus_GPa: 77, poisson: 0.29,
  yield_strength_MPa: { annealed: 215, cold_worked: 900 }, uts_MPa: { annealed: 505, cold_worked: 1100 },
  elongation_pct: { annealed: 70, cold_worked: 10 },
  hardness: { HB_annealed: 123, HRC_cold_worked: 40 },
  fracture_toughness_MPa_sqrtm: 220, ductile_brittle: 'ductile', dbtt_C: null,
  work_hardening_n: 0.45, emissivity: { polished: 0.11, oxidized: 0.85, hot_scale: 0.85 },
  pbr: { baseColor_linear: [0.578, 0.574, 0.566], roughness_polished: 0.04, roughness_raw: 0.3, roughness_cast: 0.65, anisotropy_brushed: 0.9 },
  oxide: {
    name: 'Cr2O3 passive film (invisible); heat tint = interference oxide',
    colors: [['pale straw', '#F2E2B0'], ['straw', '#E4C77C'], ['dark straw/gold', '#C99A47'], ['brown', '#9A6A3A'], ['red-brown', '#7E4434'], ['purple', '#6A3E7E'], ['blue', '#3D5CA8'], ['dark blue', '#2E3D74'], ['grey-black (over-heated)', '#3A3A3C']],
    forms_at_C: { pale_straw: 290, straw: 340, brown: 390, purple: 450, blue: 540, dark_blue: 600, grey: 700 }
  },
  temper_colors: [[290, 'pale straw', '#F2E2B0'], [340, 'straw', '#E4C77C'], [370, 'dark straw', '#C99A47'], [390, 'brown', '#9A6A3A'], [420, 'red-brown', '#7E4434'], [450, 'purple', '#6A3E7E'], [540, 'blue', '#3D5CA8'], [600, 'dark blue', '#2E3D74'], [700, 'grey', '#3A3A3C']],
  spark: { produces_sparks: true, color_hex: '#F7B256', carrier_length_rel: 0.6, bursts_per_line: 0.3, burst_branches: 2, volume_rel: 0.45, description: 'Moderate-length straw-orange streaks, thinner and less bright than carbon steel; occasional forked tip, almost no bursts.' },
  acoustic: { speed_of_sound_m_s: 5790, damping_loss_factor: 0.0006, ring_character: 'Bright metallic ring, a touch drier than carbon steel.' },
  molten: { pour_temp_C: 1580, viscosity_mPa_s: 6.2, surface_tension_N_m: 1.6, shrinkage_pct: 2.5, shrinkage_volumetric_solidification_pct: 3.5, color_note: 'Brilliant white; green Cr2O3 slag.' },
  welding: { forge_weld_C: null, flux: null, processes: ['TIG', 'MIG', 'stick', 'laser', 'resistance'], preheat_C: 0, interpass_max_C: 150, notes: 'Low conductivity + high expansion = distortion. Heat tint must be pickled; 304L avoids sensitization.' },
  flame_test_color: { color_hex: '#FFB347', note: 'Gold-orange sparkles like iron.' }, price_usd_per_kg: 4,
  lore: 'Kitchen-bright and stubborn: refuses to rust, refuses to stay soft under the hammer.',
  game: { tier: 3, rarity: 'common' }
});

M('cast_iron_grey', {
  name: 'Grey Cast Iron (ASTM A48 Class 30)', category: 'ferrous_cast', composition: 'Fe, C 3.2-3.5 (flake graphite), Si 2.0-2.4, Mn 0.6',
  magnetic: true, cold_workable: false, working_mode: 'cast only (shatters under the hammer)',
  density_kg_m3: 7150, solidus_C: 1150, liquidus_C: 1230, melting_point_C: 1230, boiling_point_C: 2862,
  forging_min_C: null, forging_max_C: null, annealing_C: 750, anneal_note: 'Ferritizing anneal 700-790 C improves machinability.',
  hardening_quench: 'oil', hardening_note: 'Pearlitic matrix can be flame/induction hardened to ~50 HRC; crack risk high.',
  austenitize_C: 860, critical_temps_C: { A1: 760, A2_curie: 770 }, curie_C: 770,
  thermal_conductivity_W_mK: 47, specific_heat_J_kgK: 490, latent_heat_fusion_kJ_kg: 230, thermal_expansion_per_K: 10.5e-6,
  youngs_modulus_GPa: 100, shear_modulus_GPa: 40, poisson: 0.26,
  yield_strength_MPa: { cast: 140 }, uts_MPa: { cast: 214, compressive: 750 }, elongation_pct: { cast: 0.5 },
  hardness: { HB_cast: 210, HRC_flame_hardened: 50 },
  fracture_toughness_MPa_sqrtm: 18, ductile_brittle: 'brittle', dbtt_C: null,
  work_hardening_n: null, emissivity: { polished: 0.21, oxidized: 0.80, hot_scale: 0.95 },
  pbr: { baseColor_linear: [0.45, 0.45, 0.46], roughness_polished: 0.25, roughness_raw: 0.75, roughness_cast: 0.85, anisotropy_brushed: 0.4 },
  oxide: Object.assign({}, FE_OXIDE, { name: 'Fe oxides + graphite-dark surface; seasoned cast iron = polymerized oil' }),
  temper_colors: null,
  fracture_appearance: { surface: 'grey, granular, sparkling with graphite flakes', hex: '#5E6066' },
  spark: { produces_sparks: true, color_hex: '#E3793A', carrier_length_rel: 0.25, bursts_per_line: 2, burst_branches: 4, volume_rel: 0.35, description: 'Short, dull red-orange lines that turn straw at the ends, with small repeating fir-tree bursts; low volume.' },
  acoustic: { speed_of_sound_m_s: 4600, damping_loss_factor: 0.012, ring_character: 'Dead clunk: graphite flakes absorb vibration (why machine beds and brake drums are cast iron).' },
  molten: { pour_temp_C: 1400, viscosity_mPa_s: 5.0, surface_tension_N_m: 1.4, shrinkage_pct: 1.0, shrinkage_volumetric_solidification_pct: -1.0, color_note: 'Bright yellow-white, very fluid; graphite expansion on solidification offsets shrinkage (negative volumetric = net expansion).' },
  welding: { forge_weld_C: null, flux: null, processes: ['stick (nickel rod)', 'braze welding', 'oxy-acetylene (cast iron rod)'], preheat_C: 450, notes: 'Preheat 260-650 C and cool very slowly, or it cracks. Peen beads while hot.' },
  flame_test_color: FE_FLAME, price_usd_per_kg: 0.6,
  lore: 'Skillets, anvils\' poorer cousins and engine blocks: pours like water, breaks like glass.',
  game: { tier: 1, rarity: 'common' }
});

// ===================== LIGHT ALLOYS =====================
M('aluminum_6061', {
  name: 'Aluminium 6061 (T6 / O)', category: 'light_nonferrous', composition: 'Al, Mg 1.0, Si 0.6, Cu 0.28, Cr 0.2',
  magnetic: false, cold_workable: true, working_mode: 'cold in O temper; hot forge 400-500 C (no glow!)',
  density_kg_m3: 2700, solidus_C: 582, liquidus_C: 652, melting_point_C: 652, boiling_point_C: 2470,
  forging_min_C: 400, forging_max_C: 500, annealing_C: 415, hardening_quench: 'water', hardening_note: 'Precipitation hardening: solution treat 530 C, water quench, age 160 C x 18 h (T6).',
  solution_treat_C: 530, age_C: 160, austenitize_C: null, curie_C: null,
  thermal_conductivity_W_mK: 167, specific_heat_J_kgK: 896, latent_heat_fusion_kJ_kg: 390, thermal_expansion_per_K: 23.6e-6,
  youngs_modulus_GPa: 68.9, shear_modulus_GPa: 26, poisson: 0.33,
  yield_strength_MPa: { annealed: 55, hardened: 276 }, uts_MPa: { annealed: 124, hardened: 310 }, elongation_pct: { annealed: 25, hardened: 12 },
  hardness: { HB_annealed: 30, HB_hardened: 95 },
  fracture_toughness_MPa_sqrtm: 29, ductile_brittle: 'ductile', dbtt_C: null,
  work_hardening_n: 0.08, work_hardening_n_annealed: 0.20, emissivity: { polished: 0.04, oxidized: 0.25, anodized: 0.80 },
  pbr: { baseColor_linear: [0.913, 0.922, 0.924], roughness_polished: 0.05, roughness_raw: 0.35, roughness_cast: 0.6, anisotropy_brushed: 0.85 },
  oxide: { name: 'Al2O3 (2-5 nm, self-healing, transparent)', colors: [['native film (invisible)', '#C8CCD0'], ['white corrosion bloom', '#E6E6E2'], ['dull grey dross', '#8A8C8E']], forms_at_C: { native: 20, thick_dross: 700 } },
  temper_colors: null, visual_heat_cue: 'No incandescence before melting in a lit shop; smiths use soap/marker lines or a pine stick that chars at ~400 C.',
  spark: { produces_sparks: false, color_hex: null, carrier_length_rel: 0, bursts_per_line: 0, burst_branches: 0, volume_rel: 0, description: 'No sparks; smears and loads the wheel (fine Al dust is a fire/explosion hazard).' },
  acoustic: { speed_of_sound_m_s: 6320, damping_loss_factor: 0.0003, ring_character: 'Light, high "tink" with moderate sustain; less mass, quicker decay than steel.' },
  molten: { pour_temp_C: 720, viscosity_mPa_s: 1.3, surface_tension_N_m: 0.87, shrinkage_pct: 1.3, shrinkage_volumetric_solidification_pct: 6.6, color_note: 'Mirror-silver with a wrinkled grey oxide skin; barely glows dull red even at pour temperature - looks deceptively cold.' },
  welding: { forge_weld_C: null, flux: null, processes: ['TIG (AC)', 'MIG (spool gun)', 'friction stir', 'laser'], preheat_C: 0, notes: 'Oxide melts at 2072 C vs metal 652 C: AC cleaning action needed; no colour warning before collapse. HAZ loses T6 strength.' },
  flame_test_color: { color_hex: null, note: 'No characteristic colour; fine powder burns brilliant white.' }, price_usd_per_kg: 5,
  lore: 'Featherweight and treacherous: it sags into a puddle without ever warning you with a glow.',
  game: { tier: 2, rarity: 'common' }
});

M('magnesium', {
  name: 'Magnesium (AZ31B wrought)', category: 'light_nonferrous', composition: 'Mg, Al 3, Zn 1, Mn 0.3',
  magnetic: false, cold_workable: false, working_mode: 'warm/hot only (HCP: brittle cold)',
  density_kg_m3: 1770, solidus_C: 605, liquidus_C: 630, melting_point_C: 630, boiling_point_C: 1091,
  forging_min_C: 290, forging_max_C: 450, annealing_C: 345, hardening_quench: 'none', austenitize_C: null, curie_C: null,
  ignition_C: 470, ignition_note: 'Chips/ribbon ignite near the melting point; bulk metal burns once molten. Never use water on a Mg fire.',
  thermal_conductivity_W_mK: 96, specific_heat_J_kgK: 1000, latent_heat_fusion_kJ_kg: 350, thermal_expansion_per_K: 26.0e-6,
  youngs_modulus_GPa: 45, shear_modulus_GPa: 17, poisson: 0.35,
  yield_strength_MPa: { annealed: 150, cold_worked: 220 }, uts_MPa: { annealed: 255, cold_worked: 290 }, elongation_pct: { annealed: 21, cold_worked: 15 },
  hardness: { HB_annealed: 56, HB_cold_worked: 73 },
  fracture_toughness_MPa_sqrtm: 18, ductile_brittle: 'brittle_cold_ductile_warm', dbtt_C: 225,
  work_hardening_n: 0.16, emissivity: { polished: 0.07, oxidized: 0.55 },
  pbr: { baseColor_linear: [0.86, 0.87, 0.88], roughness_polished: 0.08, roughness_raw: 0.4, roughness_cast: 0.6, anisotropy_brushed: 0.8 },
  oxide: { name: 'MgO / Mg(OH)2 (dull grey-white)', colors: [['fresh', '#D9DBDD'], ['tarnished grey', '#8E9196'], ['burnt ash', '#F4F4F0']], forms_at_C: { tarnish: 20, ash: 650 } },
  temper_colors: null,
  spark: { produces_sparks: true, color_hex: '#FFFFFF', carrier_length_rel: 0.5, bursts_per_line: 0, burst_branches: 0, volume_rel: 0.6, description: 'Dazzling white flaring sparks (burning metal, not carbon bursts); grinding dust is a serious fire hazard.' },
  acoustic: { speed_of_sound_m_s: 5800, damping_loss_factor: 0.003, ring_character: 'Dull, papery tick; pure Mg is among the highest-damping metals (loss ~0.01-0.03).' },
  molten: { pour_temp_C: 720, viscosity_mPa_s: 1.25, surface_tension_N_m: 0.56, shrinkage_pct: 1.2, shrinkage_volumetric_solidification_pct: 4.2, color_note: 'Silver under flux/SF6 cover; exposed surface bursts into blinding white flame.' },
  welding: { forge_weld_C: null, flux: null, processes: ['TIG (AC)', 'friction stir'], preheat_C: 150, notes: 'Shield well; fire risk.' },
  flame_test_color: { color_hex: '#FFFFFF', note: 'Burns with a blinding white flame, UV-rich.' }, price_usd_per_kg: 4,
  lore: 'Lightest structural metal: carve it like wood, but keep the sand bucket close.',
  game: { tier: 3, rarity: 'uncommon', hazard: 'fire' }
});

M('titanium_ti6al4v', {
  name: 'Titanium Ti-6Al-4V (Grade 5)', category: 'reactive_nonferrous', composition: 'Ti, Al 6, V 4',
  magnetic: false, cold_workable: false, working_mode: 'hot (alpha-beta forging)',
  density_kg_m3: 4430, solidus_C: 1604, liquidus_C: 1660, melting_point_C: 1660, boiling_point_C: 3287,
  forging_min_C: 870, forging_max_C: 980, beta_transus_C: 995, annealing_C: 730, hardening_quench: 'water', hardening_note: 'STA: solution treat 940 C, water quench, age 540 C.',
  solution_treat_C: 940, age_C: 540, austenitize_C: null, curie_C: null,
  thermal_conductivity_W_mK: 6.7, specific_heat_J_kgK: 526, latent_heat_fusion_kJ_kg: 286, thermal_expansion_per_K: 8.6e-6,
  youngs_modulus_GPa: 113.8, shear_modulus_GPa: 44, poisson: 0.342,
  yield_strength_MPa: { annealed: 880, hardened: 1100 }, uts_MPa: { annealed: 950, hardened: 1170 }, elongation_pct: { annealed: 14, hardened: 10 },
  hardness: { HB_annealed: 334, HRC_annealed: 36, HRC_hardened: 41 },
  fracture_toughness_MPa_sqrtm: 75, ductile_brittle: 'ductile', dbtt_C: null,
  work_hardening_n: 0.05, emissivity: { polished: 0.20, oxidized: 0.60 },
  pbr: { baseColor_linear: [0.542, 0.497, 0.449], roughness_polished: 0.07, roughness_raw: 0.35, roughness_cast: 0.6, anisotropy_brushed: 0.85 },
  oxide: {
    name: 'TiO2 interference film (heat tint / anodize); alpha case above ~650 C',
    colors: [['bright silver (ideal weld)', '#C9C9C9'], ['light straw', '#E8D9A0'], ['gold', '#D9B04A'], ['bronze', '#A0703A'], ['purple', '#7B4A9E'], ['blue', '#3F6FC8'], ['light blue', '#7FA9DE'], ['teal/green', '#5FB3A0'], ['grey-white flaky (alpha case, ruined)', '#D6D4CC']],
    forms_at_C: { light_straw: 300, gold: 400, purple: 480, blue: 540, light_blue: 600, alpha_case: 650 }
  },
  temper_colors: [[300, 'light straw', '#E8D9A0'], [400, 'gold', '#D9B04A'], [450, 'bronze', '#A0703A'], [480, 'purple', '#7B4A9E'], [540, 'blue', '#3F6FC8'], [600, 'light blue', '#7FA9DE'], [650, 'grey-white', '#D6D4CC']],
  anodize_voltage_colors: [[10, 'bronze', '#A57A3E'], [20, 'purple', '#6B3FA0'], [25, 'deep blue', '#2E4FB8'], [30, 'light blue', '#5C9AE0'], [50, 'gold', '#D8B34A'], [65, 'rose/magenta', '#C2508A'], [75, 'teal', '#3FA79A'], [90, 'green', '#5DBB63']],
  spark: { produces_sparks: true, color_hex: '#FAFAFF', carrier_length_rel: 0.7, bursts_per_line: 1, burst_branches: 3, volume_rel: 0.8, description: 'Brilliant pure-white streaks ending in small flaring bursts; the metal itself is burning, not carbon.' },
  acoustic: { speed_of_sound_m_s: 6100, damping_loss_factor: 0.0003, ring_character: 'Clean, high, long "ping" - lighter and brighter than steel (titanium chimes).' },
  molten: { pour_temp_C: 1720, viscosity_mPa_s: 4.4, surface_tension_N_m: 1.6, shrinkage_pct: 1.5, shrinkage_volumetric_solidification_pct: 4.0, color_note: 'Brilliant white; only melted under vacuum/argon in cold-wall crucibles - dissolves every refractory.' },
  welding: { forge_weld_C: null, flux: null, processes: ['TIG (full argon trailing + back purge)', 'laser', 'electron beam', 'friction'], preheat_C: 0, notes: 'Weld colour is the quality gauge: silver/straw OK, blue rejected, grey-white = embrittled scrap.' },
  flame_test_color: { color_hex: '#FFFFF0', note: 'Chips burn with brilliant white sparks.' }, price_usd_per_kg: 35,
  lore: 'Aerospace royalty: steel\'s strength at half the weight, and a rainbow written in heat.',
  game: { tier: 4, rarity: 'rare' }
});

// ===================== COPPER FAMILY =====================
const CU_OXIDE_COLORS = [['bright salmon (fresh)', '#E8967A'], ['orange tarnish', '#D9824A'], ['rose-red', '#B5523B'], ['purple/violet', '#7A4A86'], ['blue-teal', '#3D7C8E'], ['silver-green flash', '#8FA890'], ['black CuO scale', '#1E1A18'], ['red Cu2O firescale', '#8E2A1E'], ['brown patina', '#5E3A26'], ['verdigris', '#43B3AE']];
M('copper_c110', {
  name: 'Copper (C110 Electrolytic Tough Pitch)', category: 'copper_alloy', composition: 'Cu >= 99.9, O ~0.04',
  magnetic: false, cold_workable: true, working_mode: 'cold (anneal often); hot 750-875 C',
  density_kg_m3: 8940, solidus_C: 1065, liquidus_C: 1083, melting_point_C: 1083, boiling_point_C: 2562,
  forging_min_C: 20, hot_forging_C: [750, 875], forging_max_C: 875, annealing_C: 500, anneal_note: 'Heat to dull red (~400-650 C); quench in water only to crack off scale - quench does NOT harden copper.',
  hardening_quench: 'none', hardening_note: 'Hardens only by cold work (hammer/planish).', austenitize_C: null, curie_C: null,
  thermal_conductivity_W_mK: 388, specific_heat_J_kgK: 385, latent_heat_fusion_kJ_kg: 205, thermal_expansion_per_K: 17.0e-6,
  youngs_modulus_GPa: 117, shear_modulus_GPa: 44, poisson: 0.34,
  yield_strength_MPa: { annealed: 69, cold_worked: 310 }, uts_MPa: { annealed: 220, cold_worked: 345 }, elongation_pct: { annealed: 50, cold_worked: 6 },
  hardness: { HB_annealed: 42, HB_cold_worked: 95 },
  fracture_toughness_MPa_sqrtm: 100, ductile_brittle: 'ductile', dbtt_C: null,
  work_hardening_n: 0.44, emissivity: { polished: 0.03, oxidized: 0.78 },
  pbr: { baseColor_linear: [0.955, 0.638, 0.538], roughness_polished: 0.06, roughness_raw: 0.35, roughness_cast: 0.6, anisotropy_brushed: 0.8 },
  oxide: { name: 'Cu2O (red, thin) -> CuO (black scale); patina CuCO3/Cu(OH)2', colors: CU_OXIDE_COLORS, forms_at_C: { orange: 150, rose_red: 220, purple: 270, blue: 320, black_scale: 500, verdigris: 20 } },
  temper_colors: [[150, 'orange tarnish', '#D9824A'], [220, 'rose-red', '#B5523B'], [270, 'purple', '#7A4A86'], [320, 'blue-teal', '#3D7C8E'], [380, 'silver-green flash', '#8FA890'], [500, 'black scale', '#1E1A18']],
  spark: { produces_sparks: false, color_hex: null, carrier_length_rel: 0, bursts_per_line: 0, burst_branches: 0, volume_rel: 0, description: 'No sparks.' },
  acoustic: { speed_of_sound_m_s: 4760, damping_loss_factor: 0.002, ring_character: 'Warm, mellow tone; annealed copper is almost dull, planished copper rings sweeter.' },
  molten: { pour_temp_C: 1180, viscosity_mPa_s: 4.0, surface_tension_N_m: 1.30, shrinkage_pct: 2.0, shrinkage_volumetric_solidification_pct: 4.9, color_note: 'Brilliant yellow-orange with greenish flame over the melt; absorbs gases (porosity) if not covered with charcoal.' },
  welding: { forge_weld_C: null, flux: null, processes: ['TIG (DC, He mix)', 'brazing', 'soldering', 'oxy-acetylene'], preheat_C: 350, notes: 'Conductivity steals heat: preheat 250-500 C for thick sections.' },
  flame_test_color: { color_hex: '#22D08A', note: 'Green to blue-green.' }, price_usd_per_kg: 11,
  lore: 'Ancient and generous: anneal it red, quench it pink, and it will take any shape you dream.',
  game: { tier: 1, rarity: 'common' }
});

M('brass_c260', {
  name: 'Cartridge Brass (C260, 70/30)', category: 'copper_alloy', composition: 'Cu 70, Zn 30',
  magnetic: false, cold_workable: true, working_mode: 'cold (superb deep-draw); hot fair',
  density_kg_m3: 8530, solidus_C: 915, liquidus_C: 955, melting_point_C: 955, boiling_point_C: null, boiling_note: 'Zinc boils off (Zn bp 907 C) - white ZnO smoke above ~900 C.',
  forging_min_C: 20, hot_forging_C: [730, 840], forging_max_C: 840, annealing_C: 550, hardening_quench: 'none', austenitize_C: null, curie_C: null,
  season_cracking_note: 'Cold-worked brass stress-corrosion cracks in ammonia; stress relieve at 260 C.',
  thermal_conductivity_W_mK: 120, specific_heat_J_kgK: 375, latent_heat_fusion_kJ_kg: 168, thermal_expansion_per_K: 19.9e-6,
  youngs_modulus_GPa: 110, shear_modulus_GPa: 42, poisson: 0.33,
  yield_strength_MPa: { annealed: 105, cold_worked: 435 }, uts_MPa: { annealed: 330, cold_worked: 525 }, elongation_pct: { annealed: 60, cold_worked: 8 },
  hardness: { HB_annealed: 60, HB_cold_worked: 150 },
  fracture_toughness_MPa_sqrtm: 80, ductile_brittle: 'ductile', dbtt_C: null,
  work_hardening_n: 0.49, emissivity: { polished: 0.04, oxidized: 0.60 },
  pbr: { baseColor_linear: [0.910, 0.778, 0.423], roughness_polished: 0.06, roughness_raw: 0.35, roughness_cast: 0.6, anisotropy_brushed: 0.8 },
  oxide: { name: 'Cu/Zn oxides: brown tarnish, verdigris; heat tint', colors: [['gold (fresh)', '#E1C16E'], ['rosy', '#C98A6A'], ['purple', '#7E5A86'], ['blue', '#5272A0'], ['brown tarnish', '#7A5A32'], ['black scale', '#2A2420'], ['verdigris', '#4FA89A']], forms_at_C: { rosy: 200, purple: 260, blue: 300, black_scale: 550, verdigris: 20 } },
  temper_colors: [[200, 'rosy', '#C98A6A'], [260, 'purple', '#7E5A86'], [300, 'blue', '#5272A0'], [550, 'black scale', '#2A2420']],
  spark: { produces_sparks: false, color_hex: null, carrier_length_rel: 0, bursts_per_line: 0, burst_branches: 0, volume_rel: 0, description: 'No sparks.' },
  acoustic: { speed_of_sound_m_s: 4700, damping_loss_factor: 0.0007, ring_character: 'Bright, bell-like, golden ring - cymbal/horn metal.' },
  molten: { pour_temp_C: 1050, viscosity_mPa_s: 3.5, surface_tension_N_m: 0.9, shrinkage_pct: 1.5, shrinkage_volumetric_solidification_pct: 5.5, color_note: 'Orange-yellow; zinc flares with blue-green flame and billowing white "philosopher\'s wool" smoke.' },
  welding: { forge_weld_C: null, flux: null, processes: ['brazing', 'oxy-acetylene (oxidizing flame)', 'TIG (silicon bronze filler)', 'soldering'], preheat_C: 150, notes: 'Zinc fumes cause metal-fume fever; braze rather than fuse.' },
  flame_test_color: { color_hex: '#3FD0A0', note: 'Green (Cu) with bluish-white zinc flashes.' }, price_usd_per_kg: 8,
  lore: 'Shell casings and trumpets: it draws, spins and sings like gold\'s cheerful cousin.',
  game: { tier: 2, rarity: 'common' }
});

M('bronze_c932', {
  name: 'Bearing / Tin Bronze (C93200, SAE 660)', category: 'copper_alloy', composition: 'Cu 83, Sn 7, Pb 7, Zn 3',
  magnetic: false, cold_workable: false, working_mode: 'cast only (lead makes it hot-short)',
  density_kg_m3: 8930, solidus_C: 855, liquidus_C: 977, melting_point_C: 977, boiling_point_C: 2562,
  forging_min_C: null, forging_max_C: null, annealing_C: 260, anneal_note: 'Stress relief only.', hardening_quench: 'none', austenitize_C: null, curie_C: null,
  thermal_conductivity_W_mK: 58, specific_heat_J_kgK: 377, latent_heat_fusion_kJ_kg: 190, thermal_expansion_per_K: 18.0e-6,
  youngs_modulus_GPa: 100, shear_modulus_GPa: 37, poisson: 0.34,
  yield_strength_MPa: { cast: 125 }, uts_MPa: { cast: 240 }, elongation_pct: { cast: 20 },
  hardness: { HB_cast: 65 },
  fracture_toughness_MPa_sqrtm: 40, ductile_brittle: 'ductile', dbtt_C: null,
  work_hardening_n: 0.30, emissivity: { polished: 0.05, oxidized: 0.55 },
  pbr: { baseColor_linear: [0.83, 0.62, 0.40], roughness_polished: 0.08, roughness_raw: 0.45, roughness_cast: 0.65, anisotropy_brushed: 0.6 },
  oxide: { name: 'Cu2O brown -> malachite/brochantite green patina', colors: [['fresh', '#C99A5B'], ['brown statuary', '#6B4428'], ['dark chocolate', '#3A2618'], ['green patina', '#4E9A7A'], ['blue-green patina', '#5AA6A0'], ['bronze disease powder', '#9FD4A6']], forms_at_C: { brown: 150, black: 450, patina: 20 } },
  temper_colors: null,
  spark: { produces_sparks: false, color_hex: null, carrier_length_rel: 0, bursts_per_line: 0, burst_branches: 0, volume_rel: 0, description: 'No sparks.' },
  acoustic: { speed_of_sound_m_s: 3800, damping_loss_factor: 0.004, ring_character: 'Muted, woody clonk; lead islands kill the ring.' },
  molten: { pour_temp_C: 1180, viscosity_mPa_s: 4.5, surface_tension_N_m: 1.1, shrinkage_pct: 1.6, shrinkage_volumetric_solidification_pct: 5.0, color_note: 'Orange-yellow, very fluid; fills fine detail.' },
  welding: { forge_weld_C: null, flux: null, processes: ['brazing', 'TIG (repair)'], preheat_C: 200, notes: 'Lead content makes fusion welds porous/cracky.' },
  flame_test_color: { color_hex: '#22D08A', note: 'Green (copper).' }, price_usd_per_kg: 12,
  lore: 'Slippery bearing metal of mills and lathes; casts crisp, machines like butter.',
  game: { tier: 2, rarity: 'common' }
});

M('bell_bronze', {
  name: 'Bell Bronze (Cu 78 / Sn 22)', category: 'copper_alloy', composition: 'Cu 78, Sn 22',
  magnetic: false, cold_workable: false, working_mode: 'cast; or hot-forge in beta range then quench (Korean bangja / gong method)',
  density_kg_m3: 8700, solidus_C: 798, liquidus_C: 950, melting_point_C: 950, boiling_point_C: 2562,
  forging_min_C: 600, forging_max_C: 750, annealing_C: 600, hardening_quench: 'water', hardening_note: 'REVERSED: quenching from 600-750 C retains beta/martensite and makes it TOUGHER, slow cooling makes it glass-brittle (delta phase).',
  austenitize_C: null, curie_C: null,
  thermal_conductivity_W_mK: 40, specific_heat_J_kgK: 380, latent_heat_fusion_kJ_kg: 180, thermal_expansion_per_K: 18.0e-6,
  youngs_modulus_GPa: 105, shear_modulus_GPa: 39, poisson: 0.34,
  yield_strength_MPa: { cast: 200, quenched: 300 }, uts_MPa: { cast: 240, quenched: 450 }, elongation_pct: { cast: 0.5, quenched: 5 },
  hardness: { HB_cast: 210, HB_quenched: 180 },
  fracture_toughness_MPa_sqrtm: { cast: 8, quenched: 25 }, ductile_brittle: 'brittle_cast', dbtt_C: null,
  work_hardening_n: 0.05, emissivity: { polished: 0.05, oxidized: 0.5 },
  pbr: { baseColor_linear: [0.78, 0.66, 0.48], roughness_polished: 0.06, roughness_raw: 0.45, roughness_cast: 0.65, anisotropy_brushed: 0.6 },
  oxide: { name: 'Cu/Sn oxides; dark brown to green patina', colors: [['fresh pale gold', '#D2B47C'], ['brown', '#6A4A2C'], ['verdigris', '#4E9A7A']], forms_at_C: { brown: 200, black: 500, patina: 20 } },
  temper_colors: null,
  spark: { produces_sparks: false, color_hex: null, carrier_length_rel: 0, bursts_per_line: 0, burst_branches: 0, volume_rel: 0, description: 'No sparks.' },
  acoustic: { speed_of_sound_m_s: 3900, damping_loss_factor: 0.0003, ring_character: 'THE ringing metal: rich hum with long inharmonic shimmer (bells, gongs, cymbals). Partials: hum, prime, tierce (minor 3rd), quint, nominal.' },
  molten: { pour_temp_C: 1100, viscosity_mPa_s: 4.5, surface_tension_N_m: 1.05, shrinkage_pct: 1.6, shrinkage_volumetric_solidification_pct: 5.0, color_note: 'Golden-orange.' },
  welding: { forge_weld_C: null, flux: null, processes: ['brazing', 'TIG (repair, preheated)'], preheat_C: 300, notes: 'Cracked bells are repaired by preheated welding.' },
  flame_test_color: { color_hex: '#22D08A', note: 'Green (copper).' }, price_usd_per_kg: 14,
  lore: 'Brittle as glass when cooled slowly, voice of cathedrals when tuned.',
  game: { tier: 3, rarity: 'uncommon' }
});

// ===================== PRECIOUS =====================
M('gold_24k', {
  name: 'Fine Gold (24k, 99.9%)', category: 'precious', composition: 'Au >= 99.9',
  magnetic: false, cold_workable: true, working_mode: 'cold, almost indefinitely (beaten to 0.1 um leaf)',
  density_kg_m3: 19300, solidus_C: 1064, liquidus_C: 1064, melting_point_C: 1064, boiling_point_C: 2970,
  forging_min_C: 20, forging_max_C: 800, annealing_C: 650, hardening_quench: 'none', austenitize_C: null, curie_C: null,
  thermal_conductivity_W_mK: 318, specific_heat_J_kgK: 129, latent_heat_fusion_kJ_kg: 63.7, thermal_expansion_per_K: 14.2e-6,
  youngs_modulus_GPa: 79, shear_modulus_GPa: 27, poisson: 0.42,
  yield_strength_MPa: { annealed: 30, cold_worked: 205 }, uts_MPa: { annealed: 125, cold_worked: 220 }, elongation_pct: { annealed: 45, cold_worked: 4 },
  hardness: { HB_annealed: 25, HB_cold_worked: 60 },
  fracture_toughness_MPa_sqrtm: 100, ductile_brittle: 'ductile', dbtt_C: null,
  work_hardening_n: 0.40, emissivity: { polished: 0.02, oxidized: 0.02 },
  pbr: { baseColor_linear: [1.0, 0.766, 0.336], baseColor_linear_alt: [1.0, 0.71, 0.29], roughness_polished: 0.04, roughness_raw: 0.25, roughness_cast: 0.5, anisotropy_brushed: 0.75 },
  oxide: { name: 'none (noble)', colors: [['always gold', '#FFD27A']], forms_at_C: null },
  temper_colors: null,
  spark: { produces_sparks: false, color_hex: null, carrier_length_rel: 0, bursts_per_line: 0, burst_branches: 0, volume_rel: 0, description: 'No sparks.' },
  acoustic: { speed_of_sound_m_s: 3240, damping_loss_factor: 0.003, ring_character: 'Heavy, soft, short "tunk" - pure gold barely rings.' },
  molten: { pour_temp_C: 1150, viscosity_mPa_s: 5.0, surface_tension_N_m: 1.14, shrinkage_pct: 1.6, shrinkage_volumetric_solidification_pct: 5.5, color_note: 'Bright, glowing liquid with a characteristic green-tinged sheen; no dross.' },
  welding: { forge_weld_C: [700, 900], flux: 'none needed (noble, pressure-welds even cold)', processes: ['fusing', 'laser', 'PUK/pulse arc', 'soldering', 'cold pressure welding'], preheat_C: 0, notes: 'So clean it diffusion-bonds to itself (granulation, kum-boo).' },
  flame_test_color: { color_hex: null, note: 'No flame colour.' }, price_usd_per_kg: 130000, price_note: 'Highly volatile; 2025-26 spot ~ $3,500-4,500/oz.',
  lore: 'The king that never tarnishes: soft as clay, immortal as starlight.',
  game: { tier: 5, rarity: 'very_rare' }
});

M('silver_sterling', {
  name: 'Sterling Silver (92.5 Ag / 7.5 Cu)', category: 'precious', composition: 'Ag 92.5, Cu 7.5',
  magnetic: false, cold_workable: true, working_mode: 'cold (anneal frequently)',
  density_kg_m3: 10360, solidus_C: 802, liquidus_C: 893, melting_point_C: 893, boiling_point_C: 2162,
  forging_min_C: 20, forging_max_C: 650, annealing_C: 650, anneal_note: 'Dull-red ~600-650 C, then quench in water/pickle to keep it soft.',
  hardening_quench: 'water', hardening_note: 'Precipitation hardening: solution 745 C, water quench, age 300 C x 30 min.', solution_treat_C: 745, age_C: 300,
  austenitize_C: null, curie_C: null,
  thermal_conductivity_W_mK: 361, specific_heat_J_kgK: 240, latent_heat_fusion_kJ_kg: 108, thermal_expansion_per_K: 19.3e-6,
  youngs_modulus_GPa: 76, shear_modulus_GPa: 28, poisson: 0.37,
  yield_strength_MPa: { annealed: 150, cold_worked: 300 }, uts_MPa: { annealed: 270, cold_worked: 480 }, elongation_pct: { annealed: 35, cold_worked: 5 },
  hardness: { HB_annealed: 65, HB_cold_worked: 120 },
  fracture_toughness_MPa_sqrtm: 60, ductile_brittle: 'ductile', dbtt_C: null,
  work_hardening_n: 0.35, emissivity: { polished: 0.02, oxidized: 0.10 },
  pbr: { baseColor_linear: [0.962, 0.949, 0.900], roughness_polished: 0.03, roughness_raw: 0.25, roughness_cast: 0.5, anisotropy_brushed: 0.75 },
  oxide: { name: 'Ag2S tarnish (sulfur) + Cu2O firescale (heat)', colors: [['pale yellow tarnish', '#E8D9A8'], ['gold-brown', '#B89A5A'], ['brown', '#7A5A3A'], ['purple', '#6A4A7A'], ['blue', '#4A5A8A'], ['black (liver of sulfur)', '#1E1E22'], ['firescale purple-grey stain', '#6E5E6E'], ['fresh white (after pickling)', '#F2F2EE']], forms_at_C: { firescale: 500, tarnish: 20 } },
  temper_colors: null,
  spark: { produces_sparks: false, color_hex: null, carrier_length_rel: 0, bursts_per_line: 0, burst_branches: 0, volume_rel: 0, description: 'No sparks.' },
  acoustic: { speed_of_sound_m_s: 3650, damping_loss_factor: 0.001, ring_character: 'Sweet, clear "silvery" chime with moderate sustain.' },
  molten: { pour_temp_C: 980, viscosity_mPa_s: 3.9, surface_tension_N_m: 0.92, shrinkage_pct: 1.7, shrinkage_volumetric_solidification_pct: 5.0, color_note: 'Glowing, spins into a bright ball; molten silver absorbs oxygen and "spits" on cooling.' },
  welding: { forge_weld_C: null, flux: 'boric acid / borax (firescale protection)', processes: ['hard soldering', 'fusing', 'laser', 'PUK'], preheat_C: 0, notes: 'Conductivity spreads heat across the whole piece.' },
  flame_test_color: { color_hex: '#22D08A', note: 'Faint green from copper content; silver itself has none.' }, price_usd_per_kg: 1500,
  lore: 'Moonlight metal: mirrors 95% of light, tarnishes to a rainbow, rings like a struck glass.',
  game: { tier: 4, rarity: 'rare' }
});

// ===================== REFRACTORY / HEAVY / LOW-MELT =====================
M('tungsten', {
  name: 'Tungsten (wrought, 99.95%)', category: 'refractory', composition: 'W >= 99.95',
  magnetic: false, cold_workable: false, working_mode: 'hot only, under hydrogen (brittle below ~300 C)',
  density_kg_m3: 19300, solidus_C: 3422, liquidus_C: 3422, melting_point_C: 3422, boiling_point_C: 5555,
  forging_min_C: 1200, forging_max_C: 1600, annealing_C: 1100, recrystallization_C: 1350, hardening_quench: 'none', austenitize_C: null, curie_C: null,
  oxidation_note: 'Oxidizes from ~400 C; above ~800 C WO3 sublimates as yellow smoke.',
  thermal_conductivity_W_mK: 173, specific_heat_J_kgK: 132, latent_heat_fusion_kJ_kg: 285, thermal_expansion_per_K: 4.5e-6,
  youngs_modulus_GPa: 411, shear_modulus_GPa: 161, poisson: 0.28,
  yield_strength_MPa: { annealed: 750, cold_worked: 1500 }, uts_MPa: { annealed: 980, cold_worked: 1800 }, elongation_pct: { annealed: 2, cold_worked: 1 },
  hardness: { HB_annealed: 300, HV_annealed: 340 },
  fracture_toughness_MPa_sqrtm: 8, ductile_brittle: 'brittle', dbtt_C: 300,
  work_hardening_n: 0.10, emissivity: { polished: 0.04, oxidized: 0.60, hot_2000C: 0.30 },
  pbr: { baseColor_linear: [0.504, 0.498, 0.478], roughness_polished: 0.05, roughness_raw: 0.4, roughness_cast: null, anisotropy_brushed: 0.7 },
  oxide: { name: 'WO3 (canary yellow), WO2 (brown), blue oxide W18O49', colors: [['yellow WO3 smoke/powder', '#E9D44A'], ['blue oxide', '#3A4E8C'], ['brown', '#6E5A3A'], ['grey sintered', '#7E8084']], forms_at_C: { tarnish: 400, yellow_smoke: 800 } },
  temper_colors: null,
  spark: { produces_sparks: true, color_hex: '#B8401E', carrier_length_rel: 0.15, bursts_per_line: 0, burst_branches: 0, volume_rel: 0.15, description: 'Very short, sparse dull-red streaks that die almost instantly (W in tool steel gives dull red "fox tail" tips).' },
  acoustic: { speed_of_sound_m_s: 5220, damping_loss_factor: 0.0002, ring_character: 'Dense, piercing short ping; feels impossibly heavy for its size.' },
  molten: { pour_temp_C: 3500, viscosity_mPa_s: 7.0, surface_tension_N_m: 2.5, shrinkage_pct: null, shrinkage_volumetric_solidification_pct: null, color_note: 'Arc/plasma melting only; blinding white. Normally made by powder metallurgy (sintered), never poured.' },
  welding: { forge_weld_C: null, flux: null, processes: ['electron beam (vacuum)', 'diffusion bonding', 'brazing'], preheat_C: 400, notes: 'Welds are brittle; TIG electrodes are made of it rather than welded.' },
  flame_test_color: { color_hex: null, note: 'No flame colour.' }, price_usd_per_kg: 60,
  lore: 'Heart of the star-furnace: melts hotter than any other metal and laughs at the hammer until white-hot.',
  game: { tier: 5, rarity: 'rare' }
});

M('lead', {
  name: 'Lead (pure)', category: 'low_melt', composition: 'Pb >= 99.9',
  magnetic: false, cold_workable: true, working_mode: 'cold (self-anneals at room temperature)',
  density_kg_m3: 11340, solidus_C: 327.5, liquidus_C: 327.5, melting_point_C: 327.5, boiling_point_C: 1749,
  forging_min_C: 20, forging_max_C: 250, annealing_C: null, anneal_note: 'Recrystallizes at room temperature - never needs annealing.', hardening_quench: 'none', austenitize_C: null, curie_C: null,
  thermal_conductivity_W_mK: 35.3, specific_heat_J_kgK: 129, latent_heat_fusion_kJ_kg: 23.0, thermal_expansion_per_K: 28.9e-6,
  youngs_modulus_GPa: 16, shear_modulus_GPa: 5.6, poisson: 0.44,
  yield_strength_MPa: { annealed: 8 }, uts_MPa: { annealed: 17 }, elongation_pct: { annealed: 50 },
  hardness: { HB_annealed: 5 },
  fracture_toughness_MPa_sqrtm: 15, ductile_brittle: 'ductile', dbtt_C: null, creep_note: 'Creeps under its own weight at room temperature.',
  work_hardening_n: 0.05, emissivity: { polished: 0.06, oxidized: 0.43 },
  pbr: { baseColor_linear: [0.632, 0.626, 0.641], roughness_polished: 0.15, roughness_raw: 0.55, roughness_cast: 0.5, anisotropy_brushed: 0.5 },
  oxide: { name: 'PbO / basic lead carbonate (dull grey, white); litharge on melt', colors: [['fresh cut blue-silver', '#B8BCC6'], ['dull grey tarnish', '#6E7176'], ['white carbonate bloom', '#E6E6E0'], ['litharge yellow-orange dross', '#E0A23A'], ['iridescent melt film', '#8A6AB0']], forms_at_C: { tarnish: 20, iridescent_film: 330, litharge: 500 } },
  temper_colors: [[330, 'gold film', '#D9B04A'], [360, 'purple film', '#7A4A86'], [380, 'blue film', '#3F6FC8'], [420, 'dull grey', '#7E8084']],
  spark: { produces_sparks: false, color_hex: null, carrier_length_rel: 0, bursts_per_line: 0, burst_branches: 0, volume_rel: 0, description: 'No sparks; gums the wheel.' },
  acoustic: { speed_of_sound_m_s: 2160, damping_loss_factor: 0.03, ring_character: 'Dead thud - no ring at all (the canonical anti-bell).' },
  molten: { pour_temp_C: 380, viscosity_mPa_s: 2.65, surface_tension_N_m: 0.47, shrinkage_pct: 1.1, shrinkage_volumetric_solidification_pct: 3.5, color_note: 'Mirror-bright silver that instantly skins with rainbow oxide; no glow.' },
  welding: { forge_weld_C: null, flux: 'tallow / rosin', processes: ['lead burning (oxy-hydrogen)', 'soldering', 'wiping'], preheat_C: 0, notes: 'Toxic fumes above ~500 C.' },
  flame_test_color: { color_hex: '#A9C6FF', note: 'Pale blue / blue-white.' }, price_usd_per_kg: 2.1,
  lore: 'Heavy, sullen and toxic; molds to a thumbprint and never sings.',
  game: { tier: 1, rarity: 'common', hazard: 'toxic' }
});

M('tin', {
  name: 'Tin (white beta-tin)', category: 'low_melt', composition: 'Sn >= 99.85',
  magnetic: false, cold_workable: true, working_mode: 'cold (self-annealing)',
  density_kg_m3: 7287, solidus_C: 231.9, liquidus_C: 231.9, melting_point_C: 231.9, boiling_point_C: 2602,
  forging_min_C: 20, forging_max_C: 180, annealing_C: null, hardening_quench: 'none', austenitize_C: null, curie_C: null,
  tin_pest_below_C: 13.2, tin_pest_note: 'Below 13 C, white tin slowly crumbles to grey alpha-tin powder ("tin pest").',
  thermal_conductivity_W_mK: 66.8, specific_heat_J_kgK: 228, latent_heat_fusion_kJ_kg: 59.2, thermal_expansion_per_K: 22.0e-6,
  youngs_modulus_GPa: 50, shear_modulus_GPa: 18, poisson: 0.36,
  yield_strength_MPa: { annealed: 11 }, uts_MPa: { annealed: 15 }, elongation_pct: { annealed: 45 },
  hardness: { HB_annealed: 5 },
  fracture_toughness_MPa_sqrtm: 15, ductile_brittle: 'ductile', dbtt_C: null,
  work_hardening_n: 0.08, emissivity: { polished: 0.05, oxidized: 0.10 },
  pbr: { baseColor_linear: [0.80, 0.81, 0.82], roughness_polished: 0.06, roughness_raw: 0.35, roughness_cast: 0.3, anisotropy_brushed: 0.6 },
  oxide: { name: 'SnO2 (white/grey); melt film colours', colors: [['bright silver-white', '#DCDDE0'], ['dull grey', '#9EA0A3'], ['straw film on melt', '#D8C47A'], ['blue film on melt', '#5A72B0'], ['grey pest powder', '#7A7C80']], forms_at_C: { straw: 250, blue: 300 } },
  temper_colors: null,
  spark: { produces_sparks: false, color_hex: null, carrier_length_rel: 0, bursts_per_line: 0, burst_branches: 0, volume_rel: 0, description: 'No sparks.' },
  acoustic: { speed_of_sound_m_s: 3320, damping_loss_factor: 0.004, ring_character: 'Soft tock; a bent bar emits "tin cry" - a crackling squeak from twinning.' },
  molten: { pour_temp_C: 280, viscosity_mPa_s: 1.85, surface_tension_N_m: 0.55, shrinkage_pct: 0.8, shrinkage_volumetric_solidification_pct: 2.8, color_note: 'Mirror silver, very fluid, shimmering gold/blue oxide films.' },
  welding: { forge_weld_C: null, flux: 'rosin / zinc chloride', processes: ['soldering', 'fusing'], preheat_C: 0, notes: 'The base of most solders.' },
  flame_test_color: { color_hex: '#CFE3FF', note: 'Faint bluish-white.' }, price_usd_per_kg: 35,
  lore: 'Bright and shy: cries when you bend it and crumbles if left in the cold.',
  game: { tier: 1, rarity: 'uncommon' }
});

M('zinc', {
  name: 'Zinc (pure, rolled)', category: 'low_melt', composition: 'Zn >= 99.9',
  magnetic: false, cold_workable: false, working_mode: 'warm only: malleable 100-150 C, brittle cold and again above ~210 C',
  density_kg_m3: 7140, solidus_C: 419.5, liquidus_C: 419.5, melting_point_C: 419.5, boiling_point_C: 907,
  forging_min_C: 100, forging_max_C: 150, annealing_C: 100, hardening_quench: 'none', austenitize_C: null, curie_C: null,
  thermal_conductivity_W_mK: 116, specific_heat_J_kgK: 388, latent_heat_fusion_kJ_kg: 112, thermal_expansion_per_K: 30.2e-6,
  youngs_modulus_GPa: 108, shear_modulus_GPa: 43, poisson: 0.25,
  yield_strength_MPa: { cast: 30, rolled: 100 }, uts_MPa: { cast: 37, rolled: 150 }, elongation_pct: { cast: 0.3, rolled: 40 },
  hardness: { HB_cast: 30, HB_rolled: 45 },
  fracture_toughness_MPa_sqrtm: 10, ductile_brittle: 'brittle_cold_ductile_warm', dbtt_C: 80,
  work_hardening_n: 0.20, emissivity: { polished: 0.05, oxidized: 0.25 },
  pbr: { baseColor_linear: [0.664, 0.824, 0.850], roughness_polished: 0.08, roughness_raw: 0.4, roughness_cast: 0.5, anisotropy_brushed: 0.6, spangle_note: 'Galvanized spangle: crystalline flower pattern, per-grain roughness variation.' },
  oxide: { name: 'ZnO / zinc carbonate (white "white rust")', colors: [['bright blue-white', '#C6D9DE'], ['dull grey patina', '#8E9599'], ['white rust', '#ECEDEA'], ['philosopher\'s wool (ZnO smoke)', '#FAFAF5']], forms_at_C: { patina: 20, burning_fume: 907 } },
  temper_colors: null,
  spark: { produces_sparks: false, color_hex: null, carrier_length_rel: 0, bursts_per_line: 0, burst_branches: 0, volume_rel: 0, description: 'No sparks.' },
  acoustic: { speed_of_sound_m_s: 4210, damping_loss_factor: 0.004, ring_character: 'Dull clink.' },
  molten: { pour_temp_C: 460, viscosity_mPa_s: 3.85, surface_tension_N_m: 0.78, shrinkage_pct: 1.2, shrinkage_volumetric_solidification_pct: 3.7, color_note: 'Silver-blue; overheated melt ignites with blue-green flame and white smoke (fume fever).' },
  welding: { forge_weld_C: null, flux: 'zinc chloride', processes: ['soldering', 'oxy (zinc rod)'], preheat_C: 0, notes: 'Galvanized steel welding releases toxic zinc fume.' },
  flame_test_color: { color_hex: '#8FD9C8', note: 'Bluish-green / blue-white.' }, price_usd_per_kg: 3,
  lore: 'Sacrificial guardian of steel; only workable in a narrow warm window.',
  game: { tier: 1, rarity: 'common', hazard: 'fume' }
});

M('nickel', {
  name: 'Nickel (Nickel 200, 99.6%)', category: 'nickel_alloy', composition: 'Ni >= 99.0',
  magnetic: true, cold_workable: true, working_mode: 'hot or cold',
  density_kg_m3: 8890, solidus_C: 1435, liquidus_C: 1446, melting_point_C: 1446, boiling_point_C: 2913,
  forging_min_C: 650, forging_max_C: 1230, annealing_C: 815, hardening_quench: 'none', austenitize_C: null, curie_C: 358,
  sulfur_warning: 'Sulfur from coal/coke forge embrittles nickel at heat - use clean gas/oil fire.',
  thermal_conductivity_W_mK: 70.2, specific_heat_J_kgK: 456, latent_heat_fusion_kJ_kg: 298, thermal_expansion_per_K: 13.3e-6,
  youngs_modulus_GPa: 204, shear_modulus_GPa: 76, poisson: 0.31,
  yield_strength_MPa: { annealed: 148, cold_worked: 600 }, uts_MPa: { annealed: 462, cold_worked: 700 }, elongation_pct: { annealed: 47, cold_worked: 10 },
  hardness: { HB_annealed: 105, HB_cold_worked: 200 },
  fracture_toughness_MPa_sqrtm: 150, ductile_brittle: 'ductile', dbtt_C: null,
  work_hardening_n: 0.38, emissivity: { polished: 0.07, oxidized: 0.85 },
  pbr: { baseColor_linear: [0.660, 0.609, 0.526], roughness_polished: 0.05, roughness_raw: 0.35, roughness_cast: 0.6, anisotropy_brushed: 0.8 },
  oxide: { name: 'NiO (green as powder, grey-black scale)', colors: [['warm silver', '#D6D0C4'], ['straw tint', '#D6C08A'], ['blue tint', '#6A7EB0'], ['grey-black scale', '#3A3C3E'], ['green NiO', '#5E8A5A']], forms_at_C: { straw: 350, blue: 500, scale: 800 } },
  temper_colors: [[350, 'straw', '#D6C08A'], [450, 'brown', '#9A7048'], [500, 'blue', '#6A7EB0'], [600, 'grey', '#6E7072']],
  spark: { produces_sparks: true, color_hex: '#E07038', carrier_length_rel: 0.2, bursts_per_line: 0, burst_branches: 0, volume_rel: 0.15, description: 'Very short orange-red streaks, few in number, no bursts.' },
  acoustic: { speed_of_sound_m_s: 5630, damping_loss_factor: 0.002, ring_character: 'Bright ring, slightly duller than steel (magnetic damping).' },
  molten: { pour_temp_C: 1560, viscosity_mPa_s: 4.9, surface_tension_N_m: 1.78, shrinkage_pct: 2.0, shrinkage_volumetric_solidification_pct: 4.5, color_note: 'Brilliant white.' },
  welding: { forge_weld_C: [1150, 1250], flux: 'borax', processes: ['TIG', 'MIG', 'stick', 'forge'], preheat_C: 0, notes: 'Keep scrupulously clean (S, Pb, P cause cracking).' },
  flame_test_color: { color_hex: null, note: 'No characteristic colour.' }, price_usd_per_kg: 16,
  lore: 'Magnetic, warm-silver and corrosion-proof: the bright layers in damascus and the heart of meteorites.',
  game: { tier: 3, rarity: 'uncommon' }
});

// ===================== COMPOSITES / SPECIAL =====================
M('damascus_1095_15n20', {
  name: 'Pattern-Welded Damascus (1095 + 15N20)', category: 'ferrous_composite', composition: 'Alternating layers: 1095 (Fe-0.95C) and 15N20 (Fe-0.75C-2Ni)',
  magnetic: true, cold_workable: false, working_mode: 'hot only; forge-weld then draw/fold/twist',
  composite: {
    components: [{ id: 'high_carbon_1095', fraction: 0.5, etch_hex: '#2E2F33', etch_label: 'dark grey/black' }, { id: '15N20 (inline)', fraction: 0.5, etch_hex: '#C9CDD2', etch_label: 'bright silver (Ni resists etch)', props: { C_pct: 0.75, Ni_pct: 2.0, austenitize_C: 800, HRC_hardened: 63 } }],
    starting_layers: 7, typical_final_layers: [100, 300, 500], layers_after_folds: 'L_n = L_0 * 2^n (folding) or L_0 * k^n (stack-cut-restack k pieces)',
    patterns: ['random', 'ladder', 'raindrop', 'twist', 'feather', 'W\'s', 'mosaic', 'ladder-twist'],
    etch: { reagent: 'ferric chloride 1:3 then instant coffee for depth', time_min: [10, 30] },
    rule_of_mixtures_note: 'Elastic and thermal properties ~ average of components; toughness slightly above monolithic 1095 due to crack deflection at layer boundaries.'
  },
  density_kg_m3: 7850, solidus_C: 1400, liquidus_C: 1475, melting_point_C: 1475, boiling_point_C: 2862,
  forging_min_C: 815, forging_max_C: 1150, annealing_C: 760, hardening_quench: 'oil', austenitize_C: 805, normalize_C: 860,
  critical_temps_C: { A1: 727, A2_curie: 765 }, curie_C: 765,
  thermal_conductivity_W_mK: 42, specific_heat_J_kgK: 470, latent_heat_fusion_kJ_kg: 265, thermal_expansion_per_K: 11.3e-6,
  youngs_modulus_GPa: 205, shear_modulus_GPa: 80, poisson: 0.29,
  yield_strength_MPa: { annealed: 470, hardened: 1800 }, uts_MPa: { annealed: 680, hardened: 2050 }, elongation_pct: { annealed: 12, hardened: 1.5 },
  hardness: { HB_annealed: 195, HRC_as_quenched: 65, HRC_tempered_200C: 60 },
  fracture_toughness_MPa_sqrtm: { annealed: 50, hardened: 25 }, ductile_brittle: 'ductile_annealed_brittle_hardened', dbtt_C: 30,
  work_hardening_n: 0.13, emissivity: { polished: 0.07, oxidized: 0.80, hot_scale: 0.88 },
  pbr: { baseColor_linear: [0.565, 0.565, 0.572], roughness_polished: 0.04, roughness_raw: 0.6, roughness_cast: null, anisotropy_brushed: 0.85, etched_layer_A_linear: [0.03, 0.03, 0.035], etched_layer_B_linear: [0.58, 0.6, 0.63], etched_roughness_A: 0.55, etched_roughness_B: 0.15 },
  oxide: FE_OXIDE, temper_colors: steelTemper,
  failure_modes: ['cold shut / delamination if weld not set at welding heat', 'inclusions from scale trapped between layers', 'grain growth if soaked above 1150 C'],
  spark: { produces_sparks: true, color_hex: '#FFEDA8', carrier_length_rel: 0.55, bursts_per_line: 3.5, burst_branches: 9, volume_rel: 0.95, description: 'Like 1095 - short, bushy, bright - with a few slightly shorter, smoother lines from the nickel-bearing layers.' },
  acoustic: { speed_of_sound_m_s: 5880, damping_loss_factor: 0.00035, ring_character: 'Hardened blade rings bright; a delaminated weld buzzes or sounds cracked (great diagnostic).' },
  molten: { pour_temp_C: null, viscosity_mPa_s: 6.2, surface_tension_N_m: 1.7, shrinkage_pct: null, shrinkage_volumetric_solidification_pct: 4.0, color_note: 'Melting destroys the pattern - it becomes a homogeneous ~0.85C-1Ni steel.' },
  welding: { forge_weld_C: [1150, 1260], flux: 'anhydrous borax (or flux-free in sealed canister / kerosene method)', processes: ['forge', 'hydraulic press', 'power hammer'], preheat_C: 0, notes: 'Tack/MIG the stack ends, soak to lemon-yellow, set welds with light fast blows.' },
  flame_test_color: FE_FLAME, price_usd_per_kg: 60,
  lore: 'Two steels hammered into one, revealing rivers and ladders of silver and shadow under acid.',
  game: { tier: 4, rarity: 'rare' }
});

M('meteoric_iron', {
  name: 'Meteoric Iron (Fe-Ni octahedrite, e.g. Gibeon/Muonionalusta type)', category: 'ferrous_exotic', composition: 'Fe ~90, Ni 7-10, Co 0.5, traces P, S (troilite FeS, schreibersite (Fe,Ni)3P inclusions), C < 0.05',
  fantasy_note: 'Real material; game-tuned "plausible" values. Natural meteorites vary widely.',
  magnetic: true, cold_workable: false, working_mode: 'hot, gentle (sulfide/phosphide inclusions make it crumbly if overheated)',
  density_kg_m3: 7900, solidus_C: 1450, liquidus_C: 1500, melting_point_C: 1500, boiling_point_C: 2860,
  forging_min_C: 850, forging_max_C: 1050, annealing_C: 700, hardening_quench: 'none', hardening_note: 'Too little carbon; carburize or pattern-weld with high-carbon steel to harden. Ni raises hardenability when combined.',
  austenitize_C: 820, critical_temps_C: { A2_curie: 740, kamacite_to_taenite_start: 600 }, curie_C: 740,
  thermal_conductivity_W_mK: 35, specific_heat_J_kgK: 460, latent_heat_fusion_kJ_kg: 260, thermal_expansion_per_K: 11.5e-6,
  youngs_modulus_GPa: 195, shear_modulus_GPa: 76, poisson: 0.29,
  yield_strength_MPa: { annealed: 250 }, uts_MPa: { annealed: 400 }, elongation_pct: { annealed: 15 },
  hardness: { HB_annealed: 160 },
  fracture_toughness_MPa_sqrtm: 40, ductile_brittle: 'ductile_warm_brittle_cold', dbtt_C: -40,
  work_hardening_n: 0.20, emissivity: { polished: 0.10, oxidized: 0.82, hot_scale: 0.88 },
  pbr: { baseColor_linear: [0.60, 0.58, 0.55], roughness_polished: 0.05, roughness_raw: 0.7, roughness_cast: null, anisotropy_brushed: 0.7, etched_kamacite_linear: [0.25, 0.25, 0.27], etched_taenite_linear: [0.65, 0.64, 0.6], fusion_crust_linear: [0.03, 0.025, 0.02] },
  etch: { reagent: 'nital (2-5% HNO3 in alcohol)', pattern: 'Widmanstatten (octahedral kamacite plates in taenite, plessite fields), Neumann lines', colors: [['kamacite bands', '#7E8188'], ['taenite lamellae', '#D2D4D8'], ['plessite fields', '#5A5D64'], ['troilite nodule (bronze)', '#B08A4A']], pattern_survives_below_C: 700, pattern_note: 'Prolonged heating above ~700-800 C homogenizes the pattern; forge cool and fast to keep it.' },
  oxide: { name: 'Fe oxides + lawrencite (FeCl2) weeping; fusion crust', colors: [['black fusion crust', '#1C1A18'], ['desert-varnish brown', '#5A3A22'], ['weeping orange rust', '#C2541E'], ['steel temper film', '#D9B45A']], forms_at_C: { temper_film: 190, scale: 570 } },
  temper_colors: steelTemper,
  spark: { produces_sparks: true, color_hex: '#F4B860', carrier_length_rel: 0.6, bursts_per_line: 0.3, burst_branches: 2, volume_rel: 0.4, description: 'Medium-length orange-straw lines, smoother and shorter than wrought iron (nickel), rare small forks.' },
  acoustic: { speed_of_sound_m_s: 5800, damping_loss_factor: 0.001, ring_character: 'Clear, slightly darker ring than steel; inclusion-rich pieces sound cracked.' },
  molten: { pour_temp_C: 1580, viscosity_mPa_s: 6.0, surface_tension_N_m: 1.8, shrinkage_pct: 2.0, shrinkage_volumetric_solidification_pct: 3.4, color_note: 'Brilliant white; melting destroys the Widmanstatten pattern forever.' },
  welding: { forge_weld_C: [1150, 1250], flux: 'borax', processes: ['forge'], preheat_C: 0, notes: 'Often pattern-welded with high-carbon steel to make a hardenable "meteorite damascus".' },
  flame_test_color: FE_FLAME, price_usd_per_kg: 2000,
  lore: 'Sky-iron from the asteroid belt, cooled one degree per million years - its crystal lattice is a star map. Ancient smiths (e.g. Tutankhamun\'s dagger, ~10% Ni) hammered it before smelting existed.',
  game: { tier: 5, rarity: 'legendary' }
});

// ---------- assemble ----------
const doc = {
  _meta: {
    schema_version: '1.0.0',
    generated: '2026-12-17',
    units: 'SI unless the key says otherwise: temperatures in deg C, density kg/m3, conductivity W/(m K), specific heat J/(kg K), latent heat kJ/kg, expansion 1/K (linear), moduli GPa, strengths MPa, K_IC MPa*sqrt(m), speeds m/s, viscosity mPa*s, surface tension N/m, price USD/kg.',
    conventions: {
      melting_point_C: 'Liquidus (fully molten). solidus_C/liquidus_C give the mushy range for alloys.',
      forging_min_C_forging_max_C: 'Range where the material can be plastically shaped without cracking or burning. 20 means cold-workable from room temperature; null means not forgeable (cast-only). hot_forging_C gives the industrial hot-working window where it differs.',
      strengths: 'Objects keyed by condition: annealed, normalized, cold_worked, hardened (quenched + low temper unless noted), cast, quenched.',
      pbr_baseColor_linear: 'Metallic workflow F0 at normal incidence, linear RGB (not sRGB). baseColor_srgb_hex is derived. Set metalness 1 for bare metal; oxide/scale layers are dielectric (metalness 0).',
      spark: 'carrier_length_rel, volume_rel in 0..1 relative to the longest/densest streams (wrought iron length, 1095 volume). bursts_per_line = mean carbon bursts per carrier; burst_branches = mean rays per burst.',
      acoustic: 'speed_of_sound = bulk longitudinal. derived.bar_wave_speed_m_s = sqrt(E/rho) for thin-bar modal synthesis. damping_loss_factor eta: modal decay time T60 ~ 2.2/(f*eta) seconds.',
      derived: 'Computed by generator: thermal_diffusivity = k/(rho cp) for the heat solver; bar_wave_speed = sqrt(E/rho).',
      accuracy: 'Room-temperature handbook-typical values; real data vary +/-10-30% with grade, processing and temperature. Values flagged as estimates in research/05-materials.md.'
    },
    temperature_dependence_hints: {
      steel_flow_stress_vs_T: [[20, 1.0], [400, 0.8], [600, 0.45], [800, 0.22], [900, 0.16], [1000, 0.11], [1100, 0.075], [1200, 0.05], [1300, 0.035]],
      steel_youngs_modulus_vs_T: [[20, 1.0], [200, 0.95], [400, 0.87], [600, 0.75], [800, 0.6], [1000, 0.45]],
      steel_specific_heat_vs_T_J_kgK: [[20, 470], [300, 540], [600, 760], [727, 1000], [770, 1400], [800, 900], [900, 650], [1200, 660]],
      steel_thermal_conductivity_vs_T_W_mK: [[20, 50], [300, 44], [600, 35], [800, 26], [1000, 28], [1200, 30]],
      note: 'Multiply room-temperature values by these factors (or use the tables directly) for the forge simulation. The cp spike near 727-770 C is the decalescence/recalescence "shadow" smiths see during hardening.'
    }
  },
  blackbody_reference: {
    note: 'Perceived incandescent colour as a smith sees it in a dim forge (perceived_hex), plus normalized physical chromaticity (chromaticity_hex, Helland approximation) and relative photopic luminance (1000 C = 1) for HDR emissive intensity. In bright daylight subtract ~100 C from the perceived-colour judgement (colours look cooler).',
    entries: blackbody
  },
  temper_color_chart: {
    note: 'Plain carbon steel, bright-ground surface, oxide film after a few minutes at temperature. Longer soaks give the same colour at ~20-30 C lower. Alloy/stainless steels shift higher.',
    entries: temperColorChart
  },
  materials
};

fs.writeFileSync(out, JSON.stringify(doc, null, 2));
console.log('wrote', out, Object.keys(materials).length, 'materials');
