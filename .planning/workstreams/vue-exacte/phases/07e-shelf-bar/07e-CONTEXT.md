# Phase 7e: The shelf by rays under the bar — Context

**Issue:** #650, slice 7e (comment 7965809817, 2026-12-22). **Requirements:** XV-32 (moved here from 7b), XV-39, XV-40.
**Depends on:** phase 7c (`claude/650-one-program`, PR #714, not merged at the start). **Branch:** `claude/650-shelf-bar`,
from 7c's tip (65d7c4e7). **Gathered:** 2026-12-23.

## The owner's decisions this phase rests on

- 2026-12-22 (#650, comment 7965809817): a slice "The shelf by rays under the bar". Under Auto the pottery shelf (73
  outputs) stays on the mesh, judged at 60 ms against the 35 ms bar; about 30 ms of it is the preview round trip and the
  ray plan per value. Wanted: 1. upload only what a value changes; 2. build the plan in the worker. The 96-of-97 target
  (the owner's decision of 2026-12-21) moves to this slice.
- 2026-12-21 (slice 7): Auto keeps the 35 ms bar; a part that misses it is drawn as the mesh.
- 2026-12-22: never put a mesh on screen in place of the rays to hide a GPU stall.
- 2026-12-14 (#371): no change may make an edit slower; a slowdown is traced and fixed, never argued away.
- 2026-12-23: slice 7c lands as it is (the first-use cost of a part's own program is a known limit).

## Where the shelf's 60 ms go (measured 2026-12-23, before any change)

The pottery opened under Auto on a recent laptop GPU, 7c's tip built (`editor/dist`), every message traced: the preview
engine's shelf requests and replies (sent by the page, received by the worker, the worker's own `ms`, the cost of its
`postMessage`, arrival on the page), the ray workers' calls and replies, and a GPU timer query around every draw in the
ray workers. Two loads (judged at 60 and 57 ms); the three probes Auto judges on, after its dropped first round:

| Stage (ms) | probe 1 | probe 2 | probe 3 | second load |
|---|---|---|---|---|
| page → preview worker (the 1.2 MB document cloned) | 5.8 | 5.5 | 5.1 | 5.0, 5.1, 5.0 |
| every output's tree in the worker (73) | 6.3 | 6.0 | 5.8 | 5.3, 5.3, 5.2 |
| the reply posted (73 trees cloned) | 0.7 | 0.6 | 0.7 | 0.6, 0.5, 0.5 |
| the reply reaching the page | 0.4 | 8.0 | 9.3 | 0.3, 7.9, 7.5 |
| **round trip** | 13.2 | 20.1 | 21.0 | 11.3, 18.8, 18.2 |
| **the plan on the page** (`raysShelf`: piece keys, boxes, layout, `RayPlans.shelf`, `RayPlans.plan`) | 10.5 | 14.9 | 8.9 | 9.1, 9.3, 8.8 |
| **the frame** (`frameTime`, 815 × 399 at the drag's ratio, to its fence) | 24.6 | 19.3 | 20.6 | 19.6, 23.8, 20.1 |
| its GPU time alone (timer query) | - | - | - | 17.9, 17.6, 17.6 |
| Auto's margin (`AUTO_REST_MARGIN_MS`) | 10 | 10 | 10 | 10 |

- The reply reaches the page 7.5 to 9.3 ms late on the second and third probes only: the page is still busy then with
  what the probe before set off (its verdict told to the View menu, which renders again). A drag's value meets no such
  work; it is the trial's own noise (D-05).
- The plan on the page, in Node on the same trees: 4.5 to 5 ms for `RayPlans.plan`, three quarters of it in packing the
  revolutions (`Canonical.pack`: knot refinement and Bézier decomposition, `CanonicalRegion`), the rest the programs'
  texts and the islands; the pieces' keys (`JSON.stringify` of each tree) about 0.9 ms; the boxes, layout and shelf tree
  under 0.5 ms (the leaf boxes kept). On the page it costs about twice that, with the trees' clone read on the page.
- A shelf result shown (not in the trial): the page sends the ray worker the whole plan (876 rows and 78,648 values, 324
  KB transferred) and each worker makes new data textures for it (about 470 KB for the generic program's, 328 KB for the
  own program's), whatever changed.
- The frame at rest (ratio 2, 1630 × 798) takes 89 to 115 ms of GPU: the shelf turns at about 10 pictures a second.

What that leaves: the plan and the upload are what this slice's two levers remove; the round trip's two fixed costs (the
document's clone, 5 ms, and the trees, 5 to 6 ms) and the frame (about 18 ms of GPU) stay. With the margin, the floor is
about 5 + 5.5 + 1 + 19 + 10 = 40 ms, within the trial's band (`AUTO_TRIAL_BAND_MS`, 8 ms past the bar) but not under the
bar. Under the bar needs the frame or the round trip's fixed costs cut too (D-07).

## Decisions of this phase

- **D-01. The preview worker plans the shelf.** The editor's worker (`editor/worker.ts`) serves the engine through a port
  that plans a shelf's reply (`editor/shelfPlanning.ts`): a `preview` request for every output carrying the extension
  field `raysShelf` (the device's uniform vectors, and the key of the plan the page holds) is answered by the engine as
  before, and the worker turns its trees into the shelf's plan before the reply leaves (`planShelf`: the pieces' keys,
  their exact boxes, the layout, one tree, its plan in islands, past the uniforms in a texture), as the page did
  (`raysShelf`, moved). The reply carries the plan, its numbers in buffers transferred, and no trees; the programs' texts
  only when the plan's key differs from the one the page holds. The engine's protocol is unchanged: `raysShelf` is an
  extension field (a name of its own), which the engine copies into its reply. The page builds no plan of the shelf, at a
  shelf result and at Auto's trial rounds (the round is the request alone).
- **D-02. The worker keeps what a value does not change.** Each piece's leaf boxes and its leaves' packing
  (`Canonical.pack`) are kept by the piece's key (its leaves and expression), so a value plans again only the pieces it
  changed (`RayPlanOptions.pack`, an option of `RayPlans.plan`: the packing of a leaf, given by the caller; by default
  `Canonical.pack`, so every other plan is unchanged). A value that changes no piece (Auto's trial asks the same document
  again) gives the same plan from the worker's last one. The plan is the same number for number as the page's (a spec).
- **D-03. Only what a value changes is uploaded.** The page sends the ray worker a plan of the same key as its last as
  the spans of rows and values that differ, not the whole plan (`RayViewWorker`, `RayWorker`); the view writes only the
  texels that changed into the data textures it keeps (the own program's and the generic program's, three's update
  ranges), instead of making new textures. A plan of another key, or of another size, is sent and uploaded whole.
  Pictures byte for byte as before (the textures hold the same numbers).
- **D-04. The trial's round is what a drag's value goes through, and no more.** For the shelf, the round is the preview
  request with its plan, as a shelf value is now (D-01).
- **D-05. The trial waits for the page's own turn after each probe** before the next round, so a probe does not count
  the View menu's render that the probe before set off (measured: 7.5 to 9.3 ms on two probes of three). A drag's value
  never meets it. Only if the trace after D-01 to D-03 still shows it.
- **D-06. No mesh in place of the rays, no change of the bar, the band or the margin.**
- **D-07. If the shelf stays past the bar** (within the band, so on rays and counted by auto.cjs, the menu saying "past
  the bar"), the slice says so with the numbers and asks the owner whether the next lever (the frame: about 18 ms of GPU
  at the drag's ratio, its numbers read from a texture in every inner loop) is wanted, rather than guessing.

## Measuring

- The trace scripts (`shelfprobe.cjs`, `probean.py`) are kept outside the repository; the method is the one of 7b and 7c:
  paced, fenced, alternated pairs at a load of 2 or less, A = 7c's tip (65d7c4e7), B = this phase.
- The drags of #371: the vine column 1.5–2.1 and 1.5–2.5 turns, the TV support's plate 2.5–3.5, the 507 flywheel's lv
  5–7, the shelf's trial, and auto.cjs (the count).
