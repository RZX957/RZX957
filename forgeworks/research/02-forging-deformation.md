# 02 — Forging, Blacksmithing, Plastic Deformation & Heat Treatment

Implementation-ready brief for the Forgeworks browser engine (Three.js r17x, WebGL2 with optional WebGPU, ES modules).

**Sources.** Web search worked and confirmed the Johnson–Cook constants (Cu, 4340, 2024 Al), the wüstite-above-570 °C scale behaviour and the game-review criticisms. Page fetches to most sites were blocked by the sandbox network. The other numbers come from standard references that I recalled rather than fetched: Misaka–Yoshimoto 1967, Johnson & Cook 1983/1985, Kalpakjian's Hollomon table, Tomlinson & Stringer 1959, Paidassi's iron-oxidation data, Koistinen–Marburger 1959, Hollomon–Jaffe 1945, Andrews 1965, and Hu et al. 2018 (MLS-MPM). Every value marked **~** is an engineering estimate that is fine for a game and calibrated against real smithing practice. Values marked **[tuned]** are game calibrations, not measurements.

---

## 1. Blacksmithing operations: what physically happens and how to model it

### 1.1 Tools and what they do

| Tool | Geometry | Effect | Model hook |
|---|---|---|---|
| Hammer **face** (crowned, R≈150–300 mm crown, Ø35–45 mm) | Nearly flat | Mostly thins the bar. Spread vs elongation depends on bite ratio. Leaves shallow round facets. | Clamp plane with a crowned kernel |
| **Cross peen** (wedge, edge radius ~3–6 mm, perpendicular to handle) | Cylinder | Narrow bite. Peen *across* the bar → elongation (draws out). Peen *along* the bar → spreads width. | Cylindrical kernel. The bite length b is tiny, so the spread coefficient S≈0.15–0.2 |
| **Straight peen** | Cylinder parallel to handle | Same as cross peen, rotated 90° relative to the swing | Same |
| **Ball peen** | Sphere R≈10–15 mm | Dishing, planishing, riveting | Spherical kernel, radial spread |
| **Rounding hammer** | One flat-ish crowned face and one high-crown face | Drawing (high crown) and finishing | 2 kernels |
| **Sledge** (striker, 3.5–7 kg) | Big face | Two-person work, heavy energy | Energy ×4–6 |
| **Set hammer / flatter** (struck tools) | Flat 40–50 mm, sharp or radiused edge | Shoulders, planishing smooth | Flat kernel, high quality bonus |
| **Top/bottom fuller** | Round bar R 5–12 mm | Grooves and necks. Pure elongation. | Cylindrical groove kernel, S≈0.1 |
| **Swage** (top/bottom, swage block) | Half-round, V and hex grooves | Rounds or shapes a section to a die | Cross-section target polygon (morph toward it) |
| **Anvil face** | Hardened flat (~55–60 HRC) | Second die, rebound e≈0.8–0.9 on bare face | Bottom clamp plane |
| **Horn** | Cone, R 15→60 mm | Bending, scrolls, rings. Works as a bottom fuller when drawing. | Bottom cylinder kernel. Bending fulcrum. |
| **Anvil edge** (radiused / sharp) | Corner | Shoulders and offsets ("half-faced blows") | Half-kernel (only part of the bite supported) |
| **Hardy** (in hardy hole) | Wedge | Cuts from below. The smith nicks it and snaps it off. | Notch feature + cut |
| **Hot cut / cold chisel** | Wedge | Cuts from above | Notch feature |
| **Pritchel hole / punch + drift** | Round/oval | Punching (removes a slug), drifting (expands with no material loss) | Hole feature |
| **Mandrel** (cone) | Cone | Truing rings | Spine curvature target |
| **Vise + twisting wrench** | — | Torsion | Roll-angle field θ(s) |
| **Bending fork / scroll tongs** | — | Bends with no blows | Curvature edit |
| **Tongs** (flat, V-bit, wolf-jaw) | — | Hold the work. Their jaws chill it. | Anchor station plus a contact heat sink |

### 1.2 Operations

- **Drawing out**: reduce the section and increase the length. Hit on the far edge or horn with the cross peen, then flatten the ripples with the face. Turn the bar 90° after every 1–3 blows to keep it square. **Classic beginner error: "diamonding".** If the hammer face is not parallel to the anvil, the square section shears into a rhombus. Hitting on the long diagonal fixes it. Going from square to octagon to round is done by hitting the corners at 45°.
- **Upsetting**: compress along the axis to thicken. Heat only the zone to be upset (or quench the rest). Rule: the unsupported hot length must be ≤ 2.5–3 × thickness, or the bar buckles into a kink that has to be straightened.
- **Bending**: localizes where the bar is hottest (lowest flow stress). Smiths dunk part of the bar in water to control where it bends. Outer fibers stretch and thin; inner fibers compress and the section widens there.
- **Twisting**: a square bar heated evenly, gripped in the vise, turned with a wrench. Twist localizes to the hottest zone, and uneven heat gives uneven twist (a visible defect).
- **Punching / drifting**: punch from both sides at yellow heat. Cool the punch between blows to stop it softening and sticking. Punching removes a slug of volume πr²h. Drifting enlarges the hole without removing material, and the cheeks bulge because of volume conservation.
- **Fullering**: a groove that defines a shoulder or a blade fuller ("blood groove"). It is pure elongation.
- **Flattening / planishing**: light, overlapping blows with a flatter or face at low orange to cherry heat. Removes hammer marks and refines the surface. Can be done near black heat for a fine finish, but not on high-carbon steel below ~650 °C.
- **Tapering**: hammer with the bar tilted (or the hammer tilted 5–15°) to make a thickness gradient. Turn 90° and repeat. Finish with a point.
- **Scrolling**: start with a tapered end and curl the tip over the anvil edge. The spiral is formed over the horn or with scroll tongs, using curvature that increases toward the tip.
- **Forge welding**: clean the surfaces, flux them at ~800–900 °C (anhydrous borax melts at ~743 °C and dissolves FeO into a fluid glassy slag), then bring to **welding heat**: ~1250–1300 °C for mild steel and wrought iron, ~1150–1200 °C for high-carbon steel, which burns at a lower temperature. Cues: "sweating" or "wet"-looking surface, bright yellow-white color. Above ~1300–1350 °C, **sparkler-like sparks** come off the steel; it is *burning* (iron oxidizing, carbon bursts), which is an overheat warning. Set the weld with **light, fast blows** that squeeze out molten flux/slag in a spray of orange droplets, then hit harder. A weld struck too cold gives a **cold shut**, a delamination that opens later during bending, twisting or quenching.
- **Pattern welding (Damascus)**: typical stack is 1084 or 1095 (dark after etch) with 15N20 (2% Ni, bright after etch), 5–9 layers alternating with the same steel on both outer faces. Each fold or cut-and-restack multiplies the count. With N_cut pieces and the outer layers being the same steel, the visible count is `L' = N_cut·L − (N_cut − 1)` (merged outer layers). With unlike outer layers, `L' = N_cut·L`. Typical sequence with folding: 7 → 13 → 25 → 49 → 97 → 193 → 385. Restacking in 4: 7 → 25 → 97 → 385. Layer thickness = billet thickness / L. At 300+ layers in a 6 mm blade (< 20 µm), the pattern blurs and carbon diffusion begins to smear it [physical limit ~ 1000+ layers]. Manipulations: **twist** (rope/star), **ladder** (cut or press grooves, then grind flat), **raindrop** (drill dimples), **W / feather / mosaic** (restack in other orientations). The pattern only shows after grinding plus an etch in ferric chloride (FeCl₃).

