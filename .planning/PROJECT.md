# nurbs-ts, milestone 1: One engine, one view

## What This Is

nurbs-ts is an exact NURBS kernel and graph engine in TypeScript. It does Booleans on trimmed NURBS in the browser, gives
a verdict on every result, keeps persistent face names, and rebuilds deterministically. Milestone 1 (GitHub milestone 1,
"One engine, one view") turns it into a platform that 507 and any page can embed. The engine moves out of the editor into a
package, every app shows the same plain-data scene through one three.js WebGPU adapter, the graph gets typed wires and
seeds, parts get materials and weights, and sequential Booleans stop slowing down at every cut.

This planning copies milestone 1 of `docs/roadmap.md` (agreed 30 November 2026). That file is the record and stays unchanged
here: a change to the plan goes through its own pull request against `docs/roadmap.md`.

## Core Value

507 builds its parts through the engine package, and the editor and the viewer draw through the one adapter **with no
visible change**, while every result stays exact, deterministic and manifold.

## Requirements

### Validated

Inferred from the code (`.planning/codebase/ARCHITECTURE.md`, `STACK.md`):

- ✓ Exact NURBS curves and surfaces, evaluation, intersection, tessellation (`src/core`, `src/eval`, `src/geom`) — existing
- ✓ Exact Booleans on trimmed NURBS faces, watertight without welding, with fillets (`src/solid`) — existing
- ✓ A verdict on every result (buildable, unproven, visual) and makeability checks (`Makeable`) — existing
- ✓ Graph documents v2 with a schema (`schema/graph.v2.schema.json`) evaluated by `Graph`, persistent face names — existing
- ✓ Editor (React Flow canvas, worker with content-hash cache, `editor/worker.ts`, `editor/meshes.ts`) — existing
- ✓ Viewer and playground on three.js, each with its own drawing code (`viewer/main.ts`, `editor/main.tsx`) — existing
- ✓ STEP export with face names, mass properties with a density given by hand — existing
- ✓ Layering enforced by `scripts/check-layers.mjs`; determinism (no `Math.random` in `src/`) — existing

### Active

One issue per phase, each in `.planning/REQUIREMENTS.md`:

- [ ] Engine package with a typed protocol, out of the editor (#193)
- [ ] Scene: a plain-data description of what is shown, shared by every app (#194)
- [ ] Drawing adapter on three.js WebGPU with WebGL 2 fallback; editor and viewer moved onto it (#195), first choosing the headless render check (#169)
- [ ] Wire types: points, vectors, planes, curves, surfaces and the rest (#175)
- [ ] Seeds and a counter-based random generator (#177)
- [ ] Materials library with appearance and physical values; weights per part (#196)
- [ ] BVH classification so sequential Boolean differences stop doubling per cut (#66)

### Out of Scope

- Milestones 2 to 4 of `docs/roadmap.md` (lists and lacing, sketches, `nurbs-view`, STEP import, assemblies) — later milestones, planned when they start
- npm packages and a documentation site — "npm packages: no rush" (decision, 29–30 November 2026)
- OpenUSD export — "No OpenUSD export" (decision)
- xeokit code — design reference only, AGPL-3.0 (decision)
- Any change to what the editor or the viewer already show — milestone 1 moves the drawing, it does not redesign it. Additions the issues ask for (#175's wire colours and shapes, #177's nodes) are in scope (reading approved with the roadmap, 2026-11-30)
- Turning meshes back into model geometry — AGENTS.md, "Exact geometry first"

## Context

- Brownfield. The codebase map is in `.planning/codebase/` (STACK, INTEGRATIONS, ARCHITECTURE, STRUCTURE; 2026-11-30).
- Research behind the plan: `docs/research/viewers.md` (engine §4, scene §4, drawing §4 and §9, materials §5) and
  `docs/research/foundations.md` (wires §1 and §4.1, seeds §3.10).
- `docs/architecture.md` says eval functions can run off the main thread through `src/exe/Dispatcher.ts`, but the code runs
  them on the calling thread (`Dispatcher.THREADS = 1`). #193 replaces the dispatcher.
- #66's numbers: six windows cut one by one take ≈7 s; a construction with small Booleans takes 1.75 s.
- 507 is a separate repository (smor/507). "507 builds its parts through the engine" is checked there, through a `request`
  issue and its acceptance probe (AGENTS.md, "Waiting on another project").

## Constraints

- **Process**: Each phase has its own short branch (`claude/…`) and its own PR to main that closes its issue. — the owner's decision, 2026-11-30
- **Process**: The planning notes land on main too, by PR on short branches, each in its own worktree; a milestone branch
  only when work cannot land in safe pieces. — the owner's decision, 2026-12-13 (#355, issuecomment-7675190510). It
  replaces the milestone branch `milestone/one-engine-one-view` for `.planning/` notes (2026-11-30), now retired and kept
  as the tag `archive/milestone-one-engine-one-view`
- **Process**: `docs/roadmap.md` is not edited by this milestone's phases; a plan change is its own PR. — the owner's decision, 2026-11-30
- **Process**: No generated CLAUDE.md. — the owner's decision, 2026-11-30
- **Parallelism**: The platform phases (#193 to #195) and the wire phases (#175, #177) run in parallel. — roadmap decision "Milestone 1: the platform and the wires in parallel"
- **Gate**: `npm run check` passes before every push; counts are reported. Gates only tighten (AGENTS.md ratchets).
- **Geometry**: New behaviour has a numerical geometric test; solids are checked for manifoldness; no welding or snapping.
- **Layers**: three.js only inside the adapter; the scene has no framework; `npm run layers` holds.
- **Determinism**: No `Math.random` in `src/`; the same document gives the same bytes.
- **Dependencies**: three.js (MIT) behind one adapter; a new runtime dependency needs a reason in its PR.
- **Labels**: #193 and #175 carry `ready-for-agent` (2026-11-30); the other five do not yet. A phase starts building once the owner labels it or
  says so in words.

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| One phase per milestone-1 issue, one PR each | Owner, 2026-11-30: small PRs that close their issue | — Pending |
| Milestone branch holds only `.planning/` | Owner, 2026-11-30 | Replaced 2026-12-13 (#355): the notes land on main by PR |
| Platform and wires in parallel | `docs/roadmap.md`, Decisions | — Pending |
| WebGPU through three.js WebGPURenderer, WebGL 2 fallback, shaders in TSL | `docs/roadmap.md`, Decisions | — Pending |
| No project-level research; no per-phase research; plan check on; verifier off | Owner's config answers, 2026-11-30; research is in `docs/research/` | — Pending |

## Evolution

This document evolves at phase transitions and milestone boundaries.

**After each phase transition** (via `/gsd-transition`):
1. Requirements invalidated? → Move to Out of Scope with reason
2. Requirements validated? → Move to Validated with phase reference
3. New requirements emerged? → Add to Active
4. Decisions to log? → Add to Key Decisions
5. "What This Is" still accurate? → Update if drifted

**After each milestone** (via `/gsd-complete-milestone`):
1. Full review of all sections
2. Core Value check — still the right priority?
3. Audit Out of Scope — reasons still valid?
4. Update Context with current state

---
*Last updated: 2026-11-30 after initialization*
