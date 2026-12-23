# Asset inventory

Status key: **planned** → **in progress** → **finished** (built and exported) → **tested** (checked in a test scene and export re-import).

Priority: **P1** = needed for the first sample room, **P2** = needed for the full house, **P3** = polish and extras.

Budgets are LOD0 triangle estimates from PROJECT_GUIDE.md. Texture = default size.

## Nature (exterior, yard, plants)

| ID | Asset | Variants | Pri | Tris (LOD0) | Texture | Status |
|---|---|---|---|---|---|---|
| nat_ground_soil | Soil/dirt ground | 2 | P2 | tiled plane | 2K tiling | planned |
| nat_ground_grass_lawn | Lawn ground | 2 | P1 | tiled plane | 2K tiling | planned |
| nat_grass_clump | Grass clump card | 3 | P1 | 2–8 per clump | 1K atlas | planned |
| nat_leaf_broadleaf | Leaf card set | 4 | P1 | 2 per leaf | 1K atlas | planned |
| nat_branch | Branch piece | 3 | P1 | 500–2,000 | 1K | planned |
| nat_trunk_tree | Tree trunk | 2 | P2 | 3,000–8,000 | 2K | planned |
| nat_tree_hero | Hero tree (trunk + cards) | 2 | P2 | 25,000 game / 60,000 render | 2K + 1K cards | planned |
| nat_shrub | Shrub | 3 | P2 | 2,000–6,000 | 1K cards | planned |
| nat_rock | Rock | 4 | P2 | 2,000–8,000 | 2K | planned |
| nat_pebbles | Pebble scatter | 3 | P3 | 100–300 each | 1K | planned |
| nat_flower_patch | Flower patch cards | 3 | P3 | 4–20 per patch | 1K | planned |
| nat_hedge | Hedge module | 2 | P2 | 2,000–5,000 | 1K | planned |
| nat_dead_leaves | Leaf litter scatter | 2 | P3 | 4 per leaf | 1K | planned |

## Architecture (house shell)

| ID | Asset | Variants | Pri | Tris (LOD0) | Texture | Status |
|---|---|---|---|---|---|---|
| arch_wall_solid | Wall segment, plain | 2 lengths (1.0, 2.0 m) | P1 | 300–800 | Kit atlas 2K | planned |
| arch_wall_window | Wall segment with window opening | 2 | P1 | 500–1,200 | Kit atlas 2K | planned |
| arch_wall_door | Wall segment with door opening | 2 | P1 | 500–1,200 | Kit atlas 2K | planned |
| arch_wall_corner | Inside and outside corners | 2 | P2 | 300–600 | Kit atlas 2K | planned |
| arch_floor_wood | Wood floor plank tile | 2 | P1 | 4–20 | 2K tiling | planned |
| arch_floor_tile | Ceramic tile floor | 2 | P2 | 4–20 | 2K tiling | planned |
| arch_floor_concrete | Concrete floor (basement, garage) | 2 | P2 | 4 | 2K tiling | planned |
| arch_ceiling_panel | Ceiling panel | 1 | P2 | 4–50 | 1K | planned |
| arch_door_interior | Interior door + frame | 3 | P1 | 2,000–4,000 | 1K | planned |
| arch_door_exterior | Exterior door + frame | 2 | P2 | 3,000–6,000 | 2K | planned |
| arch_window_double_hung | Window, double-hung | 2 | P1 | 1,500–3,000 | 1K | planned |
| arch_window_glass | Window sash + glass | 1 | P2 | 500–1,000 | 1K | planned |
| arch_stairs_straight | Staircase, straight | 1 | P2 | 2,000–4,000 | 2K | planned |
| arch_trim_baseboard | Baseboard trim | 2 | P2 | 50–200 per m | 1K | planned |
| arch_trim_crown | Crown molding | 1 | P3 | 50–200 per m | 1K | planned |
| arch_roof_shingle | Roof shingle module | 2 | P2 | 200–500 | 2K | planned |
| arch_roof_gable_end | Roof gable end | 1 | P2 | 500–1,500 | 2K | planned |
| arch_gutter | Gutter + downspout | 1 | P3 | 200–500 | 1K | planned |
| arch_siding | Siding panel | 2 | P2 | 4–50 | 2K tiling | planned |
| arch_foundation | Foundation / stem wall | 1 | P2 | 200–500 | 2K | planned |
| arch_porch_step | Porch step | 1 | P3 | 200–400 | 2K | planned |
| arch_railing | Porch railing segment | 2 | P3 | 300–800 | 1K | planned |
| arch_chimney | Chimney stack | 1 | P3 | 300–800 | 2K | planned |

## Materials (shared, reused by everything)

