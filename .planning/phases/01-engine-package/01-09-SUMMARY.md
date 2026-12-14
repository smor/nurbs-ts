---
phase: 01-engine-package
plan: 09
subsystem: docs
tags: [engine, docs, layers, gate]
requires: ["01-08"]
provides:
  - "docs/engine.md: the engine and its protocol (every request and reply, order, extras, views, versions, known limits)"
  - "docs/packages.md: engine row, no exe row, geom on core and eval, the note of the change"
  - "docs/architecture.md, docs/visual-programming.md, README.md updated for the engine and the removed dispatcher"
affects: []
tech-stack:
  added: []
  patterns: []
key-files:
  created: [docs/engine.md]
  modified: [docs/packages.md, docs/architecture.md, docs/visual-programming.md, README.md]
key-decisions: []
requirements-completed: [ENG-01, ENG-06, ENG-08]
status: complete
commits: 1
plan_head_before: acd0cc766f8efe84a679ba206ae0738d7e8d5af1
plan_head_after: f972da6c6dd5bb73e8b8f58232d1d20f4c18d698
actuals:
  tokens: 6700
  tasks: 1
  commits: 1
---

# Phase 1 Plan 09: The engine's documentation and the full gate Summary

docs/engine.md is written and the layer docs follow the code; the full gate passes on the committed tree (908 passing, 0 pending; coverage 96.87 / 91.76 / 94.08 against 95 / 89 / 91), and the branch's last commit carries the Tested lines for exactly that tree.

## Commit (code worktree /Users/mor/dev/nurbs-ts/.claude/worktrees/193-engine-package, branch claude/193-engine-package, not pushed, tracks nothing)

