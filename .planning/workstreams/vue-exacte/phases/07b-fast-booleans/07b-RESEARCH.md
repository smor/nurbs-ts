# Phase 7b: Fast Booleans — Research

**Issue:** #650, slice 7b. **Requirements:** XV-32, XV-33. **Measured:** 2026-12-21, on a recent laptop GPU, with scratch
scripts that were not committed (they drive `packages/draw-three/test/rays.ts`, the ray view's test page, in a headless
Chrome on the GPU, and time `RayView.frameTime` offscreen at 1600 x 1200, nine frames after three, the median; whole
programs swapped by editing the plan's GLSL, the camera of `test/support/rayDraw.cjs`'s `cameraFor`).

## Where one picture's GPU time goes

Slice 7's table measured the frame with two pictures in it (07-SUMMARY, "Open"). Here one picture is timed alone, at a
fixed size, so the columns compare programs, not parts. The fence is read in steps of about 5 ms, so a frame under about
14 ms reads 13.6.

### Cost-isolating programs (wrong pictures, timing only)

| part (leaves) | as built | no membership | no crossings | no root solving |
|---|---|---|---|---|
| TV stand: assemblage (16) | 216 | 119 | 4.8 | — |
| TV stand: façade (9) | 199 | 99 | 4.8 | — |
| TV stand: support (7) | 74 | 59 | 4.8 | — |
| six windows: union-of-6 (12) | 98 | 59 | 4.8 | — |
| six windows: one-by-one-6 (13) | 89 | 49 | 4.7 | — |
| 507 flywheel (9) | 69 | 39 | 4.8 | — |
| vine column (4) | 64 | 29 | 13.6 | — |
| pottery shelf (73 islands) | 129 | 50 | 13.6 | 13.6 |

With the leaves culled (below), the façade's frame without root solving is 13.6 against 98 with it, the assemblage's
13.5 against 84: **the root solver is the cost**, in the crossings and in the membership alike. A ray meets few leaves:

### What one ray does (the twin, 160 x 120 rays from the same camera, per ray that meets a leaf's box)

| part | leaves | leaf boxes the ray meets | crossings | membership points | memberships evaluated today | of them inside the leaf's box |
|---|---|---|---|---|---|---|
| assemblage | 16 | 2.96 | 5.8 | 4.2 | 66.5 | 3.7 |
| façade | 9 | 2.99 | 6.0 | 4.2 | 38.0 | 3.6 |
| support | 7 | 1.26 | 2.1 | 1.0 | 7.1 | 0.2 |
| union-of-6 | 12 | 2.73 | 3.5 | 1.9 | 23.3 | 7.4 |
| one-by-one-6 | 13 | 2.79 | 3.9 | 2.3 | 30.0 | 5.3 |
| 507 flywheel | 9 | 2.67 | 3.6 | 2.1 | 19.1 | 2.5 |

