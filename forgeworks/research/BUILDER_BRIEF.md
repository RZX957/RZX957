# Builder brief (shared by all station builders)

Project: FORGEWORKS — browser metalworking sim. Repo dir: /home/user/RZX957/forgeworks (Vite + three@0.187.0, plain JS ES modules, WebGL2).
Run `npx vite build` from that dir to check it compiles.

## Read first (core contract — DO NOT EDIT these files)
- src/stations/station.js   — base class + documented ctx API (engine, audio, sparks, smoke, debris, hud, game, input)
- src/main.js               — boot, loop, input routing, how stations are selected (keys 1–5), ctx object
- src/core/engine.js        — flyTo, addTrauma, addHitstop, punch, addFlash, heatSource(pos,radius,strength), exposureTarget, helmetTarget (welding lens; grade.uniforms.uLens), slowmo
- src/core/particles.js     — SparkSystem.emit({pos,dir,spread,speed,count,temp,life,size,profile,drag,cool,jitter}), .boxes/.floorY collision; SmokeSystem.emit; DebrisSystem.emit
- src/core/audio.js         — clang({pitch,damping,bright,strength,hot,size,anvilRing}), tink, hiss, crack, ui, loop(name, kind) -> {set({vol,freq,rate,rpm,load}), stop()}
- src/core/hotmetal.js      — createHotMetalMaterial(metal, opts) + per-vertex `heat` vec4 attribute (tempC, scale 0..1, temperPeakC, polish 0..1); addHeatAttribute(); add materials to ctx.hotMaterials so uTime ticks
- src/core/blackbody.js     — blackbody(tempC) JS colour, BLACKBODY_GLSL `fw_blackbody(tempC)`, TEMPER_GLSL `fw_temperTint(peakC)`
- src/core/metals.js        — METALS db (pbr.f0 linear, melt, pour, k, cp, density, E, yield, uts, elong, brittle, dbtt, spark profile, sound, viscosity...)
- src/ui/hud.js             — setPanel(title, controls), setReadouts([...]), setHint(html), toast, pop(text,x,y,color,size), meter(show,v,label,sweet), showResult({title,grade,stats,reward,onClose})
- src/game/game.js          — game.complete({station, metal, quality 0..1, title, stats}) -> {grade, reward}; contracts (params.contract.target)
- src/core/environment.js   — STATIONS_X; the shared workshop. Floor is y=0.
- research/*.md + research/materials.json — the domain research. Read the "Concrete recommendations" section of your domain brief(s) at minimum.

## Rules
1. You OWN ONLY: `src/stations/<yourstation>.js` and any NEW files under `src/sim/<yourstation>-*.js`. Do not modify any other file. If a core change is truly needed, work around it locally and describe the requested change in your final report.
2. Keep your file syntactically valid at all times (other agents build the same tree in parallel). If the build breaks because of ANOTHER station's file, wait 30–60 s and retry; don't touch their file.
3. Your class keeps its exported name and constructor signature: `super(ctx, { id, name, x: STATIONS_X.<id>, icon })`. Build all props in `build()` inside `this.group` (station-local coords; group is already at x offset). Floor y=0. Keep props within ±2.2 m of your station x and z in [-3.5, 2.5].
4. Lights: create them in build(), at most 3 extra lights, NO extra shadow-casting lights, never add/remove/toggle `.visible` at runtime (recompiles all shaders) — only change `.intensity`. Set intensity 0 when your station is not active (idle()).
5. In enter(): engine.flyTo(cameraPos, target, 1.2, {minDistance,maxDistance}) with world coords (add this.x), set hud panel, readouts, hint; set ctx.sparks.boxes / ctx.debris.boxes to your collision boxes (world AABBs) and floorY=0. In exit(): stop your audio loops, reset engine.helmetTarget/exposureTarget if you changed them, clear hud meter.
6. Performance: no per-frame allocations in hot loops, rebuild geometry only when dirty, typed arrays, keep 60 fps on an integrated GPU. Draw calls for your station < 80.
7. Visual bar is "next-gen": HDR emissive incandescence (blackbody), bloom-friendly values, PBR metals (metalness 1, F0 colour from METALS), env reflections, heat haze via engine.heatSource, sparks, smoke, debris, hit-stop/shake/punch on impacts, procedural sound for everything. Make it SATISFYING: clear goals, juicy feedback, a satisfying reveal at the end, grade card via hud.showResult after game.complete.
8. Use metal properties physically (temperatures, conductivity, yield/UTS/elongation, density, viscosity…) — cite the brief's formulas in comments.
9. TEST VISUALLY. Build into your own dir and serve on your own port so agents don't collide:
   `npx vite build --outDir /tmp/claude-0/s/420874066522/scratchpad/dist-<id> --emptyOutDir`
   `(npx vite preview --bypass-lock --outDir /tmp/claude-0/s/420874066522/scratchpad/dist-<id> --port <PORT> &)`
   `PORT=<PORT> node tools/shot.mjs "?station=<id>" /tmp/claude-0/s/420874066522/scratchpad/<id>-1.png 3000 [script.js]`
   The optional script.js is evaluated in the page (window.FORGEWORKS = ctx; find your station via the scene or expose `window.__<id>` in your enter() for automation) — use it to drive your interaction (call your methods directly: e.g. start welding, move torch, pour) then screenshot after AFTER ms (env AFTER=3000). Look at the PNGs with the Read tool and iterate until it looks great. Headless uses SwiftShader so it's slow — judge looks, not fps. Check the console error output printed by shot.mjs: zero shader/JS errors.
   Kill your preview server when done (pkill -f "port <PORT>").
10. Do not commit or push; the lead integrates. Final report to the lead: <250 words: what you built, controls, known issues, any requested core changes.
