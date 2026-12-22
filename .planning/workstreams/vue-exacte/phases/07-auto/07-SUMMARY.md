# Phase 7 (slice 7 of #650): Auto by default: summary

Built on 2026-12-21 on `claude/650-auto`, from slice 6's local tip 7b093cc1, then merged with slice 6's final tip
d028e6ab (PR #698, which holds main at f40bdf10 with slice 5, #694). Three plans: 07-01 how Auto decides, 07-02 Auto in
the editor, 07-03 measured by hand on a real GPU. The gate has not run yet (the coordinator's lock decides when).

## What the owner sees

- The View menu lists Auto, Rays and Mesh; Auto is chosen when the editor opens. Under Auto the menu's panel says how
  the view is drawn now: "Drawn by rays, from the exact formulas: about 27 ms (estimated) from a value to the picture
  here (the bar is 35 ms)" ("(estimated)" until a drag's own latency is in the number), or "Drawn as the mesh: " and why (past the bar, previewed values, a shader that did not compile, a lost
  context, a software GPU). No note is laid over the view under Auto.
- Where the rays draw, the readout says "Drawn by rays from the exact formulas: no view mesh is made; the STL is meshed
  from the exact faces when asked". STL export and the print verdict are as on main.

## How Auto decides, per part

A part is its ray plan's program key (its tree's structure; the shelf is one part). **The trial is an estimate that
gives the starting view:** it is probed 3 times as a drag draws a value (the preview engine's warm round trip for its
tree, the plan, the GPU's frame offscreen to a fence) plus a 10 ms margin for what a drag adds (the median of the gaps
measured against `latency.cjs`: 7, 10 and 18 ms); the median at or under 35 + 8 ms (`AUTO_TRIAL_BAND_MS`, the spread of
the gaps above the median, 18 less 10) starts it on rays, else the mesh for good; a part started past 35 is pending, its
drags to decide, and the menu says so. **Real drags then hold each part on rays to the 35 ms bar:** every drag by rays
is timed (a held gesture's values, input to fence; a live gesture's values, the result's tree to its picture's fence,
plus the margin; the shelf's live edits), and once its latest 7 values are in, at most 3 from each drag, so from 3 drags
or more and no single drag holding a majority, their median above 35 ms sends it to the mesh, so one stray drag never
decides alone. The mesh is final for the page's life, so no hysteresis is needed (#683 cannot make it flap); choosing
Auto again forgets the verdicts. The limit: a part on rays can run up to about 16 ms over the bar until 7 of its drag
values are in, from at least 3 drags; a slow-rebuild shelf's drags are not timed. A shader failure keeps the mesh; a
lost context falls back and retries, twice. Previewed values keep the mesh. A single part compiling is drawn from the
analysis mesh, with no view mesh asked; the shelf gets its view mesh asked once past 1.5 s, while no ray picture of it
was drawn. A hidden page waits for the trial; a part left "not timed yet" is timed once its program is drawn.

## The numbers (a recent laptop GPU, 1280 x 800 at scale 2, by hand)

| What | Measured |
|---|---|
| The menu under Auto with the trial band (8 ms past the bar, e375a7e2), three runs in a row, at rest (no drags) | **20, 20 and 20 of 97**, the same verdict (rays or mesh) for every output in all three, none "not timed yet". Of them, within the band and not yet judged by drags: the TV support (36 to 38 ms) and one-by-one-6 (40 to 41) in all three runs; the vine column (36, 37; 32 in run 3), the 507 wheel (35, 36; 35 in run 3) and the 507 flywheel (36 in run 3 only), at the bar's edge. Rays and judged under the bar: vase, fern, tulip, the two sketched plates, both brackets, the TV clip, crank flywheel, connecting rod, flywheel-overlap, one-by-one-2 and -4, union-of-2, rim and spoke. Mesh in all three: helix (previews), the pottery's shelf 117 to 121, the TV assemblage 66 to 71 and façade 60 to 67, union-of-6 44 to 47. |
| The menu under Auto with real drags holding the bar (margin 10 ms, 0a4a1cce), three runs in a row, at rest (no drags: these are the trial's starting views) | **19, 16 and 16 of 97**, none "not timed yet". Rays in all three: vase 23 to 24 ms, fern 30 to 31, tulip 22 to 25, the two sketched plates 20 to 23, wall bracket 17 to 19, batten bracket 22 to 24, the TV clip 32 to 33, crank flywheel 16 to 18, connecting rod 17, one-by-one-2 23 to 25, one-by-one-4 30, union-of-2 32 to 35, rim and spoke 20 to 27. On the bar (34 to 37 ms), varying between runs: the vine column (rays once), the TV support (rays twice), the 507 flywheel's three (each rays twice). Mesh in all three: helix (previews), the pottery's shelf 115 to 120, the TV assemblage 67 to 71 and façade 65 to 67, one-by-one-6 39 to 40, union-of-6 45. |
| The menu after the review's first fix (margin 18 ms, b753530d), three runs | 9, 11 and 10 of 97: the vine column, the fern and seven more estimated past the bar though they drag under it. Replaced by the real-drag verdict above. |
| The menu under Auto, with the warm trial (XV-34), three runs in a row | **20, 20 and 20 of 97**, the same verdict for every output in all three. Rays: vase 19 to 20 ms, vine column 26 to 28, fern 23 to 24, tulip 18, the two sketched plates 16 and 17, wall bracket 14, batten bracket 16, the TV stand's support 28 and clip 22, crank flywheel 13, connecting rod 12, the 507 flywheel's three 25 to 28, six windows' one-by-one-2, -4, -6 and union-of-2 17 to 31, rim and spoke 15. Mesh: helix (previews), the pottery's shelf 111 to 113, the TV stand's assemblage 60 to 71 and façade 56, union-of-6 38 to 39. No view mesh at rest for any part drawn by rays. |
| The same, on the merged tree before the warm trial (7d389e4a) | **16 of 97.** Rays: the two sketched plates (28, 18), wall bracket 13, batten bracket 23, the TV stand's support 29 and clip 24, crank flywheel 13, connecting rod 13, the 507 flywheel's three (25 to 29), six windows' one-by-one-2, -4, -6 and union-of-2 (17 to 31), rim and spoke 25. Mesh: vase 36, vine column 50, fern 65, tulip 52, helix (previews), the pottery's shelf 144, the TV stand's assemblage 70 and façade 56, union-of-6 39. |
| The same, before the merge | **10 of 97 outputs drawn by rays.** Rays: vase 21 ms, vine column 28, fern 27, tulip 20, sketched plate 31, wall bracket 15, batten bracket 32, crank flywheel 13, connecting rod 19, rim and spoke 26. Mesh: the pottery's shelf (73 outputs, 116 ms; its frame alone 76 ms), the helix frames (previews), the sketched plate with one more segment (39), the TV stand's four outputs (49 to 165), the 507 flywheel's three (56 to 82), the six windows' five (47 to 106). |
| Auto's estimate against `latency.cjs` under Rays | vine 27 against 23.5 (median of 46 drags), fern 25 against 25.5, helix tube without previews 24 against 32.5 |
| View meshes at rest, after the review's fixes | 0 for every part drawn by rays (a single part no longer asks one while it compiles; the shelf, drawn as the mesh here, has its view mesh as on main) |
| The Node count of the menu (testEditorAuto, no GPU) | 96 of 97 plannable and not kept for previews |

## Where the Booleans' time goes

Measured on 2026-12-21 on a recent laptop GPU (1280 x 800 at scale 2, the editor's built page on the merged tree), with a
scratch log in the probe that was not committed: each part opened alone under Auto, then 8 rounds as a drag draws a value
(the first left out, medians of 7), **two runs, one after the other** (run 1 / run 2). All times in ms.

- *round*: the preview engine's round trip for the tree on the drag's channel; *tree*: the engine's own time for it,
  within the round trip; *plan*: `RayPlans.plan` on the page; *show*: giving the plan to the view (uniforms and the
  texture's upload, the draw's submission, CPU side); *frame*: the GPU's frame at the drag's ratio, from its start to the
  fence; *volume*: the volume by rays at the drag's grid (160), which a drag also runs after each value.
- *leaves*: the tree's operands; *nodes*: its Boolean nodes; *pieces*: the profiles' segments (each a curve the ray meets);
  *windows*: the plan's windows of crossings (`RayPlan.windows`; a ray keeps 32 crossings at a time, `RAY_MAX_HITS`).
- *warm*: round + plan + frame + the 10 ms margin, as Auto's probe adds them warm; *judged*: what Auto's trial measured
  in the menu count before the merge, at the page's opening (the façade's 56 is below its warm 122: not explained yet, an open question).

| part | leaves | nodes | pieces | windows | round | tree | plan | show | frame | volume | warm | judged |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| TV stand: assemblage | 16 (15 extrusion, 1 cylinder) | 15 | 144 | 34 | 2 / 1.9 | 1.3 / 1.3 | 0.4 / 0.3 | 0.2 / 0.2 | **123.7 / 121.3** | 10.6 / 10.5 | 135 | 165 |
| TV stand: support | 7 (6 extrusion, 1 cylinder) | 6 | 62 | 17 | 1.5 / 1.6 | 1 / 1 | 0.2 / 0.2 | 0.1 / 0.2 | **42.4 / 43.3** | 5.4 / 5.5 | 55 | 65 |
| TV stand: facade | 9 (9 extrusion) | 8 | 82 | 17 | 1.4 / 1.3 | 0.8 / 0.9 | 0.2 / 0.2 | 0.1 / 0.2 | **112.6 / 109.3** | 10.4 / 10.4 | 122 | 56 |
| TV stand: attache | 2 (2 extrusion) | 1 | 14 | 3 | 1.2 / 1.1 | 0.7 / 0.7 | 0.1 / 0.1 | 0.2 / 0.1 | **29.1 / 27.3** | 5.4 / 5.5 | 39 | 49 |
| 507 flywheel: flywheel | 9 (2 cylinder, 1 revolution, 6 extrusion) | 8 | 24 | 7 | 0.5 / 0.6 | 0.3 / 0.3 | 0.1 / 0.2 | 0.2 / 0.1 | **54 / 46.8** | 5.4 / 5.4 | 61 | 56 |
| 507 flywheel: flywheel-overlap | 9 (2 cylinder, 1 revolution, 6 extrusion) | 8 | 24 | 7 | 0.5 / 0.5 | 0.3 / 0.3 | 0.2 / 0.1 | 0.1 / 0.1 | **51.7 / 47.6** | 5.4 / 5.3 | 60 | 82 |
| 507 flywheel: wheel | 8 (1 cylinder, 1 revolution, 6 extrusion) | 7 | 23 | 6 | 0.5 / 0.6 | 0.3 / 0.4 | 0.1 / 0.1 | 0.2 / 0.1 | **40.9 / 42.7** | 5.3 / 5.4 | 52 | 65 |
| six windows: one-by-one-2 | 5 (3 cylinder, 2 extrusion) | 4 | 9 | 3 | 0.4 / 0.4 | 0.2 / 0.3 | 0.1 / 0.1 | 0.1 / 0.1 | **16.9 / 15.8** | 5.4 / 5.4 | 27 | 47 |
| six windows: one-by-one-4 | 9 (5 cylinder, 4 extrusion) | 8 | 17 | 4 | 0.4 / 0.5 | 0.3 / 0.3 | 0.2 / 0.1 | 0.1 / 0.2 | **28.1 / 29.7** | 10.4 / 10.3 | 40 | 71 |
| six windows: one-by-one-6 | 13 (7 cylinder, 6 extrusion) | 12 | 25 | 6 | 0.5 / 0.4 | 0.3 / 0.3 | 0.1 / 0.2 | 0.2 / 0.2 | **66.4 / 61.5** | 10.5 / 10.5 | 75 | 64 |
| six windows: union-of-2 | 4 (2 extrusion, 2 cylinder) | 3 | 8 | 2 | 0.4 / 0.4 | 0.3 / 0.3 | 0.1 / 0.1 | 0.1 / 0.1 | **27.7 / 26.5** | 5.4 / 5.5 | 38 | 64 |
| six windows: union-of-6 | 12 (6 extrusion, 6 cylinder) | 11 | 24 | 6 | 0.5 / 0.5 | 0.3 / 0.3 | 0.1 / 0.2 | 0.1 / 0.1 | **61.8 / 60.3** | 5.5 / 5.4 | 72 | 106 |
| sketched plate, one more segment: plate | 1 (1 extrusion) | 0 | 7 | 2 | 0.4 / 0.4 | 0.2 / 0.3 | 0.1 / 0.1 | 0.1 / 0.1 | **15.9 / 15.9** | 5.4 / 5.3 | 26 | 39 |

**What it says.**
- **The GPU frame is the cost**: 16 to 124 ms, against under 2 ms for the round trip (the tree under 1.3 ms) and under
  0.5 ms for the plan and the upload. A following slice wins nothing on the tree or the plan; it must make the per-pixel
  work of a Boolean cheaper. The frame grows with the leaves and the windows: the TV stand's assemblage (16 leaves, 144
  pieces, 34 windows) 122 ms, its façade (9 leaves, 82 pieces) 111 ms, six windows from 5 to 13 leaves 16 to 64 ms. Each
  pixel tests every leaf and every piece and walks every window, whether or not its ray comes near them.
- **Levers, by what they could win**: culling the leaves a pixel's ray cannot meet (a screen-space or a bounding-volume
  list of the leaves per tile; the six windows' and the flywheel's holes are small against the part) could take most of
  the frame on the 507 parts and the façade; fewer windows (a ray that stops once the Boolean's answer is settled, instead
  of walking every crossing) the assemblage's 34; drawing the drag's frames at a lower ratio would divide the frame by
  the ratio's square, at the cost of a softer picture while dragging. The volume pass (5 to 11 ms a value) is the next
  cost after the frame.
