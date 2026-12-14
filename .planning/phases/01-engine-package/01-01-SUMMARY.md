---
phase: 01-engine-package
plan: 01
subsystem: engine
tags: [engine, meshes, baseline, layers]
requires: []
provides:
  - "src/engine/Meshes.ts: Meshes (DISPLAY, ON_FACE, pack, analysis, view, stl, printStl), types CornerNormal and PackedMesh, named exports of nurbs-ts"
  - "test/fixtures/engine-meshes.json: the editor's mesh, volume, verdict, looks and STL digests for 32 fixture keys, recorded before the move"
  - "test/support/engineHash.cjs: FIXTURES, digest, fileDigest, before"
  - "ALLOWED.engine layer row in scripts/check-layers.mjs"
affects: [01-02, 01-03, 01-05]
tech-stack:
  added: []
  patterns: ["static class members that name the class, never this, so they work detached"]
key-files:
  created: [src/engine/Meshes.ts, test/support/engineHash.cjs, test/fixtures/engine-meshes.json]
  modified: [src/index.ts, scripts/check-layers.mjs, editor/meshes.ts]
key-decisions:
  - "PD-1: the engine is the layer folder src/engine, exported from src/index.ts; layer row core, eval, solid, model"
requirements-completed: [ENG-01, ENG-07]
status: complete
commits: 2
plan_head_before: 8dda6a0b20fdbb4714afc4b0119ce21b70171f4b
plan_head_after: dedcbd7
actuals:
  tokens: 14000
  tasks: 1
  commits: 2
---

# Phase 1 Plan 01: Meshes baseline and move Summary

The editor's mesh packing now lives in `src/engine/Meshes.ts` (exported as `Meshes`), and the editor's own mesh path, running that code from the built library, reproduces every byte recorded from the code before the move, STL files included.

## Commits (worktree /Users/mor/dev/nurbs-ts/.claude/worktrees/193-engine-package, branch claude/193-engine-package, not pushed, tracks nothing)

- `e03acf4` Record the editor's meshes and STL files for every fixture before the engine moves (#193): only test/support/engineHash.cjs and test/fixtures/engine-meshes.json.
- `dedcbd7` Move the editor's mesh packing into src/engine/Meshes.ts (#193): src/engine/Meshes.ts, src/index.ts, scripts/check-layers.mjs, editor/meshes.ts. Carries `Tested-Affected: pass, npm run check (854 passing, 0 pending) vs origin/main 8dda6a0` and `Tested-Tree: 82c67f53a36490e351ac2b037eb3a8e61de136eb` (equals `git rev-parse HEAD^{tree}`). Both commits carry Co-Authored-By and Claude-Session. The sha `dedcbd7` is the one after the Tested amend (the move commit was `5227512` before it).

Plan 02 names `e03acf4` as the baseline's sha in test/support/engineHash.cjs.

## Results

- Baseline: 32 keys, 29 with an STL digest; the 3 errors are the formats/crank-pair outputs (flywheel-1, flywheel-2, rod-2), which need a component resolver the editor does not give. Two runs and the post-move run give identical bytes.
- `node test/support/engineHash.cjs` takes about 40 to 42 s (wall clock).
- Move proven: `node test/support/engineHash.cjs | cmp - test/fixtures/engine-meshes.json` exits 0 on the move commit.
- `npm run check` on the clean committed tree: exit 0, 854 passing, 0 pending (no pending line), lint 50 warnings (cap 50, unchanged), layering passes with the engine row.
- Editor tests (Controls, History, Meshes, Storage): 23 passing, 0 failing, no existing test file edited.
- `npx tsc -p editor/tsconfig.json`, `npm run typecheck`, `npm run layers`, `npm run lint`: pass.
- `git diff --name-only --diff-filter=MDR origin/main...HEAD -- test` prints nothing; package.json, package-lock.json, .githooks, .github, tsconfig.json, eslint.config.js, .mocharc.cjs untouched; no `three`, `react` or `@xyflow` import in src.

## Deviations from Plan

- Step 0 was run from the milestone worktree instead of the main checkout (as the dispatch said); `git worktree add --no-track` is the same command. No effect.
- Meshes.ts: the plan's `analysis`/`view` signatures were given explicit return types (`PackedMesh`, `PackedMesh & { deviation }` or null); behaviour is unchanged. The private `normalAt` helper stays a module-level function in Meshes.ts, not a class member, so no `this` is involved.
- Everything else as written. No auth gates, no stubs, no threat flags.

## Deferred Issues

None.

## Self-Check: PASSED

Created files exist (src/engine/Meshes.ts, test/support/engineHash.cjs, test/fixtures/engine-meshes.json); commits e03acf4 and dedcbd7 are on claude/193-engine-package.
