# 03 — Melting, Casting, Molding & Molten-Metal Simulation/Rendering

Domain brief for the Forgeworks browser metalworking game (Three.js r17x, WebGL2 baseline, optional WebGPU, plain ES modules).

**Sources and confidence.** Web search worked. Direct page fetches were mostly blocked (tympanus.net did not resolve). The material properties are standard handbook values (ASM, Assael et al. reference correlations, Iida & Guthrie, *The Physical Properties of Liquid Metals*) and should be accurate to about ±15%, which is enough for gameplay. The performance figures for WebGPU MLS-MPM come from search results about matsuoka_601's demo: 100k particles on an iGPU, 300k on a mid-range GPU, and 500k on an RTX 3060 Laptop. The blackbody table in §4.2 was computed here in a script (Planck × CIE 1931, Wyman–Sloan–Shirley fit), so it is verified rather than quoted.

---

## 1. The foundry process (what the player does, in order)

### 1.1 Furnaces
| Furnace | Fuel/Energy | Reach | Gameplay character |
|---|---|---|---|
| Charcoal/coke forge-pot | Charcoal + blower | ~1100–1250 °C | Tier 0. Al, Zn, Pb, Sn, borderline bronze. Bellows minigame. |
| Propane / waste-oil burner furnace | Venturi or blown burner, refractory-lined drum (kaowool + castable) | 1200–1400 °C (propane); oil ~1500 | Melts 2–5 kg of Al in 20–40 min. Throttle sets the burner roar pitch. Reducing flame (more fuel, orange flame at the vent) cuts dross; oxidizing flame (blue, louder) melts faster but makes more dross. |
| Electric resistance kiln/pot | Nichrome/Kanthal coils | ≤1100 °C | Precise, quiet. Good for pewter, lead, zinc, and gold/silver jewelry burnout. |
| Coreless induction | 1–10 kHz for kg scale, 30–300 kHz for small | >1700 °C | Visible electromagnetic stirring (a dome on the melt with a circulating surface). Skin depth δ = 503·√(ρ_e/(μ_r f)) m. Hum and whine audio. Needed for steel. |
| Cupola | Coke + iron charge + limestone flux, air via tuyeres | ~1500 °C tap | Coke:iron ≈ 1:8–1:12 by mass. Continuous melt; tap hole at the bottom, slag hole above it; flame and sparks from the stack. The cast-iron "event" set-piece. |
| Electric arc (EAF) | Graphite electrodes | 1650+ °C | End-game steel. Extreme light, flicker, roar. |

### 1.2 Crucibles and tools
- **Clay-graphite** (e.g. Salamander): cheap and tolerant. Must be **tempered** (slowly heated to drive out moisture) before first use.
- **Silicon carbide (SiC)**: about 1.5–2× faster heat transfer, better thermal-shock resistance, longer life.
- **Steel crucible**: fine for Al, Zn, Pb and Sn, but Al dissolves iron (Fe pickup ruins alloy quality, a slow stat decay) and zinc attacks steel.
- **Fused silica / alumina / zirconia**: small precious-metal crucibles, and steel.
- Crucible state for gameplay: `{ material, capacity_L, wallThickness, thermalMass, cracks (0–1), moisture (0–1), fluxGlazeBuildup }`. Cracks grow on thermal shock. Shock happens when |dT_surface/dt| exceeds a threshold (cold tongs or water on a hot crucible). Over 0.8 crack → leak/failure event.
- **Tools**: lifting tongs, a pouring shank (two-person ring shank or bail), a skimmer (perforated spoon), a stirring rod (graphite or steel), a thermocouple/pyrometer, a degassing lance, ingot molds, flasks (cope/drag), riddle (sieve), rammer, strike-off bar, sprue pins, vent wire. **All steel tools must be preheated** (see 1.6).

### 1.3 Fluxing, degassing, skimming
- **Aluminum**:
  - Cover flux (NaCl–KCl ~50/50 plus fluorides) reduces oxidation.
  - Drossing flux makes the dross dry and powdery so metal separates from it.
  - Hydrogen is the big enemy. Its solubility drops about 20× at freezing (≈0.69 → 0.036 mL H₂/100 g at 660 °C), which causes gas porosity. Fix it by purging with argon/N₂ through a lance (bubbles rising, 3–10 min) or with degassing tablets. Humid air, wet scrap and oily scrap raise H.
- **Copper alloys**: charcoal or borax-glass cover. Deoxidize with phosphor-copper (~0.02–0.05% P) just before pouring. Brass loses zinc at high temperature ("zinc flare": white ZnO smoke and a blue-green flame above ~1000 °C); add 1–2% extra Zn to compensate.
- **Gold/silver**: a pinch of borax forms a glassy flux layer that collects oxides; it shows as a translucent amber/green glass film.
- **Iron**: limestone in the cupola forms fluid slag, which is skimmed or flows from the slag hole. A slag dam or tea-pot ladle keeps it out of the pour.
- **Skimming dross**: just before pouring, skim gray crusty oxide (Al), dark scale (Cu alloys) or slag (Fe) from the surface with a preheated skimmer. This reveals a **mirror surface**, which is a core satisfaction beat (§5).

### 1.4 Pouring temperatures and key data per metal

Values are at or near melting, ±10–20%. The kinematic viscosity of liquid metals is lower than water's (Al ν≈5.5×10⁻⁷ m²/s, water 1.0×10⁻⁶). **They flow like water but bead like mercury**, because surface tension is 6–26× water's.

| Metal | Solidus/Liquidus °C | Pour °C | ρ_liq g/cm³ | μ mPa·s | σ N/m | L_f kJ/kg | c_liq J/kg·K | Solidification shrink % (vol) | Pattern shrink % (lin) | ε clean liquid | ε oxide/slag |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Al (pure) | 660 | 700–760 | 2.38 | 1.3 | 0.87 | 397 | 1180 | 6.6 | 1.3 | 0.07–0.1 | 0.3–0.5 |
| A356 Al-Si7Mg | 555/615 | 700–740 | 2.40 | 1.4 | 0.85 | 430 | 1180 | 3.5–4.5 | 1.3 | 0.1 | 0.4 |
| Copper | 1085 | 1150–1250 | 8.0 | 4.0 | 1.30 | 209 | 495 | 4.9 | 2.0 | 0.15 | 0.8 |
| Tin bronze Cu-10Sn | ~850/1000 | 1100–1200 | 7.9 | ~4.5 | ~1.1 | ~190 | 480 | 5.5–6 (wide range → porosity) | 1.5 | 0.2 | 0.8 |
| Yellow brass Cu-35Zn | 900/930 | 1000–1100 | 7.6 | ~3.5 | ~0.9 | ~170 | 450 | 4.5–6 | 1.5 | 0.2 | 0.6 (ZnO white) |
| Gray cast iron 3.4C | 1150/1200 | 1370–1450 | 6.9 | 5–6 | 1.2–1.6 | ~230 | 830 | **≈0** (graphite expansion offsets) | 1.0 | 0.35 | 0.9 |
| Carbon steel 0.3C | 1480/1515 | 1580–1650 | 7.0 | 5.5–6 | 1.8 | 260 | 820 | 3–4 | 2.0 | 0.35 | 0.9 |
| Gold 24k | 1064 | 1100–1150 | 17.3 | 5.0 | 1.15 | 64 | 150 | 5.5 | 1.3 | 0.1 | — (borax glass) |
| Silver fine / sterling | 962 / 802–893 | 1050–1100 / 980–1050 | 9.3 | 3.9 | 0.93 | 105 | 310 | 5.0 | 1.5 | 0.05 | 0.5 (firescale) |
| Lead | 327.5 | 370–430 | 10.66 | 2.65 | 0.46 | 23 | 145 | 3.3 | 2.6 | 0.1 | 0.6 (iridescent) |
| Zinc | 419.5 | 450–480 | 6.57 | 3.85 | 0.78 | 112 | 480 | 4.7 | 2.6 | 0.1 | 0.5 |
| Tin / pewter 92Sn-6Sb-2Cu | 232 / 245–295 | 280–320 | 7.0 | 1.85 | 0.56 | 59 | 240 | 2.5 | 2.0 | 0.07 | 0.4 |
| (ref) Mercury, 20 °C | — | — | 13.5 | 1.55 | 0.49 | — | — | — | — | — | — |
| (ref) Water, 20 °C | — | — | 1.0 | 1.0 | 0.072 | 334 | 4186 | — | — | — | — |

