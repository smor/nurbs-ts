# Architecture

This guide is for an engineer taking over the code. It explains how the library is layered, how data moves
through it, which invariants hold everywhere, and where to start reading for each feature.

## The layers

```
                 ┌───────────────────────────────────────────────┐
   apps          │ viewer/ playground/ editor/                    │
                 │   draw through packages/draw-three (three.js) │
                 └───────────────────────▲───────────────────────┘
                 ┌───────────────────────┴───────────────────────┐
   engine        │ Engine, EngineClient: documents → typed       │
                 │ replies, in a worker or a Node script         │
                 └───────────────────────▲───────────────────────┘
                 ┌───────────────────────┴───────────────────────┐
   view, io,     │ Inspect: objects → plain display layers       │
   model         │ Model, Graph: JSON documents → named solids   │
                 │ Step: B-rep results → STEP files              │
                 └───────────────────────▲───────────────────────┘
                 ┌───────────────────────┴───────────────────────┐
   recipes       │ parametric objects (vessels, mug, appliance)  │
                 └───────────────────────▲───────────────────────┘
                 ┌───────────────────────┴───────────────────────┐
   solid         │ Brep, SurfaceIntersect, BrepBoolean, Fillet,  │
                 │ FilletCorner, BrepEdges, BrepShell, Seams,    │
                 │ Shell, ShellMesher, Extrusion, Lathe          │
                 │ TriMesh, MeshBVH, Makeable  (mesh side)       │
                 └───────────────────────▲───────────────────────┘
                 ┌───────────────────────┴───────────────────────┐
   geom          │ NurbsCurve, NurbsSurface, primitives          │
                 └───────────────────────▲───────────────────────┘
                 ┌───────────────────────┴───────────────────────┐
   scene         │ glTF 2.0 data: what is shown (Scenes, Gltf,   │
                 │ Shelf); imports no package, only core/Fdlibm  │
                 └───────────────────────▲───────────────────────┘
                 ┌───────────────────────┴───────────────────────┐
   core + eval   │ data types, Vec/Mat, evaluation, fitting,     │
                 │ intersection, tessellation, sweeps, offsets,  │
                 │ transfinite patches                           │
                 └───────────────────────────────────────────────┘
```

