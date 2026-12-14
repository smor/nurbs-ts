---
phase: 02-scene
plan: 04
subsystem: engine
tags: [engine, protocol, gltf, scene, transfer, worker-threads, check-page]
requires: [02-03]
provides:
  - "`scene` (a one-part glTF scene, `{ gltf, buffers }`) on the engine's ok `result`, `refine` and every shelf `part` reply, in a buffer of its own that is handed over with the reply"
  - "`Parts.lines( r )` and `Parts.of( id, r, mesh, lines? )`; `PartLines`"
  - "`scene` in PROTOCOL_FIELDS; ENGINE_PROTOCOL stays 1"
  - "scripts/check-page/data.mjs `engineParts`; `sceneRows` and `sceneFileOf` take the engine's scenes (rows say `source` engine, or Parts.of)"
  - "test/testEngineScene.cjs"
affects: [02-05]
tech-stack:
  added: []
  patterns: ["a scene per reply with its own ArrayBuffer, so a transfer never detaches another reply's data", "lines computed once per result and copied into each reply's scene"]
key-files:
  created:
    - test/testEngineScene.cjs
  modified:
    - src/engine/Engine.ts
    - src/engine/Protocol.ts
    - src/engine/Parts.ts
    - scripts/check-page/data.mjs
    - docs/engine.md
    - docs/scene.md
    - docs/check-pages.md
key-decisions:
  - "`Parts.lines` returns typed arrays (`{ edges, seams }` of `SceneLines`), not plain number arrays: they are the caller's own, never part of a scene buffer, and `Scenes.part` copies them, so one reply's transfer never detaches another's"
  - "The part is named `r.output` (the output asked for: its name, or the reference such as `@cut`); on a shelf it is the output's name"
  - "The check page keeps `sceneRows(lib, beforeLib, o)` and `sceneFileOf(lib, doc, file)` working as before (the page's tests call them with a library whose Graph is faked) and takes the engine's scenes through a new optional last argument, filled by the async `engineParts` in `run`"
  - "The italy-by-period test document has its outputs cut to the first three (outputs removed from the copy), not switched off, which gives the same shelf"
requirements-completed: [SCN-05]
duration: one run, about 2 h of wall clock (most of it the test runs: 7 min for the eight spec files, 75 s for the every-fixture test)
completed: 2026-12-11
status: complete
commits: 2
plan_head_before: e89c7a5eb943d7d4ea753e61f5a279cb2996eaba
plan_head_after: af2f5903b74ede32b95f6cd4e995a826798fc32f
actuals:
  tokens: 8000
  tasks: 2
  commits: 2
---

# Phase 2 Plan 04: The engine sends glTF scenes with every mesh reply Summary

Every mesh reply of the engine (ok `result`, `refine`, each shelf `part`) now carries a one-part glTF scene built from that reply's own mesh, handed over in a buffer of its own
(checked over a real `node:worker_threads` MessageChannel); every flat field stays, ENGINE_PROTOCOL stays 1, and the check page's table and the vase's downloads now read the
engine's scenes.

## Base

PR 2's worktree `/Users/mor/dev/nurbs-ts/.claude/worktrees/194-scene-engine` (branch `claude/194-scene-engine`) was made by the orchestrator from `origin/claude/194-scene-format`
at `e89c7a5eb943d7d4ea753e61f5a279cb2996eaba`. The base check at the start (`git fetch origin`, `git merge-base --is-ancestor origin/claude/194-scene-format HEAD`) passed; no merge was needed.
`PR_BASE` = `origin/claude/194-scene-format`; `PHASE_BASE` = `8f7c34a9955a8782f56c1cc8916ec6a1ef46b2f5`.

## Commits

| Commit | What |
|---|---|
| d92cd25 | Task 1 (tracer): the result reply carries a one-part scene; `Parts.lines`; `scene` in PROTOCOL_FIELDS |
| af2f590 | Task 2: scenes on refine and part replies, the transfer test, every fixture's scenes, the check page reading the engine's scenes, docs |

`git rev-list --count e89c7a5..HEAD` = 2; `plan_head_after` = af2f5903b74ede32b95f6cd4e995a826798fc32f. Nothing was pushed (PR 2 ships in plan 02-05).

## Tests

- `test/testEngineScene.cjs`: 4 tests, all passing: the tracer (vase result reply, 3.3 s, `@slow`), the protocol field and the refusal of an extra named `scene`, "arrays are transferred, not cloned"
  (10 s, `@slow`), "carry the editor's bytes ... valid glTF" (@slow), "reads the engine's scenes" (45 s, @slow).
