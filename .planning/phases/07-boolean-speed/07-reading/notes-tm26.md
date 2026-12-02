# Reading notes: Requicha & Voelcker, TM-26 (Jan 1984), for nurbs-ts #66

Source: ~/papers/boolean-speed/requicha-voelcker-tm26.pdf, parsed with `mineru parse` to
scratchpad/tm26.md (doc:52dfc0d, tier standard). All 50 PDF pages read; figures on PDF p.4, p.36 and p.41 viewed as images.
PDF pages 16 and 37 are blank scans (a dark binding strip only) and nothing is missing there.
Citations: "p.N" is the PDF page (locator `doc:52dfc0d/tier:standard/page:N`), and "printed N" is the paper's own page number.

**In one line:** the paper is a high-level, mostly polyhedral account of the PADL / GMSolid
"generate tentative edges, classify, keep what is on the boundary" family. It says almost nothing concrete
about pruning n-ary CSG trees. It names spatial locality as the only order-of-magnitude speed-up and leaves
the details to Tilove 1981b and Tilove et al. 1984 (p.39, p.42).

## 1. Summary, section by section

### 1.1–1.3 Introduction and problems (p.2–9)
- Solids are r-sets, and the regularised operators keep solids closed under Booleans (p.5–6, Fig. 4).
- There are three problems (p.8):
  - non-incremental boundary evaluation (CSG to B-rep);
  - boundary merging (B-rep A ⊗ B to B-rep S);
  - incremental boundary evaluation (B-reps plus CSG of A and B to B-rep S).
- The paper calls boundary evaluators "the most complex and delicate software modules" (p.2).
- For interactive response, B-reps must be updated incrementally, by merging or incremental evaluation (p.9).

### 1.4 Goals (p.9–10)
- The paper describes algorithms at a high level only and skips implementation details on purpose (p.10).

### 2.1 Set membership classification (p.10–11)
- M(X, S) splits a candidate X into X inS, X onS and X outS.
- The results are regularised in the candidate's own topology. In the paper's example, a segment that
  crosses the boundary at isolated points has an empty "on" part (p.11, Fig. 8).

### 2.2 Combining classifications (p.12–15)
- Given X's classification against A and against B, the classification against S = A ⊗ B usually follows
  from 1-D Boolean operations on the pieces (Fig. 9).
- The exception is the **on/on ambiguity**. Where X is on both boundaries, the two classifications do not say
  whether X is on S or inside it (p.13, Fig. 10).
- The fix is to carry a neighbourhood with every "on" piece. The rule is N(p,S) = N(p,A) ⊗ N(p,B), using the
  same regularised operator.
- Such "augmented" classifications can always be combined (p.13–15).
- Neighbourhoods are needed only for almost all points of X, with a small radius (p.13–14).

### 2.3 Representing and combining neighbourhoods (p.17–23)
- A neighbourhood can be stored implicitly (B-rep adjacency) or explicitly. PADL and GMSolid store it explicitly (p.17).
- **3-D face neighbourhood:** one "side bit" says on which side of the face's surface the material lies (p.17–18).
- **3-D edge neighbourhood:** a list of material sectors around the edge. Each sector is given by its bounding
  surfaces plus normal and tangent signs. A list also handles non-manifold edges (p.18).
- **3-D vertex neighbourhood:** "complex, difficult to manipulate", and avoided by the algorithms (p.18).
- **Constant-neighbourhood condition (footnote 2, p.18):** every interior point of a face must have the same
  neighbourhood, and the same holds for edges. The authors warn this "potentially can cause problems" for
  sculptured objects.
- **2-D neighbourhoods:**
  - A 2-D edge neighbourhood is a side bit or an edge orientation.
  - A 2-D vertex neighbourhood is a set of sectors (p.18–20).
  - 2-D neighbourhoods can be inferred from 3-D ones (p.20–21, Fig. 17).