- `f972da6` Document the engine and its protocol (#193): docs/engine.md (new), docs/packages.md, docs/architecture.md, docs/visual-programming.md, README.md. One trailer paragraph: `Co-Authored-By`, `Claude-Session`, `Tested-Affected: pass, npm run check (908 passing, 0 pending) vs origin/main 8dda6a0`, `Tested-Tree: bd1903dd2cdcc7da92676424cbd46d7ebbfc12da`. The sha is the one after the Tested amend (the commit was `9f73669` before it). `commits:` is measured: `git rev-list --count acd0cc7..HEAD` is 1.

## What the docs say

- **docs/engine.md**: headings as the plan lists them: "The engine", "In a page", "In Node", "From another project", "Requests", "Replies" (a table per kind: result ok and failed, refine, part, shelf, done, file, refused, and `failure`), "Order and superseding", "Fields the protocol does not know", "Several views, one engine", "Versions", "Known limits". The limits are the plan's list plus two: #220 (the engine keeps analysis before view; the other order changes the analysis bytes of a few results) and the written `resolve` limit of examples/engine.mjs (01-08), which sits under "In Node" and is referenced from the limits.
- **docs/packages.md**: exe row removed; geom "core, eval"; engine row (core, eval, solid, model); nurbs package without `exe`; package 8 "engine" (depends on nurbs, brep and model), apps now 9 and include the editor; a closing list "Changes to the table, recorded" names the engine row's widening and geom's narrowing.
- **docs/architecture.md**: the engine box in the layer drawing between the apps and view/io/model; the Data model sentence on the dispatcher replaced (eval functions pure, whole documents off the main thread by the engine, `…Async` compute on the calling thread); the "Where to start reading" row.
- **docs/visual-programming.md**: the exact faces come from `src/engine/Meshes.ts`.
- **README.md**: "Differences from upstream verb": `_Async` still return promises, compute on the calling thread, the upstream worker pool is gone, whole documents go through the engine (docs/engine.md).

## Gate (all run in this session on the committed tree, HEAD 9f73669 before the message-only amend to f972da6, which does not change the tree; `git status --porcelain` printed nothing before and after)

- `npm run check`: exit 0. Typecheck, layering ("every import in src/ follows docs/packages.md"), lint **47 warnings, 0 errors (cap 50)**, ratchets, **908 passing, 0 pending, 0 failing** (3 minutes). Note: the plan text says a cap of 60; package.json's `config.maxLintWarnings` is 50 and was not touched.
- `node scripts/check-ratchets.mjs origin/main`: "ratchets: no gate loosened relative to origin/main", exit 0.
- `npm run editor && npm run viewer && npm run playground && npm run docs`: exit 0 (viewer/dist/index.html 1164 KB, playground/dist/index.html 1171 KB, typedoc html generated).
- `npm run coverage`: exit 0, 908 passing (10 minutes). Statements 96.87% (31399/32413), **Branches 91.76% (11434/12460), Functions 94.08% (1735/1844), Lines 96.87% (31399/32413)**; thresholds 95 / 89 / 91 met, no "ERROR: Coverage for".
- Acceptance greps: "## Known limits" 1; "## Fields the protocol does not know" 1; '| `engine`' in docs/packages.md 1; '| `exe`' 0; "src/engine" in docs/architecture.md 2; "src/engine/Meshes.ts" in docs/visual-programming.md 1; "docs/engine.md" in README.md 1.
- `git diff --quiet origin/main...HEAD -- package.json package-lock.json .githooks .github tsconfig.json eslint.config.js .mocharc.cjs docs/roadmap.md`: exit 0 (no package added; docs/roadmap.md untouched).
- Test-file gate `{ git diff --name-only --diff-filter=MDR origin/main...HEAD -- test || ... } | grep -v -x -F test/testEditorWorkerValues.cjs`: prints nothing.
- Baseline unchanged since its last change: `git log -1 --format=%H -- test/fixtures/engine-meshes.json` is 77ec546, `git diff --quiet 77ec546 -- test/fixtures/engine-meshes.json` exits 0.
- Field check of Plan 05 on the final tree (`workerFields.cjs` of the base's `editor/worker.ts` against the final one): `kept every field: 64 fields in 7 classes; looks equal to the baseline on 1 keys`, exit 0.
- Unpushed check, run before the Tested amend and again after it, printed: `claude/193-engine-package is not pushed and tracks nothing: a rebase or an amend rewrites nothing anyone else has`.
- Trailer check: `HEAD's Tested-Tree is its tree (bd1903dd2cdcc7da92676424cbd46d7ebbfc12da), and every commit of origin/main..HEAD carries Co-Authored-By and Claude-Session` (13 commits).

## Run-time precondition on the final tree (state C again)

`git fetch origin main`: origin/main is `8dda6a0` (also the merge base). `git cat-file -e origin/main:test/testWireValues.cjs` exits 128: **#175 is not on origin/main**, so nothing is carried: the branch lacks test/testWireValues.cjs, "#175 not on origin/main: nothing to carry" printed, docs/engine.md has no `values` field in its reply tables (it says in "Versions" that #175's `Graph.values` will arrive as new fields, ENGINE_PROTOCOL unchanged), and src/engine/Engine.ts, src/engine/Protocol.ts, test/testEngine.cjs are unchanged by this plan (test/testEditorWorkerValues.cjs does not exist).

For the ship step: if #175 lands on main before the branch is pushed, run, after the unpushed check, Plan 06's state B (rebase onto origin/main stopping after edc6ab3, baseline cmp, `values` from Plan 05's Task 1 Step 0, its Step 4 field check, #175's test ported into the worker commit), add `values` to the result and shelf tables of docs/engine.md and to "Versions", re-run `npm run check`, and re-take the Tested lines on the new head. Once the branch is pushed, nothing is rebased or amended and nothing is force-pushed: ask the owner on #193 (needs-author, one question) how #175's values reach the pushed branch.

## Deviations from Plan

- **Docs only beyond the plan's list:** docs/packages.md's package 9 "apps" now names the editor (it was the playground and the viewer), and the closing note is a list "Changes to the table, recorded" that holds the engine widening as the plan asks and the geom narrowing. Both are within the plan's files.
- **Lint cap:** the plan and its verify text say "cap of 60"; package.json says 50, and the gate used 50 (47 warnings). No threshold changed.
- Everything else as written. No auth gates, no stubs, no threat flags (T-01-07: counts above are from commands run in this session; T-01-SC: no package added).

## For a later pull request (docs/roadmap.md is the owner's, not edited here)

- docs/roadmap.md line 58: "The upstream worker dispatcher (`exe/Dispatcher`) is replaced by the engine package, keeping verb's async methods." The dispatcher is now gone and the async methods compute on the calling thread, so the line can become a statement of what was done.
- docs/roadmap.md line 51: "Lint | 50 warnings under a cap of 60" is stale: the lint cap in package.json is 50 and the count is 47 on this branch. (The cap itself can go down to 47 in its own PR, as 01-07 noted.)

## Issues seen (not fixed here)

- Carried from 01-07: examples/surfaceIsocurves.html is already broken at origin/main (upstream `verb.exe.WorkerPool`), and test/testGeom.cjs line 8 holds a dead comment about it. README.md still says the HTML examples refer to the old bundle.
- Not run: the #175-on-main verifies (state C, nothing to carry), `npm run demo:*`.

## Known Stubs

None.

## Self-Check: PASSED

docs/engine.md exists and is committed in f972da6, HEAD of claude/193-engine-package (an ancestor-equal of itself); `git status --porcelain` empty; every number above was printed by a command run in this session.
