# A foundation library of geometry functions and nodes: what the literature and practice say

Research for the foundation library: the hundreds of small, tested, documented functions that visual programming
systems are built from (points, curves made from points in many ways, arcs, tangents, offsets, divisions, copies,
joins, random placement, Voronoi, lists and lacing). It surveys what the main systems offer, the literature behind
each family of operations, and what this library already has. It ends with what the library needs underneath
(types, lists, randomness, docs and tests) and an order of work. The tracking issue, #174, has one sub-issue per
section (#175 to #191).

Sources are cited inline (author, title, venue, year). Product behaviour is from each product's documentation where it
was checked (the Grasshopper Primer, the McNeel wiki, grasshopper3d.com, the Dynamo Primer, the Blender manual);
component names not found in those pages come from working knowledge of the products and are marked "(unchecked)"
where a detail matters.

The library serves three users, and every function is meant for all three:

* **Code**: a pure function in the kernel (`eval`, `geom`, `solid`), on plain data, usable from TypeScript and from
  other projects (507 among them).
* **Graph documents and the editor**: a node in `Graph.REGISTRY`, with typed ports, a schema, a preview, and a place
  in the palette.
* **The catalogue** (#148): objects built from these nodes, found by what they are and how they are made.

## 1. What this library has today

A first inventory, from the code (`src/eval`, `src/geom`, `src/solid`) and from `Graph.REGISTRY` (111 node types).

**In the kernel, as functions**:

| Family | Has | Where |
|---|---|---|
| Curves from points | polyline, interpolation through points (any degree, chord-length), periodic interpolation, least-squares approximation, rational Bézier, NURBS from control points, knots and weights | `Make.polyline`, `Make.rationalInterpCurve`, `Fit.curve`, `Fit.periodicCurve`, `Fit.approximateCurve`, `NurbsCurve.byKnotsControlPointsWeights` |
| Conics | arc (centre, axes, radius, angles), ellipse arc, circle | `Make.arc`, `Make.ellipseArc`, `geom/Circle`, `geom/Arc`, `geom/Ellipse` |
| Analysis | point and derivatives, closest point and parameter, arc length, parameter at length, knot multiplicities | `Eval`, `Analyze` |
| Division | split at a parameter, divide by equal arc length or by a length | `Divide` |
| Modify | reverse, knot insertion and refinement, degree elevation, Bézier decomposition, affine transform, unify knot vectors | `Modify` |
| Intersection | curve/curve, curve/surface, polyline/polyline, segment/plane, planes, three planes, meshes | `Intersect` |
| Offsets | curve offset in a plane (sampled, refitted to a tolerance), polyline offset with mitres, planar regions offset exactly (lines, arcs; cubics by Tiller–Hanson), with gaps at corners filled by arcs | `Offset.curve`, `Offset.polylineOffset`, `ProfileOffset.region` |
| Frames | rotation-minimising frames along a rail, fold measure | `Sweep` |
| Fairing | energy-minimising fairing of curves and surfaces | `Fair` |
| Surfaces from curves | extrude, revolve, loft, sweep (one and two rails), pipe, four-point, boundary, plane, transfinite n-sided patches | `Make`, `Sweep`, `Nodes`, `Transfinite` |
| Planar profiles | lines, arcs, ellipse arcs, NURBS segments, joined into closed profiles; a library of profiles (polygons, stars, rounded polygons, hearts) | `Profile`, `Profiles` |
| Triangulation | constrained Delaunay with exact predicates | `eval/Cdt` |
| Fields | implicit solids, TPMS lattices | `Implicit` |

**In the graph and the editor**: numbers, expressions and math nodes, primitives (the catalogue of solids),
transforms, Booleans, round, shell, offset, freeform revolve, pipe, prism and vessel, profile extrude, revolve and
sweeps, switches, components, looks. **Only numbers and solids are wires.** Points, vectors, planes, curves and
surfaces are not types of the graph; a curve lives inside the node that uses it, as functions of `t` or as JSON
(docs/visual-programming.md, "Not yet"). There are no lists, so no lacing, and no randomness.

So the kernel already holds a fair share of the mathematics; what is missing is mostly (a) the many constructions
people reach for every day (arcs by three points or tangent to curves, tangent lines, fillets of curves, blends,
divisions by count or distance, arrays, random placement, Voronoi) and (b) the graph's types and lists that let them
be wired.

## 2. What the systems offer

### Grasshopper (Rhino)

The reference for this work. About 500 components ship with Grasshopper, by its primer's own count (Grasshopper
Primer, 3rd edition, Mode Lab, 2015, "Index of components"), in tabs that are a useful map of the domain:

* **Params**: geometry containers (point, vector, plane, curve, surface, Brep, mesh, field) and primitives (number,
  integer, boolean, domain, colour, text), inputs (slider, toggle, value list, graph mapper, gradient).
* **Maths**: domains (construct, divide, remap, bounds), operators, expressions, trigonometry, matrices,
  polynomials, time.
* **Sets**: lists (item, length, shift, reverse, sort, split, weave, dispatch, cull, insert, replace, shortest and
  longest list, cross reference), sequences (range, series, Fibonacci, random, jitter, duplicate, repeat), trees
  (graft, flatten, simplify, flip matrix, path mapper, explode, entwine, prune), sets (union, difference, member
  index, delete consecutive).
* **Vector**: points (construct, deconstruct, distance, closest point, pull, project, sort, cull duplicates,
  populate 2D/3D/geometry, barycentric, cylindrical and polar points), vectors, planes (construct, align, fit,
  plane through three points, adjust, rotate), grids (square, rectangular, hexagonal, triangular, radial), fields
  (point and line charges, spin, evaluate field, field lines).
* **Curve**:
  * *primitive*: line, line SDL, line from four points, fit line, tangent lines (external, internal, any), arc, arc
    3Pt, arc SED (start, end, direction), modified arc, tangent arcs, BiArc, circle, circle 3Pt, circle CNR,
    circle tangent to two and to three curves (TanTan, TanTanTan), circle fit, incircle, in-ellipse, ellipse,
    polygon, rectangle, rectangle 3Pt;
  * *spline*: interpolate (with end tangents, with parameters), kinked curve, NURBS curve, NURBS curve PWK (from
    points, weights, knots), polyline, polyarc, catenary, blend curve (G0 to G2, and through a point), tween
    curve, curve on surface, iso curve, geodesic, sub curve, knot vector;
  * *division*: divide curve (by count), divide length, divide distance, shatter, contour, dash pattern, curve
    frames, perpendicular frames, horizontal frames;
  * *analysis*: evaluate, closest point, length, curvature, curvature graph, discontinuity, control points, end
    points, planarity, closed, point in curve, polygon centre, deconstruct arc;
  * *util*: offset (and offset on surface, loose offset), fillet (at a parameter, by distance, all corners), join,
    explode, extend, flip, seam, rebuild, simplify, smooth polyline, reduce, fit curve, project, pull, region union,
    region intersection and region difference, curve Boolean, polyline collapse.
* **Surface**: extrude (linear, along, to point), loft, sweep1, sweep2, pipe (and variable), revolution, rail
  revolution, network surface, edge surface, ruled surface, sum surface, patch, surface from points, four-point,
  boundary surfaces, offset surface; analysis (evaluate, closest point, area, volume, curvature, deconstruct Brep);
  util (divide surface, isotrim, cap holes, split, flip, fillet edge).
* **Mesh**: triangulation (Delaunay mesh and edges, Voronoi, Voronoi 3D, Voronoi cell, convex hull, proximity 2D and
  3D, quad tree, oc tree, metaball, facet dome, substrate), primitives, analysis.
* **Intersect**: mathematical (curve | plane, line | plane, plane | plane, Brep | line), physical (curve | curve,
  curve self-intersection, multiple curves, Brep | curve, Brep | Brep, collision one | many and many | many), region
  (trim with region, split with Brep), shape (solid union, difference, intersection, region union, boundary volume).
* **Transform**: euclidean (move, rotate, rotate axis, rotate 3D, orient, mirror), affine (scale, non-uniform
  scale, shear, project, rectangle mapping), array (linear, polar, rectangular, box, curve), morph (box morph,
  surface morph, twisted box, bend, stretch, map to surface, point deform, flow along curve).

Its plug-in ecosystem shows what users want beyond that: Kangaroo (D. Piker; a physics solver for form finding),
Weaverbird (G. Piacentino; subdivision and mesh operators), LunchBox (N. Miller; panels, structures), Pufferfish
(M. Plagge; tweens, blends, shape morphing), Anemone (loops) and Heteroptera (data tools) (unchecked beyond their
names and authors).

### Dynamo (Revit, Civil 3D)

Nodes organised by type, `Point.ByCoordinates`, `Curve.PointAtParameter`, `Circle.ByCenterPointRadius`: the
library is the type's methods, which makes it discoverable. Its list handling differs from Grasshopper's: lacing
per node is *shortest list* by default, or *longest list*, or *cross product*; an input typed `Point[]` takes a
whole list per call, while `Point` is matched item by item (Dynamo Primer, ch. 6, "Designing with lists"). Nested
lists are handled with `List.Map` and `List.Combine` and, in DesignScript, with replication guides (`<1>`, `<2>`)
that say which input varies along which axis of the result.

### Blender Geometry Nodes

Built round **fields**: a node such as *Set Position* takes a function evaluated per element of a geometry
(per point, edge, face, corner, curve or instance), not a list (Blender manual, "Fields"). *Distribute Points on Faces* places points at random by density, or by Poisson disk (a minimum
distance), with a seed (Blender manual, "Distribute Points on Faces"). Instancing (*Instance on Points*, *Realize
Instances*) is how copies are made. Curves are first-class (*Curve Line*, *Arc*, *Bézier Segment*, *Quadrilateral*,
*Resample Curve*, *Fillet Curve*, *Trim Curve*, *Curve to Mesh* along a profile).

### Sverchok (Blender), Houdini, and other node systems

* **Sverchok**: a Grasshopper-like add-on for Blender, with lists nested to any depth and per-socket matching modes
  (repeat last, cycle, and others) (unchecked in detail).
* **Houdini** (SideFX): SOPs operate on whole geometries with attributes per point, primitive, vertex and detail.
  *Scatter* (random points by density, with relaxation), *Resample* (by length or count), *PolyExpand2D* (offsets
  and straight skeletons), *Voronoi Fracture*, *Copy to Points*. VEX snippets run per element: the same idea as
  fields.
* **Others**: Marionette (Vectorworks), Generative Components (Bentley), xGen-like tools, Rhino.Inside. And
  code-first libraries with node-like vocabularies: OpenSCAD's BOSL2, CadQuery and build123d (selectors, workplanes,
  `Sketch` with arcs by three points or tangent), paper.js (planar paths, offsets, Booleans), Shapely/GEOS/JTS
  (planar predicates, buffers, Voronoi, Delaunay).

