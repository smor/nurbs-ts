# Requirements: workstream `vue-exacte`, "Exact view by rays" (#650)

**Defined:** 2026-12-20
**Core Value:** an instant edit, drawn from the exact formulas, with nothing of main's mesh path lost.

Taken from #650 (its "Wanted", "Tests", "How you'll check it" and "Acceptance"). The issue is the source of truth; a
requirement here never widens it. Each requirement names its slice (phase) and the test that proves it. The tests state
a geometric property and read the real output (AGENTS.md).

## Requirements

### Slice 1: adapters and overlays

- [ ] **XV-01**: The 3D view draws through one adapter interface: camera, pick, capabilities. Test: a unit spec drives a
  stub adapter and the overlay through the interface alone.
- [ ] **XV-02**: Main's mesh view is the first adapter, with 0 pixel of difference. Test: `testAppsDraw` and the editor's
  drawing specs pass unchanged, pixel for pixel against main.
- [ ] **XV-03**: An overlay layer in HTML, independent of any canvas, holds the menus, shelf labels, hover cards, badges
  and notes, and asks the adapter only for camera, pick and capabilities. Test: the editor specs find the same labels and
  cards, positioned from the adapter's camera, with no import of three.js in the overlay (`npm run layers`).
- [ ] **XV-04**: A "View" menu in the overlay layer lists the adapters the machine offers (Mesh in slice 1) and offers only
  what the active adapter can do. Test: an editor spec opens the menu and reads its entries.

### Slice 2: first rays

- [ ] **XV-05**: Boxes, cylinders, prisms, unions and differences are drawn by rays under "Rays". Test (membership): a
  point is in the closed form iff it is in the exact solid, to the form's tolerance, on 10,000 points per shape.
- [ ] **XV-06**: The first kept crossing along a ray lies on the built part's boundary. Test (crossings): 2,000 rays per
  output, within 0.05 mm, on the same operand.
- [ ] **XV-07**: Ray-picture pixels and the built part's differ only on the outline. Test (coverage): at most 1 % of the
  part's pixels, all within 2 px of an edge (`testAppsDraw`, `testPreviewDraw`), the wall bracket included.
- [ ] **XV-08**: A shape the rays do not cover falls back to the mesh, for that part; while a new shader compiles, the
  mesh (or the last picture) stays on screen, never an empty view. Test: a part with a fillet under "Rays" is drawn as
  the mesh, and the overlay says so; a spec reads the view's pixels before the first shader is ready and finds the part.
- [ ] **XV-09**: On a software GPU the editor draws the mesh and the page never freezes: its thread stays free to answer
  while the worker builds. Test (fallback): headless Chrome on SwiftShader opens the wall bracket under "Rays", and edits
  it; no task holds the page's thread for 200 ms or more, a round trip through the page right after each edit answers
  within 1 s, each edit's own result arrives (within 5 s), and the edits' median under Rays is at most Mesh's plus
  100 ms (the fallback costs nothing). The worker's build of the exact part is not the page's time.

- [ ] **XV-31**: The spike's debug hook `window.__pickBoth` is gone; tests pick through the adapter's `pick`. Test:
  `grep` finds no `__pickBoth`; the pick spec goes through the adapter.

### Slice 3: every shape of the spike

- [ ] **XV-10**: Extrusions, revolutions, tubes, polyhedra and sketched profiles are drawn by rays. Test: membership and
  crossings as XV-05 and XV-06 for each kind, a revolution's band stated as the form's tolerance with its bound.
- [ ] **XV-11**: The catalogue's primitives say how they were made (generatrix or profile) without a static flag. Test:
  two primitives described at once (two models, interleaved) give their own origins.
- [ ] **XV-12**: 176 or more of the 178 sample outputs are drawn by rays. Test: the editor spec that opens every sample
  under "Rays" counts the outputs drawn by rays.

### Slice 4: instant drag

- [ ] **XV-13**: While a slider moves the preview follows it while the build runs, and the built result is the same as
  one built with no drag. Test: `testEditorGpuPreview`'s drag spec, the digests compared.
- [ ] **XV-14**: The readout shows the volume by rays, within 0.2 % of the exact volume. Test (volume): on the bracket,
  the krater and a bored plate.
- [ ] **XV-15**: Sketches are solved in the engine's worker; no static `Model.previewing` flag. Test: the page's thread
  does no sketch solve during a drag (counted). The option of `@nurbs-ts/sketch` that reuses an earlier diagnosis while a
  value moves (the owner's decision of 2026-12-20 on #650, issuecomment-7877299837) is purely additive (an optional
  field, the default unchanged) and lands in a pull request of its own with its tests: without the option the result is
  byte-identical; with it the solved points are identical and the full solve diagnoses again. A change that alters an
  existing behaviour of the package is a "Stop and ask".
