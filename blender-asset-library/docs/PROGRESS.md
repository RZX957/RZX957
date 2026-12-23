# Progress log

Newest entries at the top. Each entry: date, what changed, problems, next step.

---

## 2026-12-23 — Phase 1: research and planning (M0)

**Status:** complete. Waiting for the user to say "Start" with the PC connected.

**What changed**
- Created project folder structure in `blender-asset-library/`.
- Wrote research summary with sources (`docs/RESEARCH.md`).
- Wrote project guide with visual direction, technical standards, and decisions log (`docs/PROJECT_GUIDE.md`).
- Wrote prioritized inventory with status for about 160 items, including missing items beyond the brief (`docs/INVENTORY.md`).
- Wrote milestones, Start checklist, and first batch (`docs/PLAN.md`).
- Wrote naming rules (`docs/NAMING.md`) and license policy (`docs/LICENSES.md`).
- Wrote resume guide (`README_RESUME.md`).

**Findings and problems**
- No Blender installed in this container. Nothing has been built or tested.
- The PC is not connected. Hardware (GPU, RAM, disk) is unknown; defaults are set in PLAN.md.
- Some sources were checked only from search snippets. Items marked "verify" in RESEARCH.md still need checking at Start. These include the Blender 5.x default view transform, the Sky Texture sun control in 5.x, and the normal-map convention used by each source.
- Megascans was excluded by default; its current license was not checked.
- Fujifilm film-simulation looks are used as artistic reference only.

**Next step (on "Start")**
1. Confirm the PC is connected.
2. Run the Start checklist in PLAN.md (hardware inspection, Blender bridge check, folder check).
3. Begin M1: template scene, asset library registration, catalog file.

---

## Template for future entries

```
## YYYY-MM-DD — <milestone or batch name>

**Status:** <done / partial / blocked>

**What changed**
- ...

**Tests run**
- Scale check: ...
- Material check: ...
- Export re-import: ...

**Problems**
- ...

**Next step**
- ...
```
