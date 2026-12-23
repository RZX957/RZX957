# Project guide: Modular Blender asset library

Goal: a reusable, photorealistic, modular library of house, yard, garage, nature, and prop assets, plus a polished test house scene that uses them.

## Visual direction

- **Primary look:** natural, photographic. Reference: a carefully composed Fujifilm medium-format photo. This is artistic direction, not a claim of matching the camera.
- **Camera (Blender):** sensor 43.8 × 32.9 mm, sensor width fixed at 43.8 mm. Default lens 63 mm (about 50 mm full-frame field of view). Aperture f/2.8–f/5.6 by scene.
- **Color:** AgX view transform (verify in 5.x Color Management). Grade and film character go in the compositor or an OCIO look, not into textures.
- **Light:** motivated sources only. Sun or HDRI for daylight. Interior light from fixtures that exist in the model.
- **Alternative looks** (later phase): dark dramatic, atmospheric/abstract, stylized (believable light), and pixel art from the same assets.

## Technical standards

### Units and scale
- 1 Blender unit = 1 metre. Z up. Forward per glTF export default (-Y in Blender export settings; verify).
- Apply all transforms before export (Ctrl+A → All Transforms). Origin at the logical pivot: floor-center for furniture, bottom-center for props, bottom-left-front corner for modular wall pieces.
- Reference dimensions (defaults, confirm against your real house if you have plans):
  - Ceiling height: 2.5 m (adjustable per building)
  - Door: 2.03 m × 0.91 m
  - Window sill: 0.9 m; typical window 1.2 m × 1.2 m
  - Wall thickness: 0.15 m (framed)
  - Counter height: 0.9 m; counter depth 0.6 m
  - Standard step rise: 0.18 m, run 0.28 m

### Topology and budgets
Budgets are working estimates to be revised after hardware and engine checks.

| Class | LOD0 triangles | Notes |
|---|---|---|
| Modular architecture pieces | 300–3,000 | Shared 2K atlas per kit |
| Hero prop (furniture, appliance) | 3,000–15,000 | 2K own or shared |
| Small prop / clutter | 300–2,000 | Reused heavily |
| Tree (hero, render) | 40,000–80,000 | Game LOD0 target ~25,000 |
| Shrub / bush | 2,000–6,000 | LOD1 cards |
| Foliage card | 2–8 per cluster | Alpha cards |
| Car (hero, render) | 150,000–250,000 | Game LOD0 60,000–100,000; LOD1 25,000; LOD2 8,000 |

Rules:
- Clean quad-dominant topology on surfaces that deform or get smoothed. Triangles are fine on flat, non-deforming parts.
- No ngons on curved parts. Delete hidden internal faces on modular pieces, following the "cull hidden faces" idea from voxel games.
- Use bevels only where they catch light. Use bump or normal maps for small edge breaks.

### UVs and textures
- One UV layout per asset unless the asset is a hero. Efficient use of texture space. Check for overlaps and stretching in Blender's UV editor.
- Texture size defaults: 2K for most assets. 1K for small props and foliage. 4K only for hero assets, and only where the close-up needs it.
- Tiling materials for large surfaces (ground, siding, floors, concrete). Use atlases or trim sheets for architecture.
- Maps: basecolor (sRGB), normal (linear, check OpenGL vs DirectX convention per source), roughness, metallic, AO (optional), height (optional). Pack roughness/metallic/AO into one image (ORM) for game export.
- Base color has **no painted shadows, no baked lighting**.

### Materials
- Principled BSDF with the metallic-roughness workflow, matching glTF 2.0.
- Materials are reusable and live in `library/materials/`. Objects link to them rather than copying them.
- Name materials as `mat_<name>_<variant>` (see NAMING.md).

### Instancing and repetition
- Collections instancing or geometry nodes for grass, leaves, bricks, clutter, fences.
- Use one shared material for every instance of a kit.

### LOD and simplification
- Use LODs for trees, cars, and any object over ~20,000 triangles that will be seen at distance.
- Vegetation: hero trunk and branches plus foliage cards. Far LOD = cards or impostor-style billboards.
- Render-only assets (for stills) may skip LODs. Mark them `_render` in the file name only if they will never go to a game.