### Kernels and libraries

* **Open CASCADE Technology** (OCCT): `GeomAPI_Interpolate`, `GeomAPI_PointsToBSpline` (approximation),
  `GC_MakeArcOfCircle` (three points, or two points and a tangent), `Geom2dGcc` (circles and lines tangent to
  given curves, points and circles: the Apollonius family solved generally), `BRepOffsetAPI_MakeOffset` (planar wire
  offsets), `BRepFill` (fillings), `ChFi2d` (2D fillets and chamfers).
* **RhinoCommon**: `Curve.CreateFilletCurves`, `Curve.CreateBlendCurve`, `Curve.CreateTweenCurves`,
  `Curve.Offset`, `Curve.CreateBooleanRegions`, `Curve.DivideByLength`, `Curve.DivideEquidistant`, the `Arc` and
  `Circle` constructors (three points, start/direction/end, tangent to curves). The most complete public API of
  everyday curve constructions.
* **CGAL**: 2D and 3D Delaunay and regular triangulations, periodic triangulations, 2D Voronoi through the Delaunay
  dual, straight skeletons and polygon offsetting, Minkowski sums, arrangements, point set processing, convex hulls.
  The reference for robust computational geometry.
* **JavaScript**: verb itself (this library's upstream, P. Boyer), Delaunator and d3-delaunay (V. Agafonkin;
  M. Bostock), Clipper2 (A. Johnson; polygon Booleans and offsets), poly2tri, bezier.js with Pomax's "A Primer on
  Bézier Curves" (an online book covering most curve operations with derivations), three.js curves.

## 3. The literature, by family

Each family below is a sub-issue of the tracking issue. "Here" says what this library has.

### 3.1 Points, vectors, planes, domains

