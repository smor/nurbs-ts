# Reading notes for #66 (n-ary Boolean speed): QuickCSG and Sheng et al.

Both papers were read in full with `mineru` (QuickCSG 23 pages, Sheng 16 pages). Figures and tables whose markdown came
out garbled were checked as page images: QuickCSG p.17 (Fig. 14 and the Carve table), p.18 (Table 1), and Sheng p.8 and
p.10 (Fig. 9, Proposition 1, Fig. 11). Page numbers are the PDF pages. They match the printed numbers in both papers.

Markdown sources:
- (a local parse, `quickcsg.md`, not kept)
- (a local parse, `noninc.md`, not kept)

---

## Paper 1: Douze, Franco, Raffin, "QuickCSG: Fast Arbitrary Boolean Combinations of N Solids", arXiv 1706.01558 (2017)

### 1. Summary

**The problem and the main idea (p.1–2, p.4).** Classic Booleans work on two solids at a time, in three separate
stages: subdivide, classify, rebuild. N solids go through a CSG tree that builds intermediate solids. QuickCSG computes
the result of any n-ary expression in one pass, with no intermediate solids. It does this with a "vertex-centric view"
and "a single KD-tree exploration" over all inputs together. Subdivision and classification happen in the same step:
the KD-tree splits only where the result's surface can be, so "its depth and size" depend on the output, not the input
(p.2). The paper argues that keeping subdivision and classification apart is "inherently suboptimal" (p.4).

**Assumptions (p.4–5).** Each input is a closed, orientable 2-manifold. Vertices are unique. Facets are convex with a
single loop (the paper says the method extends to non-convex facets with holes). Inputs are assumed to be in **general
position**. Degenerate cases are avoided with double precision plus jitter, not handled (p.5, §6.4.1 p.13):
- each mesh gets a random translation, and the true vertices are recomputed afterwards;
- the whole input gets a random rotation, so that no facet lines up with a KD axis.

**The expression (p.5).** The expression is a function f: {0,1}^n → {0,1}. It is applied to a point's *indicator vector*
I(x) = (I_1(x)…I_n(x)), and I_f(x) = f(I(x)). The vector is stored as a bit field in a machine word (64-bit, p.14), so
evaluating f costs about the same whatever n is: a word test or a lookup table. f does not have to be a tree. The paper
uses n-intersection (min), n-union (max), xor, and "min-k" (inside at least k solids). min-k would need a tree of
combinatorial size (p.5). Fig. 2 (p.3) shows expressions that a binary tree cannot evaluate without degeneracies,
because the facets of one solid end up on both sides of a union.

**Classifying the result's vertices (p.5–6).** In general position, a vertex of the result has one of three orders:
- order 1: an input vertex;
- order 2: an edge of one solid crossing a facet of another;
- order 3: three facets of three solids meeting.

The order is the number of "surface" bits in the vertex's indicator vector. Each surface bit is flipped 0/1, which gives
a *classification vector* b of 2^order values of f:
- order 1: the vertex is kept iff b0 ≠ b1;
- order 2: it is kept iff b is not symmetric along either axis (eq. 8). A symmetric b means the vertex sits in the middle
  of an edge of the result, or does not touch the result at all;
- order 3: the same test on all three axes (eq. 10). If one or two of the conditions hold, the vertex lies on a face or
  an edge of the result.

For two solids, every order-2 candidate is kept (p.6). The brute-force version (Fig. 5, p.9) runs over pairs and
triples of facets, so it is quartic in the worst case.

**Rebuilding faces from looplets (p.8–10).** A *looplet* is a piece of a loop through one vertex: an incoming direction,
the vertex, an outgoing direction, and the face with its orientation (+ kept, − flipped). An intersection edge's
direction is the cross product of the two face normals. The same bits that classify a vertex also decide which looplets
it has: at most 48 for an order-3 vertex (p.8–9). Faces are built per input facet, in 2D: start from any looplet and
follow its outgoing direction to the nearest matching looplet ("First"). Sorting the vertices along each edge makes this
O(r log r) (p.10). The result can have non-convex faces, holes, and + and − pieces of the same input facet. The final
faces are tessellated once, at the end (p.10).

