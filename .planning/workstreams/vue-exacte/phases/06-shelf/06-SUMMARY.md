# Phase 6 (slice 6 of #650): the shelf by rays: summary

Built on 2026-12-22, on slice 5's local tip (`claude/650-looks`, caf5a63e), in one branch, `claude/650-shelf`, in three
commits after the plan's WIP commit: the kernel and the engine (06-01), the view and the editor (06-02), the measuring
tool and this summary (06-03); then the review's fixes in three more (the kernel, the view and editor, the docs). Slice 5's newer tip is not merged in yet (the coordinator says when, `--no-ff`).

## What the owner sees

- Under View, Rays, the shelf is drawn by rays: the pottery's 73 pots, as one program, each wearing its own looks.
  The mesh stays on screen while the shelf's trees are asked and its program compiles.
- Hovering a pot names the pot (the pick names the piece, as the mesh's shelf does). Its card adds "By rays: … cm³".
- A pot's height changed: its tree, its box, its plan and its volume are made again; the other 72 keep theirs.

## The numbers

| Bar | Measured | Where |
|---|---|---|
| XV-23: the shelf's trees after an edit, 16 ms or less | **met on the median only**: median 14.4 ms, p25 13.5, min 12.3, highest 19.5 (20 edits, the editor's preview worker, a real GPU); the transfer of the trees to the page is not in it | `tools/exact-view/shelf.cjs 21` |
| the same in Node | median 13.7 ms, 90th 24.0 (50 edits of different pots): one edit in ten is past 16 ms | testRayShelf |
| XV-21: each box within 0.05 mm of the built part's | worst 1.0e-2 mm over the 73 pots (export mesh at 0.01 mm chord), 7.7e-3 on the first 12; 10 other parts, every kind, worst 2.2e-3 (0.002 mm chord); every pot's box against its densely sampled turned meridian: worst 7.8e-5 mm at 4,000 samples a piece (the check found the necked jar's box 1.8e-3 mm short of its widest point before the support search refined a span's end samples; fixed) | testRayShelf |
| XV-22: each volume within 0.2 % of the exact one | twin: worst 0.080 % of 12 pots; GPU (SwiftShader, 480 x 480 a pot, each island counted alone): worst 0.0139 % of 3 (0.014 % of 12 before the gate's shelf was cut to 3) | testRayShelf, testRayDraw |
| XV-20: coverage per piece | 3 pots on SwiftShader (the gate): cup 0.060 %, jug 0.104 %, amphora 0.126 % of each pot's 50,000 or so pixels differ, none off the edges; 12 pots (by hand, before the cut): worst 0.126 % of a pot's pixels differ, none off the edges | testRayDraw |
| the shelf's plan, ray for ray, against each pot's own | 12 pots: worst 1.4e-4 mm in t; 73: 1.04e-3 mm (float32 moves; bound 4 float32 units of the shelf's reach, 1.65e-3 mm at 3.5 m, capped at 0.005) | testRayShelf |
| the texture's picture against the uniforms' | 3 pots framed whole, 640 x 480: 0 of 8,228 pixels differ (the bound: more than 7,800 covered) (12 pots, before the cut: 0 of 14,760) | testRayDraw |
| the shelf's first compile on a real GPU (73 pots) | 43 to 63 ms from the program's compile to its first full-size picture; that picture 0.18 to 0.35 s of GPU; then a whole-shelf frame at 1630 x 798 about 120 ms (median, highest 155); 10 fresh loads in a row, none lost | an instrumented probe, alternated with the tip before the fix |
| the open of an edited document to the shelf's picture by rays | median 2.8 s (the exact build of the edited pot is 1.6 s of it) | shelf.cjs |

The truth of the volumes is Pappus's theorem on each pot's meridian (`test/support/shelf.cjs`), never the part's reported
volume (#612). Pappus is itself checked against the jug's export mesh at 0.002 mm (594,886.0 by Pappus, 594,874.2 by the
mesh, the mesh's chordal shortfall).

The 73-pot plan on a device of 1,024 vectors: 73 islands, its numbers in a texture (19,735 texels), 25,107 characters of
GLSL. The page's cost of a shelf edit (the keys, the boxes, the layout, the plan; 73 pots, boxes kept): median 6.1 ms (19.7 ms before: the trees stringified twice, the boxes kept by the whole tree's text, which holds every parameter of the document; Node, 40 edits).

## Latency of the single part (a real GPU, by hand, built pages, alternated with slice 5's base caf5a63e)

`tools/exact-view/latency.cjs`, 2 rounds a run, median of 46 steps. A is caf5a63e, B this branch.

| Part | A, by pass | B, by pass |
|---|---|---|
| Vine column, turns 1.5 to 2.5 | 26.8, 41.7 | 24.5, 24.8 |
| Fern sprout, a 40 to 50 | 24.9, 25.3 | 24.6, 27.3 |
| Helix tube, H 70 to 90 (9 pairs) | 30.6, 35.3, 72.6, 31.0, 35.8, 33.1, 29.8, 31.2, 32.7 | 84.4, 32.3, 35.2, 62.7, 86.0, 38.4, 59.8, 29.8, 31.8 |

The vine and the fern are not slower. The helix has two modes: most runs draw each frame in about 17 ms of GPU; some
draw it in 40 to 97 ms, and their medians are 60 to 86 ms. Traced with an instrumented probe (each draw's canvas,
drawing buffer, viewport, framebuffer and program, its GPU ms, the power and thermal state, the load and the busiest
processes, before and after each run), 22 more alternated pairs on the build at 93350b68: B fell into the slow mode
twice (pairs 21 and 22, back to back in time), A never. In the slow runs the same program (one, no recompile) draws the
same 1200 x 702 buffer through the same viewport, the volume pass is as fast (0.1 ms), and no thermal, performance or
power warning was recorded; only the screen draw is three times slower. Over all 31 pairs, B 6 slow, A 1 (one-sided
Fisher p = 0.052). One difference in the drawn work did exist: at 93350b68 a single part's shader also fetched its paint
box from the looks' texture (the shelf's per-leaf lookup), one more texel a pixel. It is removed (the part's shader is
slice 5's text again), and 20 pairs on the fixed tree: A 7 slow, B 6 (p = 0.75): the slow
mode is as frequent on slice 5's base, so this branch does not cause it. Over all 51 pairs, A 8, B 12 (p = 0.23). In
every slow run the program, the drawing buffer, the viewport and the volume pass were those of the fast runs; no
recompile and no re-upload shows; the power and thermal state recorded nothing. What remains is a state of the GPU
itself (its clock, as the operating system lets it), seen on both builds: a perf issue for the base, not for this
branch. `speed:nightly` does not time GPU frames: it
times the engine in Node, from the edited document to the redraw's reply, so it cannot see this.

## Not done, or not measured

- **The coverage of all 73 pots on a real GPU** (`tools/exact-view/shelf.cjs --coverage`) was not run: it builds
  each pot's mesh at 0.001 mm and compares it frame by frame, about an hour. The gate covers 3 pots on SwiftShader
  (a cup, a jug, an amphora); 12 were covered by hand before the cut.
- The shelf's labels stay the overlay's; a drag on the shelf is still drawn by the GPU preview.
- A piece whose box meets another's shares its island and gets no volume of its own; its card says why (the pottery has
  none). A piece of separate bodies is measured island by island and summed.
- The plan runs on the page's thread at each shelf edit, under Rays only (median 6.1 ms (19.7 ms before: the trees stringified twice, the boxes kept by the whole tree's text, which holds every parameter of the document; Node, 40 edits) for 73 pots). Moving it into the
  preview worker waits for slice 7.
