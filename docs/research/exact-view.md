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

## Previewing unbuilt Booleans generically (#616)

Research of 18 December 2026, for the exact-view spike (#614). The question: can a part be previewed while a slider
moves without one formula per kind of operand, so that any feature, present or future, that yields a NURBS B-rep is
previewed with no line of code of its own? A lone surface and a built part are answered too.

### What exists, and why it does not scale

* **On main (#497).** Each operand is drawn from a display mesh, and each fragment is kept or dropped by asking the
  other operands, **by formula**, whether they hold its point (Blister's rule, without its depth peeling): scene.md,
  "The GPU preview". It knows a box, a cylinder, a prism and the catalogue's cone.
* **On the spike (#614, `spike/vue-exacte`).** One ray per pixel, its hits on every operand found by formula, the hits
  sorted and the part's membership read in the middle of each span between them (Roth 1982). It also knows an extrusion
  of a profile, a revolution, a tube, a conical tube and a cylinder sector, and it previews 176 of the 178 sample
  outputs. Its figures are the baseline below: about 45 ms from slider to picture on the krater, about 35 ms on the vine
  column, and volumes by its rays 0.06 to 0.13 % off the exact ones.

Both need two things per kind of operand: a way to find where a ray or a fragment meets it, and an inside test
(`previewInside`, `Canonical.insidePacked`). A feature with no formula falls back to the mesh. The sources below remove
the second need entirely and turn the first into "draw the operand's own boundary".

### What the sources teach

Read on 18 December 2026. "Full" means the paper was read in full; the rest from its abstract or from papers that
describe it. Costs are in **leaf drawings per frame** (drawing one operand's boundary once), for n operands and a depth
complexity k (the number of surfaces a pixel's ray crosses).

**The inside of an operand can be read from its boundary alone.** Along a pixel's ray, a closed boundary is entered at
a surface facing the eye and left at one facing away. Counting those crossings in front of a point says whether the point
is inside, for any shape, with no formula. Every source below relies on it; they differ in how they get the crossings.

* **Goldfeather, Molnar, Turk and Fuchs, "Near real-time CSG rendering using tree normalization and geometric
  pruning", IEEE CG&A 9(3), 1989 [full].** The tree is rewritten as a sum of products; each operand's faces are tested
  against every other operand of their product by the parity of a stencil counter. About 2jm(m − 1) face drawings for j
  products of m operands. Normalization explodes: one of their trees went from 42 operands to 69,120, 96 after pruning.
  0.11 to 6.46 s a frame for 11 to 180 operands on Pixel-planes 4. Runs on WebGL 2 and WebGPU (stencil, two depth
  buffers). **Out:** our trees (unions of differences of unions) blow up the same way.
* **Stewart, Leach and John: "An improved z-buffer CSG rendering algorithm", Graphics Hardware 1998 [full]; "Linear-time
  CSG rendering of intersected convex objects" (SCS), WSCG 2002 [full]; overlap graphs, 2003 [abstract].** Layered
  Goldfeather costs about 2kn drawings a product and needs surfaces "closed" with no "missing polygons". SCS is fast
  (100 intersected cylinders at 7 fps, 100 subtracted spheres at 1.2 fps, GeForce3, 1024 x 768) but **needs convex
  operands: out.** Both run on WebGL 2 and WebGPU.
* **Hable and Rossignac, "Blister: GPU-based rendering of Boolean combinations of free-form triangulated shapes", ACM
  TOG 24(3), 2005 [full].** No normalization: the tree becomes a Blist, a per-pixel state machine in 6 stencil bits.
  Depth peeling extracts one layer of surfaces at a time; in each layer, every operand is drawn again to set its parity,
  and the Blist decides whether the layer's surface is on the part. About 2kn drawings. On a GeForce 6800: Complex (20
  operands) 93 ms, Gear (48 operands, 31,104 products had it been normalized) 460 ms, Bunny (4 operands, 575,000
  triangles) 325 ms, bound by vertex work (times with the empty peels pruned). Coincident surfaces leave speckles. Runs on
  WebGL 2 (depth textures, 6 stencil bits) and WebGPU.
* **Hable and Rossignac, "CST: Constructive Solid Trimming for rendering BReps and CSG", IEEE TVCG 13(5), 2007 [full].**
  Each operand is peeled on its own and trimmed against the Blist of its active zone; coincident surfaces are settled by
  the operands' order, which removes Blister's speckles. Complex 92 to 96 ms, Gear 179 to 312 ms (GeForce 6800 GT,
  800 x 800). The drawn surface need not be watertight; **the trimming operands must be closed.** Runs on WebGL 2 and
  WebGPU.
* **Kirsch and Döllner, "Rendering techniques for hardware-accelerated image-based CSG", WSCG 2004, and "OpenCSG: a
  library for image-based CSG rendering", USENIX 2005 [full].** Goldfeather and SCS one product at a time, with
  occlusion queries to stop early and ID textures instead of depth copies (11 to 81 fps on one Goldfeather scene). It is
  OpenSCAD's preview. Correct only "if all primitives are completely inside the view frustum": a primitive cut by the
  near plane is no longer closed, and its count is wrong. OpenCSG does not support OpenGL ES (opencsg.org), so it cannot
  be used as it is in a browser (our inference); its methods would port to WebGL 2, except that occlusion queries answer
  only after the frame there.
* **Guha et al., "Application of the two-sided depth test to CSG rendering", I3D 2003 [full].** Depth peeling per
  product, inside decided by one signed stencil count (faces facing away minus faces facing the eye). About 3kn drawings
  a product; normalized tree. Runs on WebGL 2 and WebGPU.
* **Rossignac, Fudos and Vasilakis, "Direct rendering of Boolean combinations of self-trimmed surfaces", CAD 45(2),
  2013 [full].** The inside comes from a **signed** crossing count (a winding number), not a parity, and the Boolean is
  bit operations on a per-pixel word of operand states. Peeling (front to back, or dual) does not suffer from a tie in depth
  between a surface facing the eye and one facing away, but it miscounts a tie between two surfaces facing the same way;
  the two-pass counting, the per-pixel arrays and the linked lists suffer from no tie at all. Peeling and counting run on
  WebGL 2; the per-pixel arrays and lists need WebGPU (they used CUDA). On a GTX 480 at 1024 x 768, a deformed NURBS model
  of 2.57 million fragments drew at between 47 fps (per-pixel linked lists) and several hundred fps (their two-pass
  counting) depending on the method (their Table 2; the table's columns are hard to read in the copy we have, so these
  two figures are to be confirmed).
* **Multi-fragment methods** (Vasilakis, Vardis and Papaioannou, "A survey of multifragment rendering", CGF 39(2),
  2020 [full]; Everitt's depth peeling, 2001, and dual depth peeling, Bavoil and Myers 2008 [abstracts]): depth peeling
  runs on WebGL 2 (one layer per pass). Per-pixel linked lists and fixed per-pixel arrays need atomics and storage
  buffers in the fragment stage: **WebGPU only**, with depth and operand packed into one 32-bit word. The survey reports
  CSG by per-pixel bit fields of in and out (Lefebvre et al.'s HA-buffer, used by IceSL).
* **Ray casting NURBS.** Roth, "Ray casting for modeling solids", CGIP 18(2), 1982 [secondary]; Nishita, Sederberg
  and Kakimoto, "Ray tracing trimmed rational surface patches", SIGGRAPH 1990 [secondary]; Efremov, Havran and Seidel,
  "Robust and numerically stable Bézier clipping method for ray tracing NURBS surfaces", SCCG 2005 [full]; Martin,
  Cohen, Fish and Shirley, "Practical ray tracing of trimmed NURBS surfaces", JGT 5(1), 2000 [full]; Pabst et al., IEEE
  Symposium on Interactive Ray Tracing 2006 [full]; Sloup and Havran, "Optimizing ray tracing of trimmed NURBS surfaces on the GPU", CGF 40(7), 2021
  [full].
  * Every GPU NURBS ray caster found returns the **first** hit; a Boolean needs **all** of them along the ray.
  * Fit: a fragment shader can run Newton or Bézier clipping (Pabst 2006 did, one shader per surface), so WebGL 2 is
    possible for a few patches; a BVH over hundreds of patches needs WebGPU compute. Sloup and Havran used CUDA.
  * The fastest figure is Sloup and Havran's, 49 to 499 million first-hit rays a second (CUDA, RTX 2080 Ti).
  * Schollmeyer and Fröhlich (TOG 2009) measured ray casting the Beetle at 93.6 ms against 14.2 ms rasterised with
    the same trimming (11.7 ms untrimmed); on a rim, 105 ms against 2.1 ms.
  * All hits cost more than a first hit: Karaffová (CTU MSc thesis, 2016) took 373 ms to collect all hits on one
    model against 238 ms for Embree's first-hit path tracer, and 891 ms with Roth's intervals built (CPU).
  * Newton fails at silhouettes (Pabst 2006; Martin 2000: the Jacobian becomes singular there, and they jitter the ray).
    Bézier clipping can report one root many times (Efremov 2005).
  * **Our estimate:** all hits cost 5 to 30 times a first hit (10 to 100 patch tests a ray against 1 to 3), so Sloup
    and Havran's rate becomes 2 to 100 million rays a second, and the 2.07 million pixels of 1080p take about 20 ms to
    1 s a frame, in CUDA on a 2080 Ti; more in WebGPU. Not measured, and too slow for a slider at full size.
* **A hybrid, with no source doing it for CSG.** Wang and Chen, "PaRas", SIGGRAPH 2025 [full], rasterise a coarse mesh
  and move each pixel's front-most fragment to the exact surface: 1.75 ms (88,000 patches) to 27.3 ms (3.7 million) on
  an RTX 3060 at 1080p, the refinement 21 to 29 % of it. Pabst 2006 and Schollmeyer 2009 also refine a rasterised proxy
  with Newton. PaRas uses a software rasteriser with atomics: WebGPU only. Rasterised CSG and exact refinement exist
  apart; together they are ours.

**Cracks break every one of these.** A gap between two faces of an operand, a seam pixel counted by both faces, or an
operand cut by the near plane changes the count for everything behind it on that ray: a streak of one pixel, or
speckles, along the seam. No source repairs it; they all assume closed operands. Two things make it local:
* counting by **facing** (a surface facing the eye enters, one facing away leaves) instead of by parity, so that a missed
  crossing is corrected at the operand's next one on the ray (Rossignac 2013; Spainhour and Weiss, "Robust containment queries over collections of
  trimmed NURBS surfaces via generalized winding numbers", arXiv:2504.11435, 2025 [skimmed], whose generalized winding
  number is "indifferent to model watertightness" but costs a line integral per query);
* a **watertight** boundary. A rasteriser's fill rule counts each crossing of a closed triangle mesh exactly once, so a
  closed mesh gives no streak at all.

### Answer: the leaves can be the operands' own B-reps

**Yes, with each operand built alone, its boundary drawn as it is, and its inside counted along the pixel.** Nothing in
the drawing then knows a kind of operand.

1. **Leaves.** `Model.previewTree` keeps the expression and the placements, as today, but a leaf is the operand's own
   B-rep, built alone by the kernel. The kernel already builds every leaf alone before its Boolean (`Model.evaluate`'s
   `tree` stage, cached per feature). A slider rebuilds only the leaves whose numbers it changes. A leaf that only moves
   or turns costs one matrix.
2. **What a leaf is drawn from.** Today: its own view mesh from `ShellMesher`. `ShellMesher`'s mesh "is closed and
   manifold by construction, without welding" (`src/solid/ShellMesher.ts`), which is exactly what counting needs. With
   #259: the leaf's patch grids, trimmed per pixel, provided both faces of a seam decide its pixels by the same test
   (#260).
3. **Inside, by counting, with no formula.** Each pixel keeps one bit per leaf (32 leaves in a word, two words up to
   `Model.PREVIEW_LEAVES`, 64; the batten bracket has 19). The bit is set or cleared by the facing of each crossing, front to back. The expression is evaluated on the
   word in the shader, as the spike's `previewKept` evaluates it now, but with no normalization. The first crossing where
   the part goes from outside to inside is the picture.
   * **How the bits start.** A leaf that holds the eye, or that the near plane cuts, has one more surface facing away
     than facing the eye along the ray. One additive pass that sums +1 and −1 per leaf over the whole ray finds those
     leaves, and their bits start at 1 (ours, from Rossignac 2013's count; n channels, four per render target). The
     spike gets the same from `previewInside` before the first hit, which needs a formula. Where the near plane cuts the
     part, the cut is not capped: the picture shows the inside there, as the spike's does.
   * **Ties.** Two leaves with flush faces (the wall bracket's plate and base) cross the ray at nearly the same depth:
     on curved faces, up to the leaves' mesh tolerance apart (0.1 mm at the view preset), far more than the spike's hair
     (1e-4 + 2e-5 t). Crossings within the mesh tolerance of each other are one group, counted together, and the state
     is read only after the group, as the spike does within its hair. A peel keeps one crossing a pixel, so in WebGL 2
     the group costs one more pass per peel, which draws every leaf again and counts those within the tolerance of the
     peel's depth: the cost goes back to Blister's 2nk.
   * **WebGL 2: depth peeling.** Each peel draws every leaf once, writing the nearest crossing's depth, leaf and facing
     to the render targets, then a full-screen pass updates the word. This is our assembly of Blister and Rossignac
     2013, not a published method: 2 x n x k leaf drawings with the ties' pass (n x k without it, if a part has no
     flush faces), plus n for the start and k full-screen passes. Each peel starts beyond the far end of the group it
     has just counted, so that no crossing of a group starts a group of its own. The start's ±1 sums need float or
     half-float targets (blending into 32-bit floats needs `EXT_float_blend`), and WebGL 2 promises 4 render targets
     (often 8), so 64 leaves at four channels a target take several start passes. WebGL 2's occlusion
     queries answer after the frame, so the number of peels is a fixed budget, or the previous frame's.
   * **WebGPU: per-pixel lists.** Every leaf drawn once into a per-pixel list of crossings (n drawings), then one pass
     sorts each pixel's list and walks it. That walk is the spike's `previewResolve`: sorted hits, coincident hits
     grouped, the part's state read between them. Three things change: the inside test (the counted bit instead of the
     leaf's formula), the start (a leaf whose first crossing faces away starts inside, read by looking ahead in the
     list) and the group's width (the mesh tolerance instead of the hair). Memory, our estimate: a crossing is 8 bytes
     (its depth, and its leaf, face and facing packed in 32 bits), so 8 crossings a pixel at 1920 x 1080 take 126.6 MiB,
     just under WebGPU's 128 MiB default binding; with its (u, v) for the refinement below, 16 bytes and 253 MiB. So
     count first and then allocate, or draw in tiles.
4. **Exact where it shows.** The surviving crossing, and any other leaf's crossing within the mesh's tolerance of it, is
   moved to the exact surface by a few Newton steps from its interpolated (u, v), as PaRas does and as exact shading
   (#256) plans. A Boolean's new edges then sit on the exact surfaces, not on chords. Which leaf is inside is still
   decided on the meshes: at a silhouette, where two leaves' crossings can be farther apart than the tolerance, the
   refinement moves a crossing but does not reorder them.

Leaf drawings per frame (our estimates, with k = 4, 8 and 12 for n = 5, 10 and 20; Goldfeather's for one product of
all n operands):

| method | n = 5 | n = 10 | n = 20 | runs on |
|---|---|---|---|---|
| Goldfeather, per product | 40 | 180 | 760 | WebGL 2; times the number of products |
| Blister | 40 | 160 | 480 | WebGL 2 |
| depth peeling + a word of leaf states, with the ties' pass (recommended) | 45 | 170 | 500 | WebGL 2 |
| the same, for a part with no flush faces | 25 | 90 | 260 | WebGL 2 |
| per-pixel lists (recommended) | 5 | 10 | 20 | WebGPU only |

So in WebGL 2 the gain over Blister is not the number of drawings: it is that no formula is needed and that the tree is
not normalized. The WebGPU lists are where the drawings fall to one per leaf.

**What it costs against the spike.** Measured on 19 December 2026, on an Apple M5 with Node 24, on main (2695fbc3).
Each editor sample was built with an empty cache, and the fastest of 3 runs was kept; every figure in a row comes from
that one run. The verdict's time is left out. "Operands" counts the distinct operand features (a moved copy of one is not
counted again). A leaf's time is its own build (`evaluate`'s `tree` stage), without the one-operand Boolean that
`evaluate` also runs on a leaf alone; that Boolean is in its own column. A second run gave figures within about 15 % of
these.

| sample | operands | Booleans | whole part | of which Booleans | all leaves alone | largest leaf | one-operand Booleans |
|---|---|---|---|---|---|---|---|
| wall-bracket | 8 | 7 | 531 ms | 447 ms (84 %) | 59 ms | 12 ms | 97 ms |
| tulip-lamp | 3 | 2 | 562 ms | 427 ms (76 %) | 96 ms | 38 ms | 131 ms |
| fern-sprout | 2 | 3 | 399 ms | 256 ms (64 %) | 104 ms | 77 ms | 68 ms |
| vine-column | 2 | 3 | 1,268 ms | 1,115 ms (88 %) | 136 ms | 83 ms | 162 ms |
| art-nouveau-vase | 3 | 3 | 2,264 ms | 2,015 ms (89 %) | 201 ms | 109 ms | 181 ms |

The Booleans are 64 to 89 % of a build. Part of that is work on each operand alone (the last column, about as much
as building the leaves). The rest, which only the operands together need, is what a preview avoids: about 190 ms on the
fern sprout, 950 ms on the vine column, 1,830 ms on the vase. So taking the Booleans out of the slider's path is the
right target. But a leaf is not free: a box or a cylinder rebuilds in about 12 ms; a turned profile or a pipe takes 38 to
109 ms, plus meshing it, which was not measured. That is above the spike's 35 to 45 ms. The drawing's own cost was not
measured either: 25 to 500 leaf drawings in WebGL 2. Hence the recommendation keeps the closed forms as a fast path.
The script that measured this is kept with the reading notes (#617).

### A lone surface, an open shell, a built part

* **A NURBS surface or an open shell on its own** has no inside, so it is not an operand of a Boolean and needs no
  counting: it is drawn as it is, with its patch grids trimmed per pixel (#259), exact normals (#256), both sides lit.
  Before #259, it is drawn from its mesh, as a surface output is today. The scene writes only closed shells today
  (scene.md, "Exact NURBS data", limits), which is a separate limit of #254, not of the preview.
* **A built part** is drawn from its B-rep as built (#259, #260), as milestone 5 planned. The preview is what shows
  between a slider's move and the build's arrival.

### What the spike keeps

* **Roth's resolution** (`previewResolve`): sorting, grouping coincident hits within a hair, reading the state between
  hits and never on one. It becomes the WebGPU walk above, with the three changes named there (the inside counted, the
  start read ahead, the group as wide as the mesh tolerance), and the reference that the WebGL 2 peeling is checked
  against.
* **The closed-form leaves, as a fast path.** A box, a cylinder, a cone, an extrusion or a revolution costs nothing to
  build and is exact on the screen without #259. A tree whose leaves all have a formula keeps the spike's ray cast; any
  other leaf goes through its B-rep. In a mixed tree, a formula leaf can still give its hits to the same per-pixel list.
* **Root finding with the slope test for grazing rays** (`PREVIEW_SCAN`): kept for the closed-form leaves. It is also
  what the Newton refinement (step 4 above) needs at a silhouette, where the literature's ray casters fail.
* **Its measurements** (45 ms on the krater, 35 ms on the vine column, volumes 0.06 to 0.13 % off) are the figures the
  generic path must beat or match on the same samples.

### Recommendation

1. **Build the generic preview on WebGL 2:** each leaf is the operand built alone and drawn from its own closed view
   mesh, the inside of each leaf counted by facing over depth peels, and the expression evaluated on a word of leaf states.
   It works for any feature that yields a closed B-rep, with no formula. Measure it against the spike on the krater, the
   vine column and the wall bracket: time from slider to picture, and pixels that differ from the built part. This is
   #618. It is not marked `ready-for-agent` yet, because its costs are estimates and its "How you'll check it" waits
   for the owner's approval.
2. **Keep the spike's closed forms as a fast path**, used when every leaf of the tree has one.
3. **After #259:** draw the leaves from their patch grids, and refine the surviving crossings to the exact surfaces.
4. **WebGPU, as a speed-up:** per-pixel lists walked by the spike's resolution.
5. **Not chosen:** normalized product methods (Goldfeather, OpenCSG; our trees blow up), SCS (convex operands only),
   ray casting the NURBS operands for all hits (too slow at full size, and fragile at silhouettes and cracks).

**Limits of this research.** The costs of the recommended path are estimates, not measurements. A leaf's mesh time was
not measured. How the bits start and how ties are grouped are our additions to the sources, untested. Roth 1982 and Nishita 1990 were not read in full. The figures from Rossignac 2013's table are to be
confirmed. Working notes, with every source and its link: the session's reading notes for #616, kept with the papers
(#617).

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
