---
phase: 04-wire-types
plan: 07
subsystem: model
tags: [wires, values, previews, names, worker, nurbs, wire-02, wire-03]
requires: [04-01, 04-02, 04-03, 04-04, 04-05, 04-06]
provides:
  - Graph.values( doc, { set, resolve, preview, tolerance } ): every value of a document with its type, kind, persistent name, value as numbers, and (for the nodes in view.preview) the data to draw it
  - WireValues (src/model/WireValues.ts): pointAt, exact, nurbs, functions, surface, plane, polyline, tessellate, mapped, triangles, tolerance
  - types GraphValue (an evaluated value), GraphValues, GraphValuesOptions, WirePreview; Plan 04's compile-time GraphValue is now GraphCompiledValue
  - the editor's worker sends `values` on every single-output result (ok or not) and on the shelf summary, and `failure` on a failed result
affects: [04-08, 04-09, 04-10]
tech-stack:
  added: []
  patterns: ["names are read from the compiled values, so the WIRE-03 test checks the path that names them", "a preview is display output only: polylines and triangles are never read back", "a document that does not compile whole still gives the values of the nodes that do (each value compiled from its own upstream closure)"]
key-files:
  created:
    - src/model/WireValues.ts
    - test/testWireValues.cjs
    - test/testEditorWorkerValues.cjs
  modified:
    - src/model/Graph.ts
    - src/index.ts
    - editor/worker.ts
    - editor/main.tsx
key-decisions:
  - "Followed D-10, D-11 and the owner's decision of 2026-11-30 (option A points 7 and 8) as the plan records them; no new decision of the owner was needed"
  - "The failure field of the worker's replies has Phase 1's name and shape (EngineFailure: stage, node?, type?, port?, output?), read from the GraphError"
requirements-completed: [WIRE-02, WIRE-03]
duration: about 1 h 45 min
completed: 2026-12-01
status: complete
actuals:
  tokens: 20000
  tasks: 2
  commits: 2
plan_head_before: 3bf18b470dfbd9e25bdc99a62da6f999511c89c1
plan_head_after: 053b90ec0bfb39943209951ee2d2d8b1780176c7
---

# Phase 4 Plan 07: Values with their names, and the data to draw them Summary

`Graph.values` evaluates every value a document gives (number and solid outputs left out) with the persistent name its compiled value carries and its value as numbers, draws the previewed curves, surfaces and meshes within a tolerance (0.1 mm by default), proves on built values that names survive an upstream edit by a test shown able to fail, and the editor's worker sends all of it with every evaluation, with the node and port of a failure.

## Commits (code worktree `/Users/mor/dev/nurbs-ts/.claude/worktrees/175-wire-types`, branch `claude/175-wire-types`, not pushed)

- `54e82e0` Values on wires, with the names they carry and the data to draw them (#175). Task 1.
- `053b90e` The editor's worker sends values and the failing node and port (#175). Task 2, the plan's last commit. Carries `Tested-Affected: pass, npm run check (1161 passing, 0 pending) vs origin/main 8dda6a0b20fdbb4714afc4b0119ce21b70171f4b` and `Tested-Tree: de348eb2f5eb57ada16317a5177f229818faa9d8`, equal to `git rev-parse HEAD^{tree}`; `git branch -r --contains HEAD` was empty (after `git fetch origin`) before the amend. The plan's verification line prints that tree id. Both commits carry the `Co-Authored-By: Claude Opus 5.5` and `Claude-Session` trailers.

## What was built

Task 1:
- `src/model/WireValues.ts`: `pointAt( curve, t, params )` (the numeric twin of the compiler's sampling: function with its variable bound to t, line, arc and circle by the same angle formula, NURBS by its basis after Piegl and Tiller), `exact( curve, params )` (the NURBS JSON `{ degree, knots, points, weights }`: a line degree 1; an arc or circle through `Make.arc` on its unit square axes, with the second axis turned over when it runs the other way round; a NURBS curve as written, never through homogeneous coordinates and back; `null` for a function), `nurbs` (the same as the kernel's `NurbsCurveData`, for #217), `functions` (a function's expressions with the parameters written in), `surface`, `plane` (Gram-Schmidt, unit and square, z = x cross y, refused with the reason when an axis has no length or y lies along x), `polyline( curve, params, tolerance )`, `tessellate( surface, params, tolerance )`, `mapped` (a mesh's maps applied numerically, triangles turned over by a mirror), `triangles`, `tolerance` (the 0.001 mm floor). Named constants: 8 starting segments, 20 levels, 65 536 vertices, 9 interior measuring points, 256 cells a side, the 0.001 mm floor, the 360-degree span of an exact arc, the parallel-axes sine.
- `Graph.values( doc, options )`, `GraphValue { node, port, type, kind?, name, value?, error?, preview? }`, `GraphValues { values, error?, failure? }`, `GraphValuesOptions`, `WirePreview`. The compiler's `compileAll` takes an internal flag that skips only the outputs check; the entries come from `Compiled.values` (the name is the compiled value's, never recomputed). Value JSON: point and vector `[x, y, z]`, plane `{ origin, x, y, z }`, domain `[from, to]` (a number wired in gives `[0, n]`), integer (checked whole with `Wires.failed`), boolean, text, colour as themselves, curve as its exact NURBS (a function as `{ variable, x, y, z }`), surface as its NURBS (weights 1 where none), mesh `{ triangles }`.
- Previews (only for the nodes in `options.preview`, default `doc.view.preview` when an array of strings): a curve's polyline (starts at 8 segments, 1 for a line, halves every segment whose distance from the curve, measured at the 9 interior tenths, exceeds the tolerance, level by level, at most 20 levels and 65 536 vertices; farthest first within the last level; reports the deviation it measured), a surface's grid (from 1 cell, doubled in both directions up to 256 until every cell centre is within the tolerance of the cell's two triangles; boundary = the grid's border as 4 polylines), a mesh's triangles (the solid built through the model, meshed from its exact shell within the node's own tolerance, the maps of the transforms applied). Points, vectors and planes have no preview.
- `src/index.ts`: `WireValues`, and `GraphCompiledValue`, `GraphValue`, `GraphValues`, `GraphValuesOptions`, `WirePreview`, `WireCurve`, `WireSurface`, `WireParams`, `WireNurbs`, `WireNurbsSurface`, `WireFrame` on their own lines.
- `test/testWireValues.cjs`: 37 tests.