**The KD-tree exploration (p.10–13, Fig. 11 p.12).** Each cell has a ternary indicator vector over {0, 1, u}, where u
means the solid's surface passes through the cell. f is extended to ternary logic (eq. 11): a cell is outside an
intersection as soon as one bit is 0, and inside a union as soon as one bit is 1. KDVertices(cell):
1. If f(I(c)) ≠ u, return nothing: the cell is wholly inside or wholly outside the result.
2. If only one solid is undecided, return its primitives as they are (copy them to the output).
3. If the cell has at most F_max = 20 facets, run the brute-force CSGVertices.
4. Otherwise, split at the middle of the box's longest side (simple heuristics beat the advanced ones, p.11–13). Then
   update the undecided bits of both children with isInside, and recurse.

Child bits are decided locally, with no ray shooting (p.13). While splitting, keep the extreme vertex in the split
direction. If a child no longer contains any primitive of solid i, its bit i comes from the normal of the facet next to
that vertex that is "most parallel" to the split plane. Points in leaves get their bits the same way (§6.4 p.13):
- s if the point is on a facet of the solid;
- the cell's bit if that bit is decided;
- otherwise, a ray to a polygon of that solid in the cell, the nearest hit, and the sign of the dot product with its
  normal.

The tree is never stored. Fig. 10 (p.12): in a dragon-minus-dragon difference, almost all leaves are copied or pruned.
Leaves that call CSGVertices find 0.56 order-2 vertices each on average.

**Parallelism (p.13–14).** The exploration runs as TBB work-stealing tasks. Below 80 facets a subtree runs sequentially.
The top-level splits use an internal parallel for. Efficiency stays above 80% up to 8 cores (T1) and 20 cores (T2, H)
(p.18).

**Complexity.** The paper claims O(m log h), where m is the input size and h the output size (p.1, p.4, p.17). The
experiment fits time ∝ (m + s) log h, where s is the number of polygon splits (Fig. 16, p.18). The formal analysis is
cited as "Section ??" (p.18): there is no proof in this version.

**Results** (single core unless noted).
- **Against Carve** (p.15): 4–14× faster. Sphere minus sphere: 0.077 s against 0.342 s. Union of 30 cubes: 0.077 s
  against 0.495 s.
- **Against MeshWorks** (GPU) (p.15): 10–40× faster.
- **Against Pavic et al.** (p.16): 5 to over 100× faster.
- **Against Feito et al.** (p.16): 4–5× faster at the same core count. Armadillo: 0.57 s against 2.71 s on one core.
- **Large tests against Carve** (p.17):
  - T1 = 25 toruses minus 25 toruses: 0.297 s against 4.652 s.
  - T2 = min-2 of 50 toruses: 0.596 s. Carve gave only a partial result in 94.8 s.
  - H = 42 visual-hull cones: 1.720 s against 26.33 s.
- **Speedup with input size** (p.17): the gap over Carve grows to 60× on one core and 150× on 4 cores at 1M facets.
- **Same expression, different grouping** (Table 1, p.18, 4 threads):

  | Test | Single n-ary | Binary tree | Sequential | Best grouping |
  |---|---|---|---|---|
  | T1 | 0.125 s | 0.363 s | 0.619 s | "25,2": 0.111 s |
  | H | 0.524 s | 2.396 s, 9147 errors | 2.244 s, 50258 errors | — |

  The paper's explanation for T1: with fewer meshes at a time, fewer indicator bits have to be computed for unrelated
  parts.
- **OpenSCAD/CGAL** (p.19): 16 min and 7 min against 1.46 s and 0.3 s. Evaluating everything at once was slower
  (3.8 s for Balljoint) than grouping G = 8 meshes at a time (0.96 s, 30% better than binary). The paper's explanation:
  the CSG tree already groups shapes that are close in space.
