# Phase 7: research — where #66's time goes, and what the literature says

**Issue:** #66. **Phase:** 7 of milestone 1 ("One engine, one view"), #66 on its own (the owner's decision,
2026-12-02 21:38 UTC on #66). **Started on the owner's word:** "Yes and go" (2026-12-02 23:33 UTC); plan first, no
code before the owner's review.

## 1. Measurements (2026-12-03, Node 24.21, M-series Mac, milestone branch at b4afa76)

Method: `test/fixtures/507/D-six-windows.graph.json` with outputs `@c0` … `@c5` added (N = 1 to 6 windows cut one
after another), each built by a fresh `new Graph().evaluate( doc, { output } )`, best of three runs (warm and cold
differ by under 10 %: nothing is cached between fresh graphs). "Cut" is the time of N minus the time of N − 1.

| N | total ms | cut ms | face pairs intersected | skipped | curves | volume | expected | closed |
|---|---|---|---|---|---|---|---|---|
| 1 | 438 | 438 | 14 | 2 | 10 | 21245.7 | 21260.1 | yes |
| 2 | 977 | 539 | 37 | 24 | 24 | 19417.3 | 19429.2 | yes |
| 3 | 1777 | 800 | 69 | 66 | 42 | 17588.8 | 17598.3 | yes |
| 4 | 2469 | 692 | 110 | 128 | 64 | 15760.4 | 15767.4 | yes |
| 5 | 3638 | 1169 | 160 | 210 | 90 | 13932.0 | 13936.5 | yes |
| 6 | 4919 | 1281 | 219 | 312 | 120 | 12103.6 | 12105.6 | yes |

**BOOL-02 today:** 6th cut / 1st cut = 1281 / 438 = **2.9** (the target is at most 1.5). Volumes are within
0.07 % of the formula and every result is closed (BOOL-03 holds today).

**Curves grow with the square of N** (10, 24, 42, 64, 90, 120: second differences constant). The graph compiles the
chain into one Boolean of 13 operands: the disc (0), and for each window a sector (odd) and its hub cylinder (even);
the expression is disc ∧ ¬(s₁ ∧ ¬h₁) ∧ … ∧ ¬(s₆ ∧ ¬h₆). At N = 6 the 120 curves are:

| pair | curves | needed on the result |
|---|---|---|
| disc – sector i | 6 × 6 = 36 | yes |
| disc – hub i (full circles at z 0 and 6, the same two circles for every hub) | 2 × 6 = 12 | only the arc inside sector i |
| sector i – hub i | 2 × 6 = 12 | yes |
| **sector i – hub j, i ≠ j** | **2 × 30 = 60** | **no**: hub j matters only inside sector j |

So half the curves, and the pairs and shared stretches that come with them, are work whose result is thrown away.

**Why today's pruning (917c1c1, `activeBoxes`) misses them.** It keeps, per face, one box around the triangles that
may be on the result. A hub is one face (the whole cylinder), and its box is the whole cylinder (−9..9 in x and y)
for two reasons, both seen by printing the boxes at N = 2:
1. the six hubs are the same cylinder, so near hub j's triangles hub i is "undecided", and the coincidence rule
   ("an operand that coincides with one that matters is split along its edges too") keeps hub j's triangles wherever
   hub i matters: all around;
2. a face's kept triangles are merged into one box. Keeping a list of boxes instead (tried, not kept) changes nothing
   here: 219 → 195 pairs, still 120 curves. A variant with six different hub radii (9 to 10.25) gives the same
   curve counts, so the coincidence is not the only cause: sector faces are a few long triangles from the axis
   outward, whose boxes reach every hub.

**Profile of N = 6** (`node --cpu-prof`, inclusive time of the total 5.96 s):

| stage | share |
|---|---|
| `BrepBoolean.evaluate` | 91 % |
| surface–surface intersection (`SurfaceIntersect.analyze`, 219 pairs) | 30 % |
| `sharedStretches` (every pair of curves on a common face, point against polyline, O(P·Q)) | 19 % |
| face meshing and regions of the result (step 5) | 14 % |
| `insertTriplePoints` | 9 % |
| tessellation of operands (`Brep.mesh`), done again in `activeBoxes` and in step 5 | 9 % |
| `activeBoxes` | 7 % |
| classification | about 1 % |

## 2. What the reading says (full notes in `07-reading/`, every page read)