- **Combining face neighbourhoods:** this is only needed where faces overlap, and then there are only two
  cases, same side or opposite side. The combination is AND, OR or AND-NOT on the side bits (p.21–22, Fig. 18).
- **Combining edge neighbourhoods:**
  - Sort the surfaces by angle around the edge, then pick the sectors the operator keeps (p.22, Fig. 19).
  - PADL-2 sorts by tangent directions in a plane normal to the edge.
  - It falls back to curvature when tangents tie.

### 2.4 Divide and conquer on CSG (p.23–24)
- Algorithm ClassLine3D (Fig. 20):
  - at a primitive, classify the candidate against the primitive;
  - otherwise, combine the classifications from the left and right subtrees with that node's operator.
- The same algorithm works for curves when they are stored as parametric intervals.
- Face classification by the same recursion needs a hard CombFace3D (2-D Booleans on face pieces). The paper
  calls this "less attractive" than edge-based methods (p.24).

### 2.5 Classification against B-reps (p.25–32)
**Line against a solid:**
- Intersect the line with each face's surface.
- Keep only the points that lie in the segment and in the face (point-in-face test).
- Sort the points by parameter and merge coincident ones.
- Read the transition at each point from its neighbourhood (Fig. 21–23, Fig. 27).
- "Singularities" are hits on an edge or a vertex. Edge hits are resolved with the 3-D edge neighbourhood.
- Vertex hits are *avoided*: classify the midpoints of the two adjacent sub-segments instead (p.27–28, Fig. 24).

**Point against a solid (Fig. 25–26):**
- Cast a ray and look at the *closest* hit.
- If that hit is a singularity, "select randomly another ray" and try again.
- The authors think this is more robust than counting hits (p.27–28).

**Coplanar lines (p.30, Fig. 28):**
- A line that lies in a face's surface skips that face. Its points come from the neighbouring faces.

**Generalisation (p.31–32):**
- Face against a solid works the same way. Split the candidate face by its intersection segments with the
  solid's faces into "regions" of constant classification.
- Classify each region by its neighbourhood or by a point inside it.
- **This is the nurbs-ts scheme:** regions of split faces, then classification.

### 3.1 Generate and test for faces (p.31–33)
- Generate a *sufficient* set of tentative faces, so that their union contains ∂S. Classify them and keep the "on" parts (Fig. 29).
- Sufficiency follows from ∂(A ⊗ B) ⊆ ∂A ∪ ∂B, applied recursively (p.31). Four sufficient sets are given (p.31–32):
  1. the faces of A and B (incremental);
  2. their surfaces (incremental);
  3. **the faces of all primitives of the CSG tree** (non-incremental, n-ary);
  4. the surfaces of all primitives (non-incremental, n-ary).
- Three ways to classify tentative faces are listed (p.32):
  - by divide and conquer on CSG;
  - against A and B separately on B-reps, then combined;
  - by finding their bounding edges with an edge generate-and-test.
- The rest of the paper uses the third.
- Faces are **maximal**: the largest subset of one surface with a constant neighbourhood, possibly disconnected (p.32–33, Fig. 30).

### 3.2 Generate and test for edges (p.33–39)
**Basic loop (Fig. 31):**
- Classify each tentative edge against S and keep the "on" part.
- Then apply the 2-D test `SingleSurf`. It discards edge pieces that lie on ∂S but whose neighbourhood holds
  a single surface, so they do not bound two maximal faces (Fig. 32).

**Sufficient edges (Fig. 33, p.34–35):**
- *Self edges* are the edges of A and B.
- *Cross edges* are face(A) ∩ face(B).

**Self edges:**
- Their classification against their own solid is already known.
- So they are classified **only against the other operand** and combined (p.35).

**Cross edges:**
- For two faces F of A and G of B that do not overlap in 2-D, the closure of interior(F) ∩ interior(G) is
  empty or is an edge of S. So a "minimal" cross edge needs no 3-D classification (p.35).
