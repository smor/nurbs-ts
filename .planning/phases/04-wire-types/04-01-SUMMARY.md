---
phase: 04-wire-types
plan: 01
subsystem: model
tags: [wires, graph, curve, schema, baseline]
requires: []
provides:
  - Wires (13 wire types, conversion table version 1, verdict function, refusal message)
  - curve/function node and the path / path2 ports on pipes and sweeps
  - fixture baseline of 32 keys (wire-baseline.json) and its recorder
affects: [04-02, 04-03, 04-04, 04-05, 04-06, 04-07, 04-08, 04-09, 04-10]
tech-stack:
  added: []
  patterns: ["one table (Wires.accepts) read by the compiler and, from Plan 02, the editor", "a curve kept as its definition, sampled by each consumer"]
key-files:
  created:
    - src/model/Wires.ts
    - test/support/wireBaseline.cjs
    - test/fixtures/wire-baseline.json
    - test/fixtures/wires/curve-shared.graph.json
    - test/fixtures/wires/curve-inline.graph.json
    - test/testWires.cjs
  modified:
    - src/model/Graph.ts
    - src/index.ts
    - schema/graph.v2.schema.json
key-decisions:
  - "Followed the owner's decision of 2026-11-30 on #175 (option A, D-11 to D-14): https://github.com/smor/nurbs-ts/issues/175#issuecomment-7288882042"
  - "A converted verdict has no port to apply to yet, so the compiler refuses it with the no-conversion message until Plan 03 adds converting ports"
  - "A curve node compiles to no parameter and no feature; its consumers take its definition (kind, variable, x, y, z) and sample it at their own samples"
requirements-completed: [WIRE-01, WIRE-04, WIRE-05, WIRE-06]
duration: about 55 min
completed: 2026-12-01
status: complete
actuals:
  tokens: 14000
  tasks: 2
  commits: 2
plan_head_before: 8dda6a0b20fdbb4714afc4b0119ce21b70171f4b
plan_head_after: 52f15d6
---

# Phase 4 Plan 01: Curves on wires Summary

A curve built once by a `curve/function` node feeds a pipe, a sweep and (two of them) a two-rail sweep, each equal to its inline twin (volume, every analysis-mesh vertex and the compiled model document identical), refused where the types do not fit, from one table (`Wires`) the compiler reads and the editor will read.

## What was built

The owner's decision of 2026-11-30 on #175 (option A, D-11 to D-14, https://github.com/smor/nurbs-ts/issues/175#issuecomment-7288882042) was on the issue and `ready-for-agent` was set before any source change; no stop condition was met.

Commits on `claude/175-wire-types` (code worktree `/Users/mor/dev/nurbs-ts/.claude/worktrees/175-wire-types`, cut from origin/main, merge-base `8dda6a0b20fdbb4714afc4b0119ce21b70171f4b`):