### 1.3 Hammer blow energetics

- Hand hammer: m = 0.9–1.8 kg, impact speed v ≈ 5–10 m/s, so **E = ½mv² ≈ 12–90 J** (typical good blow ≈ 40 J). Sledge: 4–6 kg at 8 m/s → 130–200 J. Treadle or power hammer: 100 J to several kJ.
- Fraction delivered to the work (anvil mass M ≫ m): `η_anvil = M/(M+m)` ≈ 0.99 for a 100 kg anvil. Other losses are rebound (hot steel e≈0.1–0.2, cold steel e≈0.5, bare anvil e≈0.85), friction and noise. **η ≈ 0.6–0.75 hot, 0.3–0.5 cold** [tuned].
- Flat-die forging force: `F = σ_f · A_c · Q`, where Q = 1 + μ·b/(3h) is the friction factor (μ≈0.3 hot with scale; Q≈1.05–1.3 for bars).
- **Per-blow reduction** (work = force × displacement): `Δh = η·E / (σ_f · A_c · Q)`.
  Example: 20×20 mm bar, face contact 20×30 mm (A_c = 6·10⁻⁴ m²), σ_f = 90 MPa at 1100 °C, E = 40 J, η = 0.7 → F = 54 kN → Δh ≈ 0.5 mm per blow (2.5%). The same blow with the cross peen (contact ~20×6 mm) gives Δh ≈ 2.5 mm locally, which is why peens draw fast. The same face blow at 800 °C (σ ≈ 200 MPa) gives 0.23 mm, and cold (σ ≈ 450 MPa) gives 0.1 mm with heavy rebound. **Gameplay: hot work moves 4–8× more metal per blow than red-heat work.**
- **Adiabatic heating**: `ΔT = β·σ·Δε/(ρc)`, β ≈ 0.9. Hot, it is negligible (~1 K per blow). Cold mild steel with σ = 450 MPa and Δε = 0.1 gives **~10 K per blow**: fast heavy blows on thin rod can bring it to a dull red, a real smith's party trick. Model it; it is free.

### 1.4 Work hardening, cracking, temperature abuse

- **Cold work hardening** (Hollomon `σ = K·εⁿ`; K, n from Kalpakjian): annealed mild steel K = 530 MPa, n = 0.26. Annealed copper K = 315, n = 0.54. 70/30 brass K = 895, n = 0.49. 1100-O aluminum K = 180, n = 0.20. 6061-O K = 205, n = 0.20. 304 stainless K = 1275, n = 0.45. Ti CP K ≈ 1000, n ≈ 0.15.
- **Hot work**: above the recrystallization temperature (T_rx ≈ 0.4–0.6 T_m [K]), dynamic and static recrystallization erase the accumulated strain. Hot work leaves no hardening; it refines grain if finished cool.
- **Cracking when forged too cold**:
  - High-carbon steel below ~650–700 °C (no visible color in daylight) gets edge cracks and cracked points.
  - Mild steel in the **blue-brittle range of 200–400 °C** (dynamic strain aging) cracks if forged there.
  - **Wrought iron** splits along its slag fibers below ~900 °C ("alligator mouth" ends).
  - Tin bronze and leaded brass are **hot-short**: they crumble if struck hot, so they are worked cold and annealed.
  - Aluminum near its solidus (>~550 °C for 6061) crumbles.
  - Titanium below ~800 °C cracks and galls.
- **Overheating**: grain growth in high-carbon steel above ~1100–1150 °C, fixed by normalizing cycles. Burning (sparks, crumbly grain boundaries) happens above ~1250 °C for 1095 and ~1350 °C for mild steel and cannot be fixed. The game should cut the piece off and mark it as scrap.

---

## 2. Forging windows and color by temperature

### 2.1 Forging windows (°C)

| Metal | Start / max | Finish / min | Weld | Notes |
|---|---|---|---|---|
| Mild steel 1018/A36 | 1260 | 870 (OK to ~800) | 1260–1340 | Avoid 200–400 (blue brittle). Very forgiving. |
| 1045 medium carbon | 1200 | 850 | 1230 | Water/brine hardening |
| 1084 / 1080 | 1150 | 815 | 1200 | Ideal beginner knife steel. Oil quench. |
| 1095 / W1 | 1100 (never >1150) | 815 | 1150–1200 | Shallow hardening. Water or fast oil. |
| 5160 spring | 1150 | 870 | 1200 | Oil, tough |
| O1 | 1065 | 845 | (canister) | Oil, slower TTT |
| D2 | 1065 | 925 | no | Red-hard and stiff. Air hardening; cracks easily. |
| 304 stainless | 1200–1260 | 925 | no (oxide) | ~2× the flow stress of carbon steel. Non-magnetic. |
| 410/440C stainless | 1150 | 925 | no | Air hardening |
| Wrought iron | 1250–1350 | 950 | 1300–1400 | Must work near welding heat or it splits. Fibrous slag gives a "woodgrain" etch. |
| Copper | 750–950 | ~500 (or cold) | — | Usually worked cold and annealed at 500–650 °C then quenched; does not harden on quench. Melts at 1085. |
| Silicon bronze C655 | 875 | 700 | — | Hot forgeable |
| Aluminum bronze C630 | 925 | 815 | — | |
| Tin/phosphor bronze, 70/30 brass | — | cold only | — | Hot-short. Anneal at 500–650. |
| Forging brass C377 (60/40) | 800 | 650 | — | Zinc fumes (white ZnO smoke) above ~900 |
| Aluminum 6061 | 480 | 400 | — | No glow cue at all. Melts at 582–652. |
| Ti-6Al-4V | 980 | 870 | — | Stay below the β-transus (~995). Above 1000, oxygen pickup forms α-case. Low conductivity keeps heat local. |
| CP titanium | 900 | 760 | — | |

### 2.2 Classic smith's color chart (seen in a dim shop; daylight shifts every color down ~one step)

| °C | °F | Name |
|---|---|---|
| 400–480 | 750–900 | Faint red, visible only in darkness |
| 525 | 977 | Draper point: first visible glow |
| 565 | 1050 | Blood red / dark red |
| 635 | 1175 | Dark cherry |
| 675 | 1250 | Medium cherry |
| 745 | 1375 | Cherry / full red (~ quench zone for 1084) |
| 845 | 1550 | Bright red |
| 900 | 1650 | Salmon / red-orange |
| 940 | 1725 | Orange |
| 995 | 1825 | Lemon / yellow-orange |
| 1080 | 1975 | Light yellow (prime forging heat) |
| 1205 | 2200 | White-yellow |
| 1260–1315 | 2300–2400 | White: welding heat |
| >1315 | >2400 | Sparkling white: burning |

Render the glow from Planck's law, not from the chart. The chart is used only for UI and tooltips. Bake a 1D LUT from 300 K to 1900 K. For each T, integrate `B(λ,T)·CIE x̄ȳz̄` over 380–780 nm, convert XYZ to linear sRGB, and keep the luminance as an unnormalized scalar so that the glow brightens by orders of magnitude (~T¹⁰ in the visible band near 900 K). Multiply by emissivity (oxidized steel 0.8, polished 0.3). Apply tone mapping and exposure afterward; a dim-shop auto-exposure is what makes cherry read as cherry.

---

## 3. Scale and decarburization

