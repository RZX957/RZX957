# 07 — Game Design, Market & Satisfaction Research

**Domain:** what to build so the metal simulation turns into a game people come back to.
**Method:** about 13 web searches (Steam store pages, PC Gamer, Kotaku, GameSpot, review aggregators, GDC Vault and academic summaries of "game feel") plus my own design knowledge. Anything not confirmed by a search is marked *(expert knowledge)*. Steam review counts are from cached store pages in Dec 2026 and are approximate.

---

## 1. Competitive survey

### 1.1 Dedicated blacksmithing / metal sims

| Game | Core loop | Praised | Top complaints | Metal-sim depth |
|---|---|---|---|---|
| **Blacksmith Master** (Untitled Studio, EA 2025) | Run a medieval smithy: take orders, set up production lines (smelt, cast, forge, assemble), hire staff, expand | "Very Positive" (~2.4k reviews). PC Gamer: "a well forged ingot of cozy management and metalwork". The shop growing and the early unlocks feel great | Fun fades after the early hours as progression slows. Micromanagement, frustrating staff AI, late-game frame drops, early access content gaps | **Low.** Forging is abstracted into stations. The game is about logistics, not metal |
| **My Little Blacksmith Shop** | First-person shop: smelt ore, cast, hammer on the anvil, sell to customers | Physics-based forging, hands-on items | "Mixed" (~1.1k). PC Gamer: "relaxing and overwhelming at the same time… a little too much like hard work". Physics jank and clumsy handling of objects | **Medium.** Heating and hammering are physical, but there is no real material model |
| **Medieval Crafter: Blacksmith** (2026) | Craft orders by hand: every swing and material choice affects the result | "Mostly Positive" (~717). The simulation underneath is solid | Recent reviews "Mixed". No controller support, weak presentation, rough mechanics | **Medium** |
| **Blacksmith Simulator** | Furnace control, heating, hammering, tempering | Sound idea | "Mostly Negative" (48). Unpolished | Claims tempering, but it is shallow |
| **Forge Simulator / Forge Industry / Cozy Forge / Enchanted Blacksmith** | Small indie forging and shop sims | Forge Simulator "Very Positive" (56) | Forge Industry "Mixed" (26), Cozy Forge "Mixed" (14). Short and repetitive | Low to medium |
| **Blacksmith Legends** *(expert knowledge)* | Mobile/PC idle-tycoon forging | Cute, short sessions | Grindy, monetization | Very low |
| **Master Bladesmith (VR)** | VR RPG: mine, forge blades, fight | Physics, melee | "Mixed" (~439). Forging is shallow next to the combat | Low |
| **BlackForge (VR)**, **VR Blacksmithing (EA)** | Heat metal, beat it into shape by hand | Embodied hammering. VR Blacksmithing's pitch is literally "not a crafting game where you press a button and a finished item appears" | Small content, VR-only audience | Medium. Shape deformation is the selling point |
| **Welding Simulator** (DM Soft, TBA) / **METALWORKING** | First-person joining and cutting | — | Few or no public reviews. **No credible welding game exists** | Unknown. A gap in the market |
| **Lathe Safety Simulator (VR)** | Machining safety training | "Mostly Positive" (32) | Niche | Machining only |
| Industrial VR trainers (Lincoln VRTEX, Miller AugmentedArc) *(expert knowledge)* | Score bead travel speed, work angle, CTWD (contact-tip-to-work distance) and arc length against tolerance bands | Real training value | $30k+ hardware, not games | **High. Copy their scoring rubric** |

### 1.2 Adjacent sims that set the bar for satisfaction

