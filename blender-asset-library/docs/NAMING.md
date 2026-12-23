# Naming rules

## General
- Lowercase `snake_case` for every file, object, material, and texture.
- No spaces. No version words in the name (use the backups folder for versions).
- Object name = asset ID from INVENTORY.md, plus variant and LOD where needed.

## Asset IDs (prefix = category)

| Prefix | Category | Example |
|---|---|---|
| `arch_` | Architecture shell | `arch_wall_window_2m` |
| `nat_` | Nature | `nat_branch_a` |
| `fix_` | Fixtures and appliances | `fix_switch_wall_a` |
| `light_` | Lighting | `light_ceiling_flush_a` |
| `furn_` | Furniture | `furn_sofa_a` |
| `prop_` | Props and clutter | `prop_mug_a` |
| `det_` | Small details | `det_hinge_a` |
| `ext_` | Exterior and vehicles | `ext_car_sedan` |
| `gar_` | Garage tools | `gar_tool_hammer_a` |
| `mat_` | Materials | `mat_brick_red` |
| `tex_` | Texture files | `tex_brick_red_basecolor_2k.png` |

## Variants and LODs
- Variant: `_a`, `_b`, `_c` (not numbers, to avoid confusion with sizes).
- Size or dimension in the name when it matters: `_1m`, `_2m`, `_2p7m` (2.7 m) — avoid decimal points.
- LOD: `_LOD0`, `_LOD1`, `_LOD2`, `_LOD3`. LOD0 is the full-detail mesh.
- Collision or proxy: `_COL` suffix.

## Textures
- Pattern: `tex_<material>_<map>_<res>.<ext>`
- Maps: `basecolor`, `normal`, `roughness`, `metallic`, `ao`, `height`, `orm` (packed roughness/metallic/AO).
- Resolutions: `1k`, `2k`, `4k`.
- Example: `tex_brick_red_normal_2k.png`.

## Materials
- Pattern: `mat_<name>_<variant>`. Example: `mat_brick_red_worn`.

## Catalog paths (Blender asset catalogs)
- Mirror the folder structure: `nature/trees`, `architecture/walls`, `fixtures/bathroom`, and so on.

## Files
- Source: `source/<asset_id>.blend`
- Library asset file: `library/<category>/<asset_id>.asset.blend`
- Export: `exports/glb/<asset_id>_LOD0.glb`
- Scene: `scenes/<scene_name>.blend`
- Render: `renders/<scene_name>_<look>_<yyyymmdd>.png`
- Backup: `backups/<filename>_<yyyymmdd-hhmm>.blend`
