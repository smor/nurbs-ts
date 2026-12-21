---
phase: 01-view-adapters
plan: 01
status: built, awaiting review
requirements: [XV-01, XV-02, XV-03, XV-04]
---

# Plan 01-01 summary: view adapters, the overlay layer and the View menu

Built as planned, in one commit on `claude/650-view-adapters` (stacked on slice 0, `claude/vue-exacte-plan`).

## What changed

- `packages/draw-three/src/ViewAdapter.ts` (types only) and `MeshAdapter.ts` (`meshAdapter`, `MESH_CAPABILITIES`).
- `packages/draw-three/src/View.ts`: `Drawing.project`, `size`, `onFrame`; the `CSS2DRenderer`, `labels` and
  `DrawingOptions.labelsClass` gone (the overlay draws the labels).
- `editor/overlay/`: `labels.ts`, `hover.ts`, `ViewMenu.tsx`; `editor/main.tsx` draws through `meshAdapter`, the View
  menu and the shading menu sit in `.view3d .view-tools`.
- `scripts/check-layers.mjs`: the overlay's rule (narrowing); `test/testLayers.cjs` covers it.
- Tests: `packages/draw-three/test/testViewAdapter.cjs` (new), `test/testEditorView.cjs` (new), `testDrawThree.cjs`
  (the shelf's labels through the overlay, compared string for string with main's CSS2DRenderer; picks through the
  adapter); `test/testEditorWires.cjs` ("renders texts as text") reads the labels' `textContent` in
  `editor/overlay/labels.ts`, where they moved, and refuses any HTML markup sink in the overlay's files.
- Docs: `docs/architecture.md` ("View adapters and the overlay layer"), `docs/packages.md`.

## What ran (before the gate)

- `testDrawThree.cjs`: 6 passing; wall bracket, lit face, cup in its looks, previews, shelf: 0 differing pixels each
  against the frozen copy of main's drawing; the shelf's 4 labels have the same boxes (unrounded), transform, origin,
  z-index and display as main's.
- `testViewAdapter.cjs`: 3 passing; the mesh adapter's labels within 4.32e-5 px of the spec's own projection (bound 0.5).
- `testEditorView.cjs`: 3 passing; 30 hover pixels name what main's pick names (6 faces, 16 on nothing).
- `testEditorShading.cjs`, `testEditorGpuPreview.cjs`: pass unchanged.
- `testLayers.cjs`: 42 passing.

## Before and after pictures

`node scripts/check-page/screens.mjs --app editor --before <base> --out <dir>`, this commit's editor against its base
`claude/vue-exacte-plan` (9e8f8b2e) built in a temporary worktree, every editor sample in Chrome Headless Shell on
SwiftShader (1024 by 768, the 3D view alone, what lies over it hidden as the check page does): 16 of 16 samples,
0 differing pixels each: Art nouveau vase; Vine column; Fern sprout; Tulip lamp; Helix frames; Sketched plate; Sketched
plate with one more segment; Pottery of ancient Italy, by period and form (the shelf, with its 19 row and column labels
now drawn by the overlay); Wall bracket, with options; Batten bracket; TV stand Vivatech; Box less a cone, rounded;
Crank and connecting rod; 507: flywheel with a pin; 507: six windows; 507: rim and spoke. 10 minutes in all. The View
menu lies over the view and is hidden in these pictures, as the shading menu is.

## Not done here (follow-ups)

- The viewer, the playground and the check pages do not draw through `ViewAdapter` yet; the overlay moves to a package
  when a second app takes it.
- The GPU preview (`editor/gpuPreview.ts`) becomes the "Rays" adapter in phase 2.