| Game | Lesson for us |
|---|---|
| **PowerWash Simulator** (FuturLab, 17M+ players by Mar 2025) | The design director credits *instant visual feedback*: dirt comes off and reveals a clean surface. The word players used most was "satisfying", which was the aim. Each part that hits 100% gets a **white flash and a "Ding!"** as a micro-payoff. Design centred on just three variables (pressure, range, coverage) and "everything else out of the way". GameSpot found it "tedious and repetitive at times" in long sessions. **Take: few variables, a visible progress percentage, and a ding for each finished section.** |
| **Hardspace: Shipbreaker** | PC Gamer 91: "turning spaceships into scrap has never been more satisfying". The physics system is praised everywhere. Complaints: mechanics left unexplained, boring upgrades, repetition. **Take: cutting into meaningful pieces with real physics responses. Upgrades must change *feel*, not just stats.** |
| **Teardown** *(expert knowledge)* | Voxel destruction where any surface can break. Emergent fun. **Take: let metal break, bend and fracture freely in sandbox play.** |
| **Car Mechanic Simulator** *(expert knowledge)* | Disassemble, repair, reassemble, with an "inspection to restored" glow-up. Complaints: bolt-unscrewing tedium. **Take: show the before/after. Never repeat a 1-second action 40 times without a batch option.** |
| **Kingdom Come: Deliverance 2** smithing | Heat in the forge, pull it out to inspect the colour, hammer, flip, reheat. Readable and diegetic. Forum threads ask to *automate* it because it is "slow and tedious". **Take: give a skip/auto-forge option once an item is mastered, and keep the quality payoff.** |
| **Hydroneer** | Physical items with no inventory give "real accomplishment", but there is a "tug-of-war between the physics and limited controls" and few tutorials. **Take: physics for the payoff, *never* for basic handling. Snap tongs to the work.** |
| **Satisfactory / Foundry / Create mod / Tinkers' Construct** *(expert knowledge)* | Tinkers': a tool is built from parts whose *material* changes its stats and look, and a smeltery shows molten fluids with colours. Satisfactory: watch the factory grow. **Take: materials should visibly and mechanically differ. A late-game automation layer is optional.** |
| **Valheim forge** *(expert knowledge)* | The forge upgrades by placing physical add-ons (anvil, bellows, cooler). **Take: shop upgrades are physical objects you can see.** |
| **House Flipper / Gas Station Sim** *(expert knowledge)* | Before/after glow-up. Buying tools unlocks new verbs. |
| **Moonlighter / Potion Craft / Unpacking** *(expert knowledge)* | Potion Craft's grinding and stirring are tactile and analog with a map-like goal. Unpacking gets satisfaction from small physical placement with sound. Moonlighter shows customer reactions to price. **Take: customer reaction animations, and analog tactile inputs rather than QTE prompts.** |
| **Mini Motorways** *(expert knowledge)* | Minimal clean UI, calm pacing. **Take: a calm, readable HUD.** |
| **Forged in Fire (TV)** *(expert knowledge)* | Judges' tests (keenness, strength, chop) are a dramatic reveal. **Take: an end-of-contract "Proof Test" moment such as chopping, a bend test or a ring test.** |

### 1.3 Market gaps (the opportunity)

1. **No game models metal as a material.** Every blacksmith sim treats metal as a generic glowing bar. Nobody differentiates copper (soft, cold-workable, needs annealing), aluminum (no colour change before melting, a real hazard), titanium (blue/purple oxide colours, sparks white) or tungsten (brittle, needs extreme heat).
2. **No credible welding game.** Welding videos are a huge "oddly satisfying" genre (stacked-dime TIG beads), and no game captures them.
3. **The common complaints are about meta-systems** (staff AI, micromanagement, grind) **and physics handling**, never about "too much juice". A craft-first, juice-heavy, management-light game fits the opening.
4. **The browser has nothing comparable.** A no-install, high-fidelity WebGL forge is novel by itself and shareable as a link.

---

## 2. What makes "oddly satisfying" work

### 2.1 Research basis

- **No direct studies exist** on #oddlysatisfying videos (Live Science). The leading hypotheses are a "just right" feeling (Discover Magazine, linked to completion urges) and a human preference for **symmetry, patterns and repetition** (Wikipedia summary). Treat these as plausible hypotheses, not settled findings.
- **Flow** (Csikszentmihalyi, 1990) *(expert knowledge)*: needs clear goals, immediate feedback, and challenge balanced against skill. That fits the tolerance windows that tighten with mastery described below.
- **Juice** (Jonasson & Purho, "Juice It or Lose It", 2012): they took a dull block-breaker and made it feel incredible with **no new mechanics**, only particles, squash and stretch, tweening, sound and screen shake. **Vlambeer, "The Art of Screenshake" (Nijman, 2013)**: screen shake, hit-stop and slow-motion for emphasis, **permanence** (shells and debris stay in the world), and big impacts.
- **PowerWash data point:** satisfaction comes from *revealing* a hidden clean state, with a progress percentage and a payoff on completion.
- **ASMR / sensory** *(expert knowledge)*: crisp, close-mic sounds such as sizzle, ring and crackle. Visual material transitions like colour gradients and smooth reflective surfaces.

### 2.2 The seven satisfaction levers, mapped to metalworking

