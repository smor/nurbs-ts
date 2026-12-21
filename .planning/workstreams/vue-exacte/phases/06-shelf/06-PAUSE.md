# Phase 6: where it stopped (paused by the owner, 2026-12-21; resumed and built 2026-12-22, see 06-SUMMARY.md)

Base: `claude/650-looks` at caf5a63ede4c53aa61184c833179ca10988acc10 (slice 5's local tip when this phase started).

## Planned

06-CONTEXT.md and 06-01..03-PLAN.md, checked by an independent plan checker; its findings (coverage of all 73 pots,
never an empty view while the shelf compiles, time budgets, the 16 ms number named) are folded into the plans.

## Built (uncommitted until the WIP commit; no spec written or run yet)

- `Model.previewTrees` and `Graph.previewTrees`: every output's tree from one prepared document (the spike's, ported).
  A one-off script (not in the repository) found the pottery's 73 trees equal to `previewTree`'s, output by output.
- The cache finds a sketch by its JSON text before its canonical form; a solved sketch keeps its profiles, a profile
  its generatrix (`Model.profilesOf`, `Model.originOf`). The pottery shelf's 73 trees after an edit of one pot's height:
  median 21.9 ms before, 13.8 to 14.4 ms after (Node, 200 edits; not yet measured in the editor's worker).
- `src/model/CanonicalSupport.ts`: the support function of each canonical shape and a placed shape's exact box
  (D-02), with `SUPPORT_SAMPLES` and `SUPPORT_T_TOL` in `core/Constants.ts`. Compiles and lints; not tested.

## What remains

- 06-01: the specs (`test/testRayShelf.cjs`: many trees, boxes against the export mesh, the shelf's plan against each
  piece's own, volumes against Pappus); `RayPlans.box`, `RayPlans.shelf`, islands and the data texture in `plan` and
  its twin; the engine's `outputs : "all"`.
- 06-02: the texture, the volume per box and per-leaf look boxes in `RayView` (kept away from slice 5's SVG atlas and
  curvature fixes); the shelf in the Rays adapter and `RaysFeed`; the piece's card; the SwiftShader specs.
- 06-03: `tools/exact-view/shelf.cjs`, the measures on Metal against slice 5, the summary.
- The rebase onto slice 5's new tip when told (`git rebase --onto <new tip> caf5a63e claude/650-shelf`).
