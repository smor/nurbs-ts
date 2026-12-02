# Reading notes: Rossignac and Voelcker, "Active Zones in CSG ..." (ACM TOG 8(1), 1989, pp. 51-87)

Read in full (all 37 PDF pages) via `mineru parse`; markdown at scratchpad/az.md.
Page numbers below are journal pages (PDF page = journal page - 50).

## Up front: what the paper does NOT contain

- **No S-bounds.** The paper does not define or compute S-bounds. Its only bounding tools are "boxing
  techniques" cited from Cameron [6], Tilove [34] and Woodwark [39] (p. 75), plus "a pruning tree obtained by
  replacing by ∅ all nodes ... clearly disjoint from A" (p. 78). S-bounds are Cameron's; read his paper for them.
- **No numerical experiments.** It has no timings and no tables. The only evidence is one sentence saying the
  ideas were "successfully implemented" in experimental systems for redundancy detection, boundary
  evaluation and shading (p. 81).
- **No surface-surface intersection algorithm and no tolerances.** Geometry such as curve/surface
  intersection and face splitting is left to standard set-membership classification (Tilove [32], Requicha and
  Voelcker [20]). The paper is pure Boolean algebra on regular sets, plus a trimming driver.

## 1. Faithful summary

### 1.1 Setting (pp. 52, 57-59)
- A CSG tree has primitives at the leaves and regularized ∪ (+), ∩ (·) and − at the inner nodes. N-ary nodes are
  treated as unbalanced binary trees processed left to right (p. 52). A primitive A can be any subtree (p. 58).
- **Positive form** (p. 58): use De Morgan to push complements down to the leaves. Only + and · remain, and
  negative primitives become their (unbounded) complements. X − Y becomes X·Ȳ. It is never built
  explicitly: algorithms track a sign while walking the original tree (p. 59, Appendix p. 81).
- **Branching nodes** of A (p. 59): the siblings of the nodes on the path from the root to A. A branching node
  that is an operand of a · in the positive form is an **i-node**; an operand of a + is a **u-node**. Its
  **trimming set** is the node's own set for an i-node and its complement for a u-node.

### 1.2 Definitions (p. 59)
- **I-zone** I = intersection of all i-nodes of A (I = W if there are none).
- **U-zone** U = union of all u-nodes of A (U = ∅ if there are none).
- **Active zone** Z = I − U = I·Ū, the intersection of the trimming sets of all branching nodes.
- Examples: in A·B, Z = B. In A+B, Z = B̄. In A·B + C, Z = B − C (Fig. 8, p. 60).
- Z does not depend on the shape of A. It depends only on A's place in the tree and on the other primitives
  (p. 54, p. 81). It may be unbounded (p. 60).

### 1.3 Theorems (pp. 60-63)
- Lemma 1: S_∅ ⊂ S ⊂ S_W, where S_X means S with A replaced by X. Adding material to a primitive of the
  positive form can only add material to S.
- Prop. 1: S = A·I + S_∅. Prop. 2: S = (A+U)·S_W.
- Prop. 3: A·I ⊂ S. Prop. 4: S ⊂ A+U.
- Props. 5-7: S_W = I + S_∅, S_∅ = U·S_W, and S_W − S_∅ = I − S_∅ = S_W − U.
- **Prop. 8: Z = S_W − S_∅.** This is the region where the presence of A changes S.
- Prop. 9 (Shannon expansion): S = A·S_W + S_∅.
- **Prop. 10: S = A·Z + S_∅, and Prop. 11: A·Z·S_∅ = ∅.** S is the disjoint union of a part that does not
  depend on A and "the contribution of A to S". Changes to A outside Z leave S unchanged; changes inside Z
  change it (p. 63). Applied recursively, this gives an "augmented disjunctive form", a union of disjoint
  products (p. 63).