| Lever | What it is | Forging | Welding | Casting | Grinding / cutting | Quench / temper | Polish | Breaking |
|---|---|---|---|---|---|---|---|---|
| **Transformation** | Before becomes after, visibly | Bar becomes blade, with real mesh deformation | Two plates become one | Liquid becomes solid object | Rough becomes true edge | Grey becomes rainbow oxide | Dull becomes mirror | Whole becomes clean fracture face |
| **Order from chaos** | Irregular becomes regular | Hammer marks smooth into a profile that matches the ghost | Evenly stacked ripples ("stack of dimes") | A clean pour with no splash | A straight bevel line | Even straw/blue band along the spine | Scratch pattern disappears grit by grit | Clean crystalline grain on the fracture face |
| **Completion** | 100% meters and dings | Shape match % hits 100 | Seam fully covered | Mould full, then the overflow "glug" | Bevel completes end to end | Temper colour hits the target band | Reflection sharpens fully | Test passed |
| **Sensory feedback** | Sound, light, particles, haptics | Ring of the anvil, scale flakes, sparks | Arc crackle (the "frying bacon" sound means good settings) | Glow, steam, sizzle | Spark fountains | **Quench hiss plus a steam plume** | Rising "squeak" pitch | Crack, ping, debris |
| **Precision** | Hit the window | Hit at the right temperature and spot | Hold the angle and speed bands | Pour rate | Hold a consistent angle | Pull at the exact colour | Even pressure | Score the line before snapping |
| **Mastery** | Visible skill growth | Fewer heats per piece | Bead consistency score | Zero defects | — | — | — | — |
| **Permanence** (Vlambeer) | The world remembers | Scale on the floor, finished pieces on display racks | Slag chips stay | Sprue offcuts | Spark scorch on the floor | Quench tank stays cloudy | — | Fragments stay |

### 2.3 Juice checklist (applies to every verb)

- **Hit-stop** of 40–70 ms on a perfect hammer strike, 0 on normal hits.
- **Screen shake:** a trauma-based model (shake = trauma²) with small amplitude. Perfect hits get extra trauma, plus a radial chromatic pulse.
- **Squash:** the workpiece mesh visibly deforms at the impact point, and the deformation is permanent.
- **Particles:** scale flakes (dark, tumbling), sparks (additive, motion-stretched, bouncing), embers and steam.
- **Light:** each strike flashes a point light briefly. Hot metal is an emissive blackbody source that lights the scene.
- **Sound:** 4–8 sample variations per action with pitch randomised ±5%. Pitch follows temperature (hot steel gives a dull thud, cold gives a bright ring, which is real physics and a useful cue).
- **Haptics:** gamepad rumble and `navigator.vibrate` on mobile.
- **Number popups:** use them sparingly. Prefer diegetic cues, such as metal colour, over floating numbers.
- **Completion ding:** a PowerWash-style white flash plus a chime when each stage completes.

---

## 3. Game design proposal

### 3.1 Name ideas

1. **FORGEWORKS** *(recommended)*. Matches the repo folder, is easy to say, covers all metalworking rather than only blacksmithing, and is trademark-friendly as a compound.
2. Heat & Hammer
3. Anvil & Arc
4. Temper
5. Molten
6. Strike Temperature
7. Cherry Red (the classic forging-heat colour)
8. Spark & Steel
9. Hot Work
10. The Ironmonger

**Recommendation: FORGEWORKS**, tagline *"Every metal. Every craft. Every spark."*

### 3.2 Design pillars

1. **Metal is a material, not a sprite.** Each metal has a real melting point, forging window, colour behaviour, hardness, work-hardening and spark signature. Players learn real metallurgy by feel.
2. **Every action is juicy.** Each input produces sound, light, particles and a permanent change. No action is silent.
3. **Readable mastery.** Clear goals (ghost silhouette), immediate grades, tolerance windows that tighten as skill grows. Flow, not frustration.
4. **Craft first, manage lightly.** A shop exists to frame the craft, so there are no staff AI or logistics spreadsheets. This avoids Blacksmith Master's late-game slump.
5. **Show it off.** Photo mode, a display wall, and a final Proof Test reveal for every finished piece.

### 3.3 Core loop

```
ORDER (contract card) -> CHOOSE METAL (stock rack; tradeoffs) -> HEAT (forge/furnace/torch)
 -> SHAPE (hammer | cast | weld | cut | grind | machine) -> TREAT (normalize/quench/temper/anneal)
 -> FINISH (grind, polish, etch, patina) -> PROOF TEST (chop/bend/ring/load) -> DELIVER (grade S-D)
 -> EARN (coins + reputation + XP for that craft) -> UPGRADE (tools, metals, shop) -> loop
```

**Session structure:** a contract takes 3–8 minutes, and a "day" has 3–4 contracts plus free time (about 25 minutes). Each day ends with a summary: earnings, a best-hit reel replay, and new unlocks. Each contract has save points between stages, so it works on mobile.

### 3.4 Skill minigames and scoring rubrics

Each stage scores 0–100, and the contract grade is a weighted mean. **S ≥ 95, A ≥ 85, B ≥ 70, C ≥ 50, D < 50.** "Perfect" thresholds below are the default (Journeyman) tolerances. Apprentice difficulty widens them ×1.5 and Master tightens them ×0.7.