- **Very large inputs** (p.20): 31M facets in 15 s and 24M triangles in 8 s, on a 12-core machine.

**Limits.**
- No degenerate input. CAD inputs still show "localized degeneracies, even with jittering" (p.19).
- Self-intersecting input makes isInside wrong. The result then has a hole, which is reported and returned anyway
  (Fig. 13, p.14–15).
- No exact arithmetic. The authors suggest Simulation of Simplicity as future work (p.21).
- The authors also say the method could extend to parametric surfaces: the topology analysis is "identical with curved
  facets" (p.21). Not done in the paper.

### 2. What transfers to exact B-reps, and what doesn't

| Idea | Transfers? | Against our rules |
|---|---|---|
| f on an indicator vector, evaluated once per piece (p.5) | **Already ours**: `BrepBoolean.evaluate(solids, expr)` takes `expr(inside[])`. | Fine. |
| Ternary {0,1,u} pruning of space cells (p.10) | **Yes.** `activeBoxes` does this already (Rossignac–Voelcker active zones), per group of a face's triangles. | The mesh is only a search aid. It is acceptable as long as the margins are conservative and the exact curves are traced on the surfaces. |
| Evaluating f in ternary logic, in time linear in n (p.10, "truth tables … easy to build") | **Yes.** Our `matters` instead enumerates 2^|undecided| assignments (capped at 12). | Fine. Exact logic. |
| One joint exploration of all N solids instead of an i<j loop over pairs (p.10–12) | **Partly.** NURBS faces cannot be clipped cheaply to cells. Cells can still be used as *search windows* that restrict where pairs are searched. | The cells must never become geometry. |
| Copy a cell when only one solid is undecided (p.12) | **Yes**, as a test that skips work for a face: no cut, no pair. | Fine. |
| Child bits decided locally from an extreme vertex's facet normal (p.13) | **Weakly.** On curved faces, "the facet closest to the split plane" is not a valid side test. The exact version is ours (`seamSides`): step off the seam in the tangent plane. | Fine only if the test is exact. A sign taken from a mesh normal near a tangency would be a guess. |
| Vertex orders and classification vectors (p.5–6) | **Yes, conceptually.** Our triple points (`insertTriplePoints`) are the order-3 vertices. The symmetry test (eq. 8/10) tells which crossings are real corners of the result and which are "pseudo" points in the middle of a result edge. | Fine. Exact. |
| Looplets: topology from local predicates only (p.8–10) | **Maybe later.** It is a clean way to build result loops without a global tessellation. | Fine. |
| General position plus random jitter (p.5, p.13) | **No.** | Breaks determinism (`Math.random` is banned in `src/`). It changes the geometry, which breaks exact-surfaces-are-the-truth. It also hides exactly the case #66 needs: the coincident boundary pieces ("shared stretches"). |
| Failing "gracefully" with holes (p.14) | **No.** | Manifold output is a hard requirement. Failures must be reported, never shipped. |

### 3. Ideas for #66 from QuickCSG (ranked)

1. **Restrict each surface–surface intersection (SSI) to the active zone, not the whole face (p.10–12, Fig. 10).**
   `activeBoxes` already finds, triangle by triangle, the part of each face where the expression can change. It then
   collapses that part into **one box per face** (the `out` box in `visit`). It uses the box only to skip pairs, and
   `SurfaceIntersect.analyze` still searches both faces' whole domains on a grid of up to 96×96.
   - For a disc face cut by six windows, the box covers all six windows. So each window–disc pair searches the whole
     disc face, and SSI cost grows as N × (full disc grid).
   - QuickCSG instead recurses only into cells that are undecided for ≥ 2 solids.
   - Proposal: keep the kept leaf cells as a list, not a union box. Pass each pair only the parameter sub-rectangles of
     its two faces that lie in leaves both faces reach.
   - The exact curves are still traced on the surfaces, and the cells only seed the search.
   - Needs: `IntersectionCertificate` extended to "proven complete within the given sub-domain", plus a proof that
     outside it no point can be on the result.
   - Targets the 36% spent in SSI.
