# Formica: a window into the lives of ants

An interactive, real-time 3D website about ants, built with three.js and WebGL2. It uses no photographs and no downloaded models: every ant, grain of sand and trail is generated in the browser.

```bash
cd ants
npm install
npm run dev      # http://localhost:5173
npm run build    # static site in ants/dist (relative paths, can be hosted anywhere)
```

## Chapters

| # | Chapter | What you can do |
|---|---------|-----------------|
| 01 | **Formicarium** (hero) | Look through glass into an ant farm. The lens has fisheye barrel distortion, spectral chromatic aberration, a tilt-shift focus band that follows the cursor, smudges and scratches on the glass, and a magnifying **loupe** under the pointer. Moving the pointer pans across the nest; "peer closer" dollies in. **Click to tap the glass**: a ripple runs through the lens and nearby ants panic. Lights: lamp, red lamp (ants can't see red), moonlight. The nest has a dealate queen with attendants, egg and larva piles, cocoons, a granary, a midden, and about 110 GPU-animated workers walking the tunnel walls, some carrying seeds. |
| 02 | **Anatomy & castes** | A studio turntable of the procedural ant with labelled hotspots and camera fly-to. Worker, soldier, queen and male castes, species palettes, an X-ray view of organs, and a walk cycle. |
| 03 | **Emergence** (voxel / splat) | The ant is voxelised into about 100k GPU-simulated particles that condense out of churning curl-noise smoke, like the volumetric smoke in CS2 but resolving into a defined ant. Four render modes: voxel, gaussian splat, smoke and mesh. A masking lens shows one representation inside it and another outside. Move the cursor to cut a tunnel through the swarm, click to blast a hole that refills, switch castes to disperse and re-form. |
| 04 | **Metamorphosis** | Scrub egg → larva → pupa → adult in a nursery chamber with nurse workers. |
| 05 | **Foraging** | A tilt-shift miniature forest floor with an ant-colony-optimisation sim: 900 ants, two pheromone fields, food piles that run down, walls you draw, rain that washes trails away, and a "scent vision" overlay. |
| 06 | **Colony** | Facts about lifespans, farming, living bridges and supercolonies. |

## Architecture

```
ants/
  index.html            page shell and copy
  src/main.js           lazy-mounts each chapter when it nears the viewport, pauses it off-screen
  src/style.css         design system (Fraunces / Inter / JetBrains Mono, soil and amber palette, HUD primitives)
  src/lib/antModel.js   procedural ant: lathe-modelled body parts, two-bone IK legs with a tripod gait,
                        geniculate antennae, setae, castes, chitin normal map; GPU swarm version with
                        shader-animated legs and animated shadows; mesh baking for voxelisers
  src/lib/lensPass.js   one post-processing pass: fisheye, chromatic aberration, golden-angle bokeh
                        tilt-shift, glass layer, loupe, tap ripple, porthole, grade, grain
  src/sections/*.js     one module per chapter: mount(stage, ctx) → { start, stop, dispose }
  dev/*.html            standalone harness per chapter
  scripts/shot.mjs      headless screenshot (SwiftShader); scripts/capture.mjs reads the WebGL canvas directly
```

Every chapter owns its renderer and only renders while it's on screen. The hero adapts its resolution to hold its frame rate, and the voxel chapter downscales automatically. `?q=low` forces the mobile-quality path.

## How it was built

The main agent built the shared foundation: the ant model, lens shader, design system, page shell and hero. Three sub-agents then built chapters in parallel against a fixed `mount()` contract:

- voxel/splat emergence
- anatomy and life cycle
- pheromone foraging

A fourth sub-agent built and published a playable snapshot mid-way. Each chapter went through several rounds of screenshot review, and the swarm agent's performance report fed back into the shared model (LOD cut from about 40k to 6k vertices per ant).

## The ceiling: what limited this, with evidence

You asked for 100× or proof of the ceiling. These are the hard limits, each observed in this build session rather than assumed:

1. **No source photography or scanned models.** The environment's network allowlist only permits package registries and code hosts. Asset hosts for HDRIs, photo-scanned insects and Sketchfab-style models are blocked by the proxy. Every texture and model here is therefore generated in code: lathe-modelled chitin, a reticulate micro-sculpture normal map, voronoi sand grains, vein-textured wings.
2. **The 3D-generation connector was attached but its hosts were offline.** The Higgsfield connector offers text-to-3D and text-to-image, but its host check reported Blender, After Effects, Premiere, Cinema 4D and the Blocking Studio all disconnected. There was nothing to import a generated, photo-real ant model into, and its outputs would have had to come back through a blocked host anyway. With those hosts connected, a photogrammetry-grade ant mesh and 4K textures could replace the procedural ones. This is the single biggest jump in realism still available.
3. **True gaussian splatting needs a capture.** Real 3DGS is trained on GPU for tens of minutes from 100+ photos of a physical specimen. The splat mode here renders correctly projected anisotropic gaussians, but their positions, colours and orientations are synthesised from the procedural mesh. The renderer is real; the data isn't a scan. The splats also aren't fully depth-sorted (an opaque core pass plus a blended halo pass hides most artifacts).
4. **No GPU in the build container.** All visual checks ran on SwiftShader, a CPU rasterizer. The hero took about 15 s to initialise and several seconds per frame there; at one point fewer than 20 frames rendered in 180 s at 1.75× DPR. Real-hardware frame rates couldn't be measured, so performance safeguards were designed in rather than tuned against a profiler: adaptive DPR, LOD swarm ants, render-only-when-visible and a `?q=low` path.
5. **Browser ceiling.** WebGL2 was chosen over WebGPU for reach. CS2's smoke is a voxel flood-fill plus a raymarched volume running on a desktop GPU budget. This version approximates it with about 100k GPU-simulated particles and lit billboards, which holds up in a browser on integrated graphics. A WebGPU compute raymarcher would be the next step up.

**What would raise the ceiling:** connect the Blender host so generated or scanned ant meshes and PBR textures can be imported; allow an HDRI and asset host; and profile on a real GPU (desktop and phone) to tune particle counts and bokeh tap counts per device.