Task 2:
- `editor/worker.ts`: `valuesOf` (never throws), `buffersOf` (each preview's typed arrays' buffers), `failureOf` (stage, node, type, port, output, absent ones left out). A result carries `values` ok or not, `failure` when it failed and the error is a GraphError; the transfer list holds the preview buffers; the shelf summary carries `valuesOf( doc, { preview : [] } ).values`. `ms` is still the time the evaluation took (taken before the values). Header comment says what `values` and `failure` are and that #193's engine carries them.
- `editor/main.tsx`: `Result.values? : Array<GraphValue>`.
- `test/testEditorWorkerValues.cjs`: 6 tests (the worker bundled with esbuild, run against a stand-in `self`).

## Measured results

- `test/testWireValues.cjs`: 37 passing. `test/testEditorWorkerValues.cjs`: 6 passing. With `test/testWires.cjs` and `test/testWireFixtures.cjs`: 152 passing before Task 2. The editor's four own spec files: 23 passing, unedited, and 29 with the new spec.
- Polylines (vertices, deviation the polyline reports), default tolerance 0.1 / tolerance 0.01: arc [30, 300] 33 (5.4e-2) / 129 (3.4e-3); circle 33 (7.2e-2) / 129 (4.5e-3); line 2 (0) / 2 (0); cubic NURBS 32 (9.7e-2) / 90 (1.0e-2, 9.99e-3); function helix 33 (9.6e-2) / 129 (6.0e-3); rational quadratic circle 33 (8.0e-2) / 129 (5.0e-3). A wild function (5000 sin 300 t, 5000 cos 311 t) at tolerance 1e-9, raised to 0.001: 65 536 vertices, deviation 1.85e-2 reported (the cap says so), 1.6 s.
- The independent check, in the test (exact curve sampled 4001 times, distance to the polyline), is below tolerance + float slack + 1e-4 tolerance for each case; every vertex is within 1e-9 + half a float32 ulp of the exact curve (see deviation 3).
- Surface (a quadratic bump, 24 mm high over 20 by 20): 512 triangles (16 by 16 cells) at 0.1, deviation 8.2e-2; 8192 triangles (64 by 64) at 0.01, deviation 5.7e-3; every cell centre checked against the nearest triangle of the output with the surface evaluated by the kernel in the test; four boundary polylines, each closing at the corners.
- Mesh of the 10 by 20 by 30 box: 12 triangles, closed 2-manifold (boundary edges 0), volume 6000 within 1e-9 relative, manifold-3d `NoError`; moved by (5, 0, 0): every x is the unmoved x plus 5 exactly, y and z equal, same triangles; a mirror by -1 keeps volume 6000 (triangles turned over).
- Exact arc [30, 300] (radius 20): 50 parameters on the circle within 1e-12 and in the plane within 1e-12; the arc that runs the other way round gives the same points.
- Plane (x = (3, 4, 0), y = (1, 1, 5)): axes of length 1 and dot product below 1e-12, z = x cross y within 1e-12.
- `Graph.values( types.graph.json )`: 12 values; median 0.05 ms (min 0.03, max 0.65 over 20 fresh Graphs; the first call 3 ms). geometry.graph.json with six previews: 48 ms.
- Determinism: the same bytes (typed arrays as arrays, more than 1000 characters) twice from one Graph and from a second Graph.

