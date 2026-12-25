# 07f summary: where the shelf's GPU frame goes, and why levers A to C do not shorten it

Built on `claude/650-shelf-gpu`, from 7e's tip (f61b916c). Stopped after task 1 and a trial of lever A, as the plan says
("if even C cannot reach the band and task 1 points to the segment loops, stop and report"). No code lands. Not pushed.

## The result

The shelf's frame at the drag's ratio is spent in **the pots' own traces, not in the island loop**. The program that draws
Auto's trial is the shelf's own faster program (the back worker's, swapped in before the trial; the generic program
drew only the first pictures). Of its 15.6 ms on a recent laptop GPU (offscreen, 815 × 399, the editor's camera, no
looks), about 11 ms go to the four edge rays of the pixels that need them, and almost all of that to their crossings
with the pots' meridians and the point tests that follow (`rayHitRevolution`, `rayRegion`). The island loop that lever A
shortens costs about 3 ms in all, and lever A, built exactly, made the frame **0.5 ms slower**, not faster. Lever B
changes nothing measurable, and lever C nothing. What remains is lever D (a revolution's segments listed by height),
which touches every revolution and extrusion part: by the plan's rule it is its own phase, and the owner's call.

## Task 1: the split

Measured by timer queries around offscreen frames (`frameTime`, as Auto's trial draws them) of the 73-pot shelf, drawn by
its own faster program at 815 × 399 from the camera the editor gives the shelf. Variant programs were made in the
measuring page only, by rewriting the program's text (none ships). Medians of 20 to 30 frames a run, two or three runs
each, the variants in rotated order. The frame there is 15.2 to 16.2 ms; the editor's is 17.6 ms with the pots' looks.

| variant | GPU ms | what it says |
|---|---|---|
| every ray a miss at once | 0.12 | the frame without any trace |
| the island loop alone (every ray then a miss) | 2.07 | the loop over 73 boxes on each centre ray: about 1.95 ms |
| the loop and each entered island's crossings gathered | 4.29 to 4.45 | gathering the pots' crossings, centre rays: about 2.3 ms |
| the whole frame, no edge rays | 4.59 to 4.69 | centre rays resolved and lit: about 0.3 ms more |
| the whole frame, edge rays only run the island loop | 5.81 to 5.85 | the edge rays' island loop: about 1.2 ms |
| the whole frame | 15.4 to 16.0 | the edge rays' crossings and point tests: about 10 ms |
| the whole frame, the point test replaced by the island's box | 13.25 to 13.3 | the point tests (`rayInside`): about 2.1 ms |
| the whole frame, no lighting | 15.9 | lighting, plain material: nothing measurable |

On this frame the pots cover 17,237 of 325,185 pixels (5 %), 5,772 of them on an edge (a third of the pots' pixels: each
pot's rims and its meridian's pieces). The edge rays run for whole groups of the GPU's threads: the 8 × 4 pixel blocks
that hold an edge pixel cover about 28,000 pixels, more than the pots themselves, so about 112,000 edge rays are traced
against 17,000 centre rays that hit. Each one that enters a pot's box tests the pot's 67 or so meridian segments, solves a
degree-6 polynomial for each segment its band lets through, then runs the crossing count over the same segments.

## Levers

- **B, the island's own expression**: on the pottery every island holds one leaf, so its program is the island's leaf
  alone. Measured as that program: 15.93 and 15.65 ms against 15.79 and 15.38. No gain on the trial's program (its
  culling already skips the other leaves); not built.
- **A, islands listed per screen tile**: built and measured, then left out. Three shapes were tried, each byte for byte
  the same as 7e's pictures where it kept the loop's text, on the shelf's own program and on the generic program:
  - a list of islands per tile, read from a texture: 28 normal pixels and 52 shaded pixels differ from 7e's (a loop whose
    count is read at run time compiles each island's trace differently: the same holds for a loop from the tile's first
    island to its last, 17.7 ms and the same differences). Dropped: not exact on the GPU;
  - a bit per island and tile, tested inside 7e's loop: the pictures equal 7e's, but 17.6 to 17.9 ms against 15.2 to
    16.0 (the test alone, with no island skipped, costs about 1.9 ms);
  - the tile's first and last island, tested inside 7e's loop: the pictures equal 7e's, 16.5 and 16.6 ms against 16.0
    and 16.1. On the generic program the same lever takes the shelf's frame from 90.8 to 72 to 75 ms, byte for byte the
    same; but the generic program does not draw Auto's trial.
  A Node check over the trial's frame found the tiles' lists right (every island a ray of a pixel enters is in its tile):
  the differences of the first shape come from the compiler, not from a missing island.