| ID | Material | Source | Pri | Maps | Status |
|---|---|---|---|---|---|
| mat_brick_red | Red brick | ambientCG (CC0) / own tune | P1 | basecolor, normal, roughness, AO | planned |
| mat_concrete_plain | Concrete | ambientCG / Poly Haven (CC0) | P1 | basecolor, normal, roughness | planned |
| mat_plaster_paint_white | Painted plaster wall | Procedural + noise | P1 | basecolor, normal, roughness | planned |
| mat_wood_oak_floor | Oak floor | Poly Haven (CC0) | P1 | basecolor, normal, roughness | planned |
| mat_asphalt_shingle | Asphalt shingle | ambientCG (CC0) | P2 | basecolor, normal, roughness | planned |
| mat_grass_lawn | Lawn grass | Poly Haven (CC0) | P1 | basecolor, normal, roughness | planned |
| mat_soil_dirt | Soil | Poly Haven (CC0) | P2 | basecolor, normal, roughness | planned |
| mat_wood_pine_raw | Raw pine (framing, fence) | ambientCG (CC0) | P2 | basecolor, normal, roughness | planned |
| mat_metal_brushed | Brushed steel | Procedural | P2 | basecolor, roughness, metallic | planned |
| mat_metal_painted | Painted metal (car trim, garage) | Procedural | P2 | basecolor, roughness, metallic | planned |
| mat_tile_ceramic_white | Ceramic tile | ambientCG (CC0) | P2 | basecolor, normal, roughness | planned |
| mat_fabric_linen | Linen fabric | Poly Haven (CC0) | P2 | basecolor, normal, roughness | planned |
| mat_glass_clear | Clear glass | Procedural | P1 | IOR, roughness | planned |
| mat_asphalt_road | Asphalt driveway | ambientCG (CC0) | P2 | basecolor, normal, roughness | planned |
| mat_gravel | Gravel | ambientCG (CC0) | P3 | basecolor, normal, roughness | planned |
| mat_ceramic_glazed | Glazed ceramic (fixtures) | Procedural | P2 | basecolor, roughness | planned |
| mat_plastic_black | Black plastic | Procedural | P2 | basecolor, roughness | planned |

## Fixtures and appliances

| ID | Asset | Variants | Pri | Tris (LOD0) | Status |
|---|---|---|---|---|---|
| fix_switch_wall | Light switch plate | 2 | P1 | 200–400 | planned |
| fix_outlet_wall | Power outlet | 2 | P1 | 200–400 | planned |
| fix_vent_grille | Vent grille | 2 | P2 | 100–300 | planned |
| fix_sink_bath | Bathroom sink | 1 | P2 | 2,000–4,000 | planned |
| fix_toilet | Toilet | 1 | P2 | 3,000–6,000 | planned |
| fix_shower_stall | Shower stall | 1 | P2 | 2,000–4,000 | planned |
| fix_bathtub | Bathtub | 1 | P2 | 2,000–5,000 | planned |
| fix_sink_kitchen | Kitchen sink | 1 | P2 | 2,000–4,000 | planned |
| fix_faucet | Faucet | 2 | P2 | 800–2,000 | planned |
| fix_cabinet_base | Kitchen base cabinet | 2 | P2 | 1,000–2,000 | planned |
| fix_cabinet_wall | Kitchen wall cabinet | 2 | P2 | 800–1,500 | planned |
| fix_countertop | Countertop | 1 | P2 | 50–200 | planned |
| fix_fridge | Refrigerator | 1 | P2 | 5,000–10,000 | planned |
| fix_stove | Range / oven | 1 | P2 | 4,000–8,000 | planned |
| fix_dishwasher | Dishwasher | 1 | P3 | 2,000–4,000 | planned |
| fix_washer_dryer | Washer and dryer | 1 | P3 | 3,000–6,000 | planned |
| fix_water_heater | Water heater | 1 | P3 | 2,000–4,000 | planned |
| fix_breaker_panel | Electrical breaker panel | 1 | P3 | 1,000–3,000 | planned |
| fix_thermostat | Thermostat | 1 | P3 | 200–500 | planned |
| fix_smoke_detector | Smoke detector | 1 | P3 | 200–400 | planned |

## Lighting