- **Every-fixture test: 92 scenes checked in 75 s** (30 recorded keys without `error`, result and refine scenes, plus every part reply of the shelf documents), each with `checkPart`
  (editor's split, every corner's exact normal bit-equal, one name per triangle, bounds, round trips) and the Khronos validator with 0 errors, and each flat mesh's digest equal to the recorded `analysis` or `view` digest.
- The eight spec files (testEngineScene, testEngine, testEngineValues, testEngineNode, testEngineEditor, testEngineViews, testScenePage, testCheckPage): **93 passing, 0 failing, 7 min**
  (`npx mocha --no-config --no-parallel`). No existing test was edited (`git diff --name-only --diff-filter=MDR origin/claude/194-scene-format...HEAD -- test` prints nothing).
- `node test/support/engineHash.cjs | cmp - test/fixtures/engine-meshes.json`: exit 0; test/fixtures, package.json and package-lock.json unchanged against PR_BASE (no package added).
- `npm run typecheck`, `npm run layers` (clean), `npm run lint` (47 warnings, cap 50; both commits passed the pre-commit hook). The gate (`gate:fast`) runs in plan 02-05 on the PR's committed tree; it was not run here.
- Mutation check of the transfer test: with the scene's buffers left out of the result reply's transfer list, "arrays are transferred, not cloned" fails at once ("a reachable buffer is not in the transfer list"); the engine was restored.

## Numbers

- **Largest scene buffer handed over in one reply: 4,467,096 bytes** (the vase's result reply; its four flat arrays are 4,121,456 bytes), over the 30 recorded keys. So a reply hands over roughly twice what it did.
  The time spent building the scenes is measured in plan 02-05.
- **Tokens:** the harness-counted context of this executor was about 120000, against the plan's `estimate.tokens` of 74000 (not past twice the estimate, so stop condition 5 did not apply).
  The `actuals.tokens` of the frontmatter is on the estimate's own scale: chars/4 over the added lines of `git diff e89c7a5..HEAD` (31616 characters): about 8000.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] The check page's two functions had to stay synchronous and fake-library friendly.** `sceneFileOf` is called without `await` and with a library whose `Graph` is a subclass that throws,
by test/testScenePage.cjs (which must pass unchanged). The engine's scenes therefore come in through a new optional last argument (`engine`, from the async `engineParts`), and `run` passes it; without it the old
`Parts.of` path runs and the rows say `source: "Parts.of"`. `--scenes` and `--scene-file` on this build take the engine's scenes (`source` "engine"); the PR 1 build has no engine scene and falls back.
- **Files modified:** scripts/check-page/data.mjs. **Commit:** af2f590.

**2. [Rule 1 - Bug in the test being written] The first draft of the "transferred" test left MessageChannel ports open,** so a failing run kept mocha alive until its timeout. The ports are now closed in `afterEach`.

**3. [Plan text vs data] `keys.length.should.be.above(100)`** in my first draft of the every-fixture test was wrong: the recorded file has 30 keys without `error` (it is 30, plus the shelf parts). The test asserts above 20 and also walks every shelf part.

## Readings taken

- `Parts.lines` returns typed arrays (`SceneLines`), the plan said "plain number arrays"; what the plan asks (the lines are the caller's own and are copied into each scene's buffer, never shared) holds.
- The test's third document, italy-by-period, has its outputs cut to the first three in a copy ("the others switched off in a copy of the document" done by removing them from `outputs`; the shelf is the same).
- The shelf case of `engineParts` reads the part replies for the outputs asked for; for `--scenes file:out` of one output it uses a single `run`, for several a shelf request (as the plan says).

## Known Stubs

None.

## Threat Flags

None. `scene` is listed in PROTOCOL_FIELDS (T-02-12, tested); the transfer lists hold each buffer once and each reply's scene has its own buffer (T-02-13, tested); no package was added (T-02-SC).

## Next

Plan 02-05: PR 2's check page (the "no large array is copied" tick per sample, the speed table with the share of time building the scene and the bytes handed over per reply), the gate on the committed tree, the PR.

## Self-Check: PASSED

- test/testEngineScene.cjs, src/engine/Engine.ts, src/engine/Parts.ts, src/engine/Protocol.ts, scripts/check-page/data.mjs, docs/engine.md, docs/scene.md, docs/check-pages.md: found in the code worktree.
- d92cd25 and af2f590 are ancestors of HEAD of `claude/194-scene-engine`.
