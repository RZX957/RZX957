# 05 — Material Database (`materials.json`)

The engine reads every property of a metal in Forgeworks from one file: `research/materials.json`. That covers how it heats, how it moves under the hammer, how it glows, how it sparks on the grinder, how it rings on the anvil, how it pours and what it costs. This document explains what is in the file, where the numbers come from, and which numbers are approximate.

> **Sourcing caveat.** Live web access was restricted in this research session. physicallybased.info could not be reached, and searches returned only general spark-testing and archaeology pages. The values here therefore come from expert knowledge of standard references: ASM Handbook Vol. 1/2, MatWeb datasheets, the Copper Development Association, the CRC Handbook (Elements), Naty Hoffman's *Physics and Math of Shading* F0 table, Ashby's *Materials Selection* loss-coefficient charts, the U.S. Bureau of Mines / Navy *Steelworker* spark-testing manuals, and the bladesmithing literature (Verhoeven, *Steel Metallurgy for the Non-Metallurgist*). Every value is a handbook-typical room-temperature figure. Values marked *(est.)* below are engineering estimates for game use. Before shipping, check any number that matters to gameplay balance against a live datasheet. physicallybased.info has to be allowed in the session network settings before its F0 values can be cross-checked.

---

## 1. File structure

```text
{
  _meta:               units, conventions, temperature-dependence curves for steel
  blackbody_reference: { note, entries: [27 rows, 400–3000 °C] }
  temper_color_chart:  { note, entries: [20 rows, 180–370 °C] }
  materials: {
    <id>: { ...all fields... , derived: {...} }
  }
}
```

**25 materials:** `pure_iron`, `wrought_iron`, `mild_steel_1018`, `medium_carbon_1045`, `high_carbon_1095`, `tool_steel_o1`, `tool_steel_d2`, `stainless_304`, `cast_iron_grey`, `aluminum_6061`, `magnesium` (AZ31B), `titanium_ti6al4v`, `copper_c110`, `brass_c260`, `bronze_c932`, `bell_bronze` (bonus: Cu-22Sn, the acoustic showcase), `gold_24k`, `silver_sterling`, `tungsten`, `lead`, `tin`, `zinc`, `nickel`, `damascus_1095_15n20` (composite), `meteoric_iron`.

`gen_materials.js` builds the file (it lives in the session scratchpad; copy it into `tools/` if you want it under version control). The generator computes the following fields so they cannot drift from their inputs:

- `derived.thermal_diffusivity_m2_s = k/(ρ·cp)`. This is the single most important number for the heat solver: how fast heat spreads. Copper (1.1e-4) is about 40× faster than Ti-6Al-4V (2.9e-6), which is why titanium stays white-hot at the tip while the rest is black, and copper heats evenly all over.
- `derived.bar_wave_speed_m_s = sqrt(E/ρ)` for modal synthesis of bars and blades.
- `pbr.baseColor_srgb_hex`, which is the linear F0 converted to sRGB for UI swatches.
- The blackbody chromaticity and luminance columns (see §4).

The JSON was checked with `JSON.parse`. A script also confirmed that every required key is present on every material, that `forging_max_C < solidus_C`, and that `G ≈ E/2(1+ν)` within 12%.

## 2. Field conventions (read before importing)

