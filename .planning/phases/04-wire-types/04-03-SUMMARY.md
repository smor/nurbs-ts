---
phase: 04-wire-types
plan: 03
subsystem: model
tags: [wires, graph, schema, curve, nurbs, conversions]
requires: [04-01, 04-02]
provides:
  - value nodes integer, boolean, text, colour, domain, point, vector, plane, curve, surface (JSON forms in the schema)
  - curve/line, curve/arc, curve/circle, mesh/from-solid
  - Wires.literalSchema, Wires.check, Wires.invalid, Wires.failed and the literal size bounds
  - typed ports, lossless conversions applied by the compiler, the integer check in Graph.evaluate
affects: [04-04, 04-05, 04-06, 04-07, 04-08, 04-09, 04-10]
tech-stack:
  added: []
  patterns: ["a typed value is kept as a compiled definition and consumed by name, never spread", "numbers fold, expressions stay in parentheses (PD-7)"]
key-files:
  created:
    - test/fixtures/wires/types.graph.json
    - test/fixtures/wires/curve-kinds.graph.json
    - test/fixtures/wires/curve-kinds-inline.graph.json
  modified:
    - src/model/Wires.ts
    - src/model/Graph.ts
    - src/index.ts
    - schema/graph.v2.schema.json
    - test/testWires.cjs
    - editor/main.tsx
key-decisions:
  - "Followed D-01, D-03, D-04, D-05, D-09, D-11 (option A points 2, 3, 5, 6) and D-16 as the plan records them; no new decision of the owner was needed"
  - "An integer node is a model parameter named by its id (Graph.isParam); the other value nodes and every curve and mesh node compile to a value the compiler keeps, with no parameter and no feature"
requirements-completed: [WIRE-01, WIRE-02, WIRE-04, WIRE-06]
duration: about 1 h 50 min
completed: 2026-12-01
status: complete
actuals:
  tokens: 24400
  tasks: 2
  commits: 2
plan_head_before: 6682bb4067007e64acbd8efc98eead316e03914d
plan_head_after: 76783b1
---

# Phase 4 Plan 03: Every value type on wires Summary

A node now produces each of the 13 wire types, each type has its JSON form in the schema and is checked the same way by the compiler, the three lossless conversions of table version 1 are applied by the compiler and nothing else converts, and a line, an arc, a circle or a NURBS curve of any degree feeds a pipe or a sweep equal to its inline form.

## Commits (code worktree `/Users/mor/dev/nurbs-ts/.claude/worktrees/175-wire-types`, branch `claude/175-wire-types`, not pushed)