| ID | Asset | Variants | Pri | Tris (LOD0) | Status |
|---|---|---|---|---|---|
| light_ceiling_flush | Ceiling flush light | 2 | P1 | 500–1,500 | planned |
| light_pendant | Pendant light | 2 | P2 | 1,000–3,000 | planned |
| light_wall_sconce | Wall sconce | 2 | P2 | 800–2,000 | planned |
| light_table_lamp | Table lamp | 2 | P2 | 2,000–5,000 | planned |
| light_floor_lamp | Floor lamp | 1 | P2 | 2,000–4,000 | planned |
| light_bulb_edison | Bulb (warm LED filament) | 1 | P1 | 500–1,000 | planned |
| light_bulb_led_a19 | Bulb (standard LED) | 1 | P1 | 500–1,000 | planned |
| light_fluorescent_garage | Fluorescent tube fixture | 1 | P2 | 500–1,500 | planned |
| light_outdoor_wall | Outdoor wall light | 2 | P2 | 800–2,000 | planned |
| light_porch | Porch light | 1 | P2 | 800–2,000 | planned |
| light_pathway | Path light (post) | 1 | P3 | 500–1,000 | planned |
| light_string | String lights | 1 | P3 | per meter | planned |

## Furniture

| ID | Asset | Variants | Pri | Tris (LOD0) | Status |
|---|---|---|---|---|---|
| furn_bed_queen | Bed, queen | 2 | P2 | 4,000–8,000 | planned |
| furn_bed_twin | Bed, twin | 1 | P2 | 3,000–6,000 | planned |
| furn_nightstand | Nightstand | 2 | P2 | 1,000–2,000 | planned |
| furn_dresser | Dresser | 2 | P2 | 2,000–4,000 | planned |
| furn_sofa | Sofa | 2 | P2 | 6,000–12,000 | planned |
| furn_armchair | Armchair | 1 | P2 | 4,000–8,000 | planned |
| furn_coffee_table | Coffee table | 2 | P2 | 1,000–2,000 | planned |
| furn_dining_table | Dining table | 2 | P2 | 1,000–3,000 | planned |
| furn_dining_chair | Dining chair | 2 | P2 | 2,000–5,000 | planned |
| furn_desk | Desk | 2 | P2 | 1,500–3,000 | planned |
| furn_office_chair | Office chair | 1 | P2 | 4,000–8,000 | planned |
| furn_bookshelf | Bookshelf | 2 | P2 | 1,000–3,000 | planned |
| furn_tv_stand | TV stand | 1 | P2 | 1,000–2,000 | planned |
| furn_rug | Rug | 2 | P2 | 4 | planned |
| furn_curtain | Curtain / drapes | 2 | P2 | 500–1,500 | planned |
| furn_wardrobe | Wardrobe / closet | 1 | P2 | 2,000–4,000 | planned |
| furn_workbench | Workbench (garage) | 1 | P2 | 2,000–5,000 | planned |
| furn_shelving_garage | Garage shelving | 1 | P2 | 1,000–3,000 | planned |
| furn_storage_bin | Storage bin | 2 | P3 | 300–800 | planned |

## Props, electronics, clutter

| ID | Asset | Variants | Pri | Tris (LOD0) | Status |
|---|---|---|---|---|---|
| prop_book | Book | 4 | P2 | 200–500 | planned |
| prop_mug | Mug | 2 | P2 | 800–1,500 | planned |
| prop_plate_bowl | Plate and bowl | 2 | P2 | 500–1,200 | planned |
| prop_phone | Phone | 2 | P2 | 800–1,500 | planned |
| prop_laptop | Laptop | 1 | P2 | 1,500–3,000 | planned |
| prop_tv | Flat-screen TV | 1 | P2 | 800–2,000 | planned |
| prop_router | Router | 1 | P3 | 300–800 | planned |
| prop_game_console | Game console | 1 | P3 | 800–1,500 | planned |
| prop_speaker | Speaker | 1 | P3 | 500–1,000 | planned |
| prop_picture_frame | Picture frame | 2 | P2 | 200–500 | planned |
| prop_houseplant | Houseplant (pot) | 3 | P2 | 2,000–5,000 | planned |
| prop_throw_pillow | Throw pillow | 2 | P2 | 800–1,500 | planned |
| prop_towel | Towel | 2 | P2 | 800–1,500 | planned |
| prop_shower_curtain | Shower curtain | 1 | P3 | 800–1,500 | planned |
| prop_trash_bin | Trash bin | 2 | P2 | 800–1,500 | planned |
| prop_mailbox | Mailbox | 1 | P2 | 500–1,500 | planned |
| prop_doormat | Doormat | 1 | P2 | 4 | planned |
| prop_clutter_box | Cardboard box | 3 | P3 | 100–300 | planned |
| prop_clothes_hamper | Laundry hamper | 1 | P3 | 600–1,200 | planned |
| prop_cleaning_bottles | Cleaning bottles | 3 | P3 | 300–800 | planned |

## Small details (wires, pipes, hardware)

