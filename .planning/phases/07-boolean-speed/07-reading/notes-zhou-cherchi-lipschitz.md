# Reading notes for nurbs-ts #66 (n-ary cuts get slower per cut)

Papers read with `mineru parse` (standard tier), every page. Page numbers below are PDF pages.

**Source warning, read first.** `~/papers/boolean-speed/zhou-2016-mesh-arrangements.pdf` is **not the paper**. It is the
107-slide Keynote talk deck (PDF metadata: Creator "Keynote", title "Mesh_Arrangements"). There is no main paper of
~15 pages and no supplement in it, so there is no supplement table of contents to skim. I read all 107 slides: the
text through mineru, and 30 key slides as images (`mineru read ... --format image`). Slides carry little text, so
the Zhou section is thinner than the paper would be. Where the paper's content matters, I cite what Cherchi et al.
say about Zhou (they benchmark it) rather than my memory. If the paper itself is wanted, it is ACM TOG 35(4), 2016,
and needs fetching.

Scratch files: `zhou.md` (slides 1–20), `zhou2.md` (slides 21–107), `cherchi.md`, `lip.md`, slide images in `zimg/`.

---

## 1. Zhou, Grinspun, Zorin, Jacobson, "Mesh Arrangements for Solid Geometry" (SIGGRAPH 2016) — talk slides

### Summary

- **Motivation (p.5–10, p.38).** Thingi10K: 84% without degeneracies, 78% manifold, 74% single component,
  69% without coplanar intersections, 55% without self-intersections. 86% are "PWN" meshes, 51% solid.
- **Input class (p.26–37).** A PWN mesh induces piecewise-constant winding numbers (p.26). It may be non-manifold,
  self-intersecting, nested, overlapping, multi-component, degenerate; it must not be topologically open (p.36–37).
  A "solid mesh" is PWN with a 0/1 winding field and no self-intersections (p.27). Winding number
  w(p) = (1/4π) Σ Ω_f(p), after Jacobson et al. 2013 (p.22).
- **Arrangement and labels (p.39–50).** All input meshes together cut space into cells. Each cell carries a
  vector of winding numbers, one per input, (w_A, w_B, w_C) (p.47–50: the 8 possible 0/1 vectors for three solids).