| Field | Meaning / gotcha |
|---|---|
| `melting_point_C` | **Liquidus** (fully liquid). Alloys also have `solidus_C`. Between the two the metal is "mushy": crumbling at the edges, burning steel. For pure metals the two are equal. |
| `forging_min_C` / `forging_max_C` | The plastic working window. `20` means it can be worked cold (copper, gold, lead). `null` means cast-only (grey cast iron, C932). Where the industrial hot-working window is different, it is in `hot_forging_C`. **Zinc** has a famously narrow 100–150 °C window. It is brittle cold and brittle again above about 210 °C. |
| `hardening_quench` | `water`/`oil`/`air`/`none`. Watch for the inversions. **Copper** quenching does not harden; it only cracks off scale. **304** quenching softens (solution anneal). **Bell bronze** quenching makes it *tougher* (retained β). **6061 / sterling** use quench then age (precipitation hardening; see `solution_treat_C`, `age_C`). These make good "aha" teaching moments in the game. |
| Strength / hardness | Objects keyed by condition: `annealed`, `normalized`, `cold_worked`, `hardened`, `cast`, `quenched`. The gameplay layer can interpolate between `annealed` and `cold_worked` using accumulated plastic strain, with `work_hardening_n` setting the curve (Hollomon σ = Kεⁿ). 304 (n=0.45) and brass (0.49) harden fast under the hammer and need frequent anneals. Lead (≈0.05) never hardens because it recrystallizes at room temperature. |
| `fracture_toughness_MPa_sqrtm` | A number or `{annealed, hardened}`. For very ductile metals (Cu, Au, 304, Ni) K_IC is not strictly valid; the value is a J-equivalent *(est.)*. Use it as a ranking for "will it crack or bend". |
| `ductile_brittle` | Enum: `ductile`, `ductile_anisotropic`, `brittle`, `ductile_annealed_brittle_hardened`, `brittle_when_hardened`, `brittle_cast`, `brittle_cold_ductile_warm`, `ductile_warm_brittle_cold`. `dbtt_C` gives an approximate ductile-to-brittle transition. |
| `emissivity` | `polished`, `oxidized`, sometimes `hot_scale`. Use these for radiative cooling (εσT⁴), which dominates heat loss above about 600 °C. Scaled steel (ε≈0.88) loses heat by radiation roughly 12× faster than polished steel. |
| `oxide` | `colors` is a list of `[label, hex]`, and `forms_at_C` maps stages to onset temperatures. Iron scale (wüstite) starts at about 570 °C and becomes heavy above 900 °C. |
| `temper_colors` | `[temp_C, label, hex]`. Plain-carbon steels share the global chart. D2 is shifted +30 °C because the Cr film grows more slowly. 304, Ti, Cu, brass, Ni and Pb have their *own* heat-tint sequences. They are not temper colours in the metallurgical sense, but the renderer can treat them the same way. |
| `spark` | `carrier_length_rel` and `volume_rel` run 0–1, with wrought iron as the longest stream and 1095 as the densest. `bursts_per_line` and `burst_branches` drive the particle system (§5). |
| `acoustic` | Longitudinal bulk speed of sound plus loss factor η. Decay time **T60 ≈ 2.2 / (f·η)** s, so a 2 kHz mode on hardened 1095 (η=2e-4) rings for about 5.5 s, and the same mode on lead (η=0.03) dies in about 37 ms. |
| `molten` | `shrinkage_pct` is the **linear patternmaker's allowance**. `shrinkage_volumetric_solidification_pct` is the liquid→solid volume change, which sets the size of the riser and pipe cavity. Grey cast iron is **negative** (−1%) because graphite precipitates during solidification and the iron *expands*. That is why it casts so well. |
| `price_usd_per_kg` | Approximate 2025–26 market or retail-bar levels. Gold and silver are volatile (gold ≈ $130k/kg, sterling ≈ $1.5k/kg). Divide by 10–100 for in-game currency so that gold stays aspirational but reachable. |

## 3. Thermal and mechanical data: key insights for the sim

