---
phase: 07f-shelf-gpu
plan: 01
type: execute
wave: 1
depends_on: [07e-01]
files_modified:
  - src/model/RayPlans.ts
  - packages/draw-three/src/RayView.ts
  - packages/draw-three/src/RayWorker.ts
  - packages/draw-three/src/RayViewWorker.ts
  - test/testRayPlans.cjs
  - test/testRayShelfDraw.cjs
  - test/testRayDraw.cjs
  - docs/architecture.md
autonomous: true
requirements: [XV-32]

estimate:
  tasks: 6
  days: 2 (stop and report past 4)
  pull_requests: 1 (branch claude/650-shelf-gpu, base main, stacked on 7e's)
  confidence: low to medium (no measurement yet says how the 17.6 ms split; task 1 measures it before any lever is built)

must_haves:
  truths:
    - 'Every picture of the shelf (depth, normal, leaf and shaded) is the same, byte for byte, with the levers as without them, on the own program and on the generic program; the TypeScript twin gives the same first hit ray for ray (testRayShelfDraw on SwiftShader, testRayPlans in Node)'
    - 'Every volume is the same to the last bit (testRayShelfDraw, testRayDraw)'
    - 'A part that is not a shelf runs the same own program as at 7e (its GLSL text unchanged, a spec compares it)'
    - 'The shelf frame at the drag ratio takes 10 ms or less of GPU time, from 17.6 ms (timer queries, by hand)'
    - 'Under Auto, auto.cjs counts 96 or more of 97 on a recent laptop GPU, in each of three runs (by hand); Helix frames stays for 7d'
    - 'No drag is slower (#371): paced per-value traces, 3 alternated pairs, 7e''s tip against this phase (by hand)'
---

# Plan 07f-01: a cheaper picture for the shelf

## The goal

Under Auto, the pottery shelf (73 pots, one CSG tree in 73 islands) stays on the mesh. 7e brought Auto's trial down to
40–43 ms, inside the 43 ms band, but `tools/exact-view/auto.cjs` measures it at 46 ms, so only 23 of 97 menu outputs are
drawn by rays. What is left is mostly the GPU frame: 17.6 ms of GPU time at the drag's ratio (815 × 399), seen 20 to
24 ms after its draw. The owner's decision of 2026-12-23 (#650, comment 8009140586) says "a cheaper GPU picture comes
after, if the shelf is still past the bar". It is still past the bar, so this slice makes the shelf's picture cheaper
without changing one byte of it.

## Success criteria

1. Under Auto, `auto.cjs` counts **96 or more of 97** in each of three runs. Helix frames is left for 7d. So the shelf is
   under the 43 ms band in `auto.cjs`, and the aim is under the 35 ms bar.
2. The shelf frame at the drag ratio takes **10 ms or less** of GPU time (timer queries), from 17.6 ms. This is a guide:
   criterion 1 is the one that decides.
3. **Byte identity.** The shelf's depth, normal, leaf and shaded pictures are byte for byte the same with each lever as
   without it, on the shelf's own program and on the generic program. The twin's first hit is the same ray for ray. 0
   pixels may differ.
4. **Volumes are the same to the last bit**: each piece's volume by rays, and every part's.
5. **No mesh on screen instead of the rays.** No lowered resolution, antialiasing or quality. No change to the bar, the
   band or the margin.
6. **No drag is slower (#371).** Measured on the vine 1.5–2.1 and 1.5–2.5, the TV support 2.5–3.5, the 507 flywheel
   lv 5–7, the generic program's first picture, the shelf's trial and `auto.cjs`, with 7e's tip (db987851) against this
   phase. 7e's open flywheel slowdown (0.5 ms, cause not found) must not grow.

## Where the 17.6 ms go (read from the code, 2026-12-24; not measured yet)

Every pixel of the frame runs one full-screen fragment program (`RayView.ts`, `RAY_MAIN`). Each pixel traces a centre
ray. Where the leaf, the face or the depth changes across its 2 × 2 quad, it traces four more. It then lights each hit
with three's physical lighting. One shelf trace (`RayPlans.ts`, `ISLAND_TRACE_GLSL`) works like this:

- **The island loop, on every ray, background included.** `rayTrace` runs a slab test against all 73 islands' boxes, in
  plan order. Each test reads 2 texels (`previewDatum`) and does about 20 ALU operations: about 146 fetches and 1,500
  operations per ray. It skips an island only when the ray enters its box after the nearest hit found so far. With
  about 7 % of pixels on an edge (73 small pots, their rims and walls), the loop runs about 1.3 times per pixel. **This
  is the one cost every pixel pays.** On a frame that is mostly background, it could be a quarter to two fifths of the
  frame.
- **The point test, `rayInside`, one to three times per island the ray enters.** The shelf's own program writes 73
  falses into `bool x[73]` and sets the island's own leaf. It then evaluates the whole shelf's expression, a union of 73
  terms. Because the array is indexed at run time (`RAY_ISLAND_LEAF[k]`), it most likely sits in scratch memory. The
  generic program's `rayInside` is worse: it walks the whole postfix (145 operations, two texel fetches each) at every
  call. In both, the result is the membership of the island's own leaves. Every other leaf is false, and a CSG form
  whose leaves are all false is empty.
- **A pot: one revolution leaf with about 67 meridian segments.** A ray that enters a pot's box tests each segment's
  bounding band (1 fetch and about 15 operations), then solves a degree-6 polynomial for each segment the band lets
  through (`rayHitRevolution`). Each `rayInside` also runs the crossing count over the same 67 segments, with a cubic for
  each segment that straddles the point's height (`rayRegion`). So a ray that hits a pot pays for about four loops of
  67 segments, plus the root solves.
- **Order.** Islands are traced in plan order, not front to back. A ray that enters two pots' boxes may solve the far
  pot in full before the near one hides it.
- **Not costs:** overdraw (one quad, one fragment per pixel); a depth pre-pass (the picture writes no depth for other
  draws); and the volume pass, a separate draw that a shelf value does not run in the trial (its piece's text is kept).

Task 1 measures this split before any lever is chosen. The ranking below is from the code alone.

## The levers, ranked

| # | Lever | Exact? | Expected gain on the 17.6 ms | Confidence | Risk to the rules |
|---|---|---|---|---|---|
| A | **Islands listed per screen tile** | Yes: it leaves out only islands the ray cannot enter | 4–7 ms | medium-low (depends on the share of the island loop, task 1) | Generic program's text changes (the shader cache is keyed again once). The tile lists must be conservative. |
| B | **`rayInside` reads the traced island's expression alone** | Yes: boolean algebra, the same memberships | 1–3 ms (more on the generic program and the volume) | low-medium | Small. The own program's GLSL for a shelf changes. A part's does not. |
| C | **Front to back within a tile**, skip and take by (t, island) | Yes, if no crossing lies before its island's box entry (a spec checks this) | 0–2 ms (depends on how often boxes overlap on screen) | low | The twin must take the same (t, island) rule |
| D | **A revolution's segments listed by height** (in its packing) | Yes, if the pre-filter only drops segments the existing test drops | 2–5 ms | low (task 1 says) | Touches every revolution and extrusion's numbers and program, so every part's speed. Its own phase if needed. |
| E | **Redraw only the changed pieces' screen region** (the rest of the picture kept) | Yes, pixel for pixel | a one-piece value's frame to about 1–3 ms | high on the GPU, open on Auto's fairness | Needs the owner's word on how Auto's trial times it (question 1). Not built without it. |

None of these lowers resolution, antialiasing or quality. If A to D are not enough and E is refused, the only levers
left lower quality during a drag (fewer edge rays, a lower drag ratio). Those are the owner's call, and this plan does
not include them.

### A. Islands listed per screen tile

The view (in the ray worker, which has the camera) projects each island's box (its 8 corners, through the camera's
`projection × view`). It lists, for each 16 × 16 pixel tile of the canvas, the islands whose projected box, grown by 2
pixels, covers the tile. The lists are in ascending island order. A box with a corner behind or near the eye plane goes
in every tile.

The lists go into a small float texture: per tile, an offset and a count, then the lists. In `main`, the pixel's tile is
set from `gl_FragCoord` (`gTile`). The island `rayTrace` loops over that tile's list instead of all islands. The pick
ray, the curvature probes and the volume set `gTile = -1` and keep the full loop. The edge rays (within 0.375 pixel of
the centre) are covered by the 2-pixel growth.

**Why it is exact.** The loop already skips every island whose box the ray misses (its entry is `RAY_UNBOUNDED`, never
below the best so far). The order of the islands kept is unchanged. An island left out by mistake would also have to
give an entering crossing to change anything. A crossing lies on a leaf, inside the leaf's exact box, which sits within
the island's box less `RAY_ISLAND_PAD`, so the 2-pixel growth over the exact boxes covers float32's error several times
over.

**When the lists are rebuilt.** On a change of camera, size or island boxes: 73 boxes and about 1,300 tiles at the drag
ratio, well under 0.2 ms on the worker. Only the changed texels are uploaded, as in 7e. A part that is not a shelf has no
islands, so it never builds a list, and its own program is untouched.

### B. `rayInside` reads the traced island's expression alone

**The own program.** For a shelf, the program writes one branch per island, each with its own sub-expression over its
own leaves (the top union's operands that the island merged). `x[]` is sized to the largest island, indexed by the
leaf's place in its island, and set from constants. On the pottery that is one bool per branch.

**The generic program.** The plan writes each island's postfix range into the islands' table (a start and a length).
`rayInside` walks only that range.

**Why it is exact.** The CSG operators preserve the empty set, so an operand whose leaves are all false is false, and
the union of the others is the island's own union. The memberships called are the same, on the same points.

### C. Front to back within a tile

Each tile's list is sorted by its box's nearest distance to the eye. The skip test becomes "enters after the best, or at
it with a higher index", and the take test becomes "nearer than the best, or as near with a lower index". This rule
picks the lexicographic least (t, island), and so does the plan-order loop of today, as long as no island's hit lies
before its box's entry. A Node spec asserts that on the 73 pots.

The twin's `trace` takes the same rule, so the twin and the shader still agree ray for ray. Build it only if task 1's
count of islands entered per hit ray is above about 1.3. Otherwise it costs a sort for nothing.

### D. A revolution's segments listed by height (only if task 1 shows the segment loops dominate)

Each revolution's and extrusion's packing gets a small table of height buckets, each listing its segments in their
original order. `rayRegion` looks up the point's bucket and its two neighbours (so rounding cannot drop a segment).
`rayHitRevolution` looks up the buckets of the ray's height span inside the leaf's widest band. The existing per-segment
test stays, so the same segments reach `rayConsider` in the same order, and the crossing count is an XOR, which order
does not change.

This touches every part made of revolutions and extrusions (the krater, the vine's leaves, the helix tube's caps…), so
it must be timed on all of them. If task 1 calls for it, **stop and report**: it is its own phase, planned after this
one.

### E. Redraw only the changed pieces' region (question 1 for the owner; not built without a yes)

A shelf value usually changes one pot. Every pixel whose rays enter neither the old nor the new box of a changed island
keeps its value exactly. So the view would redraw the scissor rectangle of those boxes' screen regions (grown to whole
2 × 2 quads, plus 1 pixel for `fwidth`) over the last picture, kept in a target of its own, then copied to the canvas.
For the GPU, a one-pot value would become a frame of about 1 to 3 ms.

What is open is Auto's fairness. The trial would then time the region of the piece it packs again (its largest). A
value that moves many pots at once would cost more than the trial judged, and only Auto's later judgement on real drags
(`AUTO_WINDOW`) would catch it.

## Tasks

1. **Measure where the frame goes** (no code lands, except the cost model's spec).
   - *In Node, a cost model from the twin* (`test/testRayPlans.cjs`, a new spec): over the pottery's 73-pot shelf at the
     trial's camera and its 815 × 399 frame, the twin counts per ray the islands tested, the islands entered, the
     crossings, the `rayInside` calls, the segments tested and the polynomial solves, and the share of edge pixels. The
     spec states and checks one numeric property: the counts' totals equal what the shader's loops would run on the
     same rays (counted twice, by two paths). It prints the histogram.
   - *On the GPU, timer queries around variant programs*, built behind a `RAY_PROFILE` define that never ships: (a)
     the island loop only, every ray then a miss; (b) plus the gather; (c) plus the resolve; (d) the whole frame without
     lighting; (e) the whole frame. Three alternated runs, as in "Measuring".
   - Write the split into `07f-SUMMARY.md` and choose the levers from it: A always, B always, C and D if their share
     calls for them.
2. **Lever B, the island's own expression** (`RayPlans.plan`, `genericCode`, `genericGlsl`).
   - testRayPlans: on the 73 pots and on a shelf whose islands merge two operands (two pots whose boxes meet), the
     shader's new `rayInside` gives the twin's `insideIsland` on 100,000 random points per island (0 differences). A
     part's own GLSL text is the same as at 7e (string equal, on the 12 `GENERIC_PARTS`).
   - testRayShelfDraw: the shelf of three, own and generic programs, depth, normal, leaf and shaded pictures against the
     7e reference images saved in the spec's run, at 0 pixels. The volumes are equal to the last bit.
   - Commit.
3. **Lever A, the tile lists** (`RayView.ts`: the lists, their texture and `gTile`; `RayPlans.ts`: the island `rayTrace`
   reads the list; `RayWorker`/`RayViewWorker`: nothing new crosses, since the camera is already there).
   - testRayPlans (Node): for the 73 pots at three cameras (the trial's, one close up with a box across the eye plane,
     one from far away), every ray of every pixel and of its four edge offsets that meets an island's exact box (in
     float64) finds that island in its tile's list: 0 left out over the whole frame. The lists of a box across the eye
     plane hold that island in every tile.
   - testRayShelfDraw (SwiftShader, page and worker paths): the shelf of three framed so that its tiles hold 0, 1 and 2
     islands, its pictures (depth, normal, leaf, shaded) with tiles against the same view with tiles turned off, own and
     generic programs: 0 pixels differ. A pick through the tiled view names the same piece and face as without tiles,
     on 50 points. A value that moves one pot rebuilds the lists, and the picture still equals a view made anew.
   - testRayDraw: a part's pictures on the generic program, with the tile code compiled in, are byte for byte those of 7e
     (egg, dressed krater, wall bracket).
   - Commit.
4. **Measure, then lever C or D only if needed.** Measure the shelf's frame and trial and `auto.cjs` (see "Measuring").
   - If the shelf is under the band in `auto.cjs` in three runs, go to task 5.
   - Otherwise, take C if task 1 found more than about 1.3 islands entered per hit ray. testRayPlans: on the 73 pots
     at the three cameras, no kept crossing lies before its island's entry (0 of all rays). The twin's trace with the
     (t, island) rule equals the plan-order trace on every ray. testRayShelfDraw: pictures at 0 pixels, as in task 3.
     Commit.
   - If even C cannot reach the band and task 1 points to the segment loops, stop and report (lever D is its own phase),
     with question 1 for E.
5. **The #371 drags and the generic program's first picture.** 3 alternated paced pairs, A = db987851. Trace and fix any
   slowdown before going on.
6. **Docs and summary.** `docs/architecture.md` (the shelf's tile lists, the island's own expression, their limits);
   STATE, ROADMAP, `07f-SUMMARY.md`. Run the gate once, on the final tree, through the lock. Commit.

Lever E is built only after the owner says yes to question 1. It would be a task of its own, with a spec on SwiftShader:
a one-pot value redrawn in its region equals the same value drawn whole, at 0 pixels, in all four pictures. And Auto's
trial would time the region of the piece it packs again.

## Tasks added on 2026-12-25 (the coordinator's decision after task 1: F first, then D, both in this slice)

Task 1's split (`07f-SUMMARY.md`) left A to C with no gain, and showed the edge pixels' four more rays as the largest
share (the frame without them 4.6 ms, with them 15.2 to 16.2). Two levers were then weighed, still exact:

7. **Lever F, the edge rays in a second pass.** Pass 1 draws every pixel but those on an edge, which it leaves to pass 2
   by the depth it does not write; pass 2 runs the same program on those pixels alone (the others fail its depth test
   before they are shaded). Check first, on a variant in the bench page, that the pictures are the same byte for byte
   (depth, normal, leaf, shaded; own and generic), and that the gain is large. Build it only then.
8. **Lever D, a revolution's segments it need not solve** (`CanonicalRevolution.hits` and `rayHitRevolution`, line for
   line). Past the band's test, a segment is solved only if its box (the hull of its control points, radii and heights)
   is met by the ray's path: over the ray's parameters where its height is within the box's heights (grown by
   `RAY_SEGMENT_MARGIN` of the size), its squared distance from the axis must reach the box's squared radii (grown by
   twice that of the size squared). The margins are a hundred times the most a crossing may lie off its point, so a
   refused segment gives no crossing, and the same crossings reach `rayConsider` in the same order.
   - testRayShapes (Node): on the torus, the egg, the conical tube, the jug and the krater, 3,000 rays each (a third
     within 1e-4 of level), no point of a refused segment lies within ten times a crossing's tolerance of the ray (0),
     and on the pots the test refuses more than half the segments the band lets through (jug 81 %, krater 85 %).
   - The bench: the shelf's four pictures the same byte for byte as 7e's, own and generic programs.
   - testRaysCoverage, testRayDraw, testRayShelfDraw, testRayShapes, testRayPlans, testRayShelf: green.
   - The segments listed by height (the plan's first idea for D) only if their loops cost: measured by running each
     loop twice (a variant that changes no result), the band's loop and the point test's loop each cost under 0.5 ms
     of the frame, so the lists are not built.
9. **Proof**: the #371 drags against 7e's tip (vine 1.5–2.5 and 1.5–2.1, TV support, the flywheel with the same-bytes
   control, and a part of revolutions, the pottery's jug or krater, alone), the generic program's first picture, the
   shelf's GPU frame by timer queries, and `auto.cjs` once 7e's honest trial has landed. Then the gate, once.

## Measuring

- **Fair pairs.** Start each run at a 1-minute load under 2. Keep it only if the CPU of work outside the runner rose by
  less than half a core meanwhile; otherwise throw it away and run it again (7e's rule, with the same exceptions: the
  system's log daemon, a closing headless browser, the system's shader compiler). Alternate A and B: A = 7e's tip
  (db987851), B = this phase. Three pairs for each claim, and one GPU count per version (machine heat).
- **Timer queries.** `EXT_disjoint_timer_query_webgl2` around every draw in both ray workers, as in 7e. Report the
  frame's GPU time at the drag ratio (815 × 399) and at rest (ratio 2), each probe's stages, and the time from the draw
  to the fence. Drop a query whose disjoint flag is set.
- **What is reported.** The shelf trial's probes and verdict; `auto.cjs` (the count, and the shelf's ms), three runs; the
  #371 drags (the median high and p90, per input); the generic program's bench (the vine at 2.5 turns, full frame), since
  its text changes.
