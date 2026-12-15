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
  - "speed.mjs and screens.mjs: 21 pairs of fresh processes, --predictable-gc-schedule, a 50 ms pause, a settling edit before each timed edit (Node), the Thue-Morse order (browser), and a self-test (A/A, both orders within 3%) before any verdict"
  - "Scenes.part computes into working arrays kept between parts"
  - "docs/check-pages.md: How speed is measured (method, the four effects, what was ruled out, the browser's run order, limits)"
  - "docs: scene.md (readers, the shelf, the cost, the limits), engine.md, architecture.md, packages.md"
affects: [315 (fingerprints: adds only the fingerprint and the wire fields), 195 (the drawing adapter), 507 (reads the scene when it resumes)]
tech-stack:
  added: []
  patterns: ["verifying trace before reuse (Build Systems a la Carte, ICFP 2018)", "copy on send of a kept transferable scene", "an untimed warm-up of both builds before timing", "A/A self-test before any speed verdict", "pairs of fresh processes per sample (Kalibera and Jones, ISMM 2013)", "Thue-Morse run order in the browser"]
key-files:
  created: [src/engine/KeptScenes.ts, test/testEngineKept.cjs]
  modified: [src/engine/Engine.ts, src/model/Graph.ts, src/scene/Shelf.ts, src/view/ViewScene.ts, editor/main.tsx, viewer/main.ts, scripts/check-page/speed.mjs, scripts/check-page/speed-child.mjs, scripts/check-page/screens.mjs, scripts/check-page/build.mjs, scripts/check-page/page.html, docs/scene.md, docs/engine.md, docs/architecture.md, docs/packages.md, docs/check-pages.md, test/testEngine.cjs, test/testSceneSpeed.cjs, test/testSceneShelf.cjs, test/testScreens.cjs, test/testViewerScene.cjs, eslint-suppressions.json, quality-baseline.json]
key-decisions:
  - "The engine keeps each unchanged output's scene and sends a copy (the owner's decision of 2026-12-12, fix 1); copying 217 MB costs about what Parts.of alone does, far less than building from the results; kept memory 217 MB for the pottery shelf, written in docs/engine.md"
  - "Reuse is decided by a verifying trace per output (result object, name, face names, looks, mesh settings, surfaces bit for bit), with a null fingerprint field for #315"
  - "The Node speed table warms each build's engine up once before timing (the owner's decision of 2026-12-12); with 9 and 21 runs small samples went over 5% by noise (paired differences bimodal by which build ran first in a pair); 41 runs, under the same rule, put all 12 rows within 5%. The 21- and 41-run re-timing was the orchestrator's reading of the owner's decisions of 2026-12-11 and 2026-12-12, not an owner's decision in words"
  - "Superseded (2026-12-13): the run-5 and run-10 tables were read with the old estimator and order; the final tables are run 15 (Node, 1c5e0f5) and run 17 (browser, d0fdf1d)"
  - "The speed tools: 21 pairs of fresh processes, --predictable-gc-schedule (in place of the brief's --single-threaded-gc, recorded on #194), a 50 ms pause, a settling edit before each timed edit in Node, the Thue-Morse order in the browser (the owner's decision 2026-12-13, issuecomment-7670186422), and a self-test before any verdict"
status: complete
plan_head_before: 204192d77b58dc8ec33e4daa4c697471f88db3f8
plan_head_after: d0fdf1db247a9037d8a3d084ef81a71286a59435
commits: 28
metrics:
  started: 2026-12-11T22:30:00Z
  completed: 2026-12-13T11:35:00Z
  duration: "about 37 h over eight rounds of the owner's decisions (runs 1 to 17), with stops for each"
actuals:
  tokens: 29257
  tasks: 2
  commits: 28
---

# Phase 2 Plan 08: the browser's time per edit, the kept scenes, the speed tools without an order effect, and the phase's docs Summary

The editor and the viewer draw from the scene with every picture unchanged (32 of 32 pairs at 0 pixels), every edit
within 5% in the browser and in Node, each table behind a self-test that timed the new build against itself, and the
pottery shelf's edit 3.5 s in the browser against 15.3 s on main.

## Results