- Minimal cross edges are hard to build, so both approaches start from "oversized" cross edges
  (the surface ∩ surface curve) (p.35):
  - (a) classify the oversized edge against S, by CSG or by B-rep;
  - (b) **trim it by edge/face operations**: classify it in 2-D against F and against G, then take the
    regularised 1-D intersection of the two "in" parts (Fig. 34–35, p.35–36).
- A piece that lands on a face's boundary is a self edge, so it is dropped from the cross-edge loop (p.35).

**PADL-style algorithm (Fig. 36, p.38):**
- It loops over every face F of A and every face G of B.
- It intersects the two only `if Surf(G) ≠ Surf(F)`. **Pairs on the same surface never go to surface–surface intersection.**
- It classifies by divide and conquer on CSG.
- In PADL-2 the oversized cross edges come from primitives' faces, "which are easy to intersect".

**Merger using edge/face classification (Fig. 37, p.38–39):**
- The 3-D neighbourhood of a cross edge is copied from A's and B's B-reps and combined with CombNbhd3D.
- No 3-D classification is needed for cross edges.

### 3.3 Efficiency improvements (p.39–42)
- **Shortcut 1:** do not traverse each self edge twice. Mark the edges (p.40).
- **Shortcut 2: remember new vertices** (p.40, Fig. 38).
  - The same vertex V is found up to four ways: self edge ∩ G, cross edge ∩ F₂, self edge ∩ cross edge, and three surfaces.
  - These computations are expensive for curved surfaces.
  - When cross edge C meets self edge E at V, append V to the intersection lists of *both* C and E.
  - Once all cross edges are done, sort each self edge's list and read its classification from the
    neighbourhoods. The self edge is never classified separately (p.40–41, Fig. 39).
  - Caveat (p.41): the code gets more complicated, and interior-only cross edges are no longer sufficient
    (faces that meet at a common edge need care).
- **The reverse inference** (self edges to cross edges) holds for polyhedra only. It **fails for curved
  solids** (think of spheres) (p.41, Fig. 40).
- **Expected gains:**
  - The two shortcuts gain at most "a factor of three or four".
  - Order-of-magnitude gains come from **spatial locality**. Every face of A is compared with every face of B,
    but each face meets only a few nearby faces. Disjointness information (grids, hierarchical space
    decompositions, scanning) culls the pairs that "cannot possibly intersect".
  - The authors call this "essential" and leave the details to another paper, Tilove 1981b (p.42).

### 3.4 Survey (p.42–43)
- **(1)** Self and cross edges by divide and conquer on CSG: GMSolid (which avoids recomputing vertices) and
  early PADL-2. PADL-1 is non-incremental. Newer PADL-2 mixes non-incremental evaluation with "boundary
  editing" (Tilove et al. 1984). This approach needs only two utilities: surface–surface intersection and
  edge-against-CSG classification.
- **(2)** Self edges on B-reps, cross edges by edge/face operations: GMSolid.
- **(3)** Faces by surface/solid classification: Putnam & Subrahmanyam.
- **(4)** Generate cross edges, split faces into subsets and classify the subsets while avoiding
  singularities: Franklin 1982, Turner 1978. **Closest to nurbs-ts.**
- **(5)** Classify cross edges and infer self edges: BUILD, GLIDE.
- **(6)** Classify self edges and infer cross edges: GWB, Synthavision.
- The literature often glosses over whether its algorithms handle overlapping boundaries (p.43).

### 3.5 Topics not addressed (p.43–44)
- The output B-rep may be "dirty", with repeated or overlapping edges and no connectivity. The paper calls
  cleaning it in a second stage "easy" (p.43).
- Non-maximal faces need more elaborate 2-D tests (p.44).
- **Complexity (p.44):**
  - The worst case is polynomial with "relatively high" exponents.
  - Worst-case bounds are "essentially worthless", because experiments show they are very pessimistic.
  - The average complexity is unknown.
- **Integration (p.44):** data sharing between subtree B-reps in dual CSG/B-rep systems, and how B-reps behave when objects are edited.