Every pixel gathers the crossings of every leaf and judges every leaf at every membership point; a ray comes near three
of them. On the extrusions it meets, a ray solves about 6 cubics for the sides (22.7 segments looped on the assemblage,
6.1 solved after the existing test of the segment's box against the ray's line; 4.9 if the box were also clipped to the
ray's run between the caps).

### The levers, timed one by one and together (ms, one picture at 1600 x 1200)

| part | as built | leaves culled | root solver by degree | both |
|---|---|---|---|---|
| assemblage | 218 | 84 | 58 | **18.6** |
| façade | 199 | 98 | 44 | **22.6** |
| support | 74 | 29 | 24 | **13.6** |
| union-of-6 | 98 | 44 | 24 | **13.5** |
| one-by-one-6 | 88 | 39 | 24 | **13.6** |
| 507 flywheel | 69 | 39 | 19 | **13.6** |
| vine column | 64 | 49 | 54 | **33.6** |
| pottery shelf | 129 | 134 (no gain: its islands are culled already) | 39 | **34** |

Tried and left out:
- **Visiting a shelf's islands nearest first** (an island's hit cuts off those behind it): 131 against 133, nothing.
- **Clipping an extrusion's segments to the ray's run between its caps** (5 ms on the support, 0 to 5 elsewhere, within
  the fence's step once the solver is fast).
- **Short-circuit membership** (Roth's tree evaluated lazily: a difference's subtrahends skipped where its minuend is out,
  an intersection's later operands where one is out): façade 22.6 to 18.6, assemblage 18.6 to 23.6, the rest unchanged.
  Mixed, and a program per tree of generated conditions; not worth its compile cost now.
- **A lower pixel ratio while dragging** (the brief's third lever): not needed, and it changes what the owner sees.

Pixel identity, on the GPU, of the culled program, the solver by degree, both, and the lazy membership against the
program as built: the depth, normal, leaf and shaded pictures are equal byte for byte on the assemblage, façade, support,
union-of-6, the 507 flywheel, the vine column, the krater and the batten bracket at t5 (640 x 480).

## Why each lever is exact

### 1. A leaf whose box the ray's line misses has no crossing, and no point outside its box is in it

Roth's ray casting already bounded each primitive by a box and skipped the primitives whose box the ray misses ("box
enclosures": S. D. Roth, "Ray casting for modeling solids", Computer Graphics and Image Processing 18(2), 1982, §5). The
slab test is Kay and Kajiya's (T. L. Kay and J. T. Kajiya, "Ray tracing complex scenes", SIGGRAPH 1986), with the
parallel case handled as Williams et al. do (A. Williams, S. Barrus, R. K. Morley, P. Shirley, "An efficient and robust
ray-box intersection algorithm", Journal of Graphics Tools 10(1), 2005), except that a component too small to divide by
never culls (the slab is taken as unbounded): culling may only ever be too cautious.

The box is each leaf's control-point box placed by its matrix (`RayPlans.bounds`'s per-leaf box: the convex hull property
of curves with positive weights), 0.025 ms for the assemblage's 16 leaves, against 2 ms for the exact boxes of
`CanonicalSupport` (that would cost a drag's every value 2 ms on the page). It holds the leaf's solid; it is grown by:
- `RAY_CULL_PAD_REL` of its diagonal, for the crossings a shape's own tolerances take a hair past its faces (`RAY_RIM`,
  1e-5 of the shape's size: a cylinder's rim, a prism's corner, an extrusion's height);
- the islands' pad (`RAY_ISLAND_PAD` and `RAY_ISLAND_PAD_REL` of its largest coordinate), for float32's step at the box;
- in the shader, `RAY_ISLAND_PAD_REL` of the largest coordinate of the ray's origin (or of the point judged), for the
  rounding of the slab's (box - origin) in float32 when the eye is far.

The memberships (`previewBox`, `rayExtrusion`, `rayRegion`, …) have no tolerance of their own: a point outside the grown
box is out of the leaf for each of them. Only the line's miss culls: a box behind the eye, or a window's start past the
box, does not (a crossing's t is found to `RAY_HAIR_REL` of the distance, coarser than the pad). The property is tested on
the twin, in float64, on every leaf kind of the samples and the catalogue: every crossing `Canonical.hits` gives lies in
the leaf's grown box, and every point `Canonical.inside` takes in lies in it.

### 2. The root solver written for its degree

The generic `raySolve( n, … )` (C. Yuksel, "High-Performance Polynomial Root Finding for Graphics", Proc. ACM Comput.
Graph. Interact. Tech. 5(3), 2022) keeps the polynomial and its derivatives in one global array, `rrD[49]`, read by a
loop whose bounds depend on n and k, and the roots in arrays indexed by counts known only at run time. A GPU keeps such
an array in memory, not in registers (NVIDIA, "CUDA C++ Best Practices Guide", §"Local memory": arrays indexed with
values the compiler cannot resolve are placed in local memory; the same holds for the other GPUs' compilers). Yuksel's
own GPU code is a template on the degree, its arrays of fixed size. Written out for n = 3 (the extrusions' sides and
every region's membership) and n = 6 (the revolutions' sides), every index known when the shader is written, the solver
performs the same operations in the same order (the same Horner steps, the same bracketing, the same Newton steps and
stops), so it gives the same roots, bit for bit (checked on the pictures above, and by the tests on SwiftShader). The
TypeScript twin keeps the generic `RayRoots.solve`: it is the reference.

### The brief's second lever, "stop once the answer is settled"

`rayResolve` already stops at the first group where the ray enters the part, and a second window is gathered only when
a ray's list overflowed (more than 32 crossings): the assemblage's 34 windows are a bound, not the work; its rays use
one. What a ray did walk in full was every leaf's crossings and every leaf's membership; lever 1 removes those it cannot
meet.

## Not in scope

- The helix frames keep the mesh for their previewed values (07-SUMMARY: "Previewed values keep the mesh"), not for
  their frame: a reason of its own, which this slice does not change. It is the one output of 97 the target leaves out;
  phase 7d, "Previews over the rays" (added by the owner on 2026-12-21, recorded in #650), draws it by rays.
- The TypeScript twin's speed (the tests' CPU time) is not a goal; the twin stays the reference, unculled.