- **Algorithm (p.51–55), three steps:**
  1. *Resolve (self-)intersections* (p.56–57): split all triangles along all intersections, exactly. Pitfall on
     p.57: "CDT is not unique, overlapping triangle needs to be consistently resolved". Two coplanar overlapping
     triangles must be cut the same way from both sides, otherwise the two copies disagree.
  2. *Extract cells* (p.59–70): starting from an extreme point (p.59–61, orange vertex), walk patches to the
     boundary of the outer cell; at each non-manifold intersection edge, patches are **sorted around the edge** and the
     next one taken (p.64–66). p.66 shows why this must be exact: rounding the edge direction flips the
     cyclic order of patches. Nested components that touch nothing (p.67–69, the B's hole) are placed by locating
     one of their points in an already-built cell (a segment to a point, then a "star" of patches at the closest
     point decides the side). Result: a **bipartite cell–patch graph** (p.70).
  3. *Propagate winding numbers* (p.71–78): the outside cell is (0,0,0) (p.73); crossing a patch of mesh X changes
     w_X by one, the sign given by the patch orientation; labels flood through the cell–patch graph (p.74–77).
- **n-ary operations (p.78, p.105).** An operation is a predicate on the label vector; the output is the set of
  patches separating a selected cell from an unselected one. One arrangement gives every Boolean of the inputs:
  the conclusion slide shows eight different outputs of the same three letters (p.105). Cherchi et al. summarise
  it the same way: cells "labeled with winding numbers", Booleans by "selecting a subset of the cells" (Cherchi p.3).
- **Localisation / pruning.** None in the slides. Everything is intersected and labelled globally. Future work
  is "Boost performance with adaptive techniques" (p.106).
- **Complexity.** No formula in the slides. Cherchi et al. measured Zhou's propagation: it does not scale on huge
  meshes (Cherchi p.11) and slows as the number of inputs grows: 700 separate inputs vs. the same geometry merged
  into one mesh took 38 s vs. 6.8 s (>5×); 500 stones took 170.93 s vs. 61.01 s (2.8×) (Cherchi p.12).
- **Results.** Self-union of Thingi10K (p.79–83): output produced 100% (CGAL 73.4%, Carve 99.9%,
  QuickCSG 99.9%, Cork 94.1%, Attene 98.3%); closed 100%; PWN 100%; self-intersection free 100%
  (CGAL 51%, Carve 60%, QuickCSG 62%, Cork 61%, Attene 70%). Median time 0.25 s (CGAL 1.7 s, Carve 0.22 s,
  QuickCSG 0.05 s, Cork 0.06 s); the slowest cases reach a few hundred seconds (p.83). Barki et al. dataset: 1404
  results, all pairs × four operations (p.84–96). Reverse Boolean (p.97–98), bunny carved by 10,000 successive
  subtractions (p.99–100), swept volumes (p.101–102), CNC milling (p.103–104).
- **Limits.** Exact rational arithmetic (CGAL) is slow: the median is ~5× QuickCSG/Cork (p.83). Output is
  snap-rounded to floats (p.66 shows rounding as a hazard). Inputs must be PWN; repairing non-PWN is future work (p.106).

### What transfers to exact B-reps (under our rules)

- **The cell–patch graph is our region graph, seen from the other side.** Zhou floods *cells* across *patches*;
  we flood *face regions* across *edges*. Our "own edge: same side of every other solid" and "seam: the side of the
  seam's other solid flips" are the same rule as Zhou's "crossing a patch of X changes w_X by one" (p.74–77).
  So the classification design is already the right one, and the profile agrees (classification ~1%).
- **One label vector per region, Boolean as a predicate (p.47–50, p.105).** If the region graph carries a full
  in/out vector over all 13 solids, *any* n-ary expression is a cheap per-region predicate. Nothing more to gain for #66.
- **One seed per connected component (p.67–69).** Point location is only needed once per component of the graph,
  and every other label follows by propagation. A disagreement found while flooding is a conflict to report.
  Zhou never needs to vote because the arrangement is exact. We get the same by reporting conflicts, never voting.
- **Consistent resolution of coincident pieces (p.57).** Overlapping coplanar pieces must be cut *once* and seen
  identically by both solids. This is the role of our "shared stretches".
- **Exact cyclic order around an edge (p.64–66).** Sorting faces around an intersection edge must not depend
  on rounding. For us, decide it from exact surface normals and curvature at the edge, not from a tessellation.

What does not transfer: exact rational constructions (NURBS–NURBS intersection curves are not rational
constructions of the input), snap rounding of the output (p.66; forbidden by our rules), the mesh-based winding
number integral (p.22; a mesh is never the truth here).

### Ideas for #66 tied to Zhou

- Z1 (low): check that point location runs once per graph component, not once per region or per solid (p.67–69).
  Classification is 1% now, so this protects the future, it does not fix #66.
- Z2 (medium): build coincident pieces once, canonically, for the pair of surfaces, and give the same piece to
  both solids (p.57). This targets the 16% "shared stretches" if they are computed per ordered pair or per face pair.

---

## 2. Cherchi, Pellacini, Attene, Livesu, "Interactive and Robust Mesh Booleans" (ACM TOG 2022, arXiv 2205.14151)

### Summary

- **Pipeline (p.2, p.4–5).** Two steps: (1) a mesh *arrangement*: all input triangles go into one soup, tagged with
  their source mesh (p.5); triangles are split along intersection points then segments, giving patches bounded by
  closed loops of non-manifold edges (p.4); (2) *in/out classification* of each patch against each input mesh,
  then a filter by the operator (p.5). Inputs must be manifold, watertight, without self-intersections (p.4).
- **Arrangement speedups (p.5–6), 3–8× over Cherchi 2020:**
  - *Cached predicates* (p.5): orient3D splits into plane terms and point terms; the plane's four 3×3
    determinants are cached per input triangle, so each test is a 4D dot product.
  - *Segment insertion* by an O(n) method (Livesu et al. 2021) instead of an O(n²) earcut (p.5–6).
  - Data-parallel degeneracy removal, adjacency, intersections and triangulation; a parallel octree; swiss
    tables, arena allocators, small-array adjacency (p.6). Patch construction did not parallelise well (p.6).
  - Intersection points are *implicit* (indirect predicates, Attene 2020), so tests stay exact without rationals (p.3).
- **Classification by one ray per patch (p.6–8, Algorithm 1 on p.6).** For each patch: take a point p in it,
  shoot an axis-aligned ray to a point beyond the scene box (p.7). For each input mesh M, take the *first* hit; the sign
  of the tetrahedron (hit triangle, p∞) says inside or outside (Fig. 5, p.6). Cost scales with the number of
  **patches**, not triangles (p.6). The ray origin is found by a cascade: float barycentre of a patch triangle,
  checked by an exact 2D point-in-triangle test, then other triangles, then exact rationals as last resort
  (p.7). Of 80K rays, 2% needed this; never the rational step (p.7). Exact ray–triangle tests use the same octree as
  the arrangement (p.7). Hits on edges or vertices: perturb p∞ with `nextafter` until the hit is inside a triangle
  (p.8); never needed on 3.8K real Booleans, one step always enough on a constructed case (p.8).
- **n-ary operations.** "Variadic" Booleans of n meshes with union, intersection, subtraction (p.4). Each patch
  gets an in/out bit per input mesh (Algorithm 1). The output keeps patches according to the operator, e.g. union =
  patches of M1 outside M2 plus patches of M2 outside M1 (p.5). The paper gives no general expression trees,
  only one operator over all inputs (p.4, p.11).
- **Localisation.** An octree for intersection candidates and for rays (p.6–7). Classification is local to a patch
  (one ray). No pruning of the expression.
- **Complexity.** Segment insertion O(n) per pocket (p.6). Classification ~ (#patches × #meshes) rays-against-mesh
  tests, each accelerated by the octree (p.6).
- **Results.** Interactive at 100–120K triangles (p.9). Rotation demo: 200K triangles, 0.14 s average vs 1.50 s
  libigl/Zhou (Table 1, p.9). Thingi10K, 3814 Booleans: 4.5 min vs 28.3 min for Zhou; arrangement 4 vs 22.5 min
  (5.5×); Boolean part 0.47 vs 5.8 min (12.2×); classification 2.38–101×, 11.34× on average (p.11). Huge meshes
  (3.3–21.6M triangles): ~25× overall, arrangement ~11×, Boolean part ~6× or ~80× (Table 3, p.10–11).
  **Variadic (p.11–12):** Fertility minus 700 spheres: 1.1 s whether given as 701 inputs or as 2 (spheres merged);
  vase minus 500 stones: 7.49 s vs 7.59 s. So the number of inputs adds no cost when they do not interact.
  Zhou on the same: 6.8 s vs 38 s, and 61.01 s vs 170.93 s.
- **Limits (p.12).** Not interactive above ~200K triangles; no cascaded Booleans, because output is snapped
  to floats; no reuse between frames (caching acceleration structures and adjacency is listed as the obvious next step).
  ARAP can create self-intersections that break the input assumption (p.10).

### What transfers to exact B-reps

- **The "n inputs cost no more than 2" test (p.11–12).** The cleanest diagnostic for #66: run
  disc − (W1 ∪ … ∪ W6) as a 13-solid n-ary Boolean, and again with the six disjoint windows merged into one
  solid of six shells. In Cherchi both take the same time; in Zhou the separate version is 2.8–5.6× slower. If ours
  differs, the overhead is per-solid bookkeeping (all-pairs loops, per-solid passes over every region), not geometry.
- **Cost should follow interaction, not count (p.6, p.11).** Their arrangement only splits triangles that meet.
  With windows that do not touch each other, the window–window pairs should cost a box test and nothing more.
- **Cache per-surface data reused across pairs (p.5).** Their plane determinants are computed once per triangle
  and reused for every point. Our analogue: per-face data reused by every pair the face takes part in (bounding
  hierarchy of the Bézier patches, normal cones, analytic type and parameters of planes/cylinders), built once per
  Boolean instead of once per face pair.
- **Classify per region with one exact query (p.6).** Already true (1%). Their cascade (cheap test first,
  exact fallback, p.7) fits our rules when the cheap test is *certified* (it either decides or says "don't know").
- **Provenance as a set (p.4).** An output piece can belong to several inputs where boundaries coincide. Keep the set.

What does not transfer: indirect predicates and float snap rounding (mesh-only; output snapping is forbidden
here); perturbing the ray with `nextafter` (p.8) is acceptable only as "shoot another ray"; two rays that
disagree are a conflict to report, never a vote.

### Ideas for #66 tied to Cherchi

- C1 (high, first): the merged-vs-separate timing experiment (p.11–12), with N = 1…6 windows, both forms. It
  tells in an hour whether the 2×-per-cut comes from the number of solids or from the geometry.
- C2 (high): make every pair loop solid-pair-sparse: a box/hull test between *solids* first, then between faces, so
  window–window pairs that cannot meet are never sent to SSI or to the shared-stretch search (p.6–7, octree for candidates).
- C3 (medium): cache per-face SSI precomputation once per Boolean and reuse it across all pairs (p.5).

---

## 3. Barbier, Sanchez, Paris, Michel, Lambert, Boubekeur, Paulin, Thonat, "Lipschitz Pruning: Hierarchical Simplification of Primitive-Based SDFs" (Eurographics 2025, CGF 44(2))

### Summary

- **Problem (p.1–2).** Sphere tracing a CSG tree of thousands of SDF primitives evaluates every primitive at every
  step. They compute, per region of space, a **pruned tree** equal to the full tree inside that region (p.3–4).
- **Operators (p.3–4).** Binary tree; leaves are primitives, inner nodes union/inter/sub, hard or smooth with blend
  radius k. Constraint (1), p.4: when |a′ − b′| > k, the operator equals one of its operands (or its complement),
  with sign flags s, c_a, c_b per operator (table on p.4; SUB has c_b = −1).
- **Pruning, two traversals (p.5–7).** *Traversal 1* (post-order, Procedure 1, p.6): evaluate each child at the
  cell centre p; since every node is 1-Lipschitz, if |f1(p) − f2(p)| ≥ k + 2R then |f1 − f2| ≥ k on the whole
  cell of radius R (p.5). The operator is then **skipped** and the losing child **inactive**. *Traversal 2*
  (pre-order, Procedure 2, p.7): a node is kept if active with no inactive ancestor; skipped nodes are bypassed
  by re-parenting, and complement flags are multiplied down (p.6–7).
- **Hierarchy (p.6).** Coarse grid, subdivide 4×4×4, and the **child prunes its parent's already-pruned tree**,
  so work and memory shrink level by level. Levels 4³, 16³, 64³, 256³ (p.8). Any hierarchy works (octree, kd-tree) (p.6).
- **Far-field culling (p.6–7).** If |f(p)| > C·R (C = 2), the cell holds no surface and the whole tree becomes the
  constant sign(d)(|d| − R), a valid lower bound (p.6–7).
- **n-ary expression.** A general expression tree of union/inter/sub; the pruning works for any such tree (p.3–4).
- **Results (p.8–11).** RTX 4060 laptop, 1920×1080. Pruning 0.72–14.29 ms for 43–6023 nodes; sphere tracing
  speedups ×8 to ×629 (Monument, 6023 nodes) (Table 1, p.9). Average active nodes per cell close to 1 with
  far-field culling, e.g. City 691 nodes → 1.05 average, max 14 (Table 2, p.11). Without the hierarchy most scenes
  overflow memory (Table 1). Lipschitz bounds prune as well as interval or affine arithmetic, with one evaluation
  (Fig. 8, p.7). Dense clusters (Fluid, 28k particles) prune poorly (p.8, Table 2: max 1202 per cell). Large blend
  radius k hurts (Fig. 14, p.10). Bounding boxes per node are called impractical for smooth operators (p.10).
- **Limits (p.10).** Needs 1-Lipschitz primitives (else divide by a Lipschitz bound). Dense uniform grids (sparse
  adaptive is future work); no incremental update of the pruning structure yet. The text cites an Appendix A
  (p.5) that is not in this 12-page file.

### What transfers to exact B-reps

This is a pruning method for the **expression**, local to a box of space. It is the same idea as Rossignac–Voelcker
active zones (also in `~/papers/boolean-speed/`, outside this reading).

- **The bound is the part that changes.** An SDF gives a distance from one evaluation. A NURBS B-rep gives
  **certified enclosures**: the convex-hull property of control points bounds each face, and so each solid's boundary,
  without any tolerance. For a cell (box) and a solid S there are three certified answers: the boundary of S misses
  the cell and the cell is inside S; it misses and the cell is outside; or "may touch". A point-in-solid query is
  needed only to choose inside or outside in the first two cases, and one per cell is enough (or propagate from the parent cell).
- **Procedure 1 for hard CSG (k = 0).** With per-cell states, the n-ary expression simplifies exactly like p.6:
  - a ∪ b with b certified-outside the cell → a; with b certified-inside → "full";
  - a − b with b outside → a; with b inside → "empty";
  - a ∩ b with b inside → a; with b outside → "empty".
  The pruned expression of a cell lists the solids whose boundary can show up in the output there.
- **Far-field = constant cells (p.6–7).** A cell whose pruned expression is "empty" or "full" has no output surface.
  Any face region in it is decided without SSI or shared-stretch work.
- **Hierarchy (p.6).** Subdivide only cells whose pruned expression still has ≥ 2 solids whose boundaries may
  touch. Each child starts from its parent's pruned list. SSI is then asked only for face pairs that share a leaf
  cell *and* whose solids are both still active in that cell's expression.
- **Exactness.** The pruned expression is equal to the full one inside the cell (p.4, Fig. 3), so the output
  does not change. Nothing is snapped or welded; pruning only decides *which* exact computations to run.

What does not transfer: distance values and Lipschitz constants (B-reps have no cheap global distance; hulls take
their place); smooth blending (k > 0); far-field *constants* used as geometry (they are lower bounds; here they
may only decide that a cell holds no output surface); GPU dense grids.

### Ideas for #66 tied to Lipschitz pruning

- L1 (high): **expression-aware pair filtering.** Before SSI, drop pairs whose intersection cannot show up in
  the result. For disc − (W1 ∪ … ∪ W6) with windows whose hulls do not overlap, no cell keeps two windows
  active, so no Wi–Wj face pair is ever sent to SSI; this falls out of Procedure 1 (p.6) mechanically. (If two
  windows do overlap, their curve bounds the union and is kept, as it must be.) Also, window faces in cells that are
  certified outside the disc drop out. The SSI share then grows with the number of cuts (disc × window pairs),
  not with pairs of solids.
- L2 (high): **hierarchical active-solid lists (p.6, Fig. 7 p.5).** An octree over the part; per cell, the pruned
  solid list from the parent; leaves feed the face-pair broad phase. This replaces a global all-pairs loop with a
  cost that follows the windows' interactions.
- L3 (medium): **empty/full cells skip shared stretches (p.6–7).** Coincident boundary pieces matter only where
  the pruned expression keeps both solids. Run the shared-stretch search only in those cells (targets the 16%).
- L4 (low): **reuse the pruned structure between edits** (future work, p.10): when one window moves, only cells
  that its old or new hull touch need pruning again. Useful for the graph's re-evaluation, not for one build.

---

## Ranked ideas for #66 (across the three papers)

1. **Measure first: n separate tools vs. the same tools merged into one solid** (Cherchi p.11–12), N = 1…6.
   Equal times: the cost is geometric. Separate slower (Zhou showed 2.8–5.6×): the cost is per-solid
   bookkeeping, and ideas 2–3 address it. Also log SSI calls and shared-stretch calls per N. A ~2× growth per cut
   with only disc–window pairs genuinely interacting points to quadratic or worse pair loops.
2. **Expression-aware pair pruning (active zones)** (Lipschitz p.5–7, Procedure 1/2). Hard-CSG rules on certified
   hull/box tests decide which solid pairs and which face pairs can bound the output. Expected effect: SSI work
   linear in the number of cuts for disjoint windows. Exact: decisions only, no geometry changed.
3. **Hierarchical cells carrying the parent's pruned solid list** (Lipschitz p.6, Fig. 7) as the broad phase for
   SSI and shared stretches; one octree shared by both (Cherchi p.7 shares theirs between intersection and rays).
4. **Shared stretches once per surface pair, canonical, given to both solids, only where both stay active**
   (Zhou p.57; Lipschitz p.6–7). Targets the 16%.
5. **Per-face SSI precomputation cached per Boolean** (Cherchi p.5): bounding hierarchies, normal cones,
   analytic type. Targets the constant factor of the 36%.
6. **Keep classification as is**: one seed per graph component, flooding over own edges and seams, conflicts
   reported (Zhou p.67–77; Cherchi p.6). It is 1% and already has the right structure; no work here for #66.

Hard rules check: none of these ideas snaps, welds or votes. 2–4 only skip computations that a certified
enclosure test proves cannot change the output; a "may touch" answer always falls through to the full exact path.
