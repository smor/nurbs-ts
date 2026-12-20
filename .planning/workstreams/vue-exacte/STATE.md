---
gsd_state_version: "1.0"
milestone: exact-view-by-rays
milestone_name: Exact view by rays
status: phase 1 PR open, awaiting the owner
stopped_at: phase 1 (slice 1) PR open from claude/650-view-adapters, based on claude/vue-exacte-plan (#651); reviewer pass, its notes fixed
last_updated: "2026-12-20T12:00:00.000Z"
last_activity: 2026-12-20
last_activity_desc: Phase 1 reviewed (pass), its notes fixed, PR opened with its check page, label coderabbit
progress:
  total_phases: 8
  completed_phases: 0
  total_plans: 1
  completed_plans: 1
current_phase: 1
current_phase_name: Adapters and overlays
---

# Workstream State: vue-exacte

## Project Reference

See: `.planning/workstreams/vue-exacte/PROJECT.md` (created 2026-12-20) and #650.

**Core value:** an instant edit, drawn from the exact formulas, with nothing of main's mesh path lost.
**Current focus:** phase 1 (Adapters and overlays, slice 1 of #650): PR open, stacked on #651; next, phase 2.

## Current Position

Slice 0 is the harvest comment on #614 and this planning, in one PR (#651). Phase 1 is planned
(`phases/01-view-adapters/01-CONTEXT.md`, `01-01-PLAN.md`) and built on `claude/650-view-adapters`, stacked on slice 0's
branch (`01-01-SUMMARY.md` has what ran). A fresh reviewer gave pass with notes; a second commit fixes them (the
`project` contract says the camera as it is now, stale "labels" in the docs, the plan's `capabilityWords`, the open View
menu drawn above the Curvature note with a test, TSDoc on `HoverHost.onHover`). The PR is open, based on
`claude/vue-exacte-plan` (#651), labelled `coderabbit` (it changes a gate, the layers rule). Next: phase 2.

Progress: 1 of 8 phases built (PR open), 0 merged [█░░░░░░░░░] 12%

## Accumulated Context

### Decisions

- 2026-12-20, the owner (#650): a milestone of its own; "Auto" the default at the end; #570 reframed; the switch a
  "View" menu in the overlay layer; one industrialisation at a time (#611); an autonomous run with stacked PRs, never
  merged by the agent.
- 2026-12-20, the owner (#650, slice 4): the `@nurbs-ts/sketch` option that reuses a diagnosis while a value moves may
  be added without asking, purely additive, in a PR of its own with its tests; altering existing behaviour is a "Stop
  and ask".

- 2026-12-20, phase 1: the interface `ViewAdapter` lives in `@nurbs-ts/draw-three` (types only); the overlay layer in
  `editor/overlay/`, held by `npm run layers` to the package's types, `react` and its own files; the labels' layer stays
  inside `.view3d .viewport` (the check page's pictures include it), the menus beside it in `.view3d .view-tools`.

### Blockers / concerns

- Open kernel bugs a slice may meet: #612, #613, #633, #646.
- On a software GPU the spike's rays freeze the page about a minute per picture: phase 2's fallback must land before
  any spec opens "Rays" on headless Chrome.
- The spike's view shows nothing while a new shader compiles in the background (seen while taking the harvest's
  pictures: the bracket's first shot was an empty grid). Phase 2 keeps the mesh, or the last picture, on screen meanwhile.

## Session Continuity

Last session: 2026-12-20
Stopped at: phase 1 PR open from claude/650-view-adapters (base claude/vue-exacte-plan); next, phase 2