- **Iron oxide layers** above 570 °C: wüstite FeO (~90–95% of the thickness, inner layer), magnetite Fe₃O₄ (~4–8%), hematite Fe₂O₃ (~1%, outer reddish film). Below 570 °C no FeO forms and growth is about 10–100× slower.
- **Parabolic growth** (Paidassi-type, iron in air): `x² = k_p·t`, with `k_p = 6.1 cm²/s · exp(−167 kJ·mol⁻¹ / RT)`.
  - 700 °C: ~14 µm after 5 min.
  - 900 °C: ~80 µm after 5 min.
  - 1200 °C: ~0.45 mm after 5 min (real forge fires are partly reducing; multiply by 0.3–1.0 depending on the fire-atmosphere setting).
  - Above ~1000 °C with airflow, growth becomes linear.
  - Industrial reheating loses **1.5–3% of the metal mass** as scale.
- **Flaking** (the satisfying part): FeO is brittle and has a different thermal expansion from steel. On a blow, if the local scale thickness x > ~20 µm and the contact pressure is above ~30 MPa, the scale under and around the contact spalls (contact patch × 1.2–1.5). Each flake is 1–8 mm across, `thickness = x`. Flakes are glowing at the bar temperature and cool to black within ~0.3–1 s (they are thin, so they lose heat fast). They are ejected at 1–4 m/s with high spin.
  - **Wet anvil / wet hammer trick**: a film of water flashes to steam under the blow and blasts the scale off with a loud crack. Make this an unlockable tool (a water brush) with a pop sound and a steam puff.
  - Scale also sheds on quench (thermal shock) and with a wire brush.
  - Scale that is *not* removed gets hammered in, leaving **scale pits** (a surface-quality penalty).
- **Copper fire scale**: red Cu₂O and black CuO. Quenching makes it crackle off, revealing pink metal. Titanium: straw/blue/purple oxide at 300–600 °C, whitish α-case above 1000 °C.
- **Decarburization**: carbon diffuses out of the surface. `depth ≈ 2√(D·t)`, with `D_C(γ) = 2.3·10⁻⁵ m²/s · exp(−148 kJ/mol / RT)`. 900 °C for 10 min → ~0.12 mm. 1200 °C for 10 min → ~0.56 mm. A decarburized skin stays soft after the quench ("file skates on the core but bites the surface"), so it has to be ground off. Track it per station as a scalar depth.

---

## 4. Heat treatment

### 4.1 Critical points

- Ac1 = 727 °C (eutectoid). Ac3 for hypoeutectoid steel ≈ 910 − 203√C (wt%) °C (the Andrews formula also has alloy terms).
- **Curie point 770 °C**: steel stops attracting a magnet. Smith's rule for 1084/1095: "nonmagnetic plus one more heat" ≈ 800–815 °C, then quench. Make the **magnet tool** a real mechanic (stick or no-stick, with a click sound).
- **Decalescence / recalescence**: as a bar is heated through A1, the α→γ transformation absorbs ~75–80 kJ/kg, so the color stalls and a darker "shadow" zone crawls along the bar. On cooling, a 1084 bar visibly **brightens** for a moment near 700 °C. Model it with the enthalpy method: add latent heat spread over 720–760 °C to c_p (c_p peak ≈ 1.5–3 kJ/kg·K over that band). This is free, real, and impressive.

### 4.2 Quenching

**Three stages for liquid quenchants:**
1. Vapor blanket (Leidenfrost film): slow. h ≈ 200–800 W/m²K.
2. Nucleate boiling: fastest. h peaks at ~10–20 kW/m²K for water, ~2.5–4 kW/m²K for oil.
3. Convection: h ≈ 1–2 kW/m²K for water, ~300 W/m²K for oil.

| Medium | Grossmann H | Vapor→boil transition | Peak h (W/m²K) | Sound / visual |
|---|---|---|---|---|
| Still air | 0.02 | — | 15–30 + radiation | Silent, slow fade |
| Still oil (canola, ~55 °C) | 0.25–0.3 | ~600 °C | 2,500 | Hiss and bubble. **Surface flare-up flames** when the blade breaks the surface. Smoke. |
| Fast quench oil (Parks 50) | 0.5–0.7 | ~700 °C | 4,000 | Same, shorter |
| Water 20 °C | 1.0 | ~450–550 °C | 15,000 | **Steam burst**, violent boil, roar, then gurgle |
| Brine 5–10% NaCl | 2.0 | none (salt crystals break the film) | 20,000+ | Sharp crackle, very fast |
| Hot water 60 °C+ | 0.2–0.4 | low (stable film) | — | Long vapor jacket; unreliable |

**Phase model per node** (station × 3 radial nodes):

- **Pearlite** via a TTT C-curve with Scheil additivity:
  - Curve: `τ_p(T) = τ_nose · exp(((T − T_nose)/w)²)`, with T_nose ≈ 550 °C and w ≈ 110 °C. The curve applies between A1 and Ms.
  - Accumulate `S += dt/τ_p(T)` and set the pearlite fraction `X_p = 1 − exp(−0.7·S³)`.
  - Nose times τ_nose (s) [~]: 1045: 0.5; 1084: 0.8; 1095: 1.0; 15N20: 3; 5160: 5; 52100: 8; O1: 15; A2: 1800; D2: 3000.
- **Martensite** below Ms via Koistinen–Marburger: `f_m = (1 − X_p)·(1 − exp(−0.011·(Ms − T)))`. Ms: 1045 ≈ 340 °C, 1084 ≈ 220 °C, 1095 ≈ 210 °C, O1 ≈ 220 °C, 5160 ≈ 260 °C. Andrews: `Ms = 539 − 423C − 30.4Mn − 17.7Ni − 12.1Cr − 7.5Mo`, which underestimates for C > 0.8.
- **As-quenched martensite hardness**: `HRC_m ≈ min(66, 20 + 60·√C)` → 0.2 C: 47, 0.45 C: 60, 0.6+ C: 65–66. Fine pearlite: 30–40 HRC. Coarse pearlite or annealed: ~10–20 HRC equivalent. Overall hardness = mix by phase fraction, minus a decarburization penalty at the surface.
- **Through-hardening**: water-hardening steels (1095/W1) are shallow hardening. A section thicker than ~12 mm keeps a soft pearlitic core, which is real and is what makes hamons possible.

**Quench defects:**
- **Volume change**: austenite→martensite expands **~3–4% by volume (~1–1.3% linear)** at high carbon. Asymmetric transformation bends the blade.
  - Katana water quench with the spine clay-coated: the edge first contracts thermally, so the tip **dips toward the edge**. The edge then transforms and expands, so the blade **sweeps back toward the spine (sori)**. Typical sori is 15–25 mm over a 700 mm blade. Model it as a curvature increment `Δκ = (ε_edge − ε_spine)/width` per station over time, and animate it; it looks magical.
  - Thin, uneven blades warp randomly in oil (κ noise ∝ thickness asymmetry).
- **Quench cracking**: risk rises with carbon (> 0.6), quench severity (water/brine), section changes (thickness ratio > 2 between adjacent stations), sharp re-entrant corners or scribe marks, coarse grain (overheated), and a too-thin edge (< 0.4 mm) at quench. The **"ting"** of a quench crack can come during or several seconds after quench: play a high, short metallic ping, then reveal the crack. Formula [tuned]: `p = sev·max(0,C−0.5)·2 · (1+grainCoarse) · (1+2·max(0,ratio−2)) · (edgeThin<0.4?2:1)` per station, rolled once on Ms crossing, combined with `p *= (ΔT_surface-core at Ms)/300`.