### 4–5 Summary and history (p.44–46)
- The algorithms "recurse in dimension": solid Booleans are computed through face and edge Booleans, and 1-D Booleans are easy (p.44).
- Open questions (p.44–45):
  - Is CSG classification simpler or more robust than B-rep classification?
  - Is avoiding singularities better than resolving them?
  - Are the shortcuts worth their complexity?
  - Are explicit neighbourhoods better than implicit ones?
- The history credits Voelcker with the key idea that boundaries come from classifying tentative edges.
  Tilove extended it to cylinders in 1975 (p.45–46).

## 2. What it says about avoiding work on n-ary CSG trees

The paper says little on this directly. Here is everything it does say:

- **Which pairs to intersect.**
  - Cross edges come only from a face of one operand against a face of the other (p.34–35).
  - In non-incremental mode the tentative set is "the faces of all the primitives" (p.32). Taken literally,
    that means every face pair across different primitives, with no tree-aware pruning given.
  - The only filters it states are these two:
    - skip the pair when Surf(F) = Surf(G) (p.38);
    - cull pairs that are spatially disjoint (p.42).
- **Which faces to classify against what.**
  - A self edge of A is classified **only against B**, because its classification against A is known (p.35).
  - Recursively, a candidate is classified against each subtree and the results are combined at each operator
    node (ClassLine3D, Fig. 20, p.23). A naive cost is O(number of primitives) per candidate.
  - The paper gives **no early exit or subtree pruning** (for example, a candidate's box missing a
    subtree, or a subtree being null). It defers that to Tilove 1981b ("spatial and structural locality")
    and Tilove et al. 1984 (p.39, p.42, p.44).
- **Generate and test.**
  - Over-generate a sufficient set, then discard by classification (p.31).
  - Edges are preferred to faces, because 1-D combination is merge-sort-like and 2-D combination is a full merge (p.15, p.24).
- **Avoiding 3-D classification of cross edges altogether.**
  - Trim each cross edge by 2-D classification against its own two faces (Fig. 34, Fig. 37).
  - Copy and combine the neighbourhoods from the operands' B-reps.
  - For a *binary* merge this replaces solid classification. For n-ary, it holds only for pieces whose
    neighbourhood is decided by the two faces that make them.
- **Sharing intersection results.**
  - Remember vertices.
  - Feed the self-edge intersection lists from the cross-edge work (p.40–41).
- **Incremental against non-incremental** (p.9, p.42, p.45):
  - Incremental merging is recommended for interactive speed.
  - Newer PADL-2 mixes both modes with locality.
  - The paper gives no comparison of an n-ary evaluation against chained binary merges.

## 3. Ideas for #66, ranked

Context: a disc minus six windows, run as one n-ary Boolean of 13 solids. Surface–surface intersection is 36%
of the time, shared stretches 16%, classification about 1%.

