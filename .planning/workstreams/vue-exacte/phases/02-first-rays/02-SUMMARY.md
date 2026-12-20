---
phase: 02-first-rays
plans: [01, 02]
status: built, awaiting review
requirements: [XV-05, XV-06, XV-07, XV-08, XV-09, XV-31]
---

# Phase 2 summary: first rays

Built in two stacked commits, one per PR (D-01):

- 02-01 on `claude/650-first-rays` (on `claude/650-view-adapters`, #653): the ray caster's plan (`RayPlans`,
  `Canonical.hits`), its TypeScript twin and the ray view (`createRayView`). Nothing the owner sees.
- 02-02 on `claude/650-rays-adapter` (on 02-01): the Rays adapter (`raysAdapter`, `softwareRenderer`), "Rays" in the
  View menu, the fallbacks and the note over the view.

## What changed in 02-02

- `packages/draw-three/src/RaysAdapter.ts` (new): the ray view's canvas laid over the mesh drawing (`.rays-view`, no
  pointer events), repainted after each drawing frame that moved the camera or the size, and at the next animation
  frame for a face lit by the hover. The mesh stands in, and `fallback()` says why, on a software GPU (read once, when
  Rays is first chosen; no canvas is made), for an operand with no formula, on the shelf, with no WebGL 2 or a lost
  context, and while a new tree's program compiles.
- `ViewAdapter.fallback()` (new member; the mesh adapter answers null).
- `editor/rays.ts` (new): the plan of a result's document (`Graph.previewTree`, `RayPlans.plan`). `editor/main.tsx`:
  both adapters offered; each request under Rays keeps the document it was built from; the hover asks the active
  adapter; choosing Rays sets the shading to Studio; the note `.view-note`.
- Tests: `test/testRaysAdapter.cjs` (new, its page `packages/draw-three/test/raysAdapter.ts`), `test/testEditorView.cjs`
  (two adapters in the menu; the editor under Rays on SwiftShader).
- Docs: `docs/architecture.md` (the Rays adapter, its limits), `docs/packages.md`.

## What ran (SwiftShader, the gate's device)

- `testRaysAdapter.cjs`, 3 passing: told the renderer is SwiftShader, no canvas and the words "the GPU is emulated in
  software here (SwiftShader): …"; an extruded sketch and a round each fall back with their feature named; the
  screenshot while the shader compiles is the mesh's (0.000 % of pixels differ), the rays reach the screen in 2.5 s;
  the pick grid (32 by 24 = 768 pixels): 768 named the same face as the mesh pick (11 faces), 0 differ on the outline,
  0 elsewhere.
- `testEditorView.cjs`, 4 passing: the menu lists Mesh and Rays; under Rays the note reads "Rays: the GPU is emulated
  in software here (SwiftShader): a picture by rays would hold the page up for seconds, so the mesh is drawn", no rays'
  canvas, the page answered in 3 ms and the hover named a face in 21 ms.

## What ran on the Mac's GPU (ANGLE on Metal, Apple M5; by hand, not in the gate)

- `testRaysAdapter.cjs`'s pick grid: 768 of 768 pixels name the same face; the program reached the screen in 31 ms
  (the driver had it cached).
- The editor on the wall bracket at 1280 by 800, device scale 2 (a scratch script after the spike's `latency.cjs`,
  draws counted on each canvas): the first rays picture 27 ms after choosing Rays. A slider dragged in 12 steps (width
  60 to 80 mm and back): input to the GPU preview's picture 2 to 17 ms, median 16 ms (one frame), both ways; the rays
  follow the exact result after the release: 816 ms for 80 mm (a new build), 36 ms back at 60 mm (the build cached).
  **The bar for later slices**: during a drag the picture follows in one frame (16 ms), drawn by the Blister preview;
  slice 4 draws the drag by rays and must not be slower.

## Not tested

- The rays drawing during a drag: by design (D-06) they follow exact results; the drag keeps the GPU preview.
- A lost and restored WebGL context under Rays (written, not exercised).
- Pictures on another GPU than the M5.