### The names test and its one-time mutation (WIRE-03)

- `-g names` before the mutation: 2 passing (the across-edit test and its self-check), 0 failing.
- One-time mutation of `Graph.values` (inside `valuesOf`, after the value is evaluated: `entry.name = entry.name + "@" + <the value's first number>`), then reverted (diff against the saved copy equal, build and tests green):

```
1) names carried by built values (WIRE-03)
     keeps the names of the values built from an upstream parameter across three builds, while each value itself changes:
   AssertionError: pl
   + expected - actual
   -pl@15.5
   +pl@4
   at test/testWireValues.cjs:478:26
```

  The self-check test ("names a value derived from the built value differ across the same edit") passed on the mutated build, as it must (it does not depend on what Graph.values appends).
- Each of the ten values downstream of `r` (pl, tip, a, l, m, ro, sc, pc, m2, cc) has JSON that differs between every two of the three builds (no set, r = 31, r = 5) and the same name in all three; `m` is `m/a` and `m2` is `m2/m/a`; names are non-empty and unique over all values and equal `Graph.resolvedType`'s; the digest-derived names (first 8 hex characters of SHA-256 of each value's JSON appended) differ in every pair.

### Code mutations, each restored (the file equals the saved copy, build re-run)

- WireValues.ts: the polyline split threshold doubled: 4 polyline tests fail; the descending-arc flip removed: the other-way-round arc fails; a mesh's maps skipped: the moved-mesh test fails; the plane's z reversed: the plane test fails; `Math.random` jitter in a split (the guard mutation of the acceptance list): the determinism test fails; a surface checked at cell corners instead of centres: the surface test fails; NURBS weights ignored in `pointAt` (first run: nothing failed, there was no rational curve in the tests; a rational circle was added): the two rational polyline tests fail.
- worker.ts: `failure` dropped: the refused-document test fails; preview buffers not transferred: the curve test fails; previews kept on the shelf summary: the shelf test fails; `values` left off the ok result: 3 tests fail.

## Gate results

- `npm run check` on the committed tree (`git status --porcelain` empty before and after): typecheck, layers ("Layering: every import in src/ follows docs/packages.md.", `scripts/check-layers.mjs` unchanged), lint (50 warnings, cap 50: no new warning), ratchets ("no gate loosened relative to origin/main"), build, mocha: 1161 passing, 0 failing, 0 pending (1118 of Plan 06 plus 43 here), 1 min 47 s.
- `npx tsc -p editor/tsconfig.json` and `npm run editor` pass (editor/dist/index.html, 2450 KB).
- `node test/support/wireBaseline.cjs | cmp - test/fixtures/wire-baseline.json` exits 0.
- `git diff --name-only --diff-filter=MDR origin/main...HEAD -- test` prints nothing (only test files created by this phase were added); `git diff --quiet origin/main...HEAD -- package.json package-lock.json .githooks .github tsconfig.json eslint.config.js .mocharc.cjs scripts/check-layers.mjs` exits 0; `git grep -n Math.random -- src/model/WireValues.ts src/model/Wires.ts` prints nothing.
- Acceptance greps: `export class WireValues` 1, `public values(` 1, `grep -c values editor/worker.ts` 13, `grep -c GraphValue editor/main.tsx` 2.
- The plan's verification line (`Tested-Tree` equals the HEAD tree, four trailer keys) prints `de348eb2f5eb57ada16317a5177f229818faa9d8`.

## Deviations from Plan

**1. [Plan wording] The two plans' lines on a document that does not compile conflict; the later one wins.** Task 1's action says a GraphError of the whole compile becomes `error` and `failure` "with an empty list", while Task 2's test (and the truth "a node that cannot be evaluated gets its own error while the other values are still given") needs `refused.graph.json` to answer with `failure` and "values for the point". `Graph.values` now, when the whole document does not compile, reports `error` and `failure` and then compiles each value node from its own upstream closure (the node, every node it names by "@id", by a name in an expression, or by `id_port`, and no outputs): those that compile are given, those that do not carry their own `error` (typed and named from `Graph.resolvedType`, which is the document-only prediction; a node whose type cannot be told is left out). A document with a key the format does not have (a document-stage failure) still gives its good values.

