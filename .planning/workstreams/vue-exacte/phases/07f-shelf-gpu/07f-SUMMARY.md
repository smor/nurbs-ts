# 07f summary: a cheaper ray picture for the shelf, the same byte for byte; the shelf still past the bar

Built on `claude/650-shelf-gpu`, from 7e's tip (f61b916c), with 7e's honest trial merged (63bbc01e). Not pushed.

## The result

One lever lands: **a revolution's meridian segment is solved only where the ray's path meets its box** (lever D in its
final form, c966c259, its test moved into the band's condition in 1d1cfa36). Measured on the final form (1d1cfa36)
against a build of 63bbc01e, timer queries, the 73-pot shelf at 815 x 399 from the editor's camera, 3 alternated rounds
at a load of 1.3 to 1.5:

- the shelf's own program: 15.3, 15.8 and 17.4 ms to 13.0, 13.1 and 13.1 ms;
- the generic program: 90.8 to 64.7 ms;
- the shelf's depth, normal, leaf and shaded pictures the same byte for byte, on both programs; so are the vase's and
  the TV support's, on their own and faster programs (the bench page, the final form);
- the programs compile as fast as 7e's, cold (the vine's, the shelf's, the generic program's).

Levers A, B, C and F were measured and left out (below). The target is not met: Auto's estimate of the shelf stays about
66 ms (the shelf probe, `auto.cjs`), so 23 of 97 outputs are drawn by rays, as at 7e; the GPU picture is no longer what
holds the shelf past the bar. No drag measured is slower: the TV support's and the vase's GPU times, which read higher in
the first pairs, were measured again with more rounds and a new-text control, and are the same (see "Drags measured
again").

Before the lever: the shelf's frame was spent in **the pots' own traces, not in the island loop**. The program that draws
Auto's trial is the shelf's own faster program. Of its 15.6 ms (offscreen, 815 x 399, the editor's camera, no looks),
about 11 ms went to the four edge rays of the pixels that need them, almost all to their crossings with the pots'
meridians and the point tests that follow (`rayHitRevolution`, `rayRegion`).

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
- **D, a revolution's segments it need not solve**: the cost the split points to (the edge rays' crossings and point
  tests, about 12 of the 15.6 ms with the centre rays'). Built, in the form below (a segment's box tested against the
  ray's path); the plan's first form, the segments listed by height, would save under 1 ms and was not built.
- **E, redrawing only the changed pots' region**: needs the owner's answer (question 1 of the plan). Not built.

## Not done

- **The target**: 23 of 97 by rays under Auto, not 96; the 10 ms GPU guide not met (13.0 ms at the drag's ratio). Where
  the rest of the shelf trial's 66 ms goes is not traced yet (7e measured each canvas picture of the trial at 22 to 25 ms).
- `auto.cjs` counts a part not judged within its wait by its first words (it gave 96 of 97 once): a small fix of its own.
- The generic program's SwiftShader compile, A against B, was not measured (two runs timed out at a load of 5 to 8).
- Lever E stays the owner's question; not raised, since the GPU picture is no longer the main cost.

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

**D, a revolution's segment solved only where the ray meets its box (first built in c966c259; final form 1d1cfa36).** Counted in Node with the twin
(every edge pixel, every third pixel elsewhere): a ray that meets a pot ran the band's test on 80 segments, let 29
through and solved them; an edge ray 72, 12. With the box test, 4.5 and 3.0. On c966c259, under load (a guide): own 15.4-17.3 ms (7e) to
13.3-13.9, generic 90.7 to 64.5. The final form's numbers are in "The result".

What is left of the frame (each loop run twice in a variant that changes no result, to read its cost): the band's
segment loop under 0.5 ms, the point test's segment loop under 0.5 ms, the remaining degree-6 solves 2.4 ms, the point
test's cubic solves 1.1 ms, the island loop on every pixel 2.1 ms. So the segments listed by height (the plan's first
form of D) would save under 1 ms; not built.

Later small change, not in 7f: the generic program's tile lists (first/last island per tile, byte-identical), -18 % on
the generic program's frame, +0.5 ms on the own program; patch in the scratchpad (`7f-tiles-range.patch`).

## 2026-12-25, after 7e's honest trial (merged at 63bbc01e): the compile fix, the pairs and Auto

**The vine 1.5–2.5's stall.** On c966c259 the tree change stalled about 5 s (p90 327 to 1,423 ms against 38 to 55):
the box's test, written as its own `continue` after the band's, made every program with a revolution take a third
longer to compile, cold (the vine's own program 7.1–7.8 s to 10.3–10.6; its faster one 11.8–12.8 to 16.2–16.9). In the
band's condition (1d1cfa36) the compiles are 7e's (7.1–7.4 s, 12.0 s; the shelf's and the generic program's equal too).
What stall is left is this machine's driver cache, which no longer keeps new program texts: 7e's code with one never-true
line added (new text, same work) stalls 3.2–3.5 s in every run, as 7f does (3.2–3.3 s), and 7e's own build once in five.

**Drags measured** (A = a build of 63bbc01e, B = 1d1cfa36, 3 alternated paced pairs at a load under 2, kept by the
others-CPU rule; median high end / p90 / GPU by timer): vine 1.5–2.1 17.1/18.8/8.7 against 17.1/19.1/9.0; vine 1.5–2.5
(with the new-text control N) the same stall in A, N and B, p90 43–64 for all; TV support 9.4/10.5/4.3 against
9.6/11.5/5.1 in the drags, and on the bench (6 rounds) 3.5–4.9 against 3.6–4.1 ms; vase 137.0/2,338/17.5 against
136.4/2,312/18.1, on the bench 7.26–7.29 against 7.10–7.12 ms (own program); plate 18.7/43.6/4.1 against 18.7/43.0/4.2;
flywheel (6 rounds, with C a byte-identical copy of A) 5.3/7.2/2.2 against 5.5/7.0/2.2, C 6.1/7.8/2.5 (B's first round
drew the drag by the generic program, its own program not cached yet). Not settled: the TV support's GPU time in the
drags is 19 % higher in B (the bench's frame is not, 3.6-4.1 against 3.5-4.9 ms), the vase's 0.6 ms higher, the
flywheel's median 0.2 ms; three pairs cannot tell these from the GPU's states, so they are measured again.

**The shelf under Auto.** The shelf probe's trial: 65–71 ms (A) and 65–66 ms (B), on the mesh (loaded rounds, a guide).
`auto.cjs`: run 2 (kept) 23 of 97 by rays, the shelf on the mesh at 66 ms. Run 1 said 96 of 97, but the shelf was not
judged within auto.cjs's 300 s wait and its first words ("Drawn by rays, from the exact formulas") were counted as rays:
auto.cjs should count a part not judged in time apart (a small fix of its own). Run 3 and A's run were not kept (load).
So the GPU frame is not what holds the shelf past the bar now: 7e measured each canvas picture of the trial at 22–25 ms
against an estimate of 65.

## Drags measured again (2026-12-25, after the review)

The first pairs left the TV support's GPU time 19 % higher in B and the vase's 0.6 ms higher. Measured again: A a build
of 63bbc01e, N the same code with one never-true line added to its revolution code (new shader text, same work: this
machine's driver no longer keeps new program texts), B the 1d1cfa36 build (a469c8d9 changes no shader). Rotated A/N/B,
each round started at a load under 2 and kept by the others-CPU rule (all kept, loads 1.1 to 1.9 at the start).
Median high end / p90 / GPU by timer query:

| drag | rounds | A | N | B |
|---|---|---|---|---|
| TV support 2.5–3.5 | 6 | 9.2 / 10.7 / 4.3 | 9.5 / 11.1 / 4.5 | 8.8 / 10.9 / 4.3 |
| vase belly 26–30 | 3 | 135.9 / 2,343 / 17.2 | 136.9 / 2,332 / 17.6 | 135.3 / 2,325 / 17.4 |

The TV support's GPU time per round runs from 2.3 to 5.0 ms in A, 4.0 to 5.5 in N and 2.3 to 4.8 in B: the GPU's fast
and slow states, which three rounds could not average out. The bench page (timer queries on the part's own frame, 6
alternated rounds of 30 frames, load 1.8 to 2.8 at the end): TV support faster program A 3.63–4.42 ms (median 3.97), B
3.59–4.58 (median 4.0), own program 50.7 against 50.7; vase faster program A 3.53–5.00, B 3.40–4.67, own program
7.25–7.28 against 6.97–7.12. So no slowdown on these parts: B's medians are within A's and the new-text control's
spread, and the bench's frames are the same or faster. How sure: within about 0.3 ms on the TV support's frame and 0.2 ms
on the vase's (the medians' gaps), not finer; the flywheel's 0.2 ms (5.3 against 5.5, 6 rounds) is as large as its
same-bytes copy's gap the other way (6.1).