- **Pictures:** 32 of 32 pairs (the editor's 12 samples, the viewer's 20 examples) at 0 pixels, at 1c5e0f5
  (`02-08-screens-1c5e0f5.json`). The commits since change only the check-page scripts, their tests and the docs
  (`git diff --stat 1c5e0f5 -- src/` is empty; nothing under editor/ or viewer/ either).
- **Node** (run 15, 1c5e0f5 against 8f7c34a; 42 runs per build over 21 pairs of processes, the pottery shelf over 3; the
  predictable collection schedule, a 50 ms pause, a settling edit before each timed edit; 04:08 to 08:43 UTC on
  2026-12-13): 12 of 12 within 5%, largest 4.18% (507: rim and spoke) and 3.39% (Box less a cone, rounded); 12 of 12
  self-tests within 3% of 0% in both orders, largest 2.08% (the pottery shelf); pottery 21.2 s -> 1.46 s.
- **Browser** (run 17, d0fdf1d against 8f7c34a; 22 edits per build after 2, in the Thue-Morse order; 10:25 to 11:18 UTC):
  self-test on Box less a cone +0.29% / -0.39%; 32 of 32 within 5%, largest 0.50% (Crank and connecting rod), 26 rows
  faster; largest share 3.90% (Box less a cone). The viewer's Measuring cup reads -31.47% from orders that disagree
  (-8.31% / -54.64%: both browsers' workers collect every 2nd edit, out of step); its means read -7.94%.
  A first attempt (10:13) stalled with the vase's before page left hidden before run 9 (both pages idle for 10 minutes);
  I stopped it and ran again.
- **gate:fast** at d0fdf1d on the clean committed tree (tree 4f62fe2): exit 0; lint 44 warnings (cap 50); ratchets;
  audit:tools matches its baseline; 1449 untagged tests passing, then 109 @slow tests of 33 touched spec files passing;
  0 failing. gate:full was not run.
- **Check page:** built locally, not published: `/private/tmp/claude-502/s/546047625057/scratchpad/02-08/page2/index.html` (commit d0fdf1d; `--speed` run 15, `--times`
  run 17, `--screens` the pairs at 1c5e0f5, `--gate-log` the gate above; texts `/private/tmp/claude-502/s/546047625057/scratchpad/02-08/texts-final2.json`).
- **PR:** not opened (no review, push, PR or publishing yet). Body drafted in `02-08-pr-body.draft.md` with placeholders
  only for the review verdict and the page link.
- **Flagged readings for the owner (in the PR body):** unchanged: the shelf as node translations; "exact bounds" as the
  drawn mesh's box; the viewer's scenes from its own worker; the editor's drawing order kept through `dress`.

### The Node table (run 15, 1c5e0f5)

| Sample | Before ms | After ms | Added (balanced) | Before first | After first | Scene's share | Self-test before first | Self-test after first |
|---|---|---|---|---|---|---|---|---|
| Art nouveau vase | 2162.4 | 2178.1 | 0.85% | +1.04% | +0.66% | 0.50% | -0.10% | +0.02% |
| Vine column | 2142.6 | 2126.0 | 0.39% | -0.11% | +0.89% | 0.41% | -0.01% | -0.24% |
| Fern sprout | 671.3 | 673.4 | 0.66% | +0.69% | +0.64% | 0.91% | +0.38% | +0.19% |
| Tulip lamp | 855.0 | 862.3 | 0.15% | -0.63% | +0.93% | 1.10% | +0.28% | +0.41% |
| Helix frames: planes facing every way | 185.7 | 187.2 | 0.81% | +0.88% | +0.74% | 0.82% | +0.00% | +0.43% |
| Pottery of ancient Italy, by period and form | 21179.1 | 1461.2 | -93.04% | -91.96% | -94.12% | 4.47% | +2.08% | -0.90% |
| Wall bracket, with options (switches, a component) | 624.1 | 626.6 | 0.98% | +0.91% | +1.05% | 0.70% | -0.59% | +0.68% |
| Box less a cone, rounded | 92.1 | 95.6 | 3.39% | +3.62% | +3.15% | 4.29% | +0.10% | -0.33% |
| Crank and connecting rod | 415.7 | 419.4 | 0.91% | +0.37% | +1.46% | 0.88% | -0.43% | +0.57% |
| 507: flywheel with a pin | 1839.3 | 1856.8 | 1.60% | +1.23% | +1.96% | 0.40% | +0.26% | -0.25% |
| 507: six windows | 858.5 | 860.7 | 1.36% | +1.07% | +1.66% | 0.65% | +0.83% | +0.39% |
| 507: rim and spoke | 173.2 | 180.7 | 4.18% | +3.28% | +5.09% | 1.48% | -0.61% | -0.35% |

### The browser table (run 17, d0fdf1d)

| Sample | Before ms | After ms | Added (balanced) | Before first | After first | Scene's share | Verdict |
|---|---|---|---|---|---|---|---|
| Editor: Art nouveau vase | 1952.6 | 1957.9 | 0.30% | +1.41% | -0.80% | 0.56% | ok |
| Editor: Vine column | 1878.3 | 1872.5 | -1.07% | -0.58% | -1.57% | 0.49% | ok |
| Editor: Fern sprout | 592.8 | 592.0 | 0.22% | +0.03% | +0.40% | 1.05% | ok |
| Editor: Tulip lamp | 734.8 | 733.2 | -0.39% | -0.41% | -0.37% | 1.28% | ok |
| Editor: Helix frames: planes facing every way | 195.5 | 196.2 | -0.38% | +0.36% | -1.13% | 0.78% | ok |
| Editor: Pottery of ancient Italy, by period and form | 15261.2 | 3538.4 | -75.36% | -74.58% | -76.13% | 1.85% | ok |
| Editor: Wall bracket, with options (switches, a component) | 556.9 | 558.2 | -0.04% | -0.02% | -0.07% | 0.78% | ok |
| Editor: Box less a cone, rounded | 103.0 | 102.9 | -0.19% | -0.97% | +0.58% | 3.90% | ok |
| Editor: Crank and connecting rod | 392.8 | 394.7 | 0.50% | +1.02% | -0.03% | 0.96% | ok |
| Editor: 507: flywheel with a pin | 1495.4 | 1508.5 | 0.45% | +3.60% | -2.70% | 0.49% | ok |
| Editor: 507: six windows | 704.7 | 697.5 | 0.43% | +0.99% | -0.13% | 0.78% | ok |
| Editor: 507: rim and spoke | 164.3 | 164.2 | 0.15% | +1.03% | -0.73% | 1.67% | ok |
| Viewer: Exact circle | 7.0 | 3.0 | -58.57% | -58.57% | -58.57% | 0.95% | ok |
| Viewer: Interpolated trefoil | 7.5 | 2.6 | -59.33% | -64.00% | -54.67% | 0.82% | ok |
| Viewer: Fitted superellipse | 7.6 | 3.4 | -53.29% | -53.95% | -52.63% | 0.49% | ok |
| Viewer: Handle rail | 7.2 | 3.1 | -58.62% | -57.93% | -59.31% | 0.51% | ok |
| Viewer: Sphere | 21.5 | 8.3 | -61.86% | -60.47% | -63.26% | 1.40% | ok |
| Viewer: Torus | 21.2 | 8.2 | -60.47% | -57.41% | -63.53% | 1.61% | ok |
| Viewer: Saddle | 21.9 | 7.7 | -64.92% | -62.41% | -67.43% | 1.64% | ok |
| Viewer: Vessel wall | 72.4 | 19.1 | -68.58% | -61.46% | -75.69% | 1.57% | ok |
| Viewer: Sculpted grip | 50.3 | 18.6 | -65.11% | -79.32% | -50.89% | 1.93% | ok |
| Viewer: Mug with filleted handle | 221.9 | 133.3 | -39.97% | -41.01% | -38.94% | 1.88% | ok |
| Viewer: Boss, circular fillet (G1) | 317.5 | 268.4 | -15.36% | -17.99% | -12.73% | 0.67% | ok |
| Viewer: Box, G2 corners | 786.8 | 723.0 | -8.23% | -7.79% | -8.67% | 0.27% | ok |
| Viewer: Boss, G2 fillet | 325.3 | 282.0 | -14.63% | -15.92% | -13.34% | 0.64% | ok |
| Viewer: Appliance lid | 1149.3 | 1069.0 | -5.11% | -5.34% | -4.88% | 0.22% | ok |
| Viewer: Measuring cup | 1228.6 | 886.5 | -31.47% | -8.31% | -54.64% | 0.35% | ok |
| Viewer: Appliance base | 158.5 | 96.5 | -39.17% | -36.27% | -42.07% | 2.55% | ok |
| Viewer: Capped pipe | 128.6 | 118.1 | -8.40% | -8.71% | -8.09% | 0.52% | ok |
| Viewer: Appliance base mesh | 91.4 | 46.2 | -51.04% | -47.70% | -54.38% | 0.93% | ok |
| Viewer: Mesh with holes | 103.0 | 28.3 | -74.72% | -75.30% | -74.14% | 2.24% | ok |
| Viewer: Two cubes on one edge | 10.0 | 1.6 | -84.00% | -83.00% | -85.00% | 0.48% | ok |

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
| ae7e9be, 81da496, aec93d9, 292fd08 | the review's findings (kept scenes' trace limits, scene errors, shelf pieces, the digests' script) |
| e21b29b | the balanced verdict over which build ran first, even run counts, both orders shown |
| 71058ad | FaceEdges evaluates its samples without Eval's working arrays (same bits) |
| 8258458 | fresh processes over 21 pairs, the predictable schedule, the pause, the self-test |
| bc796f7, fc3c1bb | docs/check-pages.md, "How speed is measured"; one sample per invocation |
| f480f59 | Scenes.part's working arrays |
| 8cf562f | the settling edit; sceneDigest and keepsCornerNormals |
| 1ee09a3 | docs: the fourth effect, the tool's garbage, the box cut |
| 6565014, 1c5e0f5 | FaceEdges' checked index reads, one reader per kind (gate:fast's audit) |
| 6d16eb1 | the browser's Thue-Morse order |
| d0fdf1d | docs: the browser's run order and what it does not cancel |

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
5. **[Owner's decisions] The order effect** (2026-12-12 and 2026-12-13 on #194): traced to four causes (V8's clock-driven
   collection schedule, an offset between processes, the pages the other process takes back, the tool's own garbage in
   the after build) and fixed in the tools; the brief's `--single-threaded-gc` was replaced by `--predictable-gc-schedule`
   (it alone removed both effects; single-threaded collection left the long-edit one and made fern 800 ms against 668),
   recorded on #194. V8's own schedule with the settling edit was tried and rejected (box A/A +5.75%).