Imports only point down. `docs/packages.md` records how these layers become separate packages, and the rules
that keep that split possible. `npm run layers` (`scripts/check-layers.mjs`) enforces it on every commit and
in the nightly gate, so a wrong import fails the build rather than waiting for a reviewer to spot it. The
scene layer (`src/scene`, [scene.md](scene.md)) holds what is shown as plain glTF 2.0 data, and the shelf's layout of
parts (`Shelf`, `src/scene/Shelf.ts`), written into the scene as each part node's `translation`. It imports no package and no
library file but `core/Fdlibm`, so it sits under the engine and the apps and any glTF viewer can read what it writes;
the same check refuses any package in `src/` that is not a runtime dependency. The engine writes the scene of every
mesh it sends, and the editor draws from it; the viewer draws from scenes its own worker writes (`ViewScene`). All three apps draw
through the drawing adapter (#195, below).

## Data model

* **Plain data at the bottom.** `NurbsCurveData` and `NurbsSurfaceData` (`src/core/Data.ts`) hold the degree,
  knots and **homogeneous** control points (`[w·x, w·y, w·z, w]`). Every function in `eval/` is a static, pure
  function of that data, so they can run in any worker. Whole documents are evaluated off the main thread by the
  engine (`src/engine`, [engine.md](engine.md)).
* **Objects for convenience.** `geom/` wraps the data in classes (`NurbsCurve`, `NurbsSurface`, `Circle`, ...)
  with methods and `…Async` variants (promises that compute on the calling thread). Nothing below `geom/` depends on these wrappers.
* **B-reps.** A `BrepSolid` (`src/solid/Brep.ts`) is a list of `BrepFace`s. Each face is a NURBS surface plus
  trim loops in its own (u, v) domain. Neighbouring faces share seams **vertex for vertex**. This is the invariant
  that makes every tessellated result watertight without welding.
* **Meshes.** `TriMesh` is an indexed triangle mesh. It is the only output that leaves the library for
  fabrication (STL/OBJ, manifold-3d).
* **Wires.** In the model layer, `Wires` (`src/model/Wires.ts`) holds the 15 types a wire can carry, the lattice
  (curves, surfaces, solids and meshes are geometry) and the conversion table, version 1, which the compiler (`Graph`)
  and the editor both ask, so the editor draws no wire the compiler refuses. A curve is kept as its definition and
  sampled by each consumer at its own samples. `WireValues` (`src/model/WireValues.ts`) turns a value into numbers and,
  for a preview, into the data to draw it (a curve's polyline, a surface's or a mesh's triangles) within a tolerance;
  it is for display only, and nothing builds from it. The graph's formats and limits: [formats.md](formats.md#wire-types).
* **Values in the editor.** Every evaluation of a document in the editor's worker comes with its values
  (`Graph.values`: type, persistent name, value, and the preview of the nodes in `view.preview`), and, when it fails,
  the node and port that failed, so the editor can draw the readouts, the previews and the failed wire.

## How a Boolean with fillets runs

1. **Surface/surface intersection** (`SurfaceIntersect`): seed points from a subdivision of both faces, march
   each branch, and refine every point onto both surfaces to about 1e-9.
2. **Trimming** (`BrepBoolean`): branches become trim curves in each face's domain. Faces are split, and every
   piece is classified as inside or outside the other solid.
3. **Fillets** (`Fillet`): along each new edge, a rolling ball traces contact curves on both faces. The cross-section
   is a circular arc (G1), a curvature-matching quintic (G2), or a chamfer line. The radius may vary along the edge.
4. **Corners** (`FilletCorner`): where three fillets meet, a sphere triangle (equal radii, convex) or a setback
   patch (any radii, mixed convexity). Setback patches are six-sided transfinite surfaces (`eval/Transfinite.ts`),
   exported as six four-sided B-spline surfaces.
5. **Own edges** (`BrepEdges`): a solid's existing edges can be filleted too, alone or together with the
   Boolean's new edges.
6. **Tessellation**: each face is meshed inside its trims with constrained Delaunay triangulation (cdt2d's sweep
   with the filtered Delaunay flips of `eval/Cdt`), sharing seam vertices with its neighbours. The result is checked as a closed 2-manifold.

`docs/booleans.md` describes each step's method, its checks and its known limits.

## Invariants worth protecting

* **Watertightness by construction.** Two faces that meet always use the same seam points. Never weld afterwards
  to hide a gap. A gap means a seam was built twice.
* **Tolerance flows down.** Public entry points take a `tol` and pass it on. Don't add new magic epsilons; use
  `Constants` or a parameter.
* **Makeable is opt-in.** Free-form, open or self-crossing geometry is legal. `Makeable.check` decides whether a
  mesh can be fabricated on a given machine, and a surface that passes through itself never can.
* **Sweeps don't fold or collide by accident.** A section that reaches past the centre of a bend turns the surface
  inside out there. `SweepResult.fold` measures it (curvature times the section's reach towards the bend's centre: 1
  or more folds). Parts of a sweep far apart along the rail can also come back near each other (strands of a knot,
  turns of a coil). `noFold` narrows the section smoothly where, and only where, either would happen, and the swept
  recipes turn it on.
* **No rendering in the library.** `view/Inspect` returns plain arrays. three.js lives only in the drawing adapter,
  `packages/draw-three` (below).

## The drawing adapter (#195)

`@nurbs-ts/draw-three` (`packages/draw-three`) is the only module that imports three.js. Two files outside it keep their
own three.js import for good, with their reasons in `scripts/three-imports.json`: the check page's stand-alone glTF
viewer (`scripts/check-page/scene-viewer.mjs`, which proves that a scene needs no nurbs-ts code) and phase 2's test
oracle (`test/support/editorSplit.cjs`, never shipped). `npm run layers` refuses any other.

Its interface is plain data, both ways: parts as typed arrays (positions, normals, triangles, face names, per-vertex
colours), looks and materials as values, lines and points, previewed values, a camera as numbers; it answers
with plain data too (a pick as a face name, a piece, a previewed value or a triangle and a point; a sphere or a box; a
picture as RGBA bytes). No three.js object crosses it (`packages/draw-three/test/testDrawNode.cjs` checks the exported
types), so that another drawing adapter could take the same values. It has two entry points: `createDrawing`, the
editor's view (the solid with its looks, the shelf, the previews, a render on change; since #650 the shelf's labels are
the overlay layer's, below), and `createStage`, the
viewer's and the playground's (surfaces with the viewer's studio, zebra and isophote shadings or a clear-coated
material, lines and points, a light that follows the camera or a sun with soft shadows on a floor, a frame drawn every
frame). Both were moved from the apps as they were: the apps' pictures are main's to the pixel
(`test/testAppsDraw.cjs` holds each app's real build to a frozen copy of main's drawing).

**Exact curves (#255).** A previewed curve whose value has an exact form (`WireValues.exact`: degree, knots, points,
weights) is no longer drawn from its polyline. The adapter cuts it into rational Bézier spans
(`packages/draw-three/src/Spans.ts`, knot insertion after Piegl and Tiller), puts their homogeneous control points in a
float texture, and draws each segment as an instance of three's wide-line quad whose two ends the vertex shader
evaluates on the span (`Curves.ts`, de Casteljau); width, caps, colour and the hidden copy stay three's `LineMaterial`.
Before each render the segments are planned again for the camera: a span's pieces off the screen are left out, and
each piece takes the number of steps that Zheng and Sederberg's bound (ACM TOG 19(1), 2000) proves within a quarter of
a device pixel of the projected curve, so a circle stays round at any zoom (`testDrawCurves.cjs`: 1x to 1,000x). The
pick reads the planned segments, evaluated in double precision. Limits: a function curve, a curve of degree over 11,
or one whose knots are not clamped is drawn by its polyline as before; the solid's own edges, the viewer's and the
playground's lines (`createStage`) still draw polylines; WebGL 2 only (no WebGPU path yet). The GPU evaluates in
single precision about the centre of the curve's control points: past about 10,000x on a curve tens of millimetres
long, the segments' ends can wander by a fraction of a pixel (the pixel test stops at 1,000x). A piece still too big
after 24 halvings (in practice one crossing the eye's plane) takes 256 segments and is not held to the quarter pixel.

What each app keeps: its framing (`editor/fit.ts`, `viewer/frame.ts`, `playground/frame.ts`: the camera's numbers are
the app's choice, computed to the bit as before), the meaning of a hover or a pick (the viewer maps a picked triangle to
its item), the colours of a field (the viewer's colour ramps, handed over as per-vertex colours), and its files (the
playground's STL, `playground/stl.ts`).

Known limits, written down: one draw call per part (no batching); drawing in world coordinates, so precision falls far
from the origin; picking by a ray against the drawn triangles, on the main thread; WebGL 2 only; no sections yet (the
owner's decision of 2026-12-15 on #195: they come after a UI/UX pass on how an app offers them). What moved to #389
(milestone 5, the exact view): the WebGPU renderer, TSL shaders, batching, eye-relative drawing, and GPU-id or BVH
picking. Add-ons will plug into this plain-data interface, per #390.

**Exact shading (#256).** A part handed to `createDrawing` with its exact data (#254: each corner's (u, v), each
triangle's B-rep face and the faces' NURBS surfaces, `DrawPart.exact`) is shaded with its exact normal at every pixel.
`Patches.ts` cuts each face's surface into rational Bézier patches (every inner knot raised to full multiplicity in one
pass, Piegl and Tiller A5.6) and packs them into three float textures (control points about the part's centre, faces, knots); the
fragment shader (`ExactSurface.ts`) finds the patch under the pixel's interpolated (u, v), evaluates it with its first
and second derivatives, and takes the unit normal of S_u x S_v, turned to the eye, and the mean curvature. The lit
materials get it after three.js's own normal (and after a look's own change of the shader); the view keeps its exact
uniforms, its analysis material and the plain material's exact copy for its whole life, so a new part changes only
the uniforms' values there (a part's looks still get new materials, compiled again, as before #256); `Drawing.shading` also offers reflection lines (`zebra`), the mean
curvature (`curvature`: red where the part bulges, blue where it is hollow) and three data pictures for tests
(`normals`, `parameters`, `faces`, read with `toImage`). `testDrawExact.cjs` holds the drawn normal of every pixel inside
a face to the kernel's within 0.1 degree at 1x and 50x (measured: 0.008 degree, against 8.9 degrees for the mesh normals
on the G2 fillets), the zebra to the kernel's stripes and the curvature colour to the kernel's sign; it also holds the lit
picture, with and without a painted band, to the same part meshed far finer (at 1x, 31 pixels off by more than 8
levels on the G2 box against 368 with the mesh normals); `testPatches.cjs`
holds the packed patches' point, normal and curvatures to the kernel's on every face.

In the editor, the view scene of the shown part carries the exact part (the quality profile's `meshes.brep`, which the
editor's view turns on) and the solid is shaded from it once the view mesh arrives; a menu over the 3D view picks
Studio, Zebra or Curvature (`testEditorShading.cjs`). The analysis mesh drawn before the view mesh has no exact data:
the zebra then follows its mesh normals, and a chosen curvature is drawn lit until the view mesh arrives (a part with no
exact surfaces at all, a lattice or an open result, stays lit, with a note saying its curvature is not measured).
The shelf's pieces stay lit by their mesh normals (no menu there), and the GPU preview draws in its own way (#497).

Known limits: WebGL 2 only (no WebGPU,
#389); single-precision control points, so the curvature is good to about 0.002 per mm (the curvature view's full colour
is 0.1 per mm) and the normal to a hundredth of a degree; a face of degree above 7 in either direction, with unclamped
or decreasing knots or a weight not above 0, keeps its mesh normals (`PATCH_MAX_DEGREE`); so do the pixels at a pole or
within a thousandth of a collapsed edge, and a patch a thousand times longer than it is wide (`EXACT_POLE_SINE2`,
`EXACT_POLE_RATIO2` in `Tolerances.ts`), and in the curvature view all these pixels show the white of a flat surface,
not a measured curvature (the shader has none to show there); the surface is evaluated at the (u, v) interpolated across the mesh's
triangle, not where the pixel's ray meets it, so the normal drawn is that of a point a little off the pixel (measured
by `testDrawExact.cjs`: up to 3.7 px at 1x on the tulip lamp's stem, where the interpolation runs along the stem, and
11 px at 50x on the G2 box, mostly the mesh's own chordal gap), and its rate of change can step at triangle edges (the exact way:
a few Newton steps of the ray against the patch from the interpolated (u, v)); the silhouette is
still the mesh's (a pixel or two along it can show the surface from behind, where the normal is turned to the eye); a
crack of the display mesh narrower than a pixel still shows through the antialiasing, as before.

## View adapters and the overlay layer (#650)

The editor's 3D view is drawn through one interface, `ViewAdapter` (`packages/draw-three/src/ViewAdapter.ts`, types
only): an adapter draws the view its own way and answers with plain data, its camera (`camera`, `project` a model point
to the view's pixels, `size`, `onFrame` after each picture), its pick under a pixel (`pick`, `unlight`) and what it can
draw (`capabilities`: the shadings it offers, what its pick can name, the shelf, the previews). The interface sits in
the drawing package because the editor, the viewer and the check pages all reach it already, and the adapters that
draw (main's mesh, the rays next) live there; its file imports no three.js, so a reader of the types pulls no renderer.

The first adapter is main's mesh view: `meshAdapter( createDrawing( … ) )` (`MeshAdapter.ts`) answers from the drawing
itself, which is unchanged but for two things: it reports `project`, computed as three's CSS2DRenderer computed a
label's place (the same steps and precision, so the labels keep their subpixel), and it no longer draws the shelf's
labels. Its pictures stay main's: `testAppsDraw.cjs` and `testDrawThree.cjs` hold them to the frozen copy of main's
drawing, the shelf's labels included (the same boxes and transform strings as main's), and its pick names the same face,
piece or value as main's at every pixel of their grids.

The **overlay layer** (`editor/overlay/`) is the HTML laid over the view, independent of any canvas: the shelf's labels
(`labels.ts`, placed from the active adapter's projection after each of its frames), the hover (`hover.ts`, which asks
the adapter's pick for the card under the pointer), and the "View" menu (`ViewMenu.tsx`): the ways of drawing the view
the machine offers (Auto, the default since slice 7, Rays and Mesh) and what the active one can draw. The
shading menu offers the active adapter's shadings only. The labels' layer sits inside `.view3d .viewport`, after the
adapters' canvases (the check page's pictures of the 3D view include it); the menus, notes, badge and cards sit beside
it in `.view3d`. `npm run layers` holds the overlay to the interface: a file there imports its own folder, `react`, and
the drawing package's types alone (docs/packages.md). `testViewAdapter.cjs` drives the overlay through a stub adapter
and through the mesh adapter (a label's anchor on its point's projection, computed by the spec from the camera's
numbers, to half a pixel), and `testEditorView.cjs` reads the editor's menu, hover and labels.

**Rays** (#650, slice 2). A part whose operands all have a formula (boxes, cylinders, the catalogue's cone, prisms, and
their unions, intersections and differences: `Model.previewTree`) is drawn by casting one ray per pixel against the
formulas, with no mesh (S. D. Roth, "Ray casting for modeling solids", CGIP 18(2), 1982). The kernel writes the program
and its numbers (`RayPlans.plan` in `src/model/RayPlans.ts`, from the packed numbers `Canonical.insidePacked` and
`Canonical.hits` read): along a ray, every crossing of every operand's boundary is found by formula (a box's slabs, a
quadric for a cylinder's or a cone's side, discs for their caps, lines and circles for a prism's sides and rounded
corners), the crossings are sorted and grouped by one rule: crossings within a hair of the group's first
(`RAY_HAIR_ABS` + `RAY_HAIR_REL` · t: 0.0021 mm at 100 mm, 0.0201 mm at 1,000 mm) are one when they come from
different operands (a face two operands share) or from the same face of one operand (a root found twice: the two roots
of a ray grazing a curved side, the joint of two segments of a profile, which `rayConsider` already keeps once), and
never when they are two different faces of one operand (an operand's own plate, however thin, stays); a crossing whose
normal vanishes (a cone's apex) names the point only when no other of its group can, the point then facing the eye; and
the part's Boolean expression is read between crossings,
never on one; the first crossing where the ray enters the part is its point, named by the operand's face
(`RayPlan.faces`, the built part's persistent names). `RayPlans.trace`, `inside` and `length` are the same steps in
TypeScript, read from the plan's float32 numbers but computed in float64: the tests cast their rays without a GPU, and
the shader, which computes in float32, is held to them ray for ray (`testRayDraw.cjs`: within 0.001 mm off the edges;
0.00005 mm measured on SwiftShader). A crossing a hair past a face's rim is still taken (`RAY_RIM`), so that a ray
through the rim between two faces leaves no pinhole, and a round's side is solved from the ray's point nearest its middle
(Haines et al., Ray Tracing Gems, ch. 7, 2019), which keeps float32 from cancelling the hit's digits, also on a ray near
its axis; its equation is taken as linear by a share of |d|^2, so a placement's scale does not change it. The drawing package draws a
plan (`createRayView`, `packages/draw-three/src/RayView.ts`): one triangle over an opaque canvas, the plan's GLSL, the
mesh view's ground grid, nothing past the camera's far plane (as the mesh view clips it), four more rays on edges only (written out: a loop of them miscompiled on a real GPU, #614), a pick
by one ray, and a new tree's program compiled in the background (three's `compileAsync`, KHR_parallel_shader_compile
where the browser has it), the picture before kept until the new one has been drawn and finished by the GPU; a program that does not compile or
link is never swapped in: `drawn()` resolves false, `failure()` gives the driver's log, and the picture before stays. A slider
that changes sizes alone changes uniforms only. `testRayPlans.cjs` holds every crossing of each kind of shape to its
boundary, the first point kept along 2,000 rays to the built part's first crossing within 0.05 mm on the face the built
part names there (the wall bracket and the batten bracket at five settings), and the volume by rays to within 0.2 % of
the exact one; `testRayDraw.cjs` draws the same parts in Chrome and holds the ray picture to the built part's view mesh
(at most 1 % of the part's pixels differ, all within 2 px of an edge).

Slice 3 (#650) adds two shapes. An **extrusion** (`CanonicalRegion`, `src/model/CanonicalRegion.ts`): a profile of
curves of degree 3 at most (lines, arcs, conics, cubic splines; holes) swept straight along z, its curves cut into
rational cubic Bézier segments (a line or an arc raised exactly). A point is in its region by the parity of a half-line's
crossings; a ray meets a side where a cubic in the segment's parameter vanishes, and the caps where the ray's point is in
the region. Roots come from `RayRoots` (C. Yuksel, "High-Performance Polynomial Root Finding for Graphics", Proc. ACM
CGIT 5(3), HPG 2022): the roots of each derivative split [0, 1] into intervals where the level below is monotone, each
root is closed by Newton's steps kept in its bracket, then polished by one more. No root is missed however close two
are, so no tolerance is waived. A **polyhedron** (`CanonicalPolyhedron`): planar polygons. A convex one is met by Kay
and Kajiya's slabs and needs two crossings; any other is met face by face, with membership by parity along a fixed
direction. Sketched extrusions (`profile/extrude`, the `extrude` feature) and the catalogue's primitives use them:
`Catalog.describe( name, values )` gives an entry's `BrepOrigin` (a prism's pieces and height, a pyramid's or a
polyhedron's polygons, a box), derived from the same declaration as its build, and builds no face. Every prism,
section, pyramid, frustum, antiprism, bipyramid, wedge and the 33 polyhedra are covered
(`testRayShapes.cjs`, 500 rays each). A ray's list keeps its 32 nearest crossings (`RAY_MAX_HITS`, 128 before slice 4; the same first points on every part
tested). A ray that meets more is followed past them in windows (`RayPlan.windows`, at most `RAY_MAX_WINDOWS`, 64): the
walk to its first point, and its length inside the part, stop at the last group of crossings a full list holds whole,
and the crossings beyond it are gathered again (the stack of 40 plates and the row of 40 slots of `testRayPlans.cjs`
and `testRayDraw.cjs`, 80 crossings a ray). Limit: a ray whose crossings outrun its last window is never taken to miss
the part (its point is the last group's, which may lie nearer than the true one), and its length is unknown: the
volume by rays then gives no number rather than a smaller one. Where faces of two operands coincide at the point a ray
enters the part, the point is named after the earlier operand (among those whose normal does not vanish). This is a
heuristic, measured on these parts: it names every first point of the TV support's façade and support and of the six
windows as the built part does (97.5 % on the façade by the normal's sign), not a rule the kernel guarantees.

A **revolution** (`CanonicalRevolution`, plan 03-02) turns a meridian round z: the same packed region as an extrusion's,
x the radius and y the height, and a point is in it when (hypot(x, y), z) is in the region. A ray, taken from its point
nearest the shape's middle (well defined for any direction, a ray along the axis included), meets a segment where a
polynomial of degree 6 in its parameter vanishes, `a (Z - pz W)^2 + 2 b dz (Z - pz W) W + dz^2 (m^2 W^2 - X^2)` (the
ray's squared distance from the axis and its height matched, the ray's parameter eliminated), its roots by `RayRoots`.
The ray's parameter at a root comes from the height or from the circle (solved without cancellation), whichever changes
faster along the ray (by the ray's steepness alone, a ray running along a parallel lost half its float32 digits there);
a ray level to the float's precision, whose polynomial is a square, is caught at the turns of the polynomial where it
touches zero (`RAY_TOUCH`). A ray within 1e-4 of level makes the polynomial nearly a square: its two near roots
each give the circle's nearer half first, and the other half (which stands for the next root's crossing, off it by
the gap of their heights times the surface's slope) only after the segment's roots; a turn between two roots is no
touch. Measured on the torus, the egg and the jug (8640 rays each, dz from 0 to 1e-4, `testRayShapes.cjs`): every
crossing flips the membership along the ray, or lies within 1e-7 of the part's size of the surface (near a top or
bottom parallel, where the ray runs along the surface and its parameter is ill-conditioned, not the point), or is a
graze within `RAY_RIM` of the size (a touch where a level ray passes a parallel without crossing it: 0.9 % of the
torus's crossings, which change nothing, as the membership is read between crossings). A segment whose heights the ray never reaches while within its largest radius is
skipped (`RAY_SEGMENT_MARGIN`). So is one whose box the ray's path does not meet (#650 slice 7f): its heights
grown by `RAY_SEGMENT_MARGIN` of the size give a range of the ray's parameter, over which the ray's squared distance from
the axis (a parabola) must reach the box's squared radii, grown by twice that of the size squared; a hundred times the
most a crossing may lie off its point, so a segment refused this way would have given no crossing. Measured on the shelf
of 73 pots (own and generic programs), the vase and the TV support (own and faster programs): depth, normal, leaf and
shaded pictures the same byte for byte as without the test. On the shelf, about 29 segments were solved on a ray that
meets a pot, now 4 or 5. Turned sketches (`profile/revolve`, the `lathe` feature), the `revolve` feature and the
catalogue's revolutions (cylinder, cone, rounded cone, ogive, sphere and its caps, zones and sectors, spheroid, capsule,
paraboloid, lens, torus, tubes, eggs) use it. A lathe of less than a full turn keeps the mesh.

A **pipe** (`CanonicalTube`, plan 03-03) is a canal surface: the points within its radius r of its rail (the curve
through the feature's points), cut square at the rail's ends. The rail is packed as cubic Bezier segments (each with a
bounding sphere), halved until each turns at most `TUBE_TURN` (an eighth of a turn: a rail through four points far
apart is one cubic, whose foot was otherwise found 1.4 mm too far, and the march passed the wall), and the distance to it is found per segment (`TUBE_SEEDS` seeds, then `TUBE_NEWTON` Newton steps on the
foot's equation), skipping the segments whose sphere is further than the best foot so far. There is no closed form for a
ray's crossings, so the ray is marched by sphere tracing (Hart, "Sphere tracing: a geometric method for the antialiased
ray tracing of implicit surfaces", The Visual Computer, 1996) on g = |q - foot(q)| - r, which is 1-Lipschitz: a step of
|g| never passes the surface. A step is at least `TUBE_FLOOR` r (and the ray's span inside the segments' spheres over
`TUBE_STEPS`), so a ray running along the wall still ends; a step whose ends differ in sign is closed in by
`TUBE_ILLINOIS` steps of false position, the Illinois variant (Dowell and Jarratt, BIT, 1971; 6 where 20 halvings were
taken before slice 4, held by the same tests). Since slice 4 each ray lists the segments whose sphere grown by the radius it
meets, with their range of t (at most `TUBE_LIST`, 32; a ray that meets more searches every segment): a point is
searched only against the listed segments whose range holds it, and outside the tube a step goes at most to where the ray
enters the next listed sphere, since no wall of a segment lies outside its grown sphere and a ray that has left a sphere
does not meet it again; where no listed sphere holds the point, the step goes there at once. On a polynomial rail, the foot last found
on a listed segment starts its Newton's steps at the next point (`TUBE_WARM`, 2, with no seeds); a rational rail's foot
is sought afresh at each point (its speed along s is uneven, and a warm start could settle on a point that is not the
nearest). These levers change none of the numbers `testRayShapes.cjs` prints for the seven pipes (memberships,
crossings, first points, volumes) nor the pixels `testRayDraw.cjs` counts. A crossing whose foot is a rail's end belongs to its cap, which is crossed as its plane within the disk. Faces:
"tube", "start cap", "end cap". The pipe is the ideal one; the built pipe is a swept surface fitted to it within
Sweep's 1e-3 mm. Limits: the volume is pi r^2 L only while the rail's radius of curvature stays above r (a rail that
bends tighter folds the pipe into itself, and the formula's pipe is the union of the disks, not the kernel's surface);
the march costs about 0.3 to 2.7 ms a ray in the TypeScript twin on the samples. Slice 3's march took 110 to 180 ms a
frame on a recent laptop GPU on the helix tube and the vine column; with slice 4's levers (the segments listed, false position, the
warm start, 32 crossings kept), from a slider's input to the new picture by rays during a drag, at 1280 x 800 and
device scale 2 on a recent laptop GPU (`tools/exact-view/latency.cjs`, medians of two passes, measured by hand on
2026-12-21, not a gate): the vine column 26 to 27 ms (the spike 18 to 27), the helix tube 40 to 41 ms (the spike 18),
the fern sprout 29 ms (the spike 32), and the EIA2 krater 36 ms (the spike 33), within the bar of about 35 ms for the
vine column and 45 ms for the krater. The helix tube is the slowest: its picture takes 14 ms of the GPU's time a value,
as the spike's, and the rest is the preview engine's round trip and the volume by rays at each value. Slice 7 (Auto
picks rays only for the parts that meet the bar) decides where the rays are the default.
`testRayShapes.cjs` holds the five sample pipes and two of its own (straight, and bent through four points) to the
built pipe: membership outside 1e-3 mm of its boundary, every crossing flipping the membership, the first point within
0.05 mm on the face of that name, and the volume within 0.2 % of pi r^2 L; `testRayDraw.cjs` draws the art nouveau vase
and the helix tube.

Limits: a twisted or tapered extrusion, a curve of degree above 3, a part turn, the catalogue's ellipsoid, lofted vase and
bent pipe and sweeps have no formula yet, and keep the mesh; the rays draw all 97 of the menu's parts
(`testRaysCoverage.cjs`). These shapes have no display mesh, so the
GPU preview of a drag refuses them with the words it had before (`ModelPreviewLeaf.meshless`). A plan whose numbers pass
the device's uniform vectors (`maxVectors`) is refused (WebGL 2's least is 224; SwiftShader gives 4096); reading them
from a data texture is a later slice. `testRayShapes.cjs` holds each new shape's membership to the exact faces
(polyhedra: to their built mesh, which is their faces exactly), each crossing to its boundary, the first point along each
ray to the built part's export mesh at 0.002 mm, named as the built part names it, and the volume within 0.2 %;
`testRayDraw.cjs` draws the sketched plate, the TV support's attachment, the six windows, the pottery's krater and
amphora and five catalogue parts. A pixel's depth differs when it is more than 0.1 mm from the built part's, except
where the built part's depth is steep (more than 1 mm a pixel: silhouettes, faces seen edge on): there it differs only
when it lies more than 0.1 mm outside the range of the built part's depths over the pixel and its 8 neighbours. Comparing
pixel by pixel counted that slope sampling, not the rays (the krater 1.104 %, now 0.093 %; the amphora 0.906 %, now
0.126 %). A leaf moved 0.1, 0.15 or 0.3 mm along the normal of a flat face seen at 54 degrees is still seen (69 to 71 %
of the sketched plate's pixels flagged); with the 3 x 3 range everywhere, a shift of 0.15 mm hid in it.

The **Rays adapter** (`raysAdapter( drawing, host, options )`, `packages/draw-three/src/RaysAdapter.ts`) is the View
menu's "Rays". It lays a ray view's canvas over main's mesh drawing, which it keeps: the drawing turns the camera and is
what the overlay's labels are placed from, and the rays repaint after each of its frames that moved the camera or the
size. The editor gives it the plan of the part the mesh shows, the last exact result of the one solid that built
(`editor/rays.ts`, `RaysFeed`: the preview tree of the document that result was built from, kept as the result arrives,
then `RayPlans.plan`); after a failed edit both views keep the last part built, and Rays chosen later draws that part,
planned before the adapter is made active (the mesh, which shows that result, stands in until the plan comes). The trees
come from a second engine in a worker, the preview engine (`editor/previewTrees.ts`, the engine's `preview` request,
#650 slice 4): the page's thread solves no sketch, a tree never waits behind a build, and the preview engine's model reuses
each drawing's last diagnosis while only values move (`Model.previewTree`; an evaluation never does). Limit: the key
that says a drawing's shape is unchanged leaves its values out, so a drag that passes a value where the drawing's rank
changes (two lines made parallel, a dimension that makes a constraint redundant) is previewed with the diagnosis made
before it, until the release's evaluation diagnoses afresh: the preview may then solve or refuse where the built part
does the other. One tree is asked at
a time per use, and a value sent meanwhile waits, the newest taking the place of an older one. Under Rays, a slider dragged
slowly is drawn by rays, each value's tree planned as it comes and never an older value over a newer one; the drag's last
part stays until the exact result of the released values is planned. Where the rays do not draw (Mesh chosen, the shelf,
an unknown device limit), the GPU preview (#497) draws the drag, from the same preview engine. While a drag lasts, the rays draw one device
pixel per CSS pixel (`RaysAdapter.moving`, `RayView.size`'s ratio: a quarter of a ratio 2 screen's pixels), and the
exact result is drawn at the screen's ratio again. Under Rays, the readout gives the **volume by rays** of the part drawn
(`RayView.volume`): n by n parallel rays cast up through the plan's box (`RayPlans.bounds`), one in each cell at a place
drawn from the cell's index by an integer hash, each giving how much of it lies in the part (the shader's `rayLength`,
the twin's `RayPlans.length`), summed into a float target and read back behind a fence, so that a picture never waits on
it. 160 by 160 while a value is dragged (said as approximate, the readouts waiting for the exact part), 480 by 480 once the
exact result is drawn, with its gap to the exact volume. On SwiftShader, at 480: the wall bracket within 0.002 % of its
exact volume, the EIA2 krater within 0.011 % of its print mesh at 0.002 mm (the verdict's volume of a turned part reads
its 64-facet mesh and is 0.16 % low, #612), a plate with a bore within 0.006 % of its closed form (`testRayDraw.cjs`).
The volume's program is a second shader per tree (`RAY_VOLUME`), compiled in the background on first use; a picture's
shader leaves `rayLength` out. The volume is drawn only once the GPU has finished the picture before it (a fence): sent
right behind it, the driver may run the two as one batch, and the picture is then seen only when the volume is done too
(the vine column in the rays' worker, #650 slice 7b: pictures 15 to 50 ms late on the values a second tree drew with its
first program). The
mesh stands in, and the adapter's `fallback()` says why in a note over the view (`.view-note`), when the GPU is emulated
in software (the editor reads the renderer's name once, from the mesh drawing's own context when the view is made, by
`WEBGL_debug_renderer_info`: read later from a new context, it waited 140 ms on the busy GPU process; SwiftShader,
llvmpipe, softpipe, WARP; no canvas is made, so the page never waits for a picture by rays), when an
operand has no formula (the note names it in the View menu's words, from the node's type: 'the extrusion "plate" is not
drawn by rays yet', `editor/rays.ts`), on a shelf one of whose pieces has no formula (the note names the piece), when the browser gives no WebGL 2 context or loses it (a picture
being finished when the context goes is never shown, no plan is made or refused while the device's limit is unknown,
and once the context is restored, after three's own handler, the programs are compiled anew and the canvas is shown only
with the part drawn), when a
plan's shader does not compile (the note quotes the driver's first line), and while a new tree's program compiles (the
rays' canvas stays hidden until its first picture is drawn). A theme change gives the rays its colours
(`RaysAdapter.colors`).

Slice 5 (#650) dresses the ray picture. **Looks:** the picture is lit by three's own physical material
(`MeshPhysicalMaterial`, the mesh view's), its fragment shader taken over in `onBeforeCompile`: three's `main` becomes
`rayLit`, the lighting of one hit, with the hit's exact normal, its view position, and its look's colour, roughness,
metalness and glaze; the environment is the mesh view's (a PMREM of three's room at sigma 0.04, drawn again after a lost
context) and the tone mapping its ACES filmic at the editor's exposure (1.05). Each face's look comes from the scene's
looks by the built part's face names (`lookStyles`, `Looks.ts`: the last material over a face and every paint over it in
order, a face the exact part split in pieces wearing its whole face's look) in a small float texture of styles; the
paint's box is the built part's, moved side by side with the plan's bounds while a value is dragged (`RayView.looks`,
given by `RaysFeed.dress` with each exact result). Paint, grain and motifs are the mesh view's GLSL (`LOOK_FUNCTIONS`),
shared by both views. The ray program is compiled for what the part's looks use (`LookFeatures` in `RayView.ts`): no
look code for a plain part, the grain, the paint layers and each motif only where a face wears them (`lookFunctions`), and
three's clear coat only where a look has a glaze; looks that use something new compile the program again in the
background, the picture before staying. On an edge, a pixel's four more rays are traced one after another (a loop of
traces drew 3 to 5 ms slower after the GPU idled, on Metal) and the hits, kept in plain variables, are lit in one loop, so
that three's lighting is copied once into the compiled shader; an edge ray on the centre's face, about as far, takes the
centre's light. `testRayLooks.cjs` holds the two views of the same part to each other face by face, off edges, on
SwiftShader: mean colours within 3 levels and 98 % of the pixels within 8, on a dressed pot (copper, a glazed body with
a band and a frieze, raw stoneware inside), a plain part, each organic motif (vine, flower, feather, spiral) and the pot
dragged taller. The ray program's own uniforms take 60 of the 64 vectors kept for them (`RAY_OWN_VECTORS`, counted from
the linked program). **SVG motifs** (`SvgMotifs.ts`): each renderer has an atlas that holds the SVGs its view's looks wear
now and no others (`keep`), and halves its cells only past the device's largest texture or a canvas of 4096 x 4096 pixels
(`SVG_AREA`, the largest Safari for iOS gives a 2D canvas), so any number of SVG motifs is drawn (the spike drew 8); ten
are tested in both views, and an SVG edited 20 times leaves the atlas as it was. Where the browser refuses the canvas,
the motifs are drawn as plain bands and the failure is said once. **Shadings:** Rays offers Studio, Zebra and Curvature.
Studio and Zebra are one program, switched by a uniform (switching compiles nothing); Curvature is the plan's program with
its probe rays (`RAY_CURVATURE`), compiled in the background when it is chosen, the picture before staying until it is
drawn, so that Studio and Zebra never pay for the probes' copy of the plan. Zebra is the
mesh view's formula on the ray's exact normal. The mean curvature is measured by four probe rays round the hit: each
starts h = `CURVATURE_STEP` (0.02 mm, never under 2e-5 of the hit's distance from the origin) along a tangent and along
the normal and is cast back along the normal; the hits and their normals, as central differences, solve the Weingarten
equation on the tangent plane (do Carmo, 1976), with a relative error O(h² κ²). Where one probe of a tangent leaves the
face (within h of an edge) that tangent's difference is one-sided, from the hit itself (relative error O(h κ)). It needs
no exact data in the scene. `testRayLooks.cjs` holds the zebra's stripes to the formula at the built surface's exact
normal (every judged sample of a torus and a cylinder) and the curvature to the kernel's exact mean curvature within
2 % + 2e-4 /mm (the egg, the torus, a cylinder, a ring's concave bore, and samples within 0.02 mm of a cylinder's rim,
one-sided; worst sample 6 % of that allowance). Limits: where the surface is convex with a radius under about h, a probe
misses the face and no curvature is given (drawn flat); where it is concave with a radius under h·√2, a probe starts
inside the material and meets another face; where both probes of a tangent leave the face, no curvature is given; an
antialiased edge pixel's four extra rays take the centre's curvature; the hover tint is not drawn on the analysis
shadings. **The exact way**, not built yet: the plan emits each leaf's shape operator with its formula, in closed form for
the quadrics (plane, cylinder, cone, sphere) and the torus, and from the gradient and Hessian of the implicit function for
the formula leaves (R. Goldman, "Curvature formulas for implicit curves and surfaces", Computer Aided Geometric Design
22(7), 2005), so that the shader reads the curvature at the hit with no probe and no step. `testRaysAdapter.cjs` reads these on SwiftShader (the screenshot while the shader
compiles is the mesh's; the rays' pick names the mesh's face at every pixel of a 32 by 24 grid off the outline; a
context lost at the first picture's fence, with the rays drawn, or while a shader compiles, then restored),
`testEditorRays.cjs` what the editor gives the adapter (after a failed edit, after the shelf, while the limit is unknown), and
`testEditorView.cjs` the editor under Rays on SwiftShader (the note, no rays' canvas, a face named and an answer within
1 s).

Slice 6 (#650) draws **the shelf by rays**. The preview engine answers `{ kind : "preview", outputs : "all" }` with
every output's tree from one prepared document (`Graph.previewTrees`, `Model.previewTrees`: the outputs compiled once,
prepared together under one union, each sketch's solve kept by its text across edits, each output's tree read alone). An
output that cannot be read, or whose preparation fails, is said for itself and the others are given (a failed joint
preparation prepares each output alone, so while one sketch is broken each shelf edit prepares the outputs one by one,
the 73 of the pottery included); a document that cannot be compiled at all (an output that names no solid node)
still throws, as `evaluate` does. The feed (`RaysFeed.shelfFrom`, `raysShelf`) takes each piece's **exact box** from its
leaves' support functions (`RayPlans.leafBoxes`, `RayPlans.box`, `src/model/CanonicalSupport.ts`: h(v) = max v·p per
kind, a curve's by dense samples, branch and bound on its spans' control hulls and a golden-section search, to
`SUPPORT_T_TOL` of a span; R. Schneider, "Convex Bodies: The Brunn-Minkowski Theory", 1993), kept per piece by its leaves
and expression (not the document's parameters), lays the pieces out with `Shelf.layout` and the document's `view.shelf`,
as the mesh's shelf does from the view meshes' boxes (so the two layouts agree to the view mesh's facet sag, about 0.1 mm
at the editor's chord), and composes them as one tree (`RayPlans.shelf`, each leaf moved by its piece's move;
`RayData.pieces` names each leaf's piece, so the pick names the piece on the shelf). The plan
(`RayPlans.plan( tree, { islands, dataTexture, leafBoxes } )`) splits the top union into **islands**, operands merged
while their exact boxes, grown by `RAY_ISLAND_PAD`, meet; a ray traces only the islands whose box it enters before its
nearest hit so far, each alone with its own windows, and the point tests read the current island's leaves only. Past the
device's uniforms, its numbers are read from a float texture (`uPreviewData`, `RayPlan.dataWidth` texels a row,
`previewDatum`): one program for the whole shelf, its uniforms the same few. Each pot wears its own looks and paint box
(`RayView.looks`' `leafBoxes`, a row of the looks' texture; a part's shader reads the part's box, as slice 5's). Each
piece's **volume by rays** is measured island by island, each over its island's box with each ray's length counted in
that island alone (`RayView.volume( n, box, island )`, the shader's `gLengthIsland`), and summed (a piece of separate
bodies makes several islands); kept by piece, so an edit measures only the pieces it changed; the piece's card says it
("By rays: … cm³"). A piece one of whose islands holds another piece too (their boxes meet) has no volume of its own, and
its card says why. `testRayShelf.cjs` holds every pot's box to its turned meridian densely sampled (within 1e-4 mm), every
box to the export mesh (at 0.002 mm for ten parts of every kind, at 0.01 mm for the pots: within the mesh's own deviation
inside and 0.05 mm outside), the shelf's plan ray for ray to each piece's own (12 and 73 pots) and each pot's volume by
rays to Pappus's theorem on its meridian within 0.2 %; `testRayShelfDraw.cjs` draws a shelf of three pots on SwiftShader, two of
them framed alone within the coverage rule, the texture's picture equal to the uniforms' pixel for pixel, and each pot's
volume on the GPU within 0.2 % of Pappus. `tools/exact-view/shelf.cjs` times the preview worker's trees after an edit,
the shelf's first picture, and runs the coverage of 73 pots on a real GPU (`--coverage`). Limits of the shelf by rays:
the plan is made in the preview worker since slice 7e (below);
an edit that changes a piece's number of control points, spans or leaves changes the program's key and compiles the
whole shelf's program again (on a real GPU about 50 ms from the plan to its first full-size picture, which takes 0.2 to
0.35 s of GPU; a whole-shelf frame at the screen's ratio then takes about 120 ms, 8 a second); the shelf's labels stay the overlay's and a drag on the
shelf is drawn by the GPU preview. A new view draws its first picture at the drawing's size, never at its hidden
canvas's default (`RaysAdapter.show`): on a real GPU the shelf's first full-size picture right after
that resize took about 1.2 s of GPU and lost the GPU process, every WebGL context of the page with it, on half the loads.

Slice 7 (#650) makes **Auto** the View menu's default (the owner's decision of 2026-12-20): the menu lists Auto, Rays
and Mesh, and under Auto its panel says how the view is drawn now ("Drawn by rays …: about 27 ms (estimated) from a
value to the picture here", "(estimated)" until a drag's own latency is in the number, or "Drawn as the mesh: " and
why); no note is laid over the view under Auto. Choosing Auto again after Rays or Mesh forgets its verdicts, and every
part is timed anew. Auto decides **per part, by measuring on the device** (`editor/auto.ts`, `AutoChooser`). A part is
keyed by its ray plan's program key (its tree's structure, not its values; the shelf is one part). A new part is on
trial, drawn by rays, while `AUTO_PROBES` (3) warm latencies are measured: once the page is shown and quiet
(`pageQuiet`: its event loop's turns within 8 ms of each other for 250 ms, with the part drawn, so the exact result is
built, its meshes uploaded and no compile pending; probes taken while the page opened judged the vase, the vine column
and the fern at 36 to 65 ms on one load and 21 to 28 on the next), and after a first round that is dropped. A page never
quiet within 8 s keeps the part on rays, not judged, and the menu says "not timed yet, the page stayed busy" (with "a
drag will time it" where the rays draw its drags); once its program is drawn it is timed. Each latency is what a drag
draws a value through: the preview engine's round trip for its tree at the same values, on the drag's own channel, plus
planning it on the page, plus the GPU's frame drawn offscreen at the drag's ratio and timed to a fence
(`RayView.frameTime`, which says why when there is none: a plan superseded meanwhile is asked again, and only a GPU that
did not finish within 2 s counts, as 2,000 ms), plus `AUTO_REST_MARGIN_MS`, 10 ms, for what a drag adds (the input's
dispatch, the volume by rays, the dress, the mesh drawn under, the composition): the median of the gaps measured on
2026-12-21 between this estimate and `latency.cjs`'s drags (7 ms on the vine column, 10 on the fern sprout, 18 on the
helix tube). Their median at or under `AUTO_BAR_MS` (35 ms, XV-16's bar) plus `AUTO_TRIAL_BAND_MS` (8 ms, the measured
spread of the gaps above the median: 18 less 10) starts the part on rays, above it the mesh for good; a part started
past the bar says so in the menu ("estimated, past the bar", with "its first drags decide" where its drags are timed):
**the trial is an estimate that gives the starting view, and real drags then hold each part on rays to the 35 ms bar.**
Every drag drawn by rays feeds the verdict: a held gesture's values, from the input to the fence after the picture, one
in flight at a time, measured as they happen; a live gesture's values (quick rebuilds, #476; a run of them is one drag),
from asking the result's tree to the fence after its rays' picture, plus the margin; the shelf's live edits in the same
way. Its latest `AUTO_WINDOW` (7) drag latencies are judged, reaching back over as many drags as it takes, each drag
giving at most `AUTO_DRAG_SHARE` (3) of them, its latest, so that no single drag holds a majority of the 7: once the
window is full, which takes `AUTO_DRAGS` (3) drags or more, and short drags still fill it, their median above the bar
sends it to the mesh (a part never timed at rest is judged the same way). The mesh is final for the part for the page's
life, so a part changes its way of drawing at most once and the bar needs no hysteresis (`testEditorAuto.cjs` feeds 50
orders of the helix's fast and slow frames). A shader that does not compile keeps the mesh at once; a dropped context
shows the mesh at once, and the part is drawn by rays again once the context is back, until `AUTO_LOST_LIMIT` (2) losses
keep the mesh. A part with previewed values beside it is drawn as the mesh, which alone draws them; a part with no
formula keeps the mesh (slice 8 draws it by counting); a software GPU draws the mesh everywhere, as under Rays.

Under Auto **a view mesh is made only where the mesh is drawn** (#640's view-mesh part; `editor/autoView.ts`). An
evaluate request asks none (`quality : { meshes : { view : null, brep : false } }`) where Auto expects the rays to draw
what it asks: a GPU whose context is there, and the output's last plan drawn by rays and not judged "mesh" (an output
not planned yet is on trial). A single part whose program compiles is drawn meanwhile from the analysis mesh, and no
view mesh is asked for it (its program compiled in under a second on a recent laptop GPU); the shelf, whose 73-pot
program took from 2 s to more than 100 s, gets its view mesh asked once past `AUTO_COMPILE_WAIT_MS` (1.5 s), and only
while no ray picture of it has been drawn. The analysis mesh, the verdict and the exact result are unchanged, and the
STL is meshed by its own export request, as on main. When Auto stops expecting the rays for a result that came without a
view mesh, the editor sends the same document again, once per result, and the model's cache makes it a mesh, not a
build. The readout then says "Drawn by rays from the exact formulas: no view mesh is made; the STL is meshed from the
exact faces when asked", and the looks are placed in the part's exact box (`RayPlans.box`) where the view mesh's box
was. The editor only calls these; `testEditorAuto.cjs` drives them with a local engine (no refine reply at rest, one
after a loss or a fallback, the same verdict, volume, faces and STL bytes). On 2026-12-21, on a recent laptop GPU, the
pottery's shelf of 73 pots is drawn as the mesh under Auto: its frame takes 76 ms at the drag's ratio (its trees and
plan 37 ms), so turning the view would run at about 13 pictures a second by rays. Limits: #640 is met at rest, not
everywhere: a part's first view while its program compiles is the analysis mesh, coarser than the view mesh (under a
second for a single part), a shelf whose program compiles past 1.5 s gets a view mesh it may not keep using, and every
part Auto draws as the mesh has its view mesh as on main; a part on rays can run up to about 16 ms over the bar (the
band and the margin's spread) until 7 of its drag values are in, from at least 3 drags; a shelf whose rebuilds are slow
has no timed drags, so a shelf started past the bar stays pending (its menu says so, without promising that drags
decide); a part judged "mesh" stays so until the page is opened again, Auto is chosen again, or its tree changes
structure (another key); the gate's Chrome is a software GPU, where Auto draws the mesh, so the count of parts Auto
draws by rays and their latencies are measured by hand on a GPU (`tools/exact-view/auto.cjs`, `latency.cjs` with
`EXACT_VIEW=auto`).

Slice 7b (#650) makes **the Booleans of several operands fast** with two levers that change no pixel. On a recent laptop
GPU a picture's time was the root solving of every leaf's crossings and memberships (a ray meets about 3 leaf boxes of
the TV stand's but judged 66 memberships). **Leaves culled per ray** (`RayPlans.plan`, `RayPlan.boxAt`; S. D. Roth, "Ray
casting for modeling solids", CGIP 1982; T. L. Kay and J. T. Kajiya, SIGGRAPH 1986; A. Williams et al., JGT 2005): each
leaf's control-point box, placed by its matrix and grown by `RAY_CULL_PAD_REL` of its diagonal and the islands' pad, is
in the plan's values; a leaf whose box the ray's line misses gathers no crossing, and a point outside a leaf's box is out
of it without its formula. A box holds its leaf's solid (testRayPlans checks every crossing and every point in a leaf of
20 parts against it), so the answer is the same. A plan of one leaf, or whose boxes would pass the uniforms, is not
culled. **The root solver written for its degree** (`RayRoots.glslFor`, C. Yuksel, HPG 2022): the same steps as the
generic `raySolve`, in the same order, with the coefficients in variables a GPU keeps in registers, for a region's
cubics and a revolution's sextics. Both levers make a program that draws faster and compiles longer (on a recent laptop
GPU, measured fresh: a revolution's about 2 s more, the Booleans' culling 2 to 9 % more), so **a plan carries two
programs** (`RayPlan.glsl`, the reference program with no lever, and `RayPlan.fast`, with both): the view draws the first
at once, its first picture as before, then compiles the faster one in the background and swaps it in at a frame boundary
(`RayView.kept`, `keeping`); the pictures are the same bytes where this was checked (SwiftShader, in the specs), so the
swap shows nothing there. GLSL ES has no `precise`: another driver may order the two programs' arithmetic differently and
differ in the last bit. A key whose faster program
compiled goes to it at once when opened again. Auto judges a part on the program it keeps: its trial's frames wait for
the swap (`RaysAdapter.frameTime`), and a drag's values drawn by the first program are not timed. `RayPlanOptions.reference`
gives the plan without the levers, and testRayDraw and testRayShelfDraw hold both programs' depth, normal, leaf and
shaded pictures and the shelf's volumes to it, byte for byte, on SwiftShader. Limits: until the faster program is in (2 to 14 s on a
recent laptop GPU, measured 2026-12-21) a part's drags run at the reference program's speed and are not timed; the
volume pass keeps the first program; the brief's other levers were not needed (a ray already stops at the first group
where it enters the part, `rayResolve`; a lower pixel ratio while dragging would change the picture). Slice 7c (one
program for every part) generalises the swap.

**The rays draw in a worker** (slice 7b, the owner's decision of 2026-12-22). A driver compiles a program at its first
draw, on the thread that draws: on the page, a part's first picture held it 3.5 to 7.6 s and the swap 4.6 to 6.2 s. The
editor now hands the rays' canvas to a worker (`transferControlToOffscreen`; `editor/rayWorker.ts`, bundled as
`RAY_WORKER_SOURCE`) that runs the ray view (`RayWorker.ts`, `serveRayView`): its WebGL context, its programs and the
swap. The page keeps the DOM, the overlay, the menu and the mesh drawing, its canvas under the rays'; it speaks to the
view through `createWorkerRayView` (`RayViewWorker.ts`), a `RayView` whose answers it must give at once (`current`,
`keeping`, `failure`, `uniformVectors`) are the latest the worker told it, and whose others are promises. A plan's numbers
are copied into buffers that are transferred, not cloned, and its program texts are sent once a key. A picture comes
back by `picture`, a pick by `pickAt`; `RaysAdapter.pick` answers at once with the rays' answer once the worker has
given it for that pixel, and with the mesh's until then (it names the same face off the outline), lighting the face when
the rays' answer comes. The SVG motifs are read on the page (a worker has no `Image`) and handed to the worker's atlas as
bitmaps (`SvgHost`). Context loss and restore are the worker's canvas's events, told to the adapter; `frameTime`'s fence
is waited on in the worker; `settled()` is moved to the page's clock. Where the browser cannot hand a canvas to a worker,
or the worker gets no WebGL 2, the rays draw on the page as before (testRaysAdapter checks both). SwiftShader gives WebGL 2
in a worker: in the gate, testRaysAdapter covers the worker path (its picture against the page path's, its picks, a lost
context, a worker that fails, throws or breaks, a dispose during start-up). The gate runs testRayDraw and
testRayShelfDraw on the page path only; on the worker path (`RAYS_WORKER=1`, which nothing in the gate sets) they were
run by hand on 2026-12-22: testRayDraw 40 of 40 (the whole file, as on the page path), testRayShelfDraw 4 of 4 (before the review's
changes; on the page path after them, 4 of 4). #709 makes the gate run them on the worker path.
Measured on a recent laptop GPU (2026-12-22): the page's longest stall while a part's first picture is made fell from
3.7 to 7.6 s to 0.2 to 0.7 s, and during the swap from 3.3 to 6.5 s to 5 to 14 ms; the first picture comes as soon. Limit:
the browser's GPU process runs every context's commands on one thread, so a program the page compiles while the worker's
is being translated (the mesh's material with the part's looks, arriving after the plan) waits for it in a call three
makes that waits for an answer: that is the 0.2 to 0.7 s left (with the mesh alone, 19 to 27 ms). Waiting for the mesh's
first picture before sending the plan did not help (the mesh's material with the looks comes later still). Nor does the
mesh drawing compiling its programs without waiting (three's `compileAsync`): its polls and its first frame's checks
wait on the same thread, and deferred, they fell inside the worker's compile (the tulip lamp's stall rose to 3.2 s). The
stall stays as a known limit (the owner's decision of 2026-12-22, #650). The way to remove it later is to hold the plan
until the mesh's programs with the looks are linked, for at most 2 s: the stall would fall under 50 ms, and the rays'
first picture would come about 1 s later.

The page keeps **one picture in flight** (`RayViewWorker`): the worker answers a `render` once the GPU has finished it
(`settled`), and a plan, size or camera given meanwhile waits, each replacing the one before, until it answers; any other
call sends what waits first, so the worker sees the page's calls in order. Sent each, a value dragged faster than the GPU
draws queued behind the ones before: the vine column's values reached the screen 40 to 90 ms after their input (each
value's own frame, timed by a fence, 2026-12-22), against 26 to 40 ms now and 44 to 55 ms on the page path. The faster program is compiled only once no value has been dragged for
`RAY_SWAP_IDLE_MS` (1.5 s, the first picture counting as one), and swapped in after a drag: compiled during one, it slowed
the vine column's drag from 23 to 27 ms a value to 34. Limit, on a fresh shader cache only (a first open after the browser's cache was
emptied): a program's first draw compiles it and holds the worker's thread, so a value dragged in the seconds after the
faster program's compile starts waits for that draw, up to about 5 s on the vine column (two holds of about 5.8 s each,
the second not attributed yet); with the cache filled, none. A second context in the same worker does not help (its
first draw held the thread 5.8 s too, three's checks of the program off or on); the fix is a second worker that makes
that draw on a hidden canvas, slice 7c (below).

Slice 7c (#650) draws **a part's first picture with no compile, and a program's first draw in a second worker**. One
**generic program** (`RayPlans.GENERIC`) reads the part from a data texture (`RayPlans.genericData`): the plan's header,
each leaf's kind, offset and island, the expression as a postfix of bits (`RayPlan.code`: a stack of at most 31 bits,
`RAY_GENERIC_DEPTH`, so a tree nested at most 30 levels deep; a deeper tree has no code and keeps slice 7b's path), the islands' tables, then the rows and values.
It is the reference program of every kind, compiled with every look feature, once, when the view is made
(`RayViewOptions.generic`); the browser keeps it in its shader cache. Its pictures equal each part's own program's byte
for byte (testRayDraw: twelve parts of every kind, the Booleans of several, a part dressed in looks; testRayShelfDraw: the
shelf of three, plain and shaded), and so do its volumes. It costs about 1.2 times the reference program's GPU time (the
vine column at 2.5 turns, full frame on a recent laptop GPU: 122 ms against 103 ms, the faster program 64 ms), so the part's
own program replaces it as soon as it is compiled. The Rays adapter now draws in **two workers** (`createRayViewPair`, the owner's
decision of 2026-12-22), each with its own canvas and context. The front one draws what is on screen: the generic program
at once for a new part, or the part's own program once it has it. Once the input has rested for 1.5 s (`PAIR_IDLE_MS`), the
back one compiles the part's own program (`fast`, else `glsl`) and its volume program, draws them once on its hidden
canvas, then draws the latest numbers and camera; once the GPU has finished that picture, the page swaps the canvases at
the next frame (the class `rays-view` moves to the canvas on screen, `rays-back` to the other), and the drags go to the new
front. During that change of roles a drag's values of its tree go to the incoming worker alone (drawn by both, the two
pictures shared the GPU), and its canvas comes on screen once it has drawn the last value given (waited for up to four
times, so that a drag faster than its pictures still swaps, and never before the GPU has answered for the last picture
asked of it: a worker's `settled` asked while a picture waits behind the one in flight is sent after that picture. A
picture the GPU gave no answer for, past the fence's wait or with its context lost, drops the change at once, and it is
asked again only once the input has rested, so that the front, which takes the values again, waits at most one fence's
wait, 2 s, for it during a drag); a change
dropped gives the front the latest value at once, and a volume asked during the change is measured by the incoming
worker, which alone has the latest value. The first draw that holds a thread holds the back worker's, whose canvas no one sees. A new tree given before the
input has rested (a drag, a typed value) has its first program (`glsl`, role `back-first`) compiled in the back at once,
as slice 7b compiles a new tree's first program at once, but without holding the front's thread; its faster one and its
volume program wait for the rest. A volume asked before the part's own volume program is compiled and while the input has
not rested (the editor asks it as a drag slows) is measured by the generic program's volume program, which gives the same
number to the last bit; the part's own is compiled once the input has rested. The reason: a program's first draw (its
pipeline built by the driver, after the link) runs on the GPU process's one main thread, which every context's commands
wait for, so a compile in the back still holds the front's pictures while it lasts (measured on 2026-12-23 in a Chrome trace
of the vine column at turns 1.5 to 2.5: a volume program's first draw held the GPU process 382 ms and the picture on screen
403 ms; with an empty shader cache, the first program's two first draws held it 3.5 s each, which no change of ours can
shorten). For the same reason the back's first draw of a program is one pixel of its hidden canvas (the pipeline built), and
its whole picture is drawn once, as its canvas comes on screen; and a view draws nothing for a render asked when nothing
changed since its last whole picture (a new tree's picture is drawn as its program is swapped in, and the render asked
behind it drew it again; the same camera and size, which the page gives with each picture, count as no change). The front stays the front until the canvases swap (what is shown, hidden, picked and timed is its); the adapter
shows and hides the rays through the pair (`RayViewPair.display`), which applies it to whichever canvas is on screen; a
swap is dropped when a later one overtook it, the tree changed, a worker broke, a context was lost or the programs were
forgotten (a context given back) meanwhile. Each worker keeps the part's own program
it last showed aside while the generic program draws another tree (`left`), and a drag back to that tree is given to the
worker that keeps it, alone, and shown once drawn, with no compile (a worker given another tree to compile lets that
program go, and the pair forgets it held it). A lost context in the front worker shows the mesh until both are back. In
the back worker alone, whose canvas no one sees, the front draws on and no wait is ended: a tree routed to the back is
drawn by the front, which answers the wait for it; one the front cannot draw (Curvature, a plan with no tree, no generic
program yet) waits for the back. No change of roles comes until the back is back, and once the input has rested its
programs are forgotten and compiled anew (its generic program too: that compile's first draw holds the GPU's process, and
so the front's pictures, for as long as it lasts, up to the cold-cache compile; waiting for the rest keeps it out of a
drag). A part whose own program does not compile in the back (its view says why, `failure`) stays on the generic program,
and a wait for its change of roles asked later ends at once (false). A first program the back draws again with no compile
(a drag back to its tree) has its faster one compiled after the rest in the back or a view alone, never on a pair's
front. Where the second worker cannot be made, cannot draw or breaks while starting, the first draws alone and the second canvas is removed, as in slice 7b
(the generic program's picture first, then the part's first program compiled at once and swapped in, during a drag too,
and its faster one after the rest). Limits: the generic program has no Curvature (07c-CONTEXT D-03: its probes would make
the generic program's compile longer, for a shading chosen by hand), so a part shaded by curvature waits for its own
program, drawn by the back worker; the generic program's 1.2 times GPU cost holds for the values a drag draws on a new
tree until its own program is compiled; the part's own program pays the GPU driver's first-use cost on its first full
pictures, so on a drag that reaches a new tree one of the next three values can come out 10 to 50 ms slower than 7b's
same value, while the first value is drawn at once instead of 7b's 67 to 460 ms freeze (vine, 1.5 to 2.5 turns; the
owner's decision of 2026-12-23 in #650 lands it as a known limit, since whichever worker uses a new program first pays
it); on SwiftShader the generic program takes about 325 s to compile (once per browser run: the specs pay it,
not the owner).

Slice 7e (#650) moves **the shelf's plan into the preview worker**, **uploads only what a value changes** and **sends
the worker only what a value changes in the document**. The editor's worker serves the engine through a port
(`editor/shelfPlanning.ts`) that turns a shelf request carrying `raysShelf` (`{ maxVectors, have, trial }`, an extra the
engine copies into its reply) into the shelf's plan before the reply leaves: each piece's key, its exact boxes, the
layout, one tree and its plan, the numbers transferred, the programs only for a key the page does not hold (`have`). The
trees stay in the worker, and the page plans no shelf, at a result or at Auto's trial (testEditorAuto counts the page's
`RayPlans.plan` calls: none). The worker keeps each piece's boxes and its leaves' packing by the piece's key
(`RayPlanOptions.pack`, three quarters of a plan's time), and the last plan when no piece changed; its plan equals a
plan composed afresh number for number (testEditorRays, on the 73 pots too). A round of Auto's trial asks the same
document again, and pays what a value that changes one piece pays (a review's finding): it asks as a trial
(`ShelfPlanAsk.trial`), so the worker parses the document's largest node again, the engine solves one sketch again, its
cached solve not looked up (the preview request's `afresh`: the sketch of the most entities and constraints, solved with
its drawing's last diagnosis as a value's would be, the cache left as it was; testEnginePreview counts the solves: one),
the worker reuses no plan and boxes and packs again the piece with the most leaves (a spec counts the plans composed:
one per request, trials included), and the plan names that piece's numbers to upload again (`RayData.reupload`: its
leaves' rows, numbers and culling boxes and its islands' boxes, `pieceSpans`). The page shows that plan as a value's is
(presented, its numbers written and the piece's uploaded, the pieces dressed, their volumes asked) and times the round
from its ask to the GPU's end of the picture on the canvas, as a drag's value is timed, with no frame drawn offscreen
(testEditorAuto: each round presented, dressed and timed to the canvas, the same plan number for number). The same
document, so the same picture. A single part's trial is 7c's: its tree asked and planned on the page, then its frame
timed offscreen at the drag's ratio. Each probe is told to the page as a drag's value is. The document goes as a change
of its text (`editor/docText.ts`): the page finds where the request's text (the editor's `JSON.stringify` of the
document) parts from the text it sent last, and sends only that span; the worker keeps the last text and its document,
with where each node lies in the text, and parses again only the nodes the span touches (any other change is parsed
whole, and a worker that does not hold the base text refuses it, so the page sends the whole text). The change is found
in the text, never in the objects, because the editor changes some documents in place (`G().nodes[id] = …`): a spec
edits a document in place, replaces, adds and removes nodes, and holds the worker's document to the page's text
character for character. In Node on the pottery, finding the change takes 0.12 ms and applying it 0.39 ms, against 7.4
ms to clone the document. A value of the same tree is written into the texture each program reads (the part's own and
the generic program's), in place, and only its changed texels are handed WebGL, as update ranges cut at the texture's
rows; a texture not uploaded yet, a plan of another layout, or any texture after a lost context is restored, goes whole
(testRayShelfDraw counts the texels handed WebGL, on the page and in the worker: 132 of 1,024 for the cup made 0.5 mm
taller, and its pictures are those of a texture made anew, byte for byte, also for a plan of fewer numbers written into
a texture of the same height). The View menu and the Rays note read what they show from a small status
(`editor/viewStatus.ts`) that changes only when their words do: the rays' feed tells the page after each timed value, a
trial's probe or a drag's value, and the editor used to render again whole at each (16 ms on the pottery's page),
holding the page while the next value's tree and the frame's fence waited (testEditorAuto: 15 tells over a trial and a
drag, 2 renders of the menu; testEditorView renders `editor/liveViewMenu.tsx` with React in Chrome: 15 tells, two
changes of the words, the menu rendered three times). Auto's timed pictures and a drag's poll the GPU's fence alike, as
7c does. (Seeing the fence sooner was tried four ways and dropped, measured 2026-12-24: polling every millisecond,
waiting out a frame's expected time first, and five polls a millisecond apart around its expected end, from 4 ms or from
6 ms; each made a single part's drag slower, the vine's or the TV support's by 0.5 to 1.5 ms, with its frames longer on
the GPU's own clock: polls while the GPU draws slow it.)

Measured on a recent laptop GPU on 2026-12-25, 3 alternated rounds of the shelf's trial (each round started at a load
under 2 and kept only if no other work rose meanwhile): Auto's estimate of the shelf is 70, 89 and 74 ms, against 64, 61
and 58 at 7c's tip and 40, 43 and 44 with this slice's trial before the review's fix. The shelf is further from the band
than at 7c, and the measure is what changed, not a value: a value of the shelf is drawn at the screen's ratio (a drag on
the shelf draws no picture of its own, `drawsDrag`), and the trial now times that picture on the canvas, where 7c's
trial, and this slice's before the fix, timed a frame drawn offscreen at the drag's ratio, half as wide and half as
high. On the GPU's own clock the offscreen frame of the 73 pots takes 17.6 ms, a picture on the canvas 22 to 25 ms.
Every other picture took 63 to 68 ms at first: a timer query on each draw showed it came right behind a piece's volume
pass (480 x 480 rays over its island, 40 to 45 ms), which `measureShelf` started at every value shown. The passes now
wait until the shelf has shown no other value for `SHELF_VOLUME_IDLE_MS` (300 ms), so the volume is measured again only
when a drag slows or stops (the owner's decision of 2026-12-22; testEditorRays shows six quick values and no pass, then
the changed piece measured once): the trial's pictures are then all 22 to 25 ms, and the estimate 65 ms (one run). In
`tools/exact-view/auto.cjs`, which opens the 97 outputs one after another, the shelf took 104 ms (67 with 7c's tip, 44
with the trial before the fix) and stays on the mesh: 23 of 97 by rays with each of the three builds, the same 23. The
work before the picture is this slice's: the hop to the worker 0.3 ms or less instead of about 5, the worker's work 5 to
6 ms, the page's plan gone (8 to 11 ms) and the menu's render gone (8 to 10 ms of waiting). Two readings of this slice
were wrong before: the first reused the last plan (each round asked the same document) and told the page once after its
probes; the second paid the plan and the menu's render but not a value's picture on the canvas, its upload, its
dressing, nor the engine's solve of the changed piece (each found by a review). The drags 7c traced, 3 alternated paced
pairs each, are as fast or faster (median high end and p90: the vine 1.5–2.5 19.2 and 33.5 ms against 21.1 and 46.6; the
vine 1.5–2.1 16.8 and 20.5 against 17.0 and 21.9; the TV support 7.6 and 9.8 against 8.1 and 9.8). The flywheel lv 5–7
first read 0.5 ms slower over 12 pairs (6.0 against 5.5 ms). Timed again beside a byte-identical copy of 7c's build, 12
rounds: this tip 5.55 ms at the median high end and 7.40 at the median p90, 7c 5.55 and 7.15, the copy 6.10 and 7.45. A
flywheel run is slow (its high end 6.3 to 7.2 ms instead of 5.2 to 5.9) when the GPU's own time is 2.6 ms or more in
that run, whatever the build: 7c's fence poll then sees the frame a step of its timer later. Over every run timed, the
slow runs were 10 of 30 for this tip, 7 of 30 for 7c and 6 of 18 for the copy of 7c; each commit of the slice, timed in
turn, brought no more of them than 7c. Limits: the shelf is not under the 35 ms bar, nor within its band; the target of
96 of 97 is not met; the messages to the ray workers still carry the whole plan, transferred (a copy of 0.3 MB on the
page, under a millisecond); the packing kept by a piece's key holds the pieces of the last plan, one shelf per view; the
worker keeps one document text per view.

Known limits of the rays: no looks (each part is drawn in the view's plain colour, lit from the eye, not in the room
environment of the mesh view: #650's slice 5); no zebra or curvature (slice 5); a face the built part splits into
pieces ("base.+z#2") is named without its piece; a camera inside the part sees nothing of it; a gap or a plate
thinner than the hair left between two operands (a cut 0.01 mm short of a face, seen from 1,000 mm) is taken as their
shared face, as float32 cannot tell it from one (the same plate is drawn from 100 mm); a part's numbers must fit
the fragment shader's uniforms (200 vec4 when the device says no more; slice 6 reads them from a texture) and a ray
keeps the nearest 32 crossings of its operands (`RAY_MAX_HITS`) and gathers the rest in windows (`RayPlan.windows`; past
the last, a ray is drawn at its last group and the volume gives no number); sweeps have no formula yet (slice 3 drew extrusions,
revolutions, polyhedra, sketches and pipes). Under Rays the mesh is still drawn under the rays' canvas (each frame costs both pictures); the previews
are the mesh's alone, and so are the shelf's labels (the overlay's). A renderer that draws on the CPU but whose name the list above misses is not caught
(no watchdog on the first picture's time yet).

Known limits: the viewer and the playground (`createStage`) and the check pages do not draw through `ViewAdapter` yet,
and the overlay is the editor's own folder until a second app takes it (it then moves to a package); the GPU preview
(#497, `editor/gpuPreview.ts`) is still laid over the drawing by the editor, not offered as an adapter (#650, slice 2).

## Where to start reading

| You want to change | Start in |
|---|---|
| NURBS evaluation, knots, derivatives | `src/eval/Eval.ts`, `src/eval/Modify.ts` |
| Fitting, lofting, approximation | `src/eval/Fit.ts` |
| Sweeps, rotation-minimising frames | `src/eval/Sweep.ts` |
| Offsets | `src/eval/Offset.ts` |
| Crossings of plane curves (sketches, #327) | `src/eval/Crossings.ts`, [crossings.md](crossings.md) |
| n-sided patches | `src/eval/Transfinite.ts` |
| Surface/surface intersection | `src/solid/SurfaceIntersect.ts` |
| Booleans | `src/solid/BrepBoolean.ts` |
| Fillets, chamfers | `src/solid/Fillet.ts` |
| Vertex blends | `src/solid/FilletCorner.ts` |
| Meshes, fabrication checks | `src/solid/TriMesh.ts`, `src/solid/Makeable.ts` |
| Mass properties, clearance, mechanism measurements | `src/solid/MassProperties.ts`, `src/solid/Clearance.ts`, [mechanics.md](mechanics.md) |
| Proven grid density of a rational Bézier patch, half a pixel in object space (#251) | `src/eval/GridDensity.ts`, [research/exact-view.md](research/exact-view.md#grid-density-251) |
| Point in a face's trims (exact, flat arrays for the GPU) | `src/solid/PointInFace.ts`, [booleans.md](booleans.md#point-in-face) |
| Display data | `src/view/Inspect.ts` |
| Evaluating documents for an app, a worker or a Node script | `src/engine/`, [engine.md](engine.md) |
| STEP export | `src/io/Step.ts`, [step.md](step.md) |
| Feature tree, persistent names, verdict | `src/model/Model.ts`, [model.md](model.md) |
| Node graphs and the node editor | `src/model/Graph.ts`, `editor/`, [visual-programming.md](visual-programming.md) |
| Graph and model file formats, schemas, stability | `schema/`, `test/testFormats.cjs`, [formats.md](formats.md) |
| Primitive solids (prisms, cones, spheres, tori, polyhedra, ...) | `src/solid/primitives/`, [primitives.md](primitives.md) |
| Grasshopper-style builders (loft, sweep1/2, pipe, boundary, plane, 4-point) | `src/solid/primitives/Nodes.ts`, [primitives.md](primitives.md#grasshopper-style-builders) |

## Tests

Tests are mocha specs in `test/*.cjs` that run against the built `dist/`. Geometry tests check **properties**,
not snapshots. Examples: a fillet's volume against Pappus' theorem, normals that agree across a seam to a stated
tolerance, a Boolean's result accepted by manifold-3d. Follow that style. A new feature comes with a test that
states the geometric property it guarantees.

## Code style

* TypeScript `strict` (including `strictNullChecks`), ESLint with `typescript-eslint` (`npm run lint`).
* Functions that can fail return `null` and say so in their type (`T | null`). Callers check.
* The code from upstream verb keeps its original layout and comments. New code uses the same spacing so diffs
  stay readable.
* Comments explain *why* and cite the method: paper, section, or the property being guaranteed.
