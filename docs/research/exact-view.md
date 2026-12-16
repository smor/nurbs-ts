# An exact view: drawing NURBS models without visible tessellation

Research for milestone 5 (2 December 2026). The goal is that a model made only of exact shapes shows smooth curves,
silhouettes and face outlines at any zoom, on WebGPU and on WebGL 2, inside the three.js adapter of #195. The issues
are #251 to #261, all in milestone 5 (the owner's decision of 13 December 2026, on #355). The papers were read in full
on 2 December 2026; working notes with formulas and numbers are in the project's shared files (`viewer/reading-notes.md`,
not in this repository).

*Brought up to date on 13 December 2026* with the scene as built in milestone 1's phase 2 (#194, [scene.md](../scene.md))
and with Khronos's proposed `KHR_brep` (#293). The research and the plan are otherwise as written on 2 December.

## What the view does today

The exact data exists, but the drawing does not use it. Each B-rep face carries its NURBS surface and trim loops, and
each edge carries a 3D curve, a p-curve on both faces and a tolerance (`ShellEdge` in `src/solid/BrepShell.ts`). Only
an edge that runs along a side of both faces' domains keeps its exact curve and p-curves; every other edge, an
intersection curve included, is a curve fitted to its refined points within a quarter of the tolerance, with p-curves
fitted on each face, and its tolerance records how far those lie from the surfaces (`ShellBuilder` in
`src/solid/BrepShell.ts`). The engine
(#193) meshes each output with `ShellMesher` at the "view" preset (0.1 mm, 20 degrees) and sends it as a glTF 2.0 scene
(#194, [scene.md](../scene.md)): the mesh split per face with its face names, the edges and seams sampled from the exact
boundaries (sampled from the knots and refined to the mesh's chordal tolerance, #303; a trim that runs into a pole is not drawn
in its last segment, scene.md "Trims that run into a pole"), and every triangle corner's exact normal where it differs from its vertex's (`cornerNormals`). The
scene holds no exact surfaces or curves ([scene.md](../scene.md), "Exact NURBS data"). Silhouettes, face outlines and
edges are chords of up to 0.1 mm, which show from about 3x zoom on a 100 mm part. The meshes are made per edit (a
quick analysis mesh, then the view mesh: [engine.md](../engine.md)), never again for a zoom.

Whole-part `exportMesh` timings on main (169db9c), Node, one run each (the first column includes building the shell):

| part | 0.1 mm, 20° | 0.02 mm | 0.005 mm | 0.001 mm |
|---|---|---|---|---|
| wall-bracket | 220 triangles | 342, 28 ms | 604, 33 ms | 1,256, 44 ms |
| groove-cone | 282 triangles | 598, 74 ms | 1,180, 85 ms | 2,612, 126 ms |
| tulip-lamp | 2,614 triangles | 10,718, 649 ms | 37,254, 2,082 ms | 111,480, 7,184 ms |

So re-meshing on the CPU after each zoom is fast for prismatic parts and takes seconds for freeform ones.

## The options

WebGPU has no tessellation or geometry stage, and WebGL 2 has no compute. Every option below has to live with that.

| option | exact on screen | verdict |
|---|---|---|
| finer fixed mesh | nothing; facets move further away | no |
| CPU re-meshing after a zoom | silhouettes, once refined; face outlines stay chords | dropped after the reading |
| exact curves on the GPU | edges and curves | step 2 |
| exact normals per pixel | shading, zebra, curvature | step 3 |
| untrimmed patch grids + per-pixel trimming | everything | step 4 |
| per-pixel point inversion (PaRas) | depth and normals; silhouettes need care | a spike before step 4 |
| ray casting per pixel | everything in theory; Newton fails at silhouettes | no |
| analytic silhouette curves | silhouettes as curves | for 2D drawings later, not the live view |

No web library draws trimmed NURBS exactly: three.js's `NURBSSurface` and verb tessellate once on the CPU without
trims; OpenCascade.js and rhino3dm hand out fixed meshes.

## What the sources teach

* **Trimming per pixel is cheap and exact.** Schollmeyer and Fröhlich, "Direct trimming of NURBS surfaces on the
  GPU", ACM TOG 28(3), 2009: split trim curves into pieces monotone in u and v, find a ray's crossing by bisection
  (fewer than 2 evaluations per piece on average), pick pieces by two binary searches. The 53,554-patch VW Beetle drew
  in 11.7 ms untrimmed and 14.2 ms trimmed; ray casting it took 93.6 ms.
* **Trimming can be nearly free.** Zhu, Lu, Xiong, Chen, Liu, "Projection-driven grid-BSP tree for real-time trimming
  on GPU", CAGD 119 (2025) 102451: a 7x7 grid per domain and depth-2 BSP trees; triangles wholly inside or outside
  skip the test; trimming falls to 5% of the frame, 70% faster than the kd-tree of Schollmeyer and Fröhlich, "Efficient
  and anti-aliased trimming for rendering large NURBS models", IEEE TVCG 25(3), 2019.
* **Pixel accuracy has a definition.** Yeo, Bin, Peters, "Efficient pixel-accurate rendering of curved surfaces", ACM
  I3D 2012: covering accuracy (the right surface wins each pixel) and parametric accuracy (the surface point behind a
  pixel projects within 0.5 px of it). It is our picture test (#257).
* **Rational patches get a bound.** Xiong et al., "ETER", ACM TOG 42(4), art. 133, 2023: half a pixel becomes an
  object-space error per patch from its camera-space box, and the grid follows from Zheng and Sederberg, "Estimating
  tessellation parameter intervals for rational curves and surfaces", ACM TOG 19(1), 2000 (#251).
* **Watertight inside a face, not between faces.** Zeng, Lu, Chen, Liu, "WATER", ACM TOG 44(6), art. 218, 2025: shared
  edge levels and transition bands make each surface crack-free, but cracks between trimmed faces are left to future
  work as dirty geometry. Our kernel owns the edges (one curve, two p-curves, a tolerance), so it can close them
  by construction (#260). That idea is ours and untested. Its limit: a fitted edge (all but the domain-side edges,
  above) is exact only to its tolerance, so its two p-curves meet in space only to within that distance. At high zoom
  the seam plan must close the gap the tolerance allows, by drawing both faces' boundaries from the one 3D edge curve
  rather than from each p-curve, or by a tolerance small enough to stay under half a pixel at 1,000x.
* **A cheaper route to exact depth.** Wang, Chen, "PaRas", SIGGRAPH 2025: rasterise a coarse mesh storing u, v, then
  move each pixel to the exact point under it (Hu and Wallner, CAGD 22(3), 2005) and evaluate position and normal.
  Silhouettes need a widened footprint. Compared with step 4 in a spike (#258).
* Also read: Wu and Peters, "Correct resolution rendering of trimmed spline surfaces", 2014 (edge curves drawn on top
  cover sub-pixel seams); Guthe, Balázs, Klein, WSCG 2006 (normal error matters for shading; trim textures are view
  dependent); Pabst et al., IEEE Symposium on Interactive Ray Tracing 2006 (ray casting fails at silhouettes);
  Oster, NVIDIA GTC 2012, and Karmetun, Chalmers MSc 2024 (compute tessellation, including in WebGPU).

## The plan

1. Kernel pieces that need no GPU, first: the proven grid density (#251), `ShellMesher` seeded from it (#252), the
   point-in-face structure (#253), a second-order point projection (#261).
2. Exact data in the scene (#254), in the glTF scene that #194 built. The owner decided on 10 December 2026 that it
   follows Khronos's proposed `KHR_brep` (with `KHR_brep_surface_nurbs` and `KHR_brep_curve_nurbs`;
   [KhronosGroup/glTF#2763](https://github.com/KhronosGroup/glTF/pull/2763), a draft opened on 8 December 2026, not
   ratified) rather than an extension of our own. It carries B-rep topology, NURBS surfaces and curves with 3D and UV
   trims, optional float64 (`KHR_accessor_float64`), and lets one node hold the exact solid beside its mesh. #293 reads
   its state again before #254 is planned and checks that it carries what this plan needs: rational patches, trims,
   edge curves, the u, v of each vertex, the point-in-face structure (#253), and whether its float64 rules fit our
   tolerances. **Built (#254, after the owner's decision of 2026-12-16 on #293 to follow the draft as it stands):** the
   scene writes a part's B-rep as `KHR_brep` in doubles beside its mesh, the (u, v) of each corner and each triangle's
   B-rep face, and reads them back; rational Bézier patches are split from the surfaces when read, and the point-in-face
   structure is built from the UV curves ([scene.md](../scene.md), "Exact NURBS data").
3. In the three.js adapter (#195, milestone 1's phase 3), which reads the glTF scene: exact curves (#255), exact
   shading (#256). #254 also lists GPU evaluation and trimming references added on 10 December 2026 (Krishnamurthy et
   al. 2007 and 2009; Guthe, Balázs and Klein 2005), with tessellation by WebGPU compute at the current zoom. This plan
   keeps to what also runs on WebGL 2 (patch grids and per-pixel trimming), with compute only as a speed-up, as the
   roadmap decided on 30 November 2026.
4. The pixel test (#257), on #169.
5. The spike (#258), then exact faces (#259), then closed seams (#260).

## Grid density (#251)

Built in `src/eval/GridDensity.ts`, with no GPU:

* `bezierPatches(surface)` splits a clamped NURBS surface into rational Bézier patches by knot insertion, in double
  precision. It refuses knot vectors that are not clamped, and an inner knot repeated more than the degree.
* `spacing(patch, eps)` gives the steps of a uniform grid, each cell cut into two right triangles, that stays within
  `eps` of the patch, and `error`, the proven distance at the grid's own steps. It takes the better of two proven
  bounds, each taken over the patch cut in 4 x 4 pieces (Bernstein bounds tighten under subdivision):
  * Zheng and Sederberg's bound on the homogeneous second derivatives (2000, Theorem 4). All pieces are taken about
    the whole patch's centre and radius, because the theorem needs one origin for a triangle that may cross pieces.
    Its `error` comes from the bounds at tolerance 0, which hold for any distance;
  * the same theorem with denominator 1 on the point's own second derivatives. Their `w^3` multiples are polynomials,
    bounded by their Bernstein coefficients (Filip, Magedson and Markot, 1986).

  The second bound exists because the first is loose on a cylinder's side (17 times with the 4 x 4 pieces, about 100
  without them): the weights vary along the circle and the points along the straight line, so the homogeneous mixed
  derivative is not zero although the side is straight.
* `screenTolerance(box, view)` is ETER's half pixel in object space, for a patch's camera-space box.

**What is bounded:** the distance between each triangle and the piece of surface over it, both ways. Zheng and
Sederberg compare the surface with the triangle under a fractional-linear parameterization (their equation 10), so for
a rational patch the distance at equal (u, v) can be larger. A fresh review measured it 35 to 94 times the bound on
patches with uneven weights, while the distance to the triangle stayed within the bound.

Measured on 2026-12-15 (`test/testGridDensity.cjs`): the largest distance from the surface to its triangles (exact
closest points), against the proven error. The other direction, from the triangle to the surface by projection, is
also within the error everywhere.

| Surface | Largest distance / eps | Proven error / largest distance |
|---|---|---|
| Cylinder | 0.82 | 1.13 |
| Cone | 0.80 | 1.24 |
| Sphere | 0.36 | 2.62 |
| Torus | 0.39 | 2.77 |
| A rounded box's faces | 0.36 to 0.82 | at most 2.80 |
| Tulip lamp's faces | 0.60 to 0.89 | at most 2.92 |

A sphere 20 units in front of a 1280 x 720 camera stays within 0.140 px of its grid, both ways.

**Limits.**
* Nothing is said about cracks between patches of different density (ETER's and WATER's subject, #259).
* A weight that is not positive is refused.
* The screen bound assumes a perspective projection centred on the view axis.

## Risks and odds

Judgments from the papers and the code, not measurements. Steps 1 to 3 should give a view that looks exact at normal
zoom and 20x within about two and a half weeks (about 85%). The full test at 1,000x on every fixture is closer to even
(about 60%). The largest single risk is the seams between faces; the fallback is the papers' own (exact edge lines on
top, a hairline left at extreme zoom). Float32 at 1,000x, a cautious rational bound and WebGL 2 speed are the others.

## What the kernel gains

A lighter engine after each edit (exact data and a coarse mesh instead of a fine view mesh), proven meshing tolerances
(#252), one fast point-in-face test for Booleans, picking and meshing (#253), tighter bounding volumes (slefes), a push
on exact p-curves (asked by #32, closed on 13 December 2026; STEP is now #292), a new verdict (a crack in the picture is
a kernel bug), and possibly a better point projection (#261).
