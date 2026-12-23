# Research summary (Phase 1)

Status: complete. Sources checked 2026-12-23. Items marked **[background, verify]** come from prior knowledge and were not re-checked in this session. Verify them at "Start" before relying on them.

## 1. Blender version and render engines

- Blender 5.0 shipped November 2025. Its Cycles release notes add a new null-scattering volume renderer as the default. Its EEVEE notes say the engine identifier changed from `BLENDER_EEVEE_NEXT` to `BLENDER_EEVEE`, which matters for any script. Source: https://developer.blender.org/docs/release_notes/5.0/cycles/ and https://developer.blender.org/docs/release_notes/5.0/eevee/
- Blender 5.0 also made node groups usable as assets, and its Sky Texture uses multiple scattering for more realistic skies. Source: https://developer.blender.org/docs/release_notes/5.0/core/ and https://itsfoss.com/news/blender-5-0-release/ (secondary coverage)
- The manual has a 5.1 page, so 5.x is the current line. Blender 4.5 LTS is the conservative fallback: https://digitalproduction.com/2025/11/03/blender-4-5-lts-lands/
- **Decision:** target the latest stable 5.x. Fall back to 4.5 LTS if an add-on or the Higgsfield Blender bridge does not support 5.x. Use Cycles for stills and EEVEE for fast previews.

## 2. Asset libraries (how the library is organized inside Blender)

- A local library is a folder registered in Preferences. The Asset Browser indexes the blend files inside it. Assets are saved as `.asset.blend` files, and catalogs organize them. Source: https://docs.blender.org/manual/en/5.1/files/asset_libraries/introduction.html
- Blender does not copy assets in for you. Each asset is a blend file you save into the library and mark as an asset. Share libraries by sharing the blend files plus the catalog definition file.
- **Decision:** one registered library at `blender-asset-library/library/`, with sub-folders per category, one `.asset.blend` file per asset family (for example `arch_walls.asset.blend`), and a catalog file in the library root.

## 3. Color management and the cinematic look

- AgX is Blender's view transform that replaces Filmic. It has about 16.5 stops of dynamic range and desaturates very bright colors, which is closer to film than a plain sRGB clip. Source: https://docs.blender.org/manual/en/4.5/render/color_management.html and https://docs.blender.org/manual/en/4.0/render/color_management.html
- Blender reads custom OpenColorIO configs through the standard `OCIO` environment variable. This is how a custom LUT or film look can be added. Source: same manual page.
- **Decision:** start with AgX (verify the 5.x default in the Color Management panel). Build the film look with (a) a scene exposure and a Look, (b) a compositor grade, (c) optional LUT through OCIO, (d) subtle grain, halation/bloom via Glare, and light vignette. Do not bake any of this into the textures.

## 4. Camera reference: Fujifilm medium format

- GFX100 series sensor: 43.8 × 32.9 mm (Fujifilm US spec sheet). One Fujifilm marketing page lists 43.9 mm; use 43.8 mm. Source: https://fujifilm-x.com/en-us/products/cameras/gfx100/specifications/ and https://fujifilm-x.com/en-us/special/gfx100/specs.php
- Note that the GFX100 is listed as discontinued on at least one Fujifilm regional page. The sensor size is what matters for the reference.
- **Decision for Blender:** sensor width 43.8 mm. A 63 mm lens gives roughly the same horizontal field of view as a 50 mm lens on full frame (about 39°). This is a comfortable default for exterior and interior framing. Use f/2.8–f/5.6 with real DOF in Cycles. Keep Fujifilm film-simulation colors as an **artistic reference only**. They are not an official Blender feature, and this project does not claim any Fujifilm endorsement.

## 5. Sky, sun, and moon

- The Blender Sky Texture node has a Nishita model (an improved 1993 model). Sun placement differs by version: 5.x uses a Sun Direction vector, while older versions use Sun Elevation and Sun Rotation. The manual says the sky is very bright, so reduce Film exposure. Source: https://docs.blender.org/manual/en/4.1/render/shader_nodes/textures/sky.html
- **Comparison and decision:**
  - *Procedural Nishita sky + sun lamp:* good for changing sun angle and sunset. It does not do stars, the moon, or clouds on its own.
  - *HDRI (Poly Haven, CC0):* best for realistic daylight reflections and ambient light. It is static, so it cannot change time of day.
  - *Mixed (chosen):* HDRI for ambient light and reflections, with a sun lamp matched to the HDRI sun direction. Use the procedural sky for time-of-day variants. Clouds come from an HDRI or a volumetric pass. Stars and moon come from a separate night sky texture or a small emissive sphere.
- **Game note [background, verify]:** a real-time game usually uses a skybox or sky-dome shader plus a sun direction, with blended skyboxes for time of day.

## 6. Asset sources and licenses

- **Poly Haven:** all HDRIs, textures, and models are CC0. Credit is not required, and commercial use is allowed. The site's own content, other than the CC0 assets, is protected. The API has separate terms. Sources: https://polyhaven.com/license and https://polyhaven.com/faq
- **ambientCG:** all assets are CC0 1.0. Attribution is optional. Source: https://docs.ambientcg.com/license
- **Megascans (Quixel):** not checked in this session. **Excluded by default** until its current license terms for this use are read.
- **Decision:** use Poly Haven and ambientCG for PBR textures and HDRIs, plus our own original models. Record each source in `LICENSES.md`.

