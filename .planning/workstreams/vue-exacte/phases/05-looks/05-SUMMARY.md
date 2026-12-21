# Phase 5 (slice 5 of #650): looks by rays: summary

Built on 2026-12-21, on slice 4's local tip (`claude/650-instant-drag`, 1a67766b), in one branch, `claude/650-looks`.

## What the owner sees

- Under View, Rays: the part wears its looks, as in Mesh: each face's material (colour, roughness, metalness, glaze,
  grain) and its paint (bands, friezes, every motif), lit as the mesh view lights it (three's physical material, the same
  room environment, ACES at the same exposure). While a value is dragged, the paint follows the part.
- New motifs from the spike: vine, flower, feather, spiral, and any SVG (`motif` "svg", the drawing in the new `svg`
  port). Any number of SVG motifs is drawn, in both views (the spike stopped at 8).
- Under Rays, the shading menu offers Studio, Zebra and Curvature again. The curvature is measured on the exact surfaces
  the rays meet (four probe rays round each pixel's hit), so it shows on parts whose scene carries no exact surfaces.
- The art nouveau vase's dress the owner liked is a test fixture (`test/fixtures/art-nouveau-vase-dressed.graph.json`),
  without the Greek variant and its switch (#646). **The owner's decision, 2026-12-21:** it does not go into the Samples
  menu; it stays a test fixture.

## Tests (SwiftShader, Chrome headless)

Counts from the runs on the committed code (4613a4c9): testRayLooks 11, testRaysAdapter 9, testRayDraw 31,
testEditorRays 10, testRaysCoverage 3, testDrawThree 7, testDrawExact 4, testViewAdapter 3, testAppsDraw 8, testLooks 5,
testEditorShading 1, testPreviewTree digest 1; all pass. `npm run gate:fast` not run yet (waits for the coordinator). `test/testRayLooks.cjs` (new):

- styles: every face of the dressed vase's plan wears what the built part's looks give the face of that name; a split
  face's look covers the ray's whole face; the SVG atlas fits any number of cells (no cap).
- colours: per face, off edges, the ray picture against the mesh view's: mean within 3 levels and 98 % of the pixels
  within 8, on a dressed pot, a plain part, each organic motif, ten SVG motifs, and the pot dragged taller.
- the ray program's own uniforms, counted from the linked program: 60 of the 64 kept (`RAY_OWN_VECTORS`, was 24).
- zebra: every judged sample of a torus and a cylinder is dark or light as the formula gives at the built surface's exact
  normal (206 and 691 samples, 0 wrong).
- curvature: the probes' mean curvature against the kernel's exact one within 2 % + 2e-4 /mm on the egg, the torus and a
  cylinder (640, 499, 1,057 samples; worst 6 % of the allowance); the curvature shading has the mesh view's colours.

`test/testRaysAdapter.cjs`: the three shadings offered, each reaching the ray picture (25 % of the pixels change), studio
again identical, no program linked. The context-loss specs now pass with the environment drawn again after a restore.
`test/testEditorRays.cjs`: each exact result's looks and box reach the adapter, also when its scene comes after it.

## Found on the way

- The volume by rays measured nothing on this branch once the picture moved to three's material: the volume shader had
  lost its `RAY_VOLUME` define. testRayDraw's four volume specs caught it; fixed in the same commit.

## Deviations from the plan

- The editor's shading spec (`testEditorShading.cjs`) runs under Mesh: the editor has no stand-in GPU, so Rays falls back
  on SwiftShader. The shading reaching the rays is held by `testRaysAdapter.cjs` and the editor's call by its type.
- The egg's scene carries no exact data (a closed face with no loop: `Scenes.part` refuses it), so its curvature is held
  to the kernel only, not to the mesh view's.
- The krater's latency is measured on a test document made from the pottery sample's krater with a number node `H` wired
  to its section's height (not in the repository, not in the Samples menu).

## Latency (Metal, by hand, not a gate)

`tools/exact-view/latency.cjs` on the real editor (built pages), 1280 x 800, device scale 2, View on Rays; median of 46
steps (2 rounds, forth and back, the first step of each left out); slice 4's tip (1a67766b) and this branch alternated,
two passes, 2026-12-21.

| Part | Drag | Slice 4, pass 1 / 2 | Branch, pass 1 / 2 | GPU draw, slice 4 / branch |
|---|---|---|---|---|
| Vine column | turns 1.5 to 2.5 | 26.1 / 27.6 | 25.9 / 24.6 | 22-24 / 20-23 ms |
| Fern sprout | a 40 to 50 | 28.5 / 28.7 | 25.6 / 25.9 | 21-25 / 15-27 ms |
| Helix tube | H 70 to 90 | 42.3 / 41.6 | 29.3 / 30.2 | 14-15 / 14-17 ms |

On these three parts no drag was slower against slice 4's local tip, and their GPU draws read alike at this whole-ms
precision; the helix's drop is in the round trip, not the picture, and was not traced further. (Measured later and more
finely, below: the krater's drag was slower, and the lit program's draw costs 0.3 to 0.6 ms more on the krater.) Not measured: the krater (its sample has no
number node for the section's height; slice 4 used a document of its own that is not in the repository) and the first
program's compile time on Metal.

## Review fixes (2026-12-21, after main's merge at 5feed14e)

A fresh reviewer gave four blocking findings; each is fixed in a new commit on this branch (no rewrite: slice 6 builds on
it).

- **B1, the SVG atlas only grew.** It now keeps only the SVGs its view's looks wear (`keep`), its cells following from
  those alone, bounded by the device's largest texture and a 4096 x 4096 canvas (`SVG_AREA`); a refused canvas draws
  plain bands and says so once. Spec "an SVG edited 20 times": both atlases hold 10 cells of 256 px after it, no failure.
- **B2, curvature's limits and exact way.** A tangent whose one probe leaves the face takes a one-sided difference (spec
  "by an edge": 1,679 samples of a tube within 0.02 mm of its rim, 69 one-sided, 0 unknown); a ring's concave bore joined
  the curvature spec (3,079 samples, 418 concave, worst 0.2 % of the allowance). `docs/architecture.md` says the error
  (O(h² κ²) central, O(h κ) one-sided), the limits (convex radii under about h, concave under h·√2) and the exact way
  (each leaf's shape operator from the plan; Goldman, CAGD 22(7), 2005).
- **B3, compile time not measured.** Measured (below). The probes made the first picture 13 to 35 % slower to compile, so
  they are now behind `#define RAY_CURVATURE`, in a variant of the plan's program compiled only when Curvature is chosen
  (the picture before stays meanwhile, in the shading before). Studio and Zebra never compile them.
- **B4, an unnamed epsilon.** `CURVATURE_DEGENERATE`, with what it measures.
- Notes: the looks texture's width is checked against the device's largest texture; the measured worst values sit beside
  `LOOK_MEAN` (0.07) and `LOOK_PIXEL_SHARE` (98.52 %); the plan carries `facesKey`, so the view no longer turns the faces
  into text at each plan of a drag; at WebGL 2's least uniform budget (224, so 160 vectors for a plan) the rays draw 156
  of the 367 sample and fixture outputs (350 at the usual 960), the rest refused as too many operands and drawn by mesh.

### First picture after choosing Rays (Metal, by hand)

`tools/exact-view/compile.cjs` (new): the ms from choosing Rays, the document settled under Mesh, to the rays' canvas
shown (compiled, drawn and finished by the GPU), shaders made fresh so that the driver's cache does not answer; median of
2 pages, slice 4's final tip (63debc4c) and this branch alternated, two passes.

| Part | Slice 4, pass 1 / 2 | Probes always compiled, pass 1 / 2 | Probes behind the define, pass 1 / 2 |
|---|---|---|---|
| Vine column | 9.4 / 10.0 s ; 10.7 / 10.2 s | 10.9 / 12.1 s | 9.4 / 9.9 s |
| Fern sprout | 9.4 / 10.9 s ; 10.3 / 9.8 s | 10.6 / 12.6 s | 10.0 / 9.5 s |
| Helix tube | 2.7 / 3.0 s ; 3.3 / 2.8 s | 3.6 / 4.1 s | 3.5 / 3.1 s |
| Krater | 5.7 / 5.9 s ; 5.9 / 5.9 s | 6.7 / 7.1 s | 5.5 / 5.5 s |

(Slice 4's two pairs are its runs beside each version of the branch.) With the define, the vine, the fern and the krater
compile as fast as slice 4 or faster; the helix tube is still 0.2 to 0.3 s slower (7 to 12 %): the lit physical
material's own code, which slice 4 did not have. Not traced further yet: an open item.

### Latency, again against 63debc4c (Metal, by hand)

Same method as above (median of 46 steps, 2 rounds, alternated, two passes).

| Part | Drag | Slice 4, pass 1 / 2 | Branch, pass 1 / 2 |
|---|---|---|---|
| Vine column | turns 1.5 to 2.5 | 26.1 / 27.3 | 25.6 / 26.0 |
| Fern sprout | a 40 to 50 | 28.9 / 28.7 | 25.3 / 19.6 |
| Helix tube | H 70 to 90 | 42.5 / 42.3 | 30.9 / 33.6 |
| Krater | H 170 to 190 | 35.4 / 34.8 | 37.1 / 37.8 |

The krater is 2 to 3 ms slower (5 to 9 %): it wears paint (bands and friezes), which the rays now draw and slice 4 did
not; its GPU draws are alike (20 to 24 ms) but for a few longer ones. An open item: a slowdown is not accepted, so it is
to be traced (the paint's per-pixel cost on the lit program) before the PR.

## The two slowdowns, traced (2026-12-21)

The coordinator asked for both open slowdowns to be traced to their cause and fixed (no slowdown stays). Method: a draw of
the rays' picture replayed in the page and timed by a one-pixel read, back to back and with 25 ms idle between draws (as
during a drag), every GL call of a drag step listed, and scratch builds that each take one part away, each against slice
4's final tip (63debc4c), on Metal.

**The krater's drag (+1.5 to 3 ms).** Every GL call of a step was the same in both versions (one uniform more), so the
time was in the shaded draw itself. Taking parts away: three's lighting cost about 0.5 ms per picture on the krater; the
paint and grain little; most of it, about 1.3 ms, was the antialiasing's structure: the five rays' hits kept in arrays
that the lighting loop read by its index, which the GPU read through memory. Fixes:

- the hits are kept in plain variables, lit in one loop (three's lighting still at one call site); 
- an edge ray on the centre's face and about as far takes the centre's light (`SAME_HIT`, 1 % of the depth);
- the program is compiled for what the looks use (`LookFeatures`): no look code on a plain part, the grain, the paint
  layers and each motif only where worn (`lookFunctions` in `Looks.ts`; `LOOK_FUNCTIONS` is unchanged, checked text for
  text), three's clear coat only where a look has a glaze (the krater has none: one reading of the environment less per
  pixel). Three's standard material in place of the physical one was tried and measured slower; not kept.
- Tried and not kept: the four edge rays traced in a loop (two copies of the trace, not five). Its first picture compiled
  0.9 s sooner on the helix tube and 2.8 to 6.6 s sooner on the vine, fern and krater, and back to back it drew 0.6 ms
  faster, but once the GPU idles between pictures (as during a drag) each picture took 3 to 5 ms more (21.2 against 18.1
  ms on the krater), and the krater's drag was 1.3 to 1.6 ms slower. (The spike's yellow pixels did not come back with it:
  0 on 14 parts from four angles.)

**The helix tube's first picture (+0.2 to 0.3 s).** The same program without three's lighting compiles as fast as slice
4's (2.77 / 2.86 s against 2.77 / 2.82 s): the rest is three's lighting code (its environment readings, inlined once).
The looks' code is now left out of a plain part like the helix.

### After (Metal, 63debc4c and this branch alternated, two passes)

| Part | Drag, slice 4 | Drag, branch | First picture, slice 4 | First picture, branch |
|---|---|---|---|---|
| Vine column | 27.3 / 25.7 ms | 25.4 / 23.4 ms | 9.95 / 10.05 s | 8.80 / 8.79 s |
| Fern sprout | 28.7 / 27.8 ms | 23.7 / 23.6 ms | 10.05 / 9.93 s | 8.57 / 9.37 s |
| Helix tube | 40.2 / 39.7 ms | 31.5 / 35.4 ms | 2.69 / 3.04 s | 2.93 / 3.11 s |
| Krater | 35.0 / 34.2 ms | 34.1 / 35.0 ms | 5.29 / 5.67 s | 5.16 / 5.69 s |

The krater's shaded draw alone (replayed, median of 40): 17.6 / 17.6 / 17.5 ms against 17.3 / 17.3 / 16.9 back to back,
19.6 / 19.5 / 19.6 against 19.1 / 19.0 / 19.0 with idle between draws, 31.7 / 31.1 / 31.2 against 30.4 / 30.7 / 30.8 at
rest (full size).

**The owner's decision, 2026-12-21 (#650):** keep three's physical lighting. The two costs below are not accepted: they
are tracked in #688, to be won back.

**Still slower (#688):** the krater's drag latency is even (within the runs' spread), but its picture alone is
0.3 to 0.6 ms slower to draw (2 to 3 %): three's physical lighting of each pixel, which slice 4 did not do (it shaded
flat) and which the looks need to match the mesh view. The helix tube's first picture is 0.07 to 0.24 s slower (2 to 9 %):
the same lighting's code. Taking the lighting away brings both back; keeping it is what makes the rays look like the mesh.
The one lever found that would buy it back (the loop of traces) costs more on every drag.

## Re-review fixes (2026-12-21)

- **Blocking: an SVG frieze vanished from the rays when the atlas canvas was refused.** Such a frieze is a plain band (0)
  in the looks' texture, but the program's features held only the SVG marker, so the band's line was not compiled and the
  frieze covered nothing. Now every motif number the texture holds is among the features (the SVG cells as one), and the
  band's line is always compiled. The texture and the features moved to `RayLooks.ts` (no WebGL), so that a spec reads
  them in Node: "every look a part wears is among what its ray program is compiled for, also when the SVG atlas has no
  canvas" (63 layers: each motif alone and all of them on one face, on an atlas that failed, one that draws, one still
  drawing; it fails on the code before the fix).
- `SAME_HIT` also asks the edge ray's normal to be within 2 degrees of the centre's (`SAME_NORMAL`), so a grazing
  silhouette, a fold or a crease within one face is lit on its own.
- Each program keeps its own looks' texture: while a program for new looks' features compiles, the one drawn keeps the
  texture it was compiled for, so the picture before really is the one before; a program compiled for the same features
  takes the new texture at once. Textures no program reads are disposed (`collect`).
- Looks that change the features compile the program again once the task that gave them is over, and the editor gives a
  result's looks before its plan (`RaysFeed`): one compile per result, not a throw-away one first.

**For the check page:** switching to Curvature now compiles the plan's program with its probes; the picture before stays
(in the shading before) until it is drawn: about 4 s on the helix tube and 11 to 12 s on the vine column, measured with the probes always compiled. Switching between Studio and Zebra compiles
nothing.
