# Phase 5: Looks by rays — Context

**Issue:** #650, slice 5. **Requirements:** XV-17, XV-18, XV-19. **Depends on:** phase 4 (`claude/650-instant-drag`,
1a67766b when this phase started; slice 4 is still in review, and this phase's commits are rebased onto its final tip).
**Gathered:** 2026-12-21. The findings and the measurements behind the decisions are in `05-RESEARCH.md`.

## The owner's decisions this phase rests on

- 2026-12-20 (#650): an autonomous run, stacked PRs, the agent never merges; behind a switch until slice 7 (main's view
  unchanged for a user who never opens the View menu); no slowdown (#371); exact geometry first.
- The spike's art nouveau vase, dressed, was liked ("très joli, bravo !"): its dress is harvested, not reinvented.

## Decisions for this phase

- **D-01. One branch, three plans.** `claude/650-looks`, stacked on `claude/650-instant-drag`: 05-01 looks by rays
  (XV-17), 05-02 SVG motifs with no cap (XV-18), 05-03 zebra and curvature by rays (XV-19). The planning documents travel
  with it. One PR (or two if the reviewer asks for the schema apart).
- **D-02. The rays are lit by three.js's own physical material, not a copy of it.** The ray picture's program is a
  `MeshPhysicalMaterial` whose shaders are changed before they compile (as `ExactSurface.exactLit` changes the mesh
  view's): its vertex shader draws one triangle over the canvas, and its fragment shader traces the pixel's ray first, then
  hands the hit's point, exact normal and look to three's own lighting (the same chunks, the same split-sum lookup table,
  the same tone mapping and output colour space as the mesh view). The environment is the mesh view's: a PMREM of
  three's `RoomEnvironment` at sigma 0.04, made in the ray view's own context, ACES filmic tone mapping at the editor's
  exposure (1.05). A copy of the lighting in GLSL (the spike's analytic sky) would drift from the mesh view with every
  three.js update; reusing the chunks keeps the two views' colours equal by construction, and the pixel test holds it.
- **D-03. A look per face, not per leaf.** Each ray hit names its leaf and face (`gLeaf`, `gFace`) and the plan names each
  face as the built part does (`RayPlan.faces`). Each face's style (its last material and every paint over it, in the
  order `Looks.dress` takes them) is looked up by name in the scene's looks (a look's face "base.+z#2" covers the ray face
  "base.+z"), and the styles go to the shader in a float texture: a row of each leaf's first face, a row of each face's
  style, and a column per style (colour, roughness, metalness, glaze, grain, up to 8 paint layers). A part with no look
  takes the plain material, so a plain part is lit as the mesh view lights it too (it was lit from the eye since slice 2).
- **D-04. Paint in the built part's frame.** Bands and friezes are placed in the built part's box (its view mesh's, as
  `Looks.dress` takes it from the geometry). While a value is dragged, before the build, the box is the last built box
  moved by how much the plan's own box (`RayPlans.bounds`) moved since then, side by side: the bands follow the part's
  height during the drag and land on the built part's box at rest.
- **D-05. Edge antialiasing keeps its five rays.** three's lighting becomes a function the pixel calls once per ray (five
  on an edge, written out as now: the loop of four miscompiled on Metal). The globals three's lighting adds into are reset
  at each call.
- **D-06. The motifs of the spike come with their tests.** Vine, flower, feather and spiral (distance-based shapes, the
  spike's GLSL) and SVG motifs join `look/motif` in the node's options and in `schema/graph.v2.schema.json` (generated:
  `npm run schema`); the schema only grows. Each motif is drawn in a test (its colour found in its band). The spike's art nouveau
  dress comes as a test fixture (`test/fixtures/art-nouveau-vase-dressed.graph.json`), not as a change of the Samples
  menu's vase: a sample's looks show under Mesh too, and main's view stays unchanged for a user who never opens the View
  menu (the plan checker's B3). Whether the menu's vase takes the dress is a question for the owner, in the report. Its
  Greek dress and the switch between the two stay out while #646 (a switch wears the looks of both its sides) is open.
- **D-07. SVG motifs per renderer, with no cap (XV-18).** An atlas per renderer (the mesh view's, the ray view's), a grid
  of cells that grows by rows as SVGs come, and halves its cells' side when the next row would pass the device's largest
  texture: no SVG is ever dropped for want of a cell. A cell drawn later redraws the view. With no browser (Node), an SVG
  covers nothing, as before.
- **D-08. Zebra and curvature by rays, from the exact normals (XV-19).** The ray view takes the shading
  (`studio`, `zebra`, `curvature`) as a uniform of the same program (no compile at a switch). Zebra: the mesh view's
  formula (the reflected view ray's angle round the view's vertical axis) on the hit's exact normal. Curvature: the mean
  curvature from the exact normals at exact surface points: four probe rays cast down the hit's normal from points a step
  away along two tangents, their hits' normals differenced (the Weingarten equation, dn = -S dp, solved for the shape
  operator S in the tangent plane), on the same leaf and face only; one-sided where a probe leaves the face, flat (white)
  where both do, as the mesh view draws a pixel with no exact surface. The probe step is named (`CURVATURE_STEP`, mm, and
  a relative floor for large parts). The mesh view's colours and scale are kept. The exact way, a second derivative of
  each closed form in the plan's GLSL, is written down as the next step.
- **D-10. Main's mesh view unchanged.** The looks' GLSL moves into shared functions; the mesh view's pictures stay pixel
  for pixel what they were for every look that existed (`testAppsDraw`, `testDrawThree`, `testDrawExact` in the verify of
  05-01 and 05-02), and the exact result's digest is unchanged (`testPreviewTree`'s digest spec, XV-30).
- **D-09. Speed.** No slowdown of the drag (slice 4's latencies). The studio picture costs three's lighting per ray on top
  of the trace; the zebra and curvature are menu choices, not the default, and the curvature's probes run only under it.
  Measured on Metal with `tools/exact-view/latency.cjs` and the first program's compile time, against slice 4's tip, right
  after 05-01 (the lit picture is the risk), and again at the end. If the lit picture is slower: the edge rays take the
  centre ray's light when they meet the same face, and only a different face's ray is lit on its own; if still slower,
  the edge rays are lit from the eye (the slice 2 light) and the summary says so.

## Out of this phase

The shelf by rays (phase 6), Auto (phase 7), generic counting (phase 8). #646's fix (a switch's looks) is its own issue.