**A. Heating (forge/furnace)**
- Input: hold a button to pump the bellows, and place or turn the piece in the coals.
- Read: the metal colour (blackbody), plus an optional pyrometer HUD.
- Rubric: time spent in the metal's **forging window** while working (steel 900–1200 °C). Over-temperature above 1250 °C causes **burning/sparkling** (permanent −quality and visible sparklers). Under-temperature below 800 °C makes hammer hits risk **cold shuts and cracks**.
- Perfect: pulled within ±25 °C of target with no overheat events.

**B. Hammering (forge shaping)**
- Input: aim at a point on the workpiece (mouse/touch) and click. Hold to charge strike force, using a hammer-swing timing ring (a shrinking circle). Rotate or flip the piece with Q/E. Choose the anvil region: face (flatten), horn (bend), edge (shoulder), plus hardy/fuller tools.
- Deformation: the strike displaces vertices with a volume-conserving spread (see the simulation docs).
- Rubric: **shape match** = IoU (intersection over union) of the cross-section and silhouette against the ghost target (60%). **Strike efficiency** = number of strikes relative to par (15%). **Heat discipline** = the share of strikes made inside the forging window (15%). **Surface** = absence of cold-shut cracks and deep hammer marks (10%).
- Perfect strike: the timing ring is within ±60 ms of the beat, the aim is within 8 mm of the suggested spot, and the temperature is inside the window. Feedback: hit-stop, a gold spark burst and an anvil "ping".

**C. Welding (MIG/TIG/stick, forge welding)**
- Input: drag the torch along the seam. The mouse wheel or a trigger controls wire feed or amperage. Tilt with modifiers or the right stick.
- Read: **puddle size** (the main real-world cue), arc sound (a steady "bacon sizzle" means good, popping means a bad setting), and the bead forming behind the torch.
- Rubric (modelled on VRTEX-style trainers): **travel speed** within ±15% of target, **work angle** ±10°, **travel angle** 10–20° push/drag, **CTWD/arc length** within band, **coverage** = 100% of the seam, **consistency** = low variance in bead width. Defects come from where the player goes wrong: undercut (too hot/fast), cold lap (too cold), porosity (too long an arc), burn-through (too slow on thin metal).
- Perfect: an evenly rippled "stack of dimes" with width standard deviation below 8%.
- Payoff: chip the slag off (stick) or wire-brush to **reveal** the bead, PowerWash-style, then run a **bend test** that splits the coupon open to show fusion.

**D. Casting (sand/lost-wax/ingot)**
- Steps: (1) pack sand around the pattern by tamping, a short rhythm game; (2) melt in the crucible; (3) skim dross with a click-drag; (4) **pour** by tilting the crucible with the mouse Y axis or trigger.
- Rubric: **pour temperature** (bronze ~1100–1150 °C), **pour rate**, kept steady so it neither splashes nor freezes early. Defects: misrun/incomplete fill (too slow/cold) and spatter/inclusions (too fast/turbulent). **Fill completeness** shows as a live % meter.
- Perfect: no misrun, the sprue tops off within 0.5 s, and no spill.
- Payoff: **break the mould**. Sand crumbles away to reveal the casting, the best "reveal" moment in the game. For bells, finish with a **ring test** whose tone is pitch-checked against the target note.

**E. Grinding / cutting (angle grinder, belt grinder, plasma/oxy torch, hacksaw)**
- Input: hold the tool against the work, keep the angle on a guide line, and control pressure.
- Rubric: **bevel straightness** (deviation from the scribe line), **consistent angle** (±2° for a knife bevel), **no overheating** (on hardened steel, blue edges mean lost temper and a penalty).
- Spark colour and shape **identify the metal** (real spark testing). A later-game "spark ID" side challenge reuses this.

**F. Quench and temper**
- Quench: choose oil, water or brine, then plunge with a timing and angle check. Rubric: quench from the right temperature (critical-temperature cue: steel loses magnetism, so let the player test with a magnet, as real smiths do). A straight plunge avoids warping. A water quench on high-carbon steel risks a **crack event** (dramatic but fair, and warned about).
- Temper: heat the spine and watch **oxide colours** creep (pale straw 200 °C to straw, brown, purple, blue at 300 °C+). Stop when the target colour reaches the target zone. Perfect: within one colour band at the edge and the spine.
- Payoff: hiss, steam plume, a bubble boil-up, then the rainbow creep.

**G. Polishing / finishing**
- Input: scrub over the surface. Grit progression 120 → 400 → 1000 → buff.
- Rubric: each grit must remove the previous grit's scratches (a coverage %, shown by scratch direction changing 90° per grit, which is a real technique). Final **reflectivity** score.
- Payoff: the reflection environment map sharpens in real time, a mirror reveal. Optional **acid etch** for damascus reveals the pattern, the best reveal in the game alongside the mould break.

**H. Machining (lathe/mill, later tier)**
- Input: crank the X/Z handwheels with the mouse wheel or sticks. Chips curl off.
- Rubric: final dimension tolerance (±0.05 mm for perfect), surface finish (feed rate), and not crashing the tool. Long unbroken spiral chips work as a satisfaction bonus.