### 4.3 Tempering

- **Hollomon–Jaffe**: `P = T_K·(20 + log10 t_h)`. Hardness drops roughly linearly with P. For 1095 quenched at 66 HRC [~]: 1 h at 150 °C → 64; 200 °C → 62; 260 °C → 59; 315 °C → 56; 370 °C → 53; 425 °C → 50; 540 °C → 44; 650 °C → 33.
  - Implementation: precompute `HRC_temper(P)` piecewise per steel and take `HRC = min(HRC_current, HRC_temper(P_max_reached))`. To make P additive over time, use an equivalent-time accumulation: `t_eq` at the current T.
- **Temper colors** (oxide film thin-film interference on bright, cleaned steel):

| °C | °F | Color | Approx HRC (1095) | Use |
|---|---|---|---|---|
| 200 | 390 | Faint / pale straw | 63–64 | Razors, scalpels |
| 220 | 430 | Light straw | 62–63 | Scrapers, lathe tools |
| 240 | 460 | Dark / full straw | 60–61 | Knives, punches, drills |
| 255 | 490 | Brown / bronze | 58–59 | Taps, axes, hammer faces |
| 265 | 510 | Brown-purple ("peacock") | 57 | Wood chisels |
| 275 | 530 | Purple | 55–56 | Cold chisels, surgical tools |
| 290 | 550 | Dark purple / violet | 54 | Axes |
| 300 | 570 | Full / dark blue | 50–52 | Springs, saws |
| 320 | 610 | Light / pale blue | 48–50 | Springs |
| 340 | 640 | Grey-blue | 46 | |
| 370 | 700 | Grey (colors gone) | 43–45 | |

- **Film model** [tuned to the chart at ~60 s exposure]: `d_nm = 2754 · exp(−2065/T_K) · √(t_s/60)`. This gives ~35 nm (pale straw) at 200 °C, ~50 nm at 240 °C, ~75 nm (blue) at 300 °C and ~111 nm at 370 °C after 1 min.
  - Color comes from three-layer Airy interference: `r = (r01 + r12·e^{2iδ})/(1 + r01·r12·e^{2iδ})`, with `δ = 2π·n1·d·cosθ1/λ`, n_oxide ≈ 2.4 + 0.1i and n_Fe(550 nm) ≈ 2.87 + 3.35i.
  - Bake a 2D LUT (d 0–150 nm × view angle) to RGB on the CPU at startup using a spectral integration with CIE curves.
  - Because d grows like √t, **longer at a lower temperature gives the same color**, which is physically right.
- **Color-run tempering**: heat the spine with a torch or a hot bar and watch the colors run toward the edge; quench to stop them. Supported directly by the 1D conduction model plus a per-station film thickness.

### 4.4 Annealing, normalizing, hamon

- **Full anneal**: 30–50 °C above Ac3 (hypoeutectoid) or above Ac1 (hypereutectoid), then a very slow cool (furnace, vermiculite or wood ash, < 30 °C/h) → soft coarse pearlite, ~12–20 HRC.
- **Normalize**: ~55 °C above Ac3/Acm, then air cool. Smiths do **3 cycles at decreasing heats (900 → 815 → 760 °C)** to refine grain after forging. Grain model: growth above ~1000 °C as `d² − d₀² = k·t·exp(−Q/RT)`. Each pass through Ac3 multiplies d by ~0.6, down to a floor.
  - **Fracture grain test**: snap a hardened sample. Fine grain shows a satin grey; coarse grain shows glittering crystals. A great reward or diagnostic moment.
- **Stress relief**: 600–650 °C. **Copper anneal**: dull red, then quench or air cool; the strain resets to 0.
- **Differential hardening / hamon**:
  - Clay ~3–5 mm thick on the spine, ≤ 0.5 mm on the edge, with optional "ashi" lines of clay across the edge.
  - Clay lowers the spine's surface h by ~5–10× and adds insulation, so the spine misses the TTT nose and becomes pearlite (~40 HRC) while the edge becomes martensite (~64 HRC).
  - The **hamon line** is the contour where f_m = 0.5. It shows after polish and etch: a frosty white boundary (nie/nioi).
  - Render it from the per-texel martensite fraction (a 2D N×K texture) with a noise-perturbed threshold.
  - Edge quench (dip only the edge in oil) and torch-hardening are the same model.

---

## 5. Mechanics math

### 5.1 Volume conservation, true strain

- Volume is conserved: `ε_h + ε_w + ε_l = 0`, with `ε = ln(L1/L0)` (true strain). True stress = F/A_current.
- Equivalent strain for flat-die compression with spread coefficient S (ε_h = ln(h1/h0) < 0): `ε_eq = (2/√3)·|ε_h|·√(1 − S + S²)`.
- **Spread rule** (Tomlinson & Stringer 1959, flat dies, bite b along the bar, width w0): `S = ln(w1/w0)/ln(h0/h1) = 0.14 + 0.36(b/w0) − 0.054(b/w0)²`. b/w = 0.25 → 0.23; 0.5 → 0.31; 1 → 0.45; 2 → 0.65; 3 → 0.73 (clamp S ≤ 0.8). Then `ln(l1/l0) = (1 − S)·ln(h0/h1)`. **This one formula makes peen orientation, face vs peen, and bite size all matter, exactly like real smithing.**

### 5.2 Flow stress

**Hot steel** (austenite, T > ~850 °C), Misaka–Yoshimoto 1967:

```
σ_f [kgf/mm²] = exp(0.126 − 1.75C + 0.594C² + (2851 + 2968C − 1120C²)/T_K) · ε^0.21 · ε̇^0.13      (×9.81 → MPa)
```

At C = 0.2, ε = 0.2, ε̇ = 10 s⁻¹: 900 °C → 140 MPa; 1000 → 112; 1100 → 92; 1200 → 78; 1300 → 67. At C = 0.95: 900 °C → 184 MPa; 1100 → 103. Hot strain-rate sensitivity is high (m ≈ 0.13–0.2): a fast blow is "stiffer" than a squeeze.

**Johnson–Cook** (good for cold and warm work; poor across the α/γ transformation and with recrystallization):

```
σ = (A + B·εⁿ)(1 + C·ln ε̇*)(1 − T*^m),   T* = (T − T_room)/(T_melt − T_room),  ε̇* = ε̇/1 s⁻¹
```

| Material | A MPa | B MPa | n | C | m | T_melt K |
|---|---|---|---|---|---|---|
| OFHC copper | 90 | 292 | 0.31 | 0.025 | 1.09 | 1356 |
| Cartridge brass | 112 | 505 | 0.42 | 0.009 | 1.68 | 1189 |
| Armco iron | 175 | 380 | 0.32 | 0.060 | 0.55 | 1811 |
| AISI 1045 (Jaspers 2002) | 553 | 601 | 0.234 | 0.0134 | 1.0 | 1733 |
| 4340 steel | 792 | 510 | 0.26 | 0.014 | 1.03 | 1793 |
| 2024-T351 Al | 265 | 426 | 0.34 | 0.015 | 1.0 | 775 |
| 6061-T6 Al (literature varies a lot) | 324 | 114 | 0.42 | 0.002 | 1.34 | 925 |
| Ti-6Al-4V | 1098 | 1092 | 0.93 | 0.014 | 1.1 | 1878 |
| Nickel 200 | 163 | 648 | 0.33 | 0.006 | 1.44 | 1726 |

