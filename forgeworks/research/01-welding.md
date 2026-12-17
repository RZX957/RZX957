# 01 — WELDING: Implementation-Ready Research Brief

Scope: SMAW, GMAW/MIG, FCAW, GTAW/TIG, oxy-acetylene welding and brazing, resistance spot welding. The brief covers physics, visuals, sound, real-time techniques, scoring and "satisfaction" design. Target stack: Three.js r17x+, WebGL2 (WebGPU optional), plain JS ES modules, no server.

Sources: web search was available, but direct page fetches were blocked by the sandbox (en.wikipedia.org did not resolve). Some figures are confirmed by searches: the 20–200 Hz short-circuit rate and the "frying bacon" description; the BSSA stainless heat-tint temperatures; that VRTEX tracks work angle, travel angle, travel speed, CTWD and aim/position, with tolerances such as 45° ± 5°; the Lincoln "wexel" PHED displacement-map patents; and that arc sound pressure is proportional to d(VI)/dt. Everything else comes from standard welding-engineering references (AWS Welding Handbook, Easterling, Grong, Kou, Miller/Lincoln charts) recalled from memory. Treat all numbers as tuning starting points, not certified values.

---

## 1. Processes: parameters, behaviour and player-input mapping

### 1.0 Universal player inputs (per frame)
| Input | Symbol | Source |
|---|---|---|
| Torch/electrode tip position | **p** | mouse/VR/gamepad |
| Contact-tip-to-work distance / arc length | CTWD / L_arc | tip height above surface along the electrode axis |
| Work angle (in the plane ⟂ to the joint) | θ_w | electrode axis vs joint normal |
| Travel angle (push +, drag −) | θ_t | electrode axis vs travel direction |
| Travel speed | v | ‖Δp_along_joint‖/dt, smoothed with an EMA (τ≈0.15 s) |
| Aim (lateral offset from the joint line) | e_aim | distance from the joint spline |
| Machine settings | I (amps), V (volts), WFS, gas, polarity | UI knobs |
| Trigger/pedal | 0–1 | TIG foot pedal scales I continuously |