**I. Breaking / proof tests**
- Chop test (rope, bamboo), bend test (90° in the vise, then pass or crack), brass ring test, impact test.
- Fracture uses a real per-metal model (ductile cup-cone versus brittle crystalline), with slow-mo, debris and permanent pieces. Failing is spectacular rather than punishing: a failed test refunds 30% of materials.

### 3.5 Metal tiers and progression

| Tier | Metals | New verbs/tools unlocked | Teaching point |
|---|---|---|---|
| 0 Apprentice | **Lead, tin, pewter** | Ladle casting, simple moulds | Low melting point (lead 327 °C, tin 232 °C) makes casting safe to learn |
| 1 Coppersmith | **Copper, brass, bronze** | Annealing, cold-forging, sand casting, raising (bowls) | Copper work-hardens: anneal, then quench and it softens. Bronze for casting |
| 2 Blacksmith | **Wrought iron, mild steel** | Coal forge, anvil tools, forge welding, stick welding | Forging window, colour-to-temperature reading |
| 3 Bladesmith | **High-carbon steel (1084, 1095, O1), cast iron** | Quench and temper, grinding, MIG | Hardening and tempering, brittle cast iron |
| 4 Fabricator | **Stainless, aluminum** | TIG, plasma cutting, lathe | Aluminum gives no colour warning before it melts. Stainless keeps heat |
| 5 Master | **Titanium, gold, silver, tool steel** | Anodizing/heat-colouring Ti, jewelry, mill | Ti's white sparks and oxide colours. Precious-metal economy |
| 6 Legend | **Damascus (pattern-welded), meteoric iron, tungsten, wootz** | Billet stacking and twisting, acid etch, induction furnace | Layer counts, pattern manipulation, tungsten's extreme melting point (3422 °C) and brittleness |

Unlocks are gated by **reputation per craft** (Forging, Welding, Casting, Finishing). That lets players specialise without grinding everything.

### 3.6 Economy (starting numbers for tuning)

- Starting coins: **150**. Day rent/upkeep: **20** (light pressure, no fail state. Debt pauses upgrades but never ends the game).
- Contract payout = base × grade multiplier (**S 2.0, A 1.5, B 1.0, C 0.6, D 0.3**) + tip (customer mood, 0–25%).
- Material cost per kg: lead 2, tin 8, copper 9, brass 7, bronze 11, mild steel 3, 1084 steel 6, stainless 10, aluminum 5, titanium 40, silver 300, gold 6000 (scaled for gameplay; gold contracts supply the gold from the customer, and you pay for losses).
- Base payouts by tier: T0 30–60, T1 60–140, T2 120–250, T3 250–600, T4 400–900, T5 800–3000, T6 2000–10000.
- Tool upgrades cost 100–5000, e.g. a better hammer (+10% deformation per strike), bellows (faster heat), pyrometer (HUD unlock), belt grinder (faster and straighter bevels), TIG rig, induction furnace.
- Target pacing: tier 2 at about 45 minutes, tier 3 at about 2 hours, tier 6 at about 10–12 hours. A full playthrough of all contracts takes about 15 hours, with Free Forge giving endless play after that.

### 3.7 Modes

- **Contract mode (career):** the 20+ contracts below plus procedurally varied repeat orders (different dimensions, metals, customers).
- **Free Forge (sandbox):** all metals and tools, no costs, sliders for heat and time scale, a "break it" playground (vise, press, shooting-range targets), saved creations.
- **Daily Challenge:** one seeded contract with a global leaderboard (local storage first, online later).
- **Photo mode:** free camera, depth of field, exposure, time-of-day lighting, a glow intensity slider, frames and an "Etch your maker's mark" stamp. One-click PNG export plus a short **GIF/WebM replay** of the best strike via `MediaRecorder`, built for social sharing ("Ding" moments).
- **Display wall:** every S-grade item is hung in the shop as permanent proof of mastery.

### 3.8 Contract list (~20)

