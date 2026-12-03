# Zhou, Grinspun, Zorin, Jacobson, "Mesh Arrangements for Solid Geometry", ACM TOG 35(4), SIGGRAPH 2016

Read in full: all 15 pages through `mineru parse`, plus Figures 3, 17, 18, 22, 27 as
images. Page numbers are the PDF's pages. For issue #66 (disc minus six windows, 13 solids).

## 1. Summary, section by section

**Input class (p.3–4).** Any number of triangle meshes, each "PWN": it induces a piecewise-constant integer
generalized winding number (Eq. 1–2). Non-manifold, self-intersecting, nested, multi-component, duplicate and
coplanar faces are allowed. Open boundaries and non-manifold flaps are not (p.4, Fig. 7). Vertices are exact
rationals (p.5, Appendix p.15). Output is a "solid mesh": no self-intersections, no degenerate or duplicate
faces, winding number 0 or 1 everywhere (p.5). It may be **non-manifold**, e.g. two cubes that touch along an
edge (p.5).

**Two stages (p.1, p.5).** First build the arrangement, independent of the operation. Then extract with a
predicate on winding-number vectors. Union, intersection and difference reuse one arrangement (Fig. 8, p.5).

**Intersection resolution (§5.1, p.5–6).** All inputs are treated as **one** mesh: no difference between
self-intersection and pairwise intersection. Zero-area triangles are dropped. The algorithm intersects "every
pair of triangles" exactly (point, segment or convex polygon). Triangles linked by a coplanar polygon overlap
form a **cluster** with one supporting plane; one 2D constrained Delaunay triangulation is built per cluster,
over the convex hull, with every constraint from the cluster and from all other intersections; segment
constraints are pre-split at their crossings, so no extra Steiner points are needed (p.6). Each original
triangle then takes the sub-triangles "not strictly outside" it, **clones** them, orients them like itself and
keeps a pointer to itself (p.6). Exact duplicate vertices are merged by lexicographic sort of exact coordinates
(exact equality, no tolerance). Duplicate triangles are **kept**, because removing them "requires knowledge of
the extraction function" (p.6).

**Culling and cost (§6, p.9–10).** Culling is "set aside" in the algorithm text (p.6). The implementation uses
CGAL's bounding-box-based candidate search, then exact intersection tests and constructions **in parallel**, with
a mutex on every vertex because CGAL's lazy exact numbers are not thread-safe (p.9–10). An AABB tree serves
closest-point queries. Fig. 18 (p.11): resolving intersections dominates the whole run; inside it, **detection
and exact construction** dominate, CDT and stitching are small. Cell partition is the next visible band;
winding labelling and extraction are thin slivers.

**Cells and patches (§5.2, p.6–7).** A patch is a maximal set of triangles connected through manifold edges;
patches meet only at non-manifold edges. A bipartite graph links each patch to its cell above and below. Per
connected component (triangles sharing an edge), for each pair of incident patches, the patches around **one
representative edge** are sorted cyclically (not every edge, p.9), and consecutive patches share a cell; cells are
created or merged. Coincident duplicates make zero-volume cells, bounded by two clones of one triangle (p.7).

**Nested components (p.7, §5.5.1–5.5.2 p.8–9).** Each component gets its ambient cell: take the vertex of largest
|x|, choose an incident convex-hull edge by largest slope |e_y/e_x| (quotients only, no roots), sort the facets
around it. This fixes Attene's normal-based choice, which fails at non-manifold vertices (Fig. 12). Then for each
component take **one arbitrary point**, locate it in **every other component** (closest triangle, then sort a
dummy facet around an edge), keep those whose ambient cell does not contain it, and merge with the **closest**.
None means it joins the universal outside cell. Point queries outside a component's box are culled (p.10).

**Winding labelling (§5.3, p.7–8).** Seed the outside cell with [0,…,0], breadth-first traversal: crossing a patch
of input i adds ±1 to w_i only. Purely combinatorial. Zero-volume cells get labels too. Complements: w = 1 − |w|
or 1 − w (Eq. 8), so A \ B and A ∩ Bᶜ give the same result (p.8).

**Extraction (§5.4, p.8).** Flag cells where f(w) is true; output patches between flagged and unflagged cells,
flipped when needed; remove triangles whose signed occurrence sums to zero (the duplicates). n-ary: union "∃i
w_i ≠ 0", intersection "∀i", difference, "inside at least k" (Eq. 3–6, p.4); one-sided tests give
orientation-sensitive variants (p.4–5).

**Cyclic sort (§5.5.3, p.9).** Recursive divide and conquer around the edge with exact plane-side tests; coplanar
groups sorted by simulation of simplicity; exact duplicates sorted by a global index **signed by the edge
orientation**, so the order agrees from every edge of the duplicate (Fig. 13). Only zero-volume cells depend on
this symbolic order, so the geometry does not.

**Timings (p.11–13).** 8616 PWN self-unions, 8-core Xeon 3 GHz: geometric mean **0.25 s** (CGAL 1.7, Carve 0.22,
QuickCSG 0.05, Cork 0.06) (Fig. 17); tail up to a few hundred seconds. Mesh size geometric mean 5078 faces
(p.10). Ten tetrahedra (Fig. 3, p.2, p.13): variadic union 4.5 s vs 8.9 s for a binary tree, 6.5× faster than a
linear chain; 384 vs 1000 output triangles; "inside at least 5 of 10": 4.5 s vs weeks (1259 binary ops).

