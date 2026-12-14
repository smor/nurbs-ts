# Stage 3 of #250: classification by propagation (plan)

Milestone branch `milestone/boolean-propagation`, from main 345ddde (which has #264, the side seeds). Approved by the owner
on 2026-12-02 (#250).

**Status: parked after phase 1, until milestone 4.** **The owner's decision, 2026-12-02** (recorded on #250 and #66):
stage 3 parks after phase 1, and phase 7 of milestone 1 is #66 alone. Phase 1, the region graph and its conflict count
(`report.regionConflicts`, `report.regionLinks`), reaches main by its own pull request; it changes no result. Phases 2
to 5, and anything that changes classification, wait for milestone 4. The acceptance below is the revised one
(#250, 2026-12-02): #66's criteria pass; the 9 evaluations with region conflicts reach 0; tilts 29° and 145° close;
nothing that passes on main fails. The 22 curved-against-curved cases move to stage 4.

## What is wrong today (R1 of the root cause analysis)

`BrepBoolean.evaluate`, step 5, decides for each region of each face, and for each other solid, whether the region is
inside that solid. It asks two independent questions per region:

1. `seamSides`: at the region's seam edges with solid j, a step across the seam in the face's tangent plane, compared
   with j's outward normal there. This is exact, but each seam edge only votes, by the sine of the crossing angle.
   It abstains below `SurfaceIntersect.TANGENT_SINE`, along an edge of j, and when no side has 90% of the weight.
2. `classify`: ray parity from the centres of the region's five largest triangles against j's **tessellation**
   (`MeshBVH.contains`). A sample decides, which means it can be wrong where j's mesh is within its chord error of the
   region: near-flush faces, grazing seams, slivers.

Nothing ties neighbouring regions' answers to each other. Two regions on either side of an own edge of solid i (an
edge between two faces of i, not a seam with j) are on the same side of j, and across a seam with j they are on
opposite sides. Today each is classified on its own, so one wrong sample or one abstaining vote produces a region kept
on one side and dropped on the other. The mesh then has edges used once (open) or three or more times (overused).
The seed 7 fuzz baseline shows this as 22 cases of curved against curved with overused edges (sphere/torus,
capsule/capsule, capsule/torus, cylinder/sphere, pointed/sphere, groove/sphere), and the handoff's groove-cone families
with the cone's 45° sides near-flush with the groove's 45° walls (upright −144..−137, −125..−122, 29..34, 116, 117,
145 at turned_start 30).

## What is wanted

Classification as a property of the topology, decided where it is exact and carried everywhere else by the
adjacency:

* **Region graph.** Nodes are the regions of all faces of all solids. Edges join two regions that share a mesh edge
  (by welded ids), labelled by what that edge is: an own edge of solid i (a face-to-face edge of the operand, or a
  periodic seam inside a face), or a seam with solid j (a cut edge tagged by a run of a curve between i and j).
* **Rule.** For a pair of regions of solid i joined across an own edge, the inside flags wrt every other solid j are
  equal. Across a seam with j, the flag wrt j flips and the others stay equal. (A triple point, where seams with j and
  k meet, is a vertex, not an edge, so the rule still holds edge by edge.)
* **Seeds.** Exact seam sides (today's `seamSides` step, one seed per seam edge with its weight) fix the flag wrt j of
  the region next to the seam. A region with no seam with j gets no seed of its own: it inherits one through the graph.
* **Propagation.** Per other solid j, a parity flood fill over the connected component of each region, from its
  strongest seed (largest crossing sine). Every other seed in the component is then a check: a seed that disagrees
  with the propagated flag is a **conflict**, recorded with its place, and the weight on each side is kept.
* **Rays only where nothing is known.** A component of solid i with no seam with j at all (i nested in j or apart from
  it) gets one ray test against j for the whole component, not one per region. That test can use j's exact faces
  (ray against the NURBS surfaces, `Intersect` curve-surface) instead of its mesh, so no sample of a tessellation
  decides any region.
* **Conflicts are results, not noise.** A conflicting component is resolved by weight (the larger total sine wins),
  and it is reported in the verdict (a note, with the seam's place), never hidden. A conflict is what the fuzz test
  will measure in later stages.

Coincident regions (`coincident`, faces lying on each other) keep their current handling here; making coincidence a
result of its own is stage 6. Blends and corner patches (`solid` −1) are not regions of an operand and keep their
current path.

## Phases

1. **Region graph** (`src/solid/BooleanRegions.ts`, new, under solid/): build it from the face tessellations, the cut
   tags and the runs; no change to the result yet.
   *Tests:* on a box and a cylinder, a sphere and a torus, a capsule and a capsule: every cut edge joins two regions
   of one face, or regions of the two faces of one curve; every own edge joins regions of one solid; the graph of each
   solid's regions, with the seam edges removed, has as many components as the classification has groups.
2. **Seeds and propagation** behind no option: replace the per-region `classify` and `seamSides` majority with the
   flood fill; the ray test per seedless component. Keep `coincident` as it is.
   *Tests:* the whole suite (gate:fast, then gate:full), unchanged; the conflict count is zero on every test model.
3. **Exact ray for seedless components**: ray against the other solid's surfaces (`Intersect`), parity of the exact
   crossings, with tangent rays rejected and retried. *Tests:* a sphere inside a torus' hole and inside its tube, a box
   inside a box, a cylinder beside another touching nothing: each answer agrees with the solids' implicit form.
4. **Conflicts in the verdict**: a note naming the solids and the seam's place; the fuzz script counts them.
5. **Acceptance and docs**: the cases below; `docs/booleans.md` step 5 rewritten (with the reference to Requicha and
   Voelcker kept, and the propagation rule written down); the fuzz baseline posted on #250 again.

## Acceptance

* The 22 curved-against-curved cases of the seed 7 baseline pass (54, 259, 17, 192, 83 among them; the list is in
  `fuzz-out/tilt/families2.json` on the owner's Mac and goes into the first commit as a fixture).
* The groove-cone sweep (turned_start 30, upright −180..180 by 1°) has no open result at −144..−137, −125..−122, 29..34,
  116, 117 and 145. The near-coplanar family −94..−87 is stages 5 and 6 and may stay open.
* Seed 7, 300 cases: no case that passes on main fails on the branch; the pass count goes up.
* `npm run gate:fast` before each push, `npm run gate:full` before the milestone PR, all green.

## Risks and questions

* Regions that the tessellation leaves as slivers (two seam edges within a triangle of each other) could link regions
  that should not touch. The graph uses only edges shared by welded ids, so it follows the mesh's own connectivity;
  a wrong link shows as a conflict, not as a silent flip.
* Seams along an own edge of j (`trimsOf ... onto`), which today abstain, must not seed: they are labelled own edges of
  j and carry no flip for i.
* Run time: the graph is linear in the number of mesh edges; one ray per seedless component instead of 15 per region
  should make step 5 faster, not slower.

Estimate: phases 1 and 2 about a day of work; 3 to 5 another day.