- `15c9fc1` Every value type on wires: integers to surfaces, their JSON forms and conversions (#175). Task 1.
- `76783b1` Lines, arcs, circles and NURBS curves on wires, and Solid to mesh (#175). Task 2, the plan's last commit. Carries `Tested-Affected: pass, npm run check (933 passing, 0 pending) vs origin/main 8dda6a0b20fdbb4714afc4b0119ce21b70171f4b` and `Tested-Tree: 34daa53b6dfde26e7201d67faa74ccaf30b816f0`, equal to `git rev-parse HEAD^{tree}` (`git branch -r --contains HEAD` was empty before the amend). The plan's verification line prints that tree id.

## What was built

Task 1:
- `src/model/Wires.ts`: `literalSchema( type )`, `check( type, value )`, `invalid( node, port, type, reason )` (a wrong literal), `failed( where, want, have, reason )` (the UI spec's value-level template), and the named bounds `MAX_DEGREE` 11, `MAX_CURVE_POINTS` 10 000, `MAX_SURFACE_SIDE` 100 (T-04-04). `check` reads only the keys of each form by name, so a `"__proto__"` key is refused as an unknown key (T-04-03).
- `src/model/Graph.ts`: `GraphPort` kinds integer, boolean, colour, domain, point, vector, plane, surface, mesh and the curve kind's optional `value`; `GraphPlane`, `GraphCurveData`, `GraphSurfaceData`; categories value, point, surface, mesh. The compiler has `source` (the one place a wire is checked and refused), `typed`, `valueOf`, `integer`, `textOf`, `frameOf`, `curveOf`, `meshOf`, `nurbsAt`, `curveAt`. `Graph.portType` maps every wire-type kind except text (D-16). `Graph.schema` writes a typed port with a default as `anyOf` [wire, JSON form] with its default, and one without as the wire alone. `Graph.evaluate` checks every integer node against `Number.isSafeInteger` after the model returns the parameters, and a node that gives a value and builds no feature reports `"parameter"`.
- Registry, in this order after the released entries: integer, boolean, text, colour, domain (category value), point, vector, plane (point), curve (curve), surface (surface).
- `editor/main.tsx`: palette categories Values, Points, Surfaces, Meshes added; every typed kind goes to `WireInput`, which shows a port's own literal compactly and read only when it has no wire.
- `test/fixtures/wires/types.graph.json`.

Task 2:
- Registry: `curve/line`, `curve/arc`, `curve/circle`, `mesh/from-solid`. Compiled curve kinds line, arc, circle, nurbs; a mesh compiles to `{ kind: "from-solid", of, tolerance }` with no feature and no parameter.
- Sampling (PD-8): line from + t (to - from); arc and circle the angle a0 + t (a1 - a0) in degrees turned to radians as `rad` does; NURBS u = k[p] + t (k[m - p] - k[p]) with the basis functions of the span from `Eval.knotSpan` and `Eval.basisFunctionsGivenKnotSpanIndex`, the weighted sum divided by the sum of weights times basis. A plane's axes are made unit and square at compile time with numbers folded; a plane with no x axis, or a y along x, is refused with `Wires.failed` naming the consumer's node and port and the plane's node.
- Fixtures `curve-kinds.graph.json` (outputs tube, groove, ring, line_tube, poly_tube, nurbs_ring, cubic_tube) and `curve-kinds-inline.graph.json` (tube, groove, ring, same ids).
- No port or option added to pipe, sweep or sweep2; `Model.ts` and the model schema untouched.

## Measured results

- `test/testWires.cjs`: 44 passing at the end of Task 1 (23 from Plan 01 plus 21), 56 at the end of Task 2 (12 more). `-g "rational quadratic circle"` 1 passing, `-g "cubic NURBS"` 1 passing.
- Schema `$defs`: 114 before this plan, 124 after Task 1, 128 after Task 2 (`curve.line`, `curve.arc`, `curve.circle`, `mesh.from-solid` present). `npm run schema` run twice gives the same bytes (sha1 d29416ec...).
- Genus of the closed sweep's ring: 1 (Euler characteristic of the analysis mesh, V - F/2); `nurbs_ring` also 1.
- Largest difference from `Eval.rationalCurvePoint`: rational quadratic circle (64 samples) 1.78e-15; cubic (9 samples, three on knots) 3.55e-15. Largest deviation of `nurbs_ring`'s samples from radius 15: 1.78e-15.
- `ring` and `nurbs_ring` volumes: 1244.0702826 and 1244.0703691 mm^3, 6.95e-8 relative apart (the plan's probe: 7.0e-8).
- Wired arc, circle and inline twins: rail samples within 1e-12 (test bound), volumes within 1e-12 relative, face names equal, closed 2-manifold with manifold-3d status NoError, for tube, groove, ring; cubic_tube and nurbs_ring also NoError. `line_tube` samples are exactly `[0,0,0] [7.5,10,0] [15,20,0] [22.5,30,0] [30,40,0]`.

### The two mutations of Task 2 action (e), on the compiler only, restored after each

1. Dropped the division by the sum of weights times basis (`wj` for `wj / S`): the circle test fails (`expected 0.5127687403887027 to be below or equal 1e-12`, the first sample off); the cubic test passes (1 passing).
2. Took the knot span one lower whenever u equals an interior knot: the circle test fails (`expected NaN to be below or equal 1e-12`, the zero-length span at the double knots); the cubic test passes (1 passing).
After restoring: both tests pass; the compiler source equals the pre-mutation copy.

A guard mutation of Task 1 (the text kind mapped to the type text in `Graph.portType`) fails 2 tests (the text-wire spec and the registry spec). The other guard mutation of the acceptance list (give `primitive/box.width` the kind integer) was not run: the spec "keeps every released number port a number" and the stability test in `test/testFormats.cjs` read it.

## Gate results

- `npm run check` on the committed tree (clean `git status --porcelain`): typecheck, layers, lint (50 warnings, cap 50: no new warning), ratchets ("no gate loosened relative to origin/main"), build, mocha: 933 passing, 0 failing, 0 pending (900 of Plan 02 plus 33 here), 1 min 45 s wall.
- `npx tsc -p editor/tsconfig.json` and `npm run editor` pass (editor/dist/index.html, 2381 KB).
- `node test/support/wireBaseline.cjs | cmp - test/fixtures/wire-baseline.json` exits 0 (checked at the end of Task 1 and on the final tree).
- `test/testFormats.cjs`, `testGraph.cjs`, `testGraphErrors.cjs`, `testEditorWires.cjs`, `testWireFixtures.cjs` pass unedited.
- `git diff --name-only --diff-filter=MDR origin/main...HEAD -- test` prints nothing (no existing test edited; only `test/testWires.cjs`, created by Plan 01, was extended, and three fixtures added). `package.json`, the lockfile, hooks, CI, tsconfig, eslint config, mocharc and `check-layers.mjs` untouched.
- Human check of the editor canvas (the new palette groups, a typed port's literal text): not done, left to the owner.

## Deviations from Plan

**1. [Conflict with an existing test] Palette order.** The plan writes `CATEGORIES` as math, value, point, curve, surface. Plan 02's test (`test/testEditorWires.cjs`, "lists curve/function under Curves right after Math") requires the substring `["math", "Math"], ["curve", "Curves"]`, and no existing test may be edited. The order is math, curve, value, point, surface, then the released groups, then look, mesh. The plan's own acceptance (`["mesh", "Meshes"]`) holds. If the owner wants Values and Points before Curves, Plan 02's test has to change in its own commit.

**2. [Plan wording vs schema reach] One wrong literal "refused by both the schema and Graph.compile".** A JSON Schema cannot state "knot count = points + degree + 1", so the curve with a wrong knot count is refused by `Graph.compile` only; the plan's behaviour line says "where the schema can see it", and the test records the exception. The other eight wrong literals (point of 2, colour "red", domain of 3, plane without y, surface without knotsV, boolean "yes", integer 2.5, vector of 4) are refused by both.

**3. [Observability] A point wired into a vector, "bit for bit".** No node consumes a vector in this plan, so a test cannot read the compiled vector; the conversion is covered by acceptance (`compile` passes) and by the whole table walk (every pair of value types, only point to vector and number to domain accepted). The number to domain conversion is observed through the arc's `angles` port (`@a` of 90 equals `[0, 90]` within 1e-12). A plan that adds a vector consumer should assert the coordinates.

**4. [Test shape] The text node's own value.** `"@a"` written in a text node's value is the text "@a" (the released text kind is inline only, D-16), so compile does not refuse it; the test asserts `Graph.accepts( value port, "text" )` is refused instead.

**5. [Test shape] "needs a curve".** No registry port is a required curve port; the test sets `freeform/pipe.inputs.path.optional = false` inside try/finally and restores it, then checks the message `Graph: "p.path" (path) needs a curve`. The generic `typed` path throws the same wording for a required typed port without a default.

**6. Resolved from Plan 01's deferred list.** `curve/function` (and every value-only node) now reports `"parameter"` in `GraphResult.nodes`, not `"unused"`.

## Known Stubs

None.

## Threat Flags

None. T-04-03: `Wires.check` reads only the keys of each form by name; a `"__proto__"` plane and a `"constructor"` curve are refused and `Object.prototype` is unchanged (tested). T-04-04: the bounds are named constants (degree 11, 10 000 points, 100 by 100) and tested at and past each bound. T-04-SC: `git diff --quiet origin/main...HEAD -- package.json package-lock.json` holds.

## Deferred Issues

- `docs/formats.md` (the new node types, JSON forms, text-wire limit linking #219, WIRE-04 limits) is Plan 10's.
- The editor shows a typed port's literal read only; editing controls are Plan 06's. Handle colours for the new types (only curve, number, solid have CSS) are later plans'.
- A required typed port is only reachable through the generic `typed` path when a later plan adds one (no consumer of surface, mesh or vector exists yet).

## Self-Check: PASSED

- Files found in `/Users/mor/dev/nurbs-ts/.claude/worktrees/175-wire-types`: src/model/Wires.ts, src/model/Graph.ts, schema/graph.v2.schema.json, test/testWires.cjs, test/fixtures/wires/types.graph.json, test/fixtures/wires/curve-kinds.graph.json, test/fixtures/wires/curve-kinds-inline.graph.json, editor/main.tsx.
- Commits `15c9fc1` and `76783b1` are ancestors of HEAD on `claude/175-wire-types`; nothing pushed. `git rev-list --count 6682bb4..HEAD` prints 2.
