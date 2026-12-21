# Phase 7b: Fast Booleans — Context

**Issue:** #650, slice 7b. **Requirements:** XV-32, XV-33. **Depends on:** phase 7 (`claude/650-auto`, PR #703 at
40e15964, which holds slice 6, PR #698, and main). **Branch:** `claude/650-fast-booleans`. **Gathered:** 2026-12-21.

## The owner's decisions this phase rests on

- 2026-12-21 (#650, slice 7): Auto keeps the 35 ms bar; a part that misses it is drawn as the mesh. The Booleans of
  several operands missing it is "a problem to solve, not a limit to accept": this slice carries the target of 96 of the
  97 menu outputs by rays under Auto, on a recent laptop GPU.
- 2026-12-14 (#371): no change may make an edit slower; a slowdown is fixed, never accepted.
- 2026-12-20 (#650): exact geometry first; the rays draw the formulas, no mesh.

## What is there at the start

- Under Auto, 20 of 97 outputs by rays (07-SUMMARY). Mesh in every run: the TV stand's assemblage (about 67 ms) and façade
  (about 64), the pottery's shelf (about 119, 73 outputs), union-of-6 (about 44), the helix frames (previewed values).
  At the bar's edge: the vine column (36), the TV support (37), one-by-one-6 (38).
- The ray caster (`src/model/RayPlans.ts` `TRACE_GLSL`, the shapes' GLSL in `CanonicalRegion`, `CanonicalRevolution`,
  `RayRoots`): each pixel gathers every leaf's crossings, sorts them, and reads the part's membership between groups by
  judging every leaf. The volume by rays (`rayLength`) does the same along its grid's rays.

## What the measurement says (07b-RESEARCH.md)

One picture's GPU time is the cost, and within it **the root solver**: without it the frames of the assemblage, the façade
and the shelf drop to the fence's floor (about 14 ms). A ray comes near 3 of the assemblage's 16 leaves, yet every leaf is
gathered and judged at every membership point (66 memberships a ray, 3.7 of them inside the leaf's box).

## Decisions for this phase

- **D-01. Two levers, both exact: the pictures do not change by a single byte.**
  1. **Leaves culled per ray by their boxes** (Roth 1982's box enclosures): a leaf whose grown box the ray's line misses
     is not gathered; a point outside a leaf's grown box is not judged by its formula (it is out). Per ray rather than per
     tile: a GPU runs neighbouring pixels together, so a ray that skips a leaf its neighbours need waits for them anyway,
     which is what a tile's list would do at the size of the GPU's group, with no list to build or upload.
  2. **The root solver written for its degree** (3 and 6), the same steps with every index known when the shader is
     written, so its numbers stay in registers. Not one of the brief's three named levers: it is the one the measurement
     points to, and it changes no number.
- **D-02. No lower pixel ratio while dragging.** Not needed by the measurement, and it changes what the owner sees.
- **D-03. A plan without the levers stays available** (`RayPlanOptions.reference`): the tests hold the fast program's
  pictures to it, pixel for pixel, on SwiftShader (the gate) and on the GPU by hand.
- **D-04. The boxes are the leaves' control-point boxes** (`RayPlans.bounds`'s per leaf, 0.025 ms for 16 leaves), not
  the exact ones (`CanonicalSupport`, 2 ms for the same leaves on every value of a drag). They are in the plan's values,
  so a slider that changes sizes still changes uniforms only. A plan whose boxes would pass the uniform limit is written
  without culling rather than refused.
- **D-05. A plan of one leaf is not culled** (nothing to skip): its program is the same as before but for the solver.
- **D-06. The twin stays the reference, unculled**, with the generic `RayRoots.solve`. The property that makes culling
  exact is tested on it: every crossing and every point in a leaf lies in that leaf's grown box.
- **D-08. Two programs a plan; the first picture is never slower** (#371; the coordinator's instruction of 2026-12-21).
  Both levers make a program that compiles longer on a recent laptop GPU, measured fresh: the solver written out for
  degree 6 about 2 s more on a revolution (the krater 4.3 s → 6.2-6.7 s), the cubic's up to a quarter more on the vine
  column, and culling 2 to 9 % more on the Booleans (one-by-one-6 4.9 s → 5.2-5.4 s). So a plan carries two programs:
  `glsl`, the reference program (no lever: the first picture is today's), and `fast`, with both levers. The view draws
  `glsl`, then compiles `fast` in the background (`KHR_parallel_shader_compile`, as every program already is) and swaps
  it in at a frame boundary: the pictures are the same bytes, so nothing shows. Auto judges the program the part keeps:
  its trial's frames wait for the swap (`RayView.kept`), and a drag's values drawn by the first program are not timed. A
  key whose faster program compiled goes to it at once when opened again. Kept minimal: phase 7c (one program for every
  part, the owner's decision of 2026-12-21) generalises this swap, a generic program first and the part's own after.
- **D-09. The rays draw in a worker** (the owner's decision of 2026-12-22, recorded in #650: option C). The swap of
  D-08 held the page 4.6 to 6.2 s once per part, measured 2026-12-22 on a recent laptop GPU (the tulip lamp, the fern,
  the vine column, the batten bracket), because the driver compiles a program at its first draw, on the thread that
  draws; the first picture already held it 3.5 to 4.1 s the same way. The ray view's context moves into a worker
  (OffscreenCanvas, `transferControlToOffscreen`), so these holds fall on the worker. The page keeps the DOM, the
  overlay, the menu and the pick results; the mesh stays on the page, its canvas under the rays'. Where the browser has
  no OffscreenCanvas or no WebGL 2 in a worker, the rays draw on the page as before.
- **D-07. Measures on this machine follow the brief's load rules**: single specs while iterating, one `auto.cjs` count
  per version and three for the final one, no headless Chrome left running, `latency.cjs` before and after, alternated.

## Estimate

One day of work: the two levers and their tests (half), the measures by hand (`latency.cjs` on each part before and
after, three `auto.cjs` counts) and the docs (half). Past two days, stop and ask.
