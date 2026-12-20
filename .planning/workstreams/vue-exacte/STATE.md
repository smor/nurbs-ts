---
gsd_state_version: "1.0"
milestone: exact-view-by-rays
milestone_name: Exact view by rays
status: phase 2 plan 02-01 built, awaiting its reviewer
stopped_at: phase 2 (slice 2) plan 02-01 committed on claude/650-first-rays, stacked on claude/650-view-adapters (#653); next, plan 02-02 on claude/650-rays-adapter
last_updated: "2026-12-20T12:00:00.000Z"
last_activity: 2026-12-20
last_activity_desc: Phase 2 planned in two stacked PRs; 02-01 (the ray caster's plan, its TypeScript twin and the ray view) built
progress:
  total_phases: 8
  completed_phases: 0
  total_plans: 3
  completed_plans: 2
current_phase: 2
current_phase_name: First rays
---

# Workstream State: vue-exacte

## Project Reference

See: `.planning/workstreams/vue-exacte/PROJECT.md` (created 2026-12-20) and #650.

**Core value:** an instant edit, drawn from the exact formulas, with nothing of main's mesh path lost.
**Current focus:** phase 2 (First rays, slice 2 of #650): two stacked PRs on top of #653. 02-01 built
(`claude/650-first-rays`); 02-02 next (`claude/650-rays-adapter`).

## Current Position

Slice 0 is the harvest comment on #614 and this planning, in one PR (#651). Phase 1 is planned
(`phases/01-view-adapters/01-CONTEXT.md`, `01-01-PLAN.md`) and built on `claude/650-view-adapters`, stacked on slice 0's
branch (`01-01-SUMMARY.md` has what ran). A fresh reviewer gave pass with notes; a second commit fixes them (the
`project` contract says the camera as it is now, stale "labels" in the docs, the plan's `capabilityWords`, the open View
menu drawn above the Curvature note with a test, TSDoc on `HoverHost.onHover`). The PR is open, based on
`claude/vue-exacte-plan` (#651), labelled `coderabbit` (it changes a gate, the layers rule). Next: phase 2.

Phase 2 (`phases/02-first-rays/02-CONTEXT.md`, `02-01-PLAN.md`, `02-02-PLAN.md`) is split in two stacked PRs: 02-01, the
kernel's ray plans (`RayPlans`, `Canonical.hits`) with their TypeScript twin and the drawing package's `createRayView`,
nothing the owner sees; 02-02, the Rays adapter in the View menu with its fallbacks. A fresh reviewer's blocking findings on 02-01
are fixed in a second commit: a shader that fails to compile is never drawn (`RayView.failure()`), and the shader's
float32 depth is held to the twin's ray for ray (0.00005 mm measured, budget 0.001 mm).

Progress: 1 of 8 phases built (PR open), phase 2 half built, 0 merged [█▌░░░░░░░░] 18%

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
Stopped at: phase 2, plan 02-01 committed on claude/650-first-rays (base claude/650-view-adapters); next, plan 02-02