1. **Heat flow drives the feel.** Diffusivity ranges over two orders of magnitude (Ti 2.9e-6 to Ag 1.45e-4 m²/s). With an explicit heat solver on a voxel or tet grid, the stable timestep is Δt ≤ Δx²/(6α). Sub-step copper and silver, or run them implicitly.
2. **Flow stress falls steeply with temperature.** `_meta.temperature_dependence_hints.steel_flow_stress_vs_T` gives multipliers: 1.0 at 20 °C, 0.22 at 800 °C, 0.05 at 1200 °C. That roughly 20× softening is why yellow heat moves metal and red heat bounces the hammer. Use the curve for all steels, and scale non-ferrous metals by homologous temperature T/Tm (Kelvin).
3. **The specific-heat spike at 727–770 °C** (`steel_specific_heat_vs_T_J_kgK`) is the physical cause of *decalescence* and *recalescence*. A cooling blade pauses and briefly brightens as it passes A1. It is the hardening cue smiths watch for, and simulating it is cheap. The Curie point (770 °C, where the magnet stops sticking) is the other classic cue. Both are in `critical_temps_C`.
4. **Hardening logic for steels:** heat to `austenitize_C`, then cool faster than the critical rate for the given `hardening_quench` medium, then `HRC_as_quenched`, then temper by the colour chart. Brittleness follows `fracture_toughness.hardened`. 1095 needs fast oil (water risks cracks), O1 is oil-hardening, and D2 hardens in air. 1018 barely hardens; the game can offer case hardening (`HRC_case_hardened: 60`) instead.
5. **Hot shortness and burning:** wrought iron splits along slag fibres below about 900 °C. Nickel is embrittled by sulfur from a coal fire. Bronze with lead is hot-short. Steel sparkles and "burns" at about 1400 °C (the blackbody label at 1400 says so). High-carbon steel decarburizes when held above about 870 °C. Each of these is a failure mode the game can show visually.

## 4. Blackbody reference: how to use it

There are 27 rows from 400 to 3000 °C. Each row has:

- `perceived_hex`, a hand-tuned colour as smiths describe it in a dim forge: dull red, cherry, orange, yellow, lemon, white. **Use this for albedo and emissive tint on hot metal.**
- `chromaticity_hex`, the normalized Planckian chromaticity (Tanner Helland fit). It is physically correct but looks too saturated or orange at high temperatures because it ignores eye adaptation and highlight bloom.
- `relative_luminance_vs_1000C`, computed by integrating Planck's law against an analytic photopic V(λ) curve. Visible glow rises by **about 12 orders of magnitude** from 500 °C to 3000 °C, and is ×4 from 1000 to 1100 °C. Feed this into HDR emissive intensity, then let tonemapping and exposure handle it. This is how dull red can be invisible in daylight yet dazzling in a dark shop.
- `radiant_exitance_W_m2` (σT⁴), for cooling.

Recommended shader: `emissive = mix(chromaticity, perceived, 0.7) * k * relative_luminance * emissivity(material, oxide)`. Add an "ambient light" slider: in bright daylight the perceived colour should be read about 100 °C cooler, which is why smiths forge in dim shops.

**Aluminium, magnesium, zinc, tin and lead melt below or near the visible-glow threshold.** They give no colour warning before collapse. This is a real hazard and a good gameplay mechanic: provide a soap or marker or charred-pine-stick indicator (`visual_heat_cue`).

## 5. Spark test → particle system

Spark testing is real shop practice. A grinder stream identifies the steel:

| Material | Carrier length | Bursts | Colour | Notes |
|---|---|---|---|---|
| Wrought / pure iron | Longest (1.0) | none | straw | spear-point tips |
| 1018 | 0.9 | single forks | straw-yellow | |
| 1045 | 0.75 | frequent stars | straw-white | |
| 1095 | 0.55 | many secondary and tertiary | white-yellow, bushy | bursts start at the wheel |
| O1 | 0.5 | many fine | white-yellow | W tints the tips |
| D2 | 0.35 | few | orange-red | Cr suppresses bursts |
| 304 | 0.6 | rare forks | straw-orange | thin lines |
| Grey cast iron | 0.25 | small, repeating | dull red to straw | low volume |
| Nickel | 0.2 | none | orange-red | |
| Tungsten | 0.15 | none | dull red | dies almost instantly |
| Titanium | 0.7 | flares | **brilliant white** | the metal itself burns |
| Magnesium | 0.5 | flares | blinding white | fire hazard |
| Al, Cu, brass, bronze, Au, Ag, Pb, Sn, Zn | — | — | — | **no sparks** |

