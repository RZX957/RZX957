# FORGEWORKS

A metalworking simulation game that runs in the browser: forge, weld, cast, grind/cut/polish and crush-test 18 metals. Real material data drives the physics, and every spark and sound is procedural.

Built with three.js r187 (WebGL2, HDR half-float pipeline) and plain ES modules. It has no assets: every texture, mesh and sound is generated at runtime.

```bash
cd forgeworks
npm install
npm run dev        # http://localhost:5173
npm run build      # static build in dist/ (works from any folder: base './')
```

## Stations

| # | Station | What it simulates |
|---|---------|-------------------|
| 1 | **Forge** | Coal forge with bellows (τ≈1.5 s fire lag), a London-pattern anvil, and a cross-peen hammer. You can draw out, spread, taper, bend over the edge or horn, twist, and fold damascus (layers double each fold). Quench in water, brine or oil. Wire-brush the scale, temper while the oxide colours run, and etch pattern-welded steel. |
| 2 | **Weld** | MIG, TIG and stick on a 2.5D thin-plate heat model: moving arc source with η·V·I, weld pool, stack-of-dimes ripples, heat tint, burn-through, chipping slag, auto-darkening helmet. |
| 3 | **Foundry** | Melt with a latent-heat plateau, skim dross, tilt-pour a ballistic stream, and fill the mould with shallow-water flow plus thermal freezing. Defects: cold shuts, misruns, shrinkage. Then knock the casting out. |
| 4 | **Grind** | Spark testing (each metal throws a distinct carrier/burst signature), abrasive cut-off, and a polishing progression from 80 grit to mirror. |
| 5 | **Press** | 50 t hydraulic press driven by a stress-strain model. Ductile samples barrel with volume conservation; brittle or cryo-frozen samples shatter through Voronoi fracture. |

## Physics highlights (Forge)

- **Bar model.** The bar is a Lagrangian spine of 160 stations, each storing thickness, width, segment length, temperature, scale, temper peak, polish, martensite fraction, twist, bend and strain. Every blow, twist and fold conserves volume exactly. In the test suite, 88.00 cm³ stays 88.00 cm³ after 3 folds and 956 blows.
- **Blow model:** `Δa = η·E / (σ_flow(T)·b·L_contact)`. Spread is `b' = b·(a/a')^S`, with S = 0.40 for the hammer face and 0.12 for the peen. Elongation comes from volume conservation, so drawing out, spreading and tapering emerge on their own. Blows also heat the bar adiabatically: `ΔT = 0.9·σ·ε / (ρc)`.
- **Flow stress:** `σ(T) = σ₂₀·exp(−2.1·T*)`, which fits the published hot-working data within about 10%. Below recrystallisation the metal work-hardens.
- **Heat:** 1D conduction along the bar, substepped to meet `dt ≤ 0.4·dx²/α`. Each station also exchanges heat by radiation `εσ(T⁴−T∞⁴)` and convection, with emissivity tied to the scale. The forge heats by radiant exchange. Quench media follow boiling-regime `h(T)` curves: vapour blanket, then nucleate boiling, then convection.
- **Metallurgy:** steel hardens to martensite if it cools past the pearlite nose faster than a critical rate. 1095 comes out of oil at 63.7 HRC, against a handbook value of 64–66. Tempering builds an oxide film tracked by peak temperature: straw, then bronze, purple, blue, grey. Scale grows by Arrhenius kinetics and flakes off under the hammer, still glowing. The magnet test switches at the Curie point.
- **Incandescence:** Planck's law is sampled at 610, 550 and 465 nm. The channel ratios give the true colour, and radiance is power-compressed. This one function drives the hot metal, sparks, coals and lights.

## Rendering

- **Post stack:** MSAA HDR render, then UnrealBloom, a screen-space heat-haze pass, then a grade pass (exposure, welding lens, flash, chromatic aberration, vignette, grain), then AgX tone mapping.
- **Hot-metal material:** `MeshPhysicalMaterial` extended through `onBeforeCompile` with a per-vertex `heat` attribute: temperature, scale, temper peak, polish. Damascus and Widmanstätten patterns are computed in material coordinates, so they twist and stretch with the metal.
- **Particles:** up to 40k sparks. Each is a velocity-stretched streak coloured by its blackbody temperature, with carbon-burst forking, floor and anvil bounces, and lighting cast on the scene. Smoke and steam are soft billboards. Debris uses instanced tumbling chips with blackbody glow.
- **Feel:** hit-stop, trauma² camera shake, FOV punch, slow motion for fractures. Resolution scales with frame time.

## Audio (100% procedural, Web Audio)

- **Impacts:** modal synthesis over free-free bar modes (1, 2.756, 5.404, 8.933, 13.34). Each mode decays with `τ = 1/(π f η)`, and the loss factor η rises sharply with temperature, so cold steel rings and yellow-hot steel thuds.
- **Textures:** MIG "frying bacon", stick crackle and TIG hiss from baked crackle buffers, plus forge roar, grinder whine with load, quench steam, bubbling and pour gurgle.
- **Space:** a generated room impulse response provides the reverb.

## Research

The design rests on a seven-agent research swarm (~49k words) plus a 25-metal property database, all in [`research/`](research):

| File | Topic |
|------|-------|
| `01-welding.md` | Processes, arc physics, Rosenthal solution, ripples, defects, sound, VRTEX-style scoring |
| `02-forging-deformation.md` | Smithing operations, flow stress, Johnson–Cook, scale, quench/temper, real-time deformation methods |
| `03-casting-molten.md` | Foundry practice, molten-metal properties, Chvorinov's rule, fluid methods, molten rendering |
| `04-fracture-cutting-sparks.md` | Fracture mechanics, Voronoi fracture, cutting, spark-test table, machining, polishing |
| `05-materials.md` + `materials.json` | Database: thermal, mechanical, optical (F0), acoustic, spark and molten properties |
| `06-rendering-audio-feel.md` | three.js r187 stack, blackbody GLSL, thin-film temper, GPU particles, modal audio, game feel |
| `07-game-design.md` | Competitive survey, psychology of "oddly satisfying", game design, contracts |

## Controls

- **Global:** `1`–`5` switch stations. Right-drag orbits, the wheel or middle button zooms. `C` opens the job board, `P` toggles photo mode, `Esc` closes dialogs.
- **Forge:** hold LMB to raise the hammer and release in the green zone. `F` moves the bar to the forge, `A` to the anvil, `Q` quenches, `H` tempers. `R` rotates 90°, `E` switches between face and peen, holding `T` twists, `G` brushes scale. `K` folds and `X` etches pattern-welded steel. Hold `B` for the bellows, use the wheel or `←`/`→` to slide the bar, and press `Enter` to finish and get a grade.

## Testing

`tools/shot.mjs` drives headless Chromium (SwiftShader). It loads `?station=<id>`, optionally runs a script in the page through `window.FORGEWORKS`, captures a screenshot, and reports console or shader errors.