- An edit that changes a pot's number of control points or spans changes the program's key: the whole 73-pot program
  compiles again (about 50 ms to the first picture on a real GPU).
- A whole-shelf frame by rays at the screen's ratio takes about 120 ms of GPU on a real GPU (8 a second); while the
  camera moves the ratio drops to 1. Not judged by a bar yet; worth a perf issue if the shelf is orbited by rays.

## Deviations from the plan

- Boxes of the pots are checked against export meshes at 0.01 mm, not 0.002: at 0.002 the 73 took 33 minutes. Their
  worst gap at 0.002 was 3.9e-3 mm.
- The ray-for-ray bound is float32 rounding of the shelf's reach, not a fixed 1e-3 mm: the 73-pot shelf reaches 3.5 m
  from the origin, and its worst gap is 1.04e-3 mm.
- The support function's curve maximum skips spans whose control points cannot beat the best found (branch and bound):
  the 73 boxes went from 63 to 12 ms with the same values (largest change 6e-14 mm).

## The review's fixes (after 93350b68)

- The support search missed a maximum just inside a span's end (the necked jar's box was 1.8e-3 mm short of its widest
  point); found by the new meridian check, fixed.
- A piece's volume is measured on every island its leaves make (each holding only its leaves) and summed; a piece
  sharing an island gets none, and its card says why.
