# 03-04 summary: the viewer and the playground draw through the adapter (#195)

- BASE: origin/main 1247db4 (03-03 landed as PR #466, the same commit as PR #462 merged into #454's branch). Branch
  `claude/project-thread-krelqh` (the cloud session's branch name; the plan named `claude/195-viewer`). One PR, no split.
- **The owner's decision, 2026-12-15** (on #195): sections leave this plan; a later pull request brings them after a
  UI/UX pass on how an app offers them. Task 3's first half (Sections.ts, testDrawSections.cjs) is not built.
- Speed (Task 4 step 2) is not measured: #371, speed is proven every night.

## What changed

- `packages/draw-three/src/Stage.ts`, `Shading.ts`: `createStage( canvas, options )`, the viewer's and the playground's
  3D view moved as it was; `linearColor( css )`. The editor keeps `createDrawing`.
- `viewer/main.ts`, `playground/main.ts`: no three.js; `viewer/frame.ts`, `playground/frame.ts` (the cameras, plain
  numbers), `playground/stl.ts` (the STL). `scripts/three-imports.json`: `notYetMoved` is `{}`.
- Frozen copies: `packages/draw-three/test/legacy/{viewer,playground}.main.ts.txt` (main's main.ts at 1247db4, byte for
  byte), `frames.ts`, `stl.ts`; `packages/draw-three/test/support/apps.cjs` builds an app with either main.ts.
- docs/architecture.md (the adapter's section: interface, what each app keeps, limits, #389, one sentence on #390),
  docs/packages.md, test/README.md, legacy/README.md.

## Deviations from the plan

- One new entry point (`createStage`) beside `createDrawing`, rather than options grown on the editor's drawing: the
  editor's view (grid, shelf, labels, render on change) and the apps' (render every frame, camera light or sun, shadings)
  share little, and each stays a copy of what its apps drew.
- The frozen copy of the viewer and the playground is main's whole main.ts built in place of the app's, not a re-typed
  extract with a `faithful` proof: faithful by construction. Lines, Pick and Shadows live in Stage.ts, not their own files.
- The gate's pick grid is every 40 pixels on mug (a 16-pixel grid, 1849 clicks, named the same faces as main's at every
  click, but took 11 minutes in the cloud).
- 03-SUMMARY paperwork for 03-03 was not written; its PR body holds it (#462).

## Tests

- test/testAppsDraw.cjs: the viewer on boss2 (studio, zebra, horizontal 20 stripes, isophotes, studio), saddle (field,
  plain), baseMesh (thickness, plain), mug (by face, a face picked with its net, the pick grid, plain); the playground on
  vessel, pierced, vessel-fdm. Every picture 0 differing pixels against main's.
- test/testAppsFrame.cjs: both cameras equal to main's to the bit on 42 cases each. test/testPlaygroundStl.cjs: STL
  bytes equal to main's on four meshes, normals unit and outward on a cube.
- Every viewer example (20) and playground sample (15), main's beside this tree's (screens.mjs `shoot`): 0 px each.
- Fresh review: pass; its small fixes made (comments of the frozen copies, the lines TSDoc, an empty surface has no
  bounds, `exposure` dropped, `dispose` frees everything).