Derived quantities that matter for gameplay:
- **Capillary length** l_c = √(σ/ρg): Al 6.1 mm, Fe 5.2 mm, Cu 4.1 mm, Pb 2.1 mm, Au 2.6 mm, water 2.7 mm.
- **Spilled-metal puddle thickness** on a non-wetting surface (contact angle θ ≈ 130–150° on sand, ceramic or oxidized steel) is h ≈ 2·l_c·sin(θ/2): **Al puddles are about 11 mm thick with rounded edges**, lead about 4 mm. Use this to clamp puddle heightfields.
- **Weber number** for a 10 mm stream at 2 m/s: Al ≈ 110, water ≈ 555. **Metal splashes about 5× less than water.** It tends to bead and roll as balls ("shot"), which is what makes it look "heavy".

### 1.5 Molds
| Mold | Material | Detail | Reusable | Visual and audio signature |
|---|---|---|---|---|
| **Green sand** | Silica sand 85–90%, bentonite 7–10%, water 2–4%, sea coal 2–5% (iron) | ~0.5 mm | Sand recycled, mold destroyed | Ram, strike off, rap the pattern, lift. Smoke and flames at vents and parting line during pour. Sand around the casting turns black. |
| Oil-bonded sand (Petrobond) | Sand + oil + organoclay | finer | Recycled | No steam risk, but **smoky** (oil burn-off). |
| Resin / no-bake / CO₂-sodium silicate | Sand + binder | ~0.3 mm | No | Hard; needs a hammer to break. |
| **Lost wax / investment** | Wax pattern → sprue tree → gypsum (≤1100 °C metals: Au, Ag, Al, bronze-ish) or ceramic shell (colloidal silica + zircon/fused-silica stucco, 6–9 dips) | ~0.05 mm | No | Burnout cycle ramps to 730 °C (gypsum) or ~1000 °C (shell). **Flask preheat** ~500–650 °C for Au/Ag; shell ~1000 °C for bronze and steel. Quenching the flask (gypsum) makes the investment explode into slurry with violent bubbling. |
| **Lost foam** | EPS foam pattern, refractory coat, unbonded sand vibrated | ~0.5 mm | No | Metal vaporizes the foam: flames, black smoke, hiss. |
| **Permanent mold** | Steel / cast iron, die coat (soot, ceramic wash) | ~0.2 mm | Yes | Preheat to 200–400 °C for Al. Fast cooling gives fine grain. |
| Graphite mold | Graphite | fine | Yes | Jewelry and ingots; non-wetting, so gold bars come out with clean edges. |
| **Ingot mold** | Cast iron / steel / graphite, open-face | — | Yes | The visible pour, the dendritic top surface, the pop-out. |
| Cuttlefish bone / tufa / delft clay | Natural | ~0.1 mm | No | Charming early jewelry tier. Cuttlebone leaves its growth-ring texture on the casting. |

### 1.6 Gating, risers, vents (as rules and formulas)
- **Sprue**: tapered (narrow at the bottom). This follows continuity plus Bernoulli: A_bottom/A_top = √(h_top/h_bottom), where h is measured from the basin surface. A straight sprue aspirates air, causing oxide and gas defects.
- **Sprue well** at the base absorbs the impact. A **runner extension** past the last gate traps the first cold, dirty metal.
- **Gating ratio** (sprue : runner : ingate areas):
  - Non-pressurized (Al, Mg, Cu alloys) 1:2:2 to 1:4:4.
  - Pressurized (iron) 1:0.75:0.5 to 4:3:2.
- **Velocity limit** (Campbell): ingate velocity < **0.5 m/s for Al** (≈0.4 for Mg; for iron and steel ~0.3–0.5 m/s, with higher tolerance). Above it, the free surface folds oxide films in and creates "bifilms" (cracks and leak paths).
- **Fill time**: t_fill = V_casting / (C_d·A_choke·√(2gh_eff)), with C_d ≈ 0.5–0.8. Typical small castings fill in 2–20 s.
- **Riser (feeder)**: must solidify after the section it feeds. By Chvorinov, modulus M = V/A with M_riser ≥ 1.2·M_casting, H/D ≈ 1–1.5. Riser volume must exceed shrink% × casting volume / feeding efficiency (~14% for open cylindrical risers, 30–60% if insulated or exothermic). Place risers on the heavy sections (hot spots).
- **Vents**: thin channels (2–3 mm wire pokes) from the high points and cavity extremities to the top of the cope. Without them, trapped air blocks fill (misrun) or blows through the metal (blowhole).
- **Cope weighting**: the metallostatic lift on the cope is F = ρ·g·h·A_projected (plus the head of the riser and sprue). For Al, a 20 cm head over 0.04 m² gives 2375·9.81·0.2·0.04 ≈ 186 N, about 19 kg. Iron is 2.9× that. If the cope weight is lower, the cope lifts: **flash fins** at best, a **run-out** (metal escapes onto the floor) at worst. A great teachable failure.

### 1.7 Defects: cause → how to simulate → reveal
| Defect | Real cause | Simulation trigger | Reveal visual |
|---|---|---|---|
| **Misrun** | Metal freezes before the cavity is full: thin section, low superheat, slow pour, cold mold | CA cells still f<0.5 when all metal fs>0.3 | Missing, rounded-off geometry |
| **Cold shut** | Two fronts meet too cold to fuse | Merging fronts both T < T_L + 15 K or fs > 0.1 | Visible seam groove (normal-map line), weak point (break test) |
| **Shrinkage cavity / pipe** | Volume deficit during freezing, not fed | Isolated liquid region with no path to the riser solidifies | Surface sink (concave dimple) or internal void revealed on cut |
| Shrink porosity | Mushy-zone feeding failure (wide-freezing alloys: bronze, A356) | Long mushy time × low thermal gradient (Niyama G/√Ṫ < threshold) | Spongy pores on a cut surface |
| **Gas porosity** | H in Al; moisture; binder gases | H level from humidity, wet scrap, degassing; mold moisture | Round shiny pores, often near the top surface |
| Blowhole | Unvented trapped air / steam | Enclosed unvented high point | Smooth large bubble void, often under the cope surface |
| **Flash / fins** | Parting-line gap, under-weighted cope | Lift force > cope weight | Thin sharp fins along the parting plane (grind them off: satisfaction) |
| Inclusions / dross | Unskimmed or turbulent pour | Dross amount × pour turbulence (We, v_ingate) | Gray flecks, rough patches |
| Sand erosion / inclusion | High-velocity stream on soft sand | Impact speed > ~1 m/s on an unprotected sand face | Grit pits |
| Penetration / burn-on | Metal too hot, coarse sand | Superheat > ~200 K on coarse sand | Rough, sand-crusted skin |
| Hot tear | Restrained contraction in the mushy zone | Contraction across a long, constrained section while fs 0.85–0.99 | Jagged crack at an inside corner |
| Mismatch / shift | Cope/drag misaligned | Flask pins skipped | Step at the parting line |

### 1.8 Moisture → steam explosion (the danger and drama)
Water becomes steam with about a **1,700×** volume expansion at 100 °C. Ideal-gas scaling at 700–1600 °C gives about **4,400–8,000×**. A few grams of water trapped under molten metal flash to steam faster than the metal can move out of the way, which throws metal out explosively.

