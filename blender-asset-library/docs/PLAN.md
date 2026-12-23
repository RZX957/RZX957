# Production plan

Phase 1 (research and planning): **complete.** Phase 2 (production) waits for the user to say "Start" with their PC connected.

## Start checklist (run first, when the user says "Start")

1. Confirm the PC is attached. If not, say what is blocked and wait. Do not start building.
2. Confirm Blender access: check whether the Blender bridge tools (`bl_*`) are connected, and load the `blender-scene` skill as the bridge's guidance requires before any Blender call. If there is no bridge, use Blender in batch mode (`blender -b --python`) on the PC, if reachable.
3. Inspect the PC and record in PROGRESS.md:
   - OS, CPU core count, RAM, GPU model and VRAM, driver version, free disk
   - Installed Blender version (decide 5.x or 4.5 LTS)
   - Whether the target game engine is known (Unreal, Unity, Godot, other)
4. Set the defaults in PROJECT_GUIDE.md "Decisions log" if the hardware says otherwise.
5. Create or confirm the folder structure. Do not overwrite anything that exists; check first.
6. Register `library/` as a Blender asset library. Create the catalog file.
7. Build `scenes/test_room_01.blend` as a template: scale, color management, and camera at the defaults.
8. Start Milestone M1.

If a default cannot be verified (for example the Blender 5.x AgX default), write the value you found into the Decisions log and continue.

## Hardware-driven limits (defaults until checked)

| Resource | Assumed | Rule |
|---|---|---|
| GPU VRAM | 8 GB | Cycles GPU renders at 1080p; fewer than 4 GB means CPU render |
| RAM | 32 GB | One Blender job at a time |
| Disk free | 100 GB | Keep only one backup set; delete old renders on request |
| Parallel Blender jobs | 1 | Raise only after a RAM and GPU check |

If RAM is below 16 GB or VRAM is below 6 GB, reduce texture defaults to 1K and reduce render resolution. Record it in the Decisions log.

## Milestones

| ID | Name | Deliverables | Exit check |
|---|---|---|---|
| M0 | Research and plan (this phase) | Research, inventory, naming, plan, first batch | Files in repo; wait for "Start" |
| M1 | Setup and inspection | Hardware report; folders; library registered; test_room_01.blend template | Template opens; scale verified |
| M2 | Foundation batch (~22 items) | P1 materials, architecture, nature, fixtures, lighting | Each item passes the quality checklist; exports re-imported |
| M3 | Sample room | test_room_01 with M2 assets; EEVEE preview and one Cycles still | Render with no missing textures or shading artifacts |
| M4 | Interior expansion | Kitchen, bathroom, bedroom, living room; P2 fixtures and furniture | Room kits assembled in one test scene |
| M5 | Exterior and nature | Trees with LODs, shrubs, lawn, fence, path, driveway, car | Exterior test render; LOD switch check |
| M6 | Garage and basement | Garage kit, tools, basement stairs and floor | Scene test |
| M7 | House assembly | Two-bedroom, one-bathroom house with basement, garage, yard, car | Full-house render at the agreed look |
| M8 | Look variants | Fuji-natural, dark dramatic, atmospheric, stylized, pixel-art test | Same scene in each look; notes in PROGRESS.md |

## First batch (M2) detail

Materials: mat_brick_red, mat_concrete_plain, mat_plaster_paint_white, mat_wood_oak_floor, mat_grass_lawn, mat_glass_clear, mat_metal_painted.
Architecture: arch_wall_solid, arch_wall_window, arch_wall_door, arch_floor_wood, arch_door_interior, arch_window_double_hung.
Nature: nat_grass_clump, nat_leaf_broadleaf, nat_branch, nat_ground_grass_lawn.
Fixtures and lighting: fix_switch_wall, fix_outlet_wall, light_ceiling_flush, light_bulb_led_a19.

Process for each item:
1. Sourcing: CC0 texture from Poly Haven or ambientCG, saved to `textures/src/` with its source URL in LICENSES.md.
2. Block-out at real scale in `source/`.
3. Clean model, UVs, materials.
4. Export `.glb` to `exports/glb/`; re-import and check.
5. Save to `library/` as `.asset.blend` with a catalog entry.
6. Mark as tested in INVENTORY.md and log in PROGRESS.md.

## Subagent and parallel-work plan

- Subagents are used for lightweight work only: texture sourcing and license records, documentation, naming and catalog checks, and reviews of exported files.
- The main agent is the only one that drives Blender, unless the bridge proves that subagents can control it safely. Verify before relying on it.
- Blender jobs run one at a time by default. Raise the limit only after the hardware check shows enough RAM and GPU headroom.

## Look development plan (later, M3 onward)

- Start with one neutral daylight HDRI from Poly Haven, matched sun, AgX. Get a clean natural look first.
- Then build the film grade: small contrast, soft highlight rolloff, grain at low strength, subtle halation. Keep it in the compositor.
- Later: dark dramatic (lower exposure, stronger shadow falloff), atmospheric (volumetric fog and light shafts), stylized (simplified textures, believable light), and pixel art (low-resolution render with nearest-neighbor upscale and palette limit).

## Risks and mitigations

| Risk | Mitigation |
|---|---|
| Blender crash or out-of-memory during large scenes | Save often; keep backups; one job at a time; link assets instead of appending |
| Missing textures after export | Pack or copy textures into `textures/export/`; re-import check |
| Scale drift between assets | Test room with a door and chair reference; scale check on every batch |
| Look that depends on baked shadows | Base color rule; check in a second light setup |
| License issues | CC0 sources only; LICENSES.md updated with each source |
| PC disconnects mid-work | PROGRESS.md updated after each batch; resume guide |
| Unknown target engine | Default glTF; re-check when the engine is named |

## Open questions for the user (none block Phase 2; defaults are set)

1. Target game engine (Unreal, Unity, Godot, or undecided). Default: glTF.
2. Real house plan or dimensions, if any. Default: the reference dimensions in PROJECT_GUIDE.md.
3. Preferred final render resolution. Default: 3840 × 2160 for stills.