**JC damage** (fracture strain): `ε_f = [D1 + D2·exp(D3·σ*)]·[1 + D4·ln ε̇*]·[1 + D5·T*]`, where σ* = mean stress / von Mises (triaxiality). 4340: D = 0.05, 3.44, −2.12, 0.002, 0.61. OFHC Cu: 0.54, 4.89, −3.03, 0.014, 1.12. Damage accumulates as `D += Δε_eq/ε_f` and the material cracks at D ≥ 1.

**Engine recommendation**: use a **per-metal tabulated σ_f(T) LUT** at ε̇ = 10 s⁻¹ (Misaka for steels above 850 °C, JC or Hollomon below T_rx). Multiply by `(ε̇/10)^m_sr` (m_sr = 0.15 hot, 0.02 cold) and by the work-hardening factor `(1 + ε_acc/ε_ref)^n` below T_rx. The tables are in §8.

### 5.3 Bending and springback

- Plastic moment (rectangular w×h): `M_p = σ_f·w·h²/4`. Round bar of diameter d: `M_p = σ_f·d³/6`.
- A blow of energy E over the horn or anvil edge gives a rotation `Δθ = η·E/M_p`, distributed over the stations within ~1–2 h of the fulcrum, weighted by compliance `c_i = 1/σ_f(T_i)`.
- Springback (Kalpakjian): `R_i/R_f = 4(R_i·Y/(E·t))³ − 3(R_i·Y/(E·t)) + 1`, so `θ_f = θ_i·(R_i/R_f)`.
  - Hot: Y/E ≈ 90 MPa / 120 GPa → negligible springback (correct; hot bends stay put).
  - Cold mild steel: Y/E ≈ 0.0012, which is noticeable for large radii.
  - E(T) for steel: 210 GPa at 20 °C, 190 at 400, 150 at 700, 120 at 1000.

### 5.4 Heat: radiation, convection, conduction

**Energy balance per station** (length Δs, area A, perimeter P):

```
ρ·c_p(T)·A·∂T/∂t = ∂/∂s(k·A·∂T/∂s) − P·[ε·σ_SB·(T⁴ − T∞⁴) + h(T − T∞)] + q_forge·P_exposed + q_adiabatic − q_contact
```

- σ_SB = 5.67·10⁻⁸. Air: h ≈ 10–25 W/m²K. Anvil and tong contact during a blow: h_c ≈ 2,000–5,000 W/m²K for ~5–20 ms per blow, applied to the bottom face (anvil chill).
- **Check**: a 20 mm square bar at 1100 °C loses ~161 kW/m² by radiation (ε = 0.8) plus ~15 kW/m² by convection, so dT/dt ≈ −7 K/s initially. That gives about 60–80 s from yellow to cherry, which matches real "working heats". A 6 mm bar cools ~3.3× faster.
  - Biot number `h_eff·(h/2)/k ≈ 0.03` → a lumped cross-section is fine in air. In a **water quench** (h = 15 kW/m²K) the Biot number is ~2.5, so radial nodes are needed (3 per station).
- **Properties [~]**:
  - Steel: ρ = 7850; k = 50 (20 °C) → 30 (800 °C+); c_p = 450 (20 °C) → 650 (900 °C), plus a latent spike at 720–760 °C.
  - Copper: ρ = 8960, k = 390, c_p = 385, ε = 0.6–0.8 oxidized.
  - Al 6061: 2700, 170, 900, ε = 0.1–0.2. Aluminum barely radiates, so it cools mostly by conduction into the tongs and anvil.
  - Ti-6Al-4V: 4430, 7, 560, ε = 0.4–0.6. Heat stays local.
  - Brass: 8500, 110, 380. Bronze: 8800, 50, 380. Wrought iron: 7700, 55, 460.
- **Solver**: backward Euler with the Thomas (tridiagonal) algorithm, which is unconditionally stable and O(N). The explicit stability limit `dt ≤ Δs²/(2α)` is 0.34 s for steel at Δs = 2 mm but only 0.018 s for copper, so use the implicit solver. Linearize radiation as `h_rad = εσ(T² + T∞²)(T + T∞)` each step.
- **Forge**: coal or gas fire flux q_forge ≈ 100–300 kW/m² (adjustable by the bellows, with ~1–3 s of lag). Fire zone profile: a Gaussian along x with σ ≈ 40–60 mm. Fire max ≈ 1300–1400 °C (gas) and up to 1500 °C with coal and a strong blast; at that point show **burning sparks** if T_bar > T_burn.
- **Ballpark times**: heating a 20 mm bar to forging heat takes ~2–4 min in a gas forge. Air cooling from forging heat to black (~500 °C) takes ~3–4 min.

---

## 6. Real-time deformation algorithms (browser)

Requirements: a bar or billet up to ~1 m long and 5–40 mm thick. Up to ~3,000 blows per item. Volume must be conserved visibly (drawing out lengthens the bar). Blade edges thin down to 0.3 mm. Twists, bends, scrolls, holes, folds. 60 fps on integrated GPUs.

| Method | Volume conservation | Large plastic strain (3–10× length) | Thin edges | Holes / topology | Cost / hit | Verdict |
|---|---|---|---|---|---|---|
| (a) Vertex displacement with radial falloff kernels | Must be faked by redistribution | Triangles stretch ×3 and need remeshing | OK | No | <0.5 ms | Good for **detail** (hammer marks), bad as the core |
| (b) Voxel/SDF + marching cubes / surface nets | Needs SDF advection; leaks and drifts | OK (grid is Eulerian) | **Bad**: an edge thinner than a voxel disappears (needs 0.25 mm voxels → 4000×160×160) | Yes | 2–10 ms per dirty 16³ chunk (worker) | Good for chisel and punch "sculpt" modes; wrong for blades |
| (c) Lattice FFD | Not conserved | Smooth only | — | No | trivial | Good for global bend and twist only |
| (d) XPBD tets with volume constraints and plastic rest-shape update | Good (det F = 1 constraint) | Tet quality collapses and needs remeshing | Needs fine tets | Hard | 2–8 ms (10k tets × 10 iterations, WASM) | Expensive and fragile under the large strains forging needs |
| (e) Shape matching (Müller 2005) with plasticity | Approximate | Blobby | Poor | No | Cheap | Gummy look; reject |
| (f) MLS-MPM (Hu et al. 2018) with von Mises plasticity, on WebGPU | Good (J tracking) | **Excellent** | Needs ≥ 2–3 particles across the edge | Yes (fracture natural) | 5–12 ms per frame for ~100k particles × 15–30 substeps on a desktop GPU. Needs an atomic-float workaround (fixed-point i32) and surface reconstruction (screen-space or MC). | "Clay mode", molten metal and casting showcase; WebGPU-only optional tier |
| (g) **Lagrangian spine + star-shaped cross-sections (swept generalized cylinder)** | **Exact by construction** (mass per station) | **Exact**: stations stretch, then split | **Excellent** (cross-section polygon resolution is independent of length) | Through features (decals, discard) | **<0.5 ms per blow, <1 ms remesh** | **Recommended core** |

**MLS-MPM von Mises return mapping** (for the optional tier; replaces the snow-like singular-value clamp of the 88-line code):

