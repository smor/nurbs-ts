---
phase: 01-engine-package
plan: 08
subsystem: examples
tags: [engine, node, worker_threads, example]
requires: ["01-07"]
provides:
  - "examples/engine.mjs: node examples/engine.mjs <document.graph.json> [--output <name>]... [--stl <dir>]; the engine in a node:worker_threads worker, EngineClient on a MessageChannel"
  - "test/testEngineNode.cjs: 6 tests of the script in a child process"
affects: [01-09]
tech-stack:
  added: []
  patterns: ["one file is both the main script and its worker (isMainThread); a worker's end is a failure of the pending request"]
key-files:
  created: [examples/engine.mjs, test/testEngineNode.cjs]
  modified: []
key-decisions: []
requirements-completed: [ENG-08]
status: complete
commits: 1
plan_head_before: deec35787c2f44d0f3743e7ac3fdc823d3a8a1f4
plan_head_after: acd0cc7
actuals:
  tokens: 9000
  tasks: 1
  commits: 1
---

# Phase 1 Plan 08: Node script on the engine protocol Summary

`node examples/engine.mjs <document> [--output <name>]... [--stl <dir>]` evaluates a document through `EngineClient` over a `MessageChannel` to an `Engine` in a worker thread and prints, per output, the analysis and view mesh digests, volume, verdict, reasons and looks digest. They equal the editor's baseline for the 3 outputs of 507 A and for the wall bracket, and the STL bytes equal the in-process engine's.

## Commit (code worktree /Users/mor/dev/nurbs-ts/.claude/worktrees/193-engine-package, branch claude/193-engine-package, not pushed)

- `acd0cc7` Evaluate documents from Node through the engine protocol (#193). One trailer paragraph: Co-Authored-By, Claude-Session, `Tested-Affected: pass, npm run check (908 passing, 0 pending) vs origin/main 8dda6a0`, `Tested-Tree: 4ab2c30ac980ee5141c756504bf0124f9a28c5a1` (equals `git rev-parse HEAD^{tree}`; the tree did not change in the amend, which only added the two trailers after the unpushed check). The sha is the one after the amend (`f8e303d` before).

## Results

- `npx mocha --no-config --timeout 300000 test/testEngineNode.cjs`: **6 passing**, about 13 s.
- `npm run check` on the clean committed tree: exit 0. Typecheck, layering, lint (47 warnings, 0 errors, cap 50), ratchets ("no gate loosened relative to origin/main"), **908 passing, 0 pending, 0 failing** (about 3 minutes). 902 before, plus the 6 new tests.
- Time of `node examples/engine.mjs test/fixtures/507/A-pin-overhanging-window.graph.json`: **8.6 s wall** (10.9 s user, 3 outputs, each analysis + view mesh); the wall bracket takes under 1 s.
- `node examples/engine.mjs test/fixtures/507/E-flush-union.graph.json`: exit 0, JSON with an `analysis` field per output.
- The 6 tests: 507 A's 3 outputs against the baseline on analysis, view, volume, verdict, reasons and looks (keys checked present, so not vacuous); wall bracket; crank-pair `flywheel-1` resolved next to the document, analysis digest and volume equal `new Engine( { resolve } )` in-process; `--output flywheel --stl <dir>` on crank.graph.json writes only `flywheel.stl`, equal byte for byte to the export request sent to `EngineClient.local()` (length `84 + 50 * triangles`); missing file exits 1 with the path on stderr and nothing on stdout; an unknown output and a document whose component is missing each exit 1 with the error on stderr.
- Mutations (each restored, `cmp` against the original): worker without `resolve` fails 1 test; STL truncated to 100 bytes fails 1; view mesh digested as the analysis mesh fails 3. Removing `worker.terminate()` fails none: closing the client's port already lets the worker end, so the terminate is a second guard, not one a test can tell apart.
- Acceptance: `isMainThread` count in the script 3 (>= 1); `engine-meshes.json` named in the test; test-file gate (`git diff --name-only --diff-filter=MDR origin/main...HEAD -- test | grep -v ...`) prints nothing; `git diff --quiet origin/main...HEAD -- package.json package-lock.json .githooks .github tsconfig.json eslint.config.js .mocharc.cjs` exits 0; baseline unchanged since 77ec546 (`git log -1 --format=%H -- test/fixtures/engine-meshes.json` is 77ec546, `git diff --quiet 77ec546 -- ...` exits 0).
- `commits:` measured: `git rev-list --count deec357..HEAD` is 1. All 12 commits of origin/main..HEAD carry Claude-Session.

## Deviations from Plan

- **Test expectation corrected (my own, before the commit):** the plan's behaviour line for crank-pair compares with the in-process engine only, but I first also compared it with the baseline. The baseline key `crank-pair.graph.json#flywheel-1` is the editor's no-resolver error (test/testEngine.cjs records this), so the test asserts that, and that the script's record has no error, instead. No gate or fixture touched.
- **Limit of `resolve`, written in the script's header:** it reads `use` relative to the top document's directory joined with the directory of `from`; a component used from a component two levels down, written relative to a parent that was itself relative, would resolve wrongly, because the callback is given only the `use` string as written. The fixtures need one level.
- **Behaviour on a failing output:** the script goes on with the remaining outputs, prints the records that succeeded, and exits 1 at the end (the plan says "ends the script with exit code 1"; the exit code and stderr hold either way).
- Everything else as written. No auth gates, no stubs, no threat flags (T-01-SC holds: no package added).

## Known Stubs

None.

## Self-Check: PASSED

examples/engine.mjs and test/testEngineNode.cjs exist and are committed in acd0cc7, HEAD of claude/193-engine-package; `git status --porcelain` printed nothing; every number above was printed by a command run in this session.
