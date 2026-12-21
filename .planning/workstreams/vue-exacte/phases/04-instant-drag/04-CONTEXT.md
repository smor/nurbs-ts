# Phase 4: Instant drag — Context

**Issue:** #650, slice 4. **Requirements:** XV-13, XV-14, XV-15, XV-16. **Depends on:** phase 3 (`claude/650-pipes`, base
683bec46 when this phase started; slice 3's branches are being re-signed with gate trailers, and this phase's commits are
rebased onto the new tip once that is done).
**Gathered:** 2026-12-21. The measurements and the levers are in `04-RESEARCH.md`.

## The owner's decisions this phase rests on

- 2026-12-20 (#650, slice 4): the option of `@nurbs-ts/sketch` that reuses a diagnosis while a value moves may be added
  without asking, if purely additive (an optional field, the default unchanged), in a pull request of its own with its
  tests (byte-identical without the option; with it, the same solved points, and the full solve diagnoses again).
  Altering an existing behaviour of the package is a "Stop and ask".
- 2026-12-20 (#650): an autonomous run, stacked PRs, the agent never merges; behind a switch until slice 7 (main's view
  unchanged for a user who never opens the View menu); no slowdown (#371); the owner said not to over-optimise for
  particular models.

## Decisions for this phase

- **D-01. Two stacked PRs, four plans.** 04-01 (branch `claude/650-sketch-diagnosis`, on `claude/650-pipes`): the
  `@nurbs-ts/sketch` option alone, with its tests in `packages/sketch/test`. Branch `claude/650-instant-drag`, on 04-01:
  the rest, in three plans (04-02 trees in a preview engine, 04-03 rays while dragging and the volume, 04-04 the march's
  levers and the latency tool). The planning documents travel with it.
- **D-02. Trees in a preview engine.** A second engine worker answers a new request kind, `preview` (protocol unchanged in
  version: a kind only added). The page never calls `previewTree`: the rays (dragging and exact results) and the #497 GPU
  preview take their trees from it. The page plans (`RayPlans.plan`, `PreviewPlans.plan`), which solves nothing.
- **D-03. No static flag.** The model's preview passes its reuse of diagnoses down as an argument; a reused solve is cached
  apart from the full solve's key, so an evaluation of the same model always diagnoses afresh.
- **D-04. Rays follow the drag under Rays.** The #497 preview stays off where the rays draw (it is drawn where they fall
  back). On release, the build's result replaces the preview, as on main. The picture is drawn at one pixel per CSS pixel
  while a value moves and at the screen's ratio once it stops.
- **D-05. The tube march is sped up by model-agnostic levers only** (`04-RESEARCH.md`, "The levers, judged"): the per-ray
  segment list with its `ahead` bound, false position to close a crossing in, warm Newton on polynomial rails if the tube
  tests hold, and a list of 32 crossings with the rays whose list filled counted. The TypeScript twin changes line for line
  with the shader, and every phase 3 tube and revolution test stays as it is (no tolerance loosened).
- **D-06. Volume by rays** from a jittered grid across the plan's box (the hash of the cell, no `Math.random`), read back
  after a fence. The readout shows it under Rays; it is tested on SwiftShader through `createRayView` (the editor falls
  back there) against the exact volume: within 0.2 % on the wall bracket, the EIA2 krater and a plate with a bore.
- **D-07. The latency tool** comes from the tag into `tools/exact-view/` (`lib.cjs`, `latency.cjs`, `ab.mjs`, the README's
  lessons), made to open the editor of this branch, choose Rays in the View menu and drag a node's slider. It is a tool,
  not a gate step (it needs a GPU); the summary gives its numbers.

## Out of this phase

Looks (phase 5), the shelf by rays (phase 6), Auto (phase 7), generic counting (phase 8). The ray picture's first compile
(seconds for a new tree) is not a drag cost: a drag keeps the tree's shape.
