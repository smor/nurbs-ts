# Phase 1: Adapters and overlays — Context

**Issue:** #650, slice 1. **Requirements:** XV-01, XV-02, XV-03, XV-04. **Depends on:** slice 0 (PR #651).
**Gathered:** 2026-12-20, from #650, the harvest on #614 and main's code at 9e8f8b2e.

## What exists on main

- `packages/draw-three/src/View.ts`, `createDrawing( host, options )`: the editor's 3D view. One WebGL canvas, the room
  environment, the grid, orbit controls, the solid, the shelf, the previews, and the shelf's labels drawn by three's
  `CSS2DRenderer` into a `div.labels` it appends to the host after the canvas. Its interface is plain data (`Types.ts`),
  checked by `testDrawNode.cjs`.
- `editor/main.tsx`, `Viewport`: makes the drawing in `.view3d .viewport`, listens for `pointermove` on the canvas and
  calls `draw.pick` for the hover card, gives the shelf's labels to `draw.labels`. Beside the viewport, in `.view3d`, the
  React tree draws the shading menu (`select.shading`), the shading note, the GPU preview's badge and the hover cards.
- `editor/gpuPreview.ts` lays a second canvas over the drawing (#497) and reads `draw.currentCamera()`; it is phase 2's
  to turn into the "Rays" adapter, and is not touched here.
- The spike (`spike/vue-exacte-v1`) replaced main's view with the rays' canvas (`editor/main.tsx`, b6b019a0): the harvest's
  shortcut "The 3D view is only the rays", which this phase starts to redo by keeping main's view as an adapter.

## Decisions for this phase

- **D-01. The interface lives in `@nurbs-ts/draw-three`** (`src/ViewAdapter.ts`), as types only, with no three.js
  import. Why: the editor, the viewer and the check pages all reach the package already (it is the one place the apps
  draw through, `docs/packages.md`), its exported types are already held to plain data by `testDrawNode.cjs`, and the
  rays adapter of phase 2 will live in the same package (`RayPreview.ts` at the tag). A new package for one interface
  would add a workspace, a tsconfig and a layer rule for no gain yet.
- **D-02. The mesh adapter wraps `Drawing`** (`meshAdapter( draw )`, `src/MeshAdapter.ts`): `Drawing` gains `project`
  (a model point to the host's CSS pixels, computed as `CSS2DRenderer` computed it, to the bit), `size` and `onFrame`
  (called after each picture), and loses `labels` and the `CSS2DRenderer`: the labels move to the overlay. Nothing else
  of the drawing changes, so its pictures stay main's.
- **D-03. The overlay layer lives in `editor/overlay/`**, plain DOM (`labels.ts`, `hover.ts`) and React (`ViewMenu.tsx`),
  importing only its own files, `react`, and the package's types. `npm run layers` gains a rule that holds it so
  (narrowing only: no three.js, no value import of the drawing package, no other editor file). It moves to a package of
  its own when the viewer or a check page takes it (named in the plan as a follow-up, not done here).
- **D-04. Where the overlay's pieces sit in the page.** The labels layer stays inside `.view3d .viewport`, after the
  canvases, where `CSS2DRenderer` put it: the check page's pictures of the 3D view include the labels, and hide what lies
  over the view from outside (`screens.mjs` `hideOverlaps`), so moving the labels out would change the shelf's pictures.
  The controls (View menu, shading menu, notes, badge, cards) stay beside the viewport in `.view3d`, as the shading menu
  is today, in one `div.view-tools` row at its top right.
- **D-05. The "View" menu** is a `details` popover in that row, before the shading menu: "View: Mesh", and inside, the
  adapters the editor offers as radio buttons (only Mesh in this phase) and what the active adapter can do, read from
  its `capabilities()`. The shading menu's options come from the same capabilities (Studio, Zebra, Curvature for the
  mesh), so a menu offers only what the active adapter can do. This is the one visible change of the phase.
- **D-06. The pick goes through the adapter.** The hover is watched on the view's element (not the canvas) by
  `editor/overlay/hover.ts`, which asks `adapter.pick` and `adapter.unlight`; the GPU preview's rule (no pick while it
  stands over the view) is kept.

## Out of this phase

- The rays adapter, Auto, the software-GPU fallback (phase 2 and 7).
- The viewer and the playground (`createStage`) and the check pages do not draw through the adapter yet: the interface
  is where they can reach it; taking it is a later step (named in the plan's follow-ups).
- `editor/gpuPreview.ts` keeps reading `draw.currentCamera()` (phase 2 turns it into an adapter).