- [ ] **XV-16**: No slowdown against the spike: from a slider's input to the new picture, krater about 45 ms, vine
  column about 35 ms (the latency #650 and #614 quote, not the frame time). Test: the latency tool of slice 4 (from
  `tools/exact-view/latency.cjs` at the tag), before and after alternated, and the night's `speed:nightly`.

### Slice 5: looks by rays

- [ ] **XV-17**: Materials, grain, bands and friezes, organic and SVG motifs are drawn by rays in the exact view's
  environment and in the built part's frame. Test: each leaf's colour is the colour the exact part's looks give the faces
  it makes (copper handles, a glazed body, raw stoneware), and a pixel test against the mesh view's looks.
- [ ] **XV-18**: SVG motifs have no fixed cap (the spike's 8). Test: a document with more than 8 SVG motifs draws each.
- [ ] **XV-19**: Zebra and curvature are drawn by rays, so the shading menu comes back under "Rays". Test: the shading
  spec picks Zebra and Curvature under "Rays" and reads the exact normals' values at sample pixels.

### Slice 6: shelf by rays

- [x] **XV-20**: The shelf draws every output in one tree, each ray tracing only the islands it enters, its numbers in a
  data texture. Test: the pottery shelf (73 revolutions) under "Rays", coverage as XV-07 per piece.
- [x] **XV-21**: Each piece's box is exact (not from its control points), so the shelf's layout matches the meshes'.
  Test: every piece's box within 0.05 mm of the built part's.
- [x] **XV-22**: A volume per part on the shelf. Test: each within 0.2 % of its exact volume.
- [x] **XV-23**: Shelf trees after an edit in 16 ms or less (the spike's bar). Test: timed with slice 4's tool from
  `tools/exact-view/`, before and after alternated.

### Slice 7: Auto by default

- [ ] **XV-24**: "Auto" is the default: rays when the GPU can trace them, generic counting for a part with no formula
  (once slice 8 lands; the mesh until then), the mesh on a software GPU; the "View" menu shows Auto, Rays and Mesh. Test:
  Auto picks rays for every part that meets the 35 ms bar (the count of 96 or more of the 97 menu outputs moved to
  slice 7b, the owner's decision of 2026-12-21 on #650).
- [ ] **XV-25**: A mesh is made only for export, printing and the verdict, per part (#640); STL export and the print
  verdict work as on main. Test: the export and verdict specs pass under "Auto", and no view mesh is asked for at rest.
- [ ] **XV-26**: The spike's test waivers are gone: no `SOFTWARE_RAYS_WAIT`, no WebGL denial in `testEditorDev`, the
  membership tolerance stated as the form's own. Test: `grep` finds none; the specs pass on a software GPU.
- [ ] **XV-34**: Auto judges a part on its warm latency, once the page is quiet (the result built, its meshes uploaded,
  no compile pending): the first probe dropped, the median of 3 warm probes; a page never quiet within a bounded time
  keeps the view it has and the menu says the part was not timed. A part whose warm latency is under the bar is drawn by
  rays on every load. Test: testEditorAuto, an opening load (slow round trips and frames until quiet) never sends a part
  that is fast warm to the mesh; `auto.cjs` three times, the vase, the vine column, the fern and the tulip by rays each time.


### Slice 7b: Fast Booleans

- [ ] **XV-32**: Under Auto, 96 or more of the 97 menu outputs are drawn by rays on a recent laptop GPU. Test:
  `tools/exact-view/auto.cjs`, by hand (10 of 97 when slice 7 landed). The 97th, Helix frames, keeps the mesh for its
  previewed values: it moved from out of scope to slice 7d (XV-36).
- [ ] **XV-33**: A Boolean of several operands is drawn within the 35 ms bar: its GPU frame at the drag's ratio, the
  lever 07-SUMMARY's breakdown points to (the frame is 41 to 124 ms of the misses; tree, round trip and plan under 2 ms):
  cull per tile the leaves a ray cannot meet; stop a ray once the Boolean's answer is settled instead of walking every
  window of crossings; draw the drag's frames at a lower ratio; then the volume pass (5 to 11 ms a value), the next cost.
  No part is slower. Test: `latency.cjs` before and after alternated on the TV stand, the 507 flywheel and six windows.

### Slice 7c: One program for every part

- [ ] **XV-37**: One generic program draws every part from a data texture (the tree, the leaves' kinds and their
  numbers); it compiles once and is kept in the browser's shader cache, so no first picture by rays waits on a compile.
  Test: no shader compile between opening any menu output and its first ray picture, measured cold and warm (by hand on
  a GPU, and a page test counting the shaders handed to WebGL).
- [ ] **XV-38**: The part's specialised program compiles in the background and takes over for drags with the same
  picture; no drag is slower. Test: the generic and specialised pictures equal byte for byte (per shape kind, and the
  shelf); `latency.cjs` before and after, alternated.

### Slice 7e: The shelf by rays under the bar

XV-32 (96 or more of the 97 menu outputs by rays under Auto) moves here from slice 7b (#650, comment 7965809817).

- [ ] **XV-39**: A shelf value uploads only what it changes: the page sends the ray worker the plan's changed numbers
  alone, and the view writes only the changed texels of its data textures (the part's own and the generic program's),
  not the whole plan of 73 pieces. Test: a spec on SwiftShader counts the texels handed to WebGL for a shelf whose one
  piece changed (bounded by that piece's numbers), with the pictures byte for byte the same as a plan uploaded whole.
- [ ] **XV-40**: The shelf's ray plan is built in the preview worker, from the trees it has just made, not on the page:
  the page receives the plan (its numbers transferred) and builds none, at a shelf result and at Auto's trial rounds.
  Test: a spec counts the page's `RayPlans.plan` calls for the shelf (none); the plan equals the page's former one
  number for number; Auto's trial of the shelf on a real GPU (by hand, `tools/exact-view/auto.cjs`).

### Slice 7d: Previews over the rays

- [ ] **XV-35**: The ray view draws everything a document previews beside its solids (points, curves, meshes, surfaces,
  planes) over the ray picture, hidden exactly by its per-pixel depth. Test: a picture test with a point and a curve
  behind a solid drawn by rays (the solid's pixels where its ray depth is nearer, the preview's elsewhere), and one per
  kind.
- [ ] **XV-36**: Auto no longer keeps the mesh for previewed values: Helix frames, the 97th menu output, is drawn by
  rays. Test: `tools/exact-view/auto.cjs`, by hand, counts Helix frames by rays (97 of 97 with XV-32).

### Slice 8: generic counting

- [ ] **XV-27**: Operands with no formula (fillet, sweep) are drawn by counting (#618). Test: coverage as XV-07 on a
  filleted part and a sweep.
- [ ] **XV-28**: The rays keep the fast path: a part with formulas only is not slower with counting in. Test: timed as
  XV-16.

### Across the milestone

- [ ] **XV-29**: Every PR passes `npm run gate:fast`, a fresh reviewer agent's verdict and links a check page; nothing of
  the spike lands without its tests. Test: each PR body.
- [ ] **XV-30**: Manifold output and determinism hold: the exact result has the same digest whether previews were asked
  first, between two evaluations, or never. Test: `testPreviewTree`'s digest spec.

## Out of Scope

| Feature | Reason |
|---|---|
| Milestone 5's exact patches (#257, #543, #259, #379, #258) | they keep their order and become a fourth adapter later (the owner, 2026-12-20) |
| The other spikes (#622, #634, #639) | one industrialisation at a time (#611) |
| Fixing #612, #613, #633, #646 | kernel bugs of their own; a slice that meets one cites it |

## Traceability

| Requirement | Phase | Status |
|---|---|---|
| XV-01 to XV-04 | Phase 1 | Pending |
| XV-05 to XV-09, XV-31 | Phase 2 | Pending |
| XV-10 to XV-12 | Phase 3 | Pending |
| XV-13 to XV-16 | Phase 4 | Pending |
| XV-17 to XV-19 | Phase 5 | Pending |
| XV-20 to XV-23 | Phase 6 | Built (`claude/650-shelf`; XV-20's 73-pot coverage on a real GPU not run) |
| XV-24 to XV-26, XV-34 | Phase 7 | Built (`claude/650-auto`; the editor count by hand on a real GPU, 07-SUMMARY.md) |
| XV-33 | Phase 7b | Pending |
| XV-32, XV-39, XV-40 | Phase 7e | Pending |
| XV-37, XV-38 | Phase 7c | Pending |
| XV-35, XV-36 | Phase 7d | Pending |
| XV-27, XV-28 | Phase 8 | Pending |
| XV-29, XV-30 | every phase | Pending |

---
*Defined 2026-12-20 for #650, slice 0.*
