# Constrained sketches: what the literature and practice say

Research for #197, done on 2026-12-12, so that the proposal that follows it
([sketches-proposal.md](sketches-proposal.md)) can be judged against it. It records the sources, a close reading of
FreeCAD's PlaneGCS and Sketcher and of SolveSpace, and what each text says. The proposal does not repeat it.

The reading was checked by a fresh reviewer the same day, and corrected: the theorems of Owen and of Owen and Power
are stated within their scope, the minimal dependent group is stated as a fundamental circuit, mechanisms are
separated from editing, and two claims about FreeCAD were fixed. This file is the English version of the research
notes kept in the project files (`plans/sketches/sketches-literature.md`), written for #318.

Sources are cited inline (author, title, venue, year). "Read in full" means the whole text was read; where only a
part was read, the entry says which part.

## 1. What was read, and how

The owner asks that reference sources be read in full before a plan starts (2026-12-02). This section says honestly
what was.

**Code read closely (repositories cloned, December 2026)**

* FreeCAD, `src/Mod/Sketcher/App`: `planegcs/GCS.cpp` and `GCS.h` (the system, the partition, the reduction of
  equalities, the three algorithms, the diagnosis by QR, the identification of redundancies), `planegcs/Constraints.cpp`
  (the residuals), `Sketch.cpp` (the set-up and the cascade of solvers), `SketchObject.cpp` (building edges and
  internal faces, and their names).
* SolveSpace, `src/system.cpp` in full (substitution, Newton, rank, search for the faulty constraints).
* realthunder's wiki on the topological naming that FreeCAD 1.0 adopted ("Topological-Naming" and
  "Topological-Naming-Algorithm").
* The npm package `@salusoft89/planegcs` (PlaneGCS compiled to WebAssembly): README and TypeScript declarations.
* In this repository: #197, #224, #225, #226, #186, #305, #306, #152 and [joints-proposal.md](joints-proposal.md),
  #313, `docs/model.md` (persistent names), `docs/formats.md` (profiles, `outer.k`), the planes audit, the node
  catalogue audit; in 507, `packages/shape/src/profiles.ts` and `packages/fab/src/laser.ts`.

**Papers read in full**

From PDFs the owner supplied on 2026-12-12, unless the entry says otherwise:

* J. C. Owen (D-Cubed), "Algebraic solution for geometry from dimensional constraints", *ACM Symposium on Solid
  Modeling Foundations and CAD/CAM Applications*, 1991, pp. 397–407.
* J. C. Owen, S. C. Power, "The non-solvability by radicals of generic 3-connected planar Laman graphs",
  *Transactions of the AMS* 359(5), 2269–2303, 2007 (the algebraic and graph-theoretic proofs skimmed, the statements
  read closely).
* W. Bouma, I. Fudos, C. M. Hoffmann, J. Cai, R. Paige, "Geometric constraint solver", *Computer-Aided Design* 27(6),
  487–501, 1995 (Purdue report CSD-TR-93-054), from a scan, after OCR with tesseract.
* I. Fudos, C. M. Hoffmann, "A graph-constructive approach to solving systems of geometric constraints", *ACM
  Transactions on Graphics* 16(2), 179–216, 1997.
* C. M. Hoffmann, R. Joan-Arinyo, "A brief on constraint solving", *Computer-Aided Design and Applications* 2(5),
  655–663, 2005; and its long version (the full tutorial, with SolBCN, variable-radius circles and 3D).
* R. Joan-Arinyo, A. Soto-Riera, S. Vila-Marta, J. Vilaplana-Pastó, "Revisiting decomposition analysis of geometric
  constraint graphs", *Computer-Aided Design* 36(2), 123–140, 2004.
* C. M. Hoffmann, C.-S. Chiang, "Variable-radius circles of cluster merging in geometric constraints. Part I:
  translational clusters", *Computer-Aided Design* 34(11), 2002. (Part II, on rotational clusters, not read.)
* D. Michelucci, S. Foufou, "Geometric constraint solving: the witness configuration method", *Computer-Aided
  Design* 38(4), 284–299, 2006. Its limits are in Zou and Feng, arXiv 1904.00526, known through the 2022 review.
* S. Foufou, D. Michelucci, "Interrogating witnesses for geometric constraint solving", *Information and
  Computation* 216, 24–38, 2012.
* S. Ait-Aoudia, A. Moussaoui, K. Abid, D. Michelucci, "On the reducibility of geometric constraint graphs", arXiv
  1712.05578, 2017.
* A. Moussaoui, S. Ait-Aoudia, "Generator of 2D geometric constraint graphs", *Computer-Aided Design and
  Applications* 13(3), 271–280, 2016.
* I. Fudos, V. Stamati, "Graph constructive geometric constraint solving: challenges and machine learning", CAD'24
  (*Computer-Aided Design and Applications*).
* J. Kripac, "A mechanism for persistently naming topological entities in history-based parametric solid models",
  *Computer-Aided Design* 29(2), 113–122, 1997.
* S. H. Farjana, S. Han, "Mechanisms of persistent identification of topological entities in CAD systems: a review",
  *Alexandria Engineering Journal* 57(4), 2837–2849, 2018.
* M. Gaide, D. Marcheix, A. Arnould, X. Skapin, H. Belhaouari et al., "Reevaluation in rule-based graph
  transformation modeling systems", WSCG 2024 (HAL hal-04607231). It extends Cardot's 2019 paper (CADA 16(5)); the
  research notes first called it "Cardot 2024".
* D. Cascaval, R. Bodik, A. Schulz, "A lineage-based referencing DSL for computer-aided design", *Proc. ACM Program.
  Lang.* 7 (PLDI), article 109, 2023.
* M. Sitharam, A. St. John, J. Sidman (eds.), *Handbook of Geometric Constraint Systems Principles*, CRC, 2018: in
  full, chapters 1 (overview and vocabulary), 6 (Hoffmann and Joan-Arinyo, tree-decomposable and under-constrained
  problems), 7 (Prabhu and Sitharam, decomposition in the general case), 22 (Jackson and Owen, points and lines) and
  23 (St. John, CAD bodies and constraints); of chapter 10 (Cayley configuration spaces), sections 10.4, 10.6 and
  10.7. The other chapters (automated proving, Grassmann–Cayley algebra, distance cones, tensegrity, global rigidity,
  symmetry, polyhedral norms) do not bear on the plan and were not read.
* I. Fudos, C. M. Hoffmann, R. Joan-Arinyo, "Tree-decomposable and underconstrained geometric constraint problems",
  arXiv 1608.05205 (2018 version): chapter 6 of the Handbook, read in full in the published version (the arXiv
  version had been read to nine tenths only).

Read in full through a web reader (full text):

