---
phase: 01-engine-package
plan: 06
subsystem: engine
tags: [engine, editor, wire-values, probe]
requires: ["01-05"]
provides:
  - "State C: #175 not on main, nothing carried, checked by commands that can fail"
affects: [01-09]
key-files:
  created: []
  modified: []
key-decisions:
  - "State C applied: no file changed, no commit made"
requirements-completed: [ENG-07]
status: complete
commits: 0
plan_head_before: a2623d74b3daeb64d1d6cad991ea7d3db1578631
plan_head_after: a2623d74b3daeb64d1d6cad991ea7d3db1578631
actuals:
  tokens: 0
  tasks: 1
  commits: 0
---

# Phase 1 Plan 06: #175's wire values on the engine Summary

State C: #175 is not on origin/main at 8dda6a0, so this plan carried nothing, changed no file and made no commit. `npm run check` passes on the unchanged tree (897 passing, 0 pending).

## State taken

`git fetch origin main`, then `git cat-file -e origin/main:test/testWireValues.cjs`: exit 128 (path does not exist in origin/main). origin/main is `8dda6a0`, also the merge base of the branch. State C.

#175 not on origin/main at 8dda6a0: nothing carried here; #175's Plan 10 (Task 2, branch 1) carries values onto the engine when #175 lands second, and Plan 09 runs this probe again before the pull request.

## Checks that can fail (code worktree /Users/mor/dev/nurbs-ts/.claude/worktrees/193-engine-package, HEAD a2623d7, before and after)

- First automated verify, state C branch: `#175 not on origin/main: nothing to carry` (exit 0). The branch holds neither test/testWireValues.cjs nor test/testEditorWorkerValues.cjs, and `git status --porcelain` prints nothing.
- Second automated verify: `#175 not on origin/main: nothing committed here` (exit 0).
- Third automated verify (hand-off check): `no hand-off from Plan 05: it committed the worker itself, edc6ab3`. Neither 01-05-handoff.status nor 01-05-handoff.sha256 exists; exactly one commit of origin/main..HEAD changes editor/worker.ts (edc6ab3).
- Fourth automated verify (unpushed check): not run, because no rebase or amend was made. The branch tracks nothing and nothing was pushed or force-pushed (Plan 05 recorded the check before its own amend).
- Sixth automated verify: HEAD's Tested-Tree `9db18d84bea44bba39dc41cb8da14248fb978089` equals `git rev-parse HEAD^{tree}`; Tested-Affected starts "pass, "; all 10 commits of origin/main..HEAD carry Co-Authored-By and Claude-Session.
- Test-file gate `{ git diff --name-only --diff-filter=MDR origin/main...HEAD -- test || ... } | grep -v -x -F test/testEditorWorkerValues.cjs` prints nothing: no existing test file is edited.
- `git diff --quiet origin/main...HEAD -- package.json package-lock.json` exits 0: no package added.
- `git rev-parse --short HEAD` is `a2623d7`, the last commit 01-05-SUMMARY.md names; `git status --porcelain` prints nothing.

## Port of #175's test

Not applicable in state C: #175's test/testEditorWorkerValues.cjs is not on main, so there is no assertion to list, no port and no preview mutation. The waiver text for the pull request's Tests section applies only if #175 lands before the pull request; Plan 09's probe decides. In that case the plan's State B procedure (unpushed check first, rebase, amend into edc6ab3, never force-push) is to be run then.

## `npm run check`

Run on the clean committed tree (HEAD a2623d7, no file changed by this plan): exit 0. Typecheck, layering and ratchets ("no gate loosened relative to origin/main") pass; lint 50 warnings, 0 errors (cap 50); **897 passing, 0 pending, 0 failing** (about 3 minutes).

## Deviations from Plan

- **[Plan flaw, no code change] The baseline acceptance check names the wrong base.** The plan's check `git diff --quiet "$(git log --format=%H --diff-filter=A -- test/fixtures/engine-meshes.json)" -- test/fixtures/engine-meshes.json` compares with e03acf4 (the commit that added the file) and exits 1 here, because 77ec546 changed 3 `analysis` digests of the baseline (3 insertions, 3 deletions), a one-time exception recorded in that commit's body as the owner's decision of 2026-12-01 (option A, #193). Compared with 77ec546, the last commit that changed the file, `git diff --quiet 77ec546 -- test/fixtures/engine-meshes.json` exits 0, as Plan 05 reported; nothing in this plan touched the baseline. The plan's acceptance line should name 77ec546 (or `git log -1 --format=%H -- test/fixtures/engine-meshes.json`) for Plan 09.
- Not run, because they check #175-on-main work that does not exist in state C: the four-group mocha check, the grep of "EngineClient" and `"values"`, the engineHash cmp (unchanged tree; Plan 05 and the check above cover it).

## Known Stubs

None.

## Threat Flags

None. No new surface; nothing was ported, rebased or amended (T-01-15, T-01-17, T-01-18 not triggered); T-01-SC holds.

## Self-Check: PASSED

No files created in the code worktree; HEAD is a2623d7, an ancestor-equal of itself; `git status --porcelain` empty; every command quoted above was run in this session and printed what is quoted.