### 1.4 Boundary evaluation (pp. 63-69)
- ∂S is contained in the union of the primitive boundaries (p. 63, fn. 6).
- The standard nonincremental method classifies every candidate face X of ∂A against the whole tree S and keeps
  "X on S". Instead, **trim X against Z**: by Props. 10-11, a part of ∂A outside Z cannot contribute (p. 64).
  - Because Z is an intersection of trimming sets, X often becomes empty after a few trims ("early
    rejection").
  - Because Z's tree is contained in S's tree, this never takes more steps than classifying against S (p. 64).
- Fig. 10 (p. 64): a point can lie on ∂S yet be redundant (outside Z). Only the contributing subsets are needed.
- **Incremental vs nonincremental** (p. 64). Bottom-up merging of child boundaries avoids redundant work but
  must store many intermediate boundaries (Fig. 11). Nonincremental evaluation needs only the storage of ∂S.
  Active zones aim at "the efficiency of the incremental version" with nonincremental storage.
- **On/on cases** (pp. 65-67). A point lying on ∂Z cannot be decided from N·A and N·Z alone (Figs. 12-13
  differ only in the tree). The answer uses a small ball N around E:
  - N_i = N·A and N_∅ = N·Ā.
  - Prop. 12: removing from A a piece outside I does not change S. Prop. 13: adding to A a piece inside U
    does not change S.
  - Prop. 14: if N_i·I = ∅ or N_∅·Ū = ∅, E is redundant.
  - Props. 16-18: if N_i·I ≠ ∅ and N_∅·Ū ≠ ∅, E ∈ ∂S.
  - **Prop. 19: ∂S equals exactly the set of primitive-boundary points that pass both neighbourhood tests.**
    The trimming is exact, not a heuristic.
- **Algorithm** (pp. 67-69 and the Appendix, pp. 81-85). For each primitive A, take its oriented boundary and walk
  the path from the root down to A. At each branching node B:
  1. split the candidates at their curves of intersection with B's primitives, so that each piece is uniformly
     in, on or out of B;
  2. drop the piece that lies outside B's trimming set;
  3. for "on" pieces, drop those that separate the interior of A from the interior of the trimming set.

  At an i-node, test only N_i·I; at a u-node, test only N_∅·Ū (p. 68). Stop when nothing is left. The order of
  the branching nodes can be chosen to reject early, but no strategy is given (p. 69). Edges can be found
  either as the boundaries of the trimmed face pieces, or by intersecting all pairs of primitive faces and
  classifying each curve against the I- and U-zones of both primitives with edge neighbourhoods (p. 68).
- Output faces may overlap where faces are coincident and "may be merged" (p. 64, fn. 8; p. 82).

### 1.5 Redundancy (pp. 69-75)
- A is ∅-redundant if S = S_∅ and W-redundant if S = S_W (Def. 5, p. 69).
- **Prop. 20: A is W-redundant iff Z ⊂ A. Prop. 21: A is ∅-redundant iff A·Z = ∅** (p. 70). If Z = ∅, A is
  both (Fig. 15).
- Eliminate a redundant primitive by substituting ∅ or W and simplifying bottom-up (p. 69).
- Detection (pp. 71-73):
  - Test 1: trim A's faces against Z into frozen, no-grow and no-shrink regions. A frozen region means A is
    not redundant.
  - Test 2, if needed: build the edges of Z and classify one interior point of each edge piece against A
    (Fig. 17).
- Order matters (pp. 73-75). Props. 22-23 say that removing one ∅-redundant primitive cannot make a
  non-∅-redundant primitive ∅-redundant (and likewise for W). Removing a ∅-redundant one can, however,
  make another W-redundant (Fig. 18). So the tests are iterated to a fixed point.

### 1.6 Null-object detection (pp. 75-79)
- Tilove's test is: if A·S = ∅ then A is ∅-redundant, else S ≠ ∅. The I-zone test replaces it: **if A·I = ∅, A
  is ∅-redundant; otherwise S ≠ ∅** (Prop. 3, p. 75). It never visits u-node subtrees.
- **Boxes** (p. 75): when evaluating A·I, first replace by ∅ every primitive "guaranteed not to intersect A".
  Replace by W every primitive that contains A. Then simplify.
- Ordering (pp. 76-79):
  - Only "0-order" primitives need testing (Cameron): those whose path never enters the right child of a −.
  - The cost model has two parts. Trimming an edge against an i-node with P primitives costs P
    curve/primitive intersections plus P log P interval merging (p. 77). In 3-D the worst case is P times the
    2-D cost (p. 78).
  - A two-pass, cost-driven selection is proposed: costs add at + nodes and take the minimum at · nodes
    (p. 78).
  - "worst-case asymptotic complexity is too pessimistic to be useful" (p. 78). Average cost depends on the
    layout and drops with box pruning.

### 1.7 Shading (pp. 79-80)
For ray casting and depth-buffer display, classifying against I alone is enough: u-nodes are skipped (Props. 3,
14, 16). A pure union needs no classification at all (p. 80).

### 1.8 Complexity and limits (pp. 68, 78, 80-81)
- Worst-case asymptotic complexity is unchanged. In the worst case the work equals classifying against the
  whole tree (p. 81). NOD's worst case equals Tilove's (p. 76).
- Naive face decomposition against a node of n half-spaces could give 2^n cells, but quadratic for simple
  half-spaces (p. 68, fn. 10).
- No optimal traversal order (p. 69), no optimal redundancy order (p. 73), and the cost of the optimal
  disjunctive form was not studied (p. 63).
- The analysis ignores geometric cost (p. 79). Results are qualitative only (p. 81).

## 2. Which surface-pair intersections a multi-cut needs

### 2.1 Active zones for S = base − (t1 ∪ … ∪ tn)
In positive form, S = base · t̄1 · t̄2 · … · t̄n: every branching node is an i-node and **U = ∅, so Z = I**.
- **Z(base) = W − (t1 ∪ … ∪ tn).** A face of the base counts only outside every tool.
- **Z(tk) = base − ∪_{j≠k} tj.** A face of tool k counts only inside the base and outside the other tools.
  The union node is negative, so its + becomes a ·, and the sibling tools become i-nodes with trimming sets t̄j.

The chain ((base − t1) − t2) − … has the same positive form, base·t̄1·…·t̄n, so its zones are identical. The
active zone belongs to the Boolean function, not to the way it is bracketed. (In general, Z depends on the
tree, p. 54, but here both trees flatten to the same product.)

### 2.2 Which pairs
By Prop. 19, every point of ∂S lies on some ∂A inside the closure of Z(A) (up to the on/on neighbourhood test).
An edge of S on ∂A ∩ ∂B has faces of S from both A and B next to it. So it lies in closure(Z(A)) ∩
closure(Z(B)) ∩ ∂A ∩ ∂B. A pair (A, B) needs a surface intersection only if that set can be non-empty:
- **(base, tk):** needed iff ∂base ∩ ∂tk meets closure(W − ∪_{j≠k} tj) and closure(base). If tk misses the base
  entirely, tk·Z(tk) = ∅, so tk is ∅-redundant (Prop. 21) and drops out of the whole Boolean.
- **(tj, tk):** needed only where ∂tj ∩ ∂tk lies **inside closure(base)** and outside the other tools. A
  tool-tool curve outside the base can never be an edge of S. This is the suspicion in #66, and it is exactly
  what the paper predicts.

### 2.3 Bounding the zones with boxes (pp. 75, 78)
The paper only says that primitives provably disjoint from A can be pruned to ∅ (p. 75), using a pruning tree
(p. 78). Any closed superset of Z keeps the skip exact. A skip is taken only when the set has been proved
empty, never on an estimate. For these differences:
- bound Z(base) by W, since complements of bounded sets give no box;
- bound Z(tk) by box(base) ∩ box(tk).

That gives the tests:
- **(base, tk):** skip the operand if box(base) ∩ box(tk) = ∅.
- **(tj, tk):** skip the pair if **box(tj) ∩ box(tk) ∩ box(base) = ∅**, with closed boxes, so that touching
  counts as overlap.
- Finer: apply the same test per face pair. Skip faces f ⊂ ∂tj and g ⊂ ∂tk when box(f) ∩ box(g) ∩ box(base)
  = ∅.

For a general tree, propagate a box per node (union gives the hull, intersection gives the overlap, A − B gives
box(A)). Then use I-zone box(A) = ∩ boxes of its bounded i-node trimming sets. This propagation is Cameron's
S-bound idea, not this paper's.

### 2.4 Worked case: a disc minus six windows
Take D = disc, W1..W6 = window tools around the hub. Each tool is taller than the disc and may poke past the rim
or into the hub.

| Pair class | All pairs (7 solids) | Needed per the paper | Box test catches it? |
|---|---|---|---|
| D–Wk | 6 | 6, provided each window cuts the disc | Yes: a window off the disc becomes ∅-redundant and is dropped |
| Wj–Wk, overlap only above or below the disc (tools taller than the disc) | part of 15 | 0 | Yes: box(D)'s z-range is empty there |
| Wj–Wk, overlap only radially outside the rim | part of 15 | 0 | **Not always**: the box corners of a disc extend past the rim. Needs a tighter bound or an exact classification of the curve against D |
| Wj–Wk, overlap inside the disc (windows touch or overlap in material) | part of 15 | needed only for that adjacent pair | Not skipped (correct) |
| Wj–Wk, non-adjacent, disjoint boxes | most of 15 | 0 | Yes, already by box(Wj) ∩ box(Wk) = ∅ |

So with disjoint windows inside the disc, the paper predicts **6 needed pair intersections out of 21**. The
issue's graph has 13 solids, so 78 pairs. If the extra six are hub or helper solids that only overlap the tools
outside the base's material, the active zone removes nearly all tool-tool and helper pairs. I have not seen what
the 13 operands are; check that.

The base's own faces are trimmed only against the tools. For each Wk the needed curves are ∂D ∩ ∂Wk: the top and
bottom planes and the rim cylinder against the window walls. Those curves are then trimmed against the other
tools. That trim is a point or curve classification, not a new surface intersection.

### 2.5 Chain vs n-ary
- Incremental: (base − t1) − t2 intersects t2 only with faces that survived step 1. Those faces are already
  inside the base and outside t1, which is the active zone of the earlier tools. So the incremental chain
  prunes implicitly, at the cost of rebuilding and storing an intermediate B-rep per step (p. 64).
- An n-ary Boolean that intersects all pairs gives up that pruning. The paper's claim is that n-ary
  evaluation plus active-zone trimming gets the incremental efficiency without the intermediates (p. 64). An
  n-ary evaluation slower than the chain is a sign that the pruning is missing.

## 3. Ideas for #66, ranked

1. **Active-zone pair filter before surface-surface intersection** (pp. 64, 75, 78). Before running SSI for
   (A, B), test whether bound(Z(A)) ∩ bound(Z(B)) ∩ box(A) ∩ box(B) is empty. Use closed boxes, rounded
   outward by the same tol the boxes already use.
   - For the difference this reduces to box(tj) ∩ box(tk) ∩ box(base) per tool pair, and per face pair.
   - Exact: it only skips intersections whose curves provably cannot reach ∂S (Props. 10, 11, 19).
   - Targets the 36% SSI share directly.
   - Use it as a **skip test only**: do not truncate curves at the box boundary, which would create artificial
     curve ends.
2. **Same filter on "shared stretches"** (p. 64 fn. 8, pp. 65-67). Coincident faces and edges matter only where
   both solids are active. Skip coincidence searches for the pairs skipped in idea 1. This targets the 16%.
   It needs the same closed-box rule, because coincident faces sit on box boundaries.
3. **Drop ∅-redundant operands up front** (Prop. 21, p. 70; boxes, p. 75). A tool whose box misses the base box
   is removed from the n-ary node. Cheap and exact. The full redundancy tests (Test 2, edges of Z, p. 72) are
   too costly to run here; skip them.
4. **Tighter zone bounds than the base's AABB** (p. 78, "pruning tree"). This catches overlaps radially outside
   the rim. Options:
   - per-face boxes of the base, used together: the union of face boxes is still a superset;
   - or, for a pair that survives the box test, one cheap exact classification of a sample of the needed region
     against the base, such as a point or segment of the candidate curve. That classification is a search aid;
     the curve itself stays exact.
   Any bound must be a superset of the zone, never a mesh truth.
5. **Classify trimmed pieces against branching nodes in a cheap-rejection order** (p. 69, p. 71). For tool faces,
   test against the base first (it kills everything outside the disc), then against the other tools. This saves
   classification calls. Classification is only about 1% now, so this only matters once ideas 1 and 2 have
   moved the cost.
6. **Measure before and after with the pair count as the metric.** Pairs intersected and pairs skipped per run
   should go from about 78 to about 12 for #66's case. The paper gives no numbers to compare against (p. 81).
   A test can state the property directly: the result is identical (same faces, manifold) with and without the
   filter, and the skipped pairs' exact intersection curves, if computed, all lie outside closure(Z).

### Conflicts and cautions against the hard rules
- **On/on cases must stay exact** (pp. 65-67). Points on ∂Z, such as a tool face coincident with the disc face,
  are decided by neighbourhoods (Props. 14-19), not by distance. Box tests must treat touching as overlapping,
  or a coincident face pair could be skipped and leave a crack.
- **"Overlapping faces may be merged"** (p. 64 fn. 8, p. 82). This is merging of coincident face pieces found
  by exact shared-stretch detection. It is not welding vertices by tolerance. Do not read it as permission
  to snap.
- **Depth-buffer shading with grids of points** (p. 80) is display only. It fits the rule that a mesh is a
  display aid.
- **Majority vote: no conflict.** The paper's classification is deterministic per neighbourhood and never
  votes. A contradiction between I-test and U-test results at a point would be a bug to report.
- **Positive form uses unbounded complements** (p. 58). That is fine logically, but there is no box for t̄j, so
  zone bounds come only from the bounded i-nodes (here the base).