| ID | Asset | Variants | Pri | Tris (LOD0) | Status |
|---|---|---|---|---|---|
| det_cable_run | Cable run (curve tube) | 2 | P2 | per m 100–300 | planned |
| det_pipe_copper | Copper pipe segment | 2 | P2 | 50–200 per m | planned |
| det_pipe_pvc | PVC pipe segment | 2 | P2 | 50–200 per m | planned |
| det_hinge | Door hinge | 2 | P2 | 200–500 | planned |
| det_handle_lever | Lever door handle | 2 | P2 | 300–800 | planned |
| det_knob | Round door knob | 2 | P2 | 200–500 | planned |
| det_screw | Screw | 2 | P3 | 50–150 | planned |
| det_nail | Nail | 1 | P3 | 30–80 | planned |
| det_bolt | Bolt and nut | 2 | P3 | 100–300 | planned |
| det_outlet_cover | Outlet cover | 2 | P2 | 200–400 | planned |
| det_drip_stain | Stain / drip decal | 2 | P3 | 4 | planned |
| det_dust_decal | Dust / grime decal | 2 | P3 | 4 | planned |

## Exterior and garage

| ID | Asset | Variants | Pri | Tris (LOD0) | Status |
|---|---|---|---|---|---|
| ext_driveway_slab | Driveway tile | 1 | P2 | 4 | planned |
| ext_path_stone | Stone path tile | 2 | P2 | 4–50 | planned |
| ext_fence_picket | Picket fence module | 2 | P2 | 300–800 per m | planned |
| ext_fence_post | Fence post | 1 | P2 | 200–500 | planned |
| ext_gate | Gate | 1 | P3 | 1,000–2,500 | planned |
| ext_car_sedan | Sedan car (hero) | 1 | P2 | 60,000 game LOD0 / 200,000 render | planned |
| ext_car_wheel | Car wheel and tire | 1 | P2 | 2,000–5,000 | planned |
| ext_car_LOD1 | Car LOD1 | 1 | P2 | 25,000 | planned |
| ext_car_LOD2 | Car LOD2 | 1 | P2 | 8,000 | planned |
| ext_garage_door | Garage door (roll-up) | 1 | P2 | 2,000–5,000 | planned |
| ext_garage_wall_module | Garage wall module | 1 | P2 | 300–1,000 | planned |
| ext_carport_post | Carport post | 1 | P3 | 300–800 | planned |
| ext_bench | Yard bench | 1 | P3 | 1,000–3,000 | planned |
| ext_bin_outdoor | Outdoor bin | 1 | P3 | 800–1,500 | planned |
| ext_lawn_mower | Lawn mower | 1 | P3 | 3,000–6,000 | planned |
| ext_bike | Bicycle | 1 | P3 | 8,000–15,000 | planned |
| gar_tool_hammer | Hammer | 1 | P3 | 800–1,500 | planned |
| gar_tool_wrench | Wrench | 1 | P3 | 500–1,000 | planned |
| gar_tool_screwdriver | Screwdriver | 2 | P3 | 300–800 | planned |
| gar_tool_drill | Power drill | 1 | P3 | 3,000–6,000 | planned |
| gar_tool_saw | Hand saw | 1 | P3 | 800–1,500 | planned |
| gar_tool_ladder | Ladder | 1 | P3 | 800–1,500 | planned |
| gar_tool_paint_can | Paint can | 2 | P3 | 800–1,500 | planned |
| gar_box_storage | Storage bin, garage | 2 | P3 | 300–800 | planned |

## Missing items to consider (added beyond the brief)

These are likely needed for a believable house and are not in the original list:
- Window blinds / shades (P2), wall art (P2), kitchen backsplash tile (P2), bathroom mirror and medicine cabinet (P2), towel bar and toilet paper holder (P2), range hood (P2), exterior wall lights and house numbers (P2), gutter downspout straps (P3), attic hatch (P3), basement stairs and railing (P2), sump pump (P3), water meter and utility box (P3), hose reel (P3), garden hose (P3), outdoor faucet (P3), trash and recycling bins (P2, already listed as trash bin), doormat and welcome sign (P2), exterior vents (P3), weather stripping and caulk seams as decals (P3).

## Recommended first batch (P1, see PLAN.md)

Shared materials (7): mat_brick_red, mat_concrete_plain, mat_plaster_paint_white, mat_wood_oak_floor, mat_grass_lawn, mat_glass_clear, plus one generic dark trim material.
Architecture (7): arch_wall_solid, arch_wall_window, arch_wall_door, arch_floor_wood, arch_door_interior, arch_window_double_hung, plus the shared kit atlas.
Nature (4): nat_grass_clump, nat_leaf_broadleaf, nat_branch, nat_ground_grass_lawn.
Fixtures and lighting (4): fix_switch_wall, fix_outlet_wall, light_ceiling_flush, light_bulb_led_a19.

Total: about 22 items. This is the first sample room (test_room_01).