Game triggers:
- Wet scrap, especially **sealed tubes and cans**.
- Unpreheated tools or ingot molds, including condensation on a cold mold.
- Green sand moisture > ~5%.
- An untempered crucible.
- Pouring or spilling onto **concrete** (spalling: chunks pop off).
- A wet floor.
- Adding cold, damp feedstock to a full crucible. Always preheat additions on the furnace lid.

Model: each object has `moisture` (0–1), dried by T>100 °C at rate k·(T−100). On contact with metal, compute `steamMass = moisture·capacity` and eject metal with impulse ∝ steamMass·(T_metal/373). Emit droplet particles with radial velocity 2–8 m/s plus a white steam puff and a crack/pop audio. Teach the preheat ritual: the player holds tools in the furnace exhaust until a "dry" indicator ticks. In green sand, moderate moisture just makes steam that escapes through vents: **hissing and dancing blue-yellow flames** at the vents and parting line. That is spectacle, not punishment.

---

## 2. Physics for simulation

### 2.1 Heat, phase change (enthalpy method, not front tracking)
The Stefan problem is solved robustly per cell or particle with **enthalpy** H = ∫c dT + f_l·L:
```
// forward: T from H (alloy with linear freezing range Ts..Tl)
Hs = c_s*Ts;  Hl = Hs + L + c_avg*(Tl-Ts)
if H < Hs:       T = H/c_s,              fl = 0
elif H > Hl:     T = Tl + (H-Hl)/c_l,     fl = 1
else:            fl = (H-Hs)/(Hl-Hs);     T = Ts + fl*(Tl-Ts)  // lever rule; Scheil optional
// update:  dH/dt = (1/ρ)∇·(k∇T) + q_boundary/(ρV)
```
- Pure metals: Ts = Tl − 0.5 K. This gives a **plateau at the melting point**, which the player can see on the pyrometer. Great for teaching.
- Scheil for realism: f_s = 1 − ((T_m − T)/(T_m − T_L))^(1/(k−1)), with partition coefficient k ≈ 0.13 for Al-Si.
- **Interface heat-transfer coefficient h** (metal → mold): green sand 300–1000 W/m²K, investment 200–600, steel die 1,000–5,000, graphite 2,000–4,000, water-cooled copper 5k–20k. When an air gap forms after the skin solidifies, h falls 3–10×.
- Mold thermal properties:
  - Sand: k 0.5–1.0, ρ 1,500–1,600, c 1,100 → α ≈ 3×10⁻⁷ m²/s.
  - Steel: k 40, α 1.2×10⁻⁵.
  - Graphite: k 100+.
- Liquid conduction enhanced by convection: multiply k_liq by 2–5.
- Explicit stability: dt ≤ dx²/(6α). For Al (α≈3.2×10⁻⁵) at dx=4 mm: dt ≤ 0.08 s. Use 2–4 substeps per frame, or Jacobi-implicit when time-accelerating.
- Radiation from free surfaces: q = εσ(T⁴ − T_amb⁴). Air convection: h ≈ 10–25 W/m²K.
  - Al droplet r=3 mm in air (ε 0.1): ~0.6 W, against ~120 J to freeze, so it **stays liquid ~200 s** in air.
  - Iron droplet at 1700 K (ε 0.4): ~1.9×10⁵ W/m², so it freezes in seconds. Those are sparks and shot.

### 2.2 Chvorinov's rule (solidification time)
t_s = B·(V/A)ⁿ, n = 2, with
B = [ρ_m·L′ / (T_m − T_0)]²·π / (4·k_m ρ_m c_m)_mold, where L′ = L + c_l·ΔT_superheat.

Computed for green sand (k 0.52, ρ 1600, c 1170):
- **Al** with 60 K superheat: B ≈ **2.5 s/mm²**. A 25 mm cube (V/A = 4.17 mm) takes **≈43 s**. A 100 mm cube (16.7 mm) takes ≈ 12 min.
- **Steel** with 80 K superheat: B ≈ **1.7 s/mm²** (textbook ~2 s/mm²).
- Permanent steel molds: B is roughly 10–30× smaller.

Use cases:
- Predict last-to-freeze hot spots: highest local modulus, from the distance field of the cavity (M_local ≈ d/2 at the medial axis).
- Size risers.
- Drive the "wait before knockout" timer (show it as a cooling progress ring).

### 2.3 Fluidity (how far metal runs before freezing) — Flemings
L_f = ρ·v·r·(f_c·L + c·ΔT_sh) / (2h(T_m − T_0)), where r is the channel half-thickness, f_c ≈ 0.3 is the solid fraction that chokes flow, and v is the flow speed.

Al at 0.5 m/s, r = 2 mm, h = 800, ΔT_sh = 60 K: L_f ≈ 2375·0.5·0.002·(0.3·397000+1180·60)/(2·800·640) ≈ 0.44 m. So thin 4 mm sections at the end of a 40 cm path misrun. Use this as a sanity check for the CA tuning.

### 2.4 Surface tension and fine detail
Metal fills a channel of radius r only if the metallostatic head exceeds the capillary back-pressure: ρgh > 2σ/r (non-wetting). For Al with r = 0.5 mm, that needs h > **15 cm**. This is why sharp inside corners and fine lettering round off, and why jewelers use **centrifugal or vacuum casting**. Implement it directly (see §3.4): it is a natural upgrade path.

### 2.5 Viscosity with cooling, mushy zone
- Liquid viscosity is Arrhenius: μ(T) = μ_m·exp(E_a/R·(1/T − 1/T_m)), E_a ≈ 15–30 kJ/mol. This is mild, only ~×1.3 over the superheat range.
- **Rheology is dominated by solid fraction**:
  - Krieger–Dougherty: μ_eff = μ_l·(1 − f_s/f_max)^(−2.5·f_max), with f_max ≈ 0.6.
  - **Dendrite coherency** at f_s ≈ 0.2–0.35 (Al alloys): the mass stops flowing and only feeds interdendritically.
- Game rule: mobility m = clamp(1 − f_s/0.3, 0, 1)². At f_s ≥ 0.5, treat as solid.

### 2.6 Oxide skins
- **Al**: an Al₂O₃ film forms instantly (nm). On slow fronts it acts like a bag: wrinkled "elephant skin", flow lines, rounded lobes. In the stream, the skin makes the jet look like a stiff silver rod and suppresses breakup.
- **Cu alloys**: dark-red/black oxide patches; brass adds white ZnO smoke.
- **Fe/steel**: dark slag "lace" islands drifting on a blinding orange-white surface, split into Voronoi-like cells by convection. This is the iconic ladle look.
- **Pb**: thin-film **iridescent** tarnish (gold → purple → blue) that wrinkles as you stir.
- **Ag**: absorbs O₂ when molten and **"spits"** (sprouts tiny eruptions) on solidification if not protected.
- **Au**: no oxide; stays mirror bright under translucent borax glass.

---

## 3. Real-time fluid simulation options (browser)