| # | Contract | Metal | Activities | Tier |
|---|---|---|---|---|
| 1 | Fishing sinkers | Lead | Melt, ladle-cast, trim | 0 |
| 2 | Pewter tankard medallion | Pewter | Cast, polish | 0 |
| 3 | Copper bracelet | Copper | Anneal, cold-forge, stamp, polish | 1 |
| 4 | Hammered copper bowl | Copper | Raising (hammer), anneal cycles, patina | 1 |
| 5 | Bronze bell — cast | Bronze | Sand mould, melt, pour, break mould, **ring test (pitch)** | 1 |
| 6 | Brass door knocker | Brass | Cast, file, polish | 1 |
| 7 | S-hook and wall hook | Mild steel | Heat, taper, scroll on the horn | 2 |
| 8 | **Horseshoe** | Mild steel | Heat, flatten, bend on the horn, punch nail holes | 2 |
| 9 | Fire poker with a twist | Mild steel | Taper, twist in the vise, scroll | 2 |
| 10 | Forge-welded chain link | Wrought iron | Bend, flux, forge weld | 2 |
| 11 | **Cold chisel** | 1084 steel | Forge the taper, grind, **quench, temper (straw tip / blue body)** | 3 |
| 12 | **Chef's knife** | 1095 steel | Forge the profile, bevel grind, quench, temper, polish, **chop test** | 3 |
| 13 | Cast iron skillet | Cast iron | Pour, break mould, season | 3 |
| 14 | **Weld a T-joint** | Mild steel plate | Fit-up, tack, MIG fillet, **bend test** | 3 |
| 15 | Stainless railing butt-weld | Stainless | TIG, walk the cup, cleanup | 4 |
| 16 | Aluminum boat cleat | Aluminum | Cast **or** TIG with AC, file | 4 |
| 17 | Machined brass bushing | Brass | Lathe turning to ±0.05 mm | 4 |
| 18 | **Titanium ring** | Titanium | Lathe, polish, **heat-colour anodize** | 5 |
| 19 | Silver pendant (lost-wax) | Silver | Wax carve, invest, burn out, centrifugal cast, polish | 5 |
| 20 | **Damascus billet** | 1084 + 15N20 | Stack, forge weld, draw, cut, restack (×N), twist, **acid etch reveal** | 6 |
| 21 | Meteorite pendant | Meteoric iron | Cut, etch (Widmanstätten reveal) | 6 |
| 22 | Tungsten tool bit | Tungsten | Induction heat, grind (brittle, no hammering) | 6 |
| 23 | Final commission: Damascus sword | Damascus | Everything, with judges' **Proof Test** | 6 |

### 3.9 Accessibility

- **Temperature readout options:** (a) diegetic colour only, (b) a colour plus **numeric °C/°F tag**, (c) a **colourblind mode** that adds a patterned ring around hot zones and a text label ("Forging heat ✓"), (d) an audio cue whose tone rises with heat.
- **Text for every colour-coded cue,** temper colours included: the label reads "Straw / Bronze / Purple / Blue".
- **One-handed controls:** every action works with the mouse alone (left click strikes, wheel rotates the piece, right-drag moves it, middle button toggles tools) or with one thumb on touch.
- **Timing assist:** widen the windows (×1.5 or ×2), auto-aim to the suggested spot, and an "auto-pump bellows" toggle. Hold-to-act replaces rapid tapping everywhere (no mashing).
- **Photosensitivity:** a toggle that caps the arc and spark flash brightness, plus a screen-shake intensity slider (0–150%) and a hit-stop toggle.
- **Subtitles for sound cues** ("[arc crackling steadily]"), and a toggle for whether rumble replaces audio.
- **Pause anywhere.** Heat freezes when paused.

### 3.10 Controls

| Action | Mouse + keyboard | Touch | Gamepad |
|---|---|---|---|
| Aim tool / strike point | Mouse | Finger position | Left stick |
| Strike / weld / pour / grind | Left click (hold = charge or continuous) | Tap (hold = continuous) | RT (analog = force, pour rate) |
| Rotate workpiece | Q/E or wheel | Two-finger twist | LB/RB |
| Flip workpiece | F | Double-tap the piece | Y |
| Move piece (forge/anvil/quench) | Right drag or 1/2/3 hotkeys | Drag | X then the D-pad |
| Bellows / amperage / wire feed | Space (hold), wheel + Shift | On-screen slider | LT (analog) |
| Torch angle | Alt + mouse | Two-finger tilt | Right stick |
| Tool select | Tab radial | Tool tray | Hold B for a radial |
| Inspect / camera | Middle drag | Pinch / three-finger | Click R3 |
| Photo mode | P | Camera icon | View/Select |

Gamepad and touch use `navigator.vibrate` and `gamepad.vibrationActuator` for impacts.

---

## 4. UI/UX

### 4.1 Temperature: diegetic first, HUD as an upgrade

- **Diegetic default:** blackbody colour on the metal (computed from the per-vertex temperature field), glow lights the room, and a dim forge lighting mode makes colour easier to read. This is the real skill and it is satisfying to learn.
- **Pyrometer (a bought upgrade, one of the first):** a laser-dot reticle on the workpiece shows the temperature at that point, plus a small arc gauge with the **forging window band shaded green**, the overheat zone red and the cold zone blue. Because it is a tool you buy, the HUD fits the fiction.
- **Thermal camera view (late tier / accessibility):** a toggleable false-colour overlay for the whole piece.
- A tiny **window indicator** sits on the cursor: a green ring when the point under the cursor can be struck.

### 4.2 "Perfect hit" feedback stack