* Q. Zou, Z. Tang, H.-Y. Feng, S. Gao, C. Zhou, Y. Liu, "A review on geometric constraint solving", arXiv 2202.13795,
  2022. The most recent survey.
* E. Casey et al. (Autodesk Research), "Aligning constraint generation with design intent in parametric CAD", ICCV
  2025.
* B. Bettig, C. M. Hoffmann, "Geometric constraint solving in parametric computer-aided design", *J. Computing and
  Information Science in Engineering* 11(2), 2011.
* C. M. Hoffmann, "Constraint-based computer-aided design" (Purdue, 2005).
* T. Nerenst, M. Ebro, M. Nielsen, T. Eifler, K. Nielsen, "Parametric CAD modeling: new principles for robust sketch
  constraints", *Computer-Aided Design and Applications* 20(1), 2023.
* B. Dalstein, R. Ronfard, M. van de Panne, "Vector graphics complexes", *ACM TOG* (SIGGRAPH) 2014.
* A. Lee-St.John, J. Sidman, "Combinatorics and the rigidity of CAD systems", *Computer-Aided Design* 45(2), 2013.

**Read in part**

* J. Spainhour, D. Gunderman, K. Weiss, "Robust containment queries over collections of rational parametric curves
  via generalized winding numbers", SIGGRAPH 2024 (arXiv 2403.17371): the first 100,000 characters of 120,000.
* ISO 10303-108:2005 (confirmed in 2025): its presentation page only; the standard itself is paid.

**Not read**

* B. Bettig, J. Shah, "Solution selectors", *Journal of Mechanical Design* 125(3), 2003: paywalled, left aside with
  the owner's agreement (known through the other texts).
* E. Fogel, D. Halperin, R. Wein, *CGAL Arrangements and Their Applications*, Springer, 2012: cited from memory.
* Papers named here only as cited by the texts above (Light and Gossard 1982, Lamure and Michelucci 1996, Gao and Chou
  1998, Kale et al. 2008, Seff et al. 2020 and 2022, and others) were not read themselves.

The container's network refuses direct downloads from arXiv and Purdue; the texts above came as PDFs from the owner
or through the web reader.

## 2. FreeCAD up close: PlaneGCS and the Sketcher

**The unknowns are raw coordinates.** A point has two parameters, a circle a centre and a radius. An arc has seven:
centre, radius, two angles **and** the two end points, tied by a hidden constraint "ArcRules". A B-spline exposes its
poles and weights; its knots stay fixed.

**Coincidences are not solved, they are eliminated.** `System::initSolution` replaces one parameter by the other for
each `Equal` constraint (what a coincidence, a horizontal and the like become). It is exact, and it is the best idea
in the code. The system is then cut into **connected components** (Boost), each solved alone.

**Two levels of constraints.** The real ones (tag ≥ 0) and temporary ones (tag −1) serve dragging: the mouse pulls a
point, and an SQP solver (`solve(subsysA, subsysB)`) holds the real constraints as hard and the temporary ones as
wishes. That is what makes a free circle move by its rim while its centre stays put.

**Driving and driven dimensions.** A "non-driving" (driven) constraint reads a value instead of imposing it. It
leaves the diagnosis.

**The diagnosis** (`System::diagnose`):

1. It builds the Jacobian of the driving constraints **at the starting geometry**, before any solve.
2. It runs a fully pivoted QR **of the transpose** (only the transpose tells which rows, hence which constraints,
   depend on the others). The rank is read with a pivot threshold of 1e-13. The QR is dense up to 1000 parameters,
   because Eigen's sparse QR gets the rank wrong on some figures (FreeCAD issue #10903, `planegcs/GCS.cpp` near line
   4847); beyond that, it is sparse anyway, for speed, with that risk.
3. For each column past the rank, it forms a **group**: the constraint and those whose coefficient in R exceeds 1e-10.
4. A **popularity heuristic** picks the constraint to drop in each group: the one that appears in the most groups,
   then the one that removes the fewest degrees of freedom, then the most recent.
5. It solves **without** the dropped constraints. Those that stay satisfied (error² < 1e-10) are **redundant**; the
   other groups are **in conflict**.
6. The degrees of freedom are the number of parameters minus the rank.

**The solve** (`Sketch::internalSolve`) tries DogLeg; on failure **LM, then BFGS, then SQP** on an augmented system
that holds each parameter near its value. Passing from one solver to the next is only a console message. A solution
that the OCC geometry refuses is rolled back.

**Noticed while reading**

* Tangency of two circles is written in squared distances, switching to `r1 − r2` when d² < 1e-14: one more magic
  constant.
* For a B-spline where exactly one weight is 1 (when passing from polynomial to rational), the code replaces that
  weight by 0.99 times another weight, to work around an OpenCascade normalisation (`Sketch.cpp` line 1566, comment
  "OCC hack"): a **hidden adjustment** of the geometry.
* A diagnosis at the starting point can be wrong if the starting figure is singular (three points collinear by
  chance): the classic criticism of rank "at the current point" (Zou et al. 2022, §3.2).