6. **[Owner's decision 2026-12-13, issuecomment-7670186422] The browser's Thue-Morse order.** Found while writing it
   down: it cancels a worker's periodic collection when both browsers have one (run 16's pattern), but not when only one
   does (6 and 5 of 11 runs, so one order's median still lands on the slow side), and it splits every 3rd run unevenly
   (7 and 1). Stated as a limit in docs/check-pages.md, the code and a test.
   *Correction, 2026-12-13 (CodeRabbit on #361):* run 17, above, contradicts "it cancels a worker's periodic
   collection when both browsers have one": both workers collected every 2nd edit there, out of step, and the two
   orders still read -8.31% and -54.64%. The order cancelled run 16's pattern, not every case where both workers
   collect periodically. The draft PR body (02-08-pr-body.draft.md) repeats the claim; this line corrects both.
7. **[Rule 1] gate:fast red at 1ee09a3** (30 noUncheckedIndexedAccess errors from 71058ad): fixed in 6565014 and
   1c5e0f5 with the same bits; one generic reader had made the box's edges 4.4 ms against 2.9.
8. **The predictable schedule overstates allocation costs** in Node (FaceEdges 2.83 ms against 0.92 under V8's own),
   written as a limit; the browser band is Chrome's own schedule.
9. **Not done (by instruction):** the review, the push, the PR, publishing the page.

## Known Stubs

None.

## Self-Check: PASSED

The created files exist (src/engine/KeptScenes.ts, test/testEngineKept.cjs); the 28 commits from 204192d to d0fdf1d are
ancestors of HEAD on claude/194-scene-apps; the page file, the run 15 and run 17 data and the gate log exist.
