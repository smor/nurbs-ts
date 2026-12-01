---
phase: 04-wire-types
plan: 04
subsystem: model
tags: [wires, graph, transforms, geometry, names, extrude, curve, nurbs]
requires: [04-01, 04-02, 04-03]
provides:
  - transform/move, rotate, scale and place take a curve, a surface or a mesh at an optional input "geometry" and give it back at an output "geometry"; the released "of" and "solid" are unchanged (D-12)
  - the exact affine image of curves (every kind) and surfaces, and a mesh kept with the map's rows
  - persistent names carried by compiled values (WIRE-03): Graph.resolvedType, Graph.compileValues
  - profile/extrude.outer: a closed curve in place of the outline (D-13, D-20)
affects: [04-05, 04-06, 04-07, 04-08, 04-09, 04-10]
tech-stack:
  added: []
  patterns: ["a polymorphic node keeps its released ports and adds an optional generic one beside them", "a value holds its name from where it is made; the document-only function (resolvedType) predicts it and a test keeps the two equal", "an exact map applies to a definition (expressions, folded numbers), never to samples"]
key-files:
  created:
    - test/fixtures/wires/geometry.graph.json
  modified:
    - src/model/Wires.ts
    - src/model/Graph.ts
    - src/index.ts
    - schema/graph.v2.schema.json
    - test/testWires.cjs
    - editor/wires.ts
    - editor/main.tsx
key-decisions:
  - "Followed D-02, D-03, D-04, D-08, D-12, D-13, D-20 and option A point 7 (names) as the plan records them; no new decision of the owner was needed and no released port or recorded baseline had to change"
  - "A bare reference \"@m\" to a transform is its first output, \"solid\", as everywhere; a wire from its geometry output is written \"@m.geometry\" (the editor's connect already writes that)"
  - "profile/extrude.outer reports an undrawable curve with its own message (\"cannot draw ... as an outline\"), not Wires.failed's \"takes a curve; converting ... failed\", because test/testEditorWires.cjs (unedited, Plan 02) reads any \"takes a/an\" as a type refusal"
requirements-completed: [WIRE-03, WIRE-04, WIRE-06]
duration: about 1 h 15 min
completed: 2026-12-01
status: complete
actuals:
  tokens: 27800
  tasks: 3
  commits: 2
plan_head_before: 76783b1870d38543e96874db6397dea004cecbf3
plan_head_after: a749db1385a2d3979057ed04d2a84ff59e0aee7c
---

# Phase 4 Plan 04: Geometry on the transforms, persistent names, and extrusion of a curve Summary

A curve, a surface or a mesh can now be moved, rotated, scaled or placed through an optional `geometry` port that stands in for `of` and gives the same type back; a curve keeps its kind and is the exact image of the original (checked at 9 values of t within 1e-12 for an arc, a line, a curve literal, a function curve and a circle under each of the four transforms); every compiled value carries a persistent name ("m2/m1/c") that `Graph.resolvedType` predicts from the document alone; and `profile/extrude` takes a circle in any plane or a closed curve drawn in z = 0 through a new `outer` port, refusing every other curve with its reason.

## Commits (code worktree `/Users/mor/dev/nurbs-ts/.claude/worktrees/175-wire-types`, branch `claude/175-wire-types`, not pushed)

