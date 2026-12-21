# Phase 3: Every shape of the spike — Context

**Issue:** #650, slice 3. **Requirements:** XV-10, XV-11, XV-12. **Depends on:** phase 2 (`claude/650-rays-adapter`,
PR #655, stacked on #654 → #653 → #651).
**Gathered:** 2026-12-20, from #650, the harvest on #614 (tag `spike/vue-exacte-v1`) and the code at 39766c21 (phase 2's tip).

## What exists before this phase

- `Model.previewTree` gives leaves of kind box, cylinder, prism and the catalogue's cone; any other feature is refused
  with its reason ("a extrude has no formula for a preview yet", 'the primitive "tube" has no formula for a preview
  yet'). Those words are also the GPU preview's toast during a drag ("No GPU preview while dragging: …").
- `Canonical.insidePacked` and `Canonical.hits` (membership and crossings by formula), `RayPlans` (the plan, the GLSL
  and its float64 TypeScript twin `trace`, `inside`, `length`), `RayView`, the Rays adapter and `editor/rays.ts`.
- Coverage today (a scratch count over the editor's 16 samples, 98 outputs, `Graph.previewTree` then `RayPlans.plan`):
  **4 of 98** drawn by rays. The rest: 73 pottery pieces (`profile/revolve` of sketched sections: segments and
  interpolating splines, i.e. `lathe`), four `freeform/revolve` (vase, vine column, fern sprout, tulip lamp: `revolve`,
  a loft of circles), six `profile/extrude` of sketches (sketched plates, TV stand), `freeform/pipe` (helix frames;
  also the vase's handles and the vine column's vines), the catalogue's `cylinder sector` and `tube` (507's wheels),
  and the editor's own sample, a round (never by rays: it waits for the exact part).

## What the spike had, and how it is taken

- **Regions** (`Canonical.ts:184` `packRevolution`, `packExtrusion`, `regionInside`): one packing for a planar region
  bounded by rational cubic Bézier segments, shared by extrusions and revolutions (finding 5). **Ported**, but its
  membership is redone: the spike bisected each crossing 24 times from 16 samples (2^-28 of a segment, the waiver of
  1.2e-7 mm, `testPreviewTree.cjs:221` at the tag) and could miss two crossings within one sample. Here every root of
  a segment's polynomial is found by **Yuksel's method** (C. Yuksel, "High-Performance Polynomial Root Finding for
  Graphics", Proc. ACM Comput. Graph. Interact. Tech. 5(3), HPG 2022): the roots of the derivative split [0, 1] into
  intervals where the polynomial is monotone, each holding at most one root, found by Newton's steps kept inside the
  bracket. No sample can miss a root, and the root is found to the float's precision, so the revolution's membership
  is held to the exact solid at 1e-9 like the other shapes: **no waiver**.
- **Revolution crossings** (`PreviewPlans.ts` `previewRevF`, sampled scans with slope tests and Illinois): redone as
  the roots of one polynomial of degree 6 per segment (the ray's distance to the axis squared at the segment's height,
  less the segment's radius squared, times W^2 and in the form that never divides by the ray's slope), by the same
  root finder. A near-level ray's two roots merge in float32; the root finder reports a critical point whose value is
  within rounding of zero as a touching root, and t then comes from the circle's quadratic on each half of the ray
  whose height agrees (findings 1 and 2 of #614: no kinked root function, the slope's turn found, not sampled).
- **Extrusions** (`Model.ts` `case "extrude"` at the tag): ported, profiles read and refused as `Extrusion.loops`
  reads them, placed on their plane; twisted or tapered extrusions stay refused.
- **Polyhedra** (`packPolyhedron`, `polyhedronInside`): ported with Newell's normal and the convex shortcut.
- **Tubes** (`TUBE_AT`, `TUBE_HIT`, `tubeDistance`): ported for pipes (`pipe`, `freeform/pipe`): sphere tracing on the
  distance to the spine (Newton from seeds), the segment lists per ray (finding 4), rational and polynomial spines
  compiled apart. The tube drawn is the ideal pipe (the disks square to the rail), which the built sweep fits within
  its own tolerance: that band is measured and stated.
- **How a primitive was made** (`Brep.ts:100` `BrepOrigin`, `Catalog.ts:69` `describe`, `Primitives.describing`, a
  static flag): **redone with no global state**: each catalogue entry is declared by what makes it (a prism of a
  profile, a revolution of a generatrix, a polyhedron, a box), and both `build` and `describe` come from that one
  declaration, so describing builds nothing and two descriptions at once cannot see each other.
- Static `Model.previewing` and the sketch diagnosis: not brought (slice 4). Sketches are solved where `previewTree`
  solves them today, on the page under Rays.

## Decisions for this phase

- **D-01. Two stacked PRs**, too large for one: 03-01 (branch `claude/650-all-shapes`): the root finder, regions as
  extrusions, polyhedra, the catalogue's declarations (prisms, polyhedra, boxes; revolutions declared too, drawn in
  03-02), sketched extrusions in `previewTree`. 03-02 (branch `claude/650-revolutions`, on 03-01): revolutions
  (`lathe`, `revolve`, the catalogue's turned primitives), tubes (`pipe`), the coverage count and the hard samples.
- **D-02. One region packing** for extrusions and revolutions (finding 5): per segment a box and the four homogeneous
  control points (16 numbers), the face indices four to a vec4; arcs and lines raised to degree 3 exactly.
- **D-03. The drag's GPU preview (#497) is unchanged**: `PreviewPlans` draws display meshes and knows the four first
  kinds; a leaf of a new kind carries the words the tree gave before (`ModelPreviewLeaf.meshless`), and
  `PreviewPlans.plan` refuses with them, so the toast during a drag reads as it does on main.
- **D-04. The crossing list is kept, not capped by a worst case.** A revolution's segment may cross a ray up to 6
  times in theory and an extrusion's up to 3, which summed over a vase's segments passes `RAY_MAX_HITS`; real rays
  cross a few. The list keeps the nearest crossings when it is full (the farthest dropped), the twin the same, and the
  plan's list length is the sum of the per-kind counts capped at `RAY_MAX_HITS`. A test counts the rays of each sample
  whose list ever filled.
- **D-05. Coverage corpus.** The spike's "178 sample and fixture outputs" names no list. This phase counts two corpora
  and says both: the editor's samples menu (16 documents, 98 outputs) and every `*.graph.json` under `editor/samples`
  and `test/fixtures`. The gate checks the plans (every output has a plan, or a Rays note naming why); the editor
  count is run on Metal by hand (the gate's SwiftShader falls back to the mesh).

## Out of this phase

- Sketches solved in the worker, the drag by rays, the volume in the readout (phase 4); looks (phase 5); the shelf
  and data textures (phase 6); Auto (phase 7). Twisted and tapered extrusions, part turns (`degrees` below 360),
  sweeps of profiles, offsets, rounds, shells and lattices stay refused, each with its words.