Implementation: each carrier is a ballistic particle with drag and lifetime ∝ `carrier_length_rel`. At a random point along its life (rate ∝ `bursts_per_line`), it spawns `burst_branches` short child rays, which may themselves burst (secondary bursts for 1095). Carbon bursts happen because carbon oxidizes to CO inside the hot droplet, and the CO pressure shatters it. Hence: more carbon, more stars. The sources disagree somewhat on cast iron spark length (Navy manual: medium, very dark red; other sources: short). I chose "short and dull" as the more common shop description.

## 6. PBR optics

F0 values (linear) for Fe, Ti, Ni, Cu, Zn, Au, Al and Ag follow Hoffman's widely used table. Gold provides both `[1.0, 0.766, 0.336]` and the alt `[1.0, 0.71, 0.29]`. The others are derived:

- **Tungsten** (0.50), **lead** (0.63) and **tin** (≈0.81) are computed from the Fresnel normal-incidence reflectance R = ((n−1)²+k²)/((n+1)²+k²) using approximate 550 nm optical constants *(est.)*.
- **304 stainless** is a composition-weighted Fe/Cr/Ni blend (≈0.57) *(est.)*.
- **Grey cast iron** is darkened to 0.45 for graphite *(est.)*.
- **Brass** uses the common `[0.910, 0.778, 0.423]`.
- **Bronzes** and **magnesium** are *(est.)*.

Roughness presets: `polished` (0.03–0.08), `raw` (bar stock or forge surface, 0.3–0.75), `cast` (sand-cast, 0.5–0.85), plus `anisotropy_brushed` (0.6–0.9) for Three.js `MeshPhysicalMaterial.anisotropy`.

**Important:** oxide, scale, rust and patina are *dielectrics* (metalness 0). Blend them as a separate layer driven by the `oxide.forms_at_C` thresholds and time at temperature. Do not tint the metal's F0. Temper colours are thin-film interference, so ideally use `iridescence` with `iridescenceThicknessRange` mapped to temperature (film ≈ 20–80 nm from straw to blue). The hex tables are the fallback. Damascus and meteoric iron carry per-phase etched colours (`etched_layer_A/B_linear`, `etched_kamacite/taenite_linear`), which a pattern texture or SDF layer mask can index.

## 7. Acoustics

Loss factors follow Ashby/Cremer-Heckl orders of magnitude:

- Hardened steel 1–3e-4 (long ring)
- Brass 7e-4
- Copper 2e-3
- Grey cast iron about 0.012 (graphite flakes kill vibration; that is why machine beds and brake rotors are cast iron)
- Lead 0.03 (dead thud)

**Bell bronze** (Cu-22Sn, η≈3e-4) is included as the "musical" metal. Its ring description lists the bell partials (hum, prime, tierce, quint, nominal). For anvil-strike synthesis:

1. Compute bending modes of a bar f_n ∝ (c_bar · t / L²) · β_n² with β = 1.875, 4.694, 7.855…
2. Assign each mode an exponential decay from η.
3. Add a noise transient whose brightness scales with hardness.
4. Reduce Q at high temperature: hot steel sounds dull and "thunky" and starts to ring again as it cools. That is a great cue for "time to reheat".

A delaminated damascus weld should buzz (modelled as a nonlinear contact rattle), which is a real smith diagnostic.

## 8. Molten metal and casting

Viscosities near the melting point are all low, 1.2–7 mPa·s (water is 1.0). Molten metals pour *like water*; what makes them look different is surface tension (0.47 N/m for Pb, 1.87 for Fe) and oxide skins. For SPH/FLIP:

- Aluminium has a wrinkled, persistent oxide skin and barely glows at pour temperature. Render it as a mirror with a crust.
- Copper needs a charcoal cover, and it picks up gas porosity if overheated.
- Brass flares zinc as a blue-green flame with white ZnO smoke ("philosopher's wool").
- Magnesium burns white if exposed.
- Lead and tin show rainbow oxide films.
- Titanium can only be melted in vacuum or cold-wall crucibles.
- Tungsten is never poured; it is made by powder metallurgy.

