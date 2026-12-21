# Phase 6: Shelf by rays — Context

**Issue:** #650, slice 6. **Requirements:** XV-20, XV-21, XV-22, XV-23. **Depends on:** phase 5 (`claude/650-looks`,
caf5a63e when this phase started; slice 5 is still in review, and this phase's commits are rebased onto its final tip).
**Gathered:** 2026-12-21.

## The owner's decisions this phase rests on

- 2026-12-20 (#650): an autonomous run, stacked PRs, the agent never merges; behind a switch until slice 7 (main's view
  unchanged for a user who never opens the View menu); no slowdown (#371); exact geometry first.
- 2026-12-21: a PR's base is `main`; its body names the PRs that must merge first.

## What the spike did (tag `spike/vue-exacte-v1`), and what it left undone

- `editor/gpuPreview.ts:167` `shelfTree`: every output's tree moved where `Shelf.layout` puts it, one union. Its boxes
  came from control points (`Canonical.box`, a hull wider than the part: the columns move), and its 73 sketches were
  solved on the page's thread (about 3 s before the first picture).
- `src/model/PreviewPlans.ts:65` `textured`, `:86` `boxesAndIslands`, `:817-863`: numbers past the uniforms read from a
  float texture (1024 texels a row); each leaf's box and each island's (a top-level union's operands, merged while their
  boxes meet); the trace walks the islands the ray enters, nearest first by box, and resolves each alone. No test of its
  own ("checked by eye"); its `previewInside` read every leaf; its volume walked every leaf and said nothing on the shelf.
- `src/model/Model.ts` `previewTrees`, `src/model/Graph.ts:596` `previewTrees`: every output's tree from one prepared
  document. No spec called them.

## Measured before planning (Node, this machine, the pottery: 73 outputs, 73 sketches, 291 nodes)

- Each pot's tree is one `revolution` leaf at the identity; the form is the leaf alone.
- `Graph.previewTree` per output, 73 times: 3.8 s cold, 691 ms warm (the graph compiled 73 times).
- `Graph.previewTrees` (ported): 2.9 s cold, 16 ms warm; after an edit of one pot's height, median 21.9 ms over 200
  edits. A profile split those 22 ms: the canonical text of each of the 73 sketches, sorted keys, to find its solve in
  the cache (about 7 ms); the 73 generatrices read again from their profiles (`Lathe.origin`, about 3 ms); the one
  sketch edited, solved with its diagnosis reused (about 9 ms, mostly its chance checks, in `@nurbs-ts/sketch`).
- With a sketch found by its JSON text first, and the profiles and generatrices kept with their solve: median 13.8 to
  14.4 ms (D-04).

## Decisions for this phase

- **D-01. One branch, three plans.** `claude/650-shelf`, stacked on `claude/650-looks`: 06-01 the kernel (many trees,
  exact boxes, the shelf's plan with islands and a data texture, its TypeScript twin), 06-02 the drawing and the editor
  (the texture and the volume per piece in `RayView`, the shelf in the Rays adapter and `RaysFeed`, the volume in the
  piece's card), 06-03 the measures (the shelf's trees after an edit with slice 4's tool, the latencies against slice
  5) and the summary. One PR.
- **D-02. Exact boxes from a support function, not from control points.** `Canonical.support( shape, v )` is the
  largest v · p over the solid (its support function, H. Minkowski; R. Schneider, "Convex Bodies: The Brunn-Minkowski
  Theory", Cambridge University Press, 1993, section 1.7): closed forms for the box, cylinder, cone, prism (its sides'
  ends and its arcs) and polyhedron; for the curved kinds a maximum over the curve's parameter, by dense samples per
  span refined by golden-section search (J. Kiefer, "Sequential minimax search for a maximum", Proc. AMS 4, 1953):
  a revolution's max over its meridian of |x(t)| |v_xy| + v_z y(t) (the circle's support, exact for any rotation and
  scale of the leaf); an extrusion's 2D support of its pieces plus its heights'; a tube's max over its rail of
  v · c(t) + r sqrt(|v|² - (v · T(t))²) (the disc square to the rail at each point). A leaf's box in the model frame is
  the support along each axis taken through its matrix (`support( Aᵀ e )`); the tree's box combines them as
  `RayPlans.bounds` does (a union joined, an intersection crossed, a difference its first operand's). Exact for a leaf
  and a union; a difference or an intersection may be larger than the part, never smaller (written as a limit). Every
  pot of the shelf is one leaf, so its box is exact.
- **D-03. The shelf's tree is composed in the kernel, laid out in the scene layer.** `RayPlans.shelf( pieces )` takes
  each piece's tree and its move (from `Shelf.layout` of the exact boxes, in the editor) and gives one tree: each leaf
  moved, the forms under one union, and for each leaf the piece it is of. The plan of a tree whose top union has two or
  more islands is made **with islands** (D-05) and, past the uniforms, **with a data texture** (D-06). A single part's
  plan is byte-identical to slice 5's (its `key`, `glsl`, `rows`, `values`), so slices 2 to 5's tests hold unchanged.
- **D-04. The shelf's trees after an edit, in the preview engine's worker, within 16 ms.** `Graph.previewTrees` and
  `Model.previewTrees` (the spike's, with a spec now), and a `preview` request with `outputs : "all"` answered with every
  output's tree (an additive field of the protocol). The cache finds a sketch by its JSON text before its canonical
  form (equal texts, equal canonical forms: the same solve), and keeps a solved sketch's profiles and a profile's
  generatrix with them (objects found again with the solve). The edited sketch's own solve (its chance checks, in
  `@nurbs-ts/sketch`) is not touched: changing that package's behaviour is a "Stop and ask".
- **D-05. Islands.** The top union's operands, merged while their boxes (exact, padded by `RAY_ISLAND_PAD`) meet. Each
  island's box and its leaves go in the plan. The trace walks every island whose box the ray enters before the nearest
  hit found so far, gathers that island's leaves alone and resolves it alone, in windows of its own; the nearest wins.
  `rayInside` in island mode evaluates only the current island's leaves (the others are false: a point of an island's
  box lies in no other island's leaves, since every leaf lies in its box), so a membership costs one island, not the
  shelf. The length (the volume) sums its islands', and takes an end: spans past it are not counted (a piece's volume is
  measured by rays up its own box, D-07). The TypeScript twin (`trace`, `inside`, `length`) does the same, and the tests
  hold the shelf's twin to each piece's own plan, moved.
- **D-06. A data texture past the uniforms.** With `dataTexture : true` and more vectors than `maxVectors`, the plan's
  GLSL reads `rows` then `values` from `uPreviewData` (RGBA float, `RAY_DATA_WIDTH` = 1024 texels a row, `texelFetch`),
  the spike's bracket-matching rewrite of `uPreviewRows[...]` and `uPreviewValues[...]`. The plan says so
  (`texture : true`); `RayView` uploads a float texture and binds it for the picture and the volume. The pottery shelf
  takes about 30,000 vec4 (30 rows).
- **D-07. A volume per piece.** The volume's program takes a box (a piece's island box) and an end (that box's height):
  `RayView.volume( n, box )`. After a shelf plan is drawn, each piece whose numbers changed is measured in turn at
  `VOLUME_GRID` (480), off the picture's path; the piece's card under Rays says "By rays: x cm³". The truth for XV-22 is
  Pappus's theorem in Green's form, V = 2π ∮ (x²/2) dy over the meridian, by Gauss-Legendre quadrature per span: never
  `report.volume`, which is read from a 64-facet mesh for a revolve (#612).
- **D-08. Looks on the shelf.** Each piece wears its own scene part's looks (their face names carry the piece's
  feature, unique on the shelf), its paint placed in its own built box moved where the layout moves it: one more row of
  the looks' texture per leaf (its box), read in place of `uLookBox` when set. Slice 5's areas in flight (the SVG atlas,
  the curvature probes) are not touched.
- **D-09. The pick names a piece.** A shelf plan carries the piece of each leaf (`RayData.pieces`); the Rays adapter's
  pick there gives `{ kind : "piece", name }`, as the mesh's does; `RAYS_CAPABILITIES.shelf` becomes true, picks gain
  "piece".
- **D-10. The layout matches the mesh's.** The rays' shelf is laid out from the exact boxes in the document's order of
  outputs; the mesh's from its view meshes' boxes in the order the pieces were drawn. With a `view.shelf` the place
  decides, so the two agree to the boxes' difference (a facet's sag, about 0.1 mm on a 50 mm pot); the labels stay the
  mesh layout's. Without a `view.shelf` an output order that differs from the arrival order could move pieces: written as
  a limit.
- **D-11. The coverage per piece (XV-20).** On SwiftShader, the shelf drawn by rays and the built pots by the mesh
  drawing, laid out by the same moves, from one camera: per piece (by the ray pick's leaf picture), at most 1 % of its
  pixels differ, all within 2 px of an edge (slice 3's slope-aware comparison). A subset of pots is drawn in the gate
  (a shelf of 12, @slow); all 73 by hand on a real GPU.

## Not in this phase

- The drag on the shelf (a value dragged while the shelf is shown keeps the mesh's GPU preview path off: the shelf is
  drawn by rays at rest, after each edit's trees).
- Speeding up a single sketch's chance checks (D-04).
