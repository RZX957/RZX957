# Resume guide

Read this first when you come back to this project, whether you are a future agent or the owner.

## Current state (as of 2026-12-23)

- **Phase:** 1 complete (research and planning). Phase 2 (production) has **not started**.
- **Waiting for:** the user to say "Start" with the PC connected.
- **Built so far:** nothing in Blender. Only the folder structure and the planning files.

## What to read, in order

1. `docs/PROGRESS.md`: the newest entry is at the top. It names the next step.
2. `docs/PLAN.md`: the Start checklist, milestones, and first batch.
3. `docs/PROJECT_GUIDE.md`: standards, scale, budgets, the decisions log.
4. `docs/INVENTORY.md`: what is planned, in progress, finished, and tested. Status column is the source of truth.
5. `docs/NAMING.md`: naming and file rules.
6. `docs/LICENSES.md`: every external source and its license.
7. `docs/RESEARCH.md`: the reasoning and sources, only if a decision needs revisiting.

## What to do first on "Resume" (or "Start")

1. Read PROGRESS.md and INVENTORY.md.
2. Check the actual state of the files: `library/`, `source/`, `exports/glb/`, `scenes/`, `backups/`. Do not assume the files match the log.
3. Check the PC connection and Blender version. Record them in PROGRESS.md.
4. Find the last reliable checkpoint: the last item marked "tested" in INVENTORY.md with a matching export.
5. Continue from the next step in PROGRESS.md.

## Rules for any agent working here

- Back up any existing `.blend` or `.glb` into `backups/` before overwriting it.
- Do not overwrite or delete the user's files without checking first.
- One Blender job at a time unless the hardware check allows more.
- Update INVENTORY.md and PROGRESS.md after each batch or milestone.
- Record every external asset in LICENSES.md before using it.
- No painted shadows or baked lighting in base color textures.
- Commit to branch `claude/zen-dijkstra-c4lk7v` only. Do not open a pull request unless the user asks.

## If something is blocked

Write the blocker in PROGRESS.md under "Problems", then finish any independent work. Ask the user only for things you cannot resolve yourself: missing access, a needed permission, or a decision that could delete or overwrite the user's work.