1. **Cull face pairs by spatial disjointness before any surface–surface intersection** (p.42).
   - The paper's only order-of-magnitude lever. It fits the rules: boxes and trees are search aids, not truth.
   - For #66, check that the n-ary path culls **tool–tool** pairs as well as part–tool pairs. With
     well-spaced windows most of the 6×5/2 tool pairs are disjoint. If they are not culled, the work grows
     with N², which matches "2× slower per cut".
   - Use conservative boxes (control-point hulls of each face's trimmed patch), so a culled pair can never
     really intersect.
   - **Test:** count surface–surface intersection calls against N, and require that the count grows linearly
     for disjoint windows.
2. **Never send same-surface pairs to surface–surface intersection, and reuse that test for shared stretches** (p.38, p.21–22).
   - PADL skips Surf(F) = Surf(G). Overlapping faces are then settled by the side-bit logic, which has only two cases.
   - For the 16% "shared stretches": decide coincidence at the *surface* level first (the same underlying
     surface, or an exact identity or provenance check), and only for pairs that survive the box cull.
   - Only then look for coincident trimmed pieces. This avoids testing every edge pair for overlap.
   - Coincidence must be decided from exact surface equality or provenance, **not** by a distance tolerance
     that merges near-equal surfaces.
3. **Compute each new vertex once and share it between the curves that meet there** (p.40–41, Fig. 38–39).
   - A curve–surface or three-surface vertex is found up to four times.
   - In nurbs-ts terms, a point where an intersection curve crosses a trim edge is needed by the curve
     (to split it), by the edge (to split the face's own boundary) and by the region graph.
   - Key it by its exact provenance, (curve id, face id, edge id), never by position within a tolerance, and look it up.
   - This cuts repeated marching and refinement inside the 36% surface–surface intersection time.
   - The paper's ceiling for such shortcuts is a factor of 3–4.
4. **Classify only against the other operands, and stop early** (p.35, p.23).
   - A piece of tool k's face is already known to be "on" tool k.
   - For S = D − (T1 ∪ … ∪ T6), a piece of D is "in" S unless it is in some Tᵢ. Only the tools whose boxes
     contain it need testing, and the first decisive "in" ends the test.
   - A piece of Tᵢ only needs D and the Tⱼ that overlap Tᵢ.
   - This is a light win at about 1% of the time, but it keeps classification from growing as N².
   - It never settles a disagreement by vote: if two routes give different answers, report a conflict.
5. **Trim cross edges by their two faces before any 3-D work** (Fig. 34–35, p.35–36).
   - Trim each intersection curve to the 1-D regularised intersection of "in F" and "in G", with
     parameter-interval merging, *before* building the region graph or testing shared stretches.
   - Less curve means fewer split points and fewer coincidence tests downstream.
   - The neighbourhood of the trimmed piece then comes from the two faces' side bits (Fig. 37).
6. **Read the follow-up work the paper defers to:** Tilove 1981b (TM-38, "spatial and structural locality")
   and Tilove et al. 1984 (TM-46, editing by structural and spatial locality).
   - These carry the actual pruning of subtrees on n-ary trees, including null-object detection.
   - TM-26 itself gives no algorithm for this.
7. **Robustness note: avoid singular hits instead of resolving them** (p.27–28).
   - Classify a region by an interior sample point, the analogue of the midpoint trick, rather than at vertices.
   - It does not speed things up, but it avoids retries.
   - The region-graph seam flip is an implicit neighbourhood in the paper's sense (p.17).

## 4. Conflicts with the hard rules, and cautions

- **Random ray on a singular hit** (p.28): "select randomly another ray" breaks the rule against `Math.random`.
  Use `core/Jitter.ts`, which draws a repeatable value from the inputs.
- **"Dirty" output cleaned in a second stage** (p.43): repeated or overlapping edges are merged afterwards.
  If that merge works by geometric proximity, it is vertex or edge welding, which the rules forbid. It is
  acceptable only when duplicates are identified by exact provenance, for example the same cross edge
  generated from both sides.
- **Inferring cross-edge classification from self edges** (p.41) is wrong for curved solids, by the authors'
  own words. Do not use it for NURBS.
- **The constant-neighbourhood condition** (p.18, footnote 2) can fail for sculptured or NURBS faces: one face
  can have material on both sides along its extent (folds, faces running tangent). One side bit per face is
  then wrong.
  - nurbs-ts's per-region classification, with the flip across seams, already avoids assuming it.
  - Keep it that way, and do not "optimise" back to one bit per face.
- **Combining edge neighbourhoods by tangent sorting, with curvature as the tiebreak** (p.22) is fine as exact
  local analysis. If the order still cannot be decided, report a conflict rather than guess.
- **No majority vote anywhere in the paper.** Neighbourhood combination is deterministic logic. This matches
  the rule that conflicts are reported.
- The paper is mostly polyhedral and high-level. Its speed claims are qualitative: "3–4×" for the shortcuts
  and "order of magnitude" for locality (p.42). It reports no measurements.
