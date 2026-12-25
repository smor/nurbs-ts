---
phase: 07e-shelf-bar
plan: 01
type: execute
wave: 1
depends_on: []
files_modified:
  - src/model/RayPlans.ts
  - editor/shelfPlanning.ts
  - editor/worker.ts
  - editor/previewTrees.ts
  - editor/rays.ts
  - packages/draw-three/src/RayView.ts
  - packages/draw-three/src/RayWorker.ts
  - packages/draw-three/src/RayViewWorker.ts
  - test/testEditorRays.cjs
  - test/testEditorAuto.cjs
  - test/testRayPlans.cjs
  - test/testRayShelfDraw.cjs
  - docs/architecture.md
autonomous: true
requirements: [XV-32, XV-39, XV-40]

estimate:
  tasks: 5
  days: 1.5 (stop and report past 3)
  pull_requests: 1 (branch claude/650-shelf-bar, base main, after #714)
  confidence: medium (the floor of the trial after both levers is about 40 ms: within the band, not under the bar)

must_haves:
  truths:
    - 'The preview worker answers a shelf request carrying raysShelf with the shelf''s plan, equal number for number to the plan the page made before (testEditorRays, in Node)'
    - 'RaysFeed calls RayPlans.plan for no shelf: neither at a shelf result nor at Auto''s trial rounds (testEditorRays, testEditorAuto)'
    - 'A plan whose one piece changed is planned again from that piece alone, and the plan is the same as one planned from nothing (testRayPlans with RayPlanOptions.pack, testEditorRays)'
    - 'The page sends the ray worker only the changed spans of a plan of the same key, and the view writes only the changed texels of its data textures, with the pictures byte for byte those of a plan uploaded whole (testRayShelfDraw on SwiftShader, page and worker paths)'
    - 'Under Auto the shelf is drawn by rays on a recent laptop GPU, and auto.cjs counts 96 or more of 97 (by hand)'
    - 'No drag is slower (#371): paced per-value traces, 3 alternated pairs, 7c''s tip against this phase (by hand)'
---

# Plan 07e-01: the shelf planned in the worker, and only what changes uploaded

## Tasks

1. **`RayPlanOptions.pack`** (`RayPlans.plan`): a leaf's packing given by the caller (default `Canonical.pack`).
   testRayPlans: a shelf planned with a pack that answers from a cache equals the plan without it, number for number,
   with the cache's entries reused. Commit.
2. **The shelf planned in the preview worker** (`editor/shelfPlanning.ts`, `editor/worker.ts`, `editor/previewTrees.ts`,
   `editor/rays.ts`): `planShelf` (moved from `raysShelf`, with the piece-keyed caches of D-02), the port wrapper that
   answers `raysShelf` requests with the plan (its numbers transferred, its texts only for a new key), `shelfSource`
   asking it, `RaysFeed.updateShelf` and its trial round using the answer and planning nothing. Specs: testEditorRays
   (the worker's plan equals the page's former plan; the page calls `RayPlans.plan` for no shelf; one piece changed plans
   that piece alone), testEditorAuto's shelf specs on the new answer. Commit.
3. **Only what changes uploaded** (`RayViewWorker`, `RayWorker`, `RayView`): the changed spans sent, the kept textures
   written in place with update ranges. Specs: testRayShelfDraw on SwiftShader, a shelf of three whose one piece changes
   (the texels handed to WebGL bounded by that piece's span; the pictures byte for byte a whole upload's), on the page
   and worker paths. Commit.
4. **Measure** on a real GPU: the shelf's trial traced again (stage by stage, as in the context), auto.cjs, and the #371
   drags (3 alternated paced pairs, A = 65d7c4e7). Trace and fix any slowdown; D-05 only if the trace still shows it.
5. **Docs and summary**: `docs/architecture.md` (the shelf planned in the worker, the upload, the limits), STATE,
   ROADMAP, `07e-SUMMARY.md`. The gate once, on the final tree, through the lock. Commit.