- `dff0274` Transforms take a curve, a surface or a mesh beside the solid, and give back what they were given (#175). Tasks 1 and 2.
- `a749db1` Extrude profile takes a closed curve: a circle in any plane, or a closed curve drawn in z = 0 (#175). Task 3, the plan's last commit. Carries `Tested-Affected: pass, npm run check (993 passing, 0 pending) vs origin/main 8dda6a0b20fdbb4714afc4b0119ce21b70171f4b` and `Tested-Tree: b12a63fbeedb38ae647307df0e9dbd7e120fec3b`, equal to `git rev-parse HEAD^{tree}`; `git branch -r --contains HEAD` was empty before the amend. The plan's verification line prints that tree id.

## What was built

Task 1 and Task 2 (one commit, see Deviations 1):
- `src/model/Wires.ts`: `WireKinds` (`{ geometry : ReadonlyArray<WireType> }`), `Wires.GEOMETRY` (curve, surface, solid, mesh), `Wires.kinds( list )` ("a curve, a surface or a mesh"), `Wires.accepts` of a type or a `WireKinds` (exact when listed, else refused with why `"kind"`), the "kind" refusal (names the kinds and, for a solid, "wire it into \"{id}.of\" instead") and `Wires.empty` (the empty-source refusal: `"m.solid" gives nothing: "m.of" is not wired; wire "m.of" or connect another solid output`; the unwired input may be upstream in a chain, so it is given as "node.port").
- `src/model/Graph.ts`: port kind `geometry` (`kinds`, `optional`, `replaces`), `GraphWire` gains `"geometry"`, `Graph.portType` gives `{ geometry : kinds }` for such a port, `Graph.accepts` asks the table. The four transforms keep `of` (kind solid, label "solid") and `solid`, and gain `geometry` after their released inputs and an output `geometry` after `solid`. With `of` given the released model transform feature is compiled by the unchanged code path; with `geometry` given nothing is built, the compiler maps the compiled definition (`mapOf`, `mapCurve`, `moved`). Exact image of a curve: a function curve's three expressions, a line's end points, an arc or circle's plane (origin by the full map, axes by the linear part made unit again, so a negative scale turns both axes over) and radius (by |factor|), a NURBS curve's control points; of a surface, its control points (weights and knots as they were); a mesh keeps its source with the rows of the map appended (`maps`). Numbers fold (PD-7).
- Names: every compiled curve holds `name`, every held value `{ type, kind?, name, data }`, a mesh `name` and `maps`; a value node's name is its id, a transform's `geometry` output is `"{id}/" + the name it was given`. `Graph.resolvedType( doc, id, port?, library? )` reads the document only (null when the input an output depends on is unwired); the compiler uses the same resolver for the type of a source whose declared type is "geometry". `Graph.compileValues( doc, options )` returns `{ node, port, type, kind?, name, value }` per value, where `value` is the compiled definition. Types `GraphValue` and `GraphResolved` exported from `src/index.ts` on their own lines.
- Schema: a geometry port is the wire form with description `geometry: a curve, a surface or a mesh, "@node"; a solid goes to "of"`; `of` keeps its schema; regenerated with `npm run schema`.
- `Graph.evaluate` reports a transform that gives geometry and builds no feature as `"parameter"`, like the other value nodes.
- Fixture `test/fixtures/wires/geometry.graph.json`.

Task 3:
- `profile/extrude.outer` (`curve`, optional, `replaces: ["profile"]`). Circle kind (curve/circle, or curve/arc with numeric angles exactly 360 apart, also after a transform) in any plane: features `{id}/outline` (the extrusion of the unit circle with the node's height, z, twist, scaleTop) and `{id}` (a transform with `scale: [r, r, 1]` and `frame` from the circle's plane). NURBS kind in z = 0 only (every z the number 0 exactly): degree 1 gives its own lines, degree 2 and 3 go through `Modify.decomposeCurveIntoBeziers`, a quadratic raised to a cubic exactly (c1 = p0 + 2/3 (p1 - p0), c2 = p2 + 2/3 (p1 - p2)); one extrude feature `{id}`. Refused with the reason, in this order for a NURBS: degree above 3, rational, points not all numbers, first and last differ, z not 0; and line, open arc (and an arc whose angles are not numbers 360 apart), function. Every reason ends with what can be drawn exactly.
- The node's help states the plane rule by kind (sentence below).

## Sentences for Plan 10 (docs/formats.md)

- profile/extrude help, word for word: "outer: a closed curve in place of the profile: a circle in any plane (the solid stands on its plane), or a closed polynomial NURBS curve of degree 1 to 3 drawn in z = 0 with numeric points (the solid stands at z)".
- Face names of a circle-based extrusion (node `ex`): the extrusion's own faces under `ex/outline`, prefixed once more by the transform feature `ex`: `ex/ex/outline.bottom`, `ex/ex/outline.top`, `ex/ex/outline.outer.0` (three faces; the circle is one segment). A NURBS outline keeps the released names (`ex.bottom`, `ex.top`, `ex.outer.0` ... `ex.outer.k` for segment k; the rectangle of degree 1 gives `outer.0` to `outer.3`).
- Per-kind sentence every transform's help now has (here for Move; the verb changes, and Scale adds "a circle's radius grows by the absolute value of the factor"): `A solid goes to "of" and comes out at "solid". A curve, a surface or a mesh goes to "geometry" (in place of "of") and comes out at "geometry" as the same kind: a curve is moved exactly and keeps its kind (an arc stays an arc, a function curve keeps its functions); a surface has its control points moved, so its image is exact; a mesh is kept as it is and moved when it is evaluated. A point, or a solid at "geometry", is refused`.
- Limits to write down: a reference "@m" to a transform is its solid output; write "@m.geometry" for the other. Revolve outlines and the sweeps' sections keep their JSON outline (D-13, #176). A NURBS outline is taken only in z = 0 (a NURBS planar elsewhere is refused with the way out); a rational curve, a function curve, a line and an open arc are not drawable; no holes through `outer` until lists exist (#176). A transformed mesh is evaluated by Plan 07 (the maps are kept).

## Measured results

- `test/testWires.cjs`: 56 passing before, 101 after Tasks 1 and 2 (45 more), 116 after Task 3 (15 more). `-g "circle-kind curve in any plane"` 1 passing; `-g "NURBS off z = 0"` 1 passing.
- Exact image: 20 cases (5 curve kinds x 4 transforms), 9 samples each, within 1e-12, with each map written in the test from its definition (rotate about y by 30 degrees, scale -1.5, place at (1, 2, 3) with u = (0, 1, 0), v = (0, 0, 1), move (5, -3, 2)); and a surface moved by (0, 0, 7) has every control point moved by exactly 7.
- Tilted circle (radius 8, height 12, plane origin (5, 0, 10), y tilted 30 degrees): closed 2-manifold, manifold-3d NoError; exact-shell volume 2412.713 against pi 64 12 = 2412.743 (1.2e-5 relative, bound 1e-4); every analysis-mesh vertex between 0 and 12 along the normal within 1e-9; same for the arc of angles [0, 360] and for the circle rotated about x by 20 degrees through `transform/rotate.geometry`; a circle scaled by -2 gives pi 256 12 within 1e-4. Changing the radius from 8 to 10 rebuilds the extrusion and leaves the box beside it `"cached"`.
- Rectangle 20 by 10, height 5: 1000 mm^3 within 1e-9 relative, faces outer.0 to outer.3; closed cubic literal: closed 2-manifold, top at z = height; quadratic raised exactly: 400 mm^3 within 1e-6.
- 20 chained moves of a parametric arc compile in under a second (T-04-05).

### Guard mutations of the acceptance list, each restored after the run

1. `transform/move.of` given the kind geometry: the registry check prints 3, expected 4.
2. A sentence added to docs/formats.md "Stability": the diff against origin/main's exits 1.
3. A line added to test/testFormats.cjs: `git diff --name-only --diff-filter=MDR origin/main -- test` lists it.
4. A curve port replacing `profile` added to `profile/revolve`: the sweep check prints 2, expected 3.

### Code mutations, on the compiler only, each restored after the run

- Rotate about y with the sine's signs swapped: 5 of 20 image tests fail (all the rotate cases).
- The z = 0 check removed from `outer`: the "NURBS off z = 0" test fails.
- The transform's name prefix dropped: 2 name tests fail.
- A circle's radius not scaled by |factor|: 2 image tests fail (scale of an arc and of a circle).

## Gate results

- `npm run check` on the committed tree (clean `git status --porcelain`): typecheck, layers, lint (50 warnings, cap 50: no new warning), ratchets ("no gate loosened relative to origin/main"), build, mocha: 993 passing, 0 failing, 0 pending (933 of Plan 03 plus 60 here), about 2 min.
- `npx tsc -p editor/tsconfig.json` and `npm run editor` pass (editor/dist/index.html, 2404 KB).
- `node test/support/wireBaseline.cjs | cmp - test/fixtures/wire-baseline.json` exits 0 on the final tree.
- `test/testFormats.cjs`, `testWireFixtures.cjs`, `testEditorWires.cjs`, `testGraph.cjs`, `testGraphErrors.cjs`, `testComponents.cjs`, `testExtrusion.cjs` pass unedited.
- The Stability section of docs/formats.md is byte-identical to origin/main's; `git diff --name-only --diff-filter=MDR origin/main...HEAD -- test` prints nothing (only test/testWires.cjs, created by Plan 01, was extended, and one fixture added); `package.json`, the lockfile, hooks, CI, tsconfig, eslint config, mocharc, `check-layers.mjs`, `Model.ts`, `Extrusion.ts` and the model schema are untouched.
- Human check of the editor canvas (a geometry port is drawn as a solid-style row for now): not done, left to the owner and Plan 05.

## Deviations from Plan

**1. [Structure] Tasks 1 and 2 are one commit.** The first transform already needs both halves of Task 2 (the compiler takes the type of a "geometry" source from the document, `Graph.resolvedType`'s resolver, and the compiled values carry their names), and Task 1's tests read `Graph.compileValues`. Splitting them would have left Task 1's commit without code its tests call. The tests of each task exist as the plan lists them; two commits (Tasks 1 and 2, Task 3) instead of three.

**2. [Rule 3 - blocking] Editor files outside the plan's list.** Widening `GraphWire` and `Graph.portType` made `editor/wires.ts` (`portWire`, `edgeClass`) and `editor/main.tsx` (the exhaustive port rendering, `isValidConnection`) stop compiling (`npx tsc -p editor/tsconfig.json` is in the plan's verification). Minimal fixes only: `portWire` returns null for a geometry port, `edgeClass` takes `"geometry"`, a geometry port is drawn like a solid port, and a drop from a geometry output asks `Graph.resolvedType` for its type. The editor's one geometry port, its colour and its behaviour are Plan 05's.

**3. [Conflict with an existing test] The extrude refusal is not `Wires.failed`.** The plan says to refuse with `Wires.failed`; its template starts `"id.port" takes a curve; converting ...`, and `test/testEditorWires.cjs` ("agrees for a curve wire into every curve, solid and number port") reads any message containing " takes a/an " as a refusal of the wire's type, which an exact curve wire into `outer` is not. The message is `Graph: "x.outer" cannot draw "c.curve" as an outline: {reason}; {what can be drawn}; change the curve at "c.curve" or connect another curve output`: node, port, reason and next step all named. No test was edited.

**4. [Observability] The volume of a transformed solid is read on its exact shell.** `ModelResult.report.volume` of a solid under a transform feature is its analysis mesh's (2389.85 for the circle, 0.95 percent under pi 8^2 12), while `Graph.massProperties` integrates the exact shell (2412.713, 1.2e-5 relative to pi 8^2 12). The tests of the plan's "within 1e-4" use `massProperties`. A plain extrusion's report volume is exact, as before. Worth a line in docs/formats.md ("Profiles").

**5. [Rule 2 - correctness] A function curve is refused through a transform that names a number node like its variable.** `substitute` replaces every word equal to the variable (`t`), so a map entry naming a number node `t` would be read as the variable; the compiler refuses it, naming the transform and the way out. (The same hiding already documented for the function's own expressions.)

**6. [Plan wording] `Graph.compileValues` also returns the compiled definition (`value`).** The plan lists `{ node, port, type, kind?, name }`; the exact image of a surface and the maps of a mesh are only observable through the definition, so each entry carries it.

**7. [Plan wording] A reference "@m" to a transform is its solid output.** The plan's own refusal ("a union wired from "@m" (the solid output)") makes the first output the default; a wire from the geometry output is `"@m.geometry"`. The fixture and tests write it so. A bare "@m" into a curve port from a transform with only `geometry` wired is refused with the empty-source message naming `"m.of"`.

**8. [Process] Branch name.** The pre-commit assertion in the agent definition allows only `agent-*` branches inside a worktree; this run's rules direct commits to `claude/175-wire-types`, as for Plans 01 to 03, so that is where they were made. No protected branch was touched, nothing was pushed.

## Known Stubs

None.

## Threat Flags

None. T-04-05: 20 chained moves compile in under a second (tested). T-04-06: only the circle kind and a closed polynomial NURBS of degree 1 to 3 with numeric points in z = 0 become an outline, checked before any kernel call. T-04-15: `of` and `geometry` together are refused naming `of` as the input that would be ignored (tested), as are `outer` and `profile`. T-04-SC: `git diff --quiet origin/main...HEAD -- package.json package-lock.json` holds.

## Deferred Issues

- `docs/formats.md` (the sentences above, the `@m.geometry` limit, the mesh-volume note) is Plan 10's.
- A transformed mesh is only kept with its map rows; evaluating it is Plan 07's.
- The editor draws a geometry port as a solid-style row and has no colour for the type "geometry"; Plan 05.
- A point is not movable (D-12: curve, surface, mesh); if the owner wants points through the same port, that is a new decision.

## Self-Check: PASSED

- Files found in `/Users/mor/dev/nurbs-ts/.claude/worktrees/175-wire-types`: src/model/Wires.ts, src/model/Graph.ts, src/index.ts, schema/graph.v2.schema.json, test/testWires.cjs, test/fixtures/wires/geometry.graph.json, editor/wires.ts, editor/main.tsx.
- Commits `dff0274` and `a749db1` are ancestors of HEAD on `claude/175-wire-types`; nothing pushed. `git rev-list --count 76783b1..HEAD` prints 2.