2. **Evaluate the expression in ternary logic instead of enumerating 2^k (p.5 eq. 2–5, p.10 eq. 11).**
   - `matters(X, free)` loops over `1 << vary.length` assignments. It treats anything above 12 undecided operands as
     "matters", so pruning stops there.
   - With 13 solids, the large top-level boxes of the disc's faces overlap many windows, so k is large exactly there.
   - A per-cut doubling is the signature of a 2^k term. Before anything else, measure the time spent in `activeBoxes`
     against the number of cuts.
   - If it is the term, compile the graph's expression to a tree evaluated in Kleene three-valued logic. Then
     "L matters" becomes f(L=0, u…) ≠ f(L=1, u…) or either is u: linear in n, conservative, exact. The 16-operand cap
     can then go too.
3. **Skip whole faces where at most one solid is undecided (p.12, case 2).**
   - A face whose active zone is empty is either kept or dropped as a whole. QuickCSG does not split such cells.
   - We still tessellate it with its cuts and classify every region. Short-cut those faces: no pairing, no
     cut-tessellation.
   - Small, safe, and helps every Boolean.
4. **Group the windows by space before the n-ary (p.18 Table 1 "25,2"; p.19 G = 8).**
   - QuickCSG itself found one big n-ary slower than grouping when the parts are unrelated. Their explanation is
     indicator bits computed for "unrelated components".
   - Cheap experiment: disc minus (windows grouped by overlapping boxes) against one 13-solid n-ary.
   - Watch out: the same table shows that intermediate solids add degeneracy errors (H: 9147 and 50258 errors). With
     shared hub cylinders, intermediate solids may make shared stretches worse.
   - Use this as a measurement, not a fix.
5. **Parallelise the independent work by cells or pairs (p.13–14).** Not available in our single-threaded TypeScript
   today, short of workers. Noted for later.

---

## Paper 2: Sheng, Li, Fu, Ma, Wu, "Efficient non-incremental constructive solid geometry evaluation for triangular meshes", Graphical Models 97 (2018) 1–16

### 1. Summary

**Aim (p.1–2).** Evaluate a whole CSG tree of triangle meshes at once ("non-incremental"), with no intermediate
results. The bottleneck, per the authors, is face classification: each face has one label per primitive. They speed it
up by reusing labels across neighbouring faces. They argue that grouping by face beats grouping by cube (voxel or
octree cell), because cube groups break up connected regions and leave "mixed" cells that cost extra (Fig. 1, p.2–3).

**Assumptions (p.4).** Primitives are triangle meshes, manifold, with no holes and no self-intersection. Adjacency
between faces is known.

**Labels and the expression (p.3–4).** A label is the place of face F relative to primitive M: IN, OUT, ON (SAME or OPPO
by normal direction), or N/A (F crosses M). Labels combine bottom-up through the tree (eq. 2):
- X ∪ OUT = X;
- X ∩ IN = X;
- SAME ∪ OPPO = IN;
- SAME ∩ OPPO = OUT.

Difference is turned into intersection with a complement, by De Morgan's laws (eq. 3). A face is on the result with the
right orientation iff L_F(T) = SAME. **Tree trimming** (p.4): known labels simplify the tree. For example, with
L(M1) = OUT and L(M2) = IN, M1 ∪ (M2 ∩ M3 − M4) reduces to M3 − M4. Every face sharing those two labels is then
classified on the 2-primitive tree.

**Three phases (p.4, Fig. 2 p.3).**
1. **Adaptive octree** over the box of all primitives. A cell is *critical* if triangles from more than one primitive
   meet it (separating-axis test). Intersections are computed only in critical cells.