- **C, front to back**: the islands traced in reverse order give 15.67 and 15.56 ms against 15.49 and 15.69: the pots'
  boxes seldom overlap on screen from the editor's camera. Not built.
- **D, a revolution's segments listed by height**: the cost the split points to (the edge rays' crossings and point
  tests, about 12 of the 15.6 ms with the centre rays'). It changes every revolution's and extrusion's numbers and
  program, so every part's speed; the plan makes it its own phase. Not started.
- **E, redrawing only the changed pots' region**: needs the owner's answer (question 1 of the plan). Not built.

## Not done

Tasks 2 to 6 of the plan: no lever lands, so no spec, no #371 pairs and no `auto.cjs` runs were made for this slice. 7e's
review found that Auto's shelf trial leaves out work a real value pays; its fix will raise the trial's numbers, and the
band is to be judged only after it.

## 2026-12-25: levers F and D (the coordinator's decision: F first, then D, in this slice)

Bench medians, the shelf at 815 x 399, the editor's camera, timer queries; the load was between 1.6 and 3.8 during these
runs, so they are a guide, to be confirmed by the fair pairs.

**F, the edge rays in a second pass (not built).** Pass 1 left the edge pixels by the depth it did not write; pass 2,
the same program, ran only on them (the others failing its depth test before they are shaded). The pictures were the
same byte for byte (own program, all four outputs). But the edge pixels cost about as much packed together as spread
out: pass 2 alone about 9.5 ms (the timer reads both passes of one render pass as one, so it is read as the two-pass
frame less pass 1 alone), against 10.7 ms for the edge rays in one pass. Pass 1 with the edge rays left out by a
uniform costs 11.7 ms (the edge code still compiled in), by a constant 4.6 to 6.2; the best F could give is then about
1 to 2 ms, for a second program to compile per shelf and depth buffers on the targets. The edge rays are dear because
they are many (5,772 edge pixels, 4 more rays each, against 11,465 hit pixels), not because they hold their neighbours
back. Patch kept in the scratchpad (`7f-F-twopass.patch`).

**D, a revolution's segment solved only where the ray meets its box (built, c966c259).** Counted in Node with the twin
(every edge pixel, every third pixel elsewhere): a ray that meets a pot ran the band's test on 80 segments, let 29
through and solved them; an edge ray 72, 12. With the box test, 4.5 and 3.0. The pictures are the same byte for byte as
7e's, own and generic programs, all four outputs. Frames: own 15.4-17.3 ms (7e) to 13.3-13.9; generic 90.7 to 64.5.

What is left of the frame (each loop run twice in a variant that changes no result, to read its cost): the band's
segment loop under 0.5 ms, the point test's segment loop under 0.5 ms, the remaining degree-6 solves 2.4 ms, the point
test's cubic solves 1.1 ms, the island loop on every pixel 2.1 ms. So the segments listed by height (the plan's first
form of D) would save under 1 ms; not built.

Later small change, not in 7f: the generic program's tile lists (first/last island per tile, byte-identical), -18 % on
the generic program's frame, +0.5 ms on the own program; patch in the scratchpad (`7f-tiles-range.patch`).
