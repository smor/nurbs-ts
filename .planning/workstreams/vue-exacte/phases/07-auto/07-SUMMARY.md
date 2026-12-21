# Phase 7 (slice 7 of #650): Auto by default: summary

Built on 2026-12-21 on `claude/650-auto`, from slice 6's local tip 7b093cc1, then merged with slice 6's final tip
d028e6ab (PR #698, which holds main at f40bdf10 with slice 5, #694). Three plans: 07-01 how Auto decides, 07-02 Auto in
the editor, 07-03 measured by hand on a real GPU. The gate has not run yet (the coordinator's lock decides when).

## What the owner sees

- The View menu lists Auto, Rays and Mesh; Auto is chosen when the editor opens. Under Auto the menu's panel says how
  the view is drawn now: "Drawn by rays, from the exact formulas: about 27 ms from a value to the picture here (the bar
  is 35 ms)", or "Drawn as the mesh: " and why (past the bar, previewed values, a shader that did not compile, a lost
  context, a software GPU). No note is laid over the view under Auto.
- Where the rays draw, the readout says "Drawn by rays from the exact formulas: no view mesh is made; the STL is meshed
  from the exact faces when asked". STL export and the print verdict are as on main.

## How Auto decides, per part

A part is its ray plan's program key (its tree's structure; the shelf is one part). On trial, it is probed 3 times as a
drag draws a value (the preview engine's warm round trip for its tree, the plan, the GPU's frame offscreen to a fence)
plus a 10 ms margin for what a drag adds; the median at or under 35 ms keeps rays, else the mesh. During a drag by rays
each value's input-to-fence latency is taken; the median of the last 7 past 45 ms sends it to the mesh. The mesh is final
for the page's life (no flapping, #683). A shader failure keeps the mesh; a lost context falls back and retries, twice.
Previewed values keep the mesh. A program compiling past 1.5 s gets its view mesh asked, so the analysis mesh never
stands in for long.

## The numbers (a recent laptop GPU, 1280 x 800 at scale 2, by hand)

| What | Measured |
|---|---|
| The menu under Auto (`tools/exact-view/auto.cjs`) | **10 of 97 outputs drawn by rays.** Rays: vase 21 ms, vine column 28, fern 27, tulip 20, sketched plate 31, wall bracket 15, batten bracket 32, crank flywheel 13, connecting rod 19, rim and spoke 26. Mesh: the pottery's shelf (73 outputs, 116 ms; its frame alone 76 ms), the helix frames (previews), the sketched plate with one more segment (39), the TV stand's four outputs (49 to 165), the 507 flywheel's three (56 to 82), the six windows' five (47 to 106). |
| Auto's estimate against `latency.cjs` under Rays | vine 27 against 23.5 (median of 46 drags), fern 25 against 25.5, helix tube without previews 24 against 32.5 |
| View meshes at rest | 0 for most parts drawn by rays; 1 where the first compile ran past 1.5 s (sketched plate, batten bracket, connecting rod, rim and spoke) |
| The Node count of the menu (testEditorAuto, no GPU) | 96 of 97 plannable and not kept for previews |

## Tests

Run one at a time on the merged tree: see the final report. SwiftShader frames (testRayDraw): about 10.6 ms at 160 x 120,
115 ms at 640 x 480.

## Open

- The 96/97 target of XV-24 is not met on this GPU: Booleans of several operands (the 507 samples, the TV stand) take
  47 to 165 ms a value, past the 35 ms bar. The bar or the target needs the owner's decision.
- The helix's slow GPU mode (#683) can send a part to the mesh for the page's life.
- The menu count in testEditorAuto reads `editor/samples.ts` and its documents, as testRaysCoverage does (the milestone's corpus), not the frozen fixtures.
