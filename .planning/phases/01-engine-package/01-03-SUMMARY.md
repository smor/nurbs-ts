---
phase: 01-engine-package
plan: 03
subsystem: engine
tags: [engine, protocol, shelf, stl, manifold, failures, extras]
requires: ["01-02"]
provides:
  - "src/engine/Protocol.ts: ExportRequest, EngineRequest, PartReply, ShelfReply, FileReply, EngineFailure, PROTOCOL_FIELDS (frozen), failure on a failed result"
  - "src/engine/Engine.ts: EngineOptions { resolve }, validation and refusal before any work, extras echoed on every reply, the shelf (part, shelf, refine parts, done), STL export (file reply), failures with their node"
  - "src/engine/Client.ts: EngineClient.export (file or refused reply by id), EngineClient.listen (unclaimed replies)"
  - "Named exports of nurbs-ts: types EngineRequest, ExportRequest, PartReply, ShelfReply, FileReply, EngineFailure, EngineOptions; constant PROTOCOL_FIELDS"
  - "test/support/engineHash.cjs: collect takes each STL digest from the engine's export; collectShelf( lib, resolve? )"
  - "test/testEngine.cjs: 31 tests (27 new)"
affects: [01-04, 01-05, 01-09]
tech-stack:
  added: []
  patterns: ["extras copied with Object.entries / Object.fromEntries and spread, never assigned", "a refusal carries the view, seq or id that are valid, so the client can route it", "exports reply by id and never touch the evaluation's latest"]
key-files:
  created: []
  modified: [src/engine/Protocol.ts, src/engine/Engine.ts, src/engine/Client.ts, src/index.ts, test/testEngine.cjs, test/support/engineHash.cjs]
key-decisions:
  - "The shelf keeps the editor's order, analysis mesh before view mesh, per output and over the shelf (every part's analysis, the summary, then every part's view); the baseline's keys prove it for the single-output path (#220; the owner's decision on #193, 2026-12-01)"
  - "A refine part also carries `deviation` (a new field, PD-2 allows it); the editor's worker did not send it on the shelf"
requirements-completed: [ENG-02, ENG-03, ENG-04]
status: complete
commits: 2
plan_head_before: c4893379c862f5d4940554d9b0b8ca3a44b55718
plan_head_after: 52b210eef287e9ceb315e4af9814ef8b9b2adddc
actuals:
  tokens: 11200
  tasks: 2
  commits: 2
---

# Phase 1 Plan 03: The shelf, STL files, failures, extras and refusals Summary

The engine now answers a shelf request (one part per built output, the summary, one refine part per view mesh, done), exports a binary STL per request whose bytes match the editor's baseline and whose print mesh is a checked closed 2-manifold on one output of every shelf fixture, reports failures with their node, echoes unknown request fields on every reply, and refuses malformed requests and reserved names.

## Commits (code worktree /Users/mor/dev/nurbs-ts/.claude/worktrees/193-engine-package, branch claude/193-engine-package, not pushed, tracks nothing)