### 3.1 Comparison
| Method | Strengths | Weaknesses | WebGL2 @60 fps (mid GPU) | WebGPU compute @60 fps |
|---|---|---|---|---|
| CPU SPH/PBF in Web Worker (typed arrays, cell-list) | Simple, deterministic, easy phase change and collisions with game objects | Slow | **3k–6k** particles (PBF 3 iterations, ~30 neighbors); ×2–3 with WASM-SIMD | n/a |
| GPU SPH / **PBF** (Macklin & Müller 2013) via texture ping-pong + bitonic-sort grid | Stable with large dt, incompressible-ish, surface tension via cohesion | Sort cost ~120 passes for 32k; no atomics | **16k–64k** (8k–16k on iGPU) | 100k–250k |
| PIC/FLIP / APIC | Lively splashes, cheap per particle, grid pressure solve | Pressure Jacobi 30–60 iterations; P2G scatter needs additive point blending into a 3D-atlas float texture (`EXT_float_blend` for 32F) | ~1e5 on a 64³ grid (order of David Li's WebGL "Fluid Particles") | 2e5–5e5 |
| **MLS-MPM** (Hu et al. 2018) | Unified fluid ↔ solid (phase change is natural), large dt with nialltl's per-step volume recompute (~2 substeps/frame reported) | Needs atomics for P2G (WGSL has no float atomics, so fixed-point i32 atomicAdd, scale ~1e5–1e7) | impractical | **100k (iGPU) / 300k (mid) / ~500k (RTX 3060 laptop)** per the matsuoka_601 WebGPU-Ocean demo |
| 2.5D shallow water / virtual pipes (O'Brien & Hodgins 1995; Mei et al. 2007) | Super cheap, great for floor spills, open ingot molds, crucible surface | No overhangs | 256² trivial (<0.3 ms) | trivial |
| **Voxel volume-of-fluid cellular automaton** | Arbitrary closed cavities, communicating vessels, risers, deterministic, easy freezing and defect tracking | Not inertial (no sloshing jets) | 64³ on a CPU worker (sparse cavity cells ~20–60k): 2–6 ms/step | same, or GPU gather passes |
| Metaball / "stream ribbon" (procedural) | Cheapest, most art-directable | Not physical | free | free |

**Scale insight.** Game volumes are small. A 3 kg Al melt is 1.26 L. At a 6 mm particle diameter (0.216 cm³ each), **1 L ≈ 4,600 particles**. A whole crucible as particles fits in ~6k, so WebGL2 is enough. We do not need 300k particles. We need the *right* hybrid.

### 3.2 PBF core (for splashes, spills, droplets) with temperature
```
// per substep (dt = 1/120 s, 2 substeps/frame), h = kernel radius = 2*particleDiameter
predict:  v += dt*g ; x* = x + dt*v
grid:     cell = floor(x*/h); counting sort (CPU) / bitonic sort on GPU
repeat 3 iterations:
  ρ_i = Σ m W_poly6(x_i - x_j, h)
  C_i = ρ_i/ρ0 - 1
  λ_i = -C_i / (Σ_k |∇_k C_i|² + ε)                       // ε = 100..600 (relaxation)
  Δx_i = (1/ρ0) Σ_j (λ_i + λ_j + s_corr) ∇W_spiky(x_i - x_j)
  s_corr = -k (W(r)/W(0.2h))^4,  k = 0.1   // tensile instability fix -> also mild surface tension
  collide x* against SDF of crucible/mold/floor (non-wetting: zero adhesion)
v = (x* - x)/dt
// surface tension (Akinci 2013): cohesion + curvature, γ_metal ≈ 3–6× γ_water-tuned value
v_i += dt * (-γ Σ_j K_ij (m C(|r|) r̂ + (n_i - n_j))),  K_ij = 2ρ0/(ρ_i+ρ_j)
// XSPH viscosity rises as it cools
c_xsph = mix(0.01, 0.6, smoothstep(0, 0.3, fs_i))
v_i += c_xsph Σ (v_j - v_i) W
// heat: SPH Laplacian + radiation + contact conduction
dT_i = dt*( α Σ (m/ρ_j)(T_j - T_i) 2|∇W|/|r|  - εσ(T_i^4 - Ta^4) A_p/(m c) - h_c (T_i - T_contact) A_c/(m c) )
// enthalpy → fs; if fs>=0.5: particle.frozen = true; v=0; becomes static boundary (stick)
```
Frozen particles are flushed into the **static-collision voxel set** and later merged into a "splatter" mesh (marching cubes over a 2–3 mm grid in a worker). Spilled Al becomes collectable shiny blobs ("shot", "splash coins"), which players love.

### 3.3 Design (a): the pour stream, crucible → mold
Do not simulate the stream with particles. **Use stream-segment particles skinned into a tube** and hand off to PBF only for splashes and drips.

1. **Crucible content.** Store the liquid volume V. The free surface stays horizontal in world space. Precompute a LUT `headAboveLip(V, tiltAngle)` per crucible mesh by voxel-integrating the interior: 64 tilt steps × 64 volume steps. Add a damped-spring slosh: surface-normal offset (ω ≈ √(g·1.84/R), ζ ≈ 0.05–0.1).
2. **Lip outflow (weir).** Q = C_d·(2/3)·w·√(2g)·h^{3/2}, with C_d ≈ 0.6 and lip chord width w ≈ 2√(2R_lip·h) (or the spout width). Exit speed v₀ ≈ √(2g·h)·0.6–0.8 along the lip tangent.
3. **Stream segments.** Each frame emit one segment at the lip: `{x, v, Q, T, age}`. Integrate ballistically: x += v·dt, v += g·dt. The radius follows continuity: **r = √(Q/(π·|v|))**, so the stream necks down as it accelerates. Because each segment carries the Q it was born with, un-tilting makes the tail keep falling and thin out realistically.
4. **Tube mesh.** Build a Catmull-Rom tube through the live segments: 12–16 radial vertices, one ring per segment, written to a dynamic BufferGeometry (or vertex texture on GPU).
   - Wobble: Plateau–Rayleigh varicose mode r·(1 + a(z)·sin(2πz/λ − ωt)), λ ≈ 9r, a(z) growing with fall distance.
   - Breakup: Rayleigh time t_R = √(ρr³/σ). Real breakup takes ~10–20 t_R (Al, r=5 mm: t_R ≈ 19 ms). **Al streams are stabilized by the oxide skin**, so the multiplier is ×2.
   - Rules: break the tube into droplets when segment age > N·t_R, when Q < Q_min (dribble at end of pour → a **bead string**, very satisfying), or when neighbor gap > 2r.
5. **Impact.**
   - Into the pouring basin: Q·dt goes to the mold CA inlet cells.
   - On a surface: spawn PBF splash particles, count ∝ We^{0.5}·Q, with metal's low We giving few, heavy droplets. Splash threshold K = We^{0.5}·Re^{0.25} > ~57 (Mundo).
   - Below threshold: deposit into the floor heightfield (§3.5).
6. **Gameplay metrics** recorded per pour:
   - Stream height above basin: > 15 cm → aspiration and oxides.
   - Continuity: interruptions → cold laps.
   - Basin kept full: a choked sprue is good.
   - Average ingate velocity from the CA (> 0.5 m/s for Al → bifilm score).
   - Aim error: spill mass.
   - All of these feed the casting quality grade.

### 3.4 Design (b): filling an arbitrary closed mold cavity — voxel VOF cellular automaton
**Grid**: AABB of the mold interior at dx = 2–5 mm (64³ max; only cavity cells are active). Use SoA typed arrays:
```
cavity:Uint8 (0=mold,1=cavity,2=vent,3=inlet)   sdf:Float32 (distance to wall, for local half-thickness)
f:Float32 fill fraction (0..1+compress)       H:Float32 enthalpy  (T, fs derived)
frontId:Uint16  (which ingate front filled it)  tFill:Float32, tSolid:Float32 (timestamps)
flags:Uint8 (coldShut, oxide, gasPore, shrink)  moldT:Float32 (1–2 voxel shell of mold material)
```
**Fluid step** (W-Shader / jgallant liquid-CA, extended to 3D with lateral averaging and a compression trick for hydrostatics):
```js
const MAXC = 0.02;            // compressibility: lets pressure push metal UP risers (communicating vessels)
function stableBelow(total){  // how much the lower of two stacked cells holds
  if (total <= 1) return 1;
  if (total < 2 + MAXC) return (1 + total*MAXC)/(1 + MAXC);
  return (total + MAXC)/2;
}
for each active cell c (bottom-up order), m = f[c]*mob(c):   // mob = viscosity/fs mobility, see 2.5
  // 1) down
  if (open(below)) { flow = clamp(stableBelow(f[c]+f[b]) - f[b], 0, m); move(c,b,flow); m -= flow; }
  // 2) lateral (4 neighbours, equalise)
  for n of lateral(c) if open(n) && capillaryOK(c,n): { flow = clamp((f[c]-f[n])*0.25, 0, m); move(c,n,flow); m-=flow; }
  // 3) up (only the pressurised excess)
  if (open(above)) { flow = clamp(m - stableBelow(m + f[a]), 0, m); move(c,a,flow); }
move(a,b,q): H_b = (H_b*f_b + H_a*q)/(f_b+q); f_a-=q; f_b+=q; frontId_b ||= frontId_a; mark cold-shut test
capillaryOK(c,n): localHalfThickness r = sdf[n]; need head(c) > 2σ/(ρ g r)   // fine detail needs head/centrifuge
open(x): cavity[x] && fs[x] < 0.3 && !airTrapped(x)
```
- Run 4–8 CA sweeps per frame. Alternate the lateral iteration order each sweep to avoid directional bias. Clamp per-step flow by the physical rate: v ≈ √(2gh) → Δf_max ≈ v·dt/dx.
- **Air entrapment** (vents matter): flood-fill unfilled cavity cells (every ~10 frames, cheap). If a connected air pocket has no path to a vent, the sprue top or a permeable sand face (green sand is permeable: allow slow leakage at a rate ∝ permeability; investment and steel are not), the cells cannot fill (back-pressure). The result is a misrun or blowhole.
- **Thermal step** per substep:
  - Metal–metal conduction with k_eff.
  - Metal–mold faces: q = h_int·dx²·(T − T_mold).
  - Mold shell voxels conduct slowly into an ambient sink.
  - Free surface radiates.
  - Then H → (T, f_s).
- **Cold shut**: when `move` merges metal with a different `frontId` into a cell, and both sides have T < T_L + 15 K or f_s > 0.1, set `flags |= COLD_SHUT`.
- **Shrinkage feeding** (every 5 frames):
  1. Label connected liquid regions (f_s < 0.7) with a 6-connected BFS.
  2. Each region's deficit is Σ Δf_s·β·f·dx³, where β = shrink % (ρ_s−ρ_l)/ρ_s from the table.
  3. If the region touches the riser/sprue free surface, subtract the deficit from its **highest free-surface cells**: the riser drops, the visible "pipe".
  4. Otherwise it is **isolated**: lower f in its last-to-freeze cells (max tSolid) and tag them `SHRINK`. Spongy for wide-freezing-range alloys (bronze, A356); a single smooth void for narrow-range alloys.
  5. Gray iron β≈0, so it is forgiving. Explain it in-game ("graphite expands").
- **Gas porosity**: at solidification, cells with f_s crossing 0.9 roll pore probability p = k_H·[H]·(1 + humidity) and tag `GAS_PORE`. Concentrate near the top surface (bubbles float).
- **Visualizing a hidden fill**:
  - The sand mold is closed. The player sees only the basin, riser tops, vents (flames and a little metal "breathing" up the vents when full = success cue) and the flask glow.
  - Offer an unlockable **thermal camera / X-ray "Foundry Sight"** mode that ray-marches a 3D texture of (f, T) in the cavity. Upload the CA state as a `Data3DTexture` (R8 f, R16F T) at ≤20 Hz.
  - Open ingot, permanent-mold and investment-flask pours are visible directly. Render the fill surface with marching cubes from f at iso 0.5 every 2–3 frames in the worker, plus screen-space shading (§4).
  - **GPU variant (optional)**: the same CA in gather form. Pass 1 computes 6 outgoing fluxes per cell from local state into two RGBA textures. Pass 2 sums incoming minus outgoing. Use 3D textures (WebGL2 can render to a 3D texture layer) or a 2D atlas (WebGPU: storage textures).

### 3.5 Floor spills, crucible surface, open ingot molds — 2.5D heightfield
Use the virtual-pipe shallow-water model (per-cell height d, 4 outflow fluxes):
- f_out += dt·A·g·(Δh)/l, scaled by K = min(1, d·l²/(Σf·dt)).
- Viscosity/f_s damping: f *= (1 − mobilityLoss).
- Surface tension: no outflow if d < h_min, where h_min = puddle thickness from l_c (§1.4). This gives fat rounded puddles that stop.
- Per-cell T and enthalpy as in §2.1, conduction to the floor material (steel plate 3–5× faster than sand; concrete triggers spalling).

When f_s > 0.5 everywhere, bake to a mesh (heightfield → BufferGeometry, rounded edges via a smoothstep falloff at d → h_min). Add a dendritic or grain normal map, with Voronoi grain size ∝ (cooling rate)^(−0.5). Fast cooling gives fine, satin grain. Slow cooling gives big spangled grains, the visible crystal patterns on zinc, tin and lead ingots.

**Ingot top surface**: a 2D field of f_s on the ingot top (128×32). The edges freeze first, so a dark crust creeps inward while the center glows longest. A concave shrink dip (depth = β·thickness·0.5) forms along the centerline. Frost or dendrite pattern last. This is the money shot.

### 3.6 Design (c): cooled casting revealed by breaking the sand mold
1. **Mesh the casting**: marching cubes (or surface nets, which give smoother results at 64³ and fewer triangles) over the solidified f field. Then Laplacian/Taubin-smooth 2–3 iterations, *except* at sharp mold-wall features (snap vertices to the cavity SDF iso-surface, so the casting matches the pattern where it filled and is rounded where it misran).
2. **Bake defects into textures**:
   - Seams (cold shut) as a groove normal.
   - Sinks as vertex displacement.
   - Flash: extrude thin quads along the parting plane wherever lift > cope weight.
   - Surface roughness and normal from mold type: green sand roughness 0.75 with a sand-grain normal (triplanar noise, 0.3 mm), investment 0.35, permanent mold 0.25.
   - Oxide/heat-tint albedo from the max-T history.
3. **Mold breaking**:
   - The sand mold is a block mesh, pre-fractured into 24–48 Voronoi chunks (precomputed per flask size), held together until hit.
   - Hammer, shake-out table, or "knock-out" pneumatic: each impact applies impulse to nearby chunks via simple rigid bodies (sphere/box proxies).
   - Chunks hitting the ground disintegrate into instanced sand particles (5–20k GPU particles, ground-plane collision, angle-of-repose piling into a heightfield) plus dust (soft particles).
   - **Burnt sand**: color the sand chunks from each mold voxel's peak temperature: tan → brown → black within ~5–15 mm of the casting. The reveal shows the black "shadow" shell around the part. Authentic, and amazing.
4. **Still hot**: the casting keeps its thermal field. Show glow if T > ~525 °C (Draper point) and heat haze. Tongs needed. Quench option (Al: fine; cast iron: cracks; bronze: OK).
5. **Finishing chain** (separate domain, but plan the hooks): cut the sprue and risers (bandsaw sparks for Fe; grinder), grind flash, sand/file, polish (roughness lerps 0.75 → 0.05 under the brush mask, revealing a **mirror**), optional patina.

---

## 4. Rendering molten metal

### 4.1 Screen-space fluid rendering (for PBF/MPM particles and droplets)
Pipeline (van der Laan, Green & Sainz 2009; narrow-range filter: Truong & Yuksel 2018; VTK now defaults to NRF):
1. **Depth pass**: particles as point sprites (or instanced quads) rendered as sphere impostors. Write linear view depth to R32F and gl_FragDepth, with depth test.
2. **Thickness / attribute pass** with additive blending to RGBA16F: thickness, Σ(T·w), Σw, Σ(oxide·w). Half resolution is fine.
3. **Smooth depth**:
   - Either a **narrow-range filter** or separable bilateral, 2–3 iterations.
   - Kernel radius in pixels = particleRadius·projScale/depth·k, clamped to ≤ 24 px.
   - Metal's high surface tension means *smoother is more correct*, so err toward stronger smoothing than water.
4. **Normals** from smoothed depth (pick the smaller-magnitude one-sided difference per axis to avoid silhouette smearing).
5. **Shade**. Molten metal is **opaque**: no refraction or absorption pass is needed, which is cheaper than water. Thickness is used only to soften thin stream edges and spray alpha.

```glsl
// --- 1. sphere impostor (vertex: gl_PointSize = 2.0*radius*projScaleY/-viewPos.z; scale by viewport height/2)
in vec3 vViewPos; in float vRadius; out float outDepth;
uniform mat4 projectionMatrix;
void main(){
  vec2 p = gl_PointCoord*2.0-1.0; p.y = -p.y;
  float r2 = dot(p,p); if(r2>1.0) discard;
  vec3 n = vec3(p, sqrt(1.0-r2));
  vec3 pos = vViewPos + n*vRadius;
  vec4 clip = projectionMatrix*vec4(pos,1.0);
  gl_FragDepth = clip.z/clip.w*0.5+0.5;
  outDepth = -pos.z;                         // linear depth (R32F)
}

// --- 3. separable bilateral depth filter (run X then Y), cheap NRF-like range clamp
uniform sampler2D uDepth; uniform vec2 uDir; uniform float uRadiusPx, uRangeK; // uRangeK ~ 1/(particleRadius*2)
in vec2 vUv; out float o;
void main(){
  float d0 = texture(uDepth,vUv).r; if(d0<=0.0){o=0.0;return;}
  float sigma = max(uRadiusPx/d0, 1.0)*0.5, sum=0.0, wsum=0.0;
  int R = int(min(sigma*2.0, 24.0));
  for(int i=-24;i<=24;i++){ if(abs(i)>R) continue;
    float d = texture(uDepth, vUv + uDir*float(i)).r; if(d<=0.0) continue;
    d = clamp(d, d0-1.0/uRangeK, d0+1.0/uRangeK);              // narrow-range: clamp, don't reject
    float w = exp(-float(i*i)/(2.0*sigma*sigma)) * exp(-pow((d-d0)*uRangeK,2.0));
    sum += d*w; wsum += w; }
  o = sum/wsum;
}

// --- 4. normals from depth
vec3 viewPos(vec2 uv){ float z=texture(uDepth,uv).r; vec2 ndc=uv*2.0-1.0;
  return vec3(ndc*uInvProjXY*z, -z); }                 // uInvProjXY = (tanHalfFovX, tanHalfFovY)
vec3 normalFromDepth(vec2 uv, vec2 texel){
  vec3 p=viewPos(uv);
  vec3 dx1=viewPos(uv+vec2(texel.x,0))-p, dx2=p-viewPos(uv-vec2(texel.x,0));
  vec3 dy1=viewPos(uv+vec2(0,texel.y))-p, dy2=p-viewPos(uv-vec2(0,texel.y));
  vec3 dx = abs(dx1.z)<abs(dx2.z)?dx1:dx2, dy = abs(dy1.z)<abs(dy2.z)?dy1:dy2;
  return normalize(cross(dx,dy));
}
```
The stream **tube**, the crucible pool, the CA fill surface and puddles are real meshes. They share the **same molten-metal material** (§4.4), so everything looks consistent.

### 4.2 Blackbody emission (computed, verified)
Computation: Planck × CIE 1931 (Wyman–Sloan–Shirley multi-lobe fit), XYZ → linear sRGB, negatives clamped, normalized to max channel. L is luminance of an ideal blackbody (ε=1).

| T (K) | °C | linear-sRGB chroma | L (cd/m²) | rel. to 1000 K |
|---|---|---|---|---|
| 800 | 527 (Draper point) | (1, 0.000, 0) | 0.008 | 0.003 |
| 1000 | 727 (Al pour) | (1, 0.029, 0) | 2.7 | 1 |
| 1200 | 927 | (1, 0.073, 0) | 140 | 52 |
| 1400 | 1127 (bronze) | (1, 0.121, 0) | 2,450 | 900 |
| 1600 | 1327 | (1, 0.170, 0) | 21,500 | 7,900 |
| 1700 | 1427 (cast iron) | (1, 0.194, 0) | 52,800 | 19,500 |
| 1900 | 1627 (steel) | (1, 0.242, 0) | 242,000 | 89,500 |
| 2200 | 1927 | (1, 0.313, 0.028) | 1.4e6 | 5.3e5 |

What this means for rendering:
- **Visible luminance is not ∝ T⁴.** T⁴ is total radiated power; use it for heat transfer and for the *thermal* light intensity cast on surroundings. Visible luminance follows Wien: L_v ∝ exp(−c₂/(λT)), with c₂/λ ≈ 25,924 K at 555 nm. Its local exponent d ln L/d ln T = 25924/T is ~26 at 1000 K and ~14 at 1900 K.
- The "yellow-white" look of steel comes from **sensor/eye saturation**: the chroma is still reddish-orange. Use HDR plus a hue-preserving-with-desaturation tonemapper (Three.js `AgXToneMapping`, or ACES) so overexposed orange rolls to yellow-white naturally.
- **Liquid Al barely glows.** Emission is ε·L ≈ 0.1 × 2.7 cd/m². In a lit room it looks like a **silver mirror** with a faint orange cast, and only its dross and oxide glow (ε 0.3–0.5). Bronze glows orange; iron and steel are blinding. Implement this. It makes the metals *feel* different.
- **Game compression**: the physical range from 1000 K to 1900 K is 9×10⁴×. Compress in log space: `L_game = L_ref·(L/L_ref)^0.45` with L_ref = L(1400 K). That leaves ~170× between an Al pour and a steel pour, which is manageable with auto-exposure (eye-adaptation rate ~1.5 s up, 4 s down).

**LUT generation (JS, at startup → 256×1 RGBA16F `DataTexture`, T from 500 to 3500 K):**
```js
const g=(x,mu,s1,s2)=>{const t=(x-mu)/(x<mu?s1:s2);return Math.exp(-0.5*t*t);};
const cie=l=>[1.056*g(l,599.8,37.9,31.0)+0.362*g(l,442.0,16.0,26.7)-0.065*g(l,501.1,20.4,26.2),
              0.821*g(l,568.8,46.9,40.5)+0.286*g(l,530.9,16.3,31.1),
              1.217*g(l,437.0,11.8,36.0)+0.681*g(l,459.0,26.0,13.8)];
const planck=(nm,T)=>{const l=nm*1e-9;return 1.191042e-16/(l**5*(Math.exp(1.4388e-2/(l*T))-1));};
export function buildBlackbodyLUT(N=256,T0=500,T1=3500){
  const data=new Float32Array(N*4), Lref=lum(1400);
  function lum(T){let Y=0;for(let l=380;l<=780;l+=5)Y+=cie(l)[1]*planck(l,T)*5e-9;return 683*Y;}
  for(let i=0;i<N;i++){const T=T0+(T1-T0)*i/(N-1);let X=0,Y=0,Z=0;
    for(let l=380;l<=780;l+=5){const c=cie(l),p=planck(l,T)*5e-9;X+=c[0]*p;Y+=c[1]*p;Z+=c[2]*p;}
    let r=Math.max(0,3.2406*X-1.5372*Y-0.4986*Z),gg=Math.max(0,-0.9689*X+1.8758*Y+0.0415*Z),
        b=Math.max(0,0.0557*X-0.2040*Y+1.0570*Z),m=Math.max(r,gg,b,1e-30);
    data.set([r/m,gg/m,b/m, Math.log10(683*Y/Lref)],i*4);}       // a = log10 luminance rel. 1400K
  return data; // -> new THREE.DataTexture(toHalf(data),N,1,THREE.RGBAFormat,THREE.HalfFloatType), LinearFilter
}
```
**Shader use:**
```glsl
uniform sampler2D uBBLut; uniform float uEmissiveScale; // ~ 8.0 (scene-referred), tune with exposure
vec3 blackbody(float T, float emissivity){
  float u = clamp((T-500.0)/3000.0, 0.0, 1.0);
  vec4 s = texture(uBBLut, vec2(u, 0.5));
  float L = pow(10.0, s.a*0.45);                   // log-space compression (see text)
  L *= smoothstep(700.0, 820.0, T);                // kill invisible sub-Draper glow
  return s.rgb * L * emissivity * uEmissiveScale;
}
// Cheap analytic fallback (Tanner Helland, valid ~1000–40000K, gamma-encoded → linearize):
vec3 blackbodyTH(float T){ float t=T/100.0; vec3 c;
  c.r = t<=66.0 ? 255.0 : 329.698727*pow(t-60.0,-0.1332047592);
  c.g = t<=66.0 ? 99.4708025861*log(t)-161.1195681661 : 288.1221695283*pow(t-60.0,-0.0755148492);
  c.b = t>=66.0 ? 255.0 : (t<=19.0 ? 0.0 : 138.5177312231*log(t-10.0)-305.0447927307);
  return pow(clamp(c/255.0,0.0,1.0), vec3(2.2)); }   // ≈ sRGB→linear
```
(Tanner Helland is too green below ~1200 K compared with the physical LUT. Prefer the LUT.)

### 4.3 Oxide crust, dross and slag patches flowing on the surface
- Keep a **flow field** on the pool surface. For the crucible, use analytic convection cells: radial outflow from hot center points, `v = Σ_k normalize(p − c_k)·w_k`, slowly drifting. For meshes, use per-vertex velocity from the sim.
- Advect two noise phases (classic two-phase flow-map blend) to avoid stretching.
- **Crust mask** = smoothstep(threshold(T, oxide amount), cellular Voronoi F2−F1 noise of the advected UV). Cooler regions grow more crust, giving cracks of bright metal between dark plates. In the crucible, the **dross amount** is a ping-pong render target (128²): oxidation adds dross at rate k·exp(−E/T) per second (plus more under an oxidizing flame and when stirring). The **skimmer brush removes it** (write 0 in a capsule). Removed dross spawns a dross-blob mesh on the skimmer (gray, crumbly, glowing orange in the cracks).

```glsl
// molten surface: crust/slag lace
float crustMask(vec2 uv, vec2 flow, float t, float T, float oxide){
  float ph0 = fract(t*0.25), ph1 = fract(t*0.25+0.5);
  float w = abs(ph0-0.5)*2.0;
  vec2 uv0 = uv - flow*ph0*2.0, uv1 = uv - flow*ph1*2.0;
  float v = mix(voronoiF2minusF1(uv0*6.0), voronoiF2minusF1(uv1*6.0+17.3), w); // 0 at cell borders
  float coolness = clamp((uTliq + 120.0 - T)/160.0, 0.0, 1.0);
  float cover = clamp(oxide*0.8 + coolness*0.6, 0.0, 1.0);
  return smoothstep(1.0-cover, 1.0-cover+0.08, v);   // plates with bright cracks between
}
```

### 4.4 The molten-metal material (one shader for stream, pool, fill, droplets)
Opaque body: Kirchhoff gives reflectance = 1 − ε. So:
```glsl
vec3 shadeMolten(vec3 N, vec3 V, float T, float crust, MetalParams m){
  float NoV = max(dot(N,V),1e-3);
  vec3  F0  = m.liquidF0;                           // e.g. Al (0.91,0.92,0.92), Cu (0.95,0.64,0.54), Au (1,0.77,0.34)
  vec3  F   = F0 + (1.0-F0)*pow(1.0-NoV,5.0);       // Schlick; liquid metals ≈ mirror (rough 0.02–0.06)
  float rough = mix(0.03, 0.75, crust);
  vec3  R   = reflect(-V, N);
  vec3  env = textureLod(uEnvMap, R, rough*uMaxMip).rgb;   // PMREM; include furnace/fire in env!
  float eps = mix(m.epsLiquid, m.epsOxide, crust);
  vec3  albedoCrust = m.oxideColor;                 // dark gray (Al dross), near-black slag, purple-gold (Pb)
  vec3  refl = mix(F*env, albedoCrust*diffuseLight(N), crust);
  vec3  emit = blackbody(T - crust*uCrustCooling, eps);  // crust slightly cooler, but higher ε → glows MORE for Al
  return refl*(1.0-eps*0.0) + emit;                  // reflection already ≈ (1-eps) via F0 choice
}
```
- For lead and zinc tarnish, add a **thin-film interference** term on oxide: phase φ = 4π·n·d·cosθ_t/λ, sampled at λ = (650, 532, 450) nm, R ≈ 0.5 + 0.5·cos(φ). Oxide thickness d (20–200 nm) grows with time and T. Lead shows gold → purple → blue rings while stirred.
- Gold under borax: add a translucent amber glass layer (thin coat, IOR 1.5, clearcoat 1, roughness 0.05).

### 4.5 Heat haze, glow lighting, bloom
- **Heat haze**: render "hot volumes" (billboards or cylinders above the crucible, stream, ingot and fresh casting) into a half-res R8 mask with intensity ∝ (T − 400)/1200. A post pass offsets UVs by `uv += (noise(uv*vec2(8,3) + vec2(0, -t*1.2)) - 0.5) * 0.004 * mask`, with an upward scroll and larger amplitude at the top of the plume. Apply before bloom; skip pixels nearer than the hot source using a depth compare.
- **Glow onto surroundings**:
  - 1–3 dynamic `PointLight`s: crucible mouth, stream midpoint (moves with it), mold basin.
  - Color = blackbody chroma. Intensity ∝ emitting area × ε·(compressed L).
  - Flicker: 1/f noise ±8% at 4–10 Hz for fuel furnaces; steady for induction.
  - Shadows only on the crucible light, using a `SpotLight` aimed down (one shadow map, 1024²) rather than a cube-map point light.
  - Furnace interior: emissive mesh plus a `RectAreaLight` at the opening.
  - Global: the casting floor and walls should catch orange bounce. Fake it with a hemisphere-light tint driven by total emitted heat. Optional: a light-probe update every 30 frames (`CubeCamera` low-res 32² → `LightProbeGenerator`).
- **Bloom**: mip-chain bloom (UnrealBloomPass or a custom dual-Kawase), threshold ~1.0 in HDR, radius 0.6. Since emissives go to 10²–10⁴ scene units, bloom must be energy-conserving, so lerp rather than add with a large strength.

### 4.6 Sparks, smoke, flames, dross
- **Sparks**: GPU particle pool, ~4k in WebGL2 via a transform-feedback or ping-pong texture. Ballistic, drag 0.5/s, emissive line streaks (motion-blurred quads stretched along velocity·shutter 1/60 s).
  - Al pour: very few sparks; occasional ones from dross or a damp touch.
  - Bronze/brass: some sparks, **zinc white smoke**.
  - Cast iron: lots of short orange sparks, plus **carbon-burst forks** (spawn 2–4 children at random lifetime 0.2–0.6 s) when superheated.
  - Steel: bright white-yellow sparks.
  - Count ∝ Q·superheat·metalSparkiness.
- **Smoke**: soft particles (depth-faded), 300–800. Gray-white for green-sand binder steam, black for lost foam and oil sand, white ZnO for brass. Lit by the glow lights (cheap: per-particle color = ambient + emissive light term).
- **Vent flames**: during and after an iron or bronze pour into green sand, spawn flickering blue-yellow flame sprites at vents and the parting line for 10–60 s. Their intensity follows mold gas generation, ∝ (moisture + seacoal)·heat flux.
- **Dross**: skimmed-off blobs are separate meshes with a cooling field: orange cracks fade to gray powder.

### 4.7 Budget (WebGL2, mid-range laptop GPU, 1080p)
| Pass | Cost |
|---|---|
| Fluid depth + attributes (≤8k particles) | 0.3 ms |
| Bilateral/NRF 2×2 iterations at half res | 0.6 ms |
| Composite | 0.3 ms |
| Stream tube | ~0.1 ms |
| Heat haze | 0.2 ms |
| Bloom | 0.6 ms |
| Sparks / smoke | 0.4 ms |
| Total molten feature | **≈2.5–3 ms GPU**, plus the CA in a worker off the main thread |

---

## 5. Satisfaction design (why casting videos are addictive)
1. **The pour stream**: a mirror-glossy, glowing rod that necks down as it falls, the basin swallowing it, the risers rising in sympathy, then a **"bloom" of metal breathing up the riser or vent** = success. The audio is a low glug and roar, a hiss from the sand, the crackle of the mold.
2. **Skimming**: dull crust pulled off to reveal liquid mirror. Instant contrast reward. Make the brush generous and the mirror pristine with sharp reflections of the furnace.
3. **The ingot freeze**: edges darken, a glowing center shrinks, then the top dips (shrink) and the crystal pattern blooms. **Flip and pop-out** with a ring "tink".
4. **The mold reveal / sand knockout**: the hidden-state payoff, like opening a gift. The sand crumbles, black burnt sand forms a shadow, and a rough form emerges. The **sprue-tree reveal** in investment casting is a "Christmas tree" moment.
5. **Transformation**: rough sand-cast skin → cut sprue → grind flash → wire-wheel → polish to mirror. A 3-stage visual delta. Keep the before/after camera stable for a split-screen "flex" photo mode.
6. **Defects as stories**: show *why* a casting failed (X-ray replay of the fill with the cold-shut seam forming). Learning loops are satisfying when legible.
7. **Danger theatre**: moisture pops, vent flames, white-hot iron. PPE and preheat rituals make the player feel professional.
8. **Juice**: camera slow-mo (0.3×) during the first 0.5 s of stream contact; haptics (Gamepad `vibrationActuator`) on knockout hits; particle "sand cascade" audio; an ASMR-friendly mix.

**Reference games** (gap analysis):
- **Tinkers' Construct** (Minecraft): smeltery, faucet stream into a casting table/basin. Iconic but blocky and liquid-as-texture.
- **Vintage Story**: crucible, clay molds, alloy ratios, tool-head molds. The best "process" design so far, but simple visuals.
- **Hydroneer**: a foundry where you pour crucibles into molds. Physical crucible handling, cartoon liquid.
- **TerraFirmaCraft**: alloy tiers.
- **Satisfactory** and **Foundry** (2024, voxel factory-automation): casting is abstract machine I/O.
- **Blacksmith Master** (2025): forge-shop management; casting is not simulated physically.
- **Kingdom Come: Deliverance II**: forging minigame, no casting.
- "Smelter" (2021) is an unrelated action-platformer.
- **No shipped game simulates real fluid mold-filling, defects and reveal.** That is our differentiator.

---

## Concrete recommendations for our engine

**Architecture (WebGL2-first, WebGPU optional)**
1. **Hybrid fluid stack.** Each representation handles what it does best:
   - **Stream**: segment particles + tube mesh (CPU, ≤256 segments).
   - **Splashes/spills**: PBF particles, ≤4k on CPU (worker) in tier 0, up to 32k on GPU ping-pong in tier 1.
   - **Closed molds**: 3D voxel VOF-CA (worker), dx = 3 mm default (2 mm for jewelry, 5 mm for big iron), ≤64³ bounding box, sparse cavity list.
   - **Open surfaces** (crucible pool, ingot tops, floor puddles): 2.5D virtual-pipe heightfields at 128²–256².
   - **WebGPU tier**: replace PBF with MLS-MPM (TSL compute in `WebGPURenderer`, fixed-point i32 `atomicAdd` P2G, scale 1e6), 50k–150k particles, frozen particles marked as grid boundary. Keep the CA for hidden cavities.
2. **One `MetalDef` table** (from §1.4) drives everything:
   `{Ts, Tl, Tpour:[min,max], rhoL, muL, sigma, Lf, cL, cS, kS, kL, shrinkVol, patternShrink, epsLiquid, epsOxide, liquidF0, oxideColor, oxideRateK, dissolvesFe, fumeT, sparkiness, hydrogenSensitivity}`.
   Use the linear F0 values: Al (0.913,0.922,0.924), Fe (0.562,0.565,0.578), Cu (0.955,0.638,0.538), Au (1.0,0.766,0.336), Ag (0.972,0.960,0.915), Zn (0.664,0.824,0.850), brass (0.910,0.778,0.423), Pb ≈ (0.63,0.63,0.64), Sn ≈ (0.70,0.70,0.72); multiply by 0.9 for liquid.
3. **Thermal model**: an enthalpy per cell/particle (§2.1) everywhere, so a single code path covers melt plateaus, mushy flow and freezing. Defaults:
   - h_int: sand 600, investment 400, steel 2,500, graphite 3,000 W/m²K.
   - Air convection 15 W/m²K.
   - k_liq multiplier ×3.
   - A **game time-scale slider** of 1–30× for cooling only (fill always real-time). Implicit Jacobi (8 iterations) when the time scale is > 4×.
4. **Mobility rule**: `mob = clamp(1 − fs/0.3, 0, 1)² · (μ_ref/μ(T))`. Freeze at fs ≥ 0.5. The coherency of 0.3 gives realistic misruns. Validate against Flemings' L_f (§2.3).
5. **Pour quality score** (0–100), shown after the reveal, from:
   - Superheat in window ±.
   - Stream height < 15 cm.
   - Pour continuity.
   - Basin kept full.
   - Ingate v < 0.5 m/s (Al).
   - Dross skimmed.
   - Degassed.
   - Mold moisture 2–4%.
   - Vents present.
   - Cope weight > lift.
   - Preheated tools.
   Each term maps to a visible defect from §1.7.
6. **Defect flags** per voxel (`COLD_SHUT|SHRINK|GAS_PORE|OXIDE|MISRUN`) are baked into the reveal mesh (vertex colors + a 2nd UV set) and into a "cut section" view: a clip plane plus cap shader sampling the 3D flag texture.
7. **Rendering**:
   - Physical blackbody LUT (256 RGBA16F, log-luminance in alpha) with log-compression 0.45.
   - AgX tonemapping, eye adaptation.
   - Opaque molten material with F0 ≈ 1 − ε.
   - Crust/dross Voronoi lace advected by a flow map.
   - Screen-space fluid (half-res depth, separable narrow-range-clamped bilateral, 2 iterations, max 24 px) for particles only.
   - Tube, CA and heightfield surfaces are real meshes with the same material.
   - ≤3 dynamic glow lights (1 shadowed spot).
   - Heat-haze post at 0.004 UV amplitude.
   - Mip-chain bloom.
8. **Performance targets** (mid laptop, 60 fps):

   | Item | Budget |
   |---|---|
   | CA worker | ≤6 ms per frame for 50k active cells × 6 sweeps |
   | PBF CPU | 4k particles / 4 ms |
   | Marching cubes / surface nets | 64³ every 3rd frame in worker (≈3 ms), transferable ArrayBuffers |
   | GPU molten features | ≈3 ms |
   | GPU sand knockout | ≤20k instanced grains |

9. **Moisture system**: every object gets `moisture`. Preheat drying k = 0.02 /s per 100 K above 100 °C. Steam-eruption impulse ∝ moisture·T/373. Concrete spalling on spills.
10. **Build order**:
    1. MetalDef + enthalpy core.
    2. Crucible heightfield pool + skim/dross RT + blackbody material.
    3. Stream tube + basin handoff.
    4. Open ingot mold (2D heightfield freeze, crystal reveal): first fully satisfying loop.
    5. Voxel CA mold fill + thermal + defects.
    6. Sand-mold Voronoi knockout + burnt sand + surface-nets reveal.
    7. PBF splashes/shot + floor puddles.
    8. Investment/lost-wax and lost-foam variants.
    9. WebGPU MLS-MPM tier, induction stirring, cupola/iron set-piece.