- **No timing while another agent measures on the same machine.** Ask the coordinator for the slot.

## Risks

- **Tile lists that leave an island out** would drop a pot from some pixels. Mitigation: grow by 2 pixels, put every
  box near the eye plane in every tile, the Node spec over every ray of three frames, and the 0-pixel picture specs. The
  pick, the probes and the volume keep the full loop.
- **The generic program's text changes**, so the shader cache's entry is made again once, at the first open after
  update. On SwiftShader the generic program's compile takes about 325 s per spec file that uses it, so the specs pay it
  as before. A part on the generic program has one more branch per ray, which task 5 times.
- **The gain may be smaller than the code suggests**, if the pots' root solving, not the island loop, dominates. Task 1
  says which, before any lever is built. If A and B leave the shelf past the band, the slice stops with the numbers and
  question 1, rather than guessing.
- **The order lever (C)** relies on no crossing lying before its island's box entry. The pad says it holds, and a spec
  checks it. If the spec finds one, C is dropped, not loosened.
- **#371.** A single part's own program is unchanged (a spec compares its text). The lists are built only for a shelf.
  The flywheel's 0.5 ms from 7e stays open, and this slice must not add to it.

## Questions for the owner

1. **Lever E, redrawing only the changed pots.** May a shelf value redraw only the screen region of the pots it changes,
   with the rest of the picture kept byte for byte, while Auto's trial times the redraw of its largest pot's region?
   Recommendation: yes, but only if levers A to C leave the shelf past the band. Real drags would still re-judge it.