Normal hit: thud, a small spark burst, mesh deformation, small shake.
**Perfect hit:** all of the above plus a **50 ms hit-stop**, a gold spark ring, the anvil's clear "ping" (an octave up), a brief rim light, a **combo counter** ("PERFECT ×4") with musical pitch that rises with the combo (Jonasson/Purho tweening), and a soft chromatic pulse. Missing the window resets the combo with a dull "clunk" and no shame message.

### 4.3 Guidance ghost silhouette

- A translucent wireframe of the target shape overlays the workpiece (toggle with G).
- **Heatmap shading on the workpiece:** blue where there is too much material, orange where there is too little, faint green where it matches. This is the PowerWash "dirt map" for forging and tells the player exactly where to hit next.
- A **suggested strike marker** (a faint pulsing dot) for apprentices. It fades out as Forging reputation grows.
- A shape-match % meter fills toward 100, with a **ding and white flash on reaching thresholds of 80/90/95%**.

### 4.4 Quality grading

- Each stage shows a quick result card (two seconds, skippable) with a large letter grade, 2–3 rubric bars and one tip ("Strikes below 800 °C: 6, which risks cracks").
- The contract end screen shows S/A/B/C/D, payout breakdown, customer reaction, Proof Test replay and a "Hang on wall" button for S grades.
- Grades also appear **physically**: S items get a subtle sparkle and a maker's mark, and D items have visible flaws.

### 4.5 Tolerance windows (Journeyman defaults)

| Check | Perfect | Good | OK |
|---|---|---|---|
| Strike timing | ±60 ms | ±120 ms | ±200 ms |
| Strike aim | ≤8 mm | ≤20 mm | ≤40 mm |
| Forging temperature | inside the window ±25 °C | inside the window | within 75 °C |
| Weld travel speed | ±10% | ±20% | ±35% |
| Weld work angle | ±5° | ±10° | ±20° |
| Grind bevel angle | ±1° | ±2° | ±4° |
| Temper colour | exact band | ±1 band | ±2 bands |
| Pour rate | steady (σ < 10%) | σ < 20% | no misrun |
| Lathe dimension | ±0.05 mm | ±0.1 mm | ±0.25 mm |

---

## 5. Scope plan: the single-sprint browser vertical slice

**Goal:** the most "wow" per line of code. One HTML entry point with pure JS ES modules and Three.js (WebGL2; WebGPU renderer optional if the browser supports it).

### 5.1 Must-have (the slice)

1. **The smithy scene:** a dark workshop, a coal forge with an animated ember glow and flickering point light, an anvil, a quench bucket, tools on the wall. ACES tone mapping, **bloom**, HDR environment, and a soft vignette. Dark room plus a bright glowing metal is the single biggest wow multiplier.
2. **Steel bar forging (the hero mechanic):** a subdivided bar mesh with a per-vertex temperature field. Blackbody emissive shader. Heat transfers in the forge and cools in air. **Strike deformation** with volume preservation, plus a ghost target and heatmap guidance. Perfect-hit juice stack (hit-stop, sparks, shake, ping, combo).
3. **Quench and temper:** a dunk with a steam particle plume and hiss, then a temper colour creep along the blade.
4. **Grinding:** a belt grinder with a spark fountain (GPU particles, a thousand or more sparks) that bevels the edge.
5. **Polish reveal:** reflectivity rises with scrubbing, and the environment map sharpens.
6. **Three contracts:** Horseshoe (forge and bend), Cold Chisel (forge, quench, temper), Knife (all stages plus a chop test). Grade S–D, coins, one upgrade (pyrometer).
7. **Free Forge** with a metal selector covering **steel, copper, aluminum, titanium and gold**. Each has different colour behaviour, hardness and sounds, which proves the "every metal" pillar early.
8. **Procedural audio** via WebAudio: anvil rings (modal synthesis, inharmonic partials, pitch tied to temperature), noise-based hiss/sizzle, grinder whine plus noise. No asset dependency.
9. **Photo mode** (P key, free camera, PNG export).
10. Mouse, touch and gamepad input, plus settings for shake, flash and colourblind temperature labels.

### 5.2 Second wave (if time allows; ordered by wow per effort)

1. **Welding (MIG T-joint):** the puddle and bead decal with ripple normal map, arc light flicker plus bloom, crackle audio, slag/brush reveal. *Big differentiator, since no competitor does it well.*
2. **Casting a bronze bell:** a molten fluid shader (emissive with noise flow), pour stream, fill meter, **mould-break reveal**, ring test with a pitch-matched modal synth.
3. **Fracture / bend test** with pre-fractured Voronoi chunks, slow-mo, and debris that persists.
4. **Damascus:** a layered-pattern 3D texture driven by the twist and fold operations, with an acid etch reveal.

### 5.3 Defer

