---
gsd_state_version: "1.0"
milestone: exact-view-by-rays
milestone_name: Exact view by rays
status: phase 6 is PR #698; phase 7 (Auto by default) built on claude/650-auto, awaiting its review, then the gate and its PR (base main, after #698)
stopped_at: phase 7 built and measured on a real GPU (20 of 97 menu outputs by rays under Auto, three runs alike); phase 7b (Fast Booleans) added by the owner's decision of 2026-12-21; next, the fresh review of slice 7
last_updated: "2026-12-21T20:00:00.000Z"
last_activity: 2026-12-21
last_activity_desc: Phase 7 built; Auto keeps the 35 ms bar; the 96-of-97 count moves to phase 7b
progress:
  total_phases: 11
  completed_phases: 0
  total_plans: 5
  completed_plans: 5
current_phase: 7
current_phase_name: Auto by default
---

# Workstream State: vue-exacte

## Project Reference

See: `.planning/workstreams/vue-exacte/PROJECT.md` (created 2026-12-20) and #650.

**Core value:** an instant edit, drawn from the exact formulas, with nothing of main's mesh path lost.
**Current focus:** phase 2 (First rays, slice 2 of #650): two stacked PRs on top of #653, both built
(`claude/650-first-rays`, `claude/650-rays-adapter`; `phases/02-first-rays/02-SUMMARY.md`). Next: review, then phase 3.

## Phases 7c and 7d (2026-12-21)

**The owner's decision, 2026-12-21** (recorded in #650): a slice "One program for every part", phase 7c, right after 7b.
One generic program reads the part from a data texture (the tree, the leaves' kinds and their numbers), compiles once
and is kept in the browser's shader cache, so no first picture by rays waits on a compile; the specialised program
compiles in the background and takes over for drags, with the same picture and no drag slower (XV-37, XV-38). Phase 7b's
background swap (D-08) is its seed.

**The owner's decision, 2026-12-21** (recorded in #650): a slice "Previews over the rays", phase 7d, after 7c and before
8. The ray view shows everything a document can preview beside its solids (points, curves, meshes, surfaces, planes),
drawn over the ray picture and hidden by its per-pixel depth; Auto then no longer falls back to the mesh for previews.
Helix frames, the 97th menu output, which 7b left out (it keeps the mesh for its previewed values, not for its frame),
moves to 7d (XV-35, XV-36).

## Phase 7f built (2026-12-25), target not met

Built on `claude/650-shelf-gpu` (7e's tip merged at 63bbc01e), not pushed (`phases/07f-shelf-gpu/07f-SUMMARY.md`). One lever
landed: a revolution's segment is solved only where the ray meets its box (c966c259, its test moved into the band's
condition in 1d1cfa36 so that programs compile as fast as 7e's). The shelf's pictures are the same byte for byte on both
programs; its frame at the drag's ratio went from 15.3-17.4 ms to 13.0-13.1 (own program) and from 90.8 to 64.7
(generic). Levers A to C and F were measured and left out. But Auto's estimate of the shelf stays about 66 ms (the probe
and `auto.cjs`), so 23 of 97 by rays, as at 7e: most of the estimate is not the pots' rays. Whether a drag is slower is not settled: the TV support's and the vase's GPU times read higher in the drags and are measured again.

## Phase 7f planned (2026-12-24)

Planned on `claude/650-shelf-gpu` (from 7e's tip, db987851): `phases/07f-shelf-gpu/07f-01-PLAN.md`. The shelf's GPU frame
(17.6 ms) made cheaper with the picture byte for byte the same: first a measured split of the frame, then each island
listed per screen tile and each point judged by its island's own expression; ordering the islands front to back only if
the split calls for it. One question for the owner: may a shelf value redraw only the changed pots' region.

## Phase 7e built (2026-12-23, review fixed and levers tried 2026-12-24, the trial made honest 2026-12-25)

Built on `claude/650-shelf-bar` (base: 7c's tip, 65d7c4e7), not pushed (`phases/07e-shelf-bar/07e-SUMMARY.md`). The
shelf's plan is made in the preview worker, a shelf value uploads only its changed texels, the document goes to the
worker as a change of its text (the owner's decision of 2026-12-23), and the View menu renders again only when its words
change. The shelf's trial now pays what a value pays (the review's B1: the plan shown and uploaded, the pieces dressed,
the picture on the canvas at the screen's ratio, one sketch solved again by the engine's new `afresh`): 70 to 89 ms
(58 to 64 at 7c, whose trial timed an offscreen frame at the drag's ratio; 40 to 44 before the fix), 104 ms in
`auto.cjs`: 23 of 97 by rays, the target of 96 not met. Seeing the fence sooner was tried four ways and dropped (each slowed a single part's
drag); the trial and the drags poll it alike, as at 7c. The flywheel's first 0.5 ms was the GPU's state in each run: bisected
with a byte-identical copy of 7c's build as a control, the copy was the slower, and this tip equals 7c (5.55 ms). The GPU picture (22 to 68 ms on the canvas for the 73 pots) is slice 7f's.

## Phase 7c built (2026-12-23)

Built on `claude/650-one-program` (base: 7b's branch, PR #711), not pushed, gate not run
(`phases/07c-one-program/07c-SUMMARY.md`). One generic program draws every part's first picture with no compile; the
rays draw in two workers, the part's own program compiled and first drawn in the hidden one. Measures and limits in the
summary.

## Phase 7b built (2026-12-22)

Built on `claude/650-fast-booleans`, not pushed, gate not run (`phases/07b-fast-booleans/07b-SUMMARY.md`). The rays draw
in a worker (the owner's decision of 2026-12-22, D-09): the page's stall at a first picture fell from 3.7-7.6 s to
0.2-0.7 s. Under Auto, 23 of 97 outputs by rays: all but Helix frames (7d) and the pottery shelf (61-62 ms, its round
trip now the cost, not its frame). The 96 is not met; open.

## Phase 7b (2026-12-21)

Phase 7b is planned (`phases/07b-fast-booleans/`) and building on `claude/650-fast-booleans`: leaves culled per ray by
their boxes, and the root solver written out for its degree. A revolution's solver written out compiles about 2 s
longer, so its plan carries a second program, compiled in the background after the first picture and swapped in (D-08):
the first picture is never slower (#371).

## Phase 7 and 7b (2026-12-21)

Phase 7 (Auto by default) is built on `claude/650-auto` (`phases/07-auto/07-SUMMARY.md`), merged with slice 6's final tip
(PR #698). With the warm trial (XV-34, moved into slice 7 at the coordinator's request), Auto draws 20 of the menu's 97 outputs
by rays on a recent laptop GPU, the same in three runs; the Booleans of several operands that miss the bar miss it on
their GPU frame. **The owner's decision, 2026-12-21** (#650): keep the bar,
land Auto as built, and add phase 7b, Fast Booleans, before the milestone closes; the 96-of-97 count moves there; a
problem to solve, not a limit to accept. Next: the fresh review of slice 7, then its gate and PR (base main, #698 first).

## Current Position

Slice 0 is the harvest comment on #614 and this planning, in one PR (#651). Phase 1 is planned
(`phases/01-view-adapters/01-CONTEXT.md`, `01-01-PLAN.md`) and built on `claude/650-view-adapters`, stacked on slice 0's
branch (`01-01-SUMMARY.md` has what ran). A fresh reviewer gave pass with notes; a second commit fixes them (the
`project` contract says the camera as it is now, stale "labels" in the docs, the plan's `capabilityWords`, the open View
menu drawn above the Curvature note with a test, TSDoc on `HoverHost.onHover`). The PR is open, based on
`claude/vue-exacte-plan` (#651), labelled `coderabbit` (it changes a gate, the layers rule). Next: phase 2.

Phase 2 (`phases/02-first-rays/02-CONTEXT.md`, `02-01-PLAN.md`, `02-02-PLAN.md`) is split in two stacked PRs: 02-01, the
kernel's ray plans (`RayPlans`, `Canonical.hits`) with their TypeScript twin and the drawing package's `createRayView`,
nothing the owner sees; 02-02, the Rays adapter in the View menu with its fallbacks. Both are built (02-SUMMARY.md).
The bar for later slices, on a real GPU: during a drag of the wall bracket's width the picture follows in one
frame (median 16 ms, the Blister preview); the rays follow the exact result 36 to 816 ms after the release. A fresh
reviewer's blocking findings are fixed in a second commit on each branch (02-01: a shader that fails to compile is never
drawn, `RayView.failure()`; the shader's float32 depth held to the twin's ray for ray, 0.00005 mm measured, budget
0.001 mm; 02-02: theme colours, a note on a shader failure, the compile check always asserted, edits timed under Rays,
the View menu's own words), 02-01's fixes and slice 1's CodeRabbit fixes merged into 02-02's branch (02-SUMMARY.md). The
re-review passed both but for B4, now measured on the page's own thread (no long task after choosing Rays, once the
renderer's name is read from the mesh's context at start); both PRs are opened, stacked on #653, labelled `coderabbit`.

Phase 3 (`phases/03-all-shapes/03-CONTEXT.md`, `03-01-PLAN.md`, `03-02-PLAN.md`, `03-SUMMARY.md`) is built in two
stacked branches, not pushed: 03-01 (`claude/650-all-shapes`) extrusions, polyhedra and `Catalog.describe`, with slice
2's CodeRabbit fixes merged in, the extrusion's ray shift and one crossing kept once per face; 03-02
(`claude/650-revolutions`) revolutions and `testRaysCoverage.cjs`. The rays draw 92 of the menu's 97 parts; the 5 not
drawn are the pipes (vase, vine column, fern sprout, tulip lamp, helix frames), a plan still to make. Frames on a real GPU:
1 to 11 ms on simple parts, 33 to 51 ms on the pots, 61 to 71 ms on the TV support (03-SUMMARY.md has the table).

Phase 4 (`phases/04-instant-drag/`, 04-01..04-04 and `04-SUMMARY.md`) is built in two stacked branches on slice 3's tip,
not pushed: `claude/650-sketch-diagnosis` (the sketch package's reused diagnosis, and its chance checks reading each point
once) and `claude/650-instant-drag` (the preview engine, the drag drawn by rays, the volume by rays, the march's levers).
From a slider's input to the picture by rays on a real GPU: vine column 26 to 27 ms, krater 36, helix tube 40 to 41, fern
sprout 29, all within the bar (04-SUMMARY.md). Next: the gate on both tips, the rebase on slice 3's final branches, a
review, the PRs.

Progress: 4 of 8 phases built (not merged), 0 merged [████░░░░░░] 37%

Phase 6 (`phases/06-shelf/`, 06-01..06-03 and `06-SUMMARY.md`) is built on `claude/650-shelf`, on slice 5's local tip
caf5a63e (slice 5's newer tip to be merged in with `--no-ff` when the coordinator says): the shelf by rays, every output
in one plan in islands, its numbers in a data texture, exact boxes, a volume per pot. The shelf's trees after an edit:
median 14.4 ms in the editor's worker (bar 16). Open: the 73-pot coverage on a real GPU, and whether the helix's slow
latency mode comes more often on the branch (9 pairs, not settled).

## Accumulated Context

### Decisions

- 2026-12-20, the owner (#650): a milestone of its own; "Auto" the default at the end; #570 reframed; the switch a
  "View" menu in the overlay layer; one industrialisation at a time (#611); an autonomous run with stacked PRs, never
  merged by the agent.
- 2026-12-20, the owner (#650, slice 4): the `@nurbs-ts/sketch` option that reuses a diagnosis while a value moves may
  be added without asking, purely additive, in a PR of its own with its tests; altering existing behaviour is a "Stop
  and ask".

- 2026-12-20, phase 1: the interface `ViewAdapter` lives in `@nurbs-ts/draw-three` (types only); the overlay layer in
  `editor/overlay/`, held by `npm run layers` to the package's types, `react` and its own files; the labels' layer stays
  inside `.view3d .viewport` (the check page's pictures include it), the menus beside it in `.view3d .view-tools`.
- 2026-12-20, phase 2: the Rays adapter wraps the mesh drawing (it keeps the camera, the shelf and the previews); the
  rays follow exact results only, the drag keeps the GPU preview (D-06); the software GPU is detected once, when the
  editor's view is made (`softwareRenderer` on the mesh drawing's own canvas, `editor/main.tsx`), and no canvas is made
  there.

### Blockers / concerns

- Open kernel bugs a slice may meet: #612, #613, #633, #646.
- On a software GPU the spike's rays freeze the page about a minute per picture: phase 2's fallback must land before
  any spec opens "Rays" on headless Chrome.
- The spike's view shows nothing while a new shader compiles in the background (seen while taking the harvest's
  pictures: the bracket's first shot was an empty grid). Phase 2 keeps the mesh, or the last picture, on screen meanwhile.

## Session Continuity

Last session: 2026-12-20
Stopped at: phase 2 merged (#655 at 707bf42b); phase 3 built in four stacked branches (03-01 on claude/650-all-shapes,
  03-02 on claude/650-revolutions, 03-02b on claude/650-slope-aware-pixels, 03-03 on claude/650-pipes); next, the review
  of R1, R2 and the pipes, then the PRs to main (coderabbit suggested: kernel numerics)

## Slice 5 review fixes (branch claude/650-looks)

Resumed 2026-12-21: main (5feed14e) merged in, no conflict; B2's docs, B3 (compile measured, probes behind
RAY_CURVATURE, compiled only for Curvature) and the three notes done (05-SUMMARY.md, "Review fixes"). Then both slowdowns
traced (05-SUMMARY.md, "The two slowdowns, traced"): the krater's drag is even with slice 4 again (34.1 / 35.0 against
35.0 / 34.2 ms), its picture alone still 0.3-0.6 ms slower (three's lighting); the helix tube's first picture 0.07-0.24 s
slower (the same lighting's code); both a question for the owner. Re-review: B1-B4 confirmed fixed; the SVG frieze lost under a refused atlas fixed with
a spec, and notes a-e done (05-SUMMARY.md, "Re-review fixes"). The owner's decision, 2026-12-21 (#650): keep three's
physical lighting; the two costs are tracked in #688. Next: the gate, then the PR. Next: the reviewer's second look at B1-B4, then the gate. The history below is from the pause.

### At the pause

The owner paused the milestone. State of the fixes from slice 5's fresh review:

- B1 (the SVG atlas only grew): done, da515c27. Atlas keeps only the SVGs in use, bounded by SVG_AREA, plain bands if a
  canvas is refused; spec "edited 20 times".
- B2 (curvature's exact way not written): partly done, in the WIP commit. One-sided difference by an edge implemented
  and tested (spec "by an edge": 69 one-sided samples, 0 unknown); a concave bore added to the curvature spec (418
  concave samples, worst 0.2 % of the allowance). Remaining: the docs/architecture.md text (central differences at
  CURVATURE_STEP, O(h² κ²); limits: convex radii under about h, concave under h·√2; the exact way: the plan emits each
  leaf's shape operator, closed form for quadrics and the torus, the implicit's Hessian for formula leaves, Goldman,
  CAGD 22(7), 2005) and the SUMMARY's update.
- B3 (first program's compile time not measured): not done. Measure compile and frame time against 63debc4c on Metal,
  the krater too (a test document with a number node); if compile is slower, put the probe loop behind a define compiled
  only for Curvature.
- B4 (unnamed epsilon 1e-6 * h * h): done in the WIP commit (CURVATURE_DEGENERATE, with what it measures).
- Notes, not done: the measured worst mean gap and share beside LOOK_MEAN / LOOK_PIXEL_SHARE; the samples drawn at the
  160-vector budget; a faces key carried with the plan instead of JSON.stringify(data.faces) per plan.
- Note done in B1: the looks texture's width is checked against MAX_TEXTURE_SIZE (drawn plain, said once).
- For the PR and check page: the colour tests prove rays and mesh agree, not that a motif is right; mention the hover
  tint change (blue mix to warm multiply) and the RayView/Drawing API additions; the vase-in-Samples question stays
  with the owner. Specs run since the review: testRayLooks "no cap", "edited 20", "ten SVG", "curvature by rays" (both)
  pass; the full testRayLooks and the others were not rerun after B1/B2. No gate run.