| source | what it gives #66 |
|---|---|
| Rossignac and Voelcker, "Active zones in CSG", ACM TOG 8(1) 1989 | The rule behind skipping: a face of operand A can be on the result only inside A's active zone Z(A) (Props. 8, 10, 11). For base ∧ ¬t₁ ∧ … the zone of a tool is base − ∪ other tools. A pair (A, B) is needed only where Z(A) ∩ Z(B) ∩ A ∩ B is not empty. Boxes may only be used to skip, touching counts as overlap (p.75, 78). It defines no S-bounds and gives no timings. |
| Requicha and Voelcker, TM-26 (Rochester 1984) | Generate and test; neighbourhoods for on/on cases; never intersect two faces on one surface (p.38); remember each new vertex (×3–4 at most, p.40); skipping pairs disjoint in space is the one "essential" speed-up (p.42). Pruning of n-ary trees is left to Tilove's TM-38 and TM-46. |
| Douze, Franco, Raffin, QuickCSG (arXiv 2017) | One pass over N solids with a three-valued vector (in, out, undecided) per cell; a cell is dropped once the expression is decided. Evaluating the expression three-valued is linear in N, where our truth table is 2ᵏ in the undecided operands and stops at 16. Uses random jitter: not for us. |
| Sheng, Li et al., non-incremental CSG, GMOD 2018 | Simplify the CSG tree per face with labels already known; intersections with operands that dropped out ("pseudo-intersections") never split a face. Faces grouped by the operands they meet share labels (Prop. 1). Big cylinder − 28 small ones: 0.31 s. |
| Zhou et al., mesh arrangements (2016; the file we have is the talk, not the paper) | Cells and patches; crossing a patch of X changes X's winding number by one: the same rule as our region graph. Coincident pieces cut once for both solids. No pruning. |
| Cherchi et al., interactive and robust mesh Booleans, TOG 2022 | 700 spheres carved as 701 inputs or as one: 1.1 s either way. The number of operands should cost nothing when they do not interact. |
| Barbier et al., Lipschitz pruning, EG 2025 | Per cell, rewrite the tree into a smaller one exactly equal there; children start from the parent's pruned tree. For us: certified bounds from NURBS control hulls in place of distance bounds. |
| Xu et al., JCAD 2026; Liang et al., JCAD 2025 (on #66) | Intersect once, record, rebuild once; box hierarchy over sub-shells; classify once per face group at the seam. Not to copy: majority vote, merging vertices by sorted coordinates. |

**Agreement across the sources.** Skip pairs that cannot meet on the result (active zones), at a granularity finer
than whole faces; do the coincident work once per carrier surface, not per pair; never let an operand that does not
matter at a place split a face there. None of it needs a tolerance merge, a weld or a vote.

## 3. Findings outside phase 7 (not acted on here)

- `BrepBoolean.classify` (around line 2017) decides a region "by majority over a few of its largest triangles", and
  `seamSides` (around line 912) decides a side "by a clear majority" of weighted votes (0.9). The owner's rule is that
  a disagreement is reported, never voted. This belongs to #250's stage 3 (classification by propagation, parked to
  milestone 4); proposed as its own issue.
- `~/papers/boolean-speed/zhou-2016-mesh-arrangements.pdf` is the talk's slides. The paper's open copy is on the
  authors' page (cs.columbia.edu/cg/mesh-arrangements).

## 4. Levers, ranked by the profile

1. **Exact active zones at sub-face granularity** (Rossignac–Voelcker; Lipschitz; Sheng). Bound each face's active
   part by boxes of parameter-space sub-patches (control-hull boxes, certified), refined while undecided, against
   the expression evaluated three-valued (QuickCSG), so that hub j is active only inside sector j and sector i's
   faces only away from the axis. Targets the 60 needless curves, their pairs (30 %) and their stretches (19 %).
2. **Coincident operands decided once per stretch**: of coincident faces, the one whose operand matters there
   carries the boundary, so a copy outside its own operand's zone stays inactive (TM-26 p.38; Zhou; Sheng's
   pseudo-intersections). Without it lever 1 still keeps the six hub copies active.
3. **Search, not geometry, in `sharedStretches` and `insertTriplePoints`**: a segment index instead of every point
   against every polyline. Same arithmetic on the same candidates, so the same bits (19 % + 9 %).
4. **Tessellate each operand face once per Boolean** and reuse it in `activeBoxes`, the mesh BVHs and step 5 (9 %).
5. **Intersection restricted to active sub-domains** (the 96 × 96 search grid covers the whole face today). Later,
   only if 1 to 4 do not reach BOOL-02.

Not chosen: cutting the chain one Boolean at a time needs Booleans of results (milestone 3's exact-Booleans plan);
merging identical tools by geometry needs a surface-identity test we do not have (rotated copies have different
control points).
