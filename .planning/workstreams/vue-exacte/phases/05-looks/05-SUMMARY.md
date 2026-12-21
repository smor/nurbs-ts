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

No part is slower. The GPU's draw is the same (the lit program costs no more per frame than slice 4's). The helix's
drop is in the round trip, not the picture; it was not traced further. Not measured: the krater (its sample has no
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
