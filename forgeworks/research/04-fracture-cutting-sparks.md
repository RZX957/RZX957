# 04 — Fracture, Cutting, Grinding, Machining & Sparks

Implementation brief for the Forgeworks browser engine (Three.js r17x, WebGL2 baseline, WebGPU optional, ES modules, no server).

**Sources and confidence.** WebSearch worked. WebFetch was blocked for every host tried (wikipedia, tpub, ispatguru: DNS not allowed). Numbers come from search snippets: NAVEDTRA/Army spark-test manuals, Liu et al. 2019 *Fire Technology* (spark temperature and velocity), the three.js ConvexObjectBreaker docs, the three-pinata README, three-bvh-csg and manifold notes, and K_IC tables (efunda, chemeurope). The rest is standard metallurgy and machining handbook knowledge (ASM, Machinery's Handbook level). Values marked "≈" are game-grade: right to within a factor of about 1.5, which is enough for believable behaviour. Tune them, but keep the ratios between metals. Those ratios are what make the sim read as "real".

---

## 1. Fracture mechanics → game rules

### 1.1 Core equations

- **Griffith (brittle):** σ_f = √(2Eγ_s / (πa)), where a is crack half-length.
- **LEFM (Irwin):** K_I = Y·σ·√(πa). Fracture occurs when K_I ≥ K_IC. Y ≈ 1.12 for an edge crack, 1.0 for a centre crack.
- **Energy release rate:** G_c = K_IC² / E (plane stress) in J/m².
- **Plastic flow (Hollomon):** σ = K·εⁿ. Necking starts at true strain ε = n (Considère criterion: dσ/dε = σ).
- **Fatigue, high-cycle (Basquin):** σ_a = σ_f′(2N)^b with b ≈ −0.085 (−0.05 to −0.12).
- **Fatigue, low-cycle (Coffin–Manson):** Δε_p/2 = ε_f′(2N)^c with c ≈ −0.6 (−0.5 to −0.7). For hand bending, ε_f′ ≈ true fracture ductility = ln(1/(1−RA)).
- **Damage (Miner):** D = Σ n_i/N_i. Failure when D ≥ 1.
- **Bending strain** in a wire or bar of radius r (or half-thickness) bent to centreline radius R: ε_max = r/R.
- **Plastic heating:** about 90% of plastic work becomes heat (Taylor–Quinney β ≈ 0.9). ΔT = β·σ·Δε_p / (ρ·c_p).
  - Example: steel at σ = 400 MPa and Δε_p = 0.05 per bend gives ΔT ≈ 0.9·400e6·0.05 / (7850·490) ≈ **4.7 K per bend** in the hinge.
  - Ten fast bends take it to about 50–70 °C: warm to the touch, not glowing. That matches reality.

### 1.2 Material fracture table (room temperature unless noted)

| Material | K_IC MPa√m | CVN (Charpy V) J | Elong. % | n (Hollomon) | DBTT | Room-T fracture mode | Fracture-face look |
|---|---|---|---|---|---|---|---|
| Gray cast iron | 6–20 | 3–10 | <1 | — | none (always brittle) | brittle snap along graphite flakes | dark grey, granular, matte, graphite "soot" |
| White cast iron | 3–5 | 2–5 | 0 | — | — | shatters | silvery-white, crystalline |
| Ductile (nodular) iron | 30–50 | 10–20 | 10–18 | 0.15 | ≈ −20 °C | ductile-ish | grey, fine grain |
| Mild steel 1018/1020 | 100–150 (EPFM) | 100–250 upper / 3–10 lower shelf | 25–36 | 0.22 | −30…+10 °C | ductile cup–cone | dull grey, fibrous, 45° shear lips |
| Medium-C 1045 normalized | 50–80 | 20–50 | 16–20 | 0.17 | ≈ +20 °C | mixed | grey, partly granular |
| Tool steel O1/W1 **hardened** (HRC 62) | 12–25 | 3–8 | <1 | 0.05 | — | snaps, can shatter | fine bright grey "silky-crystalline", flat |
| Tool steel **annealed** | 40–60 | 30–60 | 15–20 | 0.18 | ≈ 0 °C | bends | grey fibrous |
| 4340 Q&T | 50–100 | 40–80 | 12–15 | 0.10 | ≈ −50 °C | ductile | fine fibrous |
| Austenitic stainless 304 | >200 (no valid K_IC) | 150–300, still >100 at 77 K | 50–60 | 0.45 | **none (FCC)** | extremely ductile, heavy work hardening | silky fibrous, very deep neck |
| Al 6061-T6 | 29 | 15–20 | 12 | 0.08 | none | ductile, modest neck | light grey fibrous, slant (shear) fracture |
| Al 7075-T6 | 24–29 | 8–12 | 11 | 0.11 | none | slant ductile | fine grey |
| Pure Al 1100-O | 14–28 (hi plasticity) | >50 | 35–45 | 0.25 | none | necks to a point | chisel point |
| Cu annealed | >100 (no K_IC) | 50–100+ | 45–50 | 0.44–0.54 | none | necks to a chisel edge | pinkish fibrous |
| Brass 70/30 | 50–100 | 40–90 | 55–65 | 0.49 | none | ductile | yellow fibrous |
| Ti-6Al-4V | 55–75 (some refs 44–116) | 15–25 | 10–14 | 0.04–0.08 | none-ish (HCP) | shear | grey fine |
| Tungsten (pure) | 5–20 RT | <5 RT | ≈0 RT | — | **200–400 °C** | brittle at RT, ductile hot | bright crystalline, intergranular |
| Hardened file | 10–15 | <5 | 0 | — | — | shatters (dangerous shards) | very fine grain, bright |

**Elastic and thermal constants (per metal):**
- Steel: E 200–210 GPa, ρ 7850, c_p 490 J/kgK, k 50 W/mK.
- Cast iron: E 100–120 GPa.
- Stainless: E 193 GPa, k 16.
- Al: E 69 GPa, ρ 2700, c_p 900, k 167.
- Cu: E 117–130 GPa, ρ 8960, c_p 385, k 400.
- Brass: E 100 GPa.
- Ti: E 114 GPa, ρ 4430, c_p 526, k 7.
- W: E 411 GPa, ρ 19300.

### 1.3 Ductile-to-brittle transition (DBTT)

BCC metals (ferritic steels, cast iron, W, Mo, Cr) lose toughness steeply below the DBTT. FCC metals (Al, Cu, Ni, austenitic stainless, brass) do not. Charpy curve model (tanh):

```
CVN(T) = L + (U − L)·0.5·(1 + tanh((T − T0)/C))
  mild steel: L = 5 J, U = 200 J, T0 = −10 °C, C = 15 °C
  1045:       L = 4,   U = 60,    T0 = +20,   C = 20
  ductile Fe: L = 4,   U = 18,    T0 = −20,   C = 15
  FCC metals: CVN constant (C → ∞)
```

Reference anchors: Titanic hull plate DBTT was about +30 °C (seawater −2 °C put it on the lower shelf). Liberty-ship failures were similar.

**Game moments:**
- **"LN₂ dunk then hammer"** (77 K). The mild-steel bar shatters with a crystalline face. The copper, aluminium and 304 bars only bend. This is the best teaching moment in the domain.
- **Hot metal is never brittle.** Above about 0.5·T_m (steel above ≈ 650 °C) everything is ductile and forgeable.
- **Hot short:** high-S steel at 1000–1200 °C cracks on the edges when forged. Model it as edge-crack decals when S > threshold.
- **Burnt steel:** above ≈ 1300 °C in air, white sparkling at the surface, grain boundaries oxidise, and it crumbles under the hammer.

### 1.4 Fracture modes, cues and procedural looks

1. **Ductile (cup-and-cone).**
   - Sequence: uniform elongation, then a neck (diameter drops 40–80%), then voids nucleate, grow and coalesce. A flat fibrous centre follows, then a 45° shear lip all round. One half is a "cup" and the other a "cone".
   - Surface: microvoid dimples, a dull matte grey, *no sparkle*.
   - Render: albedo 0.45–0.55× base metal colour, roughness 0.70–0.85, metalness 0.8. Low-frequency dimple normal noise (Worley F1, cell ≈ 0.3–0.6 mm scaled up to about 1–2 mm for readability, inverted for dimples). Shear lip ring at the rim, roughness 0.5.
2. **Brittle cleavage.**
   - Flat, perpendicular to the maximum principal stress, no neck, about 0% reduction of area.
   - Transgranular facets glint ("crystalline", "sugary").
   - **Chevron / river marks** point back to the origin. Fatigue shows **beach marks**: concentric arcs from the origin, a smooth zone, then a rough final-overload zone.
   - Render: per-grain Voronoi cells (grain 0.05–0.3 mm real, scale to 0.3–1 mm). Each cell gets a random facet normal tilted 5–25° and roughness 0.15–0.35. The result is a "sparkle" that responds to light movement.
   - Add radial chevron lines (a normal-map pattern pointing back toward the origin) and an optional beach-mark ring set for fatigue failures.
3. **Intergranular ("rock-candy").** Temper embrittlement, hydrogen, burnt steel. Grain-shaped bumps (Voronoi F2−F1 ridge height). Slightly larger grains.
4. **Cast iron (gray).** Breaks along graphite flakes. The surface is a dark charcoal grey (albedo 0.18–0.25, roughness 0.85) and leaves a graphite smudge on the fingers. White iron is bright silvery and crystalline. *Visual identification of cast iron is exactly this dark fracture face.*
5. **Sheet tearing (Mode I/III).**
   - The tear front thins locally (necking band ≈ 1–2× sheet thickness wide), then the edges curl.
   - Torn edges are wavy with a slanted shear face.
   - Ductile sheet takes high tear energy and propagates only while the player keeps pulling. Brittle sheet (cast or hardened) cracks across instantly.

### 1.5 Game fracture decision (per impact or load event)

Use Charpy energy as the designer-facing number. Scale it by ligament area relative to the Charpy ligament (8 × 10 mm = 80 mm²).

```js
// on contact: J = impulse (N·s) from physics, m_eff = reduced mass
const E_imp = J*J / (2*m_eff);                           // J
const A = crossSectionAtHit_mm2;                         // from section query
let E_crit = CVN(T, metal) * (A/80) * notchFactor * hardnessFactor * damageFactor;
// notchFactor: 1 unnotched*3 (unnotched specimens ≈3× CVN), scored by grinder 0.35, saw cut 0.5, crack 0.15
// damageFactor = (1 - D_fatigue)
if (E_imp > E_crit) fracture(mode = CVN(T)<0.25*U ? 'brittle' : 'ductile');
else if (stress > yield) plasticBend(E_imp - elasticStore);   // M_p = σ_y·Z_p, Z_p = b·h²/4 (rect), d³/6 (round)
```

**Rules of thumb:**
- Plastic bend angle θ ≈ E_plastic / M_p.
- Brittle → instant fracture with 3–15 Voronoi chunks (more pieces for higher E_imp/E_crit).
- Ductile → **no instant fracture**. Start a neck or tear that needs sustained load. That makes ductile failure *earned* and slower, which is more satisfying.
- **"Score and snap"** (nick it with the grinder, clamp in the vice, one hammer tap → clean snap) is a free, accurate, satisfying mechanic. Hardened drill rod and cast iron snap on the score. Mild steel bends around it.

### 1.6 Necking and wire fatigue: 1D segment model (shared with the lathe tech)

Represent a bar or wire as N = 128–256 axial segments: `area[i]`, `epsP[i]` (accumulated plastic strain), `damage[i]`, `T[i]`.

```
Tension: F given; for each i: σ_i = F/area_i
  if σ_i > K·(epsP_i+ε0)^n:  dε = solve; epsP_i += dε; area_i = A0·exp(-epsP_i)  (volume conservation)
  seed area_i with ±0.5% noise → instability localises automatically (Considère) → neck.
  break when epsP_i > ε_f (true fracture strain = ln(1/(1−RA)): Cu 1.2, mild steel 1.0, 304 1.4, 6061-T6 0.5, cast iron 0.01)
Bending (wire fatigue): hinge segment strain amplitude ε_a = r/R_bend
  N_f = 0.5·(ε_a/ε_f′)^(1/c), c=−0.6  → damage += 0.5/N_f per reversal
  work hardening: σ_y rises; heat: T += β·σ·Δε/(ρ c_p), cool with τ≈3–10 s
  when damage>0.7: draw surface micro-crack decal; at 1.0: snap, cleavage-ish small face + beach marks
```

Render the radius profile with a vertex shader that reads a 1D float texture (Section 5.1). Necking then costs nothing to draw.

Calibrated feel: a 2 mm copper wire bent ±90° around a pair of pliers breaks in **≈4–10 reversals**. Coat-hanger steel takes 6–15. Spring/hard-drawn wire takes 2–4.

---

## 2. Real-time fracture algorithms

### 2.1 Voronoi fracture by plane clipping (the workhorse)

For a convex shape C and seeds s_i, each cell is C ∩ ⋂_{j≠i} H_ij, where H_ij is the half-space closer to s_i (plane through (s_i+s_j)/2 with normal s_j−s_i).

```
for each seed i:
  cell = convexPolyhedron(C)                       // vertices+faces (or half-plane list)
  neighbors = seeds sorted by |s_j − s_i|
  for j in neighbors:
     if |s_j − s_i| > 2·maxVertexDist(cell, s_i): break   // early-out
     cell = clipConvex(cell, plane(midpoint, normalize(s_j − s_i)))
  pieces.push(cell)
```

- Cost is O(n·k) with k ≈ 15–25 effective neighbours. 30 cells in JS take ≈ 1–3 ms.
- For **non-convex visual meshes**, clip the actual triangle mesh by each cell's planes: Sutherland–Hodgman per triangle, then cap each cut. Cap polygons from a convex cell are convex, so a fan triangulation is enough. That is what three-pinata does (port of OpenFracture for Unity, MIT, `@dgreenheck/three-pinata` v2, Three ≥ 0.158).
- three-pinata features: `DestructibleMesh(geometry, outerMat, innerMat).fracture(FractureOptions)`, Voronoi "3D" (realistic, slower) or "2.5D" (pattern extruded through the thickness — perfect for plates), plus slicing.
- **Interior faces** get material group 1 (the fracture-face shader from 1.4). UVs are triplanar in object space so pieces stay continuous.

**Impact-centred seed distribution** (dense near the hit, coarse far away):

```
r = R·u^p (u∈[0,1), p=2..3), dir = randomUnit biased toward hit normal plane for brittle plates
seed = hit + r·dir ; plus 3–6 uniform seeds for the far region
brittle (cast iron, hardened): n = 8–25, p = 2.5; glass-like radial: add 6–10 seeds on a ring
cold mild steel cleavage:      n = 4–10, p = 1.5 (fewer bigger pieces)
```

### 2.2 Müller, Chentanez & Kim 2013 — "Real Time Dynamic Fracture with Volumetric Approximate Convex Decompositions" (TOG 32(4), SIGGRAPH 2013)

1. Represent the object as a **VACD**: a set of convex volumes approximating it, plus the visual mesh.
2. A **fracture pattern** (precomputed Voronoi cells in pattern space) is **aligned to the impact point** at runtime.
3. Intersect every convex of the VACD with every pattern cell in the pattern's influence region. Convex ∩ convex is just plane clipping.
4. Clip visual-mesh triangles the same way.
5. Convex pieces in the same pattern cell that touch are **glued into one compound rigid body**. Pieces outside the region stay attached, so you get partial, local fracture.
6. Fracture is repeatable on the fragments, with unlimited generations, fast enough for games.

Takeaways for us:
- (a) Pre-store 3–5 patterns per material class (cleavage-radial, cast-iron-shatter, ductile-tear-strip).
- (b) Transform the pattern to the hit point and scale it by E_imp/E_crit.
- (c) Only cells within a radius detach.
- (d) Use the compound-collider approach in physics (Rapier supports multi-collider rigid bodies).

### 2.3 Other methods (comparison)

| Method | Runtime cost | Fidelity | Use for |
|---|---|---|---|
| Pre-fractured chunks + bond graph (NVIDIA Blast style) | ~0 at runtime; glue bonds break when the stress/impulse on a bond > threshold | Fixed pattern, but you can store many | Large props, cast-iron parts, anvil drops |
| Runtime Voronoi (2.1) in a Web Worker | 2–20 ms for 10–40 pieces | High, impact-aware | **Default for brittle breaks** |
| three.js `ConvexObjectBreaker` (`three/addons/misc/ConvexObjectBreaker.js`) | ms per cut; heavy GC | Convex only | Prototyping |
| CSG (three-bvh-csg / manifold-3d) | 10 ms – seconds | Exact | Final cuts, not per-frame |
| Crack-propagation decal / SDF crack texture | GPU only | Visual only | Pre-break cracks, fatigue, hot-short edges |
| Voxels (Teardown style) | Per-voxel edits ~ µs; raymarch is GPU | Blocky unless tiny voxels | Grinding/erosion, arbitrary damage |

**ConvexObjectBreaker internals and limits:**
- Constructor `(minSizeForBreak = 1.4, smallDelta = 1e-4)`. `prepareBreakableObject(mesh, mass, velocity, angularVelocity, breakable)` stores userData.
- `subdivideByImpact(obj, point, normal, maxRadialIterations, maxRandomIterations)` recursively cuts with radial planes that contain the impact point (rotated about the normal), then random planes. `cutByPlane(obj, plane, output)` classifies vertices by plane, splits straddling triangles, collects each side's points, and rebuilds each side as a **ConvexGeometry (convex hull)**.
- Limits:
  - Input must be convex. Non-convex input gets hulled.
  - Interior faces are not a separate material group and UVs are lost.
  - Flat-shaded hulls only.
  - Recursion stops at the size threshold.
  - Pieces are always convex wedges, which look like "pie slices" from radial cuts.
  - Allocation-heavy.
- In the official `physics_ammo_break` example, a break triggers when the Ammo contact impulse exceeds a fixed threshold (about 250).
- Good for convex stock (bars, blocks, plate) as a fallback. Prefer three-pinata or our own clipper.

**Crack propagation (visual + logic).**
- For brittle metals, the crack runs perpendicular to the max principal stress at 30–40% of the Rayleigh wave speed (≈ 1000 m/s in steel). In game terms that is instant: animate it over 30–80 ms for drama.
- Draw it as a polyline grown in the surface's UV/plane with random-walk deviation of ±10–20° per 2–5 mm and occasional branching (p ≈ 0.05 per step, more at higher energy). Rasterise it into an SDF crack mask (R8, 1024²) and use the mask for a dark-line plus normal-groove decal.
- When the crack loop closes or spans the section, run a plane or Voronoi split along it: fit a plane to the crack polyline and use **piecewise planes as clipping planes**. Pieces then match the drawn crack.
- Ductile tears are player-driven (they grow while load > threshold, at about 5–50 mm/s).

**Teardown-style voxels.**
- Teardown: 10 cm voxels, 8-bit palette index per voxel, each object its own 3D texture, ray-marched in the fragment shader. Damage removes voxels in a sphere, then a flood fill finds detached islands, which become new bodies.
- Our scale needs 0.5–2 mm voxels. 128³ R8 = 2 MB per object. That is feasible in WebGL2 (`texImage3D`, DDA raymarch).
- Best use is not fracture but **grinding and erosion** (Section 3.3 SDF variant).
- Recommendation: keep meshes for hero objects and use an SDF/voxel layer only for "free-form grinding" pieces.

### 2.4 Physics engine choice

| Engine | Package | Pros | Cons |
|---|---|---|---|
| **Rapier 3D** | `@dimforge/rapier3d-compat` (WASM inlined base64; SIMD build optional) | Modern TS API; `ColliderDesc.convexHull(Float32Array)`; compound bodies; CCD (`setCcdEnabled`); **contact-force events** (`ActiveEvents.CONTACT_FORCE_EVENTS`, `setContactForceEventThreshold`, `eventQueue.drainContactForceEvents(e => e.totalForceMagnitude())`) — exactly what fracture triggering needs; snapshots and optional cross-platform determinism; three.js ships a `RapierPhysics` addon; strong in benchmarks (wins most scenes vs Jolt in a 2025 Godot comparison, 4× faster queries) | Single-threaded in the browser; WASM must be awaited (`await RAPIER.init()`) |
| Jolt | `jolt-physics` (Emscripten WASM) | Very stable stacks, fast, mature (Horizon), three.js `JoltPhysics` addon | Manual memory management (`Jolt.destroy`), verbose C++-style API, large binary |
| cannon-es | pure JS | Tiny, easy | Slow convex–convex; jittery stacks above ~100 bodies; no CCD |
| ammo.js | Bullet → Emscripten | Used in old three.js examples | Stale, leaky, awkward API |

**Recommendation: Rapier.**
- Contact-force events give fracture impulses directly. Convex-hull colliders come straight from Voronoi cells, CCD keeps fast small chips and fragments from tunnelling, and the API is the most ergonomic.
- Run it at a fixed 120 Hz substep (2 × 60) for small pieces.
- Fragment budget: ≤ 150 live dynamic convex bodies. Put pieces under 2 cm³ to sleep or despawn them into "debris" instanced meshes after 5 s.
- Jolt is the fallback if we ever need more than about 500 simultaneously active convex bodies.

---

## 3. Cutting

### 3.1 Process parameters (realism anchors)

| Process | Heat / energy | Kerf | Speed (mild steel) | Visual and audio signature |
|---|---|---|---|---|
| **Angle grinder cut-off** | Wheel Ø115–125 mm at 11,000–12,000 rpm → rim 66–80 m/s (max rated 80 m/s); 1.0–1.6 mm disc | 1.2–2.0 mm | 3 mm plate ≈ 5–15 mm/s; Ø20 bar ≈ 8–15 s | Huge tangential spark fan (sparks leave tangent to the rim, in the rotation direction); motor pitch drops 10–30% under load; disc wears in diameter; kerf edges blue/straw heat tint 2–6 mm wide; burr on exit |
| **Plasma** | Arc column 20,000–30,000 K; air at 4–6 bar; 45 A handheld cuts 12 mm (sever 16 mm) | 1.5–2.5 mm handheld, 0.8–1.5 mm fine-plasma | 3 mm at 45 A ≈ 40–80 mm/s; 10 mm ≈ 8–12 mm/s | Violet-white arc (HDR ≥ 50), molten-dross stream blown *out the bottom*. Correct speed: sparks exit straight down with a 10–20° trailing lag. Too fast: sparks spray up and forward, cut incomplete. Too slow: wide kerf and heavy dross balls. Pierce: blowback upward 0.3–0.8 s first. Hiss/crackle plus fan |
| **Oxy-fuel** | Preheat to ignition ≈ 870–900 °C (bright cherry/orange); cutting O₂ at 2–7 bar oxidises Fe exothermically (Fe→FeO ≈ 267 kJ/mol; the reaction supplies about 60–70% of the heat). **Only plain/low-alloy steel**: stainless, Al and cast iron do not cut (refractory/melting oxides) | 2–4 mm | 6 mm ≈ 8–12 mm/s; 25 mm ≈ 4–6 mm/s | Preheat glow spot grows 1–4 s, then "catch": a sudden roar and a **massive orange-yellow shower** of slag sparks straight down/back; drag lines on the cut face; slag icicles on the bottom edge |
| Band saw | Blade 30–90 m/min (mild steel), 6–14 TPI | ≈ 1 mm | Ø50 bar ≈ 60–120 s | Fine needle chips; coolant; blade whine |
| Hacksaw | 18–32 TPI, 40–60 strokes/min, cuts on push | 0.8–1 mm | Ø20 bar ≈ 40–80 strokes | Rasp sound; shiny saw marks at 0–10° angle; burr |
| Shear / guillotine | Mechanical | 0 | Instant | Edge profile: rollover (≈10%), **burnished shiny band (≈⅓)**, **fracture zone (rough, dull, ≈⅔)**, burr. Great edge-material detail |
| Laser (fiber) | Focused beam ≈ 10⁷ W/cm² | 0.1–0.3 mm | 3 mm ≈ 50–100 mm/s | Thin bright point, fine spark jet downward, nearly perfect edge |
| Waterjet | 3,500–6,000 bar, garnet | 0.8–1.2 mm | 10 mm ≈ 2–5 mm/s | No heat tint; frosted matte edge with lag striations curving toward the bottom |

**Heat-affected-zone tint** after hot cutting uses steel oxide temper colours by peak temperature (same table as chips, Section 5.2). Draw a band whose width w ≈ 2·√(α·t_dwell): steel α ≈ 1.2e-5 m²/s, so a 1 s dwell gives ≈ 7 mm.

### 3.2 Representing a cut in real time

1. **Plate stock (2D, best ROI).**
   - Keep each plate as a 2D polygon set (outer plus holes) and thickness t.
   - The cut path (polyline from the torch) is offset by kerf/2 into a stroke polygon. Then `clipper2-js` `Difference(plate, strokePoly)`, re-triangulate the caps with `earcut`, and extrude the sides.
   - Islands that are no longer connected become new rigid bodies (drop-off).
   - Under 1 ms for polygons of a few hundred vertices, so it can run **every 50–100 ms during the cut**: the kerf literally grows behind the torch.
   - Side walls get the cut-face material: drag lines for oxy, striations for waterjet.
2. **Bar/solid cut by a plane** (grinder chop, bandsaw, shear).
   - During the cut, render the visual kerf with no geometry change: a shader `discard` for fragments inside the kerf box (object space: |dot(p−p0, n)| < kerf/2 && depth along the cut < currentDepth).
   - Fill the hole with a **stencil-capping pass**: back faces increment stencil, front faces decrement, then draw a cap quad on the kerf walls where stencil ≠ 0.
   - When depth ≥ section, do one real split: two plane clips with caps (three-pinata slice, or our own convex/mesh clipper).
   - Satisfying detail: at the last 3–5% the piece **hangs on a thin web**, sags by 1–3°, then drops.
3. **Arbitrary 3D booleans** (notches, holes, irregular kerfs).
   - `manifold-3d` (WASM, guaranteed-manifold output, "up to 1000× csg.js") in a **Web Worker** as the final result. Call `.delete()` on every object.
   - `three-bvh-csg` (BVH plus half-edge, claims ≥ 100× faster than BSP CSG libraries) is fine for low-poly. But it measured about 2.1 s for 100 sphere subtractions on the bunny, so it is **not** per-frame.
   - Rule: CSG at most once every 250 ms, off the main thread, with the shader/stencil fake covering the gap.
4. **SDF/voxel subtraction** (free-form grinding, porting, gouging).
   - Workpiece as a 3D distance texture (96³–160³, R16F, 0.5–1 mm per voxel). Each frame, stamp `d = max(d, −sdfCapsule(tool))` via render-to-3D-texture slices covering only the tool's AABB.
   - Render either by raymarching the 3D texture (fast in WebGL2 at ≤ 1/2 resolution plus upscale), or with marching cubes in a worker every 100–200 ms into a normal mesh.
   - Removed volume = Σ voxel deltas, which drives spark emission rate.

---

## 4. Grinding & sparks

### 4.1 Spark physics

- **Origin.** The abrasive grain ploughs and shears a micro-chip (20–500 µm). Friction plus plastic work heat it. It is ejected roughly tangent to the wheel at **0.5–0.9 × rim speed**:
  - bench grinder Ø200 mm at 3450 rpm → 36 m/s
  - angle grinder → 60–80 m/s
  - belt grinder 20–30 m/s
- **Temperature.**
  - Measured initial spark temperatures for abrasive-cut steel are mostly **1500–1700 °C (≈ 1770–1970 K)** (Liu et al. 2019, two-colour pyrometry plus streak velocimetry). Particles melt and **oxidise in flight**. Fe→FeO/Fe₃O₄ is exothermic, so a burning spark can hold or gain temperature while it flies. That is why steel sparks are long and bright.
  - Al/Cu/brass/Pb/Au: no self-sustaining exothermic burn in air, a protective oxide, low melting point, and ductile smear. So **no sparks**: grey dust, and the wheel loads up/glazes.
- **Bursts (carbon explosions).** Dissolved C oxidises to CO inside the molten droplet. Gas pressure builds until the droplet ruptures into a star of secondary sparklers (and sometimes tertiary). Bursts scale with carbon:
  - ≈ 0.05% C: rare forks
  - 0.2%: few forks
  - 0.5%: many
  - ≥ 0.8%: bushy repeated "chrysanthemum" stars starting near the wheel
- **Alloy effects.**
  - **Cr, W, Mo, Ni** suppress oxidation, so sparks are shorter, darker (orange/red) and burst less.
  - **W** gives a dull red with a "fox tail" (the carrier broadens and fades at the end).
  - **Mo** gives a detached orange **spearhead/arrowhead** at the carrier tip.
  - **Si** makes the carrier end abruptly in a white flash.
  - **Mn** gives fine bright bursts, like higher carbon.
  - **Ni** gives short wavy orange streaks with no bursts.
- **Ti/Zr** burn violently (TiO₂, high flame temperature). They give brilliant white, very bright, long carriers that break into star bursts near the end.

**Dynamics.** Quadratic drag dominates.

```
a = g − k·|v|·v ,   k = 3·ρ_air·C_d / (8·ρ_p·r)
  ρ_air=1.2, C_d=0.45, ρ_p≈6000 (molten oxide/iron), r=100 µm → k≈0.34 m⁻¹ ; r=30 µm → k≈1.1
Horizontal range with no gravity: x(t) = ln(1 + k·v0·t)/k ; terminal velocity v_t = √(g/k) ≈ 3–6 m/s
→ streams shoot out straight, slow sharply, then droop and fall (the curved tail you see in footage).
Design inversion: pick visible length L and drag k, then lifetime τ = (e^{kL} − 1)/(k·v0)
Size distribution: log-normal, median r=60 µm, σ_ln=0.5; k ∝ 1/r, brightness ∝ r² , lifetime ∝ r
```

**Cooling and glow:**

```
dT/dt = −[h·(T−T_a) + ε·σ_SB·(T⁴−T_a⁴)]·3/(ρ c r) + Q_ox(t)
small r: τ_cool = ρ·c·r/(3h) ≈ 0.05–0.3 s (h≈500–3000 W/m²K at this size/speed)
game form: T(t) = T_a + (T0 + ΔT_ox·burnCurve(t/τ) − T_a)·exp(−t/τ_cool)
visible glow threshold ≈ 800 K (Draper point 798 K); kill or stop drawing below ~850 K
Emission ∝ T⁴ → HDR intensity I = I0·(T/1800)^4 (1200 K is 0.2×, 2200 K is 2.2×)
```

**Colour vs temperature** (blackbody, linear sRGB, approximate):

| T (K) | Look | Linear RGB (normalised) |
|---|---|---|
| 900 | faint dull red | (1.0, 0.07, 0.0) |
| 1100 | dark red | (1.0, 0.18, 0.0) |
| 1300 | cherry/orange-red | (1.0, 0.30, 0.02) |
| 1500 | orange | (1.0, 0.42, 0.08) |
| 1700 | yellow-orange ("straw") | (1.0, 0.52, 0.16) |
| 1900 | yellow | (1.0, 0.60, 0.25) |
| 2200 | yellow-white | (1.0, 0.70, 0.40) |
| 2600+ | white | (1.0, 0.80, 0.60) |

### 4.2 Spark-test table → particle parameters

Classic manual data at standard pressure on a bench grinder: stream length in inches, volume, colour near wheel/end, burst quantity and nature. Converted to particle-system parameters:
- **L** = visible stream length (m)
- **rate** = relative spawn rate (volume)
- **T0 / T_end** = temperature near wheel and at end (colour)
- **pBurst** = expected bursts per carrier
- **branches** = children per burst
- **gen** = burst generations
- **burstAt** = normalised life fraction where bursts happen
- **width** = carrier width multiplier

| Metal | L (m) [in] | rate | T0 → T_end (K) | pBurst | branches | gen | burstAt | width | Special shape |
|---|---|---|---|---|---|---|---|---|---|
| Wrought iron | 1.65 [65] | 1.0 | 1700 → 2000 (straw → white) | 0.05 | 2–3 fork | 1 | 0.8–1.0 | 1.4 | Long straight lines; occasional leaf/**spearhead** swelling at the tip |
| Low-C / machine steel 1018 | 1.75 [70] | 1.0 | 1950 → 2000 (white) | 0.2 | 3–4 fork | 1 | 0.6–1.0 | 1.2 | Long straight yellow-white carriers, few forks |
| Medium-C 1045 | 1.5 | 0.9 | 1950 → 2050 | 0.6 | 4–6 | 2 | 0.4–1.0 | 1.0 | Forks plus some stars |
| High-C / carbon tool 1095, W1 | 1.4 [55] | 0.8 | 2000 → 2050 | 1.5 (repeating) | 6–10 star | 2–3 | 0.15–1.0 | 0.8 | Bushy **star bursts / chrysanthemum**, starting near the wheel |
| Mn (Hadfield) steel | 1.15 [45] | 0.8 | 2000 → 2000 | 1.2 | 5–8 fine | 2 | 0.3–1.0 | 0.9 | Fine repeating bright bursts, fan-shaped |
| Stainless 18-8 (300) | 1.25 [50] | 0.5 | 1650 → 1900 (straw → yellow-white; reads orange-straw) | 0.1 | 2–3 fork | 1 | 0.7–1.0 | 0.9 | Shorter, thinner, few forks; 400-series ≈ 0.3 bursts |
| High-speed steel M2/T1 | 1.5 [60] | 0.25 | 1150 → 1600 (dull red → straw) | 0.02 | 2 fork | 1 | 0.9 | 0.8 | **Fox tail**: tip broadens and dims (W); Mo grades get an orange **detached spearhead** |
| W-Cr die steel | 0.9 [35] | 0.3 | 1150 → 1600 | 0.6 | 3–5 fine | 1 | 0.6–1.0 | 0.7 | Small red, fine repeating |
| Gray cast iron | 0.63 [25] | 0.3 | 1250 → 1650 (red → straw) | 0.9 | 3–5 small | 1–2 | 0.4–1.0 | 0.6 | Short, red, many small repeating sparklers; heavy downward droop |
| White cast iron | 0.5 [20] | 0.15 | 1250 → 1650 | 0.4 | 3–4 small | 1 | 0.5–1.0 | 0.5 | Very small volume, fine repeating |
| Malleable iron | 0.75 [30] | 0.5 | 1300 → 1700 | 0.8 | 3–5 | 1–2 | 0.4–1.0 | 0.7 | Between cast iron and low-C |
| Nitralloy (nitrided) | 1.4 [55] (curved) | 1.0 | 1950 → 2000 | 0.3 | 3–4 fork | 1 | 0.6–1.0 | 1.0 | Carriers **curve** |
| Nickel / Monel | 0.25 [10] | 0.1 | 1350 → 1350 (orange) | 0 | — | — | — | 0.5 | Short **wavy** orange streaks, no bursts |
| Stellite | 0.25 [10] | 0.08 | 1400 → 1400 | 0 | — | — | — | 0.4 | Very small orange |
| Cemented WC | 0.05 [2] | 0.03 | 1450 | 0 | — | — | — | 0.3 | Barely any light orange |
| Pure tungsten | 0.3 | 0.1 | 1100 → 1200 (dull red) | 0 | — | — | — | 0.5 | Dull red, short, fox-tail tip |
| Titanium (CP / 6Al-4V) | 1.2 | 0.7 | 2600 → 2900 (brilliant white) | 0.5 | 3–6 | 1 | 0.6–1.0 | 1.3 | Brilliant white, thick, very HDR (×3 intensity); bursts near the end |
| Al, Cu, brass, bronze, Pb, Au, Ag | 0 | 0 | — | — | — | — | — | — | **No sparks**: emit non-emissive grey/metal-coloured dust (2–5 m/s, short), wheel "loading" |

**Runtime scaling:**
- Volume × (pressure/nominal)^1.5 × (rim speed/36)^1.
- L × (rim speed/36)^0.7. A belt grinder gives shorter streams.
- Burst children: speed 2–8 m/s (isotropic plus 30% of the parent velocity), life 40–150 ms, T = parent + 150 K (flash), width 0.5×.
- Second-generation children: speed × 0.5, life × 0.6.
- *Repeating* bursts = 2–4 bursts per carrier spaced along it ("sparklers").
- *Fork* = a single 2–3 way split.
- *Star* = 6–12 rays in all directions plus a white flash sprite (8–15 ms, I ×4).

This table also enables a **spark-identification mini-game**: an unknown bar goes on the grinder and the player names the metal, as real shops do.

### 4.3 Rendering

**Why streaks:** cameras and eyes integrate over ≈ 1/50–1/30 s, so a 40 m/s spark reads as a 0.8–1.3 m line. Render each particle as a **velocity-stretched quad** from `pos − vel·shutter` to `pos`. Conserve energy by dividing brightness by streak length in pixels.

**Simulation tiers:**
- **Tier A (default, WebGL2): CPU SoA simulation** in `Float32Array`s for ≤ 40–60k live particles.
  - Spawning, bursts (children), collision against analytic colliders (floor plane, bench box, workpiece OBB/capsules) and despawn are trivial on the CPU. Cost ≈ 1–2 ms per frame.
  - Upload via `InstancedBufferAttribute.updateRanges`, 32 B per particle (pos3, vel3, T, size): ≈ 1.5 MB per frame at 50k.
- **Tier B: GPGPU textures** (RGBA32F ping-pong, 512² = 262k).
  - Spawn by writing a ring-buffer sub-rectangle with `texSubImage2D` each frame.
  - Bursts can't easily allocate children here, so draw them as **procedural geometry**: each particle instance owns 8 "child-ray" quads (instancing × 9 via `gl_VertexID` ranges), visible only during its burst window, with directions hashed from the seed. Visually identical, zero allocation.
- **Tier C (WebGPU):** compute shader with an atomic append buffer for children. Over 1M particles is easy.

**Collision:**
- Floor y = 0: v.y = −e·v.y (e = 0.25–0.45), v.xz *= 0.6.
- On impact with |v| > 6 m/s and T > 1300 K: 30% chance of a mini-burst of 3–6 dim children. Sparks skittering along the floor is a big realism cue.
- **Screen-space collision** for arbitrary geometry: sample the previous frame's depth buffer at the particle's projected position. If it is behind the surface by < 3 cm, reflect using a normal reconstructed from depth derivatives.

**Light:**
- One `PointLight` (or a clustered light) at the contact point, colour ≈ 1900 K. Intensity ∝ spawn rate × mean I, flicker 15–30 Hz noise ±30%, range 2–4 m, with shadows.
- Optional "spark lightmap": splat particles additively into a 256² top-down RT over the floor and sample it in the floor shader as emissive bounce (cheap, very convincing).
- Hot spot on the workpiece: emissive heat map (same blackbody function) and a heat-shimmer refraction quad above it.

**Post:** HDR `HalfFloatType` target, bloom (UnrealBloomPass or a mip-chain bloom, threshold ≈ 1.0, strength 0.6–1.2), ACES/AgX tone mapping, slight chromatic aberration only on the flash.

**Streak vertex shader (WebGL2, instanced, CPU-sim attributes):**

```glsl
// three.js RawShaderMaterial, GLSL3. InstancedBufferGeometry with 4 verts: corner ∈ {(-1,0),(1,0),(-1,1),(1,1)}
precision highp float;
uniform mat4 viewMatrix, projectionMatrix;
uniform vec2  uViewport;      // pixels
uniform float uShutter;       // seconds, 1/50
uniform float uWidthPx;       // base width, ~1.5–3 px at 1080p
in vec2  corner;              // x: across (-1..1), y: along (0 tail .. 1 head)
in vec4  iPosT;               // xyz world pos, w temperature K
in vec4  iVelS;               // xyz velocity m/s, w size multiplier
out vec2  vUv;
out float vTemp, vEnergy;
void main(){
  vec4 h = projectionMatrix * viewMatrix * vec4(iPosT.xyz, 1.0);
  vec4 t = projectionMatrix * viewMatrix * vec4(iPosT.xyz - iVelS.xyz*uShutter, 1.0);
  if (h.w <= 0.01 || t.w <= 0.01) { gl_Position = vec4(2,2,2,1); return; }   // cull near-plane crossers
  vec2 hs = h.xy/h.w * 0.5*uViewport, ts = t.xy/t.w * 0.5*uViewport;
  vec2 d = hs - ts; float len = length(d);
  vec2 dir = len > 1e-3 ? d/len : vec2(1.0, 0.0);
  vec2 nrm = vec2(-dir.y, dir.x);
  float w = uWidthPx * iVelS.w;
  vec2 sp = mix(ts - dir*w*0.5, hs + dir*w*0.5, corner.y) + nrm * corner.x * w * 0.5;
  vec4 c = mix(t, h, corner.y);
  gl_Position = vec4(sp / (0.5*uViewport) * c.w, c.z, c.w);
  vUv = corner; vTemp = iPosT.w;
  vEnergy = w / (len + w);                  // energy conservation for long streaks
}
```

**Fragment shader:**

```glsl
precision highp float;
uniform float uIntensity;     // ~4–12 HDR
in vec2 vUv; in float vTemp, vEnergy;
out vec4 fragColor;
vec3 blackbody(float T){                      // Helland fit, 1000–40000 K → linear RGB
  float t = T/100.0; vec3 c;
  c.r = t <= 66.0 ? 1.0 : clamp(1.29294*pow(t-60.0,-0.1332048),0.0,1.0);
  c.g = t <= 66.0 ? clamp(0.39008*log(t)-0.63184,0.0,1.0) : clamp(1.12989*pow(t-60.0,-0.0755148),0.0,1.0);
  c.b = t >= 66.0 ? 1.0 : (t <= 19.0 ? 0.0 : clamp(0.54321*log(t-10.0)-1.19625,0.0,1.0));
  return pow(c, vec3(2.2));
}
void main(){
  float across = vUv.x*vUv.x;
  float core   = exp(-across*5.0);
  float hot    = exp(-across*28.0);                         // white-hot core line
  float along  = mix(0.25, 1.0, vUv.y);                     // head brighter than tail
  float I      = uIntensity * pow(vTemp/1800.0, 4.0) * vEnergy;
  vec3 col = blackbody(vTemp)*core*along*I + vec3(hot*along*I*0.35*step(1600.0, vTemp));
  fragColor = vec4(col, 1.0);                               // blending: AdditiveBlending, depthWrite=false
}
```

**CPU sim step (per particle, dt substep ≤ 1/120 s):**

```js
v += (g - k*|v|*v)*dt;  p += v*dt;
T = Ta + (T0 + oxBoost(age/life) - Ta)*exp(-age/tauCool);
if (!burst && age > burstAt*life && rnd() < pBurstRate*dt) spawnChildren(branches, gen-1);
if (p.y < floorY) { p.y = floorY; v.y *= -e; v.x *= 0.6; v.z *= 0.6; maybeSkitterBurst(); }
if (T < 850 || age > life) kill();
```

**Budget:** 20k live sparks during a heavy grinder cut, 60k for an oxy "catch" moment, 100k+ only on Tier B/C.

---

## 5. Machining

### 5.1 Lathe — fake it with a radius profile

- **Data:** `radius: Float32Array(Nz)` with Nz = 512–1024 over the stock length (0.1–0.5 mm per sample), plus `finishRa[Nz]` and `heatTint[Nz]`. Upload as a 1D `DataTexture` (RGBA32F: r, Ra, tint, toolMark phase) with `texSubImage2D` for dirty ranges only.
- **Mesh:** a static cylinder with Nz × 96–128 segments plus end caps. The vertex shader sets `pos.xy = dir * texture(profile, z).r` and derives the normal from dR/dz (central difference in the texture). No geometry rebuild, and it also handles the end-face facing (radial samples on the cap).
- **Material:**
  - Circumferential **anisotropy** (`MeshPhysicalMaterial.anisotropy`, r155+) aligned with the rotation direction. Ra drives roughness (5.4).
  - Feed-mark groove normal map with spatial frequency 1/f along z.
- **Spin:** rotate the UV/noise phase by the spindle angle so dirt, scale and chuck marks visibly spin. Motion blur on scale patches above about 300 rpm.
- **Tool interaction**, each substep (240 Hz) with the tool tip at (z_t, x_t) and nose radius r_ε (0.4–1.2 mm):

```
for i in samples within ±r_ε of z_t:
   rTool = x_t + r_ε − sqrt(r_ε² − (z_i − z_t)²)
   if radius[i] > rTool: dV += π(radius[i]² − rTool²)·Δz; radius[i] = rTool
chipLengthRate = Vc·r_c  (r_c = chip thickness ratio 0.3–0.6) ; spawn/extend chip with removed volume
cutting force F_c ≈ k_c·a_p·f  (k_c: Al 700, brass 1000, mild steel 1800–2100, stainless 2400–2600, Ti 1700, cast iron 1100 N/mm²)
→ drives spindle sound load, rpm sag, chatter risk (overhang L/D > 4 → chatter: add sin(z·freq) ripple to radius + harsh tone)
theoretical finish: Rt = f²/(8·r_ε)  (f=0.2, r_ε=0.8 → 6.3 µm; Ra ≈ Rt/4)
```

**Cutting data (realism anchors):**
- Vc in m/min, HSS / carbide:
  - mild steel 25–35 / 150–250
  - stainless 15–20 / 100–180
  - Al 100–300 / 300–1000
  - brass 60–90 / 200–400
  - cast iron 15–25 / 80–150
  - Ti 10–15 / 40–80
- n = 1000·Vc/(π·D)
- Feed 0.05–0.4 mm/rev; depth 0.25–4 mm

### 5.2 Chips

- **Continuous:** ductile metal (steel, Al, Cu), sharp positive-rake tool, high speed. Long helical or tangled ribbon. Chip breakers make "6/9"-shaped C-chips 20–60 mm long.
- **Discontinuous:** cast iron (graphite = built-in chip breaker) gives black dust and flakes. Brass gives tiny needles and commas.
- **Serrated/segmented:** Ti, hardened steel. Saw-toothed ribbon (normal-map teeth).
- **Built-up edge:** gummy Al at low speed. Torn, dull finish with flakes welded to the tool.

**Chip colour = temper oxide colour of steel at chip temperature.** It rises with Vc. A blue chip means carbide is at the correct speed on steel.

| Temp °C | Colour | Linear RGB tint (multiply metal base) |
|---|---|---|
| < 200 | bright/silver | (1, 1, 1) |
| 220 | pale straw | (1.0, 0.92, 0.65) |
| 240 | dark straw | (0.95, 0.78, 0.42) |
| 255 | brown | (0.70, 0.45, 0.22) |
| 270 | purple-brown | (0.55, 0.25, 0.35) |
| 285 | purple | (0.42, 0.18, 0.50) |
| 295 | dark blue | (0.12, 0.15, 0.55) |
| 320 | light/pale blue | (0.35, 0.55, 0.80) |
| 350+ | grey-blue/grey | (0.55, 0.58, 0.62) |

Stainless tints gold to bronze to blue at higher temperatures (+100 °C shift). Ti tints straw to blue to purple to grey, very vivid. Al, Cu and brass chips stay bright (Cu darkens to a rose-brown film).

**Chip temperature model:** T_chip ≈ 20 + 180·(Vc/Vc_nominal)^0.4·material_factor (steel 1.0, stainless 1.2, Ti 1.6, Al 0.6). A nominal carbide steel cut gives about 300 °C, which is blue.

**Procedural helix ribbon** (grows every frame, no allocation):

```
centreline c(s) = R_c·(cos(s/R_c), sin(s/R_c)·cosφ, s·tanψ)   // R_c curl radius 2–15 mm, ψ pitch angle 5–30°
add noise: R_c *= 1 + 0.15·fbm(s), twist += 0.2·fbm(s+7)
cross-section: rectangle width w = a_p / sin(κ_r) (κ_r lead angle 90° → w=a_p), thickness h = f·sinκ_r / r_c
frame: parallel-transport along c(s); 2 verts per ring (flat ribbon) + thickness via 4 verts if close to camera
underside: shiny (roughness 0.15, rubbed on rake face); top: matte serrated (roughness 0.6, sawtooth normal)
growth: s_max += Vc·r_c·dt ; emit from tool tip; chip root follows tool; when s_max > L_break (10–80 mm with breaker, 150–600 without) → detach,
        convert to physics: Rapier compound of 3–6 capsules along the helix, CCD on; pile up in the chip tray
pool: 64 chip meshes × 256 rings max, InstancedBufferGeometry or a pre-sized BufferGeometry with drawRange
```

### 5.3 Milling, drilling, filing

- **Milling (2.5D):** stock top as a heightmap 512²–1024² R32F (a "dexel"/Z-map). A tool stamp does `h = min(h, toolBottom)` via an RT pass with the tool footprint SDF. Render with a displacement or parallax mesh.
  - Surface marks: face-mill **swirl/cross-hatch arcs** with radius = cutter radius, spacing = feed per tooth (0.05–0.2 mm). End-mill flank scallops.
  - Chips are small commas: spawn as instanced particles with temper colour.
  - Spindle 1–12k rpm.
- **Drilling:**
  - n = 1000·Vc/(πD): Ø6 mm HSS in steel ≈ 1000–1500 rpm. Feed 0.1–0.25 mm/rev.
  - **Two spiral swarf ribbons** (one per flute) climb the flutes at a 30° helix and spill off in long corkscrews (steel, Al) or powder (cast iron, brass).
  - Breakthrough cue: thrust drops, the drill lurches, an exit burr forms, and the squeal stops.
  - Hole = CSG cylinder or, better, an analytic hole list per part rendered with discard plus a stencil cap until finalised.
- **Filing:**
  - Cuts on the push stroke only (≈ 1 stroke/s).
  - Removes 0.01–0.05 mm per stroke on steel, 3× more on Al and brass.
  - Leaves directional scratches at the stroke angle (Ra 1.5–3 µm with a bastard file, 0.8 with a smooth file).
  - Hardened steel: the file **skates** with no bite and a glassy squeal. That is the real "file test" for hardness and a great mechanic.
  - Pinning: Al clogs the teeth, causing deep gouges until the player cleans the file with a card.

### 5.4 Sanding and polishing to mirror

Each grit must remove the previous grit's scratches. Sand perpendicular to the previous direction so leftover scratches stay visible: that is the core polish gameplay.

| Stage | Grit size (µm) | Ra after (µm) | GGX roughness | Look |
|---|---|---|---|---|
| Mill scale / hot-rolled | — | 3–12 | 0.75 (dielectric oxide, metalness 0.3) | blue-black flaky |
| Flap disc 40–60 | 400–270 | 3–6 | 0.65 | coarse swirl |
| 80 | 200 | 1.5–3 | 0.55 | visible scratches |
| 120 | 125 | 0.8–1.2 | 0.45 | |
| 240 | 60 | 0.4–0.6 | 0.33 | satin |
| 400 | 35 | 0.2–0.3 | 0.24 | brushed satin |
| 600 | 25 | 0.12–0.18 | 0.18 | blurry reflections |
| 1000 | 18 | 0.07–0.1 | 0.12 | recognisable reflections |
| 1500 | 12 | 0.05 | 0.09 | |
| 2000 | 10 | 0.03–0.04 | 0.06 | near-mirror, faint haze |
| Tripoli compound | — | 0.02 | 0.04 | |
| Rouge / green chrome oxide | ≈ 0.5 | 0.005–0.01 | 0.015–0.025 | **mirror** |

Map between rows by log-linear interpolation: `rough = interp(log10(Ra))`.

**Surface-state texture** per part (RGBA16F, 1024², UV space, painted by the tool brush via RT): R = log10(Ra), G = scratch direction angle, B = coverage of the current grit (0–1), A = oxide/scale/heat-tint layer.

Shading:
- Base roughness from R. Anisotropy strength = 1 − smoothstep(0.01, 0.3, Ra) inverted (scratched → anisotropic, mirror → isotropic). Direction from G.
- Overlay a scratch normal map (stretched noise, frequency ∝ 1/grit size) for any previous-grit residual: `residual = (1 − B)`.
- Brush update per stroke: B += pressure·dt·removalRate[grit]. When B ≥ 1, R moves toward the grit's Ra.
- Polishing compound adds a dark "black streak" smudge layer that is wiped clean with a rag. The reveal is the hook.
- **A mirror needs a good environment:** PMREM from a real shop HDRI, plus SSR or a local reflection probe (`CubeCamera`, refreshed when the part moves) so the player sees their workshop, and ideally their tool/character, reflected.

---

## 6. Satisfaction design

What makes metal ASMR videos and games such as *PowerWash Simulator*, *Teardown*, *Hydraulic Press Channel*, "restoration" YouTube and knife-making shorts compelling:

1. **Build-up → release.**
   - Every process has a tension phase (preheat glow growing, the kerf deepening, the press loading, the polish haze) and a sudden payoff (O₂ catch and spark roar, drop-off clank, pop/shatter, reflection appearing).
   - Design every tool around one of these arcs. Add a 1–3 frame hit-stop (time-scale 0.05) and an optional 0.3× slow-motion for 250–400 ms on fracture and drop-off.
2. **Spark shower.**
   - Spark rate, length and pitch must respond instantly to pressure and angle: under 16 ms latency, and no smoothing on rate (only light smoothing on sound).
   - Changing the angle steers the fan. The spray hitting the floor and skittering is the secret ingredient.
   - Strong HDR, bloom, a flicker light on the walls, and the grinder pitch dropping under load.
3. **Clean drop-off.**
   - The offcut hangs by a thread of metal, sags, then *drops* with a bright **ringing clang**.
   - Use modal synthesis: a sum of 3–8 damped sines with frequencies from bar length (free-free beam f₁ = 22.4/(2π)·√(EI/(ρA))/L²), decay 0.3–2 s for steel, 0.1 s for cast iron (dull "clunk"), 2–4 s for brass/bronze.
   - Then the cut face is revealed with crisp heat tint.
4. **Mirror reveal.**
   - Progress must be *visible per stroke*: leftover cross-scratches shrinking. Payoff when the last haze clears and the environment snaps into focus.
   - A "wipe the compound" rag pass is the final reveal.
   - Optional photo mode with turntable.
5. **Lathe chip curl.**
   - A long, unbroken, evenly coloured blue/straw spiral peeling off is the iconic shot.
   - Reward chip continuity: track the longest chip, and use colour as a speed/feed skill indicator (blue = right).
   - Mirror finish on the part when feed is fine.
   - Chatter as a punishing tone and visual ripples.
6. **Fracture face reveal.** After a break, auto-orbit or zoom to the fracture face. Crystalline sparkle versus fibrous matte teaches the metallurgy. "Inspect" mode with a magnifier showing dimples and chevrons.
7. **Haptics:**
   - Gamepad `vibrationActuator.playEffect('dual-rumble', {duration, strongMagnitude, weakMagnitude})`: grinder = weak 0.3 continuous plus strong spikes on catch; break = strong 1.0 for 80 ms.
   - Mobile: `navigator.vibrate`.
8. **Audio layers per process:**
   - Grinder motor fundamental = rpm/60 (11,000 rpm → 183 Hz) plus harmonics, a load sag of −10–30%, and a broadband hiss ∝ spark rate.
   - Plasma: high hiss plus crackle and fan.
   - Oxy: preheat "whoosh-pop", then a roar on the O₂ lever.
   - Lathe: low hum plus a tool-contact "tink" or chatter squeal.
   - File: rasp (filtered noise with stroke envelope).
9. **Mastery systems:**
   - Spark-ID quiz.
   - Kerf straightness score (RMS deviation in mm).
   - Ra achieved.
   - Dross mass (plasma speed skill).
   - Fracture prediction ("will it bend or snap?").

---

## Concrete recommendations for our engine

### P0: build first, highest satisfaction per hour

1. **Spark system (CPU SoA, Tier A)** with the full metal table below, streak shader, floor bounce plus skitter bursts, contact flicker light, bloom. Target 20k sparks at 60 fps on an integrated GPU.
2. **Grinder cut on bar stock**: shader discard kerf plus stencil cap during the cut, single plane split at completion, Rapier drop-off, modal "clang".
3. **Rapier physics** (`@dimforge/rapier3d-compat`), fixed 120 Hz, contact-force events wired to the fracture rule in §1.5.
4. **Plate cutting** (plasma/oxy) via clipper2-js + earcut, re-extruded every 50–100 ms; islands → rigid bodies; dross particles.
5. **Material DB** (single source of truth shared by all agents):

```js
export const METALS = {
 mildSteel:   { rho:7850,E:205e9,cp:490,k:50, sy:250e6,uts:420e6,n:0.22,K:600e6, efTrue:1.0, KIC:120, cvn:{L:5,U:200,T0:-10,C:15}, lattice:'BCC',
                kc:1900, chip:'continuous', fracture:{ductile:'cupcone', brittle:'cleavage'}, tint:'steel',
                spark:{L:1.75,rate:1.0,T0:1950,T1:2000,pBurst:0.2,branches:[3,4],gen:1,burstAt:[0.6,1],width:1.2,shape:'fork'} },
 highCarbon:  { ...,  KIC:25 /*hardened*/, cvn:{L:3,U:40,T0:20,C:20},
                spark:{L:1.4,rate:0.8,T0:2000,T1:2050,pBurst:1.5,branches:[6,10],gen:3,burstAt:[0.15,1],width:0.8,shape:'star'} },
 stainless304:{ rho:7900,E:193e9,cp:500,k:16, sy:215e6,uts:550e6,n:0.45,efTrue:1.4, cvn:{L:150,U:250,T0:0,C:1e9}, lattice:'FCC', kc:2500,
                spark:{L:1.25,rate:0.5,T0:1650,T1:1900,pBurst:0.1,branches:[2,3],gen:1,burstAt:[0.7,1],width:0.9,shape:'fork'} },
 grayCastIron:{ rho:7200,E:110e9,cp:460,k:50, uts:250e6,efTrue:0.01, KIC:15, cvn:{L:5,U:5,T0:0,C:1}, lattice:'BCC', kc:1100, chip:'discontinuous',
                fracture:{brittle:'graphite'}, spark:{L:0.63,rate:0.3,T0:1250,T1:1650,pBurst:0.9,branches:[3,5],gen:2,burstAt:[0.4,1],width:0.6,shape:'repeat'} },
 hss:         { spark:{L:1.5,rate:0.25,T0:1150,T1:1600,pBurst:0.02,branches:[2,2],gen:1,burstAt:[0.9,1],width:0.8,shape:'foxtail'} },
 wroughtIron: { spark:{L:1.65,rate:1.0,T0:1700,T1:2000,pBurst:0.05,branches:[2,3],gen:1,burstAt:[0.8,1],width:1.4,shape:'spearhead'} },
 nickel:      { spark:{L:0.25,rate:0.1,T0:1350,T1:1350,pBurst:0,width:0.5,shape:'wavy'} },
 titanium:    { rho:4430,E:114e9,cp:526,k:7, lattice:'HCP', kc:1700, chip:'serrated',
                spark:{L:1.2,rate:0.7,T0:2600,T1:2900,pBurst:0.5,branches:[3,6],gen:1,burstAt:[0.6,1],width:1.3,shape:'star',intensity:3} },
 aluminum6061:{ rho:2700,E:69e9,cp:900,k:167, sy:275e6,uts:310e6,n:0.08,efTrue:0.5,KIC:29, lattice:'FCC', kc:700, spark:null, dust:{color:[0.8,0.8,0.82]} },
 copper:      { rho:8960,E:120e9,cp:385,k:400, sy:70e6,uts:220e6,n:0.5,efTrue:1.2, lattice:'FCC', kc:1300, spark:null, dust:{color:[0.9,0.55,0.4]} },
 brass:       { rho:8500,E:100e9,cp:380,k:120, lattice:'FCC', kc:1000, chip:'needle', spark:null, dust:{color:[0.85,0.7,0.35]} },
 tungsten:    { rho:19300,E:411e9, cvn:{L:2,U:60,T0:300,C:50}, lattice:'BCC',
                spark:{L:0.3,rate:0.1,T0:1100,T1:1200,pBurst:0,width:0.5,shape:'foxtail'} },
};
// Heat treatment modifies at runtime: quenched → KIC×0.2, cvn×0.1, sy×3, file-skate=true; tempered@300°C → KIC×0.5
```

### P1

6. **Brittle fracture**: runtime Voronoi in a worker (our clipper, or three-pinata), impact-centred seeds (n 4–25, p 1.5–2.5), interior material with cleavage sparkle, ductile dimple or graphite shaders. VACD-style pattern alignment plus compound gluing for repeat hits.
7. **DBTT + LN₂ dunk + "score and snap"** mechanics via the CVN tanh curve.
8. **Lathe**: radius-profile DataTexture plus vertex-shader revolve, tool nose model, helix chip ribbons with temper colours, chips converted to Rapier capsule compounds, Rt = f²/8r_ε finish.
9. **Polish system**: surface-state RT (log Ra, scratch angle, coverage, oxide), grit table above, anisotropic MeshPhysicalMaterial, reflection probe.
10. **1D segment bar model** for necking (tensile tester) and wire fatigue (Coffin–Manson, plastic heat).

### P2

11. GPGPU (Tier B) sparks with procedural burst rays (262k), and WebGPU compute (Tier C).
12. SDF 3D-texture workpiece for free-form grinding; marching cubes in a worker.
13. Heightfield milling, drilling swarf, file skate/pinning.
14. Crack propagation decals (fatigue beach marks, hot-short edge cracks), sheet tearing via PBD triangle mesh with plastic rest-length update and bond break at ε > ε_f.
15. manifold-3d worker for finalising arbitrary booleans (holes, notches) when the fake shader cuts commit.

### Performance budgets (60 fps, mid laptop iGPU)

| System | Budget |
|---|---|
| Sparks CPU sim 20k | ≤ 1.5 ms main thread (move to a worker plus SharedArrayBuffer if COOP/COEP is available) |
| Spark draw (instanced quads, additive) | ≤ 1.5 ms GPU at 1080p |
| Rapier step, 150 bodies, 2 substeps | ≤ 2 ms |
| Plate clip + earcut + extrude | ≤ 1 ms per update, every 50–100 ms |
| Voronoi fracture 20 pieces (worker) | ≤ 15 ms, async; show hit-stop frames meanwhile |
| Lathe profile update | < 0.2 ms (dirty-range texSubImage) |
| Bloom + tonemap | ≤ 1.5 ms |

### Key parameter cheat-sheet

- Rim speeds: bench 36 m/s, angle grinder 66–80 m/s, belt 25 m/s. Spark v0 = 0.5–0.9 × rim.
- Spark drag k = 0.3–1.2 m⁻¹ (median 0.6). Lifetime τ = (e^{kL} − 1)/(k·v0). Visible above 850 K. HDR ∝ (T/1800)⁴.
- Shutter for streaks: 1/50 s. Width 1.5–3 px. Floor restitution 0.25–0.45, tangential 0.6.
- Kerf: grinder 1.6 mm, plasma 2.0, oxy 3.0, bandsaw 1.0, hacksaw 0.9, laser 0.2, waterjet 1.0.
- Oxy ignition 870–900 °C. Plasma arc 20–30 kK. Spark initial temperature 1500–1700 °C.
- Temper colours: 220 °C straw, 255 brown, 285 purple, 295 dark blue, 320 light blue.
- Polish: Ra 3 µm (80 grit) → 0.03 µm (2000) → 0.01 µm (rouge); roughness 0.55 → 0.06 → 0.02.
- Fracture: E_crit = CVN(T)·(A/80 mm²)·notch(0.15–3)·(1 − D). Brittle if CVN(T) < 0.25·U.
- Wire fatigue: N_f = 0.5·(r/R / ε_f′)^(1/−0.6). Heat per bend ≈ 5 K local.