2. **Plane-based triangle–triangle intersection (p.4–7).**
   - Möller's test is redone without "constructions".
   - Each triangle is stored as four planes: its supporting plane plus three bounding planes.
   - Points are stored as triples of planes. Sides are signs of determinants (eq. 5, 6), evaluated with Shewchuk's
     adaptive predicates.
   - Coplanar pairs get a 2D overlap test in the shared plane (p.7).
   - Each face keeps a **cross list** (segments, the other face, its primitive), a **coplanar list** (coplanar faces and
     their primitives), and a **point list**.
   - Points are merged when they coincide exactly (p.7). A single-point touch is not counted as an intersection.
3. **Face classification with two levels of grouping (p.7–11, Procedure 1 p.9).**
   - The tree is first made positive by De Morgan (p.7).
   - **Inter-primitive level (p.7–8).**
     - Faces are grouped by their primitive. Bounding-box tests give *common labels*: SAME for the face's own primitive,
       OUT for primitives whose box is apart.
     - These trim the tree to a "first trimmed tree".
     - SAME labels cannot be trimmed until the sibling's label is known. The fix is a **CSGlist**: cut the tree along the
       *critical path* from the root to primitive D. Each side subtree then gets a *required* label for D to survive.
     - In Fig. 9: Subtree1 must be IN/SAME, Subtree2 OUT/SAME, Subtree3 IN/SAME. These match the tree; the figure
       caption swaps Subtree2 and Subtree3.
     - As soon as one subtree has the wrong value, D's whole group is dropped (p.8, p.10).
   - **Intra-primitive level (p.8–10).**
     - The *IP-set* of a face is the set of primitives it intersects (from its cross and coplanar lists).
     - Connected faces with the same IP-set are grouped by breadth-first flood fill.
     - **Proposition 1:** connected faces with the same IP-set have the same labels with respect to every other
       primitive. The proposition says "IN or ON" but its proof concludes IN or OUT, which is the right reading.
     - **Seeds:** the first seed of a primitive is labelled by one ray shot through the octree (p.8). Every later seed
       inherits from the neighbouring face it was reached from (p.10, Fig. 11):
       - for each primitive that intersects neither face, the label is copied;
       - for a primitive that intersects only one of the two faces, the label is that of a point on the shared edge
         (**Proposition 2**). The edge's endpoints are used, because they are exact in plane representation.
     - These labels trim the tree further, to a "second trimmed tree".
   - **Faces with no intersection** are classified by walking the second trimmed tree.
   - **Faces with intersections (p.11).**
     - The IPs that still appear in the trimmed tree are *valid*; the rest are *pseudo-IPs*. Pseudo-intersections are
       ignored: they are not edges of the result (Fig. 12). A face with no valid IP is treated as if it had no
       intersection.
     - The face is split by constrained Delaunay triangulation (Fade2D), with the valid-IP intersections as
       constraints.
     - Crossings of two intersection lines inside the face are found as plane triples of three faces, then added as
       constraints and to all three point lists.
     - The pieces are held in a 3D BSP of a thin plate. Their labels come from their vertices' labels. When no coplanar
       IP is valid, the tree reduces to IN/OUT and is evaluated with Blister.

**Complexity (p.13–14).**
- Octree: O(n log n).
- Intersection: O(k), with k the number of intersecting faces.
- Classification: about O(n + θk), with θ between 0 and 1.
- Memory: an O(n log n) octree plus O(k) intersection data. All of Table 1 ran in under 600 MB.

**Results** (i5 at 1.5 GHz, single thread).
- **Table 1 (p.13), times in seconds.**
  - Ring ∩ 200 spheres: ours 3.13, QuickCSG 1.7, Feito 15.9, Maya 49.9, CGAL 1350, LibiGL 57.9.
  - Ring ∩ 800 spheres: ours 12.8, QuickCSG 6.42, Maya 1400. CGAL and Campen–Kobbelt took over 2000 s. Feito failed.
  - Armadillo ∪ 6 spoons: ours 1.44, QuickCSG 0.69.
  - **BigCylinder − 28 SmallCylinders** (36K faces, 29 primitives), **the closest case to #66**: ours 0.313 (phases
    0.094 / 0.094 / 0.081), QuickCSG 0.16, Feito 4.05, Maya 7.03, CGAL 34.1, LibiGL 5.79.
  - Buddha ∪ Lion (2.55M faces): ours 13.65, QuickCSG 7.07.
