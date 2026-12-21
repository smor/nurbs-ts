---
phase: 07b-fast-booleans
plan: 01
type: execute
wave: 1
depends_on: []
files_modified:
  - src/core/Constants.ts
  - src/model/RayRoots.ts
  - src/model/RayPlans.ts
  - src/model/CanonicalRegion.ts
  - src/model/CanonicalRevolution.ts
  - test/testRayPlans.cjs
  - test/testRayDraw.cjs
  - test/testRayShelfDraw.cjs
  - test/testRayRoots.cjs
  - docs/architecture.md
autonomous: true
requirements: [XV-32, XV-33]

estimate:
  tasks: 5
  pull_requests: 1 (branch claude/650-fast-booleans, base main, after #698 and #703)
  confidence: medium

must_haves:
  truths:
    - 'With the levers on, the depth, normal, leaf and shaded pictures equal the reference plan''s (`reference : true`) byte for byte on the TV stand''s assemblage, façade and support, union-of-6, the 507 flywheel, the vine column, the krater and the batten bracket (SwiftShader, testRayDraw)'
    - 'The shelf of three''s pictures and its volumes by rays are the same with the levers on as with the reference plan (testRayShelfDraw)'
    - 'Every crossing `Canonical.hits` gives for a leaf lies in that leaf''s grown box, and every point `Canonical.inside` takes in lies in it, along 2,000 rays on every leaf kind of the samples and the catalogue (testRayPlans, float64)'
    - 'A leaf whose grown box a ray''s line misses is skipped, and the boxes the plan carries are those boxes (the plan''s values read back, testRayPlans)'
    - 'The root solver by degree finds the same roots as the generic one, bit for bit, on the cubics and sextics of the samples'' rays (testRayRoots on SwiftShader, or the pictures above)'
    - 'A plan of one leaf, and a plan whose boxes would pass the uniform limit, carry no culling and are not refused'
    - 'Under Auto, auto.cjs counts 96 or more of 97 outputs by rays on a recent laptop GPU (by hand, three runs)'
    - 'No part is slower: latency.cjs before and after, alternated, on the TV stand''s four, the 507 three, six windows'' five, the vine column, the fern, the krater, the sketched plate and the shelf (by hand)'
---

# Plan 07b-01: cull the leaves per ray, and solve roots by degree

## Tasks

1. **The root solver by degree** (`RayRoots.glslFor( n )`): GLSL for `raySolve3` and `raySolve6`, the generic steps
   written out with every index a constant. `RayPlans.plan` writes the shapes' calls `raySolve( 3, …)` and
   `raySolve( 6, …)` as these, unless `reference`. Test: the pictures equal the reference's (task 4).
2. **The leaves' boxes in the plan** (`RayPlans.plan`): each leaf's control-point box, placed, grown by
   `RAY_CULL_PAD_REL` (new, named: the share of its diagonal) and the islands' pad; after the leaves' values (and the
   islands' boxes), at `RAY_BOX_AT`. Not for one leaf, `reference`, or a plan past the uniform limit with them.
3. **The culling in the shader**: `rayHit` returns at once when the ray's line misses leaf j's box (`rayLeafMet`, a slab
   test that never culls on a component too small to divide by, its box grown by float32's step at the ray's origin);
   `rayMember` returns false for a point outside the box (grown by float32's step at the point). The shelf's islands and
   the volume pass go through the same two functions.
4. **Tests**: testRayPlans (the boxes hold every crossing and every point in; the plan's boxes; one leaf and the limit);
   testRayDraw and testRayShelfDraw (the levers' pictures against the reference plan's, byte for byte; the existing
   comparisons unchanged at their tolerances).
4b. **Two programs and the swap** (D-08): `RayPlan.fast`; RayView draws `glsl` first, compiles `fast` in the
   background and swaps it in (`kept`, `keeping`); Auto judges the program kept. Test: testRayDraw's swap spec,
   testEditorAuto's kept-program spec.
4c. **Rays in a worker** (D-09, the owner's decision of 2026-12-22): the ray view's WebGL context, programs and swap
   move into a worker (OffscreenCanvas), so that a compile at first draw holds the worker, not the page. The page keeps
   the DOM, the overlay, the menu and the pick results; messages carry the plan (typed arrays transferred), the looks,
   the camera, the size and the ratio, pick requests and answers, frame times, fences, volumes and context loss.
   `RaysAdapter`'s contract is unchanged; where OffscreenCanvas or WebGL 2 in a worker is missing, the rays draw on the
   page as before. Tests: every ray spec on the worker path, the identity specs, a spec of the page path; the page's
   longest event-loop stall during a first picture and during the swap under 50 ms (by hand on a GPU, before and
   after); latency.cjs alternated.
5. **Measures and docs**: latency.cjs before and after, alternated, on every part named above; auto.cjs once per version,
   three times for the final one; docs/architecture.md (the levers, their limits); 07b-SUMMARY.md; ROADMAP and STATE.

## Verification

Single specs while iterating (`npm run build && npx mocha --no-config --timeout 60000 test/<file>.cjs -g "<name>"`). The
gate (`gate:fast`) only when the coordinator says, through its lock, on the final tree.
