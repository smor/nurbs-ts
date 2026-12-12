# Constrained sketches, named regions and SVG: a proposal

The proposal for #197, built on the research in [sketches.md](sketches.md). Nothing here is implemented yet. It was
written on 2026-12-12, checked the same day by a fresh reviewer and corrected (section 10), and then the owner took
the decisions of section 1. It is the English version of the plan kept in the project files
(`plans/sketches/sketches-plan.md`), written for #318.

**How to read what is decided.** Section 1 lists the owner's decisions, with their date and where they are recorded.
Everything else is the proposal: the technical choices in it (where crossings live, oriented circles, the order of
the solver's steps, names of modules and tolerances) are recommendations that the owner did not decide one by one,
and they can be reopened in the issue that builds them. Section 6 lists what the plan does not settle yet.

## 1. The owner's decisions, 2026-12-12

Recorded on #197 ([comment of 2026-12-12](https://github.com/smor/nurbs-ts/issues/197#issuecomment-7651245712)).
The owner accepted the recommendations after reading them, with notes of the owner's own on D5, D8 and D10.

| | question | decision |
|---|---|---|
| D1 | A typed dimension has two solutions (a mirror): which one? | The sketch keeps the side it was drawn on (recorded orientation signs). If that side becomes impossible, it fails with a named error; it never jumps to the other solution silently. Switching is done on purpose, by choosing a construction step. |
| D2 | A mechanism driven through a dead centre or a toggle? | It continues, following its configuration curve, and each passage is logged with the branch taken (#331). |
| D3 | A referenced region changes topology? | Cut by a new curve: the reference resolves to the union of its pieces. Vanished or merged: it fails, naming the candidates. The operation that reads a reference declares what it accepts (Kripac 1997). |
| D4 | Extrusion side faces named by curves rather than numbered? | Yes: `boss.sk.a`, later `boss.sk.a[b,c]`, instead of `outer.k`, now, in #229 before the format freeze, with a conversion script for 507 (#323). |
| D5 | Partial sketches? | Accepted, with their degrees of freedom and missing dimensions shown ("it happens all the time in Fusion for work in progress"). A document can require "fully constrained", and 507's models do. |
| D6 | Rounds and chamfers: in the sketch or after? | A node after the sketch, on named corners `corner(a\|b)`, producing `round(a\|b)`; a radius too large is a named error. An arc drawn in the sketch stays allowed, with the corner kept as an auxiliary point carrying its constraints. |
| D7 | Words | The word table of section 3.10 (sketch / esquisse, auxiliary / auxiliaire, driving and measured dimensions): English ids, French labels. |
| D8 | What goes into milestone 2? | #318 to #324: sketches written in code, a page to see them, the sketch node with faces named by curves. The rest goes to the new "Sketches" milestone. |
| D9 | Solver and report first, or the constructive layer first? | The numerical solver and its report first; the constructive layer (#326) after, never blocking. |
| D10 | A standalone sketch editor? | The order is code first, then a standalone editor to draw by hand (#332), then the node editor three ways (#334): import a sketch, build it with nodes, open the standalone editor embedded. |
| D11 | Project edges of other nodes into the sketch from the start (#225)? | After milestone 2. |
| D12 | PlaneGCS (LGPL) in the product? | No: used only as a test oracle (a dev dependency), never shipped; nurbs-ts has its own solver. |

Also decided on 2026-12-12 (same comment): sketches are built as dedicated monorepo packages first, and integrated
into the kernel later (#319). This was the owner's own proposal; section 4 is how the plan carries it out.

### 1.1 The options the decisions were taken on

What the owner read before answering, kept as the record of each choice: the options, the reasons, and the
recommendation, which the owner accepted (with the notes on D5, D8 and D10 recorded above). These are behaviour choices, the ones a user sees.

* **D1. Typed dimension, two solutions.** (a) Orientation signs recorded in the document: deterministic, readable, and
  a flip becomes a named error; switching solution is done on demand, by choosing a construction step in the editor.
  **Recommended.** (b) The solution nearest to the previous one, as FreeCAD does: it depends on the history of solves.
* **D2. A mechanism moving through a dead centre.** (a) It continues smoothly, like the real mechanism, and the passage
  is logged in the report. **Recommended**, needed for 507's motions. (b) It stops and asks which branch to follow.
* **D3. A referenced region changes topology.** (a) Cut: take the union of its pieces; vanished or merged: an error
  naming the candidates. The operation that reads the reference declares what it accepts (Kripac 1997): an extrusion
  accepts the union, a dimension requires a unique element. **Recommended.** (b) Always an error.
* **D4. Extrusion faces named by curves** (`boss.sk.a`, then `boss.sk.a[b,c]` with regions) instead of `outer.k`,
  which is renumbered as soon as a segment is inserted. A format change, allowed while the format is a draft, with a
  conversion script for 507. **Recommended now**, in #229, before the freeze.
* **D5. Partial sketches.** (a) Accepted, with their free degrees shown and the pairs of elements that lack a dimension
  (only 8 % of real sketches are fully constrained, sketches.md, "Recent literature"); a document can require "fully
  constrained". (b) Always refused. **(a) recommended**, and for 507's models (printing, configurator) **"fully
  constrained" required**, so that a changed dimension never deforms a part through a forgotten degree of freedom.
* **D6. Rounds and chamfers of a profile.** (a) A "round the corners" node after the sketch, on its named corners
  `corner(a|b)`, with a radius. The sketch keeps the sharp corner and all its constraints; the arc is called
  `round(a|b)`; a radius too large is a named error, never silently reduced. Bouma et al. (1995) recommend this, and
  Hoffmann and Joan-Arinyo give the example (Handbook 2018, example 27). **Recommended**, without forbidding (b) a
  tangent arc drawn in the sketch, for shapes where the arc is not a round; then the editor keeps the corner as an
  auxiliary point lying on the two extended curves, with its constraints carried over onto it (SolidWorks's "virtual
  sharp", FreeCAD's fillet that keeps the point). The detail is in section 8.
* **D7. The words of table 3.10.** To confirm or correct, in particular "auxiliary" (rather than "construction", which
  already has a meaning here) and "driving / measured dimension".
* **D8. The scope of milestone 2.** (a) Phases 0 to 4: the core, the sketch written in code with its page, the node in
  the graph with named faces; the rest in a new "Sketches" milestone. **Recommended**: the minimum that passes
  milestone 2's criterion, and step 1 of the owner's order. (b) Add the standalone editor (phase 9) to milestone 2:
  longer.
* **D9. The order.** (a) First the numerical solver with its report (phases 2 to 4), then the constructive layer.
  **Recommended**: a usable sketch sooner, and the constructive layer never blocks. (b) The constructive layer first:
  more exact from the start, but later.
* **D10. A standalone sketch editor** (drawing by hand outside the node editor, with regions, offsets and SVG). (a)
  Yes, as step 2, before integration into the node editor, which will reuse it. **Recommended**: the owner's order of
  2026-12-12. (b) Directly in the node editor.
* **D11. External references** (projecting an edge or a face of another node into the sketch, #225). (a) After
  milestone 2. **Recommended.** (b) From sketch v0.
* **D12. An LGPL dependency.** PlaneGCS is LGPL; nurbs-ts is MIT. (a) Our own solver, PlaneGCS only as an oracle in the
  tests (a dev dependency, never shipped). **Recommended.** (b) PlaneGCS at runtime.

## 2. In short

* **A sketch is a graph node placed on a plane.** One draws in 2D in the plane, a solver places the geometry, and the
  node outputs exact curves, named regions and a report. The rest of the graph sees only exact curves. This is the
  project's principle "build everything flat on a plane, then move the plane", and it is also what SolveSpace does
  (its workplanes): a sketch's entities have two coordinates (u, v) in their plane.
* **The feeling of a "solved" shape comes from the diagnosis, not the solver.** What reassures in FreeCAD and Fusion is
  the report: remaining degrees of freedom, redundant constraints, conflicting constraints. It is computed from the
  rank of the Jacobian. The proposal computes it **at the solved point** (as SolveSpace does), not at the starting
  point (as FreeCAD does), and returns the groups of constraints involved as they are, without the "popularity"
  heuristic that picks for the user which one to blame.
* **Exact where possible, and saying so when not.** Three layers: (1) coincidences, horizontals, verticals, equal radii
  and fixed values are **eliminated exactly** (merged variables, no equation); (2) groups that ruler and compass can
  solve are **built in closed form** (Fudos and Hoffmann 1997), computed in floating point, the choice of solution
  coming from orientation signs recorded in the document; (3) the rest is solved numerically, to a named tolerance.
  The report says for each constraint how it holds: "by elimination", "by construction" or "residual 3e-13 mm". Part
  will stay numerical: for points and generic distances in a planar graph, a triconnected part cannot be solved by
  radicals (Owen and Power 2007). Layer (2) is a bonus: (1) and (3) with the report are enough to ship (D9).
* **Named regions, like faces.** Non-auxiliary curves form a plane arrangement (a "2D manifold"). Each curve piece is
  named by its curve and its neighbours, each region by the pieces that bound it: `region(a|b|c)`, in the style of
  `round(a|b)` and `corner(a|b|c)`. One extrudes the wanted region by its name. The name survives dimension changes as
  long as the curves cross the same way; when that changes, the reference resolves through the event log or fails
  saying so, never by position (D3).
* **One construction, two doors.** "Circle tangent to two curves" is one function (all solutions, named failure, like
  `Built<T>` in the node catalogue audit). The node variant calls it directly; the sketch calls it when its constraints
  form that pattern.
* **SVG both ways, lossless where possible.** Reading: #306 (already planned). Writing: new. Circular and elliptic arcs
  are written as `A` commands, Béziers as `Q` and `C`, at floating-point precision (17 significant digits); a
  hyperbola and the rest are split into Béziers and approximated to a stated tolerance.
* **One solving core for sketches, joints and rigging.** The joints proposal (#152,
  [joints-proposal.md](joints-proposal.md), §5) already describes residuals, damped Newton, rank by SVD and a named
  report. The proposal is one package, `constraints` (section 4), whose clients are the sketch, joints (#152) and
  rigging's inverse kinematics (#313).

## 3. The proposal

### 3.1 The sketch is a node on a plane

* **Inputs**: a `plane` (World XY by default, #224), the parameters (wired numbers or expressions, as elsewhere), and
  later references to named curves or faces of other nodes (#225), projected into the plane (after milestone 2, D11).
* **Content**: entities (point, segment, circle, arc, ellipse and elliptic arc, spline by control points), each with a
  **stable id**, chosen or generated (`a`, `b`, `top-edge`), never an index; an "auxiliary" flag (construction
  geometry); constraints; dimensions, values or expressions of the parameters.
* **Recorded positions**: the document keeps the positions of the last solution **saved** by the editor (the one seen
  when saving). They serve as the starting point and are part of the document, like the signs and the event log
  (3.4). A configurator never rewrites them. The result therefore depends only on the document and the parameters,
  never on the previous solve. A limit to state: for a large change of a dimension, the numerical part starts from
  distant positions and can land on another branch; the flip check (point 5 of 3.3) sees this in the numerical parts
  too, and reports it.
* **Outputs**: each curve (`{sketch}.{id}`), each region, the points, the profiles to extrude, revolve or sweep, and a
  **report**.

### 3.2 The unknowns

A point has (u, v). A segment references two points. A circle has a centre point and a radius. **An arc has a centre
and two end points, plus an equation "same distance to the centre"** (as in SolveSpace): a coincidence between an
arc's end and a segment's end is then a plain merge of points, with no equation. A spline has its control points as
sketch points; its weights and knots are fixed unless dimensioned.

### 3.3 Solving, in four steps (plus checks)

1. **Exact elimination.** Coincidence: merge two points (union-find). Horizontal, vertical: merge one coordinate. Equal
   radii of two circles: merge the two radius variables. Fixed: a known variable. (Equal radii with an arc, which has
   no radius variable, and equal lengths of segments stay equations.) No equation, no tolerance.
   The elimination keeps **its own register**: a cycle of merges that closes, horizontal and vertical on the same
   segment (zero length), two fixed values on the same variable are redundancies or conflicts, reported by the names
   of the constraints in the same report as the Jacobian's (these constraints have no row there).
   Parallel, perpendicular and dimensioned angle are **not eliminated**: with points as unknowns, they are equations.
   They are grouped into **angle classes** (Fudos and Hoffmann 1997), in which the angle between two lines of the same
   class is known exactly; the classes serve the decomposition (step 2) and the diagnosis. What remains is split into
   independent components.
2. **Closed-form construction** (after the first delivery, D9; #326). In each component, the bottom-up reduction of
   Fudos and Hoffmann (1997) merges clusters and triangles, with the angle classes. It is the only decomposition kept,
   because it handles angles, returns the over-constrained part it meets, has a congruence theorem (the order of the
   merges does not change the result) and avoids Hopcroft–Tarjan triconnected components, known to be easy to get
   wrong (Gutwenger and Mutzel 2001 corrected the original). Owen stays a reading reference. Each merge is **built**
   by the 2D constructions (intersection of two circles, circle tangent to two lines…, 3.7), in closed form computed in
   floating point; what the reduction cannot merge goes to the numerical step. The choice between solutions comes from
   **signs** (side of a line, sense of three points, tangency type), recorded in the document when the user draws. If
   the recorded sign has no real solution any more, the sketch fails naming the cluster's constraints; it does not
   take the other root silently (D1). This rule is for **editing** (typing a dimension); the **motion** of a mechanism
   follows other rules (D2, 3.8).
   Following SolBCN, this layer has two stages: the **analysis** (decomposition, sequence of constructions) depends
   only on the sketch's structure and is cached; the **construction** replays the sequence when a dimension changes.
   Since the plan does not depend on the dimensions (Handbook, chapter 7), each cluster keeps its solution in its own
   frame, and a changed dimension recomputes only the clusters that contain it and their ancestors. To assemble two
   clusters, only independent incidences are given to the computation.
   Switching branch is done on demand, in the editor, by navigating the construction tree: one changes the choice of a
   step, only what depends on it is rebuilt, and the new sign is recorded in the document (D1). The form of that
   interface (Bouma et al.'s step-by-step mode, or another) is **still to be tried with users**: none of the texts read
   measures it. Nothing is searched automatically (requiring "no crossing" would be NP-hard): a self-crossing profile
   is flagged by the checks of point 5.
3. **Numerical for the rest.** Damped Newton (Levenberg–Marquardt) with exact analytic derivatives, minimum-norm steps
   from the recorded positions, as in SolveSpace. **One solving method**; if it fails, the report gives each
   constraint's residual. A named tolerance (`SKETCH_RESIDUAL`, in millimetres, with what it measures) in the
   tolerance module of #296. Constraints are written as **expression trees** (like SolveSpace's `Expr`): exact
   derivatives, floating-point evaluation, and later evaluation in a finite field for the witness.
   **Dragging with the mouse** is the only case where the solver minimises: the dragged point follows the mouse
   through a temporary **soft** constraint (weighted least squares), never saved. Budget: while dragging, only the
   solve and the cheap checks, in under 16 ms for 200 variables (to be measured, with a work counter in the tests);
   the SVD, the circuits and the witness come on release.
4. **Diagnosis at the solved point.** SVD of the reduced Jacobian (sketches rarely exceed a few hundred variables),
   with a named rank threshold relative to the largest singular value. The report gives:
   * the remaining **degrees of freedom**, and for each a free direction translated into entities ("point `p3` can
     slide along `a`"), which the editor draws as arrows;
   * the **dependent groups**. An independent set of constraints is chosen **in document order** (QR with pivoting
     restricted to that order); each constraint too many then has a unique **fundamental circuit** with respect to that
     set, which is a minimal group. The result depends on document order, which is stable, and not on the order in
     which constraints were added. (Any vector of the kernel of Jᵀ is not enough: it generally mixes several
     circuits.) A group is **redundant** if its residuals vanish, **in conflict** otherwise. It is returned whole; the
     user chooses which one becomes a measured dimension. The elimination's redundancies (point 1) join it;
   * a **combinatorial count** for sketches made of points and lines (Jackson and Owen), exact for generic values,
     which serves as a second opinion in tests; circles and curves are not covered;
   * for the diagnosis (on release, not while dragging), the constraints eliminated in point 1 are **put back** as
     rows of the full Jacobian (they are linear rows, exact): fundamental circuits are computed on that full Jacobian,
     so a circuit can mix an eliminated horizontal and a dimension;
   * for each constraint, **how it holds**: "by elimination", "by construction (closed form, in floating point)" or
     "residual 3e-13 mm";
   * the kernel of the Jacobian split into **displacements** (the sketch slides on its plane, which the node's plane
     fixes anyway) and **flexions** (the shape moves; that is what is shown), after Foufou and Michelucci (2012);
   * a **typicality check** of the solved sketch (in the `sketch` package, since it is geometric): coincident points
     and collinear triples **with no constraint to explain them**, flagged as "aligned by chance". The editor can offer
     to make it a constraint; the kernel never adds one by itself;
   * **later, in a phase of its own (#333), a structural state at the witness** (Michelucci and Foufou). It needs a
     second, **polynomial** writing of each constraint (squared distances, angles by dot and cross products, tangency
     by signed distance), which the expression tree evaluates in a finite field, with no tolerance. The witness is not
     the rounded figure, which no longer respects its incidences exactly: it is a rational figure built to respect
     them, from integers drawn by `core/Jitter.ts`. Domain announced first: points, lines, free-radius circles; a
     tangency with a dimensioned radius often has no rational witness, and the report says so. It separates "a
     constraint is missing or there are too many" from "the structure is good but these values are impossible".
     **The SVD at the solved point stays the authority.** When the two ranks differ, the report gives both and names
     the gap ("the solved figure is singular" or "the witness is atypical");
   * a question **"are these two elements fixed relative to each other?"** (rank of their union), useful in the
     editor, and for joints (#152), where it is exactly the question "do these two parts form one body?". The
     **maximal rigid parts** (anchors then growth) give the decomposition when the constructive layer is not enough.
5. **Checks after solving**, against the failures Nerenst et al. describe: a self-crossing profile, a vanished region, a
   zero-length segment, and a **flip** (an orientation sign of the solved sketch differs from the drawing's, including
   in the numerical parts). Each is reported and named, never corrected.

**Acceptance criteria for the solver**, after Hoffmann and Joan-Arinyo: correctness (always checked by re-evaluating
the residuals), written competence (the domain solved exactly is described in the documentation, and the rest is
called "numerical" or "unsolvable"), persistence (bit for bit), measured stability (how far the solution moves for a
given change of a dimension, in the tests), geometric meaning (the constructive layer returns its sequence of
constructions, which can be shown as a compass proof). Dimensions that are expressions of one another go through an
equation analysis before construction, as they propose.

Later, a **certification** of the numerical part (Kantorovich or Krawczyk: a true solution exists within r of the
computed one), like `certify: true` for Booleans.

### 3.4 Regions and names

* **Arrangement.** Non-auxiliary curves are cut at their crossings (the crossings of #186, in `eval`), then the planar
  map (half-edges) and its bounded faces are built. Each piece has two sides; a dangling curve inside a region has the
  same region on both sides. Dangling curves and open contours are listed. Today's crossings (`Intersect.curves`,
  `src/eval/Intersect.ts`) are a minimisation driven by a tolerance, with deduplication at `tolerance*5`: the
  arrangement needs crossings with named tolerances and degenerate cases handled in writing (tangent contact, overlap
  of two collinear segments, T-junction, an end point lying on a curve), each with its test.
* **Piece names**: `a[b,c]` is the piece of `a` between its crossings with `b` and `c` (named by its neighbours, as
  Kripac and Capoyleas do). A piece that runs from one end of the curve to a crossing is written `a[start,c]`. Names do
  not depend directly on dimensions, only on who crosses whom; but a dimension can change who crosses whom, and then
  the names change (see "When the topology changes").
* **Multiple crossings** (after Cascaval et al. 2023): when `a` and `b` cross several times, the points are sorted
  **along `a`** (its parameter) and named `a×b#1`, `a×b#2`, and the pieces `a[b#1,b#2]`. For a line and a circle, or
  two circles, this ordering never jumps as long as the curves meet (two arcs: side of the line through the centres).
  For NURBS, the number of crossings can change with the dimensions: a reference to `a×b#2` then fails saying so, and
  the document can **assert** the expected number ("`a` and `b` cross twice") so that the failure is named in the right
  place.
* **Queries and assertions**: a clicked name is the default form; a document can also write a small query in the same
  grammar (`regions(from a, not d)`, after Cascaval et al.) and topology assertions ("this region exists", "this corner
  is chamfered"). No selection by position ("the highest").
* **Region names**: the sorted list of the curves that bound it, `region(a|b|c)`, with holes after: `region(a|b|c - h)`.
  The same grammar as `round(a|b)` and `corner(a|b|c)`. Two regions bounded by the same curves are told apart by their
  **pieces** (`region(a[b#1,b#2]|b)`), that is by topology, sorted along a curve like the crossings. If that is not
  enough, a reference to either fails naming both: never a choice by area or position, which would jump when two areas
  cross.
* **When the topology changes** (D3): if a referenced region is **cut** by a new curve, its pieces carry the new curve
  in their names, and the reference resolves to their **union**, which is exactly the old region; extruded, that union
  gives **one** solid, with no inner face (checked by `Makeable`). If it **vanishes** or merges, the reference fails
  naming the candidate regions. Never a silent choice.
* **Event log** (after Gaide, Marcheix et al. 2024): the arrangement and each operation that touches regions or faces
  declare, for each entity produced, its **trace** (which entity it continues: cut, merged, modified) and its
  **origin** (which curve or region generated it). The log serves to resolve a reference when the name by curves is no
  longer enough, and the report cites it: "`region(a|b|c)` was cut by `d`; the reference designates `region(a|b|d)` and
  `region(a|c|d)`". Each operation declares it in its definition; it is not reconstructed afterwards. The previous
  topology it needs is saved in the document, like the signs and the positions.
* **Extruding a region**: the extrude node takes a list of region names, or a rule ("all", "even-odd", "nonzero" for
  SVG). **Side faces take the names of the curve pieces**: `boss.sk.a[b,c]` rather than `outer.3`. Today `outer.k` is
  renumbered as soon as a segment is inserted; with curve ids, nothing moves (D4).

### 3.5 SVG

* **Reading** (#306, #330): elements become curves of a sketch with no constraints. Fill and stroke stay separate; the
  fill rule becomes the region selection rule. Constraints can be **suggested** (coincident ends, horizontals), never
  added silently.
* **Writing** (#329): a segment as `L`, a circular or elliptic arc as `A` (centre, axes and rotation computed in
  floating point), a polynomial Bézier of degree 2 or 3 as `Q` or `C` (a parabola is a degree-2 Bézier). Numbers are
  written with 17 significant digits, so that each number written reads back as the same float (an arc's `A` values
  are themselves computed in floating point, so the arc read back is within a named tolerance). A hyperbola, a NURBS of higher degree
  or a rational non-conic one is split into Béziers then approximated to a named tolerance, and the deviation is
  returned. Millimetres and `viewBox`, y axis flipped, each path's `id` is the name of the curve or region. 507 gains
  directly: its laser output (`packages/fab/src/laser.ts`) writes polylines today.

### 3.6 A standalone 2D drawing engine

The same graph, with no solid: sketches, regions, 2D operations (the exact offset of `ProfileOffset`, region Booleans,
2D fillets), and an SVG output. It is a way to use the **kernel's graph** (the `model` layer), not part of the `sketch`
package: it can therefore call `ProfileOffset` (in `src/solid`). Region Booleans live in the `sketch` package, with the
arrangement. It comes with the standalone editor (#332, D10). Edges shared between regions (the idea of Dalstein's
complexes) come for free from the arrangement. It is also good ground for popular education: ruler-and-compass
geometry, made visible.

### 3.7 Link with the node catalogue

* **One construction, one function**: `Circle.tangentTo2`, `Circle.through3Points`, `Circle.apollonius`… return
  **all** the solutions or a named failure (`Built<T[]>`, from the catalogue audit). They live in the `sketch` package
  (the 2D constructions module), the lower of their two users: the kernel's node variants, in the `model` layer, import
  them from there. The node variant picks its solution by an input (`near` a point, or an index); the sketch by its
  sign. Circles there are **oriented** (signed radius, Laguerre geometry), which separates inner and outer tangency by
  a sign instead of a search. **Same code, two doors.**
* The editor can **convert** both ways: a chain of construction nodes into a constrained sketch, or a sketch into nodes
  when it is fully constructive.
* Dimensions are expressions of the parameters: consistent with the catalogue's decision 7 (inline values and
  expressions, links drawn dotted).
* The engine must evaluate value nodes as numbers (the catalogue's recommendation): a sketch is not compiled into
  symbolic expressions.

### 3.8 3D: joints, rigging, 3D sketches

* **The `constraints` package**: residuals with exact derivatives, elimination, damped Newton, SVD, a named report,
  branch signs. Clients: the sketch (2D), joints (#152: the proposal's phase 2 "Loops" is this same core in reduced
  coordinates), rigging's inverse kinematics (#313).
* **No general 3D constructive solver**: Hoffmann and Joan-Arinyo show it would need hundreds of patterns, some of
  degree 12 or 16. In 3D the constructive part is limited to simple sequential placements (a point by three spheres, a
  plane by three points); the rest goes numerical with the rank, and the locus method serves to show a mechanism's
  other positions.
* **3D sketches** later: curves in space around a reference plane, 3D constraints (point on plane, line parallel to a
  plane, distance between skew lines). The theory of CAD bodies and constraints (Lee-St.John and Sidman; Handbook,
  chapter 23) serves the structural report of assemblies: the [3,3] count and its pebble game give the rigid components
  and the circuit of a refused constraint, with two written limits (point–point coincidences, blocks rigid by context)
  where the rank at the witness takes over.
* **The sketch–joints bridge**: a "skeleton" sketch (segments and pivots) is already a planar mechanism; making it move
  by pulling a dimension is the continuation of the joints proposal (§5.5) applied to a sketch. 507's planar mechanisms
  (connecting rods, four-bars) are natural test cases.
* **Editing and motion do not follow the same rule.** In editing, one types a dimension: the recorded signs hold, and a
  flip is a named error (D1). In motion, one drives a mechanism (a turning crank, an animation, the joints of #152):
  passing a dead centre or a toggle is normal, and the mechanism changes orientation there. Motion therefore follows the
  curve of positions continuously (continuation, not frozen signs), and each passage through a singular position is
  **logged** in the report, with the branch followed (D2, #331). For a one-degree-of-freedom mechanism that decomposes
  as a tree, the Handbook (chapter 10) gives the exact structure of that curve when the parameter is a distance between
  two points not joined by a bar: intervals whose ends are the aligned positions; a crank that makes full turns is
  followed directly by its angle.

### 3.9 Exchange and agents

* The sketch format keeps its own words, but each constraint has its counterpart in ISO 10303-108, to export it one day
  to STEP with its constraints.
* The solver's report is machine-readable output: an agent (#287) can propose constraints and read the verdict, as in
  Casey et al. 2025. Constraint **suggestions** in the editor, never applied on their own.

### 3.10 The words (D7)

Geometry words of our own, neither FreeCAD's ("Block", "Pad") nor Grasshopper's. English and French from the start
(the i18n rule of 2026-12-12). The owner accepted this table on 2026-12-12 (D7).

| thing | fr | en (format id) |
|---|---|---|
| the node | esquisse | `sketch` |
| helper geometry | auxiliaire | `auxiliary` |
| constraints | coïncident, sur la courbe, horizontal, vertical, parallèle, perpendiculaire, tangent, égal, symétrique, milieu, concentrique, fixe | `coincident`, `on`, `horizontal`, `vertical`, `parallel`, `perpendicular`, `tangent`, `equal`, `symmetric`, `midpoint`, `concentric`, `fixed` |
| dimensions | distance, angle, rayon, diamètre, longueur | `distance`, `angle`, `radius`, `diameter`, `length` |
| a dimension that imposes / that reads | cote pilote / cote mesurée | `drives: true` / `drives: false` |
| state | libre (n degrés), entièrement contrainte, redondante, en conflit | `free`, `full`, `redundant`, `conflict` |
| region | région | `region` |

"Auxiliary" is used rather than "construction", which already has a meaning here (the 2D constructions of 3.7).

## 4. Organisation: two packages, then integration

The owner's decision of 2026-12-12: work on sketches apart, in dedicated monorepo packages, then integrate them into
the kernel, so that the work can move in parallel. It matches what the repository already prepares
([packages.md](../packages.md): nurbs-ts is to become several packages). Today nurbs-ts is still **one package**: this
would be the repository's first workspace. Proposed:

| package | content | depends on |
|---|---|---|
| `packages/constraints` | the solving core: variables, expression trees (exact derivatives; later finite-field evaluation), exact elimination with its register, damped Newton, the soft drag constraint, SVD, fundamental circuits, the named report. Purely numerical, no geometry | nothing |
| `packages/sketch` | the 2D sketch: entities, constraints, 2D constructions (tangent circles…), the constructive layer, signs, geometric checks (typicality, flip), arrangement, named regions and their Booleans, SVG read and write, the sketch document format | `constraints`, and only `core` and `eval` of nurbs-ts (the future "nurbs" package) for exact curves and their crossings |
| the kernel (`src/`) | the graph's `sketch` node, its plane (#224), extrusion by region, face names, the construction node variants (which call the 2D constructions), the node editor (the standalone sketch editor lives apart, on `sketch`) | `sketch` (from the `model` layer only) |

* **Why two packages and not one.** Joints (#152) and rigging's inverse kinematics (#313) need the solving core without
  sketches. A core with no geometry is tested alone, fast, and reused everywhere.
* **Why `sketch` may depend on `core` and `eval`.** They are the lowest and most stable layer of the kernel; redoing
  Bézier intersections in the package would duplicate code. It touches neither `solid`, nor `model`, nor `engine`:
  that is what lets work run in parallel without collisions. The curve crossings that #186 asks for are written in
  `eval` and serve both: one implementation.
* **The rules follow.** Each package has its tests, its check page, and goes through `npm run gate:fast`; the layer
  script (`scripts/check-layers.mjs`) learns the packages: `constraints` imports nothing, `sketch` imports only
  `constraints`, `core` and `eval`, and nothing in `src/` imports `sketch` except the `model` layer at integration. The
  ratchets (lint, coverage, strictness) apply to the packages from the start.
* **First step, on its own (#319)**: a small tooling PR that makes nurbs-ts an npm workspace with the two empty
  packages, and extends the gate and the layer script. To avoid a cycle (the kernel depends on `sketch`, which reads the
  kernel's `core` and `eval`), the packages are at first workspaces for tests and layers only: `sketch` imports
  `src/core` and `src/eval` by path, with TypeScript project references, and the layer script watches it. Publishing
  separate npm packages waits until `core` and `eval` move into the "nurbs" package planned by
  [packages.md](../packages.md).
* **Parallel work.** Once the workspace is in place, these issues can move at the same time, each on its own branch,
  one writer per branch: the `constraints` core; the entities and constraints of `sketch` (on a core interface fixed
  first); the arrangement and region names; SVG (reading and writing). Only integration into the kernel waits for the
  others.
* **A GitHub milestone "Sketches"** groups the issues after milestone 2. Under the shared rules a milestone is planned in
  phases with GSD on a `milestone/sketches` branch, and reaches `main` by pull request.

## 5. Phases and milestones

Each phase is an issue (or a small group of issues), with its "How you'll check it" section, its tests and its check
page (#278). Milestone 2's criterion in [roadmap.md](../roadmap.md) is: "a profile drawn as a sketch with constraints
solves, says whether it is fully constrained, and solves again when a dimension changes". Phases 0 to 4 are enough to
pass it, and the owner put them in milestone 2 (D8).

**The owner's order (2026-12-12, D10)**: (1) sketches written in code or by an AI, for tests, development and 507,
checked by eye in a page; (2) a standalone sketch editor to draw by hand, practise and check; (3) the node editor, in
several ways: import a sketch, build the sketch and its constraints with nodes, and an embedded sketch editor that
reuses the one of step 2. The phases follow this order: 3 and 4 are step 1, 9 is step 2, 11 is step 3.

**Milestone 2, "Curves on wires" (the core of sketches)**

0. **Research documents** (#318): this file and [sketches.md](sketches.md). Nothing else.
1. **The workspace** (#319): nurbs-ts becomes an npm monorepo with empty `packages/constraints` and `packages/sketch`,
   the gate and the layer script extended (a tooling PR on its own; details in section 4).
2. **The `constraints` core** (#320 solver, #321 diagnosis): expression trees, elimination with its register,
   Levenberg–Marquardt, SVD, fundamental circuits, report. Tested on known systems (a triangle with three distances, a
   rectangle over-constrained consistently and inconsistently, a one-degree-of-freedom four-bar) and against PlaneGCS
   as an oracle, as a dev dependency (D12).
3. **Sketch v0, in the package, written in code** (#322): points, segments, circles, arcs; the constraints and
   dimensions of table 3.10; checks after solving; the sketch document format with stable ids. A sketch is written in
   TypeScript or JSON, hence by a program, a test or an agent (#287). A standalone **sketch page** (#324) draws it with its
   state colours, its free degrees as arrows and its report in plain words: it serves check pages and looking at 507's
   profiles.
4. **The `sketch` node in the graph** (#323 node, #324 page): on a plane (#224), output to `profile/extrude`, side faces
   named by curves (`boss.sk.a`, D4, before the format freeze) with the conversion script for 507's profiles
   (`ProfileSpec`), which gives each segment an id drawn from its rank, stable afterwards. In the node editor, the
   sketch is a node whose document is written in code; the sketch page opens from it. Drawing by hand comes in phase 9,
   integration into the node editor in phase 11.

**Milestone "Sketches" (after milestone 2, in parallel with milestones 3 to 5)**

5. **2D constructions and the constructive layer** (#325, #326): constructions shared with the node variants,
   Fudos–Hoffmann reduction, signs, flip detection extended to the constructions (the flip check after solving, with its
   named error, already comes in phase 3), recomputation limited to the touched clusters.
6. **Regions and names** (#327 crossings, from #186; #328 regions): crossings in `eval` with degenerate cases,
   arrangement, piece and region names, extrusion by region, event log.
7. **SVG** (#329 writing, #330 reading, extending #306).
8. **Motion** (#331): driving a skeleton sketch (crank, distance), continuation through dead centres, a log of the
   passages; shared with joints (#152).
9. **The standalone sketch editor** (#332, D10): an application of its own, on the `sketch` package, to draw by hand:
   draw, constrain, trim, extend, two-level dragging, constraints proposed while drawing (shown and undoable, so never
   silent), undo and redo. It opens and saves the same sketch document as code. It can also carry regions, offsets and
   SVG: the "standalone 2D drawing engine" of 3.6.
10. **The exact witness** (#333): polynomial writing of the constraints, rank in a finite field, announced domain.
11. **Sketches in the node editor** (#334), three ways: import a sketch document as a node; build the sketch and its
    constraints with nodes; open the editor of phase 9 embedded, on the node's plane. On phones, configurator view only
    (#286).

**Later**: external references and projection of 3D edges (#225, after milestone 2 per D11), constrained splines and
conics, 3D sketches, ISO 10303-108 export, certification.

**What can slip without blocking.** Phases 2 to 4 deliver a working sketch, with the numerical solver and the report.
The constructive layer (5) and the witness (10) improve confidence and explanation, but nothing waits on them (D9).

## 6. What the plan does not settle yet

These are open, and are decided in the issue named, where there is one:

* the form of the interface for switching branch (step-by-step tree, neighbouring variants shown at once, or another):
  open, to be tried with users before one is kept;
* undo and redo: by the history of the sketch editor's document, in #332;
* trim, split, extend: the kept part keeps the id, a new part gets a new one, and constraints are carried over with a
  message; details in #332;
* units of angles and expressions: those of the format (#226), to check in #322;
* the test corpus: Henneberg graphs, 6 to 60 vertices, 200 cases, seeds fixed in the repository, in #320.

## 7. Tests that prove (properties, not "it returns something")

* A fully constrained 40 × 20 rectangle: 0 degrees of freedom, corners within 1e-12 of (0,0), (40,0), (40,20), (0,20),
  horizontals and verticals held **exactly** (elimination), report "full".
* A segment tangent to a circle by construction: the distance from the centre to the line equals the radius within a
  named bound of a few relative ulps (closed form in floating point).
* One more dimension on the rectangle: a redundant group if the value is consistent, in conflict otherwise; the group
  is the expected fundamental circuit, including the eliminated constraints (horizontals, verticals), and it is the
  same whatever order the constraints were added in.
* The elimination's register: horizontal and vertical on the same segment, two fixed values on the same variable, a
  cycle of coincidences: each reported by the names of the constraints.
* Change a dimension then go back: positions identical bit for bit.
* A sketch that flips at ±50 % (Hoffmann's case, angles 45° and 68° towards 20°): reported as a "flip", not solved
  silently on the other branch.
* A region cut by a new curve: the referenced extrusion gives the same exact volume as before, as one closed solid
  (`Makeable`), with no inner face.
* Two regions bounded by the same curves: names distinct by their pieces, stable when their areas cross; otherwise the
  reference fails, named.
* Arrangement: tangent contact, overlapping collinear segments, T-junction, a dangling curve in a region: each gives the
  expected map or a named error.
* SVG round trip of a profile of segments, arcs and cubics: every number written reads back as the same float (17
  digits written), so segments and cubics come back bit for bit; an arc, whose `A` command is computed from the exact
  arc in floating point, comes back within a named tolerance.
* Ait-Aoudia's quadrilateral (four sides and the angle between two opposite sides), the Cramer–Castillon triangle and
  Malfatti's circles: solved, each constraint held to the named residual, and the report says by which layer.
  Irreducible Laman graphs (6 to 30 vertices): solved numerically, diagnosis "rigid" exact at the witness.
* Change a dimension in a sketch of several clusters: the work counter shows that only the cluster that carries it and
  its ancestors are recomputed, and the result is identical to a full solve.
* Sketches of points and lines with generic values drawn reproducibly: Jackson and Owen's count and the rank give the
  same verdict; three lines linked by three angles are called dependent. (With special values, right angles or zeros,
  the two can legitimately differ: that is not a failure.)
* A crank–rocker four-bar driven by its crank over a full turn: each constraint held at each step, continuous motion.
  Driven by a distance between two unjoined points to the end of its interval: the passage is logged and the branch
  followed is continuous. In editing, the same dimension typed beyond the aligned position gives a named error.
* Dragging a point of a 200-variable sketch: each step under budget, measured by the work counter.

## 8. Rounds that lose their constraints (the detail of D6)

The problem the owner met (2026-12-12): two segments at a right angle, coincident at their corner; one rounds it, the
corner vanishes, and the constraints that targeted it are lost or in error. Products work around it by keeping a
**virtual corner**: SolidWorks keeps a "virtual sharp" to which dimensions stay attached; FreeCAD has a "fillet that
keeps the intersection point" (Sketcher_CreatePointFillet), which leaves a construction point at the corner, lying on
the two extended lines. No paper was found that treats this case on its own; the underlying answer is Bouma et al.'s:
separate the dimensioned shape from the round. With the round as a node after the sketch (D6), the case does not arise:

* the sketch keeps the sharp corner and all its constraints (coincidence, right angle, dimensions at the corner); the
  round is a node that reads `corner(a|b)` and a radius, and produces a derived profile;
* in the derived profile the arc is called `round(a|b)` (the word already planned in #226), and the pieces of `a` and
  `b` stop at its tangency points; region and extrusion face names do not move, except the new face `round(a|b)`;
* a radius too large (the tangency point leaves the segment) is a named error, never a radius silently reduced;
* a dimension that must target the arc itself (its centre, for example) goes into a following sketch, which references
  `round(a|b)` by name.

When the user rounds **inside** the sketch (still allowed by D6), the editor automatically keeps the corner as an
auxiliary point lying on the two extended curves, with its constraints carried over onto it, and shows it.

## 9. Glossary

* **Jacobian**: the table of the derivatives of the constraints with respect to the unknowns. Its rank says how many
  constraints are really independent.
* **Degree of freedom**: a way the figure can still move without breaking its constraints.
* **Circuit**: a minimal group of constraints tied together; removing any one of them is enough to untie it.
* **Triconnected**: a part of the constraint graph that cannot be cut by removing two elements; it is solved as a
  block.
* **Cluster**: a group of elements already placed relative to one another, moved as a block.
* **Witness**: a generic working figure on which the structure is computed instead of the user's figure.
* **Finite field**: the integers modulo a large prime; a rank computed there has no rounding error.
* **Dead centre**: a position of a mechanism where two bars are aligned and where it can change branch.

## 10. What the cold review changed (2026-12-12)

A fresh reviewer read the plan alone and returned "blocking findings". Fixed before the owner's decisions:

* regions bounded by the same curves are no longer told apart by area (a selection by position);
* parallel, perpendicular and angle are no longer presented as eliminated without equations;
* editing and motion are separated: a mechanism can pass a dead centre (the new D2);
* dependent groups are fundamental circuits in document order; the elimination has its register;
* the exact witness becomes a phase of its own, with a polynomial writing and an announced domain; the SVD stays the
  authority;
* milestone 2 really contains a sketch (phases 0 to 4); the 2D constructions have a home (the `sketch` package); one
  decomposition only (Fudos–Hoffmann);
* theorems brought back to their scope, "by construction" says "in floating point", SVG at 17 digits, degenerate cases
  of the arrangement, the drag budget, missing things listed;
* the reading moved to its own file ([sketches.md](sketches.md)), and the decisions moved to the top.