- `483aa5c` Stream the shelf and export STL files from the engine, checked for manifoldness (#193): `src/engine/{Protocol,Engine,Client}.ts`, `test/support/engineHash.cjs`, `test/testEngine.cjs`. Pre-commit hook passed on its own (typecheck, layers, lint 50 warnings, cap 50). Carries Co-Authored-By and Claude-Session.
- `52b210e` Report failures with their node, echo unknown fields, refuse malformed requests (#193): `src/engine/{Protocol,Engine}.ts`, `src/index.ts`, `test/testEngine.cjs`. Carries `Tested-Affected: pass, npm run check (885 passing, 0 pending) vs origin/main 8dda6a0` and `Tested-Tree: 2975e778cfbdea51d8293f21efcd9ea4e7fe0eea` (equals `git rev-parse HEAD^{tree}`; the unpushed check printed its line before the amend). The sha `52b210e` is the one after the Tested amend.

The task split: task 1's tree was built by first writing the full implementation, then stepping back Engine.ts, Protocol.ts, index.ts and the task-2 tests to the task-1 state (typecheck, layers, lint and the 17 task-1 tests pass on `483aa5c` alone), then restoring the full files for `52b210e`.

## Results

- `npm run check` on the clean committed tree (git status empty, on the commit before the Tested amend; the amend changes the message only): exit 0, **885 passing**, 0 pending (858 before this plan plus 27 new tests); layering passes; lint 50 warnings (cap 50, unchanged).
- test/testEngine.cjs: 31 tests (4 from Plan 02, 27 new), alone 1m39s wall (about 111 s of CPU); the shelf test 23 s, the baseline test 41 s, the STL digest test 8.5 s, the whole manifold group about 20 s.
- `node test/support/engineHash.cjs | cmp - test/fixtures/engine-meshes.json`: exit 0 with every STL digest (29) taken from the engine's export; the JSON is unchanged since 77ec546 (`git diff --quiet 77ec546..HEAD -- test/fixtures/engine-meshes.json` exits 0).
- Editor tests (Controls, History, Meshes, Storage): 23 passing; `git diff --name-only --diff-filter=MDR origin/main...HEAD -- test` prints nothing; package.json, package-lock.json, .githooks, .github, tsconfig.json, eslint.config.js, .mocharc.cjs untouched; no `three`, `react` or `@xyflow` import in src; no `as any`, eslint-disable, @ts-ignore, `.only` or `.skip` in src/engine, src/index.ts, the two test files.
- src/index.ts exports EngineRequest, ExportRequest, PartReply, ShelfReply, FileReply, EngineFailure, EngineOptions (types) and PROTOCOL_FIELDS (constant, next to ENGINE_PROTOCOL).

## Manifold numbers as the tests read them (print mesh = `graph.exportMesh( r, "print" ).mesh`; closedManifold true, 0 boundary edges, 0 bad edges, manifold-3d status NoError, genus = the result's report genus, volume = the STL's signed volume to 1e-5 relative)

| Fixture | Output | Triangles | Vertices (float32-distinct) | Genus | manifold-3d |
|---|---|---|---|---|---|
| 507/A-pin-overhanging-window | flywheel | 1616 | 824 (824) | 6 | NoError, genus 6 |
| 507/B-rounded-rectangle-prism | slotted | 154 | 77 (77) | 1 | NoError, genus 1 |
| 507/C-operand-order | tube-flange | 672 | 338 (338) | 0 | NoError, genus 0 |
| 507/D-six-windows | one-by-one-2 | 896 | 465 (465) | 2 | NoError, genus 2 |
| formats/crank | flywheel | 786 | 393 (393) | 1 | NoError, genus 1 |
| formats/crank-pair (resolver) | rod-2 | 262 | 129 (129) | 2 | NoError, genus 2 |

These equal the planning probe. On formats/crank flywheel the STL's 786 facets are the print mesh's triangles in order, every corner bit-equal to the float32 of its vertex, and the 393 vertices keep 393 distinct float32 positions (a reader joining corners by position gets the topology back). Nothing is welded, snapped or merged anywhere.

## 507/D's known limit, pinned (the owner's choice, 2026-11-30)

As seen (a script reading the same print meshes through the engine's path, and the pinned test): the print meshes of `one-by-one-4` (1022 triangles, 535 vertices) and `one-by-one-6` (1172 triangles, 617 vertices) are refused by manifold-3d (`new Manifold( new Mesh( ... ) )` throws "Not manifold"), with `checkClosedManifold()` giving closedManifold false, **boundaryEdges 4, badEdges 0** for both (the result's report genus says 4 and 6). This is the limit docs/booleans.md writes down (line 384 at origin/main 8dda6a0: "its export mesh has four open edges"). The test "507/D one-by-one-4 still has open edges (docs/booleans.md, #66)" exports `one-by-one-4` through the engine and asserts a file reply with ok true, `triangles` equal to the print mesh's, `boundaryEdges > 0`, and manifold-3d not accepting it; its comment cites docs/booleans.md line 384 and #66 (Phase 7). When the fix lands the test fails and has to be turned into a row of the manifold table. `one-by-one-6` is named, not tested.

## Mutation runs (each restored; the build and the tests were green again after)

- Extras copied with `Object.assign( {}, extras, reply )` instead of spread: "unknown field: a __proto__ key ..." fails (1 failing, the other 3 extras tests pass).
- STL header name changed (`name ?? id + "x"`): the STL file test, the digest test and "an export beside an evaluation" fail (3 failing).
- Reserved-name check disabled: "refuse: an extra that has a protocol field's name ..." fails (1 failing).
- `failureOf` returning no failure: the 3 failure tests that check `failure` fail.
- The analysis-before-view order is proven by Plan 02's baseline test (the three keys of #220); the shelf's order (every analysis, summary, every view) is the kind sequence the shelf test compares.
- #175 is not on the branch (`git cat-file -e HEAD:test/testWireValues.cjs` exit 128), so no `values` on the shelf summary, no "wire values" test, no `"values"` in PROTOCOL_FIELDS and no mutation run for it.

## Deviations from Plan

None in behaviour. Notes:

- The shelf's refine part also carries `deviation` (as the plan's PartReply type says "deviation? on a refine"); the worker's shelf did not send it. A new field only (PD-2).
- The shelf test excludes crank-pair (its components need a resolver); crank-pair's shelf behaviour without a resolver (every output fails) is not tested as a shelf; its single-output failure and its success with a resolver are (failure group).
- test/testEngine.cjs, a file of this phase, had Plan 02's third test changed (title and the shelf refusal removed: the shelf is no longer refused; the refusal cases moved to the refused-requests group). Plan 02's tests otherwise unchanged.
- The "beside an evaluation" test uses `Engine.handle` directly (not a client), so the export really lands between the evaluate's result and its refine; through the in-process loopback the two messages would not interleave.

## Known Stubs

None.

## Threat Flags

None (T-01-01 validation and T-01-02 prototype-pollution mitigations are in place and tested; no new network or file surface).

## Deferred Issues

- #220: `Meshes.analysis( r )` returns different bytes after the view mesh was built on the same `r` (open, out of scope; the engine keeps the editor's order).
- Phase 7 (#66) owns the open edges of 507/D `one-by-one-4` and `one-by-one-6`.

## Self-Check: PASSED

Modified files exist; commits 483aa5c and 52b210e are ancestors of HEAD on claude/193-engine-package (`git rev-list --count c489337..HEAD` is 2); `git status --porcelain` empty.