**Robustness (p.11–13).** 100% valid on all criteria for the 8616 meshes (Fig. 16). Rounding to floats breaks
2.19% of results (p.10); the round-and-re-union heuristic fixes all but 5 (99.95%). All 1404 Barki pair tests
valid (p.12); union with ten rotated clones valid (Fig. 23); 10,000 dodecahedra carved from a box (Fig. 27).
Dataset: 8616 PWN, 5113 solid, 4963 manifold; 3082 of 4524 self-intersecting meshes have coplanar
self-intersections (p.11).

**Limits (§8, p.13–14).** No open meshes or flaps (18% of Thingi10K). And the method "does not optimize
operations based on the requested extraction": 999 spheres in a bounding box still resolve every sphere–sphere
intersection; "conservative optimization" is future work (p.14). Float output needs the heuristic.

## 2. Coincident triangles from different inputs; culling

- Overlapping coplanar triangles, from one input or several, form one cluster and get **one** CDT; each triangle
  keeps cloned copies of its sub-triangles, so both inputs carry identical triangles (p.6, Fig. 10). Triangulating
  each triangle separately gives inconsistent splits; that is the reason for the cluster.
- Clones stay through partition and labelling as zero-volume cells, ordered symbolically (p.7, p.9), labelled
  like any cell (p.7). Extraction cancels clones whose signed count is zero (p.8). Equal facing duplicates
  survive as one face. Opposite ones cancel.
- **No culling by the operation.** The arrangement is built before f is known and resolves every intersecting
  pair, including pairs that cannot reach the output (p.14). Only geometric culling exists: box candidates (p.9)
  and box rejection in point location (p.10). One preprocess does cancel duplicates before the arrangement, in
  the Minkowski-sum demo (facets with ±2k occurrences become k clones, p.12).

## 3. Transfer to exact B-reps, ideas for #66, comparison with the slide note

**Transfers.** Operation-independent arrangement plus per-region label vector (we have it). Combinatorial
propagation, ±1 per crossing (= our own-edge/seam rule). One cluster-level, canonical split of coincident
pieces shared by all owners, with provenance (p.6). Symbolic, consistent order of coincident pieces (p.9).
One sample point per component, box-culled (p.7, p.10). Cancelling duplicates by signed count (p.8, p.12).
Parallel pair processing (p.9).

**Does not transfer.** Rational coordinates and closed exact constructions: NURBS intersection curves are not
closed in any exact field. Planar CDT of a cluster: our analogue is splitting in the shared surface's parameter
domain. Non-manifold output (p.5) conflicts with our manifold rule. Float rounding plus re-union (p.10) is
snapping and is forbidden. Lexicographic vertex merge is fine only as exact identity, never by tolerance.

**Ideas for #66, ranked.**
1. **Cancel identical operands before the arrangement (p.12 preprocess, p.6 duplicates).** The six hubs are the
   same cylinder. If the compiler recognises exactly identical solids (same surface definitions and transform,
   not a distance test), merge them into one operand with multiplicity: Σ(S_i − H) becomes (∪S_i) − H, 8
   solids instead of 13. That removes 15 hub–hub coincidences (shared stretches) and the 30 off-diagonal
   sector–hub pairs at their source. Biggest lever; it hits SSI (30%) and shared stretches (19%).
2. **Cluster-level coincidence (p.6).** Where identical surfaces remain, find all mutually coincident faces as one
   cluster and split once, cloning to each owner, rather than once per ordered pair (k(k−1)/2 → 1).
3. **Operation-aware pair culling (p.14, explicitly not done).** Skip SSI for pair (A,B) when the expression
   proves that no region of A's boundary near B can change classification with B's membership, e.g. sector i
   vs hub j (i≠j) after box tests with the expression tree. Needs a sound proof; the paper offers none.
4. **Parallel SSI over candidate pairs (p.9–10).** Their dominant cost is the same as ours; workers per pair.
5. **Sort around one representative edge per patch pair (p.9)** and **one point per component (p.7)**: guard
   classification (1%) and triple points; low gain now.

**Slide note vs paper.**
- "Median 0.25 s": the paper says **geometric mean** (Fig. 17 caption). Other numbers match.
- "No pruning; adaptive techniques future work": operation-aware pruning is indeed absent and called future
  work, as "conservative optimization" (p.14); "adaptive" is not the paper's word. But geometric box culling and
  parallelism **are** used (p.9–10). "Everything intersected globally" is correct.
- Z1 "point location once per component": one point per component, but located against **every other**
  component (box-culled), then closest wins (p.7): up to K² queries.
- Z2 (build coincident pieces once, give to both): confirmed and stronger: once per **cluster** of any size (p.6).
- "Region graph = Zhou's propagation": confirmed (p.7–8). The paper adds zero-volume cells for coincident pieces:
  our shared stretches should carry the label of both owners rather than be dropped before classification.
- PWN 86%/solid 51% match 8616/5113 (p.11).
