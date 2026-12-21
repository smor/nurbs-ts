# Phase 4: Instant drag — Research

**Issue:** #650, slice 4. **Requirements:** XV-13, XV-14, XV-15, XV-16. **Depends on:** phase 3 (`claude/650-pipes`,
683bec46 when this phase started).
**Gathered:** 2026-12-21, from #650 (the owner's decisions of 2026-12-20), the harvest on #614 (tag `spike/vue-exacte-v1`),
phase 3's summary and measurements on the code at 683bec46. Machine: Apple M5, ANGLE Metal, Chrome Headless Shell; the
load average was 31 to 36 during the runs (other gates), so every number here is a median of 30 frames and is read as a
ratio between variants run in the same browser, minutes apart.

## What exists before this phase

- **A drag under Mesh** (#497, `editor/gpuPreview.ts`): while a slow slider is dragged, the GPU preview draws the part's
  operands from display meshes (`PreviewPlans`), the tree made **on the page's thread** at each change
  (`graph.previewTree`, which solves every sketch of the document). A leaf the display meshes cannot draw (a lathe, a
  revolve, a pipe, a sketched extrusion: `meshless`) refuses the preview with its words.
- **A drag under Rays**: the same #497 preview (D-06 of phase 2: the rays follow exact results only). For the pots, the
  vine column, the fern or the helix tube no preview is drawn while dragging at all (their leaves are meshless), so the
  picture waits for the release and the exact build.
- **Rays of an exact result** (`editor/rays.ts`, `RaysFeed`): planned on the page, also by `graph.previewTree`.
- **No volume by rays** anywhere in the product; the spike had one (`RayPreview.ts:478` at the tag), not tested.
- **No latency tool** in the repository (the spike's `tools/exact-view/` stayed at the tag).

## Where the time goes

### The tree (the page's thread today, the worker's after this phase)

`Graph.previewTree` of the EIA2 krater after its section's `H` changed, on a warm graph (its other 290 nodes cached):
**88 ms** a tree (5 runs: 90, 87, 85, 88, 109). A CPU profile of 20 such trees: `solveSketch` of `@nurbs-ts/sketch`
takes 96 % of `previewTree`, and within it `diagnose` (`@nurbs-ts/constraints`, an SVD by Jacobi's rotations) takes
**70 %**, the crossing checks 10 %, the chance checks 7 %, the solve itself 6 %. The diagnosis says which constraints are
redundant or in conflict and which directions are free; while a value moves on the same drawing it does not change, and
the full solve after the release says it again. Reusing it (the owner's decision of 2026-12-20) brings a krater tree to
about a quarter: the bar's 45 ms cannot be met with 88 ms of tree alone.

The vine column's tree takes 7 ms (no sketch), the helix tube's 4 ms.

### The frame (640 x 480 at one pixel per CSS pixel, the camera turned between frames, a pick read closing each)

| Part | Leaves | vec4 | Hits kept | Frame median (ms) |
|---|---|---|---|---|
| vine column | 4 | 553 | 128 | 160.3 |
| helix tube | 1 | 309 | 128 | 171.7 |
| fern sprout | 4 | 610 | 128 | 114.1 |
| EIA2 krater | 1 | 366 | 128 | 56.0 |
| TV support façade | 16 | 773 | 128 | 66.5 |
| wall bracket | 6 | 28 | 16 | 0.6 |

Variants of the plan's GLSL (constants substituted in the shader text, the same browser, minutes apart):

| Variant | vine column | helix tube | krater | fern | façade |
|---|---|---|---|---|---|
| base | 160.3 | 171.7 | 56.0 | 114.1 | 66.5 |
| crossings kept 32 (not 128) | 160.6 | 168.4 | 47.3 | 115.2 | 64.4 |
| crossings kept 16 | 160.3 | 171.1 | | | |
| `TUBE_BISECT` 8 (not 20) | 131.9 | | | | |
| `TUBE_FLOOR` 0.05 (not 0.01) | 121.4 | | | | |
| `TUBE_NEWTON` 2 (not 4) | 123.8 | | | | |
| `TUBE_SEEDS` 3 (not 5) | 142.6 | | | | |

What this says:

1. **The pipes' cost is the march's distance, not the list of crossings.** Each march step calls the foot search, which
   loops over **every** segment of the rail (a sphere test each, Newton's steps on those that pass), and each crossing is
   closed in by 20 halvings, each a full foot search. Every constant that cuts foot evaluations cuts the frame in
   proportion; the list's length does nothing for the pipes.
2. **The krater pays for its list of 128 crossings** (56.0 to 47.3 ms at 32): four arrays of 128 in each pixel's
   registers. A revolution's bound of 6 crossings per segment, summed over 90 segments, always reaches the cap of 128.
3. The spike was faster on the same parts (vine column about 35 ms from input to picture) because it (`PreviewPlans.ts`
   at the tag, `previewTubeAt`, `previewHitTube`): listed per ray the segments whose grown sphere the ray meets, with their
   range of t, and searched only those at each step, the step bounded by the distance to the next listed sphere
   (`ahead`); closed a crossing in by 6 steps of false position (Illinois) instead of 16 halvings; started Newton's steps
   on a polynomial rail from the foot of the step before (3 evaluations instead of 10); and **drew at one pixel per CSS
   pixel while dragging** (`gpuPreview.ts:303` at the tag), the screen's ratio (2 on the owner's screen, 4 times the
   pixels) once the drag stops.

## The levers, judged

| Lever | Model-agnostic? | Exactness | Expected | Decision |
|---|---|---|---|---|
| Per-ray list of the segments the ray meets, the step bounded by the next one (`ahead`) | yes: every rail | the bound stays a lower bound of the distance (a point outside a segment's grown sphere is farther than r from it), so no step passes the wall; a ray meeting more segments than the list holds searches all, as now | the foot's loop from n segments (up to 100 here) to the 2 to 6 a step is near | **take** |
| False position (Illinois) to close a crossing in, then a last halving pair | yes | the bracket always holds the root (Illinois keeps a sign change); the count is held to the twin's float64 by the tests (crossing within 0.05 mm, shader within 0.001 mm of the twin) | 20 foot searches a crossing to about 8 | **take**, measured against the tests |
| Warm Newton from the step before's foot | rails only polynomial (the spike: a rational rail lost 15 % of the bent pipe's volume) | a wrong local minimum overestimates the distance; held to a polynomial rail and checked by every membership and crossing test | 10 evaluations a segment to 3 | **try**; kept only if the tube tests pass unchanged on all seven pipes |
| One pixel per CSS pixel while a value moves | yes: every part | none: the same rays, fewer of them; the picture at the screen's ratio comes back when the drag stops (a frame) | 4 times fewer pixels on a ratio-2 screen | **take** (the spike's) |
| Crossings kept 32 instead of 128 | yes | a ray with more than 32 crossings keeps its nearest 32 (D-04 of phase 3): the first point is right while the part is entered within them; the volume would lose far spans, so the volume pass counts the rays whose list filled and says so | krater -16 % | **take**, with the count in `testRaysCoverage` and in the volume |
| Larger `TUBE_FLOOR` | yes | grazes thinner than the floor are passed (they change no membership); 0.01 of the radius was set for the fern's frond; a larger floor is a coarser picture where a ray runs along a wall | -24 % | **not taken**: the list removes the same steps' cost without touching what is drawn |
| Fewer seeds or Newton steps cold | yes | the seeds' spacing was chosen with `TUBE_TURN`; fewer seeds can miss the right root on a bend | -11 to -23 % | **not taken** |
| A per-model special case (the vine's helix, the krater's shape) | no | | | **refused**: the owner asked not to over-optimise for particular models |

The bar (XV-16) is the latency from a slider's input to the new picture, measured in the editor at 1280 x 800 and device
scale 2 as the spike measured it (`tools/exact-view/latency.cjs`), not the frame at 640 x 480. Its parts: the input and the
page's work, the worker's tree, the page's plan and uniforms, the next frame, and the frame's GPU time. A lever is kept if
it moves that latency and keeps every tube and revolution test.

## How the drag works after this phase (design)

- **A preview engine.** The editor makes a second engine worker (the same `editor/worker.ts` bundle) for previews: a new
  request kind `preview` (`{ kind, view, seq, doc, output }`) answered by `{ kind : "preview", seq, ok, tree }` with the
  preview tree as plain data, or the words that refuse it. It is apart from the build engine, so a preview never waits
  behind a build (the drag's preview while the build runs), and the page's thread solves no sketch: both the rays and the
  #497 GPU preview take their trees from it, and so does `RaysFeed` for exact results. Only the newest request is kept
  while one is answered (a drag sends faster than a krater's tree comes).
- **No static flag.** `Model.previewTree` passes `{ reuse : true }` down explicitly to the sketches it solves
  (`prepared`, `parameters`, `sketched`, `solveSketches`, `solveSketch`); a solve that reuses a diagnosis is never kept
  under the full solve's cache key, so `evaluate` of the same model always diagnoses again.
- **`@nurbs-ts/sketch`'s option** (its own PR, 04-01): `SolveSketchOptions.diagnosis`, a diagnosis of an earlier solve of the
  same drawing, used as it is. Without it, `solveSketch` is byte-identical (the same code path).
- **Rays while dragging**: under Rays (a hardware GPU, a part the rays draw), each change asks the preview engine for the
  tree, plans it on the page (`RayPlans.plan`: the same key while the tree keeps its shape, so uniforms alone) and draws at
  one pixel per CSS pixel; the #497 preview stays off under Rays. On release, the build's exact result replaces it as
  today. Where the rays fall back (a software GPU, a part they do not draw) the #497 preview is drawn as on main.
- **Volume by rays** (`RayView.volume`): an N x N grid of parallel rays across the part's box, one per cell, jittered in
  its cell by a hash of the cell (no `Math.random`), each pixel the length of its ray inside the part (the GLSL twin of
  `RayPlans.length`), packed in 24 bits of RGBA8 as the depth picture is, read back after a fence without stalling the
  frame; the volume is the sum times the cell's area. The box comes from the plan's leaves (an upper bound, never smaller
  than the part). The readout shows it under Rays, beside the exact volume once that arrives.

## Risks

- A second worker doubles the parsed document's memory; it holds no solids. Made only when the rays or the #497 preview
  first need a tree.
- An asynchronous tree adds a round trip (a few ms) to the #497 preview under Mesh; its frame still follows the newest
  tree. Measured with the latency tool under Mesh before and after, alternated (#371).
- SwiftShader (the gate) cannot draw the editor's rays (they fall back by design): the editor's drag under Rays is
  checked on Metal by hand with the latency tool, and its logic in Node with stand-ins; the volume pass is tested on
  SwiftShader through `createRayView` directly.