- The gate's draw specs run three pots (about 6 minutes on SwiftShader, from 10); 12 and 73 by hand.
- A part's shader is slice 5's text again; the texture's row width comes from the plan.
- A failed joint preparation of several outputs no longer throws for the whole shelf.
- The page's cost of a shelf edit: 19.7 to 6.1 ms.
- The editor carries no timing hook; `shelf.cjs` watches the preview worker itself.
- 06-PAUSE.md is retired: what it said is in this summary and the plan commit.

## The lost GPU context on the shelf (traced after the review)

- **Seen:** on a real GPU, the shelf by rays fell back to the mesh with "the GPU dropped the rays' drawing context" on
  most fresh loads, on the reviewed tip and on 93350b68 alike.
- **Traced:** every WebGL call of the rays' canvas recorded (compiles, links, completion polls, each draw's program and
  viewport, its GPU time by a fence), the GPU process's id before and after. The rays' view, just made with its canvas
  hidden, drew the shelf's first picture at the canvas's default 300 x 150 (600 x 300 at ratio 2), was then resized to
  the drawing's 1630 x 798 and drew again. That second picture took about 1.2 s of GPU when it survived, and the GPU
  process was replaced (both of the page's contexts lost) within 30 ms of it on the others. Not the volume's program
  (lost as often with it switched off), not the looks (lost undressed), not the link (it completes and reports linked),
  not the program's text (the volume shader is byte for byte the one that runs in the test page).
- **Fixed:** the adapter sizes a view to the drawing before a new program draws (`RaysAdapter.show`); the first picture
  is full-size from the start. testRaysAdapter has a spec that every picture on the rays' canvas is at the drawing's
  size (it fails without the fix: 300 x 150 first).
- **Numbers**, 10 alternated pairs of fresh loads (a fresh browser and profile each): before the fix 5 of 10 lost
  (one-sided Fisher p = 0.016), the first full-size picture 1.22 to 1.36 s; after, 0 of 10 lost (and 0 of 4 before
  that), the first full-size picture 0.18 to 0.35 s, 43 to 63 ms from the compile to it, then frames of about 120 ms.
- **Recovery:** a shelf's program comes back by rays after a lost and restored context (testRaysAdapter, on SwiftShader,
  the same picture as before the loss), and in the editor on a real GPU the pottery shelf was back by rays 233 ms after
  the restore. (The earlier probes that stayed on the mesh lost the context again at the same first picture.)
- **Known limit:** a whole-shelf frame of the 73 pots takes about 120 ms of GPU, far from the 35 ms bar of Auto.
