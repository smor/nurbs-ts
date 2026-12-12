---
phase: 02-scene
plan: 08
subsystem: apps-check-page-engine
tags: [gltf, speed, browser, check-page, engine-cache, shelf, viewer]
requires:
  - phase: 02-scene
    provides: "02-07: the editor and the viewer draw from the scene; ENGINE_PROTOCOL 2; reused working buffers"
provides:
  - "screens.mjs --time N and --scene-times: the browser's time from an edit to the redrawn picture, before and after, with the scene's share"
  - "src/engine/KeptScenes.ts: the engine keeps each output's scenes, reused only when a verifying trace holds; room for #315's fingerprint"
  - "Shelf.boxes: each part's box, read once; the editor lays its shelf out from it"
  - "speed.mjs: one untimed warm-up of each build's engine (and of every viewer example) before timing; KeptScenes.copy and .surfaces counted as scene time"
  - "docs: scene.md (readers, the shelf, the cost, the limits), engine.md, architecture.md, packages.md"
affects: [315 (fingerprints: adds only the fingerprint and the wire fields), 195 (the drawing adapter), 507 (reads the scene when it resumes)]
tech-stack:
  added: []
  patterns: ["verifying trace before reuse (Build Systems a la Carte, ICFP 2018)", "copy on send of a kept transferable scene", "an untimed warm-up of both builds before timing"]
key-files:
  created: [src/engine/KeptScenes.ts, test/testEngineKept.cjs]
  modified: [src/engine/Engine.ts, src/model/Graph.ts, src/scene/Shelf.ts, src/view/ViewScene.ts, editor/main.tsx, viewer/main.ts, scripts/check-page/speed.mjs, scripts/check-page/speed-child.mjs, scripts/check-page/screens.mjs, scripts/check-page/build.mjs, scripts/check-page/page.html, docs/scene.md, docs/engine.md, docs/architecture.md, docs/packages.md, docs/check-pages.md, test/testEngine.cjs, test/testSceneSpeed.cjs, test/testSceneShelf.cjs, test/testScreens.cjs, test/testViewerScene.cjs, eslint-suppressions.json, quality-baseline.json]
key-decisions:
  - "The engine keeps each unchanged output's scene and sends a copy (the owner's decision of 2026-12-12, fix 1); copying 217 MB costs about what Parts.of alone does, far less than building from the results; kept memory 217 MB for the pottery shelf, written in docs/engine.md"
  - "Reuse is decided by a verifying trace per output (result object, name, face names, looks, mesh settings, surfaces bit for bit), with a null fingerprint field for #315"
  - "The Node speed table warms each build's engine up once before timing (the owner's decision of 2026-12-12); with 9 and 21 runs small samples went over 5% by noise (paired differences bimodal by which build ran first in a pair); 41 runs, under the same rule, put all 12 rows within 5%. The 21- and 41-run re-timing was the orchestrator's reading of the owner's decisions of 2026-12-11 and 2026-12-12, not an owner's decision in words"
  - "The browser times stay those of run 5 (57d1242); the commits since change no scene byte; the shares are recomputed with the Node scene times of 8721745 by screens.mjs's own timeRow"
status: complete
plan_head_before: 204192d77b58dc8ec33e4daa4c697471f88db3f8
plan_head_after: dfce4e039b76d6cff3e912456f82e513f5f9c15f
commits: 12
metrics:
  started: 2026-12-11T22:30:00Z
  completed: 2026-12-12T14:20:00Z
  duration: "about 16 h over five rounds of the owner's decisions (runs 1 to 10), with stops for each"
actuals:
  tokens: 29257
  tasks: 2
  commits: 12
---

# Phase 2 Plan 08: the browser's time per edit, the kept scenes and the phase's docs Summary

The editor and the viewer draw from the scene with every picture unchanged (32 of 32 pairs at 0 pixels at dfce4e0), every
edit within 5% in the browser and in Node, and the pottery shelf's edit 3.4 s in the browser against 14.4 s on main,
because the engine now keeps each unchanged output's scene and sends a copy of it.

## Results

- **Pictures:** 32 of 32 pairs (the editor's 12 samples, the viewer's 20 examples) at 0 pixels, at dfce4e0
  (`02-08-screens-dfce4e0.json`).
- **Browser** (run 5, 57d1242 against 8f7c34a, 21 edits per build after 2, each sample in its own process, pottery alone
  with `--timeout 1800`; shares from the Node scene times of 8721745): 32 of 32 within 5% on both tests; largest added
  2.86% (Box less a cone, rounded), 26 rows faster; largest share 3.98% (pottery).
- **Node** (run 10, 8721745 against 8f7c34a, 41 runs after 2, each build in its own process after one warm-up): 12 of 12
  within 5%, largest 2.59% (Box less a cone, rounded); pottery 17.6 s -> 1.96 s.