**2. [Naming] `GraphValue` was Plan 04's compile-time type.** The plan names the evaluated value `GraphValue` too. Plan 04's type (`Graph.compileValues` entries, with the compiled definition) is now `GraphCompiledValue`, exported on its own line; nothing outside src used the name (tests are plain JavaScript and read fields only). `compileValues` also lists integer nodes now (so `values` can name them; `Graph.gives` is the one predicate); the existing tests of `compileValues` never read an integer node and pass unedited.

**3. [Precision] "Every polyline vertex lies on the exact curve within 1e-9" cannot hold for a Float32Array.** A float32 coordinate of about 20 is off by up to 1e-6. The vertices are 32-bit floats as the plan says (the drawing buffers), so the test holds each vertex to 1e-9 plus half a float32 ulp of the largest coordinate in three dimensions (sqrt(3) m 2^-24), and the deviation is measured in 64-bit numbers before packing, as the plan says. The deviation test is independent of the code: the exact curve sampled at 4001 points, distance to the polyline, at most tolerance + that slack + 1e-4 of the tolerance (the polyline measures at nine points per segment, the test at many).

**4. [Mechanism] A mesh's solid is built through the model, not through `this.evaluate( doc, { output : "@" + feature } )`.** The `@` reference form allows only plain node ids, so a solid inside a component instance (`inst/body`) could not be asked for that way. `valuesOf` builds a model document from the compiled features with the feature as its output and calls `this.model.evaluate` (same content-hash cache as `evaluate`), then `exportMesh( r, { chordal } )` with the mesh node's own tolerance (at least 0.001) and `WireValues.mapped` for the transforms' rows.

**5. [Algorithm] The polyline refines level by level, not depth first.** The first version (depth first) spent all 65 536 vertices on the first segments and left the rest at a deviation of 1.28e4 mm; breadth first with the farthest segments first in the last level reports 1.6e-2 to 1.9e-2 mm at the cap.

**6. [Limit] An arc whose angles run more than 360 degrees apart has no exact NURBS.** `Make.arc` supports at most a full turn; such an arc has its own `error` ("more than a full turn ... use a circle, or arcs of at most 360 degrees") and keeps its polyline. An arc that runs the other way round (a1 below a0) is given exactly (second axis turned over; `Make.ellipseArc` would have made a full circle of it); an arc of no extent is a degree 1 curve of two equal points. To write in docs/formats.md (Plan 10).

**7. [Interpretation] Weights are always written.** The exact form of a line, an arc, a circle and a NURBS curve without weights has `weights` of 1s (and a surface the grid of 1s), so a consumer reads one shape. A function curve's value is `{ variable, x, y, z }`, not a NURBS (the plan: "or its functions"), and a mesh's value is `{ triangles }`.

**8. [Process] `ms` stays the time the evaluation took.** The values are computed after `ms` is taken, so the released field keeps its meaning (the editor shows it). The failed result is also given `ms`, as before.

**9. [Process] Branch name.** The pre-commit assertion in the agent definition allows only `agent-*` branches inside a worktree; this run's rules direct commits to `claude/175-wire-types`, as for Plans 01 to 06. No protected branch was touched, nothing was pushed.

## Known Stubs

None.

## Threat Flags

None beyond the plan's register. T-04-09: the tolerance is raised to 0.001 mm; polylines stop at 20 levels and 65 536 vertices, grids at 256 cells a side (named constants); the deviation actually measured is reported, so a capped preview says so (a test asks for 1e-9 on a 5000 mm wild curve: 65 536 vertices, deviation 1.9e-2 reported, 1.6 s). T-04-10: values are the document's own data; nothing is read from a file or the environment. T-04-SC: `git diff --quiet origin/main...HEAD -- package.json package-lock.json` holds.

## Deferred Issues

- Expression evaluation in a function curve's preview parses its three expressions at every sample (`Expr.evaluate` has no compiled form): 65 536 vertices cost about 1.6 s. Not a problem at 0.1 mm for the curves tried (under 1 ms), worth a compiled evaluator if a document asks for 0.001 mm on long function curves.
- `docs/formats.md` (values, the exact form of a curve, the 360-degree limit, the preview bounds) is Plan 10's.
- `Graph.values` recompiles per value when the whole document does not compile (one compile per value node, only then); a very large broken document pays that on every edit until it is fixed.

## Self-Check: PASSED

- Files found in `/Users/mor/dev/nurbs-ts/.claude/worktrees/175-wire-types`: src/model/WireValues.ts, src/model/Graph.ts, src/index.ts, test/testWireValues.cjs, test/testEditorWorkerValues.cjs, editor/worker.ts, editor/main.tsx.
- Commits `54e82e0` and `053b90e` are ancestors of HEAD on `claude/175-wire-types`; nothing pushed. `git rev-list --count 3bf18b4..HEAD` prints 2.