The base types and their constructions: points from coordinates (cartesian, cylindrical, polar, spherical),
deconstruction, distance, projection to a plane, a curve or a surface, sorting along an axis or by proximity,
culling duplicates within a tolerance, barycentric combinations; vectors (amplitude, angle, cross product,
rotation); planes (frames) from origin and two vectors, three points, a normal, a curve's frame, a least-squares fit;
domains and remapping.

* Points and frames are standard; the conventions matter more than the algorithms: right-handed frames, angles in
  degrees at the user level and radians in the kernel (as `Expr` already does), plane = origin + x + y with z = x × y.
* **Plane fit** to points by the smallest eigenvector of the covariance (principal component analysis); for
  robustness, see D. Eberly, *Least squares fitting of data*, Geometric Tools (2008, rev. 2020).
* **Culling duplicates** and nearest-neighbour queries need a spatial index: k-d trees (J. L. Bentley,
  "Multidimensional binary search trees used for associative searching", CACM 18(9), 1975; this library has
  `core/KdTree`), or uniform hashing grids for points of similar spacing.
* **Sorting points along a curve** or into a path: the closest-point parameters, or for unordered points a
  travelling-salesman heuristic (nearest neighbour, then 2-opt; G. A. Croes, "A method for solving
  traveling-salesman problems", Operations Research 6(6), 1958).

Here: points are arrays in the kernel; no graph type. `KdTree` exists.

### 3.2 Curves from points

Lines (two points, start/direction/length, fitted), polylines, polygons and rectangles, interpolation (through
points, with end tangents, at given parameters, periodic), control-point curves (degree, weights, knots), kinked
curves, approximation within a tolerance, smoothing.

* **The reference**: L. Piegl and W. Tiller, *The NURBS Book*, 2nd ed., Springer, 1997 (ch. 9: interpolation
  and approximation, with end derivatives, periodic, and least squares). G. Farin, *Curves and Surfaces for CAGD*,
  5th ed., Morgan Kaufmann, 2002. J. Hoschek and D. Lasser, *Fundamentals of Computer Aided Geometric Design*,
  A K Peters, 1993.
* **Parameterisation** decides the shape of an interpolant: uniform, chord length, centripetal
  (E. T. Y. Lee, "Choosing nodes in parametric curve interpolation", CAD 21(6), 1989). Centripetal is the one that
  avoids cusps and self-intersections in Catmull–Rom curves (C. Yuksel, S. Schaefer and J. Keyser,
  "Parameterization and applications of Catmull–Rom curves", CAD 43(7), 2011). Grasshopper's *Interpolate* offers
  a choice of knot styles; the default here should be centripetal or chord length, stated.
* **Hermite and cardinal splines** (E. Catmull and R. Rom, "A class of local interpolating splines", in *Computer
  Aided Geometric Design*, Academic Press, 1974): local control, useful for "a curve through these points that
  does not wiggle elsewhere".
* **Fitting digitised points**: P. J. Schneider, "An algorithm for automatically fitting digitized curves",
  *Graphics Gems*, 1990 (Bézier pieces, split at the worst point); knot placement for least squares,
  Piegl–Tiller §9.4.
* **Polyline simplification**: D. H. Douglas and T. K. Peucker, "Algorithms for the reduction of the number of
  points required to represent a digitized line", *Cartographica* 10(2), 1973; M. Visvalingam and J. D. Whyatt,
  "Line generalisation by repeated elimination of points", *Cartographic Journal* 30(1), 1993.
* **Smoothing a polyline**: corner cutting (G. Chaikin, "An algorithm for high-speed curve generation", CGIP 3,
  1974; it converges to a quadratic B-spline), the four-point interpolating scheme (N. Dyn, D. Levin and
  J. A. Gregory, "A 4-point interpolatory subdivision scheme for curve design", CAGD 4(4), 1987), and Laplacian
  smoothing without shrinkage (G. Taubin, "A signal processing approach to fair surface design", SIGGRAPH 1995).
* **Catenary**: the hanging chain through two points with a given length, by Newton on
  `2a sinh(h / 2a) = sqrt(L² − v²)`; a staple of form finding.

Here: interpolation (chord length), periodic, approximation, Bézier, polylines. Missing: centripetal and uniform
parameterisation, end tangents in the graph, Catmull–Rom, kinked curves, simplification, smoothing, catenary,
lines by fit, polygons and rectangles as curves (they exist as profiles).

### 3.3 Arcs and circles

The family the person using Grasshopper reaches for most, and the one with the most constructions:

* Centre, plane and radius; three points; start, end and the tangent at the start (SED); start, end and radius;
  centre, start and angle; a "modified" arc (radius and angle changed); arcs tangent to two curves (a fillet arc);
  an arc tangent to a curve at its end (continuing it); biarcs; circles fitted to points; inscribed circles and
  ellipses of triangles.
* **Exact NURBS form**: rational quadratic Bézier pieces, one per quarter or third turn (Piegl–Tiller §7.5);
  E. T. Y. Lee, "The rational Bézier representation for conics", in *Geometric Modeling*, SIAM, 1987. Conics through
  five points or with given tangents (Piegl–Tiller §7.3; Farin ch. 12).
* **Tangency problems**: a circle tangent to three given circles, lines or points is the **problem of Apollonius**
  (up to eight solutions): H. S. M. Coxeter, "The problem of Apollonius", *American Mathematical Monthly* 75(1),
  1968. For general curves, the tangency conditions are solved numerically from a seed near the wanted solution, as
  OCCT's `Geom2dGcc` does (qualified solutions: enclosing, enclosed, outside). The choice of solution must be an
  input (a point near it, or a qualifier), never a silent pick.
* **Biarcs** (two arcs meeting tangentially, matching end points and end tangents): K. M. Bolton, "Biarc curves",
  CAD 7(2), 1975; D. S. Meek and D. J. Walton, "Approximation of discrete data by G¹ arc splines", CAD, 1992.
  Arc splines are what CNC controllers and laser cutters speak (G2/G3 moves), so they are also an export.
* **Circle fit**: algebraic (Kåsa, 1976), geometric (Gauss–Newton on distances), and the hyperaccurate fit of
  A. Al-Sharadqah and N. Chernov, "Error analysis for circle fitting algorithms", *Electronic Journal of
  Statistics* 3, 2009.
* **Polyarc** (a chain of tangent arcs through points) and **arc-length-exact divisions** (an arc's length is
  known in closed form, so arcs divide exactly).

Here: `Make.arc`, `Make.ellipseArc`, `Profile.arc` (three-point arcs in profiles). Missing: almost every
construction above, as kernel functions with names and as nodes.

### 3.4 Tangents and blends between curves

* **Tangent lines**: from a point to a curve (solve `(C(t) − P) × C′(t) = 0` in the plane), and between two curves
  (bitangents, external and internal: solve for (s, t) with `C₁′(s) ∥ C₂′(t) ∥ C₂(t) − C₁(s)`). For circles in
  closed form; for curves by Newton from seeds on a sampling, with every solution returned and labelled.
* **Fillet curves** between two curves (an arc tangent to both, with trims), at every corner of a polyline (a
  rounded polygon, which `Profiles` already does for polygons), and **chamfers** by distance or by distances along
  each curve.
* **Blend curves** of a given continuity between the ends of two curves: G1 by a cubic Hermite, G2 by a quintic or
  by a cubic with curvature matched at both ends (Piegl–Tiller §12.4 for curve continuity; Farin ch. 14 on
  geometric continuity), with "bulge" parameters as Rhino's *BlendCrv* has. Curvature-continuous transitions with
  monotone curvature are **clothoids** (Euler spirals): E. Bertolazzi and M. Frego, "G¹ fitting with clothoids",
  *Mathematical Methods in the Applied Sciences* 38(5), 2015; D. S. Meek and D. J. Walton, "Clothoid spline
  transition spirals", *Mathematics of Computation* 59(199), 1992. Roads and railways use them, and so do designers
  who want a "taut" transition.
* **Pythagorean-hodograph curves** have polynomial arc length and rational offsets: R. T. Farouki,
  *Pythagorean-Hodograph Curves: Algebra and Geometry Inseparable*, Springer, 2008. They are the exact answer for
  "a curve whose offset is exact" and for constant-speed tool paths.
* **Tween curves** (in-between shapes of two curves): curves made compatible (same degree and knots, Piegl–Tiller
  §10.3), then their control points interpolated; better by matching by arc length first.

Here: the fillets of solids (`Fillet`) and G2 sections are surfaces, not curves; `Fit` can build Hermite data.
Missing: all of it, as curve functions.

### 3.5 Analysis and division

Evaluate at a parameter or a length, closest point, length, curvature and torsion, curvature combs, inflection
points, discontinuities (kinks, G1 and G2 breaks), end points and tangents, planarity, closedness and orientation,
area and centroid of a closed planar curve, point inside a closed curve.

* **Division by count and by length** needs arc length: Gauss–Legendre on each knot span, then Newton for the
  parameter at a length (B. Guenter and R. Parent, "Computing the arc length of parametric curves", IEEE CG&A 10(3),
  1990). **Divide distance** (points a given chord apart, as Grasshopper's *Divide Distance*) is a sequence of
  sphere–curve intersections.
* **Closest point and inversion**: Newton with a subdivision start (Piegl–Tiller §6.1); a robust variant in
  Y. L. Ma and W. T. Hewitt, "Point inversion and projection for NURBS curve and surface: control polygon approach",
  CAGD, 2003.
* **Frames**: Frenet (fails at inflections), rotation-minimising (R. L. Bishop, "There is more than one way to
  frame a curve", *American Mathematical Monthly* 82(3), 1975; W. Wang, B. Jüttler, D. Zheng and Y. Liu,
  "Computation of rotation minimizing frames", ACM TOG 27(1), 2008, double reflection), and horizontal frames.
* **Shape interrogation** in general (curvature, inflections, offsets, distance functions):
  N. M. Patrikalakis and T. Maekawa, *Shape Interrogation for Computer Aided Design and Manufacturing*,
  Springer, 2002 (free online at MIT).
* **Point in polygon** robustly, with winding numbers: K. Hormann and A. Agathos, "The point in polygon problem for
  arbitrary polygons", *Computational Geometry* 20(3), 2001. For curves, generalised winding numbers
  (A. Jacobson, L. Kavan and O. Sorkine-Hornung, "Robust inside-outside segmentation using generalized winding
  numbers", ACM TOG 32(4), 2013) also work on open or slightly broken curves and meshes.
* **Area, centroid, second moments of a planar region** by Green's theorem: this library already integrates over
  faces this way (`MassProperties`); the planar curve case is the 2D restriction.

Here: evaluate, closest point, arc length, divide by length, RMF. Missing: division by count with frames as nodes,
divide distance, curvature and combs, discontinuities, inflections, inside test on curves, planar area and
centroid as functions, shatter (split at many parameters), dash patterns, contours (a curve or solid cut by
parallel planes).

### 3.6 Modify, join, offset

Join curves into one (end points within a tolerance, reversing where needed), explode into segments, extend (by
line, arc or smooth continuation), trim and split, reverse, change the seam, rebuild with a given degree and count,
reduce knots, project onto a plane or a surface, pull onto a surface, and offset.

* **Joining** is graph matching on end points (a hashing grid with the tolerance), then concatenation of knot
  vectors with continuity checked (Piegl–Tiller §5.5 on knot removal, for a clean result).
* **Extending** a curve smoothly: S. Shetty and P. R. White, "Curvature-continuous extensions for rational
  B-spline curves and surfaces", CAD, 1991.
* **Knot removal and degree reduction** to simplify: Piegl–Tiller §5.4 and §5.6; W. Tiller, "Knot-removal
  algorithms for NURBS curves and surfaces", CAD, 1992.
* **Offsets of planar curves**: exact only for lines, circles and PH curves; otherwise approximated. The survey is
  G. Elber, I.-K. Lee and M.-S. Kim, "Comparing offset curve approximation methods", IEEE CG&A, 1997, and
  the theory R. T. Farouki and C. A. Neff, "Analytic properties of plane offset curves", CAGD 7, 1990. The hard part
  is trimming loops where the offset crosses itself: I.-K. Lee, M.-S. Kim and G. Elber, "Planar curve offset based
  on circle approximation", CAD, 1996; H.-K. Seong, G. Elber and M.-S. Kim, "Trimming local and global
  self-intersections in offset curves/surfaces using distance maps", CAD, 2006.
* **Offsets of polygons and polylines** with round, square or mitred joins: the Clipper library's method, built on
  B. R. Vatti, "A generic solution to polygon clipping", CACM 35(7), 1992; and through Voronoi diagrams of the
  polygon, M. Held, *On the Computational Geometry of Pocket Machining*, Springer LNCS 500, 1991.
* **Straight skeletons** (offsets with mitres all the way, roofs, inset patterns): O. Aichholzer, F. Aurenhammer,
  D. Alberts and B. Gärtner, "A novel type of skeleton for polygons", *Journal of Universal Computer Science* 1(12),
  1995; P. Felkel and Š. Obdržálek, "Straight skeleton implementation", SCCG 1998. **Medial axis**: H. Blum, 1967.
* **Offsets on a surface** (a curve moved along a surface by a geodesic distance) and **geodesics**: Patrikalakis
  and Maekawa ch. 10; for meshes, the heat method (K. Crane, C. Weischedel and M. Wardetzky, "Geodesics in heat",
  ACM TOG 32(5), 2013).
* **Offsets in 3D** along a normal or a vector, and variable-distance offsets: sampled and refitted.

Here: planar offsets of curves, polylines and regions, exact for lines and arcs (`ProfileOffset.region`, the best
part of this family already). Missing: join, explode, extend, seam, rebuild and reduce as functions, offset with
loop trimming for free curves, offsets on surfaces, straight skeletons, projection and pull.

### 3.7 Intersections and planar regions

Curve | curve (all crossings, with overlaps), curve self-intersections, curve | plane, curve | surface, curve | solid
(inside segments), and Booleans of planar regions (union, intersection, difference of closed curves).

* **Curve intersection** by Bézier clipping: T. W. Sederberg and T. Nishita, "Curve intersection using Bézier
  clipping", CAD 22(9), 1990; by subdivision with bounding boxes, then Newton (this library's `Intersect.curves`);
  certified by interval methods (Patrikalakis–Maekawa ch. 4).
* **Region Booleans**: on polygons, Vatti (1992); G. Greiner and K. Hormann, "Efficient clipping of arbitrary
  polygons", ACM TOG 17(2), 1998; F. Martínez, A. J. Rueda and F. R. Feito, "A new algorithm for computing Boolean
  operations on polygons", *Computers & Geosciences* 35(6), 2009. On curves: the same sweep, with exact
  curve–curve intersections and loops classified by winding number.
* **Robust predicates**: J. R. Shewchuk, "Adaptive precision floating-point arithmetic and fast robust geometric
  predicates", *Discrete & Computational Geometry* 18(3), 1997. This library already uses an exact in-circle test
  (`robust-in-sphere`); orientation tests should come from the same place.
* **Convex hulls**: A. M. Andrew, "Another efficient algorithm for convex hulls in two dimensions", IPL 9(5), 1979
  (monotone chain); C. B. Barber, D. P. Dobkin and H. Huhdanpaa, "The Quickhull algorithm for convex hulls",
  ACM TOMS 22(4), 1996.
* **Textbooks**: M. de Berg, O. Cheong, M. van Kreveld and M. Overmars, *Computational Geometry: Algorithms and
  Applications*, 3rd ed., Springer, 2008; J. O'Rourke, *Computational Geometry in C*, 2nd ed., Cambridge, 1998;
  P. J. Schneider and D. H. Eberly, *Geometric Tools for Computer Graphics*, Morgan Kaufmann, 2003 (hundreds of
  distance and intersection routines, with code); C. Ericson, *Real-Time Collision Detection*, Morgan Kaufmann,
  2005.

Here: curve/curve, curve/surface, polylines, planes. Missing: self-intersections, curve | solid, planar region
Booleans on curves (profiles get them through solids only), convex hull.

### 3.8 Transforms, copies and arrays

Move, rotate (about an axis, a point, a plane to a plane), orient (one frame to another), mirror, scale (uniform,
non-uniform, about a plane), shear, project; arrays (linear, rectangular, polar, box, along a curve with its frames,
on a surface's grid, at points); morphs (box to box, onto a surface, bend, twist, taper, stretch, flow along a curve).

* **Affine maps** keep NURBS exact (transform the control points); this library already moves shells exactly.
* **Global deformations** (twist, bend, taper): A. H. Barr, "Global and local deformations of solid primitives",
  SIGGRAPH 1984. **Free-form deformation**: T. W. Sederberg and S. R. Parry, "Free-form deformation of solid
  geometric models", SIGGRAPH 1986; S. Coquillart, "Extended free-form deformation", SIGGRAPH 1990. A morph is not
  affine, so a NURBS stays NURBS only approximately: refit to a tolerance and say so (the exact-first rule).
* **Arrays along curves** use the frames of §3.5. Patterns are also a planned graph feature (docs/formats.md,
  "Not yet in the format": circular and linear patterns).
* **Symmetry groups** as generators: the 17 wallpaper groups and 7 frieze groups (D. Schattschneider, "The plane
  symmetry groups: their recognition and notation", *American Mathematical Monthly* 85(6), 1978); kaleidoscopes and
  rosettes (cyclic and dihedral groups). A pattern node parameterised by group is a compact way to give many
  patterns at once.

Here: move, rotate, scale, place on solids. Missing: transforms of points and curves (follows from the types), mirror
and orient as nodes, arrays and patterns, morphs.

### 3.9 Surfaces from curves (and back)

Extrude (along a vector, to a point, along a curve), loft (normal, loose, tight, straight, developable), sweep1,
sweep2, revolve and rail revolve, network surface (a grid of curves), edge surface (Coons), ruled surface, patch
(fit through curves and points), surface from a grid of points, offset surface; and back from surfaces: iso curves,
edges, contours, curves on surfaces, divisions into grids of points and frames.

* Coons patches (S. A. Coons, "Surfaces for computer-aided design of space forms", MIT MAC-TR-41, 1967) and Gordon
  surfaces for networks (W. J. Gordon, "Spline-blended surface interpolation through curve networks", *Journal of
  Mathematics and Mechanics*, 1969); Piegl–Tiller ch. 10.
* Developable lofts: H. Pottmann and J. Wallner, *Computational Line Geometry*, Springer, 2001; K. Rose,
  A. Sheffer, J. Wither, M.-P. Cani and B. Thibert, "Developable surfaces from arbitrary sketched boundaries",
  SGP 2007. The architectural view of all of these: H. Pottmann, A. Asperl, M. Hofer and A. Kilian, *Architectural
  Geometry*, Bentley Institute Press, 2007.

Here: most surface builders exist (`Nodes`, `Make`, `Sweep`, `Transfinite`), and solids from them. Missing: their
graph nodes taking curve wires, network and edge surfaces as named builders, developable loft, surface divisions.

### 3.10 Randomness and point distributions

Random numbers and lists (range, shuffle, pick, weighted pick), jitter, random points in a box, on a curve (uniform in
length), on a surface (uniform in area), within a solid (uniform in volume); Poisson disk (blue noise) with a minimum
distance, optionally varying with a density field; low-discrepancy sequences; relaxation; noise fields.

* **Determinism first.** `Math.random` is banned in `src/` (AGENTS.md). Every random node takes a seed. The
  generator should be **counter-based**: the value for item *i* is a hash of (seed, i), so adding one point does not
  reshuffle the others and lists can be evaluated in any order or in workers. J. K. Salmon, M. A. Moraes, R. O. Dror
  and D. E. Shaw, "Parallel random numbers: as easy as 1, 2, 3", SC 2011 (Philox, Threefry); a cheaper hash for
  graphics in M. Jarzynski and M. Olano, "Hash functions for GPU rendering", JCGT 9(3), 2020 (PCG hashes). For a
  sequential stream: M. E. O'Neill, "PCG: a family of simple fast space-efficient statistically good algorithms for
  random number generation", HMC-CS-2014-0905, 2014; D. Blackman and S. Vigna, "Scrambled linear pseudorandom number
  generators", ACM TOMS 47(4), 2021 (xoshiro).
* **Uniform sampling of shapes**: on a triangle with `(1 − √r₁, √r₁(1 − r₂), √r₁ r₂)` (R. Osada, T. Funkhouser,
  B. Chazelle and D. Dobkin, "Shape distributions", ACM TOG 21(4), 2002); on a sphere, in a disc and on other
  shapes, M. Pharr, W. Jakob and G. Humphreys, *Physically Based Rendering*, 4th ed., MIT Press, 2023, ch. 2 and A;
  on a parametric surface by the area element |Sᵤ × Sᵥ| (rejection or an inverse CDF on a grid); within a solid by
  rejection against an inside test (this library has ray parity and could use winding numbers, §3.5).
* **Weighted choice**: A. J. Walker, "An efficient method for generating discrete random variables with general
  distributions", ACM TOMS 3(3), 1977 (alias method); M. D. Vose, IEEE TSE 17(9), 1991. **Shuffling**:
  Fisher–Yates (D. E. Knuth, *TAOCP* vol. 2, §3.4.2). **Sampling k of n**: J. S. Vitter, "Random sampling with a
  reservoir", ACM TOMS 11(1), 1985.
* **Poisson disk / blue noise**: R. L. Cook, "Stochastic sampling in computer graphics", ACM TOG 5(1), 1986 (dart
  throwing); R. Bridson, "Fast Poisson disk sampling in arbitrary dimensions", SIGGRAPH 2007 sketch (O(n), any
  dimension, the one to implement first); on surfaces and meshes, C. Yuksel, "Sample elimination for generating
  Poisson disk sample sets", *Computer Graphics Forum* 34(2), 2015 (works on any domain with a distance, takes a
  target count, which designers prefer to a radius); variable density, M. S. Ebeida et al., "Efficient maximal
  Poisson-disk sampling", ACM TOG 30(4), 2011.
* **Low-discrepancy sequences** (even coverage, deterministic, progressive): J. H. Halton, *Numerische Mathematik*
  2, 1960; I. M. Sobol', *USSR Comput. Math. Math. Phys.* 7(4), 1967; with Owen scrambling (A. B. Owen, 1995).
  **Phyllotaxis** (the sunflower spiral, golden angle): H. Vogel, "A better way to construct the sunflower head",
  *Mathematical Biosciences* 44, 1979; on a sphere, the Fibonacci lattice (Á. González, "Measurement of areas on a
  sphere using Fibonacci and latitude–longitude lattices", *Mathematical Geosciences* 42, 2010).
* **Relaxation** to even spacing: Lloyd's algorithm (S. P. Lloyd, "Least squares quantization in PCM", IEEE Trans.
  Information Theory 28(2), 1982, written 1957) converging to a **centroidal Voronoi tessellation** (Q. Du, V. Faber
  and M. Gunzburger, "Centroidal Voronoi tessellations: applications and algorithms", SIAM Review 41(4), 1999).
* **Noise fields** for organic variation: K. Perlin, "An image synthesizer", SIGGRAPH 1985, and "Improving noise",
  SIGGRAPH 2002 (simplex-like gradient noise); S. Worley, "A cellular texture basis function", SIGGRAPH 1996
  (Voronoi-looking noise). Fractal sums (fBm) on top.

Here: nothing in `src/` (on purpose, until seeds exist). `Jitter.ts` in `core` is upstream's subdivision jitter.

### 3.11 Voronoi, Delaunay, proximity

2D Voronoi of points, clipped to a region; 3D Voronoi cells clipped to a box or a solid; Voronoi on a surface;
Delaunay triangulations and edges; proximity graphs (k nearest, within a radius); weighted (power) diagrams; shapes
from cells (inset, rounded, thickened, used as cutters).

* **Survey and theory**: F. Aurenhammer, "Voronoi diagrams: a survey of a fundamental geometric data structure",
  ACM Computing Surveys 23(3), 1991; A. Okabe, B. Boots, K. Sugihara and S. N. Chiu, *Spatial Tessellations:
  Concepts and Applications of Voronoi Diagrams*, 2nd ed., Wiley, 2000.
* **Algorithms**: S. Fortune, "A sweepline algorithm for Voronoi diagrams", *Algorithmica* 2, 1987; Delaunay by
  incremental insertion, A. Bowyer, "Computing Dirichlet tessellations", and D. F. Watson, "Computing the
  n-dimensional Delaunay tessellation…", both *The Computer Journal* 24(2), 1981; the dual gives Voronoi. Robust 2D
  triangulation: J. R. Shewchuk, "Triangle: engineering a 2D quality mesh generator and Delaunay triangulator", 1996.
* **3D cells clipped to a container**, cell by cell (each cell a convex polyhedron cut by half-spaces): C. H.
  Rycroft, "Voro++: a three-dimensional Voronoi cell library in C++", *Chaos* 19(4), 2009. **Clipped and restricted
  Voronoi diagrams** (cells within a domain or on a surface): D.-M. Yan, W. Wang, B. Lévy and Y. Liu, "Efficient
  computation of clipped Voronoi diagram for mesh generation", CAD, 2013; H. Edelsbrunner and N. R. Shah,
  "Triangulating topological spaces", SoCG 1994 (restricted Delaunay).
* **Power diagrams** (weighted cells, for packing and varied cell sizes): F. Aurenhammer, "Power diagrams:
  properties, algorithms and applications", SIAM J. Computing 16(1), 1987.
* **Exact cells as solids**: a 3D Voronoi cell is a convex polyhedron, so it is exact geometry: it can be a
  `polyhedron` primitive (with rounding, §5 of docs/primitives.md lists the five-sided face limit) and a Boolean
  operand. A cell restricted to a curved solid is the convex cell intersected with the solid, which the Booleans do.
  Voronoi on a surface is cut along curves of the surface: exact in its parameters only for planes; elsewhere fitted.

Here: constrained Delaunay in 2D (`eval/Cdt`), `KdTree`. Missing: Voronoi in 2D and 3D, clipping, proximity graphs,
power diagrams, cells as solids.

### 3.12 Lists, trees and lacing

How a node applied to lists behaves is what makes a node library expressive or exhausting. The systems differ:

* **Grasshopper** matches streams by *longest list* (the last item repeats) by default; *shortest list* and *cross
  reference* are components (Sets > List), with options (shortest list: trim end, trim start, interpolate; cross
  reference: holistic or excluding the diagonal, coincident items, lower or upper triangles) (Grasshopper Primer,
  §1.4.3, "Data stream matching"; McNeel wiki, "Data stream matching algorithms"). Lists nest into **data trees**:
  every list has a path `{0;1;2}`, and for tree inputs the input with the longest paths is the master, its paths
  given to the output (D. Rutten, "Data matching", grasshopper3d.com, Grasshopper 0.9). Graft, flatten, simplify,
  flip matrix and the path mapper reshape trees. Inputs are *item*, *list* or *tree* access: a polyline takes a list
  per call, a circle an item.
* **Dynamo** defaults to *shortest list*, with *longest list* and *cross product* per node (Dynamo Primer, ch. 6),
  and a typed input (`Point` against `Point[]`) says which level a node consumes. Replication guides in
  DesignScript name which input varies along which result axis.
* **NumPy broadcasting** is the same idea with rules a programmer can predict: shapes aligned from the right, a
  size-1 axis stretched (NumPy documentation, "Broadcasting"); APL generalises it with its rank operator (array
  languages since K. E. Iverson, *A Programming Language*, Wiley, 1962).
* **Blender's fields** avoid most of the matching: a per-element function is evaluated on the geometry it is given,
  so "one value per point" needs no list at all.

What to decide (in the sub-issue): the data structure (nested lists, trees with paths, or arrays with shapes); the
default matching (longest, as Grasshopper, or shortest, as Dynamo; longest is friendlier for "one radius for all");
how nodes declare item, list or tree access; and fields for per-element values. A useful principle from all of
them: **a node is written once for single items**, and the evaluator lifts it over lists; the list nodes (item,
shift, cull, weave, dispatch, sort, graft, flatten, flip) are a separate small library.

The design note for the graph already plans lists, lacing, data trees and fields (docs/visual-programming.md,
"Plan", steps 3 and 5). Here: no lists.

### 3.13 A generic "geometry" type, and conversions between types

Grasshopper has a **Geometry** parameter (Params > Geometry) that holds any geometric value, beside the typed ones
(point, curve, surface, Brep, mesh...). It goes with automatic **type casting**: a value wired into a typed input is
converted if it can be.

**How Grasshopper does it.** Parameters never hold raw RhinoCommon values: every item is wrapped in an `IGH_Goo`
("Data in Grasshopper parameters is always wrapped up in IGH_Goo", D. Rutten, grasshopper3d.com forum, "Geometrybase in
VS", 2013). To convert a value A into a type B, Grasshopper first asks A to `CastTo<B>`, then, if that fails, makes an
empty B and asks it to `CastFrom(A)`. If both fail, it reports an error and leaves the slot empty (McNeel, "Grasshopper
data types", developer.rhino3d.com). Some components convert on their own as well: text fed to Addition is read as a
number (McNeel, "Algorithms and data structures", §1.6). Documented or taught conversions include text to number,
point to vector, vector to plane, Brep to mesh, and curve to surface only for a closed curve (IBOIS, EPFL, AR-327 course
notes, "Grasshopper data types").

**The rationale.** Rutten's stated reason is openness: Grasshopper handles types from several sources, some "not
known when Grasshopper is written and compiled" (plug-ins), so every type carries its own conversions, duplication and
validity checks ("Grasshopper data types"). A generic Geometry input lets one component take any of them (transform,
preview, bake, bounding box) without one variant per type.

**The limits, as McNeel and users report them.**
* **Lossy casts that happen silently.** A trimmed surface sent through a Surface parameter into a component that takes
  generic geometry came out as an untrimmed NURBS surface, its loops lost. McNeel's answer: "A GH_Surface is just a
  Brep with a single face", its cast "tries to make a best guess at what you want", and the workaround is to use the
  Brep parameter instead. It was filed as RH-77173, with the note that fixing it "may have unwanted effects on existing
  GH files" (McNeel forum, "IGH_Goo.CastTo<GeometryBase> bug", 2023). A conversion behaviour, once shipped, is hard to
  change.
* **Faults that go unnoticed.** Components may ignore input of the wrong type and use a default, so wrong wiring can
  pass silently (McNeel, "Algorithms and data structures", §1.6 and §1.8.1). Teaching material advises being "as
  specific and explicit as possible" and avoiding the generic type (IBOIS).
* **Ambiguity between overlapping types**: a surface and a one-face Brep, a polyline and a curve, a closed curve and a
  region. Which one a value "is" depends on the cast chosen.
* **Discoverability**: a generic port does not say what a node really accepts.

**The other systems.**
* **Blender** chose one Geometry socket for all geometry. A *geometry set* holds at most one component of each kind
  (mesh, curves, point cloud, volume, instances), and instances can nest. The stated reasons are fewer socket types,
  nodes that work on several kinds (Transform), and that "most other node-based software uses a single socket type".
  The rule is to "make it clear in the documentation and UI which data types each node supports". A node that
  supports only some components ignores the others: *Set Point Radius* affects only point clouds, and *Transform
  Geometry* affects all (Blender developer docs, "Geometry socket" and "Geometry sets").
* **Houdini**: one geometry stream per wire, holding primitives of mixed kinds with attributes (unchecked in detail).
* **Dynamo**: nodes are methods of a class hierarchy (`Point`, `Curve`, `Surface`, `Solid` under `Geometry`), so a
  node on a base class takes its subclasses (unchecked in its documentation).

**What it means here.** Decided in #175 (29 November 2026):
1. **Typed ports by default**, with a subtype lattice: line, arc, circle and polyline are curves; a curve, a surface
   and a solid are geometry. A value goes up the lattice freely (an arc into a curve input), losing nothing, and keeps
   its exact type, so it can come back down.
2. **A generic `geometry` port only for nodes that are truly polymorphic**: transforms, arrays, previews, bounding
   boxes, grouping, looks. As in Blender, each such node documents what it does with each kind, and what it passes
   through unchanged.
3. **Only lossless conversions are implicit**: point to vector, number to domain, a line to a curve, an affine image
   of an exact type. Anything that loses information or approximates needs its own node, never a silent cast:
   solid to mesh, trimmed to untrimmed, a curve fitted from points, a closed curve to a region. This follows the
   exact-first rule (AGENTS.md); RH-77173 is the case it prevents.
4. **Conversions are visible**: the editor marks a converted wire, and a failed conversion is an error naming the
   node, the port and both types, as `Graph` already refuses a number wired into a solid input. Nothing is ignored.
5. **Conversions are part of the format.** Once shipped, they are kept or versioned (docs/formats.md, "Stability"),
   since changing one changes what old documents build.

### 3.14 Preview and "bake": showing results fast, writing them on request

In Grasshopper, results show at once in Rhino's viewports while sliders move, and become Rhino objects only when
**baked**. What the McNeel documentation says:

* **Two documents.** "Grasshopper has its own document. Rhino has its own document also." (McNeel, "Custom GhPython
  baking component", developer.rhino3d.com.)
* **The preview is drawn, not added.** Objects that "participate in Viewport redraws" implement `IGH_PreviewObject`:
  `DrawViewportWires` draws "all wire and point geometry previews" and `DrawViewportMeshes` "all shaded meshes"
  (Grasshopper SDK reference).
* **Preview meshes have their own quality**, per Grasshopper document (`GH_PreviewMesh`: low quality, high quality,
  the Rhino document's settings, or custom parameters), and a display cache per object, cleared when its preview
  expires (`IGH_DocumentObject.ExpirePreview`).
* **Only downstream objects recompute**: expiring an object erases its caches and expires "all downstream objects"
  (`IGH_DocumentObject.ExpireSolution`).
* **Baking writes into the Rhino document**: `IGH_BakeAwareObject.BakeGeometry(doc, attributes, ids)` adds the objects
  with their attributes (colour, layer, linetype, material) and returns their ids. "Add the object to the Rhino
  document. This is the actual Bake." (the GhPython guide).

So the geometry in the preview is the real one, held by Grasshopper; the speed comes from drawing it with cached
coarse meshes instead of making document objects. (That baking also costs undo records and plug-in events is likely
but not documented in the pages read.)

**Here** the editor already works this way: exact shells in a worker, the analysis mesh shown at once and a lighter
"view" mesh (within 0.1 mm) after it, results cached by content hash, and STL or STEP written only on request
(docs/visual-programming.md). What to take from Grasshopper: a preview quality setting per document; curves and points
drawn directly (as wires, #175 and #179) rather than meshed; and meshes made only for what is shown.

## 4. What the library needs underneath

Before hundreds of nodes, a few decisions and pieces that every node uses:

1. **Types on wires** (docs/visual-programming.md, "Not yet"; how general and how convertible: §3.13): point, vector, plane, domain, curve, surface, solid,
   mesh, field, number, integer, boolean, text, colour. A curve on a wire is a NURBS curve (plus its name), so two
   nodes can share it. Each type has a JSON form for documents and a preview in the editor.
2. **Lists and lacing** (§3.12), in the evaluator, with each node declaring its access per port.
3. **Seeds and a counter-based generator** (§3.10) in `core`, so every random node is reproducible and parallel.
4. **Tolerances** on every node that compares lengths (AGENTS.md), with the document's default.
5. **One registry entry per node, from which everything else is generated**: the graph schema (as now), the editor's
   palette and help, a documentation page with an image, and the catalogue's index of nodes (#148). A node without
   docs, a property test and an example fails `npm run check`, as #148 asks for catalogue entries.
6. **Tests by property, as the project already does**: an arc through three points passes through them to 1e-12; a
   fillet arc is tangent to both curves (angle below 1e-9) and at the radius from both; divisions by count are equal
   in length to the tolerance; Poisson samples are all at least r apart and the set is maximal; Voronoi cells
   partition the region (areas add up, each cell's points are nearest their seed). Property-based testing generates
   the inputs: K. Claessen and J. Hughes, "QuickCheck: a lightweight tool for random testing of Haskell programs",
   ICFP 2000; the JavaScript library fast-check.
7. **Names**: persistent names for curves and points, as solids' faces have them, so a later node can refer to "the
   second fillet's start".
8. **Editor support** beyond the node editor: curves and points drawn in the 3D view, picking them, direct
   manipulation of points (a dragged point writes back its number nodes), and the documentation page of the node
   under the pointer. And outside the editor: the same functions from code (a typed API mirroring the nodes, as
   Dynamo's `Type.ByX` names do), and from other projects through the packages of docs/packages.md.

## 5. Order of work

1. **Types and wires** for points, vectors, planes and curves (with previews), and **lists with lacing**. Without
   them no node of §3 can be wired.
2. **Curves from points and arcs** (§3.2, §3.3): the everyday constructions, mostly closed-form, quick to test.
3. **Analysis and division** (§3.5): divide by count, length, distance; frames; curvature.
4. **Modify, join, offset, tangents, fillets, blends** (§3.4, §3.6).
5. **Transforms and arrays** of points and curves (§3.8), and the surface builders taking curve wires (§3.9).
6. **Seeds and point distributions** (§3.10).
7. **Voronoi, Delaunay, proximity** (§3.11), and cells as solids.
8. **Intersections and planar region Booleans** on curves (§3.7).
9. **Fields and morphs** (Blender's fields, §3.8's morphs, noise).

Each step is a set of small pull requests (one family of functions with its nodes, docs and tests each).