- QuickCSG is about **2× faster than Sheng in every row**, which the authors concede (p.13). Their counter-point is
  QuickCSG's cavities on Buddha ∪ Lion (Fig. 15g, p.14).
- **Table 2 (p.14):** time is linear in the number of spheres, from 100 to 800: 1.38 s up to 12.8 s. Incremental
  methods grow up to O(n²).
- **Table 3 (p.14):** the fewest output triangles: 3.9K, against 4.77K for QuickCSG and 19.9K for Campen–Kobbelt.

**Limits (p.15).**
- The splitting of intersected faces works in vertex coordinates, so it is "not unconditionally robust".
- Triangle meshes only.
- No parallelism.
- There is no proof that labels propagate correctly when faces are coplanar and several primitives are on the same
  surface. The coplanar list feeds the IP-set, but the paper says little more about it.

### 2. What transfers to exact B-reps, and what doesn't

| Idea | Transfers? | Against our rules |
|---|---|---|
| Labels propagated across adjacency (Prop. 1–2, p.8–10) | **Yes, directly.** Our regions are cut by curves tagged with the other solid. Across a cut by solid k, every bit except k is inherited, and bit k flips with a known sign (`seamSides` already computes it exactly). Only one point per connected component needs a ray (or an exact) test. | **Better than what we do now.** `classify` takes a majority of 5 centres per solid, and `seamSides` uses weighted votes with a 0.9 threshold. Both are votes. Propagation gives one exact answer per bit. Where an independent check disagrees, report the conflict instead of voting. |
| Tree trimming with partial labels, and CSGlist early rejection (p.4, p.7–8) | **Yes.** Pure logic on our expression. A face whose path to the root cannot reach SAME is dropped before it is cut or meshed. | Fine. |
| Valid IP vs pseudo-IP (p.11, Fig. 12) | **Yes.** An intersection or coincidence with a solid that is trimmed out of this face's tree cannot be an edge of the result. Don't cut by it, and don't build shared stretches for it. | Fine. Exact logic. Fewer cuts also means fewer slivers. |
| Coplanar list plus 2D overlap test in the common plane (p.7) | **Yes, generalised.** Coincident faces lying on one *exact carrier surface* can be compared in that surface's 2D parameters. | Fine, as long as "same carrier" is decided exactly (the same surface object or the same analytic definition), never by distance. |
| No "constructions": points as triples of planes (p.4–6) | **The idea, not the method.** Planes don't apply to NURBS. Our analogue is to identify a vertex by the triple (face, face, face) and keep it symbolic. `insertTriplePoints` already finds it once and shares it. | Fine. |
| Point-list merge of coincident points (p.7) | **Only where coincidence is exact.** They merge with an exact predicate (K = 0). | Merging by distance would be the forbidden weld or snap. |
| Octree critical cells over triangles (p.4) | **As a search aid only.** | Fine if conservative (the mesh-to-surface margin, as in `activeBoxes`). |
| CDT of pieces as the result (p.11) | **No.** | The mesh is never the model's truth. |

### 3. Ideas for #66 from Sheng et al. (ranked)