```
// per particle after F = (I + dt*C) * F
[U, Σ, V] = svd3(F); ε = log(Σ); tr = ε.x+ε.y+ε.z; εd = ε - tr/3;
dγ = length(εd) - σy(T,εp)/(2μ);
if (dγ > 0) { ε -= dγ * εd/length(εd); εp += dγ; }       // plastic flow, volume preserved
F = U * diag(exp(ε)) * Vᵀ;
// stress: Kirchhoff τ = U(2μ ε + λ tr(ε) I)Uᵀ  (Hencky); use soft μ (~1e5–1e6 scaled), dt ~ 1e-4
```

Its temperature dependence comes from `σy(T)` (the same LUT). It produces the "metal is clay when hot" feel, but the surface looks blobby without an expensive reconstruction, which is why it is not the core.

### 6.1 Recommended core: the `ForgedBar` (Lagrangian station model)

**Data (struct-of-arrays, Float32Array, capacity N_max = 1024 stations, K = 48 radial samples):**

```js
class ForgedBar {
  n;                     // active stations
  mass;   // [N]   kg of material per station (Lagrangian: conserved)
  ds;     // [N]   current length of station segment (m) = mass/(ρ·area)
  r;      // [N*K] radial distance of cross-section sample k at angle θk = 2πk/K (local frame, centroid-relative)
  area;   // [N]   cached polygon area
  qRel;   // [N*4] relative rotation quaternion station i-1 → i (bend + twist live here)
  T;      // [N*3] temperature: surface, mid, core nodes (K)
  eps;    // [N]   accumulated equivalent plastic strain (below T_rx)
  dmg;    // [N]   ductile damage 0..1
  scale;  // [N*K] scale thickness (µm) per surface texel
  decarb; // [N]   decarb depth (mm)
  phase;  // [N*3*4] austenite, pearlite, martensite, scheilSum
  hrc;    // [N*K] surface hardness (for hamon/edge readouts)
  film;   // [N*K] temper oxide film (nm)
  layerU; // [N*K] Damascus layer coordinate (0..1 across original stack axis), advected with r
  weldQ;  // [N]   forge-weld quality 0..1 (for folded/stacked regions)
  features; // [] holes, notches, cracks, cold shuts: {type, sMaterial, angle, radius, depth}
}
```

The **material coordinate** of station i is its cumulative mass fraction, which never changes. Every texture (scale, hamon, Damascus, hammer marks) is indexed by (mass fraction, θ). As a result, **marks stretch when drawn out**, exactly like reality.

**Per-blow algorithm (`applyBlow(tool, hitWorld, dirWorld, E)`):**

