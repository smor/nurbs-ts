# Roadmap: workstream `vue-exacte`, "Exact view by rays"

## Milestones

- 🚧 **Exact view by rays** - Phases 1-8 (GitHub milestone 7, #650, in progress)

## Overview

The phases are the slices 1 to 8 of #650 (slice 0, the harvest and this planning, is its own PR). Each slice is visible
end to end, lands as one or a few PRs stacked on the previous slice's, passes `npm run gate:fast` and a fresh reviewer
agent's verdict, and links a check page. The order is fixed: each phase depends on the one before. The harvest comment
on #614 names, for each phase, the spike's parts it takes and the shortcuts it redoes.

Spike pictures, drawn by rays at the tag on a hardware GPU. Only Markdown is kept on main (`.planning/README.md`), so
they are on the branch `archive/vue-exacte-harvest` (commit 2b19e295, on top of the tag):
[`wall-bracket.png`](https://github.com/smor/nurbs-ts/blob/2b19e29555dae5ba5cbb8bf99e276cf7add1a9e7/.planning/workstreams/vue-exacte/harvest/wall-bracket.png?raw=true), [`art-nouveau-vase.png`](https://github.com/smor/nurbs-ts/blob/2b19e29555dae5ba5cbb8bf99e276cf7add1a9e7/.planning/workstreams/vue-exacte/harvest/art-nouveau-vase.png?raw=true),
[`pottery-shelf.png`](https://github.com/smor/nurbs-ts/blob/2b19e29555dae5ba5cbb8bf99e276cf7add1a9e7/.planning/workstreams/vue-exacte/harvest/pottery-shelf.png?raw=true).

## Phases

- [ ] **Phase 1: Adapters and overlays** - one view interface, main's mesh view as its first adapter, the overlay layer, a "View" menu with Mesh; 0 pixel of difference
- [ ] **Phase 2: First rays** (built, awaiting review) - boxes, cylinders, prisms, unions and differences by rays; the mesh for a shape not covered and on a software GPU
- [ ] **Phase 3: Every shape of the spike** - extrusions, revolutions, tubes, polyhedra, sketches: 176 of 178 sample outputs by rays
- [ ] **Phase 4: Instant drag** - the preview while the build runs, the volume by rays, sketches solved in the worker
- [ ] **Phase 5: Looks by rays** - materials, motifs and SVG in the exact view's environment; zebra and curvature by rays
- [ ] **Phase 6: Shelf by rays** (built, awaiting review) - every output in one tree, exact boxes, a volume per part
- [ ] **Phase 7: Auto by default** - a mesh only for export, printing and the verdict; the spike's waivers removed
- [ ] **Phase 7b: Fast Booleans** - Booleans of several operands meet the 35 ms bar; 96 or more of the 97 menu outputs by rays under Auto
- [x] **Phase 7c: One program for every part** (built 2026-12-23, `claude/650-one-program`) - one generic program reads the part from a data texture, compiled once and kept in the browser's shader cache: no first picture waits on a compile; the specialised program takes over for drags
- [ ] **Phase 7e: The shelf by rays under the bar** - a shelf value uploads only what it changes, and its ray plan is built in the preview worker; 96 or more of the 97 menu outputs by rays under Auto (the target moved here from 7b)
- [ ] **Phase 7f: A cheaper picture for the shelf** - the shelf's GPU frame (17.6 ms for the 73 pots) made cheaper with the picture byte for byte the same: islands listed per screen tile, each island's own expression; 96 or more of the 97 menu outputs by rays under Auto (the target carried from 7e)
- [ ] **Phase 7d: Previews over the rays** - points, curves, meshes, surfaces and planes a document previews, drawn over the ray picture and hidden by its depth; Auto no longer keeps the mesh for previews
- [ ] **Phase 8: Generic counting** - operands with no formula drawn by counting (#618), rays keeping the fast path

## Phase Details

### Phase 1: Adapters and overlays
**Goal**: The 3D view draws through one interface (camera, pick, capabilities). Main's mesh view is its first adapter. An overlay layer in HTML, independent of any canvas, holds menus, shelf labels, hover cards, badges and notes. A "View" menu in it shows Mesh.
**Issue:** #650, slice 1
**Depends on**: slice 0 (this planning)
**Requirements**: XV-01, XV-02, XV-03, XV-04
**Success Criteria** (what must be TRUE):
  1. Every editor, viewer and playground picture is the same as main's, pixel for pixel (`testAppsDraw` and the drawing specs unchanged).
  2. The overlay reads only the adapter's camera, pick and capabilities; `npm run layers` shows it imports no three.js.
  3. The "View" menu opens in the overlay and lists Mesh, and only what the active adapter can do.
**Spike picture**: none; the target is main's own picture, unchanged.
**Plans:** 1 plan (`phases/01-view-adapters/01-01-PLAN.md`), built, awaiting review

### Phase 2: First rays
**Goal**: Under "Rays", boxes, cylinders, prisms, unions and differences are drawn by rays from their formulas. A shape not covered falls back to the mesh for its part; a software GPU falls back to the mesh, and the editor stays responsive.
**Issue:** #650, slice 2
**Depends on**: Phase 1
**Requirements**: XV-05, XV-06, XV-07, XV-08, XV-09, XV-31
**Success Criteria** (what must be TRUE):
  1. Membership: a point is in the closed form iff it is in the exact solid, to the form's tolerance (10,000 points per shape).
  2. Crossings: the first kept crossing along each of 2,000 rays lies on the built part's boundary, within 0.05 mm.
  3. Coverage: the wall bracket's ray picture and its built part's differ only on the outline, at most 1 % of its pixels.
  4. Fallback: on a software GPU the editor draws the mesh and the page never freezes (no task of 200 ms or more on its thread; it answers within 1 s while a build runs); a part with a fillet under "Rays" is drawn as its mesh, and the overlay says so; while a shader compiles, the mesh or the last picture stays on screen.
  5. The spike's debug hook `window.__pickBoth` is gone; tests pick through the adapter's `pick`.
**Spike picture**: [`wall-bracket.png`](https://github.com/smor/nurbs-ts/blob/2b19e29555dae5ba5cbb8bf99e276cf7add1a9e7/.planning/workstreams/vue-exacte/harvest/wall-bracket.png?raw=true) (the wall bracket under "Rays").
**Plans:** 2 plans, 2 stacked PRs (`phases/02-first-rays/`): 02-01 the ray caster's plan and drawing (`claude/650-first-rays`), 02-02 the Rays adapter in the View menu (`claude/650-rays-adapter`)

### Phase 3: Every shape of the spike
**Goal**: Extrusions, revolutions, tubes, polyhedra and sketched profiles are drawn by rays, so that 176 of the 178 sample outputs are.
**Issue:** #650, slice 3
**Depends on**: Phase 2
**Requirements**: XV-10, XV-11, XV-12
**Success Criteria** (what must be TRUE):
  1. Membership and crossings hold for each new kind; a revolution's band is stated as the form's tolerance, with its bound written in the test.
  2. Primitives say how they were made without a static flag (two described at once keep their own origins).
  3. The editor spec that opens every sample under "Rays" finds 176 or more of 178 outputs drawn by rays.
**Spike picture**: the shape of [`art-nouveau-vase.png`](https://github.com/smor/nurbs-ts/blob/2b19e29555dae5ba5cbb8bf99e276cf7add1a9e7/.planning/workstreams/vue-exacte/harvest/art-nouveau-vase.png?raw=true) (plain, its looks come in phase 5).
**Plans:** not planned

### Phase 4: Instant drag
**Goal**: A slider moves and the picture follows at once while the build runs; the readout shows the volume by rays; sketches are solved in the engine's worker, with no static flag.
**Issue:** #650, slice 4
**Depends on**: Phase 3
**Requirements**: XV-13, XV-14, XV-15, XV-16
**Success Criteria** (what must be TRUE):
  1. During a drag the preview follows the slider; once built, the result is the same as one built with no drag.
  2. Volume: the volume by rays is within 0.2 % of the exact volume (bracket, krater, a bored plate).
  3. No sketch is solved on the page's thread during a drag. The `@nurbs-ts/sketch` option that reuses a diagnosis while a value moves is additive and lands in its own PR, byte-identical without it (the owner's decision of 2026-12-20, comment on #650); altering an existing behaviour of the package is a "Stop and ask".
  4. No slowdown: from a slider's input to the new picture, krater about 45 ms, vine column about 35 ms, as the spike measured (`tools/exact-view/latency.cjs` at the tag).
**Spike picture**: [`wall-bracket.png`](https://github.com/smor/nurbs-ts/blob/2b19e29555dae5ba5cbb8bf99e276cf7add1a9e7/.planning/workstreams/vue-exacte/harvest/wall-bracket.png?raw=true), while a slider is dragged.
**Plans:** not planned

### Phase 5: Looks by rays
**Goal**: Materials, grain, bands, friezes, organic and SVG motifs are drawn by rays in the exact view's environment and the built part's frame; zebra and curvature are drawn by rays, so the shading menu comes back under rays.
**Issue:** #650, slice 5
**Depends on**: Phase 4
**Requirements**: XV-17, XV-18, XV-19
**Success Criteria** (what must be TRUE):
  1. Each leaf's colour is the one the exact part's looks give the faces it makes, and the ray picture's looks match the mesh view's.
  2. More than 8 SVG motifs in one document are each drawn.
  3. The shading menu shows Studio, Zebra and Curvature under "Rays", from exact normals.
**Spike picture**: [`art-nouveau-vase.png`](https://github.com/smor/nurbs-ts/blob/2b19e29555dae5ba5cbb8bf99e276cf7add1a9e7/.planning/workstreams/vue-exacte/harvest/art-nouveau-vase.png?raw=true) (the art nouveau vase, dressed).
**Plans:** not planned

### Phase 6: Shelf by rays
**Goal**: The shelf draws every output in one tree, each ray tracing only the islands it enters, from a data texture, with exact boxes and a volume per part.
**Issue:** #650, slice 6
**Depends on**: Phase 5
**Requirements**: XV-20, XV-21, XV-22, XV-23
**Success Criteria** (what must be TRUE):
  1. The pottery shelf (73 revolutions) is drawn by rays, each piece within the coverage rule.
  2. Each piece's box is within 0.05 mm of its built part's, so the layout matches the meshes'.
  3. Each part's volume by rays is within 0.2 % of its exact volume.
  4. The shelf's trees after an edit take 16 ms or less.
**Spike picture**: [`pottery-shelf.png`](https://github.com/smor/nurbs-ts/blob/2b19e29555dae5ba5cbb8bf99e276cf7add1a9e7/.planning/workstreams/vue-exacte/harvest/pottery-shelf.png?raw=true).
**Plans:** not planned

### Phase 7: Auto by default
**Goal**: "Auto" is the default adapter: rays when the GPU can trace them, the mesh on a software GPU. A mesh is made only for export, printing and the verdict, per part (#640). The spike's test waivers are removed.
**Issue:** #650, slice 7
**Depends on**: Phase 6
**Requirements**: XV-24, XV-25, XV-26, XV-34
**Success Criteria** (what must be TRUE):
  1. The "View" menu shows Auto, Rays and Mesh; Auto picks rays for every part that meets the bar (the count of 96 or more of the 97 menu outputs moved to phase 7b, the owner's decision of 2026-12-21 on #650).
  2. STL export and the print verdict work as on main; no view mesh is asked for at rest.
  3. No `SOFTWARE_RAYS_WAIT`, no WebGL denial in `testEditorDev`; the fallback test passes on a software GPU.
  4. Auto picks rays only for the parts that meet the 35 ms bar (phase 4, criterion 4: from a slider's input to the new picture); a part that misses it keeps the mesh under Auto. Phase 3 measured the vine column at about 174 ms a frame, the helix tube at about 182 ms and the fern sprout at about 111 ms on a real GPU (03-SUMMARY, speed): those keep the mesh until they meet it.
  5. Auto judges a part on its warm latency once the page is quiet (XV-34): a part whose warm latency is under the bar is drawn by rays on every load (`auto.cjs` three times).
**Spike picture**: all three pictures, under "Auto".
**Plans:** 3 plans, one PR (`phases/07-auto/`): 07-01 how Auto decides, 07-02 Auto in the editor, 07-03 by hand on a real GPU; built on `claude/650-auto`

### Phase 7b: Fast Booleans
**Goal**: Booleans of several operands meet the 35 ms bar, so that under Auto 96 or more of the 97 menu outputs are drawn by rays on a recent laptop GPU. The owner's decision of 2026-12-21 (#650): a problem to solve, not a limit to accept.
**Issue:** #650, slice 7b
**Depends on**: Phase 7
**Requirements**: XV-32, XV-33
**Success Criteria** (what must be TRUE):
  1. Under Auto, `tools/exact-view/auto.cjs` counts 96 or more of the 97 menu outputs drawn by rays on a recent laptop GPU (10 of 97 when slice 7 landed). The 97th, Helix frames, keeps the mesh for its previewed values, not for its frame: phase 7d draws it. (7b reached 23 of 97; the target moved to phase 7e with the shelf, #650 comment 7965809817.)
  2. No part is slower: every part's latency, from a slider's input to the new picture, is at most what it was before (`latency.cjs`, before and after alternated).
  3. The GPU frame of a Boolean of several operands at the drag's ratio meets the bar (07-SUMMARY, "Where the Booleans' time goes": the frame is 41 to 123 ms of the misses' time; the tree, the round trip and the plan are under 2 ms).
  4. The levers, by what the breakdown says they could win: cull per tile the leaves a ray cannot meet (most of the 507 parts' and the façade's frame); stop a ray once the Boolean's answer is settled (the assemblage's 34 windows); draw the drag's frames at a lower ratio (the frame divided by the ratio's square, a softer picture while dragging); then the volume pass, 5 to 11 ms a value, the next cost.
**Plans:** 1 plan (`phases/07b-fast-booleans/`): 07b-01, leaves culled per ray and the root solver written for its degree (a revolution's in a second program swapped in after the first picture, D-08)

### Phase 7c: One program for every part
**Goal**: One generic program reads the part from a data texture (the tree, the leaves' kinds and their numbers). It compiles once and is kept in the browser's shader cache, so every part's first picture by rays waits on no compile. The part's specialised program compiles in the background and takes over for drags, with the same picture, and no drag is slower. Added by the owner on 2026-12-21 (recorded in #650), right after 7b. Phase 7b's background swap (a revolution's first program, then its faster one, `RayView.kept`, 07b-CONTEXT D-08) is its seed.
**Issue:** #650, slice 7c
**Depends on**: Phase 7b
**Requirements**: XV-37, XV-38
**Success Criteria** (what must be TRUE):
  1. No shader compile between opening any menu output and its first picture by rays, measured cold (a fresh browser profile, after the generic program's one compile) and warm.
  2. The generic program's pictures are the specialised program's, byte for byte (a picture test per shape kind and on the shelf), and the swap between them shows nothing.
  3. No drag is slower: drags run on the specialised program once it is in, and Auto judges a part on the program it keeps (`latency.cjs` before and after, alternated).
  4. A second ray worker (the owner's decision of 2026-12-22, recorded in #650): a program's first draw, which compiles it and holds its context's thread (up to about 6 s on a recent laptop GPU with an empty shader cache), runs in a second worker on a hidden canvas of its own; once drawn, the page shows that canvas at a frame boundary, the pictures byte for byte the same, and drags go to it. On a fresh shader cache, a value dragged while the faster program's first draw runs is drawn as soon as one dragged after it (slice 7b's limit). In one worker this cannot work: a second context's first draw held the worker's thread 5.8 s (measured 2026-12-22). Looks, SVG motifs, data textures and the shelf are set up in each worker's context, and a lost context comes back in both.
**Plans:** 1 plan, built (`phases/07c-one-program/07c-01-PLAN.md`, summary `07c-SUMMARY.md`)

### Phase 7e: The shelf by rays under the bar
**Goal**: Under Auto, the pottery shelf (73 outputs, "Pottery of ancient Italy, by period and form") is drawn by rays: a shelf value uploads only what it changes (data textures, uniforms), not the whole plan of 73 pieces, and its ray plan is built in the preview worker, not on the page. Added by the owner on 2026-12-22 (#650, comment 7965809817), after 7c; the target of 96 of 97 (the owner's decision of 2026-12-21) moves here from 7b.
**Issue:** #650, slice 7e
**Depends on**: Phase 7c
**Requirements**: XV-32, XV-39, XV-40
**Success Criteria** (what must be TRUE):
  1. Under Auto, `tools/exact-view/auto.cjs` counts 96 or more of the 97 menu outputs drawn by rays on a recent laptop GPU (23 of 97 at 7c): the shelf's 73 with the 23 others; Helix frames is phase 7d's.
  2. The page builds no ray plan of the shelf: the preview worker answers a shelf's trees with its plan (a spec counts the page's `RayPlans.plan` calls: none on a shelf result or a trial round).
  3. A shelf value that changes one piece uploads only the texels it changes: the bytes handed to WebGL for the plan's textures are bounded by the changed span (a spec on SwiftShader), and the page sends the ray worker only the changed numbers.
  4. Pictures byte for byte as before (testRayShelfDraw, testRayDraw), volumes to the last bit.
  5. No drag is slower (#371): the vine 1.5–2.1 and 1.5–2.5, the TV support 2.5–3.5, the 507 flywheel lv 5–7, the shelf's trial and auto.cjs, 7c's tip against this phase in 3 alternated paced pairs.
**Plans:** 1 plan (`phases/07e-shelf-bar/07e-01-PLAN.md`)

### Phase 7f: A cheaper picture for the shelf
**Goal**: Under Auto, the pottery shelf is drawn by rays because its GPU frame costs less, not because anything is drawn worse. The frame at the drag's ratio (17.6 ms of GPU for the 73 pots at 7e) is cut by levers that change no byte of the picture: each pixel traces only the islands its screen tile can reach, and a point is judged by its island's own expression. The owner's decision of 2026-12-23 (#650, comment 8009140586): after sending only the changes, "a cheaper GPU picture comes after, if still needed". 7e left the shelf at 46 ms in `auto.cjs`, past the 43 ms band, so it is needed.
**Issue:** #650, slice 7f
**Depends on**: Phase 7e
**Requirements**: XV-32
**Success Criteria** (what must be TRUE):
  1. Under Auto, `tools/exact-view/auto.cjs` counts 96 or more of the 97 menu outputs drawn by rays on a recent laptop GPU, in three runs (23 of 97 at 7e); Helix frames is phase 7d's.
  2. The shelf's frame at the drag's ratio takes 10 ms or less of GPU time (timer queries), from 17.6 ms.
  3. The shelf's pictures (depth, normal, leaf, shaded) are byte for byte the same with the levers as without them, on its own program and the generic program, and the twin's first hit ray for ray; volumes to the last bit.
  4. No mesh in place of the rays, no lowered resolution or quality, no change of the bar, band or margin.
  5. No drag is slower (#371): the vine 1.5–2.1 and 1.5–2.5, the TV support 2.5–3.5, the 507 flywheel lv 5–7, the generic program's first picture, the shelf's trial and auto.cjs, 7e's tip against this phase in 3 alternated paced pairs.
**Plans:** 1 plan (`phases/07f-shelf-gpu/07f-01-PLAN.md`); one question for the owner in it (redrawing only the changed pots' region, not built without a yes)

### Phase 7d: Previews over the rays
**Goal**: The ray view shows everything a document can preview beside its solids (points, curves, meshes, surfaces, planes), drawn over the ray picture and hidden exactly by its per-pixel depth, so that Auto no longer falls back to the mesh for previewed values. Added by the owner on 2026-12-21 (recorded in #650), after 7c and before 8.
**Issue:** #650, slice 7d
**Depends on**: Phase 7c
**Requirements**: XV-35, XV-36
**Success Criteria** (what must be TRUE):
  1. Under Auto, `tools/exact-view/auto.cjs` counts Helix frames drawn by rays on a recent laptop GPU (the 97th output, kept on the mesh for its previewed values until now): 97 of 97 with phase 7b's 96.
  2. A picture test shows a point and a curve hidden behind a solid drawn by rays: the pixels where the solid's ray depth is nearer show the solid, the others the preview, from the ray picture's own depth, not from a mesh's.
  3. Every kind a document previews (points, curves, meshes, surfaces, planes) is drawn over the rays, each with a picture test; no part is slower (`latency.cjs` before and after, alternated).
**Plans:** not planned

### Phase 8: Generic counting
**Goal**: Operands with no formula (a fillet, a sweep) are drawn by counting (#618), the rays keeping the fast path.
**Issue:** #650, slice 8
**Depends on**: Phase 7
**Requirements**: XV-27, XV-28
**Success Criteria** (what must be TRUE):
  1. A filleted part and a sweep are drawn by counting within the coverage rule.
  2. A part with formulas only is no slower with counting in.
**Spike picture**: none (the spike drew no fillet); the target is the mesh view's picture of the same part.
**Plans:** not planned

## Progress

| Phase | Plans Complete | Status | PR |
|---|---|---|---|
| 1. Adapters and overlays | 1/1 | Built, awaiting review | - |
| 2. First rays | 2/2 | Built, awaiting review | - |
| 3. Every shape of the spike | 0/0 | Not planned | - |
| 4. Instant drag | 0/0 | Not planned | - |
| 5. Looks by rays | 0/0 | Not planned | - |
| 6. Shelf by rays | 0/0 | Not planned | - |
| 7. Auto by default | 3/3 | Built, awaiting gate and review | - |
| 7b. Fast Booleans | 1/1 | Built, not landed: 23 of 97 by rays (the shelf and Helix open); the rays in a worker; drags faster on every part | - |
| 7c. One program for every part | 1/1 | Built, not reviewed | - |
| 7e. The shelf by rays under the bar | 1/1 | Built, target not met: the shelf's trial, now paying what a value pays (its picture on the canvas at the screen's ratio, its upload, its dressing, one sketch solved again), 70 to 89 ms (58 to 64 at 7c, whose trial timed an offscreen frame at the drag's ratio), 104 ms in `auto.cjs`, 23 of 97 by rays (criterion 1 not met; the GPU picture is 7f's); the page plans no shelf (criterion 2 met); a value uploads only its changed texels, but the ray workers still get the whole plan (criterion 3 half met); the drags no slower than 7c's (criterion 5 met: the flywheel's first 0.5 ms was the GPU's state per run, a byte-identical copy of 7c's build as slow); the document goes to the worker as a change of its text; the View menu renders only on a change | - |
| 7f. A cheaper picture for the shelf | 1/1 | Built, target not met: the shelf's frame 15.3-17.4 ms to 13.0-13.1 (own program), 90.8 to 64.7 (generic), pictures byte for byte the same (a revolution's segment solved only where the ray meets its box); Auto's estimate of the shelf still about 66 ms, 23 of 97 by rays (criterion 1 not met; criterion 2, 10 ms, not met); no drag measured slower (criterion 5 met: the TV support and the vase measured again, 6 and 3 rotated rounds with a new-text control) | - |
| 7d. Previews over the rays | 0/0 | Not planned | - |
| 8. Generic counting | 0/0 | Not planned | - |