### 1.1 SMAW (stick)
- **Polarity:** E6010 DCEP; E6011 AC/DCEP; E6013 AC/DC; E7018 DCEP (low hydrogen; electrodes must be kept dry).
- **Current by electrode diameter** (rule of thumb ≈ 40 A per mm of diameter, or ~1 A per 0.001 in):
  - 2.5 mm (3/32"): 60–90 A
  - 3.2 mm (1/8"): 90–140 A (7018: 110–150 A)
  - 4.0 mm (5/32"): 130–190 A
- **Arc voltage:** 20–28 V (drooping CC source, OCV 60–80 V).
- **Arc length:** about equal to the core-wire diameter (3 mm for 1/8"). Long arc means voltage rises, heat spreads, and you get spatter, porosity (especially 7018) and undercut. Short arc makes the rod stick ("freeze") to the work.
- **Angles:** travel (drag) 5–15° (up to 20°); work angle 90° on butt joints, 45° on fillets. Vertical-up: 0–10° up-angle with a slight weave.
- **Travel speed:** 100–250 mm/min. The rule is a bead width of 2–2.5× the electrode diameter.
- **Burn-off:** a 350 mm × 3.2 mm rod melts in about 60–80 s at 120 A, so the tip retreats at **≈4–6 mm/s**. The player must keep feeding toward the work. This is the core stick skill. Stub length is ~50 mm.
- **Striking:** scratch (like a match) or tap. If the rod is held still for more than about 0.3 s in contact, it sticks; the player wiggles it free, and a cold-start porosity cluster appears.
- **Look:** yellow-orange arc. Flux combustion (Na/K lines ~589 nm) gives a warm hue. Heavy smoke. Slag flows behind the pool, and the pool is "chased" by molten slag. Never let slag run ahead of the arc, or you get slag inclusions.
- **Sound:** irregular crackle and pops (Poisson events, ~10–60/s) over hiss. A long arc gives louder, sparser pops and a "hum".

### 1.2 GMAW / MIG (CV source; wire feed sets current)
Current from WFS (Miller rule of thumb, carbon steel):
- 0.6 mm (0.023") ≈ 3.5 in/min per A
- 0.8 mm (0.030") ≈ 2 in/min per A
- 0.9 mm (0.035") ≈ 1.6 in/min per A
- 1.2 mm (0.045") ≈ 1 in/min per A

In metric, for 0.9 mm wire: I ≈ 16·WFS[m/min] + 25 A (so 6 m/min ≈ 120 A). Increasing stickout lowers I. Approximation: I ∝ WFS·(1 − 0.02·(CTWD−12 mm)).

| Transfer | Volts | Amps (0.9 mm) | CTWD | Gas | Notes |
|---|---|---|---|---|---|
| Short-circuit | 16–21 V | 50–170 A | 10–15 mm (3/8–1/2") | 75/25 Ar/CO2 or 100% CO2 | Wire touches pool 20–200×/s. "Frying bacon". Low heat; all positions; thin sheet |
| Globular | 22–26 V | 170–230 A | 15–20 mm | CO2-rich | Drops larger than the wire (1–3 mm), irregular; heavy spatter; flat only. Undesirable |
| Spray | ≥24–30 V | above transition, ≈165–180 A for 0.9 mm (≈220 A for 1.2 mm) | 15–25 mm | ≥80% Ar | Stream of fine drops (100s/s), hiss, deep finger penetration; flat/horizontal only |
| Pulsed spray | peak/background | e.g. 350/60 A @ 100–300 Hz | 15–20 mm | Ar-rich | One drop per pulse; low spatter; in-game "pro" mode |

- **Angles:** push 5–15° (flatter, wider bead, better gas coverage); drag 5–15° (deeper, narrower, taller bead). Work angle 45° on fillets, 90° on butt joints. Above ~25° travel angle, air is aspirated and porosity follows.
- **Travel speed:** 250–500 mm/min on sheet and short circuit; 300–700 mm/min in spray.
- **Gas flow:** 15–20 L/min (30–40 CFH). Wind above ~2 m/s strips the shield (porosity).
- **Self-regulation:** the CV supply keeps arc length roughly constant. Pulling away adds stickout, which reduces current; the arc gets colder and wider, with more spatter.
- **Voltage/WFS balance (the main tuning loop):**
  - V too low for the WFS: stubbing. The wire hits the plate and pushes the gun back. You get a "machine-gun" stutter at 10–30 Hz, a tall ropey bead and cold lap.
  - V too high: a long arc, globular "pop-pop", spatter, a flat wide bead, undercut, and burnback onto the tip.
  - Sweet spot for 0.9 mm wire: V_opt(WFS) ≈ 14 + 1.0·WFS[m/min] V (6 m/min means ~20 V; tune this).

### 1.3 FCAW (flux core)
- **Self-shielded** (E71T-11, E71T-GS) runs DCEN, uses no gas, and must be **dragged** 10–20°. **Dual-shield** (E71T-1) runs DCEP with 75/25 or CO2.
- 0.9 mm wire: 90–180 A, 16–20 V. 1.2 mm: 150–280 A, 22–28 V. CTWD 15–25 mm (longer than solid wire).
- **Look/sound:** louder and harsher than MIG, much more smoke (fume 0.5–2 g/min vs MIG 0.2–0.6), plus a thin slag coat.
- **Failure modes:** wormholes/porosity if stickout is too short (self-shielded) or if you push. Slag inclusions on multipass welds without cleaning.

### 1.4 GTAW / TIG (CC source; foot pedal)
- **Polarity:** DCEN for steel, stainless, Ti and Cu. **AC for aluminium/magnesium:**
  - Balance 65–75% EN. The EP portion gives "cleaning action": a frosted white etched band next to the bead.
  - AC frequency 60–200 Hz. Higher frequency gives a narrower, more focused arc and a higher-pitched buzz.
- **Current:** ~1 A per 0.001 in thickness, i.e. ≈ 40 A/mm for steel. Aluminium needs ~1.2× steel. Example: 1.6 mm steel ≈ 60–70 A; 3 mm ≈ 100–125 A.
- **Tungsten:** 1.6 mm (≤150 A), 2.4 mm (≤250 A DC). Ground to a point, 20–30° included angle (a sharper point gives a wider arc). On AC it is balled or truncated.
- **Arc length:** 1–1.5× electrode diameter (1.5–3 mm). Torch is 10–20° from vertical, pushing. Filler enters at 10–20° to the work, at the **leading edge** of the pool.
- **Dabbing:**
  - Cadence 1–4 dabs/s.
  - Each dab adds Δvolume ≈ π(d_f/2)²·Δl_dab, where filler d_f = 1.6–2.4 mm and Δl ≈ 2–4 mm.
  - Then the torch advances by ~λ = 0.5–0.8 × pool diameter. This creates the "stack of dimes".
  - Ripple pitch: λ = v / f_dab. At v = 3 mm/s and 1.5 dabs/s, λ = 2 mm.
- **Gas:** 100% Ar at 7–12 L/min. Post-flow ≈ 1 s per 10 A (8–15 s). Back purge on stainless/Ti roots, or the back side "sugars" (granular black Cr-oxide crust).
- **Failures:**
  - Tungsten dip (contact with pool or filler): the arc goes erratic and green-tinged, the tip balls and blackens, the bead gets a black-spot inclusion. The player must stop and regrind (a mini-game).
  - Filler withdrawn out of the gas shield: oxidized rod tip, then a "peppered" bead.
  - Too much amperage: wide grey bead, sunken, heavy heat tint.
  - Pulling the pedal off abruptly: crater crack. Fix by tapering amperage over 1–2 s ("crater fill").
- **Pulsed TIG:** pulse 0.5–10 Hz with peak/background ≈ 100/25%. Visible pool breathing, automatic ripples (λ = v/f_pulse), audible low thump.
- **Sound:** DC TIG is nearly silent, a soft hiss/"sizzle" (at most ~60 dB). AC TIG is a harsh buzz at f_AC with strong harmonics.

### 1.5 Oxy-acetylene welding, brazing and cutting
- **Flame:** neutral flame (1:1 O2:C2H2) inner-cone tip ≈ 3,100–3,200 °C, the hottest commercial fuel gas flame.
  - **Carburizing:** a white "acetylene feather" 2–3× the cone length; causes boiling and pool carbon pickup.
  - **Oxidizing:** a short, sharply pointed, hissing cone; sparky, foamy pool; brittle weld.
  - **Visual states:** pure acetylene burns as a sooty yellow flame. Adding O2 shrinks the feather until it just coincides with the cone (neutral, the target). The outer envelope is pale blue and nearly transparent.
- **Technique:**
  - Inner-cone tip 2–3 mm from the work; torch angle 30–45° to the work.
  - Wait for a shiny "wet" puddle (steel ~1,500 °C), then dip the rod (rod angle 30–45°) into the pool, never into the flame.
  - Forehand (rod ahead) for thin work; backhand for thicker.
  - Tip size is set by thickness; e.g. tip #1 (~0.9 mm orifice) for 1–2 mm sheet at ~5 psi each gas.
- **Brazing:** filler melts above 450 °C (840 °F) but below the base metal's solidus. Brass/bronze rod at ~870–900 °C with borax flux, joining by capillarity in a 0.05–0.13 mm gap.
  - In game: heat the parts to a dull cherry red (≈750–850 °C). Touch the rod to the hot metal, **not** the flame; the alloy "wicks" along the joint.
  - Visual cues: flux turns clear and glassy at ~600 °C (the readiness cue). Zinc fume flares white-green if overheated, and the joint goes porous.
  - Soldering is below 450 °C.
- **Sound:** the flame roar is broadband low-passed noise (100–1,500 Hz, stronger with flow). Lighting gives a "pop". Backfire is a sharp crack; flashback is a squeal (dangerous, and a game event).
- **Oxy-fuel cutting:** preheat to kindling ≈ 870 °C (bright red), then open the cutting-O2 lever. You get a shower of iron-oxide sparks and a kerf. Hand-off to the cutting brief.

### 1.6 Resistance spot welding (RSW)
- **Heat:** Q = I²·R·t. Contact resistance dominates early; bulk resistance dominates later.
- **Typical settings** for 2 × 1.0 mm mild steel: I = 8–11 kA, weld time 8–12 cycles (133–200 ms at 60 Hz), electrode force 2.2–3 kN, Cu-alloy tips with 5–6 mm faces. Squeeze ≈ 20–30 cycles, hold ≈ 5–10 cycles.
- **Nugget:** target diameter **d ≈ 5√t** (t in mm), so ≈5 mm for 1 mm sheet. Minimum ≈ 4√t.
- **Failures:**
  - Too low (I or time): "stick weld"; it peels with no nugget.
  - Too high: expulsion. A violent spark spray at the faying surface, a loud crack, a deep electrode indent (>20% of t) and a sunken surface.
  - In the visual "peel test" a good weld pulls a button out of the sheet.
- **Look/sound:** sheet surface shows a ring of heat tint around the indentation (straw/blue on stainless, dark blue-black on steel). Transformer hum during weld time at 2×mains (100/120 Hz magnetostriction) plus a "chunk" of the electrodes clamping.

### 1.7 Defect → cause → player-input mapping (core gameplay table)
| Defect | Physical cause | Trigger in sim (inputs) |
|---|---|---|
| Porosity (pinholes, wormholes) | Gas pickup: N2/O2 from air, H2 from moisture/oil/rust/paint, Al hydride | Gas off/low/wind; CTWD > 20 mm (MIG); travel angle > 25°; long arc (7018); dirty surface (untouched mill scale/rust/oil layer); damp rods |
| Undercut (groove at toe) | Arc melts the base metal at the toe and filler does not fill it | V or I too high, v too fast, work angle aimed at one plate, long arc; TIG: no filler at the edge |
| Overlap / cold lap | Filler rolls over unfused base metal | V too low for WFS, v too slow, aiming on the bead not the leading edge, too much filler on TIG |
| Lack of fusion / penetration | Insufficient heat at the sidewall/root | Low I, fast v, wrong work angle, long stickout (MIG), arc riding on the pool instead of the leading edge |
| Burn-through | Pool depth ≥ thickness and the pool is too wide to be held by surface tension | I high, v slow or dwell, thin sheet, gap; in the sim: p ≥ t and w_pool > 2.5·t |
| Excess spatter | Unstable short-circuit/globular transfer, CO2, long CTWD | V/WFS mismatch, 100% CO2, CTWD > 18 mm, dirty plate |
| Crater / crater crack | Pool shrinks with no fill at stop; centreline tension | Abrupt stop (no backstep/pause, no pedal taper) |
| Hot (solidification) crack | Low-melting films at the centreline; high depth/width ratio | Pool depth/width > 1, concave bead, high S/P alloy, Al 6xxx autogenous (no 4043 filler) |
| Cold (hydrogen) crack | H + martensite + restraint; appears minutes to hours later | High carbon-equivalent steel, no preheat, t8/5 < ~4 s, damp electrodes. Use as a delayed event with a "tink" sound |
| Slag inclusion | Slag trapped between passes or ahead of the arc | Not chipping between passes; stick angle allows slag to run ahead |
| Tungsten inclusion | Tungsten dipped into the pool | TIG tip contact |
| Oxidation / sugaring | Hot metal exposed to air | Stainless/Ti without back purge or post-flow |
| Distortion | Transverse shrinkage | ΔT_trans ≈ 0.2·A_w/t + 0.05·g (mm) (Spraragen-Ettinger), where A_w is the weld cross-section (mm²), t is thickness, g is root gap. Angular distortion 1–3° toward the weld face per pass on a single-sided fillet |

---

## 2. Physics of the arc and weld pool

### 2.1 Arc and heat input
- **Arc temperatures:** argon TIG core near the cathode 15,000–20,000 K; GMAW column 10,000–15,000 K; arc fringe ~5,000–6,000 K. Droplet temperature in GMAW ≈ 2,300–2,700 K (superheated). Pool surface ≈ 1,800–2,300 K, peaking under the arc.
- **Arc voltage model:** V_arc ≈ V_0 + E·L_arc, with V_0 ≈ 10–14 V (electrode falls) and E ≈ 0.8–1.5 V/mm (Ar ~0.8, CO2 ~1.5). Stick: V ≈ 13 + 2.5·L_arc[mm] roughly. This gives the direct "distance → voltage → heat spread" coupling.
- **Heat input:**
  - Arc power absorbed by the workpiece: **q = η·V·I** (W).
  - Line energy: **HI = η·V·I / v** (J/mm, with v in mm/s). Common units: kJ/mm = η·V·I·60/(1000·v[mm/min]).
  - Arc efficiency η: GTAW 0.6–0.75 (use 0.7); GMAW 0.8–0.9 (0.85); SMAW 0.75–0.85 (0.8); FCAW 0.8; SAW 0.95; oxy-acetylene 0.25–0.5; RSW is computed separately via I²Rt.
  - Example: GMAW 20 V, 150 A, 6 mm/s, η 0.85 gives q = 2,550 W and HI = 425 J/mm.
- **Arc heat distribution** (Gaussian surface flux): q''(r) = (3q / (π r_b²))·exp(−3r²/r_b²). r_b ≈ 0.5·(electrode diameter) + 0.6·L_arc. Typically 2–4 mm for MIG/TIG; 8–15 mm for an oxy flame.
- **3D volumetric source (Goldak double ellipsoid)**, for a future 3D grid:
  - Front: q_f = (6√3·f_f·q)/(a_f·b·c·π√π)·exp(−3x²/a_f² − 3y²/b² − 3z²/c²)
  - Rear: the same with f_r and a_r.
  - f_f + f_r = 2, typically f_f = 0.6, f_r = 1.4; a_r ≈ 2·a_f; b ≈ half-width; c ≈ depth.

### 2.2 Rosenthal moving point source (gameplay-grade analytic model)
Moving frame with ξ = x − v·t (positive ahead of the arc); R = √(ξ² + y² + z²); α = k/(ρc).

**Thick plate (3D, semi-infinite):**
```
T(ξ,y,z) = T0 + q/(2π k R) · exp( −v (R + ξ) / (2α) )
```
**Thin plate (2D, through-thickness uniform, thickness d):**
```
T(ξ,y) = T0 + q/(2π k d) · exp( −v ξ / (2α) ) · K0( v r / (2α) ),   r = √(ξ²+y²)
K0(z) ≈ −ln(z/2) − 0.5772              (z < 0.5)
K0(z) ≈ √(π/(2z)) e^{−z} (1 − 1/(8z) + 9/(128z²))   (z ≥ 0.5)
```
Rosenthal is singular at R→0. Clamp T ≤ T_boil (~3,000 K for steel) and use Gaussian smoothing near the source.

**Closed-form pool/bead sizes (thick plate):**
- **Pool length behind the arc** (the axis behind: ξ = −R, so the exponent is 0): **L_pool = q / (2π k (T_m − T0))**.
  Steel, q = 2,550 W, k ≈ 30 W/mK (hot), ΔT = 1,480 K gives L ≈ 9 mm.
- **Peak temperature vs lateral distance y** (Easterling): T_p − T0 = (2/(π e))·(q/v)/(ρc·y²).
- **Fusion half-width:** set T_p = T_m:
  ```
  w/2 = √( 2 (q/v) / (π e ρc (T_m − T0)) )
  ```
  Steel ρc ≈ 4.7 MJ/m³K. With q/v = 425 kJ/m: w/2 ≈ 3.8 mm, so **w ≈ 7.6 mm**, which is realistic.
- **Depth:** the thick-plate Rosenthal isotherms are hemispherical, so **p ≈ w/2 · M_mode**. M_mode multiplies by transfer/flow: short-circuit 0.6, globular 0.8, spray 1.3 (finger), TIG 0.9, Marangoni-inward (S > 50 ppm) 1.5, Marangoni-outward 0.7.
- **Thin-plate peak (Adams):**
  ```
  1/(T_p − T0) = √(2π e) ρ c d y / (q/v) + 1/(T_m − T0)
  ```
  where √(2πe) ≈ 4.13.
- **Cooling time 800→500 °C** (controls hardness and cold cracking):
  - Thick: t8/5 = (q/v)/(2πk)·[1/(500−T0) − 1/(800−T0)]
  - Thin: t8/5 = (q/v)²/(4πkρc d²)·[1/(500−T0)² − 1/(800−T0)²]
  - Centreline cooling rate (thick): dT/dt = −2πk (T−T0)²/(q/v)
- **Preheat:** raising T0 widens the pool and lengthens t8/5. This must feed back automatically: in the sim, T0 = local plate temperature sampled from the heat grid. Thermal run-away on a long weld (the bead getting wider) then emerges naturally. That is realistic and a skill element (the player speeds up as the plate heats).

**Material table (high-temperature averages, for the solver):**
| Material | k W/mK | ρc MJ/m³K | α mm²/s | T_solidus/liquidus °C | L kJ/kg | Notes |
|---|---|---|---|---|---|---|
| Mild steel | 30 (52 RT) | 4.7 | 6–8 (13 RT) | 1,470/1,520 | 270 | Easy |
| 304 stainless | 25 (16 RT) | 4.8 | 4–5 | 1,400/1,450 | 270 | Heat builds; vivid tint; distorts |
| Al 6061 | 170 | 2.4 | 65 | 582/652 | 397 | Pool appears suddenly; no colour change before melting; needs ~1.2× amps |
| Copper | 390 | 3.4 | 110 | 1,083 | 205 | Heat sink; needs preheat or very high amps |
| Ti-6Al-4V | 7–15 | 2.4 | 3–6 | 1,604/1,660 | 290 | Tint is the quality metric (silver good, grey/white reject) |
| Cast iron | 45 | 3.9 | 11 | 1,150–1,200 | — | Cracks unless preheated 250–600 °C; nickel rod |

### 2.3 Marangoni flow
- Surface tension γ(T) drives flow along the pool surface at 0.1–1 m/s.
- **Pure metals (dγ/dT < 0):** flow runs outward from the hot centre, giving a **wide, shallow** pool.
- **Surface-active S/O > ~40–60 ppm (dγ/dT > 0):** inward then downward flow, giving a **narrow, deep** pool (Heiple-Roper). This "cast-to-cast variation" is a fun material property: give each steel a `sulfurPPM` value that sets M_mode and a visible pool swirl direction.
- **Pool shader:** animate the flow field as a radial vector field u = sign(dγ/dT)·u0·r̂·g(r), g(r) = sin(π r/R_pool). Advect a noise texture (flow-map technique, two phases offset by 0.5) so the oxide "skin" specks visibly drift outward or inward. Welders read the pool by watching floating oxide islands, so this is a high-value detail.

### 2.4 Solidification ripples ("stack of dimes", chevrons)
- **Mechanism:** periodic pool oscillation interacting with the solidification front. Drivers are droplet impingement (MIG), arc pulsing or AC (TIG), dab cadence, and the welder's whip/weave rhythm. Ripple roughness increases at lower speeds (Hu/Guo/Tsai 2008; Rao et al. 2010; Rappaz et al., NASA).
- **Geometry rule (use this):** each ripple crest is a **frozen copy of the pool's trailing solidification isotherm** at the moment of a pulse.
  - At low v the pool is near-circular, so ripples are round arcs ("dimes").
  - At high v the pool is a teardrop, so ripples are pointed chevrons/V's. A centreline V means travel was too fast.
  - Spacing **λ = v / f_pulse** (f = dab rate, pulse rate, weave rate or drop rate). Good TIG/MIG "dimes": λ ≈ 0.3–0.6·w.
- **Trailing-edge offset** c(u) for lateral coordinate u ∈ [−w/2, w/2]:
  ```
  ellipse:   c(u) = L_tail · (1 − √(1 − (2u/w)²))
  teardrop:  c(u) = L_tail · (1 − (1 − (2u/w)²)^n),   n = mix(0.5, 0.15, clamp(Pe/8,0,1))
  Pe = v·w/(2α)   (Péclet number; high Pe → elongated pool)
  ```
- **Crater:** at stop the pool freezes inward, leaving a concave dish of depth ≈ 0.3–0.6·h_bead with radial/concentric ripples. A filled crater (pause 0.5–1 s or pedal taper) gives a flat end.

### 2.5 Bead geometry from mass balance
- **Deposition area per unit length:**
  - MIG/FCAW: A_d = ε_dep·(π d_w²/4)·WFS / v, with ε_dep ≈ 0.95–0.98 (minus spatter).
  - Stick: A_d = ε_dep·(π d_e²/4)·v_burnoff / v, with ε_dep ≈ 0.6–0.7 (slag + stub + spatter).
  - TIG: A_d = Σ dabs·(π d_f²/4)·Δl_dab / Δs.
- **Profile:** use a parabolic cap of width w and height h. A = (2/3)·w·h, so **h = 1.5·A_d / w**.
  - Example: 0.9 mm wire, 6 m/min (100 mm/s), v = 6 mm/s gives A_d ≈ 10.4 mm². With w = 7.6 mm, h ≈ 2.0 mm.
- **Width** is the max of the thermal fusion width and the wetted width: w_wet = w_fusion·(1 + 0.15·(V − V_opt)/V_opt). A higher voltage or longer arc gives a flatter, wider bead.
- **Toe contact angle:** φ_toe = atan(2h/(w/2))·k. Good welds are 120–150° measured inside the plate (convexity ratio h/w ≈ 0.2–0.35). h/w > 0.5 means "ropey/cold". h/w < 0.15 means "flat/hot or undercut".
- **Penetration:** p from §2.2. Lack of fusion when p < 0.3 mm at the toes. Full penetration when p ≥ t − gap.

### 2.6 HAZ and heat-tint colours
- **HAZ regions (steel)** by peak temperature T_p (from the max-T texture):
  - Fusion > 1,500 °C
  - Coarse-grain 1,100–1,500
  - Fine-grain 900–1,100
  - Intercritical 727–900
  - Subcritical 500–727
  These show in "etch" mode (§6).
- **Stainless heat tint in air** (BSSA chart; confirmed by search):

| °C | Colour | sRGB (approx) |
|---|---|---|
| <250 | none (bright metal) | — |
| 290 | pale straw | #E8D9A8 |
| 340 | straw | #D9B86A |
| 370 | dark yellow / gold | #C79A3A |
| 390 | brown | #8E5B2E |
| 420 | purple-brown | #6E3F4F |
| 450 | dark purple | #4E2C6E |
| 540 | blue | #2E4FA8 |
| 600 | dark blue / steel blue | #24407A |
| >700 | grey → dark grey/black oxide (rejectable) | #5A5A5E → #2A2A2A |

  Other charts (Tutco) list ~650/750/800/850/1,000 °F for straw/brown/purple-brown/dark purple/blue. Exposure time and atmosphere shift these by tens of degrees.
- **Carbon steel temper colours** (thin oxide forms at lower temperature):
  - 220 °C pale yellow
  - 240 straw
  - 255 brown
  - 270 purple
  - 290 dark blue
  - 310 light blue
  - 330+ grey
  Mill-scale and black oxide form above ~570 °C.
- **Titanium** (AWS D17.1): silver (OK) → light straw → dark straw → bronze → brown → violet → blue → grey → white (powdery, reject).
- **Physically based tint (recommended):** the colours are **thin-film interference** in a growing oxide (Cr₂O₃/Fe₂O₃ for stainless, Fe₃O₄/Fe₂O₃ for steel, TiO₂ for Ti). Track oxide thickness per texel with a parabolic Arrhenius growth law:
  ```
  d(x²)/dt = A·exp(−Q/(R·T))      // x = oxide thickness
  ```
  Tune A, Q so that ~1–2 s above 340 °C gives x ≈ 25 nm (straw) and above 540 °C gives x ≈ 70 nm (blue). Then shade with a single-layer Airy thin-film reflectance at λ_R,G,B = 650/550/450 nm, n_oxide ≈ 2.5, substrate complex IOR. This automatically gives exposure-time dependence, the band ordering, and view-angle shimmer. Fallback: a 1D LUT indexed by max temperature.

### 2.7 Blackbody glow
- **Visibility:** Draper point ≈ 525 °C (dull red in the dark).
  - 600 °C dark red
  - 750 cherry
  - 900 bright cherry/orange
  - 1,000 orange
  - 1,200 yellow
  - 1,350+ white-yellow (pool)
- **Emissive radiance:** spectral Planck at 3 sample wavelengths times emissivity ε (steel oxide 0.7–0.9, liquid steel ~0.3–0.4, polished Al ~0.05–0.1). Aluminium **does not glow visibly** before melting (low ε, low T_m), so players must watch the pool "wet out". Make this a gameplay hazard.

```glsl
// Planck radiance at wavelength (nm), relative units; T in Kelvin
float planck(float lambdaNm, float T){
  float l = lambdaNm * 1e-9;
  const float c1 = 3.7418e-16, c2 = 1.4388e-2;
  return c1 / (pow(l,5.0) * (exp(c2/(l*T)) - 1.0));
}
vec3 blackbodyHDR(float T, float emissivity){
  vec3 L = vec3(planck(610.0,T), planck(550.0,T), planck(465.0,T));
  return emissivity * L * 1e-9 * uGlowScale; // uGlowScale tuned so 1500K pool ~ 50-200 HDR units with shade-10 exposure
}
```

---

## 3. Sound: physics and procedural Web Audio synthesis

**Physical basis:** arc sound pressure is proportional to the time derivative of arc power, **p(t) ∝ d(V·I)/dt**. GTAW studies show higher-order derivatives improve the fit. So we synthesize an **electrical waveform** per process at audio rate and differentiate it. This gives automatically correct behaviour: a steady spray arc is quiet hiss; short-circuit events are sharp clicks; a long arc is louder (V ∝ L_arc).

### 3.1 Per-process recipes (all in one AudioWorklet at 48 kHz)

**MIG short-circuit ("frying bacon"):**
- Event rate: f_sc = f_max·exp(−((V − V_opt)/σ_V)²)·g(CTWD), with f_max ≈ 80 + 0.6·WFS[in/min] Hz, clamped to 20–200 Hz, and σ_V ≈ 1.5 V.
- Interval jitter: Δt = (1/f_sc)·(1 + J·n), with n ~ N(0,1) and J = 0.15 (good) to 0.6 (bad).
- Each cycle:
  1. **Arcing phase** (V ≈ V_set, I decays).
  2. **Short** (V → 2–5 V, I ramps at di/dt ≈ 50–150 kA/s for 1–3 ms).
  3. **Pinch-off and re-ignition**: a voltage spike to ~30–40 V for ~100 µs, then a power step.
- Output: s(t) = HPF_800Hz( d/dt (V·I) ) + hiss. The re-ignition step gives the crisp "tick". Merged at 100+ Hz, it reads as sizzle.
- Bad settings: V low means low-rate stubbing (10–30 Hz), thuddy (more LPF), plus a mechanical gun-push thump. V high means sparse random "pops" (globular) plus louder hiss.

**Spray:**
- Continuous band-limited noise (pink, BP 1–8 kHz) as a steady "hiss/roar".
- Drop detachment at 150–400 Hz gives a faint tonal buzz: AM depth 5–10% at f_drop.
- Level ∝ L_arc·I.

**Stick:**
- Poisson crackle at 15–60 events/s. Event amplitude is log-normal (σ = 0.6).
- Each event: 0.5–4 ms noise burst, BP 1.5–5 kHz, Q ~ 1.
- Plus hiss (HP 2 kHz) and a hum (100/120 Hz) on AC electrodes.
- Long arc raises event amplitude and lowers rate. Sticking cuts the sound to a dead buzz (transformer hum) plus a bright "clack" when freed.

**TIG:**
- DC: soft hiss (HP 3 kHz, −30 dB relative to MIG) whose level tracks the pedal.
- AC: an asymmetric square wave at f_AC (balance = duty cycle), differentiated, giving a buzz rich in odd and even harmonics.
- HF start: a 1–2 kHz crackly "zzzt" for 0.2 s.
- Pulsed: amplitude modulation at f_pulse.

**Oxy-acetylene:**
- Roar: brown noise through LP 1–1.5 kHz, gain ∝ flow^1.5.
- Oxidizing flame: plus a hiss band at 4–8 kHz.
- Lighting pop: 20 ms noise burst with LP sweep 3 kHz → 200 Hz.
- Backfire: a 5 ms crack plus a 60 ms tail.

**Spot weld:**
- Pneumatic "chunk" (LP noise 200–600 Hz, 40 ms).
- Hum at 2·f_mains (sine plus 3rd/5th harmonics) for the weld time.
- Small sizzle.
- Expulsion: a hard crack plus spark-spray hiss.

**Ambient feedback sounds (huge for satisfaction):**
- Slag "ticking/pinging" as it cools: random 3–8 kHz sine pings with 20–80 ms decay, rate decaying from 10/s to 0 over 5–20 s.
- Spatter hitting the floor: small ticks.
- Cooling metal "tink".
- Chipping-hammer hits.
- Wire-brush scrub: noise BP 3–6 kHz, AM by brush velocity.

### 3.2 Web Audio architecture
```js
// main thread
await ctx.audioWorklet.addModule('weldSynth.worklet.js');
const node = new AudioWorkletNode(ctx, 'weld-synth', { numberOfOutputs: 1, outputChannelCount:[2] });
// per frame: push params (no allocation)
node.port.postMessage({ proc: 1, V, I, wfs, arcLen, ctwd, on, pedal, quality });
// also use AudioParams (k-rate) for smoothed values: node.parameters.get('arcLen').setTargetAtTime(L, ctx.currentTime, 0.02)
node.connect(convolver /* small booth IR 0.4s */).connect(master);
```
```js
// weldSynth.worklet.js (core of MIG short-circuit)
class WeldSynth extends AudioWorkletProcessor {
  constructor(){ super(); this.t=0; this.nextShort=0; this.phase=0; this.prevP=0; this.lp=0; this.hp=0;
    this.port.onmessage = e => Object.assign(this, e.data); }
  process(_, outputs){
    const out = outputs[0][0], dt = 1/sampleRate;
    for (let i=0;i<out.length;i++){
      let V=this.V, I=this.I;
      if (this.on){
        if (this.t >= this.nextShort){ this.shortT = 0.001 + 0.002*Math.random(); this.shortStart=this.t;
          const f = this.fsc; this.nextShort = this.t + (1/f)*(1 + this.jit*gauss()); }
        const ts = this.t - this.shortStart;
        if (ts < this.shortT){ V = 3; I = this.I + 1e5*ts; }           // short: V drops, I ramps
        else if (ts < this.shortT+1e-4){ V = 35; }                     // re-ignition spike
      } else { V=0; I=0; }
      const P = V*I, dP = (P - this.prevP)/dt; this.prevP = P;
      let s = dP*1e-7 + this.on*this.hissGain*(Math.random()*2-1); // arc hiss
      this.hp = 0.97*(this.hp + s - (this.lastS||0)); this.lastS = s;  // 1-pole HPF ~250Hz
      out[i] = Math.tanh(this.hp*this.gain);                           // soft clip
      this.t += dt;
    }
    outputs[0][1]?.set(out); return true;
  }
}
registerProcessor('weld-synth', WeldSynth);
```
- Fallback with no AudioWorklet: a pre-generated 2 s noise AudioBuffer → BiquadFilter (bandpass) → GainNode. Schedule click envelopes with a 100 ms look-ahead scheduler (`setValueAtTime`/`setTargetAtTime`).
- Spatialize with a PannerNode (HRTF) at the torch.
- Mix the helmet "muffle": LP at 6 kHz when the helmet is down.

---

## 4. Visuals

### 4.1 Arc glare, HDR and helmet shade
- **Arc luminance:** the core is ~10⁷–10⁸ cd/m² (blinding), and the pool is ~10⁴–10⁵ cd/m². Store the arc as an HDR emitter (RGBA16F) at ~10⁴–10⁵× scene-white values.
- **Arc colours:**
  - Argon MIG/TIG: blue-violet/white core with a lavender halo, (0.75, 0.8, 1.0) × intensity, plus a purple fringe (0.6, 0.4, 1.0).
  - CO2: whiter.
  - Stick/flux: warm (1.0, 0.85, 0.6) with orange sodium flare.
- **Shade number S ↔ luminous transmittance τ:** **τ = 10^(−(3/7)(S − 1))**.
  - S 3 (auto-darkening light state) gives τ ≈ 0.14
  - S 10 gives 1.4×10⁻⁴
  - S 11: 5.2×10⁻⁵
  - S 13: 7.2×10⁻⁶
- **Recommended shade** (AWS F2.2 / ANSI Z49.1):
  - SMAW 60–160 A: 10; 160–250 A: 12
  - GMAW 60–160 A: 11; 160–250 A: 12
  - GTAW <50 A: 10; 50–150 A: 12; 150–500 A: 14
  - Gas welding: 4–6 (didymium lens to cut sodium flare)
  - Brazing: 3–4
- **Auto-darkening helmet:** switches light → dark in 1/20,000–1/25,000 s. Dark → light delay is 0.1–1.0 s (user setting). Classic lenses tint green; "true colour" lenses are near-neutral or bluish.
- **Implementation:**
  - `exposure = baseExposure * (helmetDown ? τ(S) : 1)`, with no smoothing for darkening (instant) and the user's delay for lightening.
  - Without the helmet, the arc blows out the frame. Apply a glare "flash" (afterimage: an accumulated luminance buffer decaying with τ ≈ 1.5 s, subtracted in complementary colour) and an arc-eye warning meter.
  - Helmet overlay: lens-shaped vignette, green colour matrix, faint dirty-lens and scratch texture lit by the arc (great for realism), and a subtle reflection of the player's face/hood.
  - Bloom: Unreal-style mip-chain bloom (5–6 levels). Threshold so only the arc/pool/spatter exceed it. Add anamorphic streaks (horizontal blur of the brightest mip) and a small lens-flare ghost.
  - Tone map with **AgX or ACES**, after shade exposure.
- **Arc light on the scene:**
  - One flickering point light at the arc. Intensity = arc power × (1 + 0.3·noise at the short-circuit rate); colour as above.
  - Use it for shadows (cube shadow map 512², or a single spot shadow pointing down).
  - The flicker drives the shadows and the smoke illumination. This is THE most recognizable visual cue in real weld footage.

### 4.2 Pool rendering
- **Geometry:** an elliptical/teardrop disc mesh (or a region of the heightfield) of size w × (L_front + L_tail) from §2.2. Surface height comes from the puddle layer.
- **Surface motion:** pool surface wave h_pool = Σ capillary waves (k ≈ 2π/1.5 mm, ω from dispersion ω² = (σ/ρ)k³, σ ≈ 1.8 N/m, ρ = 7,000) plus a droplet-impact ring at each short-circuit event. Reflection of the arc, i.e. specular from the HDR arc, gives the shimmering highlight welders track.
- **Emission:** Planck at T(x) from Rosenthal; the leading edge is hottest.
- **Detail:** oxide/slag islands drift on the surface (flow map, §2.3), with a dark silhouette at the "keyhole/arc crater" under the arc.

### 4.3 Spatter
- **Spawn:**
  - MIG per short-circuit event: P(spatter) = 0.05 (perfect) to 0.8 (bad), 1–6 droplets.
  - Globular: 3–10 droplets per detachment.
  - Stick: continuous rate 20–150/s.
  - Spot expulsion: a burst of 200–800.
- **Droplets:** diameter 0.2–1.5 mm (log-normal, median 0.4 mm). Speed 1–8 m/s in a cone of 60–80° around the reflected arc axis, biased backward/upward. Initial T 2,300–2,700 K.
- **Physics** (GPU particles via transform feedback, or a GPGPU texture of 16k particles):
  - x += v dt; v += g dt − k_d·v|v| (drag, k_d ≈ 0.4/d[mm] s⁻¹·m⁻¹)
  - Cooling (lumped): dT/dt = −6/(ρ c d)·[h(T−T∞) + ε σ (T⁴ − T∞⁴)], ρc = 5e6, ε = 0.4, h = 50.
  - A 0.5 mm droplet loses ~860 K/s at 2,000 K, so it glows for ~0.8–1.5 s and visibly shifts white → orange → red. That colour ramp comes "for free" from blackbody(T).
- **Collision:** with the heightfield/plane.
  - If T > 1,300 K and the surface is steel: **stick** and become a permanent spatter ball (decal + tiny sphere instance, dark oxidized). These must be ground or anti-spatter-sprayed (cleanup mini-game, score penalty).
  - Otherwise bounce: e = 0.3, friction 0.5, plus small fragmentation (split into 2–3 when speed > 4 m/s and T > 1,700 K).
- **Rendering:** stretched billboards (motion-blurred along velocity, length = |v|·shutter), additive HDR emission, and bloom.
- **Oxy-cut / grinding sparks** are different: burning iron sparks that branch ("star bursts" from carbon). Separate system, see the cutting/grinding brief.

### 4.4 Smoke and fume
- **Rates:** GMAW 0.2–0.6 g/min, FCAW 0.5–2, SMAW 0.2–0.7 (7018 is heavy), TIG ~0.01 (almost none, a faint haze).
- **Plume:** a buoyant column. Initial velocity 0.3–1 m/s, entraining and widening at ~0.15·height (spread half-angle ~8–12°), curling with curl-noise turbulence (scale 3–10 cm).
- **Render:** soft particles (depth fade) with 400–2,000 sprites. Lighting: emissive/forward-scattered by the arc (Henyey-Greenstein g ≈ 0.6) so the plume glows bright near the arc and fades to grey-brown above it.
- **WebGPU path:** 3D froxel/volume texture (64³) advected with semi-Lagrangian steps and ray-marched, with arc light scattering. Volumetric glow is a "next-gen" signature.
- **Fume extractor:** a toggle that bends the plume toward the hood (gameplay: visibility vs. a ventilation score).

### 4.5 Slag (SMAW/FCAW)
- **Thickness:** 7018 ~1–2 mm, 6013 ~1 mm (easy release), 6010 thin and tenacious. Colour: dark grey-brown, glossy to matte; ~1,200 °C slag glows orange then darkens.
- **Representation:** a shell mesh over the bead (the bead profile offset by t_slag along the normal) split into **chunks** every 15–40 mm along s. Each chunk has Voronoi-shaped edges plus lateral splits into 1–3 strips.
- **Adhesion:**
  ```
  A = A0·(1 + 2·badQuality)·f(T)
  ```
  - Release is easier when cool, below ~200 °C, because of thermal-contraction mismatch.
  - When quality is high and the slag is cool, chunks **self-lift** (curl up at the edges) and a single strike releases a long ribbon.
  - Chipping hammer strike impulse J > A·chunkLength releases the chunk as a rigid body (simple Verlet body; curl via bend modes).
- **Reveal:** remove the slag mesh to show the bead underneath, with ripples, a glossy silvery/blue-gold heat-tinted surface, and any slag inclusions as dark pits.
- **Sound:** pinging during cooling, then a satisfying "clack" plus tinkle on release.

### 4.6 Glowing bead cooling and tint
- The bead and plate texels show emission(T) (blackbody × ε) over the base PBR.
- Oxide/tint accumulates (§2.6) and is permanent.
- The tint is **banded parallel to the bead**: bands follow the max-T isotherms (gold at ~8–12 mm from the centre for stainless, then blue, then purple, then straw at the outer edge). That falls out of the heat field automatically.

---

## 5. Real-time implementation techniques

### 5.1 Bead representation: options
| Option | Pros | Cons | Verdict |
|---|---|---|---|
| **A. Swept-profile mesh** (rings every Δs = 0.4–0.6 mm, 16–24 verts/ring) | Arbitrary 3D joints (fillet, pipe, overhead); real silhouettes; cheap | Overlapping passes or weaves can self-intersect; blending into the plate needs toe smoothing | **Primary** for v1 |
| **B. Heightfield / displacement map in plate UV space** (Lincoln "wexel" patents: PHED channels = Puddle, Heat, Extra, Displacement; particle-driven puddle; height conserved when puddle → solid) | Multi-pass, weave, stacking, crater, burn-through holes, undercut grooves all in one field; constant cost | Needs a dense mesh or POM; only for 2.5D surfaces; UV seams | **Secondary / v2**: per-coupon high-res patch (e.g. 1024×256 over the weld zone at 0.15 mm/texel) |
| C. SDF/metaballs (smooth union of capsules) | Gorgeous blends | Ray-marching cost; collision/painting is hard | Only for the pool blob or the WebGPU tier |

**Recommendation:** A for the bead plus a B-style plate texture set for heat, tint, max-T, oxide, porosity pinholes, undercut groove, spatter decals and holes. With the WebGPU tier, move to a B heightfield patch with tessellated displacement.

### 5.2 Bead ring data (struct-of-arrays, preallocated)
```js
const MAX_RINGS = 8192;            // 8192 * 0.5 mm = 4 m of bead
const bead = {
  n: 0,
  pos:   new Float32Array(MAX_RINGS*3),   // centreline on joint (base, not crown)
  tan:   new Float32Array(MAX_RINGS*3),
  nrm:   new Float32Array(MAX_RINGS*3),   // joint normal (bisector for fillet)
  width: new Float32Array(MAX_RINGS),     // w (mm)
  height:new Float32Array(MAX_RINGS),     // h (mm), parabolic crown
  pen:   new Float32Array(MAX_RINGS),     // penetration (for cut/etch view)
  phase: new Float32Array(MAX_RINGS),     // accumulated ripple phase Φ (cycles)
  tail:  new Float32Array(MAX_RINGS),     // pool trailing length L_tail at freeze time
  shape: new Float32Array(MAX_RINGS),     // teardrop exponent n
  asym:  new Float32Array(MAX_RINGS),     // lateral bias (aim error → lopsided bead)
  defect:new Uint16Array(MAX_RINGS),      // bitmask: POROSITY|UNDERCUT_L|UNDERCUT_R|COLDLAP|...
  quality:new Float32Array(MAX_RINGS),
  tFreeze:new Float32Array(MAX_RINGS)     // sim time when solidified (for glow)
};
```
- A ring is **committed when the pool's trailing edge passes it** (s_ring < s_arc − L_tail). Until then the pool mesh covers it.
- Ripple phase: Φ += Δs/λ for continuous sources, or Φ += 1 per discrete event (dab, pulse, weave peak) distributed over the λ just travelled.
- Geometry: a ring has N verts across u ∈ [−1, 1]:
  ```
  x = w/2·u·(1+ toeFlare)
  y = h·(1 − u²)^κ
  ```
  κ ≈ 1 for parabolic, < 1 for a "ropey" convex bead. Add 2 extra "toe" verts at |u| = 1.15 that lie on the plate with a slight negative offset (undercut depth) or positive offset (cold lap overhang). Index the strip; use `geometry.setDrawRange` and `attribute.addUpdateRange` (r159+) to upload only new rings.
- **Fillet (T-joint):** the profile spans the two plate planes. Map u < 0 onto plate A and u > 0 onto plate B, with the crown along the bisector. The concave/convex fillet reads from h.

### 5.3 Ripple shading (analytic normals)
Per-vertex attributes: `aS` (arc length, mm), `aU` (−1..1), `aPhase` (Φ), `aW`, `aH`, `aTail`, `aShape`.
```glsl
// fragment (or vertex for displacement): bead height with ripples
float trailOffset(float u, float tail, float n){ return tail * (1.0 - pow(max(1.0-u*u,0.0), n)); }
float rippleProfile(float x){ // asymmetric sawtooth-ish crest: sharp rise (fresh freeze), slow decay
  x = fract(x); return smoothstep(0.0,0.15,x) * (1.0 - smoothstep(0.15,1.0,x));
}
float beadHeight(float s, float u, float phase, float w, float h, float tail, float n, float lambda){
  float base  = h * pow(max(1.0-u*u,0.0), 0.9);
  float ph    = phase - trailOffset(u,tail,n)/lambda;      // curve crests into chevrons/dimes
  float amp   = 0.06*h*(0.4+0.6*(1.0-u*u));               // ripples ~5-8% of crown, fade at toes
  return base + amp * rippleProfile(ph);
}
// normal: finite difference in (s,u) param space using analytic function (no dFdx faceting)
vec3 beadNormal(...){
  float e=0.02;
  float hs = (beadHeight(s+e,u,phase+e/lambda,...) - beadHeight(s-e,u,phase-e/lambda,...))/(2.0*e);
  float hu = (beadHeight(s,u+e/(0.5*w),phase,...) - beadHeight(s,u-e/(0.5*w),phase,...))/(2.0*e);
  return normalize(T*(-hs) + B*(-hu) + N);   // T: along bead, B: lateral (mm-space), N: up
}
```
- Add micro-roughness: a slightly rougher valley (roughness 0.35) and smoother crests (0.2). This gives the classic glint of a stack of dimes under moving light.
- Anisotropic hint: specular stretched across the ripple direction. Use the MeshPhysicalMaterial `anisotropy` (r159+) with direction = ripple tangent.

### 5.4 Heat field
- **Two-tier design:**
  1. **CPU gameplay grid:** Float32Array 128×128 per part (≈2.5 mm cells for a 300 mm plate). Deterministic. Feeds T0 for Rosenthal, preheat, distortion and defects.
  2. **GPU visual grid:** RGBA16F/32F, 512² to 1024² per part in UV space. Ping-pong render targets. Channels: R = T, G = max T (for HAZ/tint), B = oxide thickness, A = melt-fraction/time-above-Tm.
- **FTCS update (2D thin-plate):**
  ```
  T' = T + dt·[ α·(T_E + T_W + T_N + T_S − 4T)/dx² + q''_arc/(ρ c d) − 2(h(T−T∞) + εσ(T⁴−T∞⁴))/(ρ c d) ]
  ```
  - **Stability:** dt ≤ dx²/(4α).
    - Steel (α = 8e-6, dx = 0.6 mm): dt ≤ 11 ms, so 2 substeps/frame at 60 fps.
    - Al (α = 6.5e-5): dt ≤ 1.4 ms, so 12 substeps (trivial on GPU at 512²). Or coarsen dx to 1.2 mm, giving 3 substeps.
    - Copper: ~20 substeps, or use a Jacobi/ADI implicit step.
  - **Latent heat:** apparent heat capacity c_eff = c + L/(T_l − T_s) in the mushy range. This gives the "plateau" where the pool lingers while freezing, and the visible freeze front.
  - **Multi-part joints:** couple seams by a conductance pass that samples matched texel lines (precomputed seam map). Pipes: wrap U with RepeatWrapping.
  - **Thick plates:** 2.5D. Use 4 depth layers in a texture array; vertical conduction between layers enables penetration and back-side tint/burn-through.
- **Max-T and oxide passes:**
  ```
  G = max(G, T)
  if T > 520 K: B += dt·A·exp(−Q/(R·T))/(2·max(B, 1e-3))   // parabolic oxide
  ```
  Oxide growth is off under shielding gas. Use a `shieldMask` from the gas-cone footprint: radius ≈ 8–12 mm × coverage factor. Leave post-flow coverage for the TIG post-flow time.

### 5.5 Pool and bead coupling (per frame, CPU)
1. Read local T0 from the CPU grid at the arc.
2. Compute q (η, V(L_arc), I(WFS, CTWD) or pedal), then w, L_tail, p, Pe and n from §2.2. Low-pass w with τ ≈ 0.1 s: the pool has thermal inertia, and this stops the bead from jittering with the mouse.
3. Compute A_d from the mass balance, then h.
4. Apply aim error: asym = clamp(e_aim/(w/2), −1, 1) to bias the profile; undercut on the far toe.
5. Apply work-angle error: the side the arc points at gets more heat (undercut there), and the other side cold-laps.
6. Evaluate the defect hazard rates (§1.7). Draw Poisson events per Δs (pores) or set continuous fields (undercut depth).
7. Advance the ripple phase. Commit rings behind the tail.
8. Inject q''(r) into both heat grids (Gaussian, centre offset slightly ahead by sin(θ_t)·L_arc).
9. Burn-through: if p ≥ d·0.95 and w > 2.5·d, punch a hole in the plate's alpha/height mask with a growing radius. Spawn drips (glowing droplets falling from the underside).

### 5.6 Quality scoring (VRTEX-like, game-tuned)
- Trainers (VRTEX 360/360+) score **work angle, travel angle, travel speed, CTWD, aim/position**.
  - Instructors set the tolerance per parameter (e.g. work angle 45° ± 5°).
  - The trace is shown live on a "LASER" chart (one colour per parameter) with a red target line and white tolerance lines.
  - Defects (porosity, undercut, incomplete fusion, slag inclusion, burn-through, spatter, concavity/convexity) also reduce the score.
  - Patents describe virtual cut-and-bend testing of the weldment. Lincoln's "Virtual testing and inspection of a virtual weldment" family (US 8,657,605 etc.) is the template for our reward reveal.
- **Per-parameter score** (sampled every Δs = 1 mm):
  ```
  e = |x − x_target|
  s = e ≤ tol ? 1 : clamp(1 − (e − tol)/band, 0, 1)
  ```
  | Parameter | Target | tol | band |
  |---|---|---|---|
  | CTWD (MIG) | 12 mm | ±3 mm | 5 mm |
  | Arc length (stick) | 1×d_e | ±1 mm | 2 mm |
  | Work angle | 45° fillet / 90° butt | ±5° | 10° |
  | Travel angle | +10° push (MIG), −10° drag (stick/FCAW), +15° (TIG) | ±5° | 10° |
  | Speed | v* for the target bead width | ±15% | 30% |
  | Aim | 0 | ±1 mm | 2 mm |
- **Consistency:** coefficient of variation of bead width CV_w = σ_w/μ_w (great < 4%, good < 8%, poor > 15%). Also ripple-pitch CV and speed CV over a 20 mm window.
- **Total:**
  ```
  Score = 100 · Π_i s̄_i^{w_i} · (1 − Σ defects·penalty) · consistencyFactor
  ```
  This is a weighted geometric mean, so one terrible parameter hurts. Grades: S ≥ 95, A ≥ 85, B ≥ 70, C ≥ 55, Fail.
- **Visual inspection pass** (after cooling): bead profile vs gauge (fillet leg size, convexity ≤ 0.07·w + 1.5 mm as in AWS D1.1 style limits), undercut ≤ 0.8 mm, porosity count, crater filled.

---

## 6. "Satisfaction" design

What makes weld videos satisfying, and how we deliver each:
1. **Perfect stack of dimes:** uniform, evenly spaced, overlapping crescents that glint under a moving light. Deliver it with analytic ripple normals, an anisotropic spec, and an **inspection light**: the player sweeps a flashlight or rotates the coupon, and a turntable "beauty" camera shows the glints marching along the bead. Show the ripple-pitch CV as a "rhythm" meter. TIG dab cadence gets an optional metronome that fades away as the player improves.
2. **The rhythm:** the frying-bacon sound is a real-time feedback channel; welders tune by ear. Make the sound *the* tuning UI: when V/WFS is in the sweet spot, the sizzle becomes regular and dense. That feels like hitting a groove (like a rhythm game). Add very subtle haptics (gamepad rumble at the short-circuit envelope).
3. **Slag peeling off in one piece:** cooling pings build anticipation ("it's releasing itself"), then a tap and a long curled ribbon pops off with a clack, revealing a shiny bead with a rainbow heat tint. Use slow-mo (0.25×) on release when chunk length > 80 mm, and a particle puff of slag dust.
4. **Heat-tint gradient:** a crisp gold → bronze → purple → blue banding on stainless. Emphasize it with the thin-film shader (view-dependent shimmer). Players learn that *less* tint means better technique (a pro TIG weld shows a tight straw/gold band), so "tint width" becomes a score.
5. **Glow fade:** white → yellow → orange → cherry → dull red → dark over 5–30 s. Let the player hover over it (pyrometer readout) and hear the ticking. A "quench" bucket gives a steam burst with a hiss sound and an instant colour change. Good on carbon steel; warn on hardenable steels (cracking).
6. **The pool as the star:** under the helmet the world goes dark except the bright, swirling, shimmering puddle with a crisp arc. A shade-10 view with readable pool detail is the defining aesthetic. Use local tone-mapping so the pool interior shows flow and oxide specks rather than a white blob.
7. **Reveal mechanics (proof of quality):**
   - **Cut and etch:** saw the coupon (another agent's cutting system) and apply an etch. The cross-section shows the fusion boundary, HAZ bands (from the max-T texture), penetration profile and internal pores.
   - **Bend test:** the coupon bends 180° in a press. A good weld stretches smoothly; lack of fusion or porosity opens visible cracks.
   - **X-ray mode:** shows subsurface porosity and inclusions as dark blobs on a radiograph film.
   - **Spot-weld peel test:** a button pull-out.
8. **Clean-up loop:** wire-brush the tint off (a brush-strength mask), grind spatter balls flush (sparks), passivate stainless with pickling paste so the tint fades over 2–5 s with a nice dissolve. These are short, tactile, ASMR beats between welds.
9. **Progression:** sheet steel (forgiving) → stick on dirty plate → MIG fillets/vertical-up (gravity sag: bead droops when v is slow and the position is vertical/overhead, giving icicles) → TIG stainless (tint scoring) → aluminium AC (no-glow hazard, cleaning band) → titanium (silver-or-fail) → pipe 6G (wrapped UV, position changes).
10. **Juice budget:**
    - Arc-start flash plus auto-darkening "click" sound and a lens tint snap.
    - Screen-space micro-shake on stick strikes.
    - Bead-score floating text along the bead coloured by local quality (toggle).
    - A photo mode with the HDR glow.

---

## Concrete recommendations for our engine

### P0: core loop (must ship)
1. **`WeldProcess` table** (JSON): per process, the ranges from §1 (I, V, WFS→I coefficient, CTWD, angles, η, V0 and E for the arc-voltage model, deposition efficiency, spatter base rate, fume rate, shade).
   Default MIG preset: 0.9 mm ER70S-6, 75/25, WFS 6 m/min, 19.5 V, CTWD 12 mm, push 10°.
2. **`Material` table:** k, ρc, α, T_s, T_l, L, ε_solid, ε_liquid, sulfurPPM, `tintLUT` id, carbon equivalent (CE) for cold cracking. Values from the §2.2 table.
3. **CPU thermal model per frame** (§5.5): Rosenthal thick vs thin by plate thickness: use the thin-plate (K0) form when d < 0.5·w_thick, else thick; blend linearly between 0.4 and 0.6·w_thick to avoid popping. Low-pass the outputs (τ = 0.1 s). CPU grid 128² for T0/preheat with 2–4 FTCS substeps.
4. **Bead = swept mesh** (§5.2), 20 verts/ring + 2 toe verts, Δs = 0.5 mm, preallocated 8,192 rings. Analytic ripple normal shader (§5.3) with λ = v/f_event:
   - MIG f = 5–8 Hz equivalent (whip) default
   - TIG f = dab rate
   - Stick f = 4–6 Hz from crackle-driven pool pulsing
5. **GPU heat texture** 512² RGBA16F per part: T, maxT, oxide, melt time. FTCS ping-pong with substeps = ceil(dt_frame·4α/dx²). Gaussian arc source r_b from §2.1. The emission and thin-film tint shader reads it.
6. **HDR pipeline:** HalfFloat render target → bloom (UnrealBloomPass or custom 6-mip dual-filter) → shade exposure τ = 10^(−3/7·(S−1)) → AgX tone map. One flickering arc PointLight with shadow.
7. **Audio:** one AudioWorklet `weld-synth` implementing the dP/dt model for MIG short-circuit, spray, stick crackle and TIG hiss/AC buzz. Params pushed every frame. Fallback: noise buffer + biquad + scheduled clicks.
8. **Scoring** (§5.6), with tolerances CTWD ±3 mm, angles ±5°, speed ±15%, aim ±1 mm, a geometric-mean total, and a live LASER-style strip chart.

### P1: depth and satisfaction
9. **Defect engine:** Poisson pores (rate λ_p = 0.02 + 2·(1 − gasCoverage) + 0.5·dirt per mm); undercut depth = 0.4 mm·max(0, (V−V_opt)/2 + (v/v*−1.2)·2); cold lap when h/w > 0.5 and p < 0.3 mm; burn-through rule; crater on abrupt stop; tungsten dip; hydrogen crack as a delayed event (spawn 10–60 s after cooling, when CE > 0.45, T0 < 100 °C and t8/5 < 4 s).
10. **Spatter GPU particles** (16k pool): ballistic + drag + radiative cooling, stick-or-bounce at 1,300 K, permanent spatter-ball instances (InstancedMesh, 2k max).
11. **Slag system:** chunked shell, adhesion model, hammer impulse, rigid-body ribbons, cooling pings.
12. **Thin-film heat tint:** oxide thickness via the parabolic Arrhenius law, under a shield mask. Airy single-layer interference shader (n = 2.5), with a LUT fallback using the BSSA thresholds (290/340/370/390/420/450/540/600/700 °C).
13. **Pool shader:** flow-map advection with Marangoni sign, capillary wave ripples, a droplet impact ring per short-circuit event (shared event bus with the audio).
14. **Smoke:** 1–2k soft particles, curl noise, arc-lit forward scattering.

### P2: next-gen tier (WebGPU)
15. **Heightfield weld patch** (wexel-style: Puddle/Heat/Extra/Displacement, RGBA32F at 0.15 mm/texel) with compute-shader puddle-particle deposition (SPH-lite, 2–4k particles), tessellated or ray-marched displacement. Enables weave, multi-pass and arbitrary bead stacking.
16. **Volumetric fume** 64³ froxel grid with arc in-scattering. Afterimage/flash-blindness buffer.
17. **2.5D multi-layer heat** (4 depth slices) for real penetration, back-side tint and sugaring. Cross-section "cut and etch" view rendered from the max-T layers.
18. **Distortion:** transverse shrinkage and angular bend applied as a vertex deformation of the plate after cooling. Hand-off to the forming/deformation brief.

### Key constants cheat-sheet
```
η: TIG 0.7, MIG 0.85, Stick 0.8, FCAW 0.8, Oxy 0.4
V_arc = V0 + E·L: MIG V0=12,E=1.0; TIG V0=10,E=0.8; Stick V0=13,E=2.5
MIG 0.9mm: I ≈ 16·WFS[m/min]+25; V_opt ≈ 14 + WFS[m/min]; spray if I>170 & V>24
f_shortcircuit 20–200 Hz (peak at V_opt, σ_V=1.5V)
L_pool = q/(2πkΔT);  w = 2√(2(q/v)/(π e ρc ΔT));  h = 1.5·A_d/w;  p ≈ 0.5w·M_mode
λ_ripple = v/f_event;  chevron exponent n from Pe = v·w/(2α)
FTCS: dt ≤ dx²/(4α)
Shade τ = 10^(−3(S−1)/7); default S=11 (MIG), 10 (Stick), 10–12 (TIG), 5 (Oxy)
Spatter: d 0.2–1.5mm, v 1–8 m/s, T0 2500K, stick if T>1300K
Stainless tint °C: 290 pale straw / 340 straw / 390 brown / 420 purple-brown / 450 purple / 540 blue / 600 dark blue / >700 grey
Steel temper °C: 220 pale yellow / 240 straw / 255 brown / 270 purple / 290 dark blue / 310 light blue / 330 grey
Glow: Draper 525°C; ε steel oxide 0.8, liquid 0.35, Al 0.08
Spot weld: nugget d = 5√t; 1mm steel → 9 kA, 10 cyc, 2.5 kN
```

### Sources consulted (search results; page fetches blocked)
- BSSA/tubingchina heat-tint chart: https://tubingchina.com/Heat-tint-temper-colours-on-stainless-steel-surfaces-heated-in-air.htm
- Tutco stainless colours: https://tutco.com/blog/ask-ian-stainless-steel-temperatures
- Heat Treat Today heat-tint article: https://www.heattreattoday.com/?p=69814
- Short-circuit rate 20–200/s and "frying bacon": https://engineerfix.com/what-is-short-circuit-transfer-welding/ ; https://yeswelder.com/blogs/yeswelder/gmaw-metal-transfer-modes ; TWI: https://www.twi-global.com/technical-knowledge/job-knowledge/mig-mag-developments-in-low-heat-input-transfer-modes-133
- Arc sound ∝ d(UI)/dt: US patent 4,435,631; GTAW arc-sound analysis (doi 10.1108/02602280910967657); https://hrcak.srce.hr/file/30558
- Ripple formation: Hu/Guo/Tsai IJHMT 2008 (https://web.mst.edu/tsai/publications/Hu-IJHMT-2008-54.pdf); Rao et al. JAP 2010; NASA NTRS 19990041942
- VRTEX scoring/LASER screen: https://prodcd.lincolnelectric.com/en/Education/Resources/Tips-and-Tricks/How-to-Read-the-LASER-Screen ; https://lincolnelectric.com/en/Education/Training-Programs/Education-Products/Welding-Training-Systems/Virtual-Trainers
- Wexel/PHED displacement model and virtual testing: Lincoln Global patents US 8,657,605; 8,911,237; 9,011,154; 10,720,074
- Games/trainers: Welding Simulator (Steam app 3035150, DM Soft), ForgeX (Quest), Fronius Welducation