## 7. Game performance: what carries over

Separate two kinds of cost:
- **Blender render cost** is driven mostly by sample count, denoising, light paths, volumes, transparency, and resolution. Polygon count matters less than these.
- **Real-time game cost** is driven by draw calls, triangles, overdraw, texture memory and bandwidth, and shader cost. Polygon count and draw-call count matter a lot.

Techniques, with the relevant source:
- **Impostors and billboards:** Epic's Impostor Baker bakes simplified far-LOD representations, including full-sphere impostors and billboards. Source: https://dev.epicgames.com/documentation/en-us/unreal-engine/impostor-baker-plugin-in-unreal-engine
- **Foliage LODs:** Epic's foliage tool supports Static Mesh LODs for vegetation. Culling and fade settings have caveats, and Nanite meshes ignore them. Source: https://dev.epicgames.com/documentation/unreal-engine/foliage-mode-in-unreal-engine
- **Billboard foliage with a custom material:** the foliage tool accepts static meshes only, so a quad with a billboard material is used as a sprite LOD. This community approach is older (UE4 era) and should be checked against current UE5 behavior. Source: https://forums.unrealengine.com/t/using-a-sprite-billboard-as-foliage-lod-x/135962
- **Minecraft and its community:** face culling between adjacent blocks, greedy meshing (merging coplanar faces into fewer quads), and chunk batching are the core ideas. Community mods such as Greedy Meshing and Sodium's improved face culling show that eliminating hidden faces matters most in foliage-heavy scenes. Sources: https://modrinth.com/mod/greedy-meshing-mod and https://modrinth.com/mod/sodium/changelog?page=5 (community reports, not official docs)
  - **Applies here:** culling hidden faces inside modular wall and floor kits, and using merged/atlased geometry to reduce draw calls. Greedy meshing is less useful for hand-made, non-voxel meshes.
  - **Does not apply here:** voxel-only tricks.
- **glTF 2.0 PBR:** the core format uses the metallic-roughness model, with normal, AO, and emissive maps as separate inputs. Source: https://www.khronos.org/gltf/pbr/ and https://registry.khronos.org:443/glTF/specs/2.0/glTF-2.0.pdf (the spec PDF is version 2.0.1, 2021-10-11)
- **Baking, texture atlases, trim sheets, LODs, instancing, mipmaps, and texture streaming [background, verify]:** standard game techniques. Verify their current engine details when the target engine is chosen.

## 8. Tradeoffs (short form)

| Choice | Visual quality | Performance | Production time |
|---|---|---|---|
| High-poly everywhere | High | Poor for games | Low setup, high per-asset cost |
| Low-poly + baked normal/AO | High in renders and games | Good | Medium (bake step) |
| Hand-made foliage cards | Good at normal distance | Very good | Medium |
| Full-geometry leaves | Best close-up | Poor when repeated | High |
| Shared 2K atlas per kit | Good | Good (fewer materials, draw calls) | Low once set up |
| Unique 4K per prop | Best for hero props | Costly in memory | High |
| Procedural sky | Flexible | Cheap | Low |
| HDRI sky | Realistic reflections | Cheap | Very low |

## 9. Source list

- Blender 5.0 Cycles: https://developer.blender.org/docs/release_notes/5.0/cycles/
- Blender 5.0 EEVEE: https://developer.blender.org/docs/release_notes/5.0/eevee/
- Blender 5.0 core: https://developer.blender.org/docs/release_notes/5.0/core/
- Blender 5.0 coverage: https://itsfoss.com/news/blender-5-0-release/
- Blender 4.5 LTS coverage: https://digitalproduction.com/2025/11/03/blender-4-5-lts-lands/
- Blender asset libraries (5.1 manual): https://docs.blender.org/manual/en/5.1/files/asset_libraries/introduction.html
- Blender color management (4.5 manual): https://docs.blender.org/manual/en/4.5/render/color_management.html
- Blender Sky Texture (4.1 manual): https://docs.blender.org/manual/en/4.1/render/shader_nodes/textures/sky.html
- Fujifilm GFX100 specs: https://fujifilm-x.com/en-us/products/cameras/gfx100/specifications/
- Poly Haven license: https://polyhaven.com/license
- Poly Haven FAQ: https://polyhaven.com/faq
- ambientCG license: https://docs.ambientcg.com/license
- Epic Impostor Baker: https://dev.epicgames.com/documentation/en-us/unreal-engine/impostor-baker-plugin-in-unreal-engine
- Epic Foliage mode: https://dev.epicgames.com/documentation/unreal-engine/foliage-mode-in-unreal-engine
- Unreal forum, sprite LOD: https://forums.unrealengine.com/t/using-a-sprite-billboard-as-foliage-lod-x/135962
- Khronos glTF PBR: https://www.khronos.org/gltf/pbr/
- glTF 2.0 spec: https://registry.khronos.org:443/glTF/specs/2.0/glTF-2.0.pdf
- Minecraft Greedy Meshing mod (community): https://modrinth.com/mod/greedy-meshing-mod
- Sodium changelog (community): https://modrinth.com/mod/sodium/changelog?page=5