**Names.** Each sketch geometry has a stable id; published edges are called `g<id>`, their vertices
`g<id>v<1|2|3>`, and external elements `e<id>`. **Internal faces** (option MakeInternals) are made by a "face maker"
and named by the combination of their edges, `(e1,e2,e3);:L` (step 4 of realthunder's algorithm). A comment in the
code tells how switching from `FaceMakerRing` to `FaceMakerBuildFace` **renamed the faces** and broke references
downstream: a version number (`_InternalFaceVersion`) was needed to keep the old behaviour in old files.

**What to keep.** The exact elimination of equalities, the partition, the driving/driven split, two-level dragging,
names by stable id. **What not to take**: the diagnosis before solving, the silent choice of the culprit, the silent
cascade of solvers, the magic constants and the weight adjustment. These are exactly the "implicit adjustments" that
the strictness routine (#296) hunts.

## 3. SolveSpace up close

* **Equations are symbolic** (`Expr`), so derivatives are exact, with no finite differences.
* **Substitution first**: equations of the form "a = b" are solved by substitution, as in FreeCAD.
* **Equations with a single unknown are solved alone** before the big system: a large gain, and safer.
* **Minimum-norm Newton steps**: when there are more unknowns than equations, it takes the solution that moves least,
  factoring the transpose so as not to square the condition number (a code comment explains why large models used to
  fail). Parameters pulled by the mouse weigh 20 times less, so they move more.
* **The rank is tested after convergence**, at the solved point.
* **Finding the faulty constraints by removal**: it removes each constraint in turn and looks whether the rank becomes
  full again, with a time limit. **Finding the free parameters** the same way, by fixing each one. Brute force, but
  combinatorially exact.
* **Workplanes**: an entity lives either in 3D or in a plane with two coordinates. That is this project's principle
  (build flat on a plane, then move the plane).

## 4. What the literature says

### Three families of methods

(Zou et al. 2022; Hoffmann 2005; Bettig and Hoffmann 2011.)

* **Algebraic.** Newton–Raphson (Light and Gossard 1982): fast, one root, depends on the starting point. Homotopy
  (Lamure and Michelucci 1996; Imbach et al. 2017): all roots, expensive. Optimisation (Ge et al. 1999): tolerates
  under- and over-constrained systems. Symbolic (Gröbner, Wu–Ritt; Gao and Chou 1998): all roots, too costly in
  practice.
* **Geometric and constructive (graph-based).** Phase 1: analyse the constraint graph and make a **plan**; phase 2:
  compute. Top-down (Owen 1991, cuts at articulation pairs, good at recognising under-constrained parts); bottom-up
  (Bouma, Fudos, Hoffmann et al. 1995, merges triangles and clusters, good at recognising over-constrained parts). A
  problem that decomposes into triangles can be solved by ruler and compass, hence **in closed form** with square
  roots. Commercial solvers (D-Cubed DCM, a descendant of Owen) are "graph-constructive" with a numerical fallback.
* **Witness.** Compute the rank on a generic witness configuration rather than on the user's figure (Michelucci and
  Foufou 2006). Zou and Feng (2019) show its limits: dependence on the representation, greedy results that depend on
  the seed.

### Owen (1991)

The founding paper of D-Cubed's solver. It confirms several choices of the proposal.

* **The equations are quadratic.** Distances and angles between points, lines and circles are second-degree
  equations; coincidence, tangency, parallelism and perpendicularity are dimensions of special value (zero or a right
  angle). A line is represented by its point closest to the origin.
* **The ± signs are data, not unknowns.** Several equations contain a ± (which side of a line a point is on, a
  dimension measured across a circle or not). Owen treats them as **inputs of the system** rather than squaring, which
  would double the degree. The solver picks the solution by **keeping the logical relations** of the drawing (three
  points clockwise or not), and the user changes solution by changing those relations. This is the proposal's D1.
* **Why plain numerics behave badly.** By Bézout, 2P − 3 quadratic equations have up to 2^(2P−3) solutions; the paper's
  figure 1 shows a configuration with 2^(P−3) distinct real solutions (one "folds" along each dimension). Between two
  minima of the sum of squares lies a saddle point, so a Newton started from the drawing meets an exponential number
  of badly conditioned zones, and finds "the nearest solution", not necessarily the wanted one.
* **The theorem.** For generic dimensions, four statements are equivalent: constructible by ruler and compass;
  computable with the four operations and the square root; coordinates in an extension of degree 2^n of the
  dimension values; computed by the paper's algorithm (all radii dimensioned; a circle of free radius tangent to three
  elements is Apollonius's problem, also solvable by square roots). The paper also claims that a **triconnected** subgraph
  cannot be solved this way, with an argument from Galois theory (each square root is a reflection about an
  articulation pair) that the paper itself calls "not entirely rigorous", the detailed proof being left for later. The
  proof, for planar graphs of points and generic distances, is Owen and Power (2007). That is where a numerical layer
  starts. Ait-Aoudia et al. (2017, below) add a nuance: this holds for generic dimensions and distances; with angles,
  some triconnected figures can still be built by compass, thanks to an auxiliary point absent from the graph.
* **The algorithm.** Cut the graph (nodes = geometries, edges = constraints) into biconnected components at
  articulation nodes, then into components at **articulation pairs** (Hopcroft and Tarjan 1973), adding a "virtual"
  edge between the two nodes of the pair; repeat while possible; what remains are triangles (computed) or
  triconnected parts (not). The computation goes back up: triangles without a virtual edge first, their result gives
  the value of the virtual edges, then the pieces are placed by rigid motions.
* **In practice (1991)**: about 200 geometries and 400 equations in under a second on a Sun workstation, with roughly
  linear time over three orders of magnitude. Under-constrained: it changes "as few geometries as possible", with no
  guarantee of finding one ("ironic: when the solutions are finite in number we find them all, when they are infinite
  we cannot guarantee to find one"). The main difficulty in interactive use: figures **over-constrained but
  consistent**, which the draughtsman cannot tell from a well-constrained figure; the solver removes obviously redundant
  constraints beforehand.
* **Genericity has a price.** The theorem holds for dimensions with no algebraic relation between them. Special values
  (zeros, two equal dimensions) can make solvable a figure that generic theory calls non-constructible, or the
  reverse. Hence the value of an exact elimination step before decomposition.

### Kripac (1997), Farjana and Han (2018), Joan-Arinyo et al. (2004), Hoffmann and Chiang (2002), Moussaoui and Ait-Aoudia (2016)

* **Kripac (1997), ACIS's naming system.** A face is named by (step, rank within the step, surface type); an edge and
  a vertex by the faces around them, plus an "intersection code" when two edges have the same faces (two subtracted
  cylinders meet in two curves); that code comes from the relative position of the surfaces, **never from absolute
  coordinates**. A face graph keeps created, split, merged, deleted. The most useful point here: matching returns a
  **status** (identical, unique, split into several, lost), and **the operation that asks for it says what it
  accepts**: a dimension needs a unique element, a fillet accepts the pieces of a split edge. Its limits: split faces
  are matched by a similarity score (a heuristic), and it leaves open the dependence on the order of the history.
* **Farjana and Han (2018), the review.** No standard for persistent naming; every system separates a base name, a
  disambiguation and a matching (local or global). The useful distinction is Marcheix's: **invariant** entities
  (fully defined by the operation and its inputs) and **contingent** ones (born from meeting the existing model).
  Several systems disambiguate by sorting faces by their x, y, z coordinates, which Cascaval et al. show to be
  fragile. Bidarra refers to entities of the parametric definition rather than of the B-rep: the choice proposed here
  (sketch curves carry the names).
* **Joan-Arinyo et al. (2004).** A simpler formalisation of Owen's decomposition, by the **deficit**
  (2|V| − 3 − |E|), which is preserved from one cut to the next without computing triconnected components. They
  **prove** that the Fudos–Hoffmann reduction, their decomposition and Owen's solve exactly the same class of problems
  (tree-decomposable graphs), in O(n²); plans do not change when only dimensions change, and do not depend on the
  order. They differ only on the under-constrained case. Test example: the Peaucellier inversor, a mechanism.
* **Hoffmann and Chiang (2002), variable-radius circles.** An oriented circle (signed radius) becomes a point
  (x, y, r) in space, an oriented line a plane (cyclographic maps); tangency becomes incidence with a cone. The degree
  of the equations drops (a bound of 48 solutions brought down to 4), and orientations enumerate the solutions (eight
  basic orientations). DCM could solve algebraically only a variable-radius circle placed alone; they place it
  together with two clusters.
* **Moussaoui and Ait-Aoudia (2016), a graph generator.** With the two Henneberg operations (add a vertex joined to
  two others; or split an edge by a vertex joined to three), one gets every well-constrained graph, with two settings:
  the size of the largest subgraph to solve as a block and the degree of decomposability. They tell apart planners by
  pattern recognition (triangles: incomplete) and by maximum matching (complete, like Frontier by Hoffmann, Lomonosov
  and Sitharam).
* **For us.** (1) One constructive analysis suffices, since they have the same domain: the Fudos–Hoffmann reduction for
  the well- and over-constrained cases, the decomposition by deficit to say where a dimension is missing. (2) Kripac's
  status sharpens D3: each operation that reads a reference declares what it accepts (unique; or several pieces); a
  region extrusion accepts the union, a dimension needs the unique element. (3) Tangency circles are oriented
  (proposal §3.7). (4) Tests generate their graphs by Henneberg, reproducibly (`core/Jitter.ts`), and Peaucellier
  joins the corpus.

### Owen and Power (2007)

The proof of Owen's 1991 conjecture, in the planar case.

* **The theorem.** A triconnected planar Laman graph (points and distances, just enough to be rigid), with generic
  distances, has no solution **by radicals**: not only no square roots (the compass), but no formula with roots of
  any order. The smallest case is the "doublet" (six points, two linked triangles); a doublet with integer lengths
  gives a polynomial of degree 28 whose factors have full symmetric groups as Galois groups. They also show K3,3 is
  not solvable, and conjecture that planarity is not needed.
* **The practical consequence**, in their words: current algebraic methods (Owen, Bouma et al.) **already solve
  everything solvable by radicals** among generic planar graphs. A graph is solvable by compass if it has no
  triconnected rigid subgraph (theorem 3.4); the converse is equivalent to their conjecture.
* **Generic only.** Special values (equal lengths, a zero length, angles) can make a triconnected case constructible:
  that is Ait-Aoudia et al.'s example. They also note that a zero distance is not a coincidence over the complex
  numbers ((x1−x2)² + (y1−y2)² = 0 allows x1−x2 = ±i(y1−y2)).
* **For us.** (1) For points and generic distances in a planar graph, the numerical layer for triconnected parts is
  not a temporary limit, it is a theorem: no point looking for cleverer formulas there. Outside that scope (angles,
  special values, non-planar graphs) it is only a conjecture, and Ait-Aoudia's example shows there are exceptions. (2)
  A coincidence is a **merge** of points (elimination), never a zero distance, which avoids the trap they describe. (3)
  Later, for small frequent triconnected patterns (the doublet), the one-variable polynomial can be precomputed, as
  Bouma et al. do for their loci, and **all** its real roots found: the choice by signs is then kept even in that part,
  instead of the single point Newton converges to.

### Cascaval, Bodik and Schulz (PLDI 2023)

The text closest to this naming problem: safe references in a CAD program (2D and 2.5D, segments and arcs), with no
heuristic.

* **What breaks elsewhere.** Three failures of Onshape (entity matching): a **spurious** reference (it jumps to another
  element), a **lost** reference, and both at once. Their third example is ours: 2D curves that cross, chosen regions,
  then a lengthened curve; the regions change and the solid comes out wrong, silently.
* **Three required properties.** *Selectable*: every element of every configuration can be designated alone.
  *Smooth*: a designation does not jump when parameters vary without changing the topology (so "the highest face" is
  forbidden). *Distinguishable*: one can always write a query that separates two topologies, to forbid one.
* **Lineage.** Each operation sets links between its inputs and outputs: *subset* (a piece of a segment; an
  intersection point comes from two segments), *transformed*, and *derived* (the segment made by a chamfer comes from
  the chamfered corner). A reference is not a global name but a **query** on that lineage: `from(e)`, `fromAll(a, b)`
  (the point coming from a and b), `fromAny`, `derivedFrom`, `contains`, `and`, `or`, `not`. The length of a query
  does not depend on the length of the program, and inserting an operation does not break it.
* **Double intersections.** A line and an arc meet in two points: they are sorted by their parameter along the line.
  Two arcs: by the sign of the side of the line joining the centres. These orderings never jump as long as the curves
  meet. For **splines**, which meet in any number of points, the property fails: they then ask to assert that there
  is only one point. That is their main limit, and it is our general case (NURBS).
* **Assertions.** The program can assert the presence or absence of a given lineage element, and fail naming it: a
  whole class of topologies is forbidden without computing parameter ranges. Measured cost: under 20 % above the
  geometric computation, in JavaScript, on 23 models of up to 62 operations.
* **For us.** (1) Names such as `a[b,c]` and `region(a|b|c)` are lineage queries already written (`fromAll`). (2) The
  union of D3 is their `from` (all pieces coming from the region), and the named failure is their assertion. (3) The
  ordering of **multiple crossings** is missing (proposal §3.4). (4) A clicked name stays the default form, but a
  document must be able to write a query when the intent is finer ("the regions coming from `a`, except those of
  `d`"), and topology **assertions**. (5) No node that picks an element by its position ("the highest face"): that is
  the cause of the jumps they describe. This holds for the node catalogue too.

### Bouma, Fudos, Hoffmann, Cai and Paige (1995)

Purdue's bottom-up solver, inspired by Owen.

* **A neutral format.** The interface writes the sketch in a textual language ("Erep") that assumes nothing about the
  solver, to archive a sketch and reopen it with another solver. They note a deep limit: the problem can be archived
  neutrally, but not **the way to choose another solution**, because the order of the solution tree depends on the
  solver.
* **Four placement rules, no more.** Three points keep their orientation (and, if collinear, their order on the line);
  a point placed by two lines keeps its quadrant; two points and a line keep their side and the sign of the dot
  product; an arc tangent to two segments keeps its **tangency type**, takes the smaller of the two arcs, and its
  centre stays on the same side. They keep few rules on purpose: the rest is settled by dialogue.
* **Dialogue with the solver.** A step-by-step mode walks the sequence of constructions; at each level the placed
  elements are highlighted and a panel gives the number of possible positions; one chooses, and goes on. Moving from
  one solution to another costs the depth of the tree, not its size. They write that "most users become proficient in
  very little time", but with no study or measurement: an impression from 1995, not evidence. Moving an element with
  the mouse (DCM's method) often gave them an unexpected result.
* **Choosing the root by extra constraints is NP-complete**: requiring a simple polygon, or fixing the distance between
  three parallel lines, suffices.
* **Care with graph transformations.** A point A on line a and a point C on line c leave two families of solutions
  (the lines coincide, or the points coincide). Adding one of the two incidences excludes the other; adding both
  imposes a false assumption.
* **Beyond the compass.** Placing two clusters linked by three constraints between six elements is done by the
  **locus**: satisfy two constraints, the locus of the third element is a classical curve (conchoid, limaçon of
  Pascal, of degree 4), precomputed by Gröbner bases, and intersect it with a line or a circle.
* **Hierarchical sketches.** Their arc that rounds a corner flips side when the angles go below 45°: the solver does
  not know the arc is a **round**. They propose sketching in steps, like the features of a modeller: first a
  dimensioned quadrilateral, then a round of given radius. Relations between dimensions then become simple too.
* **For us.** (1) Signs are recorded as **geometric predicates on named entities** (side of a line, order of three
  points, tangency type), not as a solver order: they stay neutral, and Fudos and Hoffmann (1997) show these are the
  same triples whatever the order. That partly lifts their limit. (2) Their step-by-step mode is a **lead** for the
  editor, to be tried with users before it is kept (in the UX reviews planned with the node catalogue); other forms
  are possible (showing the two or three neighbouring variants at once, for example). (3) 2D rounds and chamfers
  become **nodes after the sketch** rather than arcs constrained inside it (D6). (4) An arc's tangency type is part of
  the recorded signs.

### Fudos and Hoffmann (1997)

The reference text of the bottom-up constructive method, with its proofs.

* **The domain.** With preprocessing, everything reduces to points and lines, linked by distances and angles (a
  circle of given radius becomes its centre; a tangency, a distance to the centre). A *cluster* is a rigid set of
  elements, which keeps three degrees of freedom. The analysis starts from one cluster per constraint and **merges
  three clusters that pairwise share a single element**. The sequence of merges is the sequence of constructions.
* **Signs and uniqueness.** Point–line distances and angles between oriented lines are **signed**, and the sign comes
  from the drawing. Two rules fix the rest: three points keep their cyclic order from the drawing; two points and a
  line keep the sign of the dot product. Clusters are placed without reflection. They **prove** that, for a
  well-constrained problem, every merge order queries the same triples, hence gives **congruent** solutions:
  persistence does not depend on the order of the analysis. They also cite a theorem of Hilbert (*Grundlagen der
  Geometrie*): for a figure constructible by ruler alone, if one solution is real, all are; it does not extend to
  compass constructions.
* **Algorithm.** A bipartite cluster–element graph; a merge is a 6-cycle that is rewritten; O(n²) at worst, and the
  construction in O(e log e) by always moving the smaller clusters. A **4-cycle** (two clusters sharing two elements)
  flags an over-constrained part, which the algorithm **returns** for display. To accept consistent
  over-constraint, one merges the two clusters and **checks at construction** that the two shared elements are at the
  same distance in both: exactly "redundant or in conflict", but congruence is then no longer proven.
* **Under-constrained: a global analysis is needed.** Adding constraints locally to trigger a merge can make the
  problem unsolvable (their figure 12). They therefore add a top-down decomposition (Hopcroft–Tarjan components, like
  Owen) that finds **which constraints are missing and where** ("between p5 and p7, or between p5 and p4"), with the
  values taken from the drawing. The decomposition has a unique normal form, but the choice of added constraints
  changes the solution, and they draw it **at random**.
* **Extensions.** A merge of five clusters (8-cycle, Bouma et al.). And **angle classes**: if the angles between l1
  and l2 and between l2 and l3 are known, the one between l1 and l3 is too; equivalence classes of lines, kept up to
  date during the merges, unlock figures the basic method cannot solve.
* **Finding a real solution is NP-hard**, even for a well-constrained problem of points and lines with dimensions in
  {0, 1, 2} (reduction from 1-in-3 SAT). So "finding the real branch" cannot be promised in general. That justifies
  recorded signs and a named failure.
* **For us.** (1) Angle classes go next to the exact elimination, with point merges (the research notes first said they
  go "into the exact elimination"; after the cold review the proposal keeps them as equations grouped in classes, not
  eliminated variables: see the proposal §3.3). (2) The congruence theorem gives the constructive layer its
  persistence for free, provided their two sign rules are kept. (3) For an under-constrained sketch, the top-down
  decomposition serves the **diagnosis**: it says where to add a dimension, and the editor proposes it. The kernel
  adds no constraint silently, and when a choice must be fixed, the rule is deterministic (never a random draw), and
  the choice is written in the report.

### Fudos and Stamati (CAD'24)

A short position paper on the state of the constructive approach and what learning can bring it.

* **Tables of degrees of freedom** for objects (point 2/3, line 2/4, free-radius circle 3/6, ellipse 5/7…) and
  constraints (point on point 2/3, point on line 1/2, line on plane 2…), in 2D and 3D. They will serve the report's
  structural count.
* **Laman counting is not enough** once an object has 3 degrees of freedom (a free-radius circle): their figure 4 is
  a Laman graph that is not rigid (two bodies sharing a circle). In 3D, the "double banana" (two bodies sharing two
  points) passes the count and turns about the axis of the two points; Lee-St.John and Sidman's characterisation does
  not see these cases, because of point coincidences between bodies. They propose a **conjecture**: a problem is not
  well constrained if the reduction yields two rigid bodies sharing geometries totalling the degrees of a rigid body
  (3 in 2D, 6 in 3D). For us: counting stays a hint, **the rank decides**.
* **Choosing the root.** A sequence of m constructions with k solutions each gives O(k^m) solutions. Their figure 7
  shows the wanted solution is, most often, **the closed convex polygon that does not cross itself**; a
  self-crossing solution gives a non-manifold solid when extruded (figure 8). They train a small network (40
  construction sequences) to keep convexity and the absence of self-intersection. It is preliminary.
* **For us**: recorded signs (D1) stay the rule, deterministic; the check "the profile does not cross itself"
  (proposal §3.3, step 5) catches the case of their figure 7(d); a learned root suggestion might one day come to the
  editor, as a suggestion, never into the kernel.

### Ait-Aoudia, Moussaoui, Abid and Michelucci (2017)

A short text that corrects a frequent confusion.

* **Decomposable is not constructible.** Owen (1991) and Lee et al. (2003) claim that what their solver does not
  decompose cannot be built by ruler and compass. Counter-example: a quadrilateral ABCD given by its four sides and the
  angle between two opposite sides AD and BC. Its graph is triconnected, but the figure can be built: draw an auxiliary
  point E such that AE is parallel to CB and of the same length; C is then at the intersection of two circles, then B
  too. With E, the graph becomes decomposable. The Cramer–Castillon problem (an inscribed triangle whose sides pass
  through three points) and Malfatti's (three circles in the corners of a triangle, pairwise tangent) are in the same
  case.
* **Two kinds of failure.** A *partially reducible* graph contains clusters, but they cannot be recombined with the
  basic rules. An *irreducible* graph has no decomposition. Moussaoui and Ait-Aoudia (2016) have a generator of
  irreducible Laman graphs of 6 to 100 vertices.
* **Laman counting extended to lines and circles** (entities with 2 or 3 degrees of freedom) is an empirical rule, not
  a theorem: the triangle given by its three angles passes the count and stays under-constrained.
* **Their conclusion**: an algorithm is needed that **explains** why decomposition failed, then falls back to
  numerics. Constructibility tests exist (Gao and Chou 1998; Schreck and Mathis 2016).
* **For us**: the report never says "not constructible" when decomposition fails; it says "solved numerically" and
  names the triconnected or irreducible part. Rules with an auxiliary point (translating a side for an angle between
  opposite sides, for example) can enrich the constructive layer later, each with its reference. The generator's
  irreducible graphs make a good test corpus for the numerical part and the diagnosis.

### Michelucci and Foufou (2006)

The text that founds the "witness configuration".

* **What graphs do not see.** A graph analysis finds only **structural** dependencies (too many equations on too few
  unknowns). It misses those that come from a **theorem**: the three angles of a triangle, and every figure containing
  the hypothesis of a Pappus or Desargues theorem together with its conclusion. And there is no hope of a general
  combinatorial characterisation: they show that every algebraic system can be encoded as point–line incidences of
  the plane (universality theorem, after von Staudt).
* **The probabilistic method (rigidity).** Compute the rank of the Jacobian at a **generic** (random) point. They do it
  **in a finite field** Z/pZ with p ≈ 10⁹, by Gaussian elimination: the rank is then **exact, with no tolerance at
  all**. The only possible error is a false positive (a dependency "by accident"), with probability under 1 in 10⁹,
  made as small as wanted by repeating at another point. A real dependency is never missed.
* **The witness.** A generic point ignores theorems; a **witness** is a figure that respects all the incidences,
  parallelisms, perpendicularities and midpoints of the true solution, but not its lengths or angles. **The sketch
  drawn by the user is almost always a witness.** Otherwise one is obtained by treating dimensions as unknowns: the
  system becomes very under-constrained and almost always trivial. At the witness, the rank sees the dependencies
  due to theorems.
* **Structure or values?** If the witness shows the structure is rigid but the solver fails, the fault lies in the
  **values** (a violated triangle inequality, or the tetrahedron inequality through Cayley–Menger); writing all these
  inequalities in advance is an open problem. For us, a valuable distinction in the report: "the structure is good,
  these dimensions are impossible" is not "a constraint is missing".
* **Decomposing by rank.** Two points are "relatively fixed" if the gradient of their distance lies in the span of the
  Jacobian. Starting from an "anchor" (two relatively fixed points in 2D), one adds every point fixed relative to it:
  this gives the **maximal rigid subsystem**, in polynomial time, without a graph.
* **Limits** (Zou and Feng 2019): the result depends on how the equations are written, and greedy searches depend on
  the seed. A witness with non-rational coordinates forces a return to floating point (SVD and a threshold).

### Foufou and Michelucci (2012)

The sequel to the 2006 text: how to "interrogate" the witness.

* **Free infinitesimal motions.** The kernel of the Jacobian at the witness gives every motion that respects the
  constraints to first order. A basis of the **displacements** is known in advance (two translations and a rotation in
  2D, six in 3D): it depends only on the variables (a point moves under a translation, a vector or a line's normal
  does not). Every motion of the kernel that is not a displacement is a **flexion**: a degree of freedom of shape. So
  "the sketch can slide or turn on its plane" is cleanly separated from "the sketch can deform".
* **The questions put to the witness**, all by rank computations in polynomial time:
  * does a constraint depend on the frame ("fixed", "horizontal")? Yes if its gradient is not orthogonal to the
    displacements;
  * are the constraints dependent? The **minimal dependent group** is found by removing constraints one at a time as
    long as the rest stays dependent; it is unique when the rank equals the count minus one (matroid theory);
  * is a part **rigid**? Yes if its free motions are only displacements;
  * are two elements **fixed relative to each other**? Yes if their union is rigid;
  * how many degrees of displacement does a part have? A line has 2, two parallel planes 4, two secant planes 5, three
    collinear points in 3D 5: graph counts go wrong here, the witness does not.
* **It sees everything.** They prove that the witness detects every dependency, including those that come from known
  or unknown theorems (the conclusion lies in the ideal or the radical of the hypotheses). Their example: a point C on
  the circle of diameter AB, plus "AC perpendicular to BC"; a graph says "well constrained", the rank at the witness
  says "one constraint too many" (Thales).
* **The witness must be typical.** Its degeneracies (two coincident points, three collinear, four concyclic) must come
  from the constraints, not from chance. This is tested: if the gradient of the degeneracy polynomial (for example the
  collinearity determinant) is not in the span of the constraint gradients, the alignment is **surely accidental**;
  otherwise it is probably due to the constraints. In practice coincident points and collinear triples are tested,
  not conics (too costly, useless). To make an atypical witness typical, push it along a flexion then correct it by
  Newton, which loses rationality.
* **Rational witnesses.** To keep an exact rank, take squared distances and cosines as variables, which avoids square
  roots. Many CAD figures have a rational witness. The regular pentagon does not, nor do the regular icosahedron and
  dodecahedron.
* **Transversality is the right criterion.** A full-rank Jacobian at the witness guarantees that Newton converges near
  the solution, that the solution varies continuously with the dimensions (Hoffmann and Joan-Arinyo's *stability*),
  and that an absence of solution comes from the values. The result does not depend on how the equations are written
  (distance or squared distance, angle or cosine): their answer to Zou and Feng's criticism.
* **Decomposing without a graph.** An **anchor** is a minimal rigid part that has all its degrees of displacement (two
  points at a fixed distance in 2D, a line and a point off it, three points in 3D). From each anchor, the **maximal
  rigid part** containing it is grown greedily. There is a polynomial number of anchors, hence of maximal rigid
  parts. A rigid sketch is decomposed by removing each constraint in turn. Any planner (for example the C-trees of
  Gao and Zhang 2003) can then order the solve.
* **Limits they acknowledge.** A deficient rank does not say whether the solution is isolated or on a curve. There
  are very artificial cases where the true solution and the witness are of different types (Jermann). How to produce a
  typical witness for sure remains an open question.

### Gaide, Marcheix et al. (WSCG 2024)

Persistent naming in Jerboa, a modeller where every operation is a graph-transformation rule on generalised maps
(G-maps).

* **The name is the history.** The persistent name of a dart is the list of pairs (operation number, rule node) that
  created then filtered it: `[1n5 ; 2n6 ; 3n0]`. Since each node of a rule creates or keeps at most one dart per
  filtered dart, the name is unique. Nothing is numbered by hand.
* **Events are deduced from the rule.** Reading the rule (which arcs are relabelled, which nodes are created) tells,
  with no extra code, whether a face, an edge or a vertex is **created**, **deleted**, **split**, **merged** or
  **modified**. For each referenced entity a directed acyclic graph of its history is built with two kinds of arrows:
  the **trace** (the same entity, of the same dimension, evolving: a face split in four) and the **origin** (the entity
  that generated it, sometimes of another dimension: an extrusion's side face has a profile edge as origin).
* **Only what is referenced is tracked**, and what it comes from, not the whole topology.
* **Editing the sequence of operations**, not only the parameters: add, delete, move an operation. On reevaluation the
  history is replayed top-down; a reference may then designate **one, several or no** entity. Their default: apply
  the operation to every entity found (colour both pieces of a split face), and show all candidates so the user can
  choose another strategy for the context.
* **For us.** Names by curves (`a[b,c]`, `region(a|b|c)`, side faces named by their curve piece) are exactly names
  **by origin**: they depend neither on dimensions nor on the order of operations, which settles most cases with no
  history. Their contribution is the **trace**: when a region is split or merged, keeping the event ("`region(a|b|c)`
  split by `d` into two") lets the reference be resolved, and explained, instead of guessed. Their default strategy,
  "apply to every entity found", matches the union of D3 for a split region.

### What a solver must guarantee (Hoffmann and Joan-Arinyo 2005, §3)

Their list serves as a specification: *correctness* (always terminates, and a solution found satisfies everything);
*completeness* (impossible in practice), hence *competence* (solves everything in a domain one can describe, and says
"unsolvable" for the rest of the domain); *persistence* (same constraints, same solution); *stability* (small
variation of dimensions, nearby solution); *robustness* to floating point; *intentionality* (the solution the user
wants); *geometric meaning* (the solution can be written as a sequence of constructions). They note that full
persistence and stability are hard to get. Two more facts from this text: Owen's and Fudos's methods solve **exactly
the same set of problems** (Joan-Arinyo et al. 2004), in O(n²); and the constructive approach alone cannot handle
unknown dimensions or equations between dimensions ("y = x · v"): it must be coupled with an analysis of equation
systems (Hoffmann and Joan-Arinyo 1997; Joan-Arinyo and Soto-Riera, a rewriting system). That concerns us directly,
since our dimensions are expressions of the parameters.

**What the long version adds.**

* *Analyse once, construct often.* The SolBCN solver (Joan-Arinyo, Soto et al.) has three stages: a symbolic
  **analyser** that says whether the problem is solvable and produces a sequence of constructions without looking at
  the values; a **selector** that chooses the root; a **constructor**, a small virtual machine that replays the
  sequence with the current values. When only dimensions change, the analysis, which is the costly part, is skipped.
  That is what configurator sliders need, and the speed rigging asks for (#313).
* *Solvable in principle does not mean solvable.* A triangle with sides 1, 1 and 3 decomposes very well and has no
  solution. Value inconsistencies are discovered during construction: our distinction "good structure, impossible
  values", and the constructor must name the step that fails.
* *Choice of root.* Keeping the drawn orientation is the right default, and the choice does not depend on the order
  of decomposition. But it can stop being a good guide when dimensions vary. The authors set aside automatic methods:
  requiring a polygon that does not cross itself makes the problem NP-hard (Fudos's thesis). They find DCM's method
  confusing (drag a point, re-solve, and several orientations flip at once). What they recommend, **on demand only**:
  show each construction step with its alternatives, and let the user choose the branch (Bouma et al.'s tree,
  explored visually).
* *Variable-radius circles* (weight 3 in the graph, for example for "two equal lengths" built geometrically). The
  equations simplify with **oriented circles** (cyclographic or Laguerre maps: Hoffmann and Chiang 2002, parts I and
  II; Chiang and Joan-Arinyo), because orientation separates the solutions and factors the system. Commercial solvers
  generally handle them numerically, when they handle them.
* *3D has no small core.* In 2D a few subgraph patterns suffice; in 3D, placing a line at a given distance from four
  points amounts to the common tangents of four spheres (12 solutions, Hoffmann and Yuan); the octahedron of six
  points or planes has up to 16 solutions (Hoffmann and Vermeer; Cayley–Menger determinant in Michelucci); there are
  17 configurations of five elements with lines and over 680 with six (Gao, Hoffmann and Yang 2002). The **locus
  method** (drop a dimension, trace its value along the family of solutions, intersect with the wanted value) gives
  all solutions and starting points for Newton.

### Structural and geometric states differ

Laman (1970) characterises rigidity in 2D for points and distances; in 3D there is no complete characterisation
(counter-example: the "double banana"). A structurally well-constrained system can be geometrically over-constrained
(the three angles of a triangle). Hence the rule: **counting is not enough, the rank is needed** (already the
conclusion of [joints.md](joints.md) for mobility).

### Choosing the solution ("root identification")

A problem of n points has up to 2^(n−2) solutions; deciding whether a real solution exists is NP-complete (Fudos,
Hoffmann, Joan-Arinyo). Commercial solvers keep the orientation of triples as drawn (Bouma et al. 1995), which is
invariant under the chosen decomposition (Fudos and Hoffmann). Bettig and Shah propose "solution selectors" as
inequalities (in front/behind, same orientation, concave/convex); Kale et al. (2008) backtrack when a selector fails.
Hoffmann (2005) shows the typical failure: changing angles from 45° and 68° to 20° forces an arc's centre out of the
profile, and the solver can no longer keep "the same drawing".

### Completing an under-constrained sketch

Add 2|V| − |E| − 3 edges chosen on the under-constrained leaves of a decomposition (Joan-Arinyo et al. 2003; Fudos et
al.). The literature prefers adding constraints to removing entities.

### What really breaks in products

Nerenst et al. (2023), on CATIA and SolidWorks, 128 regenerations per level of variation. Three failures:
**overlap** (the profile crosses itself, no longer a single region), **impossible or flipped geometry** ("flip"), and
**lost intent** (it regenerates but is no longer the wanted shape, and the software does not say so). Their three
principles (length dimensions rather than angles, dimensions chained along the axes, explicit positive clearances and
areas) raise robustness at ±30 % from 16.9 % to 62.9 %. The lesson: **detect and report** overlap and flips, instead
of letting the user find them.

### Recent literature (2020 to 2025)

* **Learning.** SketchGraphs (Seff et al. 2020): 15 million Onshape sketches with their constraint graphs. Vitruvion
  (Seff et al., ICLR 2022): a model that proposes constraints. Casey et al. (ICCV 2025): rewarding the model with the
  **solver's verdict** (fully constrained, not over-constrained, stable) raises the share of fully constrained sketches
  from 8.9 % to 93 %. Two useful facts: **only 8.27 % of the sketches in the filtered (Onshape) set are fully
  constrained** (people do not constrain everything), and the solver's report is enough of a signal for a machine to
  learn to constrain well. For us: constraint suggestions, and an agent (#287) that proposes constraints our solver
  judges.
* **Recent open solvers.** `@salusoft89/planegcs` (PlaneGCS in WebAssembly, with redundancies and conflicts, no exposed
  degrees of freedom, incomplete B-splines). `ezpz` (Zoo, Rust, 2025): Gauss–Newton, separate analysis of degrees of
  freedom, mandatory initial guess. Nothing new in method: all are damped Newton plus rank.
* **Rigidity of CAD constraints in 3D.** Lee-St.John and Sidman (2013) characterise the generic rigidity of "CAD bodies
  and constraints" (coincidences, angles, distances between points, lines and planes of rigid bodies) by spanning
  trees; point–point coincidences stay open. It is the theory of "mates", useful to say structurally why an assembly
  is over-defined.
* **Regions and vector graphics.** Vector graphics complexes (Dalstein et al. 2014): vertices, edges, faces defined by
  cycles of half-edges, invertible operators (glue, unglue, cut, uncut), shared edges instead of duplicated SVG paths.
  Generalised winding numbers on rational curves (Spainhour et al. 2024): robust inside/outside even with holes or
  overlaps in the contour, exact far from the curve, by subdivision near it, with SVG's "even-odd" and "nonzero"
  rules.
* **Exchange.** ISO 10303-108 (2005, confirmed in 2025) carries parameters, geometric constraints (parallelism,
  tangency…) and **2D sketches**, including partially constrained ones, so the receiving system can modify them. It is
  for sketches what STEP AP242 kinematics is for joints.
* **Naming.** Kripac (1997) and Capoyleas, Chen, Hoffmann (1996) are already this repository's references
  (`docs/model.md`). The algorithm FreeCAD 1.0 adopted names what has no history by its lower elements: a face by its
  edges. Marcheix and Pierra (2002) and Farjana and Han (2018) are the reviews of the problem.

### The Handbook (Sitharam, St. John, Sidman 2018)

The reference synthesis (chapters read as listed in section 1). It confirms the layered architecture and brings seven
precise points.

* **The decomposition plan does not depend on the dimensions** (chapter 7, the "DR-plan"). When a dimension changes,
  only the ancestors of the leaf that carries it are recomputed, provided each solved cluster is kept in its own
  frame. That is the exact form of "analyse once, construct often", and it holds for the numerical part too: a
  triconnected part the dimension does not touch is not solved again. Prabhu and Sitharam give an optimal plan (the
  smallest system to solve as a block) in O(n³) for points and distances in 2D (the "pseudo-sequential" plan, of
  linear size). They also give a rule for assembling clusters: when two rigid bodies share elements, some incidences
  are redundant, and giving them all to Newton makes it unstable. Only an independent set is kept, chosen by a greedy
  algorithm (the matroid of "seams").
* **A constraint too many has a unique minimal circuit with respect to the others.** If a set of constraints is
  independent and one is added that makes it dependent, the minimal group involved is unique (the fundamental circuit,
  in matroid terms). It therefore depends on the starting set: for a document loaded at once, that set is chosen
  deterministically (in document order), and the report gives each constraint too many its fundamental circuit.
* **Completing an under-constrained sketch** (chapter 6). "Free completion" reads the under-constrained leaves of the
  triangle decomposition: each is a pair of elements with no constraint between them, and these pairs are exactly the
  missing dimensions (2n − m − 3 for n points and m distances). "Conditional completion" takes them from a list of
  candidates, for example dimensions readable on the drawing. This underlies D5.
* **Choosing the solution** (chapter 6). Hoffmann and Joan-Arinyo classify five approaches: moving an element, adding
  constraints (NP-complete in general), orientation heuristics from the drawing, dialogue with the solver, construction
  in steps. They show the limits of SolBCN's selector: the list of signs grows exponentially, and the effect of a sign
  is hard to predict. They prefer navigating the construction tree (Sitharam's "Equation and Solution Manager"): change
  the choice of one step and rebuild only what depends on it, at a cost proportional to the depth. Their example 27 is
  exactly D6: an arc drawn in a quadrilateral flips to the wrong side when the angles change; added as a round after
  the quadrilateral, it keeps its role.
* **A combinatorial count for points and lines** (chapter 22, Jackson and Owen), exact for generic values. Laman's
  count (2n − 3) is wrong as soon as there are lines: three lines linked by three angles are dependent (the sum is
  180°). Jackson and Owen characterise the generic rigidity of sketches of points and lines, with point–point and
  point–line distances and line–line angles, and give a polynomial algorithm (a two-coloured "pebble game"). Circles
  and curves are not covered, and the rank of such a sketch is not invariant under affine maps. The witness therefore
  stays the general tool; the count serves as a quick check and a second opinion in tests.
* **Assemblies** (chapter 23, St. John). The "CAD bodies and constraints" model (coincidence, angle, distance between
  points, lines and planes of rigid bodies) splits each constraint into "angular" rows, which block only a rotation,
  and "blind" rows, which block a rotation or a translation. Generic independence is a [1,2] count in 2D and [3,3] in
  3D, checked by a pebble game in O(mn²) that returns the rigid components and the circuit of a refused constraint. Two
  limits are written down: point–point coincidences in 3D (the "double banana") and blocks "rigid by context" (rigid
  in the whole, flexible alone), with no known algorithm. An open question of St. John's concerns us: proposing an
  equivalent, simpler set of constraints that says the intent better (a part tied to the base rather than to its
  neighbour).
* **One-degree-of-freedom mechanisms** (chapter 10, and the Assur decomposition of chapter 7). Take a
  tree-decomposable planar mechanism missing one constraint (four-bar linkage, slider-crank). Read along the length of
  a driving pair, the space of its positions is a sequence of disjoint closed intervals. The ends are the extreme
  positions (two bars aligned), and the orientation of a construction step can change **only at those ends**. Note:
  this result is stated for a Cayley parameter, that is the distance between two points **not joined** by a bar, not
  for the angle of a crank. The real motion passes through those ends and changes orientation there: normal for a
  mechanism (dead centre, toggle). A motion can be followed from one position to another in time linear in the number
  of ends crossed, and the connected components listed. The Assur decomposition says, for a driving bar, which parts
  move and in what order. For us: in motion, the curve of positions is followed continuously through the ends, and it
  is logged; only editing a dimension keeps the signs frozen.