1. **Handle coincident ("shared stretch") faces per carrier surface, in 2D (p.7 coplanar list; p.11 pseudo-IP).**
   - In #66, the windows' hub cylinders lie on the same surface, so coincident pairs grow as N² across the windows.
   - The Sheng approach:
     a. group the faces of all operands that lie on **the same exact surface** (decided by identity of definition, not
        by distance);
     b. split them once, as a 2D arrangement of their trim regions in that surface's (u,v);
     c. label each 2D cell with which operands cover it and their orientations (SAME or OPPO);
     d. evaluate f once per cell.
   - This replaces N² pairwise 3D coincidence tests (`coincidentSides`, `coincident`) with one 2D pass per carrier. It
     needs no tolerance merge, because the shared boundary pieces are the same curves on the same surface.
   - Targets the 16% spent in shared stretches.
2. **Drop pseudo-intersections before computing them (p.11, Fig. 12; p.7–8 CSGlist).**
   - For each face, trim the expression with the labels known cheaply: boxes, and own-solid = SAME.
   - The other solids that no longer appear in the trimmed tree are pseudo-IPs. Skip the face pairs with them (no SSI)
     and the shared stretches with them.
   - Groundwork for QuickCSG idea 1: it decides per pair and per face rather than per cell, which is coarser but
     simpler.
3. **Propagate the inside/outside vector across regions instead of testing each region (Prop. 1–2, p.8–10).**
   - Only about 1% of the time, so the speed gain is small. The gain is the **rules**: today's region classification
     is a majority vote over 5 centres, and seam sides use weighted votes.
   - Proposal:
     a. one exact test per connected component of each solid's boundary;
     b. then flood across cuts, flipping only the bit of the cutting solid, with the sign from the exact seam-side
        computation;
     c. an independent check (a ray at a second region) that disagrees is reported as a conflict.
   - Also makes classification O(regions) instead of O(regions × N meshes).
4. **Use the paper's closest benchmark as a yardstick (Table 1, p.13).** BigCylinder − 28 SmallCylinders: 0.31 s on
   meshes, and QuickCSG 0.16 s. A test of the same shape (disc − N windows, N = 1…28), timed per phase (SSI, shared
   stretches, `activeBoxes`, tessellation, classification), would show whether our growth is linear (Sheng's Table 2)
   or exponential.

---

## Combined, ranked list for #66

1. **Measure first:** time `activeBoxes` (its 2^k enumeration in `matters`) and the SSI per pair against the number of
   cuts, on disc − N windows for N = 1…8. A doubling per cut suggests an exponential term. The SSI should grow only
   linearly with this pairing, so a doubling points elsewhere. (QuickCSG p.10; Sheng Table 2, p.14.)
2. **Ternary (Kleene) evaluation of the compiled expression** instead of truth-table enumeration. It is linear in n and
   lifts the 16-operand cap. (QuickCSG p.5, p.10.)
3. **Restrict each SSI to the active zone**, as parameter sub-rectangles from the kept leaves, not one box per face.
   The certificate then covers the sub-domain. (QuickCSG p.10–12, Fig. 10.) This targets the 36% in SSI.
4. **Shared stretches per exact carrier surface, as a 2D arrangement**, with f evaluated per 2D cell. Pseudo-IP
   coincidences are skipped. (Sheng p.7, p.11.) This targets the 16% in shared stretches.
5. **Pseudo-IP and trimmed-tree filtering before pairing** (Sheng p.7–8, p.11). Faces that are wholly decided are
   copied or dropped without cuts (QuickCSG p.12).
6. **Exact propagation of the indicator vector across regions**, with conflicts reported (Sheng p.8–10). This is mainly
   for rule compliance, since the speed effect is small.
7. **Measurement only: group the windows by space** against one 13-solid n-ary. (QuickCSG p.18 Table 1, p.19.)

**Not to take:** jitter or general position (QuickCSG p.5, p.13), tolerance merging of points, mesh CDT as the result,
or failing with holes.

**An observation from reading `src/solid/BrepBoolean.ts`** (read-only, to place the ideas). `classify` (around line
2035) decides each region by a majority of 5 points. `seamSides` (around line 926) decides by weighted votes with a 0.9
threshold. Both look like the voting that the hard rules forbid. Sheng's propagation (p.8–10) is a principled
replacement.