### Baking
- Bake high-detail to normal/AO for hero props and rocks, when geometry is too detailed for the budget.
- Bake in Cycles, with the target texture size and a cage. Verify the normal map looks right in EEVEE and Cycles.

### Export
- Working files: `.blend` (source, editable).
- Interchange: glTF 2.0 binary `.glb` (default). Export with Apply Modifiers, Y-up for glTF, Materials: Export, Images: Automatic/Export.
- FBX only if the chosen game engine needs it. Decision reserved until the engine is named.
- Each export gets a test: opened in a second viewer or import, checked for missing textures and flipped normals.

### Quality checks (every batch)
- Scale check (a door is 2.03 m, a chair seat is ~0.45 m).
- Origin and transform check (applied, origin correct).
- Material check (no missing images, no pink/purple missing textures).
- Normal-map check (lit under a neutral light: bumps must read as bumps, not holes).
- Render check at 2 samples per pixel in EEVEE and a final Cycles check for hero shots.
- Export check (re-import, count triangles, verify textures).

## Folder structure

```
blender-asset-library/
  README_RESUME.md        Start here after a restart (resume guide)
  docs/
    PROJECT_GUIDE.md      This file: standards and workflow
    RESEARCH.md           Research summary and sources
    INVENTORY.md          Asset inventory with status
    PLAN.md               Milestones, first batch, Start checklist
    PROGRESS.md           Chronological log: changes, problems, next steps
    LICENSES.md           Source, license, and attribution for every external asset
  library/                Registered Blender asset library (.asset.blend files)
    _catalogs/            Catalog definition file (blender_assets.cats.txt)
    nature/  architecture/  fixtures/  lighting/  furniture/
    props/  exterior/  garage/  materials/  textures_atlas/
  source/                 Editable working .blend files (one per asset or kit)
  textures/
    src/                  Downloaded CC0 source maps (untouched originals)
    export/               Final texture maps used by the library
  exports/
    glb/                  glTF exports
    fbx/                  FBX exports (only if needed)
  scripts/                Python (bpy) build and check scripts
  scenes/                 Test scenes (test_room_01.blend, house_test.blend)
  renders/                Test and final renders
  reference/              Reference photos and notes (own or licensed)
  backups/                Timestamped copies of files before overwrite
```

## Workflow

1. Plan the asset in INVENTORY.md (status = planned).
2. Block out at real scale in `source/`.
3. Check the silhouette and scale in a test scene.
4. Model the clean version. Apply transforms. Set origin.
5. UV, texture, and assign materials from `library/materials/`.
6. Bake if needed. Verify maps.
7. Export `.glb`. Re-import and run checks.
8. Mark the asset tested in INVENTORY.md. Add a line to PROGRESS.md.
9. Save a backup in `backups/` before overwriting any existing `.blend` in `library/` or `source/`.

## Workers and parallel jobs

- Subagents can plan, review, write documentation, source CC0 textures, and check exports, as long as they do not control Blender concurrently with the main agent.
- Blender jobs run **one at a time** unless the machine has enough RAM and GPU headroom for more, verified at Start. Default: one Blender job at a time.
- The main agent owns naming, catalogs, the library file, and merges.

## Decisions log (defaults chosen in Phase 1)

| Decision | Default | Reason | Revisit when |
|---|---|---|---|
| Blender version | Latest stable 5.x; fallback 4.5 LTS | Current features; fallback for stability | If add-ons or the Blender bridge break |
| Engine | Cycles for stills, EEVEE for previews | Quality for stills, speed for iteration | Hardware check at Start |
| Color | AgX | Film-like highlight rolloff | Verify 5.x default |
| Camera | 43.8 mm sensor, 63 mm lens | Medium-format look and field of view | Per-shot |
| Scale | 1 unit = 1 m, 2.5 m ceiling | Real-world sizing | Once the house plan is set |
| Textures | 2K default, 1K small, 4K hero | Quality/memory balance | Per-engine budget |
| Interchange | glTF 2.0 `.glb` | Open PBR standard | Target engine named |
| Sky | HDRI + matched sun, procedural for time-of-day | Realism with flexibility | Time-of-day scenes |
| Licenses | CC0 sources only (Poly Haven, ambientCG) | No attribution burden | New source added |