- **Five misses are Auto's trial, not the GPU**: six windows one-by-one-2 (warm 27, judged 47), one-by-one-4 (warm 40,
  judged 71), union-of-2 (warm 38, judged 64), the TV stand's clip (warm 39, judged 49) and the sketched plate with one more
  segment (warm 26, judged 39). Warm, the first and the last meet the bar; the trial at the page's opening measured them
  while the page built the exact result and uploaded its meshes. Measuring once the page is quiet (XV-34) would draw them by
  rays; the other three are within 5 ms of the bar warm.

## Tests

Run one at a time on the merged tree: see the final report. SwiftShader frames (testRayDraw): about 10.6 ms at 160 x 120,
115 ms at 640 x 480.

## Open

- **Fixed in slice 7 (XV-34)**: before the warm trial the count moved between runs by up to twice a part's time (the vine
  column judged 28 then 50 ms, the 507 flywheel 56 then 29): the trial's probes at the page's opening measured its own
  work. Auto now waits for the page to be quiet, drops a first round and takes the median of 3 warm probes; three runs
  gave the same verdicts.
- **The breakdown's frame column counts two pictures**: its scratch loop gave the plan to the view (`show`, which draws
  the canvas) just before timing the offscreen frame, so the fence waited for both. Auto's own probe times the offscreen
  frame alone: the 507 flywheel 25 to 28 ms in all (frame about 15 to 18) against the breakdown's 41 to 54. The ranking of
  the costs holds (the GPU is the cost); the frame of one picture is about half the column's figure. The façade (judged 56
  in every run, 109 to 113 in the breakdown) is the largest gap.

- The 96/97 target of XV-24 is not met on this GPU: Booleans of several operands (the 507 samples, the TV stand) take
  47 to 165 ms a value, past the 35 ms bar. The bar or the target needs the owner's decision.
- The helix's slow GPU mode (#683) can send a part to the mesh for the page's life.
- The menu count in testEditorAuto reads `editor/samples.ts` and its documents, as testRaysCoverage does (the milestone's corpus), not the frozen fixtures.
