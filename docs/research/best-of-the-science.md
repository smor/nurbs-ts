# The kernel, the viewer and the editor: what the science offers, and what to take

The owner asked, on the night of 2026-12-02: "find the best solutions to make the best NURBS engine, viewer and editor
that science can do". This file answers it in one place. For each of the three it says what we do today (read from
the code at main 902c59f; the line numbers below are main's at bea415b, 2026-12-13), what the literature does best,
what fits our rules, and the order to take it in.

It builds on, and does not repeat, `docs/research/viewers.md` (the drawing stack, the scene and glTF),
`docs/research/exact-view.md` (PR #262, the exact view, milestone 5) and `docs/research/foundations.md` (the geometry
library). The phase-7 reading for #66 (Rossignac and Voelcker 1989; QuickCSG; Zhou et al. 2016; Cherchi et al.
2020/2022; Trettner et al. 2022; the TM-26 report) is under `.planning/phases/07-boolean-speed/07-reading/` on the
branch `claude/66-phase7-plan`, not yet on main (the planning notes come to main by their own pull request, the owner's
decision of 2026-12-13 on #355).

**What every proposal here must keep** (AGENTS.md): exact geometry is the truth and a mesh is only an output or a
search aid; results are deterministic to the bit; solids are closed 2-manifolds without welding or snapping; no
majority votes; no new tolerance where an exact test exists. Ideas that break one of these are listed under "Not
taken", with the reason.

**How far each source was read.** "Read" means read in full. "Abstract" means only the abstract or the talk slides
could be read: the ACM Digital Library, Wiley and ScienceDirect refuse automated access, and several 2025 and 2026
papers are only there. Points that rest on an abstract are marked *(abstract)*; they are leads, not findings. The
open copies worth downloading by hand are listed at the end.

## 1. Three findings in our own code

These came out of the reading and were checked against the code. Each is small and needs no paper to fix. Each is
now an issue of its own (filed 2026-12-13), where the work is tracked; this file keeps the reasons.

1. **Two majority votes decide inside or outside.** `BrepBoolean.classify` (src/solid/BrepBoolean.ts, near line
   2036) casts rays from the five largest triangles of a region against the other operand's mesh and keeps the
   answer when `votes * 2 > centres.length`; `seamSides` (near line 924) decides a side by a weighted majority of 0.9.
   Both go against the owner's rule. The exact replacement is §2.1 (winding numbers on the trimmed faces); until then
   a disagreement should be reported, not outvoted. It was the third question of the phase-7 plan; the owner answered
   it on 2026-12-13 (#66): issue **#356**, which reports the disagreement as a conflict naming the region and its
   operands, never the majority. The exact replacement is **#357**.
2. **The model cache has no early cut-off, though the docs say it has.** `Model` keys each feature on
   `hash(type, resolved values, inputs' hashes)` (src/model/Model.ts, near line 292), and the cache key is
   `stage:id:hash`. That is a *deep constructive trace*: in Mokhov, Mitchell and Peyton Jones's terms it is the
   Nix/Buck row of their Table 2, which has no early cut-off (§5.4). An edit that changes a value but not the solid
   still rebuilds everything below it. `docs/visual-programming.md` said otherwise; this PR corrects it. §4.2 has
   the fix; issue **#358**.
3. **The pieces of a split face are named by area.** `#k` numbers the pieces "by decreasing area, then by centroid":
   when a cutter slides, two pieces of similar size swap names, and a `round` or `look` aimed at one moves to the
   other. FreeCAD's 1.0 naming has the same weakness and says so. §4.1 has the literature's answer; issue **#359**.

## 2. The kernel

### 2.1 Inside or outside: generalized winding numbers on the trimmed NURBS

**Today:** a region of a cut face is classified by rays against the other operand's tessellation (`MeshBVH`), and
decided by a vote (§1).

**Best known:** Spainhour and Weiss, "Robust containment queries over collections of trimmed NURBS surfaces via
generalized winding numbers", ACM TOG 45(3), art. 26, 2026 (arXiv 2504.11435) *(read)*. By Stokes' theorem each
trimmed patch's contribution reduces to line integrals over its trim curves, plus ±½ for each crossing of a chosen
line; far patches are skipped by their boxes. 0.15 to 1.9 ms per query on most of their models, 55 ms on a
1,784-patch gear, serial C++. On that gear, mesh winding numbers misclassify points at every resolution they tried,
up to about 10 million triangles (§4.2). Zhou, Grinspun, Zorin and Jacobson ("Mesh arrangements for solid geometry",
ACM TOG 35(4), 2016) *(read)* and Trettner et al. (EMBER, ACM TOG 41(4), 2022) *(read)* use the same quantity on
meshes, and both propagate it across a region graph instead of querying each region.

**What we take:**
- The region graph would propagate decisions between neighbouring regions: PR #274 (open) builds it and counts its
  conflicts, changing no result, and propagating through it is the rest of stage 3, parked until milestone 4 (the
  owner's decisions of 2026-12-02 and 2026-12-13). Where propagation cannot reach a region (a shell with no neighbour
  decided), or before it exists, query the winding number on the exact faces, once per region, at one interior point.
- A value that is not within a stated distance of an integer is **reported**, never rounded and never voted on.
- Their random rotation for tangent cases becomes `core/Jitter.ts`, so the result is the same on every run.
- `MeshBVH` stays, as the search aid that skips far patches.

**Effort and risk:** 2 to 4 weeks. The risk is points close to trim curves, where the line integrals need care
(their §3.2.3 and §5.1.3 say how). Issue **#357**.

### 2.2 Surface intersection: seeds from the certificate, branches joined by order

**Today:** `SurfaceIntersect.analyze` starts from a grid of up to 96 × 96 cells per face (`searchDivs`), marches
branches, and `IntersectionCertificate` can then prove, cell pair by cell pair, that no branch was missed (control
boxes apart, or normals that cannot be parallel, so no closed loop inside). At six cuts of #66 the intersections are
37 to 45 % of the time.

**Best known:**
- Hass, Farouki, Han, Song and Sederberg, "Guaranteed consistency of surface intersections and trimmed surfaces
  using a coupled topology resolution and domain decomposition scheme", Advances in Computational Mathematics 27,
  2007 *(read)*: with the *turning points* added (where a branch's tangent is parallel to a parameter axis: 4 × 4
  systems), every arc between them is monotone, and the branches' connections follow from ordering alone (Theorem
  4.1, §5). No marching decides topology.
- Yang, Jia and Yan, "Topology guaranteed B-spline surface/surface intersection", ACM TOG 42(6), 2023 *(slides)*, and
  Yang and Jia, "A robust and efficient intersection algorithm for NURBS surfaces: handling small loops and tangent
  intersections", ACM TOG 2026 *(abstract)*: small loops and tangencies found by certified subdivision; the 2026
  paper uses a winding-number count around a cell to prove a loop's centre is inside it.
- Li, Wu, Luo, Lei and Cheng, "A precision controlled surface-surface intersection algorithm for NURBS", ACM TOG
  45(5), 2026 *(abstract)*: a provable bound on the error between a branch's chords and the true curve.

**What we take, in order:**
1. **Seed from the certificate, not from a grid.** In a cell pair the certificate proves loop-free, every branch
   crosses a cell edge, and the certificate already computes those crossings. All of a pair's crossings are a
   complete set of start points, so the cost follows the intersection, not 96². (Hass §5 and Theorem 5.1.) The
   certificate's `missed` list is not that set: it drops a crossing that lies on a curve already found and merges
   crossings within `10 * tol` of each other (`src/solid/IntersectionCertificate.ts`). Seeding takes the crossings
   before those filters, or the curves found plus `missed`, and decides how two branches closer than `10 * tol` are
   told apart, before the grid is replaced. 1 to 2 weeks.
2. **A winding count in the cells the certificate leaves unresolved**, to prove and seed a small loop (Yang and Jia
   2026 *(abstract)*). After reading that paper: 1 to 2 weeks.
3. **Join branches by order between turning points** (Hass §4). It targets the seam, tangent-crossing and lost-branch
   bugs that the region graph and #66 keep meeting. Only the topology part: Hass's perturbation of control points
   changes the geometry. 2 to 3 weeks.
4. **A bound on the chord error of a branch polyline**: today each vertex is refined to 1e-9 but nothing bounds the
   chord between two vertices (Li et al. 2026 *(abstract)*). About a week.
5. **Oriented boxes** instead of axis-aligned ones in `SurfaceIntersect.apart` and in the certificate: tighter on a
   rotated cylinder, which is every hub of #66. A few days.

### 2.3 Booleans of many operands: decide once, skip what cannot matter

This is phase 7 (#66), planned on the branch `claude/66-phase7-plan`. In short:
- **Active zones** (Rossignac and Voelcker, ACM TOG 8(1), 1989) evaluated three-valued on the expression tree
  (QuickCSG, Douze, Franco and Raffin, 2015/2017), with boxes of sub-patches certified from the control points, so a
  pair of faces whose shared part cannot be on the result is never intersected (07-03).
- **Coincident operands decided once**, by a total order of the operands (EMBER §4.3, case C4: only the lowest index
  emits a coincident piece) rather than per pair or by vote (07-04). Zhou et al. 2016 cluster coincident faces and
  split them once (§6).
- **EMBER's early-out rules** (§4.5.2) are the exact form of "this cell cannot change the n-ary result": the
  definition 07-03 implements.

Beyond phase 7:
- **Keep the spatial structure across a chain of cuts.** Nehring-Wirxel, Trettner and Kobbelt, "Fast exact Booleans
  for iterated CSG using octree-embedded BSPs", CAD 135, 2021 *(read, §1 to 5)*: each cut only touches the cells it
  overlaps; 2.5 million plane cuts per second per core. Planar only, but the idea (persistent cells, each result a
  valid operand) carries over to "Booleans of results" (roadmap, milestone 3).
- **Each Boolean result is an exact B-rep again**, carrying flags such as "no self-intersection, no nesting" that let
  the next operation skip work (EMBER §4.5.1).
- **Coarse mesh intersections seed Newton** on the exact surfaces (Yang et al., "Efficient and robust Boolean
  operations on hybrid representations", ACM TOG 44(4), 2025 *(slides)*: 0.06 s mean over 10,000 random cases,
  against 0.14 s for ACIS and Rhino and 1.06 s for OpenCascade). As a search aid only: in that paper the mesh Boolean
  decides the topology, which we do not take.

### 2.4 Meshing for display and print: one sample per edge

**Today:** `ShellMesher` samples each edge once and both faces use the samples, so the print mesh is closed without
welding.

**Best known:** "Topology-first B-rep meshing" (arXiv 2604.02141, 2026) *(read through a summary)* makes the same
choice, each edge one polyline shared by its faces, and locks remeshing so it cannot change topology. Their cost (70
to 85 % in embedding loops, 3 % of 10,000 models over 8 hours) comes from dirty imported B-reps that we do not have.
Yang et al. 2025 *(slides)* give a cheap certified flatness test from the control net: if every control point lies
within `d − e` of the corner quad, the patch is within `d` of its two triangles. **Take:** the flatness test for the
view mesh's density, with the proven grid of #251 (exact view). Keep our edge-first meshing.

### 2.5 Faces that may cross themselves

Offsets, sweeps and fillets can produce a face that crosses itself, and a Boolean then fails far from the cause. Li,
Jia and Chen, "Fast determination and computation of self-intersections for NURBS surfaces", ACM TOG 2025
*(abstract)*. **Take:** a check at the node that makes such a face, reported as the node's failure. Until the paper
is read, a normal-cone test with a projected-boundary test stands in. About 2 weeks.

## 3. The viewer

The plan is written: `docs/research/viewers.md` (four layers, the framework only in the last; three.js with WebGPU
and a WebGL 2 fallback) and `docs/research/exact-view.md` (PR #262, milestone 5: pixel-accurate trimmed NURBS on the
GPU, after Schollmeyer and Fröhlich 2009 and 2019, Zhu et al. 2025, Yeo, Bin and Peters 2012, ETER 2023, WATER 2025,
PaRas 2025). The reading this night adds three points:

1. **The exact data goes in the scene's standard room, not a slot of our own.** The scene as built in phase 2 (#194,
   `docs/scene.md`) is plain glTF 2.0 and holds meshes, edges and seams, not the exact surfaces. The owner decided on
   2026-12-10 that exact NURBS data follows Khronos's proposed `KHR_brep` rather than an extension of our own; #293
   reviews its state before #254 (milestone 5) is planned, and the scene already passes such an extension through
   untouched (`docs/scene.md`, "Exact NURBS data"). This is glTF's lesson (`viewers.md` §6) and what WATER's closing
   remark asks of a kernel.
2. **Seams between faces close by construction**, because each edge is one exact curve sampled once (§2.4). WATER
   leaves these cracks to "dirty geometry"; we do not have that excuse, which makes a crack in the picture a kernel
   bug (#260).
3. **The picking test is the classification test.** A point picked on screen is located on a face by the same
   point-in-face structure the Booleans need (#253), so one piece of work serves both.

## 4. The editor

### 4.1 Names that survive edits

**Read:** Capoyleas, Chen and Hoffmann, "Generic naming in generative, constraint-based design", CAD 28(1), 1996
(the 1994 Purdue report); Marcheix, "A persistent naming of shells", 2006 (as implemented in TopSolid); realthunder's
two pages on FreeCAD's toponaming (merged into FreeCAD 1.0).

They agree that names taken from the recipe are robust, which is what we do (`block.+z`, `round(A|B)`, edges by
their two faces; Capoyleas §3.1, §4.3). The hard case is the pieces of a face split by a Boolean:
- Capoyleas §3.2 tells them apart by their *reduced topological context*, then by orientation (§4);
- Marcheix §5.2.1 matches pieces only within the same ancestor face, by the ancestor faces of their neighbours
  around each boundary, weighted by edge length, with a global greedy matching;
- FreeCAD numbers them in the order the kernel returns them, and documents that it picks the wrong one.

**Take:** name a piece by the recipe names of the faces around it; area stays only as the last tie-break, for
symmetric cases that no topology can tell apart (Capoyleas §3.3 gives a toroidal one), and that limit is written
down. A rule that modifies (`round`, `look`) applies to every match; a reference that needs exactly one entity
reports the ambiguity instead of guessing (Capoyleas §5, Marcheix §5). A naming-scheme version in the document lets
a change of rules be noticed (FreeCAD's element-map versioning). **This changes names the owner and 507 see: it
needs the owner's decision first** (#359). Medium effort.

### 4.2 Rebuild only what changed, and stop when a result did not

**Read:** Mokhov, Mitchell and Peyton Jones, "Build systems à la carte: theory and practice", JFP 30, 2020; Hammer
et al., "Adapton: composable, demand-driven incremental computation" (the 2013 report version of PLDI 2014).

**Take:**
1. Keep the recipe hash as the first lookup (a hit is free). Add a hash of each feature's *result* (the exact B-rep
   and its names), and key the features below it on that: a constructive trace with early cut-off (BSalC §5.3, as
   Cloud Shake does in §7.3). Moving a hole that a later cut removes then rebuilds nothing below the cut.
2. Drop the feature id from the geometry cache key, so two identical subgraphs share one build (BSalC §5.3, §7.4).
   The shared build must hold no feature's own data. Today a feature's tree keeps its id as its leaf's name and its
   faces' names, and a failure names the feature (`src/model/Model.ts`), so two identical features `a` and `b` sharing
   one tree would give `b` the leaf `a`, and their union would fail with `"a" is used twice`. Each feature's leaf
   name, face names and errors stay outside the shared build and are bound to the feature that asked, on a hit too.
3. Evaluate on demand: only what a view or an export asks for, dirty then pull (Adapton §2, §6.1), and keep recent
   results so switching a `choose` back is free.

Issue #358 holds points 1 and 2. None of the sources covers incremental Booleans. Caching intersection curves per pair of faces, keyed by the two
faces' exact data, is our own idea and untested.

### 4.3 Sketches (#197)

The reading for constrained sketches is now its own file, `docs/research/sketches.md` (2026-12-12, checked by a
fresh reviewer), with the proposal that follows it, `docs/research/sketches-proposal.md`. It replaces the short
section this file had; read them instead.

## 5. Not taken

| idea | source | why not |
|---|---|---|
| reparameterize trimmed faces and replace their boundaries by the intersection curve, for gap-free results | Li et al., arXiv 2402.10216 *(read)*; Urick et al. 2019, Sederberg et al. 2008 *(not read)* | moves the surfaces by the intersection's error: snapping by another name. At most a labelled export for analysis |
| the mesh Boolean decides the result's topology | Yang et al. 2025 *(slides)* | the mesh would become the truth |
| perturb control points to remove degenerate contacts | Hass et al. 2007 | changes the geometry |
| sum-of-squares certificates for intersections | Marschner et al., ACM TOG 40(6), 2021 *(read)* | seconds per pair, and a floating-point solver voids the certificate |
| Mapper for the topology of an intersection | Gao, Lin and Li, arXiv 2604.12631, 2026 *(read)* | a heuristic, which fails at singular points (their §4.1.1) |
| exact algebraic intersection for every pair | Yang, Jia and Yan 2023 *(slides)* | 0.015 to 0.5 s per pair of patches; worth it for quadric pairs only, later |
| integer arithmetic throughout | Nehring-Wirxel et al. 2021; EMBER | planar input only |

## 6. Order of work, and where it fits

| idea | section | where | effort | needs the owner |
|---|---|---|---|---|
| active zones and coincident operands | 2.3 | milestone 1, phase 7 (#66), planned | 3 plans | at 07-04's checkpoint |
| report instead of vote in `classify` and `seamSides` | 1, 2.1 | #356 | days | no: decided 2026-12-13 (#66) |
| early cut-off from result hashes; no id in the cache key | 4.2 | #358, milestone 2 | about a week | no |
| seeds from the certificate; oriented boxes | 2.2 | an issue, milestone 2, after phase 7 | 2 weeks | no |
| winding numbers on trimmed faces | 2.1 | #357, milestone 3, with "Booleans of results" | 2 to 4 weeks | no |
| sketch solver | 4.3 | milestone 2 (#197): `docs/research/sketches-proposal.md` | as proposed there | as proposed there |
| names of split pieces by their neighbours | 4.1 | #359, after a decision | medium | **yes**: changes names |
| branches joined by order; chord bound | 2.2 | milestone 3 | 3 to 4 weeks | no |
| self-intersection check at the node | 2.5 | milestone 3 | about 2 weeks | no |
| exact data in the scene (`KHR_brep`); exact view | 3 | #293 before #254, milestone 5 (PR #262) | planned | decided 2026-12-10; #293 reports back |

Nothing here changes `docs/roadmap.md`: a row that moves goes by its own pull request, as the roadmap requires.

## 7. To download by hand

These are free (CC-BY) or have an open copy, but refuse automated access. Each would turn an *(abstract)* above into
a finding.

- Yang and Jia, ACM TOG 2026, small loops and tangent intersections: https://doi.org/10.1145/3807948
- Li, Jia and Chen, ACM TOG 2025, self-intersections: https://doi.org/10.1145/3727620
- Yang, Jia and Yan, ACM TOG 2023, topology-guaranteed SSI: https://doi.org/10.1145/3618349
- Li, Wu, Luo, Lei and Cheng, ACM TOG 2026, precision-controlled SSI: https://doi.org/10.1145/3806045
- Yang et al., ACM TOG 2025, Booleans on hybrid representations: https://doi.org/10.1145/3730908
- Cheng et al., ACM TOG 2023, interval algebraic topology analysis: https://doi.org/10.1145/3592452
- Nehring-Wirxel et al., CAD 2021, the end of §5 and §6 to 7: https://arxiv.org/abs/2103.02486
- Xiao and Chen, CAD 2026, SSI with tolerance control (closed): https://doi.org/10.1016/j.cad.2026.104196
- Li, Yang and Jia, CAD 2026, the SSI overview (closed): https://doi.org/10.1016/j.cad.2026.104039