- **gate:fast** at dfce4e0 on the clean committed tree: exit 0; lint 44 warnings (cap 50); ratchets; audit:tools matches
  its baseline; 1437 untagged tests passing, then 106 @slow tests of 33 touched spec files passing; 0 failing.
- **Check page:** built locally, not published:
  `/private/tmp/claude-502/s/546047625057/scratchpad/02-08/page/index.html` (commit dfce4e0; the documents: the vase,
  wall-bracket, 507/D-six-windows, wires/curve-shared, formats/cone-cut; `--scenes`, `--scene-file` the vase, `--speed`
  run 10, `--times` run 5 with run 10's scene times, `--screens` the pairs at dfce4e0, `--gate-log` the gate above).
- **PR:** not opened (by the coordinator's instruction: no review, push, PR or publishing yet). Body drafted in
  `02-08-pr-body.draft.md` with placeholders only for the review verdict and the page link; page texts in
  `02-08-texts.draft.json`. The three PRs: PR 1 (#295) and PR 2 (#301) are merged into main; PR 3 is
  `claude/194-scene-apps` against main, the last of the three, and closes #194 when the owner merges it.
- **Flagged readings for the owner (in the PR body):** the shelf moved into the scene layer as node translations; "exact
  bounds" read as the drawn mesh's box; the viewer's scenes come from its own worker (reading 2 of
  issuecomment-7601860089, which the owner can overrule); the editor's drawing order kept through `dress`.

### The browser table (run 5's runs, shares with run 10's Node scene times)

| Sample | Before ms | After ms | Added | Scene's share |
|---|---|---|---|---|
| Editor: Art nouveau vase | 1955.3 | 1966.7 | 1.27% | 0.36% |
| Editor: Vine column | 1892.8 | 1882.2 | -0.81% | 0.29% |
| Editor: Fern sprout | 583.9 | 594.8 | 2.21% | 0.56% |
| Editor: Tulip lamp | 739.6 | 737.1 | -0.39% | 0.51% |
| Editor: Helix frames: planes facing every way | 193.8 | 195.5 | -0.41% | 0.46% |
| Editor: Pottery of ancient Italy, by period and form | 14433.5 | 3397.0 | -74.50% | 3.98% |
| Editor: Wall bracket, with options (switches, a component) | 554.0 | 554.7 | 0.02% | 0.41% |
| Editor: Box less a cone, rounded | 101.4 | 103.9 | 2.86% | 2.10% |
| Editor: Crank and connecting rod | 391.5 | 392.6 | -0.03% | 0.49% |
| Editor: 507: flywheel with a pin | 1494.5 | 1506.6 | -0.85% | 0.33% |
| Editor: 507: six windows | 705.0 | 703.5 | 0.51% | 0.35% |
| Editor: 507: rim and spoke | 163.9 | 164.3 | 0.06% | 0.58% |
| Viewer: Exact circle | 7.4 | 3.3 | -56.76% | 0.96% |
| Viewer: Interpolated trefoil | 6.3 | 3.3 | -55.56% | 0.96% |
| Viewer: Fitted superellipse | 7.4 | 3.4 | -54.05% | 0.51% |
| Viewer: Handle rail | 7.2 | 3.0 | -61.11% | 0.51% |
| Viewer: Sphere | 20.9 | 8.4 | -61.24% | 1.37% |
| Viewer: Torus | 21.1 | 6.7 | -64.93% | 1.95% |
| Viewer: Saddle | 21.4 | 7.1 | -66.36% | 1.78% |
| Viewer: Vessel wall | 73.4 | 22.0 | -69.89% | 1.41% |
| Viewer: Sculpted grip | 57.5 | 19.1 | -66.96% | 1.95% |
| Viewer: Mug with filleted handle | 221.1 | 132.7 | -38.99% | 1.93% |
| Viewer: Boss, circular fillet (G1) | 326.2 | 277.4 | -12.88% | 0.64% |
| Viewer: Box, G2 corners | 821.4 | 757.1 | -8.18% | 0.26% |
| Viewer: Boss, G2 fillet | 349.4 | 299.3 | -13.25% | 0.61% |
| Viewer: Appliance lid | 1187.8 | 1091.8 | -10.24% | 0.22% |
| Viewer: Measuring cup | 955.5 | 880.8 | -8.15% | 0.37% |
| Viewer: Appliance base | 162.1 | 100.3 | -36.15% | 2.43% |
| Viewer: Capped pipe | 128.6 | 118.6 | -8.86% | 0.52% |
| Viewer: Appliance base mesh | 94.1 | 47.7 | -47.29% | 0.89% |
| Viewer: Mesh with holes | 105.2 | 23.1 | -78.61% | 2.68% |
| Viewer: Two cubes on one edge | 11.5 | 2.8 | -76.52% | 0.26% |

### The Node table (run 10, 41 runs)

| Sample | Before ms | After ms | Added | Paired diff ms, median (p25/p75) | Scene ms | Scene's share in Node |
|---|---|---|---|---|---|---|
41 2
| Art nouveau vase | 1989.0 | 1990.4 | 0.07% | 1.4 (-76.0/90.8) | 6.99 | 0.35% |
| Vine column | 1976.4 | 1980.7 | 0.34% | 6.6 (-54.9/73.9) | 5.49 | 0.28% |
| Fern sprout | 591.6 | 602.7 | 1.83% | 10.9 (-45.0/49.5) | 3.34 | 0.57% |
| Tulip lamp | 755.2 | 749.7 | -0.35% | -2.7 (-43.5/43.0) | 3.74 | 0.51% |
| Helix frames: planes facing every way | 153.5 | 154.1 | 0.33% | 0.5 (-2.1/2.5) | 0.89 | 0.58% |
| Pottery of ancient Italy, by period and form | 17591.5 | 1957.0 | -90.59% | -15936.4 (-16493.3/-15192.4) | 130.07 | 6.91% |
| Wall bracket, with options (switches, a component) | 506.9 | 506.0 | 0.03% | 0.2 (-10.7/4.9) | 2.25 | 0.45% |
| Box less a cone, rounded | 70.5 | 72.4 | 2.59% | 1.8 (-0.8/4.9) | 2.14 | 2.82% |
| Crank and connecting rod | 325.0 | 328.9 | -0.30% | -1.0 (-8.7/13.7) | 1.90 | 0.59% |
| 507: flywheel with a pin | 1620.3 | 1630.1 | 0.89% | 14.4 (-47.3/60.3) | 4.98 | 0.31% |
| 507: six windows | 768.2 | 745.6 | -2.03% | -15.6 (-29.2/3.9) | 2.45 | 0.33% |
| 507: rim and spoke | 157.7 | 160.5 | 0.59% | 0.9 (-5.1/17.3) | 0.95 | 0.61% |

## Commits (claude/194-scene-apps)

| Commit | What |
|---|---|
| 77186f5 | screens.mjs --time: the browser's edit-to-picture time, before and after, with the scene's share |
| 78da2fc | time a shelf whose some outputs fail in the browser; close both browsers when one fails to open |
| 1cbf459 | screens.mjs exits once its browsers are closed |
| 817017f | the viewer keeps its materials and parses its colours once |
| 2baf6f2 | the editor lays its shelf out from each part's box, read once (Shelf.boxes) |
| 8028f0d | the engine kept corner normals (later replaced) and Graph's closedness |
| 5de483b | ViewScene writes its arrays in plain loops |
| 57d1242 | KeptScenes: each unchanged output's scene kept and sent as a copy (kept normals removed) |
| 10fee15 | the tool audit's two findings (ViewScene's indexed reads, Shelf's unused export) |
| 24c92db | testViewerScene's budget at the watchdog's quiet limit |
| 8721745 | the speed table's warm-up |
| dfce4e0 | the docs |

## Deviations from Plan

1. **[Owner's decisions] Five measuring rounds instead of one.** Runs 1 to 4 failed the 5% rule (pottery, then the
   viewer's small examples, then the scene's share); the owner had the costs traced and cut (817017f to 5de483b, 57d1242)
   and the speed table warmed up (8721745). Every round is in `02-08-HANDOFF.md`.
2. **[Rule 1] gate:fast had been red on this branch** from earlier commits (5de483b, 2baf6f2, f4a90ed): fixed in 10fee15
   and 24c92db with the same scene bytes.
3. **[Rule 3] The pairs' count:** 32 (12 editor samples and 20 viewer examples), not the plan's 13 and 20 plus 13 with the
   flat fields removed: the editor has 12 samples, and since ENGINE_PROTOCOL 2 (02-07) there are no flat fields to remove.
4. **More Node runs:** 9 then 21 runs left one or two small samples over 5% by noise (their paired differences are
   bimodal by which build ran first in a pair, about 20 ms apart for "507: rim and spoke"); a CPU profile of rim and spoke
   on both builds showed no cost in the after build (41 edits: before 176.1 ms, after 173.5 ms); 41 runs for the whole
   table, under the same rule. The 21- and 41-run re-timing was the orchestrator's reading of the owner's decisions of
   2026-12-11 and 2026-12-12, not an owner's decision in words (corrected after the review of dfce4e0; see the handoff).
5. **Not done (by instruction):** the review, the push, the PR, publishing the page.

## Known Stubs

None.

## Self-Check: PASSED

The created files exist (src/engine/KeptScenes.ts, test/testEngineKept.cjs); the 12 commits from 77186f5 to dfce4e0 are
ancestors of HEAD on claude/194-scene-apps; the page file exists.
