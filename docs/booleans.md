# NURBS booleans: method, sources and limits

`BrepBoolean` (in `src/solid/BrepBoolean.ts`) combines closed solids bounded by NURBS faces. It produces two things:

* trimmed faces: each original surface with the loops (in its own `(u, v)` parameters) that bound the part kept, and
  each fillet blend and corner patch on its own surface, trimmed the same way
* a watertight triangle mesh, in which the two faces on either side of every seam share vertices

This note explains how it works, which papers it follows, and what it does not handle yet.

## Pipeline

The structure is the one used by CAD kernels (Parasolid, ACIS, Open CASCADE's Boolean Operations algorithm). The
textbook account is Hoffmann, *Geometric and Solid Modeling* (1989), ch. 4 and 7.

1. **Intersect faces** (`SurfaceIntersect.surfaces`). Every pair of faces from different solids whose control-point
   boxes overlap, or come within the weld tolerance of each other, is intersected, unless no point where they meet
   can be on the result (below). (A cube turned about z has its top at 9.999999999999998, not 10: its top face lies
   on the other cube's to rounding, and the pair is intersected, #239.) The method follows Patrikalakis and Maekawa, *Shape Interrogation for Computer Aided
   Design and Manufacturing* (2002), ch. 5, and Barnhill and Kersey, "A marching method for parametric
   surface/surface intersection" (CAGD 7, 1990):
   * **Apart?** (`SurfaceIntersect.apart`). Over each knot span a surface lies in the convex hull of the control points
     acting there, so two faces none of whose span boxes meet have no common point: no branch, loop or contact, and
     nothing more is looked for (#146: a bore through a long twisted extrusion, whose every face's box holds the bore).
   * **Find every branch.** Intersect two grid triangulations of the faces. This finds every branch the grids
     resolve. A closed loop smaller than a grid cell can be missed, so step 1b looks for those separately.
   * **1b. Detect small loops** (`SurfaceLoops`). By Sinha's theorem (Sinha, Klassen and Wang, ACM Symposium on
     Computational Geometry, 1985), two surfaces that meet in a closed loop have, inside the loop, a pair of points
     whose normals are parallel, a *collinear normal point* (Kriezis, Patrikalakis and Wolter, CAD 24(1), 1992):
     - Both domains are split into cells. Only pairs whose boxes meet and whose sampled normal cones admit parallel
       normals are kept.
     - Newton's method solves the four collinear-normal equations from each kept pair. These exclude the trivial
       solutions along a transversal crossing.
     - At a critical point a positive distance apart, the loop around it is found by walking the isocurves through
       it until the signed distance changes sign. The loop is then traced by marching (`SurfaceIntersect.trace`).
     - A critical point at zero distance is a **point where the surfaces touch** without crossing. It is reported
       (`SurfaceIntersect.analyze(...).touching`), not lost.
     - **Branches that cross where the surfaces touch** (two equal cylinders whose axes meet: two ellipses through two
       points of tangency, #240). The point is found exactly: the signed distance from one surface to the other, as a
       function on the first, has a saddle there at value 0, which Newton's method finds quadratically (the
       collinear-normal Newton above can stop 1e-6 off it, where the collinear-normal points form a line along which
       the distance grows only as a square). Every branch through it is cut there, so the four arcs that meet end on
       the same point, bit for bit. The tracer keeps its heading through such a point: the normals' cross product
       changes sign there, and taken as it is it would turn each step past the point back.
     - A loop that the grid finds but resolves with fewer than 24 vertices is traced again, finer, so it can trim a
       face.
     - **Branches from the sides of the domains** (#250). Every open branch ends on a side of a domain, so where a
       side of one face (an isocurve at the domain's edge, not a seam nor a pole) crosses the other surface
       (`Intersect.curveAndSurface`), a branch starts. Each crossing that no branch found yet passes through is traced
       from, however short the branch: the meshes step over a branch shorter than their cells (a slab's side cutting
       0.9 mm off a box's corner, a cone's side cutting a groove's corner, 0.05 mm). A step of the tracer that would
       leave a domain is cut short where it reaches the side, so a branch shorter than one step is traced, not given
       up at its first point. A branch through such a crossing is kept however short, where a branch that gets
       nowhere is otherwise dropped as a touch. The fuzz test (`scripts/fuzz-booleans.mjs`) found the box case.
   * **Refine each point.** The three-plane Newton step moves the point to where the two tangent planes and the plane
     normal to both meet, then maps that move back to `(u, v)` on each surface. The iteration keeps the parameters on
     both surfaces. These parameter-space images of the curve are the "pcurves" that trimming needs. Periodic
     parameters are wrapped and the others clamped, so a point can never leave the domain.
   * **Densify.** Insert refined points until consecutive points are about one tessellation cell apart. The
     interpolation takes the short way across periodic seams.
   * **Run to the edge.** A branch that leaves a face through one of its edges gets an exact end vertex there.
     It is found by Newton's method on that edge's isocurve against the other surface. The branch on the
     neighbouring face computes the same point from its side, and the two ends are joined. The vertex is the nearest
     crossing ahead of the end, where the branch runs on, never one behind it (unless it lies within a fiftieth of the
     search's reach, where it moves the end in place). A branch shorter than about two steps (a slot's rounded end
     crossing a window's rounded corner on the batten bracket at alpha 144 and 145, 0.8 mm traced in one step of
     0.9 mm, #284) can have the side it started from nearer its far end than the side it runs out at; put there, its
     far end folded the branch back onto itself, and the copy cut the slot's face a second time.
     An edge that lies on the other surface (the two faces touch along it) has no crossing for Newton to find: every
     point of it is one, and the system is singular, exactly or to rounding (where Newton can "converge" anywhere
     along the edge: at 2.7 rad on the turned saddle of the test, 0.19 from the right point). This is decided by the
     geometry first, before Newton: the edge lies on the other surface at the end's parameter and at the sample next
     to it. A branch that runs across the face into such an edge ends where the two faces stop touching along it,
     where they are tangent: the root of g(t) = (da/dw) . n_b, the face's way across the edge along the other
     surface's normal, found by bisection on a bracket read along the edge in 64 samples; or at the edge's end, where
     g keeps its sign to there (#446). Limits: two roots within one sample are not seen, and where the faces are
     tangent all along the edge the root is where rounding puts it.
     The ~167 groove's side face and the cone placed at its start are the case: the cutter's slanted side and the
     cone's are one line, so the side face's start edge is a generator of the cone. Without this, the branch's end
     went to the groove's corner, behind its other end, and the solid closed only by luck; with ends behind the branch
     refused (#436) and nothing else, the branch stopped 0.02 mm short of the edge and the union was open. A branch that is the edge itself (the two faces along it) ends where
     the edge does, as before.
   * **Split at seams.** Wherever a branch crosses the seam of a periodic face, insert an exact vertex there. It is
     found by Newton's method on the isocurve at the seam against the other surface. A segment with an end at a pole
     of the face (a disc's centre, where the isocurve along the seam's direction collapses to a point) does not cross
     that seam: a branch straight through the centre jumps the angle by half a turn, and rounding alone would decide
     the side (#235).
   * **Ends on another curve.** A branch that ends on another curve of one of its faces, between that curve's
     points (within the snapping distance of its polyline, with no allowance for a chord's sag, and on both of its
     faces), puts its end into that curve, so the curve's runs end there too. The branch across the groove's side
     face above ends in the middle of the cone's start generator, which three curves follow (the side face's edge,
     and the side face's and the end cap's branches with the cone); each takes the end (#446).
2. **Triple points.** Where two branches cross inside a face, three faces meet. The crossing of the two polylines
   is refined by Newton's method on F(a) = G(b) = H(c) (six equations, six unknowns) and inserted into all three
   branches. This is how a notch through a rim works: the rim, the inner wall and the tool meet at one point.
3. **Split faces** (`FaceMesher`). Each face is tessellated in its parameter domain:
   * Cells of a regular grid away from the cuts are split into two triangles each.
   * Cells near a cut, or holding a cut's end, are re-triangulated by a constrained Delaunay triangulation (cdt2d,
     which uses Shewchuk's robust predicates). The cuts are constrained edges, and so is the border with the regular
     cells.
   * The domain is scaled to the face's mean edge lengths, so the triangulation is not distorted by the
     parameterisation.
   * Both faces of a cut use the same 3D points, and a hash grid welds all vertices. As a result, seams, periodic
     edges and the edges between faces of one solid all close up.
4. **Group regions.** Within each face, triangles are joined across every edge that is not a cut (a union-find over
   the welded edges), so a region continues across periodic seams.
5. **Classify.** Each region is tested against every other solid:
   * **At a seam, exactly** (`BrepBoolean.seamSides`). For a region bounded by a seam with another solid, step from
     the seam into the region. The step is taken in the tangent plane of the region's face, across the seam. The
     region is inside the other solid when that step points against the other face's outward normal. This does not
     depend on how finely either solid is tessellated, which matters when two solids overlap by less than the
     tessellation's chord error. Every seam edge votes, weighed by the sine of the angle the faces cross at (the
     step's side is less sure the closer they are to tangent), and a clear majority (90% of the weight) decides. A
     seam along an edge of the other solid does not vote: which side of one of that edge's faces the step is says
     nothing about the solid (a cone placed at a sweep's end crosses the end cap just at its rim, #163).
   * **Elsewhere, by ray parity** (`TriMesh.containsPoint`) against the other solid's tessellation. Three rays in
     unrelated directions vote, from each of the region's five largest triangles.
6. **Evaluate the expression.** This is CSG boundary evaluation (Requicha and Voelcker, "Boolean operations in solid
   modeling: boundary evaluation and merging algorithms", Proc. IEEE 73(1), 1985). Let a region belong to solid *i*.
   Evaluate the expression twice, once with solid *i* taken as inside and once as outside, and the other solids at
   their classified values:
   * If both answers agree, the region is not on the boundary of the result, and it is dropped.
   * Otherwise it is kept, facing the side where the expression is false.

   * The regions kept on one face that meet along a cut, facing the same way, are one face of the result
     (`BrepBoolean.joinKept`, #556). The cut is no edge there: the face goes on across it, on the same surface, and
     the material is on the same side of the face on both sides of it, so the face that made the cut is not kept along
     it. 507's wheel (a disc less a ring less six spokes) cut each cap into 19 pieces along the ring's and the spokes'
     outlines; each cap is now one face with six holes, and its name has no `#k`. The solid is the same (its volume,
     and closed as before), but the joined face is triangulated as one, so its view mesh changes: the wheel's goes from
     650 triangles to 574. Pieces of one face that are apart, or meet only facing opposite ways, stay pieces (`#1`,
     `#2`, ...).

   This handles any expression over any number of solids in one pass. `union`, `intersection` and `difference` are
   one-line wrappers, and the mug is `(body || handle) && !cavity`.

   Each region is classified on its own, and nothing yet ties neighbours' answers together. The rule that should
   (Hoffmann, "Geometric and Solid Modeling", Morgan Kaufmann, 1989, chapter 4) is measured: `RegionGraph`
   (`src/solid/BooleanRegions.ts`) links two regions of one solid that share edges of the welded mesh. Across an own edge
   of the solid they lie on the same side of every other solid; across a seam with solid *j* they lie on opposite sides
   of *j*. `report.regionConflicts` counts the pairs of linked regions, and the solid, whose classification breaks that
   rule, each a region misclassified; `report.regionLinks` counts the links by kind (own, seam, mixed: a link that is
   both, or whose cut has no single other solid, carries no rule; so is a cut that two coincident faces share, as where
   two solids stand flush on a third's face, since the regions either side of it flip with respect to both). It changes
   no result, and it costs no time: the graph reads only the edges that can border a region (each face's boundary and
   its cuts), from the edge index (`LocalEdges`) that `BrepBoolean.regions` builds for its own grouping, which it made
   faster than the map it replaced (measured 2026-12-13 on 25 unions of primitives, interleaved with main in one
   process: 0.99 to 1.00 of main's time). Carrying the exact seam sides
   through the graph instead of classifying each region apart is stage 3 of #250, parked until milestone 4
   (`docs/plans/boolean-propagation.md`): on the fuzz cases, 9 evaluations have conflicts today.

### Skipping pairs that cannot reach the result

With three operands or more, a pair of faces is skipped when no point where they meet can be on the result's
boundary (`BrepBoolean.activeBoxes`, after Rossignac and Voelcker's active zones, ACM TOG 8(1), 1989). A point of a
face of operand L can be on the boundary only where L matters: where the CSG expression changes when L's membership
flips. Each face's mesh is tested against every other operand, as groups of triangles split in two while they may
matter:

* an operand whose box the group misses is outside; one whose mesh comes nowhere near the group (within both
  meshes' distance from their exact faces) is inside or outside, by its mesh; any other is undecided;
* the group is kept when some choice of the undecided operands makes L matter, or makes an undecided operand after L
  matter. The second case keeps a face that coincides with a later operand's (the hub cylinders of windows cut one
  after another all lie on one cylinder): the first of the solids sharing a region keeps it, so the Boolean splits that
  face along the later operand's edges too. A later operand never keeps a shared region, so no earlier one's edges are
  needed on its face (#531);
* a kept triangle that lies on one face of an earlier operand (its corners, two points along each side and its centre
  on that face) is not the face's own: that operand, or an earlier one, keeps every region there. One face, and points
  inside: corners on two operands, or around a hole, a notch or the dent of a star-shaped outline, would leave a gap
  where the face is alone;
* two faces whose boxes of kept triangles miss are not intersected, and neither are two faces when one of them comes
  near the other only with triangles that are not its own, unless the other is a face of an operand it lies on (whose
  edges along it are the branch). Its branch with the other face lies on the earlier operand's branch with that face,
  which is found, since the earlier operand is split wherever the later one matters.

Up to 16 operands, the expression is read as a truth table; with more, it is asked for each choice of the undecided
operands. Until #556, the active zones were dropped past 16 operands, every pair of faces was intersected, and the
pieces of a face depended on operands far from it: 507's wheel united with 9 boxes far away had its caps in 25
pieces instead of 19 (six more at the spokes' tips, beyond the ring), and took twice the time. `report.facePairs` counts the pairs
intersected and skipped. Past 16 operands, each such choice is asked of the expression once. At any
count, a point is projected onto a face only when it is within the tolerance of the slab that holds the face's
control points (`offSlab`): off a flat
side's plane, it is known to be off the side. Without the two, the batten bracket (19 operands) paid 23.5% more an edit
for its active zones (#706). On 507's six windows cut one after another from a disc (#66), the faces of different windows
are no longer paired:

| Windows | pairs intersected (before) | time (before) |
|---|---|---|
| 2 | 37 (61) | 2.3 s (2.7 s) |
| 4 | 110 (238) | 4.5 s (7.4 s) |
| 6 | 219 (531) | 7.9 s (18.2 s) |

The result is unchanged: the same triangles, closed, the same volume, and the same mesh hashes. The pairs still grew
faster than the windows because the hubs coincide: each window's hub cylinder lies on all the others, so their faces
stayed paired. 507's flywheel (fixture A: bored disc, six windows and a pin) builds in 3.3 s.

Since #531 a later window's hub, which lies on the first window's, is no longer split along the other windows, nor
intersected with faces of other operands (the hubs with each other included): the pairs grow with the windows (a fresh
graph, cloud, 4 cores):

| Windows | pairs intersected (before #531) | time (before #531) |
|---|---|---|
| 1 | 14 (14) | 0.9 s (0.8 s) |
| 2 | 26 (37) | 1.5 s (1.9 s) |
| 4 | 49 (110) | 2.4 s (4.0 s) |
| 6 | 73 (219) | 4.2 s (8.5 s) |

`test/test507.cjs` holds the pairs to at most 15 per window (#537) and six windows to at most 1.25 times six times
one (#531; about 4.5 times, 10 times before). A good part of what is left is the test of the triangles that
lie on an earlier operand's face (corners, two points along each side, centre, each projected onto that face).

Since #535 a face keeps its kept triangles in up to four groups (the triangles' tree cut at depth 2), each with its box
and its triangles, and two faces pair only where two of their triangles may come within both operands' margins: the
separating-axis test of two triangles (Gottschalk, Lin and Manocha, SIGGRAPH 1996), conservative, after their boxes
meet. The flat sides of two neighbouring windows' sectors are slanted planes whose boxes meet but whose triangles stay
a window's gap apart: their 4 pairs (60 before #531) gave only curves on the z axis, outside both faces, and are no
longer intersected. Six windows intersect 50 pairs (73 after #531), about a tenth faster; the meshes are the same byte
for byte, only the recorded curve counts of five D outputs drop (`test/fixtures/boolean-baseline.json`). The branches that
were found twice, once from the first hub and again from a later one lying on it, are found once, so the meshes of 8 of
the 18 Boolean outputs in `test/fixtures/boolean-baseline.json` moved (507's A and D documents): all closed, their
volumes within 6e-7 of the recorded ones. With them, `export-open/R-lever-on-bored-ring` moved in the engine and wire
baselines: the same exact volume (5230.07, `Graph.massProperties`), its bore meshed with fewer cuts, so its mesh volume
moved from 5237.54 to 5239.56.

## Rolling-ball fillets

`BooleanOptions.fillet` rounds the new edges: one radius for every edge, or a function of the edge (its solids and
faces) that returns a radius, or 0 to leave it sharp. `src/solid/Fillet.ts` builds each blend.

The blend is the surface swept by a ball of radius r that rolls while touching both faces (Choi and Ju,
"Constant-radius blending in surface modelling", *Computer-Aided Design* 21(4), 1989). The ball's centre runs along
the intersection of the two faces offset by r. The textbook route intersects the offset surfaces. Here each centre is
found directly instead, with no offset surfaces: at a vertex p of the edge, with tangent t, Newton's method solves
four equations in the four contact parameters (a on face A, b on face B):

    A(a) + s r nA(a) = B(b) + s r nB(b)        (both offsets reach the same centre)
    (A(a) + s r nA(a) - p) . t = 0              (the centre lies in the plane across the edge at p)

Here n is the result's outward normal and s says where the ball rolls. On a concave edge (s = +1) it rolls in the
air, so the fillet adds material, as at the mug's handle joint. On a convex edge (s = -1) it rolls in the material,
so the fillet removes some, as at the edges of a hole. The sign follows from which side of the edge each face keeps,
and that comes from the same CSG evaluation as step 5. The start for Newton is the centre that the two tangent planes
at p would give.

Each section is an exact circular arc from one contact point to the other, written as a rational quadratic. The blend
surface is the loft of those arcs. The contact curves become extra cuts on the two faces, with a section placed
exactly where a contact curve crosses a periodic seam. The strip of each face between the edge and its contact curve
is dropped: it is the region bounded by both curves. The blend's mesh uses the contact points themselves on its two
boundary rows, so it welds to the faces and the result stays watertight.

**Fillets that crowd each other.** Two closed blends on the same face, such as the two handle joints of a short mug
or two holes close together, can have contact curves that come close or cross on that face. Crossing contact curves
cut the face into pieces that belong to neither blend, and the result is not a solid. Where two contact curves come
within a tenth of the smaller radius of each other (segment against segment, in space), both blends are rebuilt at
0.8 times their radius, up to six times. Each blend made smaller is counted in `report.filletsReduced`, and one that
still cannot keep clear is left sharp and counted in `report.filletsFailed`.

Checks: a disc with a hole and a rod through a disc have exactly known fillet volumes (Pappus: the corner region of
area (1 - pi/4) r^2 swept around the hole). The volume removed or added agrees to 0.3% at 256 divisions around, and to
1.5% at 128, converging as the tessellation refines. The ball is at distance r from both contact points, along both
normals, to 1e-8. The mug and the pierced vessel stay watertight with the same genus, and manifold-3d accepts them.

### Variable radius and curvature-continuous sections

The `fillet` callback may return a function of the position along the edge (0 at its start, 1 at its end, by
length) instead of a number: the ball's radius then changes along the edge (Newton's method takes the radius at each
section). On a disc and a rod with r = 2 + sin(2 pi t), the added volume matches the integral of Pappus' formula to 3%.

`filletShape : "curvature"` keeps the ball's contact curves but replaces each circular section by a quintic that is
tangent to both faces and has each face's normal curvature where it meets it (G2), computed from the second
fundamental form along the section's direction. Its control points lie on the two tangent lines towards their meeting
point, at 0.35 and 0.7 of the way, the second ones lifted off the tangent line by 5/4 k l^2, which is what gives the
end curvature k. Against a plane the section starts with zero curvature, so reflections run on into the blend with no
jump, the look of class-A surfaces; a circular fillet's curvature jumps from 0 to 1/r at its edges. Where three such
blends meet, the corner is a G2 setback vertex blend (below), even for equal radii: a sphere cannot be G2 with sections
that are not circular arcs. (`filletCorner : "ball"` asks for ball corners instead, and they are the fallback should the
setback construction fail: a ball corner bent so its sides
meet the three end sections, each side's departure from the ball's arc carried inside with Nielsen's side-vertex
weights (w_j w_k)^2: G1 only.)

### Chamfers

`filletShape : "chamfer"` cuts the edge with a straight section between the ball's contact points (a bevel; on a
square edge it cuts back the radius on both faces). Everything else is shared with the fillets: open edges, mitres,
variable radius. Where three equal chamfers meet the corner is the flat triangle between the ball's feet; where they
differ it is a setback facet: straight cuts across each face, and a six-sided transfinite patch whose ribbons all lie in
the plane that best fits its boundary, so it comes out nearly flat.

### Corners

Branches that meet at triple points are split there into runs, the edges of the result; a run is an edge only where
its two faces are both kept (judged at its middle). A rounded edge that ends at a corner meets another rounded edge
there. `src/solid/FilletCorner.ts` handles the common case: two rounded edges sharing a face b (a notch's tube) run
into a sharp edge between their other faces a1 and a2 (the vessel's rim). Each blend is computed along its whole edge,
with the ball allowed a little past the end of a face that stops there (NURBS end spans carry on), and two more sections
past each end. Then:

* X, where the two contact curves on b cross, starts the mitre;
* on a symmetric corner (a box corner) the mitre runs from X along the line where the blends meet, to a point Q on the
  sharp edge, so the sharp edge carries on as a crease across the corner. With equal radii on a box corner the mitre
  is the quarter ellipse where the two cylinders meet;
* on a lopsided one (the vessel's wavy rim) one blend leans over: it reaches the other blend's contact curve with a2
  (at Y) before the sharp edge. From Y it runs on into a2, which is cut along their intersection down to the sharp
  edge;
* each blend's mesh is a constrained triangulation of its (along, across) rectangle between its two trims, its
  boundary the contact points shared with the faces' cuts and the mitre points shared with the other blend, so the
  result stays watertight.

The sharp edge is found as a side of each of a1's and a2's domains that the corner lies on. At a corner of a face's
domain (a box's vertex) the corner lies on two sides; the one taken is not the one along the blend's own
edge, so that a ring of chamfers or fillets round one face of a box (each corner two rounded edges and a sharp third)
is mitred at every corner (#93). A prism's side face is not done yet: its caps are fans from the cap's centre, whose
rim is one side of the domain, so the sharp edge between two side faces is not a side of the cap's domain (#99).

Where three rounded edges of one radius meet, all convex or all concave, the corner is a **ball corner**: the ball
that touches all three faces (its centre found by Newton's method on the three faces' offsets, six unknowns) stops
each blend at the section through its centre. The corner is the spherical triangle on that ball between the three
end arcs (great-circle arcs, since each is centred on the ball's centre), and each face's two contact curves meet at
the ball's foot on it. The patch is tangent to all three blends along their end arcs. On the pierced vessel with its
inner rim rounded too, each notch has two ball corners (tube, rim top, inner wall) and two mitres (tube, rim top,
outer wall, whose edge stays sharp).

Where three rounded edges of **different radii** meet (again all convex or all concave), no ball touches all three
faces, and the corner is a **setback vertex blend** (T. Várady and A. Rockwood, "Geometric construction for
setback vertex blending", Computer-Aided Design 29(6):413–425, 1997):

* on each face, the two contact curves that run onto it cross at a point X; each blend stops a setback short of the
  nearer of its two crossings, 0.6 times the largest radius by default (`FilletCorner.setbackFactor`), and no more
  than a quarter of the room left to its edge's other end. Contact curves are carried on straight past their ends to
  find X, since a small blend can stop before its contact meets its large neighbour's;
* on each face a cubic curve, tangent to both contact curves (Hermite in the face's parameters, its end tangents scaled
  to the chord), joins their ends and cuts the face;
* the corner is the six-sided patch between the three end sections and the three face curves: a transfinite surface
  (`src/eval/Transfinite.ts`, Kato's side-based patch in the ribbon form of Salvi, Várady and Rockwood 2014). Each
  side carries a ribbon, its boundary and the derivative across it: along a blend's end section, the blend's own
  derivative along the edge; along a face curve, the direction in the face's tangent plane square to the curve, the
  way the blends' sections leave the face. The patch interpolates every boundary and matches every ribbon's tangent
  plane, so it is G1 with the blends and the faces all round.
* with curvature-continuous blends (`filletShape : "curvature"`) the corner is G2 as well. Each ribbon also carries
  the second derivative across its side: along a blend, the second difference of its sections; on a face, the face's
  second derivative along the cross direction (its normal part is the face's normal curvature that way). The
  transfinite blends become cubes, whose first and second derivatives vanish across each side, and each ribbon gets a
  second-order term corrected for the side parameter's drift across the side (see `Transfinite`). On a box with
  radii 1, 2 and 3, the corner's normal curvature across its sides stays under 0.1 / r where the neighbours have
  none, against 2.3 to 4 / r for the same corner built G1. The corner is carried by six four-sided bicubic B-spline
  surfaces, the usual CAD form of an n-sided patch: the hexagon is split into six quadrilaterals (a vertex, the
  midpoints of its two sides, the centre), each mapped bilinearly from the unit square and fitted to the patch, so
  neighbours meet along their shared sides to within the fit's tolerance. (A single square mapped radially onto the
  hexagon was tried first: the map's kinks along the diagonals showed up as creases in the fit.)
* the corner stays **flush**: never past the faces it rounds. The patch is a convex combination of its ribbons, each
  carried on from its side into the patch; carried on without limit (to the far side of the hexagon) a ribbon runs
  out past the faces round the corner, and the patch takes a share of it: on a 40 x 28 x 20 box with radii 3, 4 and 5
  the corners stuck out by 0.11 (circular) and 0.17 (G2). Each ribbon gets a **reach** (`Ribbon.reach`): it is
  followed at `reach tanh(d / reach)` in place of the distance `d` from its side, the same to second order at the side
  (so every continuity there stays, G2 included) and never further than `reach`. The longest reach that keeps every
  sample of the patch behind all three faces is found by a scan and bisection; corners that already fit are left
  alone. Both kinds of corner now stay inside exactly. (Shortening the cross derivatives instead, the first fix,
  flattened the patch at its sides and, for G2 corners, let the second-order terms take over: it left 0.04 of bulge
  and tripled the curvature jump across the sides.)
* a circular corner also stays within its **blends' envelopes**: each blend carried on straight past its end section
  (a quarter cylinder, on a box). Behind the faces alone it still stuck out of them by up to 0.22, a visible blob past
  the fillets. The ribbons are first bent in (`Ribbon.third`, a third derivative across each side towards the blends'
  centres, which leaves G1 and G2 at the sides alone), by the least bend, found by scan and bisection, that keeps the
  patch behind the faces and within the envelopes. Where no bend does it without a dent, the corner is held within the
  faces only, with a reach as above. On the box, 7 of 12 edges meet flush corners and the rest stick out by 0.064 at
  most. G2 corners keep the faces-only rule: held within the envelopes as well, their reach had to shrink so far
  that it dented them.

The setback makes the corner a smooth "pillow" in place of the crease a ball corner would need between unequal
blends.
`Transfinite` is general: any n-sided hole bounded by curves with cross-derivative ribbons can be filled with it (n-sided
hole filling, the base of later vertex blends with more edges).

The mitre is found on the blends' meshes (column polylines through the other blend's triangles), so it is as accurate
as the tessellation. A notch's four edges are rounded together: if one corner cannot be built (the fillets would swallow
a rim narrower than two radii), the four stay sharp.

Limits:

* A corner is rounded where two rounded edges that share a face meet a sharp edge, or where three rounded edges meet:
  a ball for one radius and one kind (convex or concave), a setback vertex blend otherwise, including mixed corners
  (a convex fillet flaring into two concave ones, as where a rounded boss's vertical edge meets the fillets round its
  base). More than three edges are left sharp and counted in `report.filletsSkipped`, with the other edges around
  the same corners.
* A rounded edge that meets two sharp ones **runs out** onto the third face there (the vertical edges of a box under a
  sharp top, a slot's rim where it leaves the block, the inside corners of an open tray at the rim). The blend ends
  at its section by that face: each column of the blend where it crosses the face, from one contact curve on the
  first sharp edge to the other on the second, and that section is cut into the face. On a convex edge the face's
  corner outside the section is cut off; on a concave one it is filled in, on the side the rest of the face is kept.
  The third face may be a face of either solid, met at a slant. Where the section leaves the third face's surface
  (a fillet at a narrow step's foot, running off its side into the air) the face would have to be carried on past its
  edge: that is not done, and the edge is left sharp and counted.
* Where contact curves cross beyond a blend's end (two concave fillets round a convex edge, at a boss's base), they
  are carried on straight past their ends to find the crossing, for mitres as for setbacks.
* An own edge that a Boolean's branch ends on (a boss's vertical edge, where it enters the base) is split there; each
  piece is rounded only if it is an edge of the result, and its end is the corner the branches meet at.
* A setback needs room: on a short edge between two corners (a notch top across a thin rim) the two trims can overlap,
  and the edge and its partners stay sharp.
* If the ball does not fit (the radius is larger than the room between the faces), the edge is left sharp and
  counted in `report.filletsFailed`.
* Fillets of nearby edges must not overlap: keep the radius under half the distance between edges, for example half
  the wall thickness for hole edges.
* Sweeps of closed profiles (pipes among them) are fitted on a periodic knot structure in the profile's direction,
  then clamped by knot insertion, so they are as smooth across their seam as anywhere else (the tangent turns by
  about 1e-6 degrees there; a clamped fit left a 0.35 degree crease). Where the seams of both faces cross the contact
  curve at the same point, the section put there is flagged as on both seams.

## Rounding a solid's own edges

`BooleanOptions.edges` rounds edges that the solids already have, between two of their own faces (a disc's rims, a
rod's ends), alone or together with the new edges of a Boolean. `BrepEdges` finds them: a face is a NURBS surface over
its whole domain, so its edges are the sides of the domain that are not seams and do not collapse to a point, and two
faces share an edge where every sample of a side of one lies on a side of the other (refined by Newton's method along
that side). The edge becomes a curve on both faces, like an intersection branch, and goes through the same rolling
ball: the faces' outward normals are their own, and the edge is convex or concave as one face's kept side runs behind
the other or in front of it. Only the contact curves cut the faces (the edge already lies on their sides); the strip
of each face between its side and the contact curve is the region bounded by the contact curve that reaches that
side, and is dropped. Every section shape works (circular, curvature-continuous, chamfer).

`BrepBoolean.evaluate([solid], f => f[0], { edges : [...] })` rounds one solid with no Boolean at all. On a disc of
radius 30, both rims rounded with r = 2 give exact tori (every blend vertex r from its centre circle, to the fit of
the pipe's surface), and remove Pappus's volume to within the chords' sag. Open edges end at the solid's vertices: their end
points are shared (snapped) with the other edges there, so they meet at corners like a Boolean's runs, and the corners
above apply. `BrepSolid.box` with all twelve edges rounded at one radius gets eight ball corners and the volume of the
Minkowski sum of the inner box and the ball (to within the chords, 0.3% low at r = 2); with three radii, setback
corners where they differ; chamfered, flat and faceted corners.

## Shells as operands

A Boolean result's exact shell (`ShellBuilder.fromResult`) can be an operand of the next Boolean, through
`ShellBuilder.solid(shell, mesh)`. Its faces keep their whole surfaces, trimmed to their loops, and its edges join the
branches as cuts. A branch is clipped where it crosses an edge, at the point where the edge meets the branch's other
surface, and the faces keep only what lies inside their trims. So a rounded part can be drilled or united without
rounding it again. See [exact-booleans.md](exact-booleans.md), step A3.

## Point in face

`PointInFace.build(shell, face, tol)` (`src/solid/PointInFace.ts`, #253) gives a face of an exact shell an exact test of
whether a point of its (u, v) parameters is inside it, `PointInFace.inside(index, u, v, tol)`, and the state of a cell
of its grid (inside, outside or mixed: `cell`, `cellAt`, and `region` for a rectangle, conservatively). Nothing uses it
yet: it is meant for the exact view's per-pixel trimming, Boolean classification and picking.

* **Method.** The loops' p-curves are cut into rational Bézier pieces monotone in u and v, sorted into v-intervals and,
  in each, disjoint u-intervals that hold the count of definite crossings of a +u ray and the candidate pieces; a
  candidate is classified by bisection on its parameter (Schollmeyer and Fröhlich, "Direct trimming of NURBS surfaces
  on the GPU", ACM TOG 28(3), 2009). A uniform 16 x 16 grid in front marks the cells no piece passes through as wholly
  inside or outside, so most points take no curve evaluation (after Zhu et al., "Projection-driven grid-BSP tree for
  real-time trimming on GPU", CAGD 119, 2025; their BSP part is left out). The answer is the parity of the crossings,
  so holes, several loops, a seam's two sides and loops along or through the domain's corners need nothing special. A
  gap between two p-curves of a loop, where a loop runs into the pole of a polar parameterisation, is closed by a
  straight piece along the pole's line.
* **Stored form.** Flat typed arrays (`FaceTrimIndex`), indices for references, so they go to a GPU buffer as they are
  (as float32 there: WGSL has no f64).
* **Accuracy.** The answer is exact for points farther than `tol` from the loops, horizontally.
  `test/testPointInFace.cjs` checks it on every face of the primitives and of 507's fixture Booleans against the winding
  number of a dense polyline of the exact p-curves: 10,000 random points and 1,000 points within 1e-9 of the loops per
  face, no disagreement away from the loops, and near them only within the tolerance. It prints the table (and writes it
  as JSON to the file `POINT_IN_FACE_TABLE` names).
* **Limits.** The test answers in the sheet of the parameter plane where the loops lie: a point is not wrapped by a
  closed surface's period (the shell's faces are cut at their seams), and where a p-curve strays past the domain's side
  (fitted near a pole) the region it bounds lies past it too. Loops must not cross. A face whose p-curves are not
  finite is refused: four faces of 507's fixture A, at the poles of its discs, have such p-curves today (a defect of the
  shell's p-curves there, not of this test: #435). A face of a surface closed both ways whose loops wrap a period is not
  handled (none is made today).

## Export mesh

The result's mesh is the one the Booleans work on: a dense grid per face (`BrepFace.divs`), which the intersection
search and the ray classification rely on. What leaves the library is a second mesh, tessellated from the exact shell
within a tolerance (`ShellMesher.mesh(shell, tolerance)`, `src/solid/ShellMesher.ts`; #72, section 1).

* **Tolerances.** `chordal` (mm), the largest distance from a triangle to its face; `angle` (degrees), the largest turn
  of the normal across a span; `maxEdge`. The presets: `print` (0.02 mm) and `view` (0.1 mm, 20°).
* **Edges first.** Each edge is sampled once, and both of its faces use those points: the mesh is closed and manifold
  by construction, without welding. The samples follow the curve's shape, not its knots or where it starts: cut at its
  corners, each piece is taken in equal steps of the integral of max(√(k / (8 tol)), k / angle, 1 / maxEdge) along its
  length (k its curvature), in the fewest such steps whose chords all pass the check at their quarters. The same curve
  written with other knots, or cut at another place (a cone's seam turned, #238), gets the same points, so the mesh's
  volume does not change with it (1770.47 or 1771.5 mm³ by the seam's turn before, within 3e-5 of each other after).
  The chords take half the chordal tolerance: a triangle on an edge also strays by the edge's own tolerance, and with
  the other half it stays within the chordal one.
* **Faces with no edges.** A closed surface on its own (a sphere, a torus) has no loops: its domain's sides are its
  seams and poles. It is meshed over its whole domain, opposite sides sampled at the same parameters so that a seam's
  two sides, and a pole's points, are one vertex each. (Its export mesh was empty before.)
* **Edges beside a seam.** An edge's p-curve running along a side of its face's domain (a seam, a blend's contact
  curve) is put exactly on it only where the edge lies on it in space, within its tolerance. An edge a hair beside a
  seam (a branch along a meridian 1e-5° to 0.01° from it) bounds a true sliver of the face, which is meshed as it is;
  closing it up left the seam and the edge open (#243). Its p-curve is on its own side of the seam: the shell's
  nudge towards the face's side applies only to an edge on the seam itself.
* **Loops that touch themselves.** Where an edge meets another edge of its face tangentially, at a point the Boolean
  left without a vertex on the second (the ends of a bar across a cup, tangent to its rim: #96), a sample of the first
  can fall on a chord of the second, and the face's polygon pinches through the middle of a segment. That chord is split
  at that very vertex, in the edge's own samples, so both of its faces see the split. Only a sample within the tighter of the
  two edges' tolerances of the other curve, and within 1e-6 mm, is used: a tangency pinches to rounding, and no point
  moves further than the shell already allows.
* **Faces.** A planar face is its loops triangulated in its plane, with no inner points. Other faces are triangulated
  (constrained Delaunay) in their parameters, stretched to the surface's lengths: a straight direction (the rulings of a
  cylinder) gets one span, a curved one lines at steps of the sag bound L ≤ √(8 r tol). Then every triangle is measured
  at its centroid and its inner edges' midpoints, against the true distance to the surface, and gets a point where it
  strays further than the tolerance. The measure stops as soon as it is settled (#117): at a point of the surface within
  the tolerance (which bounds the distance from above), or where Newton's steps from the probe's parameters gain less
  than a thousandth of it; a search over the whole face only follows for a probe more than four tolerances off, and a
  triangle between one and four is refined rather than searched for a nearer foot.
* **What it guarantees.** A closed 2-manifold, a shell face (so a persistent name) per triangle, and a deviation
  measured and returned. That deviation is within the tolerance plus the face's edges' own tolerance (edges lie within
  their tolerances of their faces: up to 4e-3 mm at fitted setback corners). The vertices lie on the faces, so the volume
  is biased low on convex parts, by at most the deviation times the area.

Triangles at `print`, against the analysis mesh, and the time to build the shell and mesh it (the lone cylinder gets
98 at `view`):

| Part | `print` | analysis mesh | shell | mesh |
|---|---|---|---|---|
| Lone cylinder, r 3.125, h 6 | 190 | 9,024 | | |
| Box 40 × 28 × 20, edges rounded at 4 (ball corners) | 1,796 | 3,848 | | 0.3 s |
| The same, radii 3, 4 and 5 (setback corners) | 4,376 | 4,164 | 3.2 s | 0.7 s |
| 507 slotted block (B) | 154 | 3,622 | 0.8 s | |
| 507 tube and flange (C) | 672 | 15,358 | 0.6 s | |
| 507 rim and spoke (E) | 1,112 | 2,376 | 1.1 s | |
| Mug, rounded handle | 23,304 | 33,276 | 4.4 s | 3.0 s |

What keeps those down:

* **Density by normal curvature.** A direction's lines are spaced by the curvature of the surface along it (the normal
  curvature), not by its iso-curve's: on a sphere's parallels near a pole the iso-curve turns ever faster within the
  surface, while a chord across the surface sags only by the sphere's radius.
* **Thinning.** The lines of a direction are spaced for the iso-curve that needs most of them; where the others are
  shorter (towards a pole) a grid point within 0.7 of the length a step should have there of one already kept is left
  out. Refinement adds the worst points first, none within half a step of another added in the same round.
* **Projection.** `ShellBuilder.projector` finds its starting sample on a grid of cells, not by a scan of all of them,
  and Newton's method stops once the offset is normal to both tangents to round-off. Alternating projections onto two
  faces, and the mesh's checks, start from the parameters they already have (`hint`), and fall back to the whole face
  only where that is not close enough.

Limits: a ball corner gets about 190 triangles at 0.02 mm, where equilateral triangles at the sag bound would take
about 120. Building the exact shell is still the longer part, a few seconds on a filleted part. Windows cut in a
disc as sectors from its centre one at a time (507's fixture D, `one-by-one-4` and `one-by-one-6`) left four open
edges at the disc's centre until the Boolean fixes of #236 to #266; their print meshes are now closed 2-manifolds
that manifold-3d accepts (test/testEngine.cjs, "manifold print meshes").

## Seams of surfaces of revolution

When both faces are perfectly round about the same axis, their seams can cross a branch at the very same point. The
intersection then returns that point two or three times, each copy flagged for one face's seam, and an unflagged copy
sat on the seam was taken for the wrong end of the domain. `BrepBoolean.cleanSeams` flags every vertex that lies
exactly on a periodic seam and merges repeated vertices, combining their flags. `facePieces` reads which end of the
domain a seam vertex stands for from the first neighbour that is not itself on the seam.

## Coincident faces

Solids placed flush with each other are everyday modelling: a slot through a plate, a boss standing on a face, two
parts sharing a face. Three things make them work.

* **On-classification (regularised set operations, after Requicha).** A region of a face that lies on a face of
  another solid is neither inside nor outside it. Just behind the region, that solid is inside where its face points
  the same way and outside where it points against; just in front, the reverse. The region is a face of the result
  where the expression differs across it, and of all the solids sharing it, the first keeps it. Coincidence is
  decided at the centres of the region's largest triangles, projected exactly onto the other solid's faces
  (`SurfaceIntersect.project`: a grid seed, then Newton).
* **Sides lying on faces.** When a side of one face's domain lies on the other surface along its whole length (a
  tube ending on a plane, a box's edge on another box's face), the meshes touch along an edge and their intersection
  breaks up. `SurfaceIntersect.sidesOn` gives that branch exactly (the side, sampled, and its projection), and the
  pieces found along it are dropped. A cut that lies along a face's side gives that side its points (the grid nodes
  inside it are left out), and the face across that edge of the same solid gets the same cut, so the three faces
  that meet there share their vertices.
* **Stretches of sides on faces.** `sidesOn` finds runs, not only whole sides: a box's edge lies on a wider
  cylinder's cap only between the points where the cap's rim crosses it. The run's ends are found by bisection. Where
  a side of B lies along the same run too (two tubes end to end), the faces meet edge to edge and no branch is made.
  When the two sides match end to end, the pieces the meshes found along them are dropped too; when one covers only a
  stretch of the other (a box flush with a wider box's edge), they stay, and cut the longer side where the shorter
  one ends. A run at a side's end is kept however short it is (a turned box's corner just past another box's side
  leaves a run a fraction of a step long), and the branches made from sides are never dropped as too short to reach
  anything (#239).
* **Sides that are the same curve share their points (#94).** Where two faces meet edge to edge and no branch is
  made (a rim standing on a disc of its outer radius), each would keep its own grid along that side: the disc's 64
  divisions round, the tube's 32, which do not meet. Both now get a cut along the side, at the finer grid's points
  (`BrepBoolean.coincidentSides`). Two boxes of equal footprint stacked, or two cylinders of one radius, closed only
  because their grids happened to match. And a cut whose parameters lie on a side of the domain to rounding (1e-17
  off, as where a T's bar ends flush with its stem) is put exactly on it, so that it counts as a cut along that side
  and the face across the edge gets it too.
* **Trimmed faces flush with others (#104, #101).** A solid made from a shell (an extrusion, a revolved profile)
  has trimmed faces: a cap is a plane that runs on past its outline. Three things follow. A region lies on another
  solid's trimmed face only inside that face's trims, so the part of a cap beside a layer stacked on it is not taken
  as covered. A branch that runs along an edge of the solid (where a layer's side meets the cap below, along the
  layer's bottom edge) takes that edge's points between its ends, with the edge's parameters on the shared face and
  its own projected onto the other, so the cap's cut and the layer's edge share their vertices; a run along a trim
  counts as inside it. Where four faces meet (the layer's edge crossing the rim of the cap it stands on), a point
  found from one pair of faces goes into the other pair's branches too, and a branch ending within snapping distance
  of it ends there exactly. Segments parallel to rounding never cross, so a branch beside an edge it runs along
  gives no spurious crossings. Stacked squares, a turned square on another, a bar on a hub and a T plate of two
  extrusions all close with their exact volumes (test "507 regressions", G).
* **Edges along edges (#104).** A hub standing on an arm's round end of its own radius meets the arm edge to edge:
  the arm's wall meets the hub's bottom only along the rim, and the meshes give that branch in broken pieces. A
  branch lying along an edge of a solid made from a shell on one face, and along an edge or a domain side on the
  other, is dropped: no face is cut there. The hub's rim runs along the arm's round edge, then on across its top: the
  arm's vertices that lie on a branch are put into it, so its runs end there, and each stretch of a branch between
  its corners (seam points among them) that lies along an edge takes that edge's points. Lying along a curved edge
  allows for the sag of its chords, as `traced` does.
* **Runs ending on a seam (#121).** A run of a branch on a periodic face ends where it meets another branch, and that
  point can lie on the face's seam: an arm's hole on a hub's bore, the hole's side two halves that meet at the bore's
  seam. Its parameter there is either end of the domain. A piece ending on the seam takes the end its neighbour is
  nearer, so it doesn't run back across the whole face. An arm halfway up a bored hub, and a boss over a plate's hole,
  close (test "507 regressions", I).
* **One circle found three times (#121).** A pulley turned from a profile stands on a bored hub, its bore over the
  hub's, the hub's borer reaching 1 into the pulley's bore. The pulley's bore meets the hub's top, the pulley's bottom
  meets the hub's bore, and the hub's top meets its bore all round one circle. Each is a separate loop, sampled its own
  way, and the faces meeting round it did not share their vertices. A loop with no corners that lies all along others
  takes the points of the finest of them, projected onto its faces, with its seam points flagged again (a loop whose
  points would miss a seam it crosses keeps its own). The pulley on its hub closes (test "507 regressions", J).
  Every crossing counts: a bored boss on a bored disc, its bore starting inside the disc, has its bore's circle on
  the disc's top, which is parametrised round the disc's axis, so the circle crosses that face's seam twice. The
  finest loop had a point on one crossing only, and the loop took it anyway (#133 A). A loop now takes another's
  points only when each step that wraps round a periodic direction has a point on the seam (test "507
  regressions", L).
* **Branches along a coarsely sampled curved edge (#133 B).** A boss whose cap is flush with an extrusion's cap,
  over or under a small hole of it (r 1.4), left the union open. The hole's rim is sampled a sixteenth of a turn per
  chord, and its chords sag from it by about 5 % of their length, the allowance for a point to lie along a polyline.
  The boss's cap meets the hole all along the rim, but its branch's points, on the true rim, missed that allowance,
  so the branch did not take the rim's points and the faces did not share their vertices. A branch's point now also
  counts as on an edge when it lies within eps of the face's surface at parameters interpolated between two of the
  edge's samples (test "507 regressions", M).
* **Curves of two solids along each other (#166).** Five closed 507 parts exported open. Two rings of one profile
  stacked, or a wall on a base plate with its sides flush, have their walls in one surface, and the lower one's top
  edge is the upper one's bottom edge. Each edge was sampled for its own solid (134 points against 133), and the
  walls' meshes did not share their vertices at the joint. Edges of two solids made from shells now take each other's
  points where they run along each other (within their chords' sag, measured on one of their faces, and parallel to
  them). The edge also lies in the other solid's cap plane. `edgesOnFaces` made a branch from it there, since the
  check that the edge ran along an edge of that face too allowed no sag; that check now allows for it. A jaw and a
  boss with flush caps, bored through, had the bore's tube meet both caps' planes on one circle, found twice. The
  second was dropped as traced by the first, but the first lay outside its cap's trims, so neither cut the tube. A
  branch now traces another only with the runs it keeps. A pin across a bar's end, its cap flush with the bar's side
  and its centre on the bar's end edge, has the bar's edge run along the cap's diameter, through the pole of the cap's
  parameters. The projection onto the cap stuck at the pole, where Newton's step is singular, and split the diameter
  in two with a gap. The projection now starts again just off a pole, round it, and keeps the nearest point. The
  fifth, a lever whose bore stands on a bored ring's, had its bore's rim sampled 7 and 11 points round: a solid made
  from a shell sampled its edges by their length against its size, and a small arc of a long lever got a few chords,
  against the fine branches along it, and the slivers between them did not mesh. An edge is now sampled by its turn
  too, at most a 32nd of a full turn per chord. The five close with their volumes (test "507 regressions", N to R,
  from test/fixtures/export-open).
* **Crossings of curved edges (#123).** Where a branch crosses an edge of a solid made from a shell, the crossing is
  found on the edge's polyline, so on a chord, a sag inside a curved edge. Where the three faces meet there
  transversally, the point is then put onto all three by Newton. The branch along the third face (an upright's side
  meeting a foot's rounded corner, when the two share their bottom plane) ends at that exact point, and so does the
  crossing. A point that does not settle within a quarter of the chord (the edge's faces meeting tangentially, as a
  blend and a face it rounds) keeps the chord's. An upright on a foot with rounded corners closes, with its exact
  volume (test "507 regressions", H).
* **Edges flush along part of their length (#123).** An upright made as an extrusion stands flush with its foot's
  side, which turns into the foot's corner arcs before the upright's edge ends. The branch of the upright's side and
  the foot's bottom plane runs along the upright's bottom edge, but keeps only its runs inside both faces' trims:
  past the foot's corner it is gone. So an edge of a solid made from a shell always cuts its own face, whichever
  branch runs along it, and a vertex of one solid lying inside an edge of another (the foot's corner on the
  upright's bottom edge) becomes a vertex of that edge too, so the edge and the branches through the vertex share it.
* **Branches along each other for a stretch (#120).** Two pockets of one depth cut through a plate's bottom, which
  overlap with a side of each in one plane (squares in a row, say), give each side a branch with the plate's bottom,
  and the two run along each other where the sides overlap, each sampled on its own. The bottom took the points of
  both and the side kept across the overlap only those of one, so the result was open there. Each of two branches on
  one face takes the other's points along the stretch they share (two neighbouring points of one on the other), so
  both have them all. Overlapping pockets, rotated or in a row, close with their exact volume (test "507
  regressions", K); a slot cut as a run of overlapping pockets closes too. (Rotated pockets, whose floors share a
  plane but whose sides cross, closed with #123's edges flush along part of their length.)
* **Two samples of a stretch within snapping distance (#284).** A countersunk hole (a bore united with a cone whose
  top lies in the bore's end cap plane) whose caps straddle a window's rounded corner: the bore's cap and the cone's
  top, coplanar, cross the corner's face along one line, and their two branches with it lie along each other. Each
  takes the other's points along the stretch, but not a point within snapping distance (50 weld tolerances) of one of
  its own, and two samples traced each on its own can fall that close (1.2e-4 mm apart, on the batten bracket at
  t = 6): the corner's face had both, the bore's cap only one, and the union was open there. Of two such samples, the
  later branch now takes the earlier one's in place of its own (an inner sample of its branch alone, not an end, a
  corner or a point on a seam; never on a trim, a branch along an edge of a solid made from a shell): both branches have the same points along the stretch. Nothing is welded:
  both samples lie on the same exact line, and only one of them is kept. Test `testBattenBracketBoolean.cjs`, fault 2:
  the bracket's profile less its window and four holes closes at t from 2 to 8, kd = 0.4, rw = 2, L = 50 and 60, with
  its exact volume against the closed form to 1e-6.
* **A branch just beside a straight edge (#284).** A branch that runs along another one on the same face cuts that
  face once (two coincident faces crossing a third). "Along" allowed each point 5% of the other's segment, for the arc
  between its samples. An edge of a solid made from a shell is the image of the straight segment between its samples
  in its face's parameters, so the arc's way off its chord is known there: the distance from the chord's middle to the
  image of the parameters' middle, which is nothing on a straight edge. Against such an edge a point now gets only that
  (plus the snapping distance). On the batten bracket at alpha 137 the slot's rounded end passes the window's corner's
  tangent line by 1.7e-3 mm: its branches with the corner, 0.13 mm long, lay within 5% of the straight edge between the
  corner and the window's side on the brace, counted as running along it, and the corner's face was not cut where the
  slot's faces were. Test `testBattenBracketBoolean.cjs`, fault 3: the profile less its window, slot and end corners
  closes at alpha 90 to 150, with its exact volume against the closed form to 1e-6.
* **Short runs along an edge (#120).** Three pockets along an arc, each overlapping the next: where the third one's
  floor meets the first one's side, two corners (the second's and the third's edges crossing that side) lie close
  together, and the branch of the first one's side with the third one's floor has a run of two points between them,
  along the side's top edge. A run of two points along a trim did not count as inside it (a chord between two
  crossings of a straight trim by a curved branch lies along it too), so it was dropped and the sliver of floor it
  bounds went with the region beside it. Such a run now counts when the branch's points on either side of it lie on
  the trim too. Two more things go wrong in such a slot. A corner put into an edge of a solid made from a shell
  can land a hundred-thousandth from one of the edge's own samples, which the branches along the edge on other faces
  do not have: a sample within snapping distance of its curve's next or previous point, and in no other curve, is
  dropped. And two pockets' sides crossing at a shallow angle have samples near the crossing within snapping
  distance of both: branches only share points along a stretch where they run parallel (to 1e-3), not across one
  another. Test "507 regressions", K, checks slots of three, four and eight pockets on an arc against their exact
  volumes (the union's area by inclusion and exclusion, the squares' overlaps clipped exactly).
* **Edges lying in a face over a few hundredths (#120).** In a denser slot (each pocket overlapping three on either
  side), an earlier pocket's edge crosses a later pocket's floor only near its corner, over a few hundredths of a
  millimetre: shorter than the intersection's grid, so the branch of the earlier pocket's side with that floor was
  not found, and the corner was cut off. An edge of a solid made from a shell that lies in a face of another solid
  (its one face flush with it, the other across it) now cuts that face wherever it runs inside the face's trims,
  as a branch made from the edge's own points, unless the intersection found one there already or the edge runs
  along an edge of that face too. Test "507 regressions", K, checks a slot of 13 such pockets against its exact
  volume. Three walls meeting within snapping distance of one line (2e-4, a slot whose spacing happens to put one
  pocket's side through the crossing of two others') are still out of reach.
* **Bores that line up (#104).** A borer standing above a bored hub, under an arm whose hole lines up with the bore,
  has its end cap meet the hole's wall along a rim of the same radius. That wall is a face of a solid made from a
  shell: closed, but cut at its surface's seam, so it is not periodic. A branch across the seam of a closed surface
  still gets its seam point, and where the rim lies on the wall Newton has no isolated crossing to find: the point on
  the seam at the estimate is taken, if its projection lands on the other surface. A vertex put into a branch between
  two points on one isoline (the seam's trim, on its own side) stays on that isoline, since parameters copied from
  another branch may name the other side of the seam.
* **Branches along one curve do not cross (#92).** A countersink's cone meeting its hole exactly in the plate's top
  plane gives three branches on one circle: plate and cone, plate and hole, cone and hole. Their chord polylines cross
  each other at shallow angles all along it, and each crossing was taken as a point where three faces meet. Two
  branches of which one lies along the other (allowing for the chords' sag) are not searched for triple points.
* **Surfaces that coincide over an area are not intersected.** Two copies of one cylinder (each window of a wheel
  bringing its own hub) would have meshes crossing everywhere, at great cost and with nothing to find.
  `SurfaceIntersect.coincide` looks for a 2 by 2 block of samples of one surface lying on the other with parallel
  normals (a line of contact holds none); such a pair only has its sides on each other (`sidesOn`). For this to hold,
  copies must be the same surface: a cylinder is an exact rational one, not a swept approximation.
* **Broken branches are traced again.** Where both grid meshes put vertices on the branch (a bore at exactly half a
  coaxial cap's radius), their intersection breaks into pieces that end inside both domains or overlap. A branch ends
  only where it leaves a domain or closes, so such pieces are only seeds: the branches are traced again from their
  points by marching (Barnhill and Kersey), each once.
* **One cut per curve.** Two coincident faces crossing a third face (a boss's cap on a box's top, both crossed by a
  bore) give two branches along the same curve. The third face is cut by the first of them only. A branch lying
  along a stretch of another (a pin's cap crossing a window's wall only where it overhangs) does not cut that face
  either.
* **Cuts reach the face's edge.** An open cut ends on the edge of its domain or on another cut. An end refined to a
  hair inside the edge is put on it, and an end at a pole (the centre of a cap) takes its neighbour's parameter there,
  so that no sliver triangle bridges the cut. A cut that runs through a pole (a diameter of a disc) is split there into
  two cuts that each end at it. Regions are joined across the tessellation's own edges, not by welded points, so two
  cut points close enough to weld do not join the regions on either side.
* **Cuts a hair from the side.** A cut point within the weld tolerance (in space) of a side of the domain, or of a
  seam, is on it: it would be the same vertex as the side's point (a branch beside a seam turned 1e-9°, #233).
* **Twins at a pole.** Next to a pole, a pole node on each side of a cut running into it can give two triangles of
  the parameter plane that are one flat triangle in space, facing both ways (`FaceTessellation.twins`). Where both
  sides are kept the two cover nothing and are dropped; where the cut keeps one side only (a plane through a cone's
  seam meridian, cutting its tip disc along the seam, #233) the one kept closes the disc against the plane, and stays.
* **Cuts along a seam.** A cut lying along a face's seam (a branch in a plane through the axis of a surface of
  revolution, along its seam meridian) bounds the face on both sides of the seam: the boundary nodes on both sides
  take its points, so the mesh on either side meets the neighbouring face at the same vertices (#233).

The test "BrepBoolean degenerate configurations" runs 25 such cases (flush slots, notches, pockets, equal solids,
boxes touching at a vertex, bores through a corner or along an edge, bosses, stacked cylinders, counterbores): each
is closed, with the exact volume, and a tangent cylinder keeps its volume and is reported. Before this work, 21 of the
25 failed.

## Proving that no branch was missed

`IntersectionCertificate.check(A, B, curves)` proves, or fails to prove, that `curves` holds every branch of the
intersection of two surfaces, closed loops included. It follows Sederberg and Meyers ("Loop detection in
surface patch intersections", CAGD 5, 1988), with Sinha's theorem as above:

1. Both domains are split into cells (4 × 4 by default). Each cell is cut out of its surface exactly, as rational
   Bézier patches, by knot insertion. Its control points bound it: their box contains the cell.
2. Each cell gets a **rigorous normal cone**. The numerators of the rational partial derivatives,
   `w P_u − w_u P` and `w P_v − w_v P`, are polynomial patches whose Bézier coefficients come from products of
   Bernstein bases; every normal of the cell is a positive combination of the cross products of their coefficients.
3. A pair of cells whose boxes are apart cannot meet. A pair whose cones (and their opposites) are apart cannot
   have parallel normals, so by Sinha's theorem no closed loop lies inside it: every branch through it crosses an
   edge of one of the two cells. Those crossings are computed (each isocurve against the whole other surface, once)
   and each must lie on a given curve. One that does not is reported in `missed`, as a start point on the branch.
4. Any other pair is split, the cell whose normals turn most first, up to `depth` times. A pair still undecided is
   counted in `unresolved`: the surfaces may be tangent there, or a loop smaller than the cells may hide there.

The result is `proven` only when nothing is unresolved and nothing was missed. Cells round a pole (a cap's centre)
have wide cones however small they get, so pairs may be split 8 times by default. A cell already less than half the
size of the other is not split again; the other one is, until the boxes part.

A cell is computed once (#488). Its box is made with it, its normal cone only when a pair needs it, since most pairs
part by their boxes alone. Its four children are kept, and the cells of a surface are kept with the surface (a weak
map keyed by the surface, then by the cell's bounds), so the pairs of faces of one Boolean that share a surface share
its cells. Splits are halves of the grid's cells, so the counts are exactly those of computing every cell again; on
the vine column the certificate went from 98 s to 15 s on one machine (the cloud's), with the same counts on every pair
of the editor's samples and of the reference models below. The cells live as long as the surface object, and a cell
whose boxes always part keeps its Bézier nets until then (4,296 cells on the vine column). The cache assumes that a
`NurbsSurfaceData` is never changed in place: one changed after a certificate would get the old boxes and cones back,
and could be proven wrongly. Make a new surface instead.

With `certify: true`, `BrepBoolean` runs the check on every pair of faces whose boxes meet, and reports
`report.certificate`: the pairs, how many are proven, and the others with their counts. A model document with
`certify: true` passes it on, and its verdict notes either that every intersection is proven complete or how many
pairs are not. The test suite runs it as a gate on reference models, and every pair is proven:
- the mug's union: 3 pairs;
- a filleted boss: 3 pairs;
- a shelled and rounded tray: 4 pairs;
- slot rims: 8 pairs.

The shelled mug is proven in all 20 pairs, but that takes 20 s (its offset surfaces have many spans), so it is not
in the suite. A plane through a cylinder or a
sphere is proven complete in about 0.15 s. Dropping the curve reports start points all around it. A sphere grazing a
plane (a loop of radius 0.014) is not proven, with or without that loop: the normals there are nearly parallel by
nature, which is the honest answer.

## How it is checked

* The intersection points lie on both surfaces to about 1e-9 (`report.maxCurveError`).
* Two rods: the common volume agrees with numerical integration of the exact solids to within the tessellation's
  chord error. Inclusion-exclusion holds as well: |A| + |B| = |A ∪ B| + |A ∩ B|.
* The genus and volume of every result agree with manifold-3d's own mesh boolean of the same tessellated operands, to
  within 0.02%. manifold-3d accepts every result as a valid manifold.
* The mug is genus 1 (the handle). The pierced vessel is genus 18 (one per hole).
* Rods crossing at the end of one rod: every branch crosses the edge between wall and cap. Union, intersection and
  difference are all watertight and agree with manifold-3d.
* Rim notches: branches meet at triple points. The result is watertight, and manifold-3d agrees on its genus and
  volume.
* **Fuzz test** (`scripts/fuzz-booleans.mjs`, #250, not part of `npm run check`: about 3 s to a minute a case).
  Two solids from a library of ten (box, slab, cylinder, disc, sphere, cone, torus, capsule, a groove section, a
  pointed cone) are posed against each other by a seeded generator: at random, and at the poses that break kernels
  (axes and multiples of 15°, 1e-7° and 1e-4° off them, faces flush). Each case runs union, common part and both
  differences, in both orders where it matters, and passes when none throws or is visual, every result and print mesh
  is a closed 2-manifold, and the exact volumes (`Graph.massProperties`) keep inclusion-exclusion and
  V(A − B) = V(A) − V(A ∩ B) to 1e-4 of the larger operand. Failing cases are written as graph documents
  (`--out`), and `--replay` runs one again. Known gaps it reports today: a sphere's and a capsule's exact shell (one
  face closing on itself) have no measurable mass, and a cylinder's exact volume is 1e-4 short.

## Limits (next steps)

The plan for the largest one, Booleans whose operands are themselves results (a rounded solid drilled, two rounded
parts joined), is [exact-booleans.md](exact-booleans.md).

* **Branches through a vertex of a solid.** A branch may cross an edge between two faces, and two branches may cross
  inside a face. A branch that passes exactly through a corner where three faces of one solid meet is not handled.
* **More than two branches crossing at one point** (four or more faces meeting) is not handled in general (branches
  of one pair of faces crossing where the faces touch are, above, #240). Where
  branches end at a point another passes through (a cone's flat tip on a sweep's floor, the end cap's rim through
  the tip's centre), the one passing through takes that point, within the snapping distance, and a branch that runs
  into a pole of its face's parameters (a disc's centre) ends at the pole when it lies on the other face (#163).
  Otherwise a branch reaching a pole passes through it: a branch found only up to a disc's centre counts as broken
  and is traced again, and the tracer steps past the pole by projecting the point it aims at (#233).
* **Tangent faces.** A branch along which the two faces' normals stay parallel (a cylinder lying on a plane) is a
  line of contact, not of crossing. It is left out of the branches and counted in `report.tangentContacts`. The two
  solids then touch along that line: the volume is right, but the result is not a manifold there (it is not, in
  exact arithmetic either), and the Model verdict calls it visual. Near-tangent pairs that do cross are traced as
  usual. "Parallel" means a sine below `SurfaceIntersect.TANGENT_SINE` (1e-4): a point refined to 1e-9 on two
  tangent faces has normals that far apart. At a degenerate point of a face (a disc's centre, a cone's apex), where
  dS/du x dS/dv vanishes, the normal is the limit from inside the face, not rounding noise: a cone's flat tip lying on
  a groove's floor, its centre on the line of contact, touches the floor there and does not cross it (#232). A seam
  whose faces meet at a sine below `TANGENT_SINE` does not vote on a region's side either.
* **Topology is certified on request, not by default.** Broken-up branches are detected (an end inside both domains,
  a piece lying on another, after Barton, Elber and Hanniel's single-component count, or a piece that turns straight
  back on itself, which the meshes' intersection produces where they cross at a grazing angle) and traced again. A
  branch whose two ends lie on sides of a domain stays open even when its ends are closer than a mesh edge (a narrow
  notch across a rim). The meshes may stop such an arc short of the rim, with neither end on a side yet: ends more
  than two steps apart close a branch only if extending it at both ends, by less than half the gap, does not reach a
  side of a domain (#95; the wrong loop's closing chord cut across the notch's wall, and a notch on the disc's seam
  failed to place its seam crossing). Whether an end lies on a side is read at the meshes' last point, refined, even
  where that point is not kept for being within a fifth of a step of the one before it: the batten bracket's window
  has corners rounded by 1 mm, each meeting the profile's caps in an arc 1.9 mm long, against cap cells 7.6 mm across
  at L = 140. The arc's end on the corner's side was dropped that way, the arc was taken for a loop, neither cap was
  cut, and the difference opened from L = 120 to 190 (#284, test `testBattenBracketBoolean.cjs`). A polyline that
  comes back to its first point is a loop, and its end is read at the last point kept, as before: the copy of its first
  point, refined onto a cylinder's seam, would otherwise open two equal cylinders' ellipses (#240).
  `certify: true` (a Boolean option, or a model document's flag) runs `IntersectionCertificate.check` (below) on
  every pair of faces that meet. It is off by default because it costs a fraction of a second per pair. Pairs it
  leaves unresolved, near tangency, are where a missed loop could still hide.
* **An edge whose chord crosses a face its exact curve misses (#284).** The faces of a solid made from a shell are
  trimmed by the polyline of their edges' samples in their parameters, and the face's boundary between two samples is
  the image of that chord. Where another face passes between a curved edge and its chord, the two disagree. On the
  batten bracket at alpha 144 (the full sample of PR #285, defaults otherwise), the slot's top meets its rounded end
  along an edge sampled every 0.44 mm, 0.009 mm off its chords, and that edge passes 0.004 mm outside the rim of
  screw J's countersink top: the chord crosses the top, the exact edge does not. The chord's point, kept where
  Newton's method on the three faces finds their meeting point outside the top's face, became a corner on the top,
  and the top was not cut there, so the part opens. Dropping that point instead leaves the stretch of the slot's top
  between the chord and the exact edge, where the countersink's side crosses it, outside the top's trims, so the
  part opens all the same. It needs a face's boundary that follows its exact edge, not its chords. 143.5, 143.8,
  144.2 and 144.5 close, and so does every whole degree from 90 to 150 but 144.
* **Small loops** are found from collinear normal points. The normal cones that select their candidate cells are
  sampled; the certificate's cones are rigorous, and could replace them.
* **Every face is trimmed NURBS.** Blends and corner patches are faces like the operands' faces: `cornerUV` gives
  each of their triangles its corners' parameters, and `loops` bound them. A closed blend is lofted through its
  sections, which are its isocurves, so its vertices lie on it to rounding; an open blend's trim points lie between
  its sections and are within 4e-9 of its loft. A ball corner lies on its sphere, placed so that the corner crosses
  neither its seam nor a pole. A setback corner's six parts are B-splines fitted to its exact transfinite patch to a
  thousandth of its radius, and its vertices are within that of them (`patchXY` still gives the exact patch).
* **Trim curves are polylines** in `TrimmedFace.loops` (dense, in `(u, v)`). `Step.write` fits exact 3D edge curves
  for export (see [step.md](step.md)); p-curves are left to the reader.
* **Narrow fillets meeting a sharp edge.** A blend that ends in a mitre at a sharp edge (a rim notch filleted with the
  rim left sharp) can overlap its neighbour there when it is much narrower than the tessellation of the faces around
  it (a 0.2 mm fillet on a notch meshed in millimetre steps).
* **Speed.** Classification casts rays against the whole tessellation of each other solid. A bounding volume
  hierarchy would make it scale to many tools.
