# Phase 6 (slice 6 of #650): the shelf by rays: summary

Built on 2026-12-22, on slice 5's local tip (`claude/650-looks`, caf5a63e), in one branch, `claude/650-shelf`, in three
commits after the plan's WIP commit: the kernel and the engine (06-01), the view and the editor (06-02), the measuring
tool and this summary (06-03). Slice 5's newer tip is not merged in yet (the coordinator says when, `--no-ff`).

## What the owner sees

- Under View, Rays, the shelf is drawn by rays: the pottery's 73 pots, as one program, each wearing its own looks.
  The mesh stays on screen while the shelf's trees are asked and its program compiles.
- Hovering a pot names the pot (the pick names the piece, as the mesh's shelf does). Its card adds "By rays: … cm³".
- A pot's height changed: its tree, its box, its plan and its volume are made again; the other 72 keep theirs.

## The numbers

| Bar | Measured | Where |
|---|---|---|
| XV-23: the shelf's trees after an edit, 16 ms or less | median 14.4 ms, p25 13.5, min 12.3, highest 19.5 (20 edits, the editor's preview worker, a real GPU) | `tools/exact-view/shelf.cjs 21` |
| the same in Node | median 13.7 ms, 90th 24.0 (50 edits of different pots) | testRayShelf |
| XV-21: each box within 0.05 mm of the built part's | worst 1.0e-2 mm over the 73 pots (export mesh at 0.01 mm), 7.7e-3 on the first 12; 10 other parts, every kind, worst 2.2e-3 | testRayShelf |
| XV-22: each volume within 0.2 % of the exact one | twin: worst 0.080 % of 12 pots; GPU (SwiftShader, 480 x 480 a pot): worst 0.014 % of 12 | testRayShelf, testRayDraw |
| XV-20: coverage per piece | 12 pots on SwiftShader: worst 0.126 % of a pot's pixels differ, none off the edges | testRayDraw |
| the shelf's plan, ray for ray, against each pot's own | 12 pots: worst 1.4e-4 mm in t; 73: 1.04e-3 mm (float32 moves; bound 16 float32 units of the shelf's reach, capped at 0.005) | testRayShelf |
| the texture's picture against the uniforms' | 0 of 14,760 pixels differ | testRayDraw |
| the open of an edited document to the shelf's picture by rays | median 2.8 s (the exact build of the edited pot is 1.6 s of it) | shelf.cjs |

The truth of the volumes is Pappus's theorem on each pot's meridian (`test/support/shelf.cjs`), never the part's reported
volume (#612). Pappus is itself checked against the jug's export mesh at 0.002 mm (594,886.0 by Pappus, 594,874.2 by the
mesh, the mesh's chordal shortfall).

The 73-pot plan on a device of 1,024 vectors: 73 islands, its numbers in a texture (19,735 texels), 25,107 characters of
GLSL. Planned in the page in 33 ms a shelf (the boxes kept by tree; 12 ms for all 73 when none is kept).

## Latency of the single part (a real GPU, by hand, built pages, alternated with slice 5's base caf5a63e)

`tools/exact-view/latency.cjs`, 2 rounds a run, median of 46 steps. A is caf5a63e, B this branch.

| Part | A, by pass | B, by pass |
|---|---|---|
| Vine column, turns 1.5 to 2.5 | 26.8, 41.7 | 24.5, 24.8 |
| Fern sprout, a 40 to 50 | 24.9, 25.3 | 24.6, 27.3 |
| Helix tube, H 70 to 90 (9 pairs) | 30.6, 35.3, 72.6, 31.0, 35.8, 33.1, 29.8, 31.2, 32.7 | 84.4, 32.3, 35.2, 62.7, 86.0, 38.4, 59.8, 29.8, 31.8 |

The vine and the fern are not slower. The helix has two modes on both builds: most runs draw each frame in 14 to 17 ms
of GPU; some draw it in 55 to 97 ms, and their medians are 60 to 86 ms. A fell into the slow mode once in 9 runs, B four
times (one of them, pass 7, with normal GPU draws and a long tail of slow steps). Every run's p25 is the same on both
(26 to 30 ms). In Node, this branch's preview tree and plan of the helix take the same time as slice 5's (0.48 / 0.49 ms
and 0.13 / 0.13 ms medians): no work was added to a drag step that I could find. **Open:** whether B falls into the slow
mode more often is not settled by 9 pairs; the night's speed job, or more pairs, should decide it.

## Not done, or not measured

- **The coverage of all 73 pots on a real GPU** (`tools/exact-view/shelf.cjs --coverage`) was not run: it builds
  each pot's mesh at 0.001 mm and compares it frame by frame, about an hour. The gate covers 12 pots on SwiftShader.
- **The shelf's first compile on a real GPU** was not measured on its own (the tool prints it now; its run was before that
  line was added). On SwiftShader the 12-pot program takes about 65 s to compile.
- The shelf's labels stay the overlay's; a drag on the shelf is still drawn by the GPU preview.
- A piece whose box meets another's shares its island and gets no volume of its own (the pottery has none).
- The plan's 33 ms run on the page's thread at each shelf edit, under Rays only (the mesh had none of this, as it drew
  no rays). Moving the plan into the worker would take it off the page.

## Deviations from the plan

- Boxes of the pots are checked against export meshes at 0.01 mm, not 0.002: at 0.002 the 73 took 33 minutes. Their
  worst gap at 0.002 was 3.9e-3 mm.
- The ray-for-ray bound is float32 rounding of the shelf's reach, not a fixed 1e-3 mm: the 73-pot shelf reaches 3.5 m
  from the origin, and its worst gap is 1.04e-3 mm.
- The support function's curve maximum skips spans whose control points cannot beat the best found (branch and bound):
  the 73 boxes went from 63 to 12 ms with the same values (largest change 6e-14 mm).