Shop management, customers with dialogue, machining, lost-wax, full tier economy, online leaderboards, VR (WebXR is a natural later port).

### 5.4 Slice success criteria ("prove it")

- 60 fps on a mid-tier laptop iGPU at 1080p with bloom, and a 30 fps floor on mobile with an adaptive quality tier.
- A first strike within **10 seconds** of page load (no menu wall: the bar is already glowing in the forge).
- A first "Perfect" within 60 seconds for a new player.
- One full knife contract in under 8 minutes, ending in a shareable photo.
- Every player action has at least 3 feedback channels (visual deformation or colour, particles or light, and audio).

---

## Sources

- [Blacksmith Master — Steam](https://store.steampowered.com/app/2292800/Blacksmith_Master/) · [PC Gamer EA impressions](https://www.pcgamer.com/games/survival-crafting/even-in-early-access-blacksmith-master-is-a-well-forged-ingot-of-cozy-management-and-metalwork) · [Vaporlens review summary](https://vaporlens.app/app/2292800/blacksmith_master) · [Game8 EA review](https://game8.co/articles/reviews/blacksmith-master-review-early-access)
- [My Little Blacksmith Shop — Steam](https://store.steampowered.com/app/980940) · [PC Gamer](https://www.pcgamer.com/au/my-little-blacksmith-shop-is-relaxing-and-overwhelming-at-the-same-time)
- [Medieval Crafter: Blacksmith review — Ladies Gamers](https://ladiesgamers.com/medieval-crafter-blacksmith-review/) · [Steam](https://store.steampowered.com/app/2331280)
- [Forge Industry / blacksmith sims on Steam](https://store.steampowered.com/app/2908490) · [Blacksmith Simulator](https://store.steampowered.com/app/1959120)
- [Master Bladesmith VR](https://store.steampowered.com/app/1194830) · [BlackForge VR](https://store.steampowered.com/app/2146140) · [VR Blacksmithing](https://store.steampowered.com/app/4602600)
- [Welding Simulator (DM Soft)](https://store.steampowered.com/app/3035150/Welding_Simulator/) · [METALWORKING](https://store.steampowered.com/app/1602260) · [Lathe Safety Simulator](https://store.steampowered.com/app/644660)
- [Kotaku — PowerWash devs on making cleaning fun](https://kotaku.com/powerwash-sim-devs-on-making-cleaning-fun-advanced-cro-1847319502) · [GameSpot review](https://gamespot.com/reviews/powerwash-simulator-review-filthy-rich/1900-6417923/) · [TechRaptor review](https://techraptor.net/gaming/reviews/powerwash-simulator-review) · [FuturLab — 17M players](https://www.futurlab.co.uk/news/thank-you-for-17-million-powerwash-simulator-players)
- [PC Gamer — Hardspace: Shipbreaker review](https://www.pcgamer.com/hardspace-shipbreaker-review) · [Gamewatcher](https://www.gamewatcher.com/hardspace-shipbreaker/review) · [Prima Games](https://primagames.com/gaming/hardspace-shipbreaker-review)
- [KCD2 blacksmithing — Destructoid](https://www.destructoid.com/kingdom-come-deliverance-2-blacksmithing-guide-and-tips/) · [Steam discussion on automation](https://steamcommunity.com/app/1771300/discussions/0/601895917151374123/?ctp=2)
- [Hydroneer — Thumb Culture PS5 review](https://www.thumbculture.co.uk/hydroneer-ps5-review) · [virus.hr](https://virus.hr/en/reviews/hydroneer) · [PC Gamer](https://pcgamer.com/i-cant-decide-if-having-no-inventory-system-in-this-crafting-game-is-brilliant-or-brutal)
- [Live Science — oddly satisfying](https://www.livescience.com/62091-oddlysatisfying-videos-satisfying.html) · [Discover Magazine](https://www.discovermagazine.com/why-are-oddly-satisfying-videos-sosatisfying-218) · [Wikipedia](https://en.wikipedia.org/wiki/Oddly_satisfying_videos)
- [GDC Vault — Juice It or Lose It](https://gdcvault.com/play/1016487/contactUs) · [Game feel — Wikipedia](https://www.wikipedia.org/wiki/Game_feel) · [arXiv 2011.09201 (juiciness research)](https://arxiv.org/pdf/2011.09201)
- *Expert knowledge (not web-verified this session):* Csikszentmihalyi, *Flow* (1990); Nijman "The Art of Screenshake" (INDIGO 2013); Teardown, Car Mechanic Simulator, Satisfactory, Foundry, Tinkers' Construct, Create mod, Valheim, House Flipper, Moonlighter, Potion Craft, Unpacking, Mini Motorways design notes; Lincoln VRTEX / Miller AugmentedArc welding trainer scoring; metallurgy values (melting points, temper colours, forging windows).