1. **Locate.** Project the hit point onto the spine, giving station range [i0, i1] covered by the tool footprint (face: crown radius → contact half-length `a = √(2·R_crown·δ)` with a minimum of 8 mm; peen: `a = √(2·r_peen·δ)` along the peen's short axis).
2. **Local frame.** Transform the strike direction d and tool axis into each station frame, giving angle φ_i. Compute the extents of the polygon along d (`h_i`) and perpendicular to it (`w_i`). Determine the support: anvil face (flat bottom clamp), horn (cylinder bottom kernel), edge (half support), or nothing (the bar overhangs, so it is a bend instead; go to step 9).
3. **Flow stress.** `σ_i = LUT(metal, T_surface/mid avg) · (ε̇/10)^m · hardening(eps_i)`, with ε̇ ≈ v_hammer/h_i.
4. **Kernel.** `K_i ∈ [0,1]` = tool profile overlap at station i (face: crowned parabola; peen: narrow cosine).
5. **Solve the reduction** from the energy balance: `Δh_max = η·E / (Q·Σ_i σ_i·w_c,i·ds_i·K_i)`, then `Δh_i = min(Δh_max·K_i, 0.35·h_i, h_i − h_min)`.
6. **Cross-section update** (per station, O(K)):
   - (a) **Clamp.** Rotate the samples into the strike frame (y along d). Clamp `y ≤ y_max − Δh_i` (top tool) and, if supported, `y ≥ y_min + 0·…` (the anvil is already flat under it). If the hammer is tilted by α, the clamp line is tilted too, which makes the rhombus "diamonding" emerge naturally. A peen or fuller clamps to a circle; a swage clamps to its die polygon.
   - (b) **Spread.** Compute `S` from b/w (Tomlinson–Stringer, §5.1), `ε_h = ln(h/(h−Δh))` and target area `A_t = A_old·exp(−(1−S)·ε_h)`. Scale the x coordinates (perpendicular to d) by `f = A_t / A_clamped` (area is linear in x-scale). The flats widen and the round sides keep their shape.
   - (c) Convert the samples back to polar `r[k]` by re-sampling the polygon at fixed θk (ray–polygon intersection, K² worst case; use a monotone sweep in O(K)).
   - (d) **Mass conservation**: `ds_i = mass_i/(ρ·A_t)`. The bar lengthens.
7. **Bookkeeping.**
   - Strain: `eps_i += ε_eq·K_i` if T < T_rx. Above T_rx, apply `eps *= exp(−dt/τ_rx(T))` every frame.
   - Damage: `dmg += ε_eq/ε_f(T)`. When dmg > 1, add a crack feature at the extreme-width θ (edge crack). For wrought iron, a split along the axis. When the bar is folded over itself cold, a cold shut.
   - Adiabatic heat: `T += 0.9·σ·ε_eq/(ρc)`.
   - Anvil chill: bottom-node conduction pulse.
   - Scale: spall where `scale > 20 µm`, emitting flakes.
   - Hammer marks: add a crowned-dent displacement to `r` directly (K = 48 at ds ≈ 1.5 mm resolves 40 mm face facets), or into a separate high-res normal-detail texture.
8. **Differential elongation → curvature (emergent blade curve).** If the thinning is asymmetric across the width (bevel forging on the edge side), compute the fiber elongation at both width extremes (`ε_l,edge`, `ε_l,spine` from the local thickness change × (1−S)). Then apply `Δκ = (ε_l,edge − ε_l,spine)/w`, a rotation of qRel about d. Forging bevels curves the blade **away from the edge**, which is why smiths pre-curve it, and the player learns this.
9. **Bend blows** (overhang or horn fulcrum): `Δθ = η·E/M_p`. Distribute it as `Δθ_i ∝ c_i·window(i)` and fold it into qRel about the axis perpendicular to both d and the spine. Cold: subtract springback.
10. **Twist** (vise + wrench input ω): `Δψ_i = ω·dt · c_i·(r̄_i)⁻⁴ / Σ(c·r̄⁻⁴)`. Torsional compliance goes as 1/(σ·r⁴), so thin and hot zones twist first. This is a roll about the tangent in qRel.
11. **Upset** (axial blow): `Δds_i = −Δ·c_i·ds_i/Σ` and `area_i ← mass_i/(ρ·ds_i)`, with r scaled by `√(ratio)`. **Buckling**: if the hot-zone length > 3·h̄, convert 50% of the blow into lateral Δκ at the most compliant station (kink).
12. **Resample.** Split a station when `ds > 1.6·ds_target`: create 2 stations with mass/2, linearly interpolated r, and slerped qRel half-angles. Merge when `ds < 0.4·ds_target`. If n > N_max, double ds_target (LOD). Interpolating per-texel fields at splits keeps the material coordinates consistent.
13. **Integrate the spine** from the tong anchor (station 0, kinematic): `frame_i = frame_{i−1} ⊗ qRel_i`, `x_i = x_{i−1} + frame_{i−1}·ẑ·ds_{i−1}`. O(N); only the dirty suffix needs it.

**Mesh build:**
- Vertices are `P_ik = x_i + R_i·(r_ik·[cosθk, sinθk, 0])`. Grid topology N×K (wraps in k), plus 2 end caps (triangle fan over the polygon; a slightly domed cap avoids a "cut-pipe" look).
- **Normals** by central differences on the grid: `n = normalize(cross(P_{i+1,k} − P_{i−1,k}, P_{i,k+1} − P_{i,k−1}))`. Flip the sign per winding. Use one-sided differences at the end rings and blend toward the cap normal over the last 2 rings to keep rounded ends.
- Hard edges on square bars: K = 48 gives 12 samples per side. Corners are kept sharp by placing the angle samples adaptively, or more simply by using K = 64 and accepting ~0.5 mm corner rounding (real hot bars have radiused corners anyway).
- **GPU variant (best)**: upload `x_i`, `frame_i` (N×2 RGBA32F texture) and `r` (N×K R32F texture). The vertex shader builds the positions and computes normals by texelFetch of neighbours, so the CPU only uploads the dirty rows via `texSubImage2D`. A fixed index buffer is drawn with `drawRange = n` rows. This costs ~0.1 ms CPU per blow.
- Per-texel fields (T, scale, film, hrc, layerU, damage) live in the same parameterization, so the fragment shader reads them directly. **Hammer facets** come from `r`. Micro planish marks, scale crackle and pits come from a high-res (2048×256) detail normal/height texture indexed by (mass fraction, θ), stamped with a crowned-dent kernel on the GPU per blow (one draw into a render target).

**Holes, cuts and folds** (not star-shaped):
- **Holes**: a feature object with material s, angle and radius. The fragment shader discards inside the hole SDF (computed in (s, θ) param space against the local surface). The inner wall is a small extra cylinder mesh with matching UVs. Drifting adds `Δw = ΔA_hole/ds` bulge to the r samples at ±90° around the hole.
- **Cut**: split the arrays at station i into two `ForgedBar`s. The part not held by tongs falls and becomes a rigid body.
- **Fold / forge weld**: bend 180°. When two spine segments overlap within contact distance, are at T ≥ T_weld with flux, and are struck, merge them. The new stations take a cross-section from the Minkowski stack (r along the stack axis summed), `layerCount *= 2` (−1 if the outer layers are the same steel), and `layerU` is remapped to `[0,0.5] ∪ [0.5,1]` mirrored. weldQ rises with blows at welding heat and drops if struck below T_weld − 100. Low weldQ means a later delamination crack under bend, twist or quench.
- **Damascus shading**: `layer = floor(layerU·L_eff)`, steel A if even, B if odd. For a ladder or raindrop pattern, perturb as `layerU += a·sin(2π·s/λ)` or a dimple field before flattening. Twist is automatic, because layerU is attached to cross-section samples that rotate with ψ. Grinding a bevel (a clip plane in cross-section space) exposes interior points with `layerU = (y_stack − y_min)/(y_max − y_min)` evaluated at the new surface. That reveals chevrons and contours, which is the real look. Reveal requires `etchLevel` > 0: A becomes dark grey (oxide) and B stays bright nickel steel, plus a slight height difference for normal mapping.

---

## 7. What makes it satisfying; existing games

**Sensory beats** (each blow is a 300 ms micro-event):

1. **Hit-stop** of 40–70 ms on hit (freeze the hammer, not the world).
2. Camera shake of 1.5–3 px with ~80 ms decay; a stronger kick on sledge blows.
3. **Sound, layered:**
   - Hot bar: dull "thock" (low-pass ~1.5 kHz) plus scale crackle (granular 2–6 kHz ticks).
   - Cold bar or bare anvil: bright **ring** from modal synthesis. Anvil modes ~1–5 kHz, decay 1–3 s. Smiths often "bounce" the hammer on the anvil between blows to keep a rhythm (tink-tink-THOCK).
   - Bar ring for cold stock: `f_n = (β_n²/(2πL²))·√(E·I/(ρ·A))`, β₁L = 4.730.
   - Damping rises with temperature (hot steel barely rings), so **cooling makes the pitch emerge**. That is a great cue of temperature loss.
4. **Glow pulse**: +5–10% emissive under the contact for 150 ms (fake but reads well). The material squishes visibly in 60–100 ms. Interpolate the geometry over 3–5 frames, not instantly.
5. **Scale bursts** (black and glowing flakes) and a **wet-anvil bang**.
6. **Forge-weld slag spray**: 50–200 droplets at 2–6 m/s, 1300 °C, trails, bounce, fade.
7. **Burning sparks** (overheat warning): rising, branching star sparks that come out of the fire.
8. **Quench**: steam column plus a violent bubble field, a "kshhhhh" whose pitch falls as the vapor blanket collapses, oil flare (flames 0.5–1 s), and the visible **sori sweep**. A **crack "ting"** is suspense.
9. **Reveal moments**: wire-brushing the scale off, temper colors running, the etch revealing Damascus, the hamon after polish, a test cut. Players love *reveal* after effort (Forged in Fire's "it will cut" moment).
10. **The glow fading** as the working timer, which is diegetic: no UI bar is needed. The color *is* the timer.

**Existing games** (from reviews found by search, plus general knowledge):
- **Kingdom Come: Deliverance II** (2025): heat in the forge with bellows while moving the piece to heat it evenly, judging readiness by color; hammer strikes on target zones, flipping sides; quality depends on precision. Praised for physicality and "learn the craft" depth. Criticized for awkward camera angles, failing after a couple of mistakes, and hammer rhythm not matching the music. KCD1 had only the grindstone.
- **My Little Blacksmith Shop**: markets physics-based hammering; called relaxing but overwhelming (management load).
- **Medieval Crafter: Blacksmith**: the hammering stage, "which should be the centerpiece, can feel awkward".
- **While the Iron's Hot**: forging minigames are repetitive and static, with "no significant reason" to exist.
- **Blacksmith Simulator**: Mostly Negative; progression feels pay-gated.
- **Blacksmith Master** (2025, EA): workshop management, abstracted forging.
- **Fantasy Life (2012/2025)** smithing (timing gauges on glowing points) is the most loved arcade version, praised for crisp feedback.
- **Bannerlord**: parts-assembly menu.
- **My Time at Portia / Skyrim**: menu crafting, no deformation.

**Lessons:**
- The universal complaint is **"minigame disconnected from the result"**: static QTEs and the same pattern every time. Our selling point is that **every blow visibly moves metal, and the outcome emerges from physics** (shape accuracy, temperature discipline, scale pits, hardness, weld quality).
- Keep **input crisp** (one click = one blow, aim plus charge) with **assist modes** (target-shape ghost overlay, heat-window ring) for casual players.
- Avoid hard fails after 2 mistakes. Use graded quality and recoverable mistakes: diamonding can be fixed, grain can be normalized, but burnt steel and quench cracks are final.
- Fix the **camera**: an auto-framing anvil camera plus a free-orbit inspection camera.

---

## 8. Concrete recommendations for our engine

**Priority 0: the core loop (ship first)**

1. **`ForgedBar` Lagrangian spine/station model** (§6.1): N_max = 1024, ds_target = 2 mm (a 400 mm bar → 200 stations), K = 48 (blade preset 64). The GPU vertex path builds positions and normals from textures `stationTex` (RGBA32F N×2) and `radiusTex` (R32F N×K). The CPU work per blow is ≤ 0.5 ms; the per-frame heat solve is ≤ 0.1 ms.
2. **Blow model**: `Δh = ηE/(Q·Σσ·w·ds·K)` with η = 0.7 hot / 0.4 cold, Q = 1.15, E from input (charge 0–1 → v = 4–10 m/s, 1.2 kg hammer → 10–60 J), spread S from Tomlinson–Stringer, clamp-plane cross-section update, mass-conserving ds.
3. **Thermal**: implicit 1D conduction along s (Thomas), 3 radial nodes per station only during quench (lumped otherwise), radiation plus convection, forge Gaussian source with bellows lag τ = 1.5 s, anvil chill pulses, latent heat 78 kJ/kg over 720–760 °C (steels).
4. **Materials table (JS)**: units are °C and MPa at ε̇ = 10 s⁻¹, ε ≈ 0.2. Values are approximate and tuned.

```js
export const METALS = {
  mild:   { rho:7850, k:[[20,50],[800,30]], cp:[[20,450],[700,750],[740,2500],[770,900],[900,650]], emis:0.8,
            flow:[[20,450],[300,480],[500,300],[700,170],[900,140],[1000,112],[1100,92],[1200,78],[1300,67]],
            Trx:650, Tmin:800, Tmax:1300, Tweld:1290, Tburn:1350, brittle:[200,400], C:0.18, Ms:420, tauNose:0.3, hollomon:[530,0.26] },
  c1084:  { ...steel, flow:[[20,600],[700,260],[800,210],[900,170],[1000,135],[1100,103],[1200,85]],
            Tmin:815, Tmax:1150, Tweld:1200, Tburn:1250, C:0.84, Ms:220, tauNose:0.8, crit:800 },
  c1095:  { ...c1084, C:0.95, Ms:210, tauNose:1.0, Tmax:1100 },
  w15n20: { ...c1084, C:0.75, Ms:230, tauNose:3.0, etch:'bright' },
  ss304:  { rho:7900, k:[[20,16],[1000,28]], cp:500, emis:0.6, flow:[[20,700],[800,300],[950,250],[1100,165],[1200,115]],
            Trx:900, Tmin:925, Tmax:1260, magnetic:false, hardenable:false, hollomon:[1275,0.45] },
  wrought:{ rho:7700, emis:0.8, flow:[[20,350],[900,120],[1100,80],[1250,55],[1350,45]], Tmin:950, Tmax:1350, Tweld:1320,
            splitBelow:900, fibrous:true },
  copper: { rho:8960, k:390, cp:385, emis:0.7, flow:[[20,220],[300,120],[500,80],[700,45],[900,25]], Trx:250, Tmax:1000, Tmelt:1085,
            quenchHardens:false, hollomon:[315,0.54] },
  siBronze:{ rho:8530, k:36, cp:380, flow:[[20,350],[700,70],[800,50],[875,40]], Tmin:700, Tmax:875, Trx:450 },
  brass6040:{ rho:8400, k:120, cp:380, flow:[[20,350],[650,60],[750,40]], Tmin:650, Tmax:800, zincFumeAbove:900 },
  al6061: { rho:2700, k:170, cp:900, emis:0.15, flow:[[20,280],[300,90],[400,55],[450,40],[500,30]], Tmin:400, Tmax:480,
            crumbleAbove:550, Tmelt:582, glowsBeforeMelt:false },
  ti64:   { rho:4430, k:7, cp:560, emis:0.5, flow:[[20,1000],[600,500],[800,250],[900,150],[950,100],[1000,70]],
            Tmin:870, Tmax:980, alphaCaseAbove:1000, Tmelt:1660 },
};
```

5. **Flow stress lookup**: `σ = lerpLUT(flow, T) · (ε̇/10)^(T>Trx?0.15:0.02) · (T<Trx ? (1+eps/0.05)^n : 1)`. Precompute a 256-entry Float32Array per metal.
6. **Crack and damage**: `ε_f(T) = lerp(0.15 cold, 3.0 hot)` per metal. Override with `0.05` inside the brittle bands (mild steel 200–400 °C; high-carbon < 650 °C; wrought iron < 900 °C; bronze/brass in hot-short ranges; Al > 550 °C). Crack features render as a dark SDF slit plus normal perturbation, and they grow if worked further.

**Priority 1: heat treatment and visuals**

7. **Glow**: a Planck → sRGB LUT (`blackbodyLUT`, 512 texels covering 300–2000 K, RGB16F, luminance unnormalized). Fragment: `emissive = emis·LUT(T)·exposureComp`. Add surface/core blending so that thick bars glow longer inside. Scale texels glow slightly less (scale sits ~20–50 K cooler at the surface) and look **mottled**, a key realism cue.
8. **Scale**: per-texel µm via the Paidassi rate (×0.5 forge-atmosphere factor). Spall on blows when > 20 µm. Albedo: fresh steel 0.55 metallic → scale 0.05 dielectric, roughness 0.85. Flakes are instanced quads (max 512 alive, pooled).
9. **Quench**: the 3-node radial solve with the medium h(T) table (§4.2), Scheil pearlite plus Koistinen–Marburger martensite, the HRC mix, sori/warp Δκ from asymmetric transformation (linear strain 1.2% × f_m), and a quench-crack roll at the Ms crossing. Steam particle emitter rate ∝ heat flux. Oil flare when `T_surface > 350 °C` in the first 0.5 s.
10. **Temper**: `d_nm = 2754·exp(−2065/T_K)·√(t/60)` accumulated as `d = √(d² + (2754·e^{−2065/T})²·dt/60)`. Thin-film LUT (d × cosθ → RGB). Hardness via Hollomon–Jaffe tables.
11. **Magnet test**: nonmagnetic when T > 770 °C (ferritic steels only).
12. **Damascus**: the layerU field, fold → L' = 2L−1, the etch shader, grinding clip planes.

**Priority 2: depth**

13. **Twist, bend, upset, punch/drift, hot cut, fuller, swage** operations (§6.1 steps 9–11 plus features).
14. **Grain model**: normalizing cycles, fracture-grain inspection.
15. **Adiabatic cold-hammer heating** easter egg; wet-anvil scale bang; recalescence glow-back.
16. **WebGPU MLS-MPM "free-form" tier**: 64k–128k particles, von Mises return mapping, J-based volume, screen-space fluid-style surface. Use it for casting, molten pours and destruction showcases. It is *not* the forging core.

**Feel constants [tuned]**:
- Hit-stop 55 ms. Shake 2 px / 90 ms. Geometry squish eased over 4 frames.
- Blow cooldown 180 ms (a real smith delivers ~1.5–3 blows/s).
- Max reduction per blow 35%.
- Working heat for a 20 mm bar ≈ 45–70 s.
- Assist overlay: target cross-section ghost plus the color-band ring showing the Tmin/Tmax window.
- Quality score = shape IoU vs target (0.4) + surface (pits, marks, cracks) (0.2) + hardness in band (0.2) + toughness/grain (0.1) + weld quality (0.1).

**Validation tests** (unit tests in JS):
- Mass is conserved to 1e-6 after 1,000 random blows.
- A 20 mm mild-steel bar at 1100 °C struck 100× with 40 J face blows (b/w = 1) gets ~40–60% longer.
- Air cooling from 1100 to 800 °C for a 20 mm bar takes 40–80 s.
- 1084 in canola oil at 815 °C, 4 mm thick → f_m > 0.9, HRC 63–65. In air → pearlite, HRC < 35.
- 1095 water quench, 25 mm thick → core pearlite (shallow hardening).
- Temper color after 60 s at 300 °C = blue.
- The heat solver stays stable at 60 Hz for copper.