`pour_temp_C` is typically liquidus + 50 to 150 °C of superheat.

## 9. Special materials

- **Damascus (1095/15N20)** is modelled as a composite. Bulk properties are rule-of-mixtures averages. The `composite` block lists the components, the layer-doubling rule (L = L₀·2ⁿ), the patterns, and the ferric chloride etch. 1095 etches dark; 15N20 stays bright because its 2% Ni resists the etch. Forge-weld window: 1150–1260 °C with borax. The listed failure modes (cold shut, trapped scale, grain growth) can feed the quality scoring.
- **Meteoric iron** is real, with values tuned for gameplay. It is a Fe-Ni octahedrite with 7–10% Ni, kamacite/taenite lamellae and troilite nodules. It has almost no carbon, so it cannot be hardened on its own. It is usually pattern-welded with high-carbon steel ("meteorite damascus"). Prolonged heat above about 700–800 °C homogenizes the Widmanstätten pattern, so a "pattern integrity" meter that decays with time at high temperature is a natural mechanic. Tutankhamun's dagger (≈10% Ni, 0.6% Co, confirmed meteoritic by XRF in 2016) gives the lore hook. A later 2022 study suggested it was forged at relatively low temperature (I could not re-verify that claim this session).
- **Titanium heat-tint and anodize tables** (`temper_colors`, `anodize_voltage_colors`) support a jewellery and anodizing mini-game. In real TIG weld inspection, weld colour is the pass/fail criterion: silver or straw passes, blue is rejected, grey-white is scrap.

## 10. Known uncertainties / TODO for verification

- Solidus and liquidus for O1, D2, 1095 and damascus are approximate (±20 °C). D2's Curie point (740 °C) is *(est.)*.
- K_IC for ductile metals, lead, tin, zinc, magnesium, C932 and bell bronze is *(est.)*. Use it for ranking, not engineering.
- Damping loss factors are order-of-magnitude values. They depend strongly on amplitude, temperature and microstructure.
- Viscosity and surface tension for brass and bronze melts are estimated by interpolation. For steel the values assume low sulfur and oxygen (surface-active S and O can drop γ to about 1.2 N/m).
- Copper, brass and nickel heat-tint onset temperatures depend on time and atmosphere *(est.)*.
- Prices drift. Treat them as relative tiers.
- Spark descriptions are synthesized from the Navy *Steelworker* manual, the Bureau of Mines spark atlas and Wikipedia "Spark testing". The sources partly disagree on cast iron and stainless.

**Sources consulted or recalled:** ASM Handbook Vol. 1 & 2; MatWeb (AISI 1018/1045/1095/O1/D2/304, 6061, C110, C260, C932, Ti-6Al-4V, Nickel 200, AZ31B datasheets); CRC Handbook of Chemistry & Physics (elements; speed of sound; liquid-metal viscosity and surface tension); Copper Development Association alloy data; N. Hoffman, "Physics and Math of Shading" (SIGGRAPH PBS course) F0 table; Ashby, *Materials Selection in Mechanical Design* (loss coefficient charts); NAVEDTRA *Steelworker* Vol. 1 ch. 6 (spark test); Wikipedia "Spark testing", "Shrinkage (casting)", "Tempering (metallurgy)", "Red heat"; Verhoeven, *Steel Metallurgy for the Non-Metallurgist*; Comelli et al. 2016, *Meteoritics & Planetary Science* (Tutankhamun dagger). Web pages reached this session: [Spark testing (Wikipedia)](https://en.wikipedia.org/wiki/Spark_testing), [tpub Steelworker spark test](https://tpub.com/steelworker1/6.htm), [Eos: Pharaoh's dagger meteoritic](https://eos.org/articles/pharaohs-iron-dagger-made-from-a-meteorite-study-confirms).
