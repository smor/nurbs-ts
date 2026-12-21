# Phase 2: First rays — Context

**Issue:** #650, slice 2. **Requirements:** XV-05, XV-06, XV-07, XV-08, XV-09, XV-31. **Depends on:** phase 1
(`claude/650-view-adapters`, PR #653, stacked on #651).
**Gathered:** 2026-12-20, from #650, the harvest on #614 and the code at 2e9810b5 (phase 1's tip).

## What exists before this phase

- `Model.previewTree` (main, #497) already gives a part's operands and Boolean expression with no solid built and **no
  static flag**: leaves of kind box, cylinder, prism and the catalogue's cone, and unions, intersections and
  differences; anything else (a round, a shell, a primitive with no formula) is refused with its reason and feature.
  That is exactly phase 2's scope, so the tree is taken as it is (the spike's `Model.previewing` flag never reached main
  and is not brought here; its revolutions, tubes, extrusions and polyhedra are phase 3's).
- `Canonical` (main): the packed numbers and the membership formula of each shape (`insidePacked`), already held to the
  exact solids by `testPreviewTree.cjs` (10,000 points per shape, XV-05, and 2,400 points under transforms and nested
  differences).
- `PreviewPlans` and `createPreview` (main, #497): the GPU preview that rasterises each operand's display mesh and keeps
  the fragments on the part's boundary (Blister). Not a ray caster; it stays as it is, and the editor's drag preview
  (`editor/gpuPreview.ts`) keeps using it in this phase.
- Phase 1: `ViewAdapter`, `meshAdapter`, the overlay layer and the View menu (Mesh only).

## What the spike had (at `spike/vue-exacte-v1`) and how it is taken

- `PreviewPlans.plan( tree, { trace : true } )` and `TRACE_GLSL` (hits per shape, `previewResolve`): **ported** as a
  module of its own, `RayPlans`, cut to the four shapes, with a **TypeScript twin** of every step (`Canonical.hits`,
  `RayPlans.trace`, `inside`, `length`) that the spike lacked (its crossing test bisected the membership along rays; it
  never ran the hit functions). No islands, no data texture (phase 6), no looks (phase 5), no volume readout (phase 4).
- `RayPreview.ts`: **ported** as `RayView.ts` without looks, SVG, volume or data texture; the edge antialiasing stays
  written out (the Metal lesson), the background compile kept, and its race fixed (the spike's "drawn" could answer
  false between the swap and the fence).
- `editor/gpuPreview.ts` drew the rays always, with no fallback (the shortcuts "no fallback on a software GPU", "nothing
  on screen while a shader compiles", "the 3D view is only the rays"): **redone** as a Rays adapter beside the mesh
  adapter, behind the View menu.
- `window.__pickBoth` (`editor/main.tsx:725` at the tag): never reached main or this branch (checked: `grep -rn
  __pickBoth` finds nothing outside `.planning/`); the picks go through the adapter.
- `SOFTWARE_RAYS_WAIT` and the WebGL denial in `testEditorDev`: not brought; the fallback makes them needless.

## Decisions for this phase

- **D-01. Two stacked PRs.** The slice is too large for one reviewable PR (kernel, shader, adapter, editor). PR A
  (plan 02-01, branch `claude/650-first-rays`): the kernel's ray plans and their twin, the drawing package's ray view,
  and the tests that need no editor (crossings, volume, coverage in Chrome). Nothing the owner sees changes. PR B (plan
  02-02, branch `claude/650-rays-adapter`, on top): the Rays adapter, its fallbacks, "Rays" in the View menu, the editor
  specs, and the speed bar.
- **D-02. A module of its own, `RayPlans`,** beside `PreviewPlans`, rather than the spike's `trace` option on the
  Blister plan: the two plans share the membership GLSL (`PreviewPlans.GLSL`) and the expression writer, but a ray plan
  has no meshes, no tolerance and other outputs; one type per drawing keeps both readable.
- **D-03. Named tolerances.** The spike's literals become named constants with what they measure: `RAY_PARALLEL`,
  `RAY_QUADRATIC_FLAT` (Canonical), `RAY_HAIR_ABS`, `RAY_HAIR_REL`, `RAY_MAX_HITS` (RayPlans), written into the GLSL
  from the same numbers.
- **D-04. Face names in the plan.** `RayPlan.faces` names each leaf's faces as the built part does, so the drawing names
  what its pick finds without kernel code; the twin's names are tested against the built part's at the hit points.
- **D-05. The Rays adapter wraps the mesh adapter** (plan 02-02): the drawing keeps its camera, orbit controls, grid,
  previews and shelf; the rays' canvas is laid over it, takes no pointer events, and shows only once its program for the
  current part has been drawn (else the mesh stays on screen). It falls back to the mesh, saying why in the overlay, on a
  software GPU (detected once: the renderer's name through `WEBGL_debug_renderer_info`, SwiftShader, llvmpipe, softpipe,
  "Software", and a context refused with `failIfMajorPerformanceCaveat`), for a part with an operand not covered, on the
  shelf, and for a part the exact build would refuse. The detection is passed into the adapter by the editor, so a spec
  can draw rays on SwiftShader on purpose.
- **D-06. What Rays draws in this phase:** the document of the latest exact result, as it was sent (the rays follow the
  builds). While a slow slider is dragged, the GPU preview of #497 keeps its place over the view as on main. Drawing
  the rays during the drag, while the build runs, is phase 4's.

## Out of this phase

- The volume in the readout (phase 4: the twin's volume is tested here), looks, zebra and curvature under Rays (phase 5),
  the shelf by rays (phase 6), Auto (phase 7).
