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
  without the Greek variant and its switch (#646). The Samples menu's vase is unchanged: a question for the owner.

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
- The krater's latency was not measured (no number node drives its section's height in the sample).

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