- `4f39264` Record every fixture's compiled model, volume and face names before wire types (#175). Holds only `test/support/wireBaseline.cjs` and `test/fixtures/wire-baseline.json`; no change to src/, editor/ or schema/ before it.
- `52f15d6` Curves on wires: one curve feeds a pipe and a sweep, equal to the inline form (#175). Carries the gate record: `Tested-Affected: pass, npm run check (877 passing, 0 pending) vs origin/main 8dda6a0...` and `Tested-Tree: c6b1b019866971271392c5c1015192600895df5d`, equal to `git rev-parse HEAD^{tree}`. The plan's verification line prints that tree id.

Task 1: 19 fixture documents, 32 keys (every output of the documents with at most 5 outputs, the first output of the others); no key throws. `node test/support/wireBaseline.cjs | cmp - test/fixtures/wire-baseline.json` takes about 24 s (28.7 s user); Plan 02's baseline test should set its timeout from that (a budget of at least 120 s is comfortable).

Task 2:
- `src/model/Wires.ts`: `WireType` (13), `CurveKind`, `WireConversion`, `WireAccept`, `WireWhere`, `Wires.TYPES`, `Wires.CONVERSIONS` (version 1, four entries in the decided order, frozen), `Wires.accepts`, `Wires.article`, `Wires.refusal`.
- `src/model/Graph.ts`: `GraphWire` is an alias of `WireType`; `GraphPort` gains kind `curve` (`optional`, `replaces`); `Graph.portType`, `Graph.accepts`; the wire check goes through `Wires.accepts`; a curve is kept as its definition and sampled by `curveAt` with the same `WORD` substitution as `sampler` (the `sampler` was split into `definition` + `substitute`, same strings); `curve/function` (category `curve`); `path` on freeform/pipe and profile/sweep, `path` and `path2` on profile/sweep2, refused together with the ports they replace.
- `src/index.ts`: `Wires` in the named export block, the types on their own lines (no `verb` namespace change).
- `schema/graph.v2.schema.json`: regenerated with `npm run schema`; 71 insertions, 0 deletions; 114 `$defs` (113 plus `curve.function`).
- `test/testWires.cjs`: 23 tests; the fixtures `curve-shared.graph.json` and `curve-inline.graph.json`.

## Gate results

- `npm run check` on the committed tree (clean `git status --porcelain`): typecheck, layers, lint (50 warnings, cap 50: no new warning), ratchets ("no gate loosened relative to origin/main"), build, mocha: 877 passing, 0 pending, exit 0 (about 2 min).
- `node test/support/wireBaseline.cjs | cmp - test/fixtures/wire-baseline.json`: exit 0 on both commits and on the final tree.
- `npx mocha --no-config test/testWires.cjs test/testFormats.cjs test/testGraph.cjs`: 52 passing, 0 failing; `test/testWires.cjs` alone 23 passing.
- No existing test edited (`git diff --name-only --diff-filter=MDR origin/main...HEAD -- test` prints nothing); package.json, lockfile, hooks, CI, tsconfig, eslint config, mocharc, check-layers, Model.ts and model schema untouched.
- Released ports of the three nodes plus exactly `path` (and `path2`); the `rail` choice keeps options open/closed and default open.
- Wired and inline are bit-identical in the tests' cases (compiled features and parameters deep-equal; volume, vertices and face names equal within the 1e-12 bound, which the test checks as an inequality).

## Deviations from Plan

None in scope. Two notes:

1. The manifold-3d check compares manifold's volume with the mesh's own volume (divergence theorem over the triangles, to 1e-6 because manifold-3d keeps single-precision vertices) and the mesh with the exact report volume to 1e-3. The exact report volume itself differs from the analysis mesh by up to 4e-4 relative, so a tighter bound against the report would have tested the mesh tolerance, not the wiring.
2. `AGENTS.md` and the plan say docs are updated when behaviour changes: `docs/formats.md` (Stability, the sampled-rail limit naming #217, the WIRE-04 limits) is Plan 10's, as the plan says; nothing in docs/ was touched here.

## Known Stubs

None.

## Threat Flags

None. `curve/function` expressions go through the same name check as an inline function (only `t` or a number node), so a wired curve reaches nothing an inline one could not (T-04-02).

## Deferred Issues

- `Graph.evaluate` reports a curve node's state as `"unused"` (it builds no feature); the editor's treatment of value nodes is Plan 02/03's.
- A `"converted"` verdict is refused with the no-conversion message in the compiler until Plan 03 adds the first converting ports.

## Self-Check: PASSED

- Files found: src/model/Wires.ts, test/support/wireBaseline.cjs, test/fixtures/wire-baseline.json, test/fixtures/wires/curve-shared.graph.json, test/fixtures/wires/curve-inline.graph.json, test/testWires.cjs (all in `/Users/mor/dev/nurbs-ts/.claude/worktrees/175-wire-types`).
- Commits `4f39264` and `52f15d6` are ancestors of HEAD on `claude/175-wire-types`; nothing pushed.
