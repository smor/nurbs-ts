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
colours), looks and materials as values, lines and points, labels, previewed values, a camera as numbers; it answers
with plain data too (a pick as a face name, a piece, a previewed value or a triangle and a point; a sphere or a box; a
picture as RGBA bytes). No three.js object crosses it (`packages/draw-three/test/testDrawNode.cjs` checks the exported
types), so that another drawing adapter could take the same values. It has two entry points: `createDrawing`, the
editor's view (the solid with its looks, the shelf, the previews, labels, a render on change), and `createStage`, the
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
