# Phase 7: Auto by default — Context

**Issue:** #650, slice 7. **Requirements:** XV-24, XV-25, XV-26. **Depends on:** phase 6 (`claude/650-shelf`, 7b093cc1
when this phase started; slice 6 still takes additive commits, merged in with `--no-ff` when the coordinator says).
**Gathered:** 2026-12-21.

## The owner's decisions this phase rests on

- 2026-12-20 (#650): "Auto" is the default adapter at the end: rays when the GPU can trace them, generic counting for a
  part with no formula (slice 8; the mesh until then), the mesh on a software GPU. The switch is a menu in the overlay
  layer, like Blender's Viewport Display: Auto, Rays, Mesh. No slowdown (#371). Exact geometry first.
- 2026-12-19 (#640): a verdict is asked for per object; expensive meshes are made only when something asks for them.
  This slice takes only #640's view-mesh part (slice 7's text in #650: "a mesh only for export, printing and the
  verdict, per part"). The document-level verdict, the check nodes and the samples' checks are #640's own milestone and
  are not touched: the verdict line and its analysis mesh stay exactly as on main.
- 2026-12-21: a PR's base is `main`; its body names the PRs that merge first.

## What is there at the start (slice 6's tip)

- `editor/main.tsx`: the View menu offers Mesh and Rays (`viewId` "mesh" by default); `Viewport` makes the mesh drawing,
  `meshAdapter`, `raysAdapter` (with the software renderer read once from the drawing's context) and `RaysFeed`.
- `editor/rays.ts` `RaysFeed.update( on, shelf )`: under Rays, plans the shown result's tree (preview engine), shows it,
  dresses it, measures its volume; draws a slow drag value by value; the shelf in one plan.
- The editor's evaluate requests always ask the view mesh (`refine` reply; the `editing` profile, `brep : true`), also
  under Rays, where it is drawn only where the rays fall back. The engine already honours a request's
  `quality : { meshes : { view : null } }` (`Quality`, #476): no `refine` reply, the exact result unchanged.
- The spike's test waivers (`SOFTWARE_RAYS_WAIT` in `testEditorGpuPreview`/`testEditorShading`, the WebGL denial in
  `testEditorDev`, the revolution membership at 1.2e-7 in `testPreviewTree`) were never ported: `grep` finds none on this
  branch, and `testPreviewTree` holds membership at 1e-9. XV-26 is a check that they stay out with Auto the default.
- Latencies by hand on a real GPU (slices 4 to 6): vine column about 25 ms, fern sprout about 25 to 29, helix tube 30 to
  35 with a slow mode of 60 to 86 ms in some runs (#683, seen on slice 5's base too), krater about 35 to 36 (slice 4).

## Decisions for this phase

- **D-01. One branch, three plans, one PR.** `claude/650-auto` on slice 6's tip: 07-01 how Auto decides (the chooser and
  the measures on the device), 07-02 Auto in the editor (default, menu, view mesh only where the mesh is drawn), 07-03
  the checks by hand on a real GPU, the docs and the summary.
- **D-02. Auto decides per part, by measuring on the device.** A part is keyed by its plan's program key (`RayData.key`:
  its tree's structure, not its values; the shelf is one part). For each key, a latency estimate in ms "from a slider's
  input to the new picture": the preview engine's round trip for the part's tree, plus planning it on the page, plus the
  GPU's time to draw its picture at the drag's pixel ratio (1 device pixel per CSS pixel), timed offscreen from the draw
  to a fence the GPU signals (`RayView.frameTime`). During a drag drawn by rays, each value's real latency (from the
  input to the fence after its picture) is a sample too, one in flight at a time.
- **D-03. The bar, with hysteresis, never flapping (#683).** Named in `editor/auto.ts`: `AUTO_BAR_MS` 35 (XV-16's bar),
  `AUTO_LEAVE_MS` 45 (the spike's krater bar), `AUTO_PROBES` 3, `AUTO_WINDOW` 7, `AUTO_LOST_LIMIT` 2. A new key is on
  trial (drawn by rays) until `AUTO_PROBES` samples: their median at or under `AUTO_BAR_MS` makes it "rays", above makes
  it "mesh". A "rays" key goes to "mesh" only when the median of its last `AUTO_WINDOW` samples passes `AUTO_LEAVE_MS`.
  "Mesh" is final for the key for the page's life: a part changes its way of drawing at most once, so a GPU that drops
  in and out of a slow mode (#683) cannot make it flap. A key whose shader does not compile is "mesh" at once. Each
  number is a measured median, never the part's reported volume or any mesh measure (#612).
  **Changed after the review, 2026-12-21:** `AUTO_LEAVE_MS` is dropped. The trial (probes plus the median margin, 10 ms)
  gives the starting view; then the median of 7 real drag latencies, at most 3 from each drag (`AUTO_DRAG_SHARE`), so from 3 drags or more (`AUTO_DRAGS`) and no drag holding a majority, is
  judged against `AUTO_BAR_MS` itself. With the mesh final, the bar cannot flap and needs no hysteresis.
  An estimate within `AUTO_TRIAL_BAND_MS` (8 ms, 18 less 10) past the bar starts on rays, pending its drags' verdict.
- **D-04. A lost context falls back and retries, never an empty view.** A loss shows the mesh at once (the Rays
  adapter hides its canvas, as today) and asks the view mesh for the part (D-06); once restored, the part is drawn by
  rays again. `AUTO_LOST_LIMIT` losses of the same key (slice 6's 73-pot compile on a real GPU) make it "mesh".
- **D-05. Auto as a view adapter of the editor.** `editor/auto.ts` holds the chooser (pure, Node-testable) and
  `autoAdapter( mesh, rays, state )`: id "auto", label "Auto"; its pick, capabilities and words are those of the way the
  part is drawn now (the rays' or the mesh's). The View menu lists Auto, Rays, Mesh, Auto checked by default, and under
  Auto names how the view is drawn now and why ("By rays", or "The mesh: <reason>") in its panel. No note is laid over the
  view under Auto (falling back is Auto's normal work, not a warning); Rays keeps its note.
- **D-06. A view mesh only where the mesh is drawn (#640, XV-25).** Under Auto, an evaluate request asks no view mesh
  (`quality : { meshes : { view : null, brep : false } }`) when Auto expects the rays to draw that output (or the shelf):
  a GPU, no loss, the output's last plan drawn and its key not "mesh", no previewed value drawn beside it. The analysis
  mesh (the verdict's), the verdict and the exact result are unchanged; the STL is meshed by its own export request, as
  on main. When Auto stops expecting rays for a result that came without a view mesh (a part not drawn by rays, a key
  turned "mesh", a loss, a previewed value), the editor asks it once by sending the same document again (the model's
  cache makes it a mesh, not a build); once per document and output, so a view mesh that cannot be built is not asked
  in a loop. On a software GPU and under Mesh and Rays, requests are as today.
- **D-07. Previewed values keep the mesh under Auto.** The Rays adapter cannot draw previews (`previews : false`) and its
  canvas covers the mesh drawing's; so that nothing of main is lost, Auto draws a part with previewed values beside it
  as the mesh (the helix frames sample). The reason is named in the menu.
- **D-08. The box the looks are placed in, without a view mesh.** Under Auto with no view mesh, a part's looks are placed
  in its exact box (`RayPlans.box`, within 0.05 mm of the built part's, XV-21) instead of the view mesh's box (within
  0.1 mm); a shelf piece the same, from its leaves' exact boxes.
- **D-09. The readout.** Under Auto with the part drawn by rays and no view mesh, the mesh line says so: "Drawn by rays
  from the exact formulas: no view mesh is made; the STL is meshed from the exact faces when asked." (instead of
  "meshing the exact faces…", which would never end).
- **D-10. The editor count by hand, the gate on the plans and the chooser.** The gate's Chrome draws on SwiftShader,
  where Auto draws the mesh (by decision). The gate checks: the chooser and the request rule (Node, with a local engine:
  zero `refine` replies at rest, one after a fallback, STL bytes and verdict the same), Auto's real frame timing and
  decisions on SwiftShader (the Rays adapter's page), the editor on SwiftShader under Auto (default, menu, mesh, view mesh
  asked, page responsive, STL and verdict as main), and the count of the menu's parts Auto draws by rays given a GPU
  (Node, real plans, D-07's rule). The editor count on a real GPU is a tool run by hand
  (`tools/exact-view/auto.cjs`), as phase 3's was (D-05 there), its numbers in the summary. The corpus is phase 3's: the
  menu's 97 parts (the issue's "176 of 178" names no list, 03-SUMMARY).

## Out of this phase

- #640's check nodes, toggles and the document-level verdict's removal (its own milestone, with an open question).
- Generic counting (slice 8): a part with no formula keeps the mesh under Auto.
- The shelf's drag by rays, the plan in the worker (later).
