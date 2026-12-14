---
phase: 01-engine-package
plan: 05
subsystem: engine
tags: [engine, editor, worker, stl, looks, reply-fields]
requires: ["01-04"]
provides:
  - "editor/worker.ts: Engine.serve on the worker's own scope (the whole file is 7 lines)"
  - "editor/main.tsx: one EngineClient, the view \"editor\" (evaluate, listen by r.kind), STL files through engine.export"
  - "test/support/workerFields.cjs: bundle, run, list, compare, requests; script mode and --check"
  - "test/support/engineHash.cjs: looksDigest exported"
  - "test/testEngineEditor.cjs: 2 tests (29 STL files, 1 looks record) through the editor's own worker entry"
affects: [01-06, 01-09]
tech-stack:
  added: []
  patterns: ["a worker source is checked from the code: bundled and run with a stand-in self, never from a list of names", "the editor's worker entry is bundled by a spec and given one end of a MessageChannel as its self"]
key-files:
  created: [test/support/workerFields.cjs, test/testEngineEditor.cjs]
  modified: [editor/worker.ts, editor/main.tsx, test/support/engineHash.cjs]
key-decisions:
  - "No change to src/engine/Protocol.ts or src/engine/Engine.ts was needed: a DOM Worker is accepted as an EnginePort and the protocol's result, shelf, part and refine replies are assignable to the editor's Result, Part and Mesh without a cast"
requirements-completed: [ENG-07]
status: complete
commits: 3
plan_head_before: f0e33e72e9b645291d64aee9d2e24a7eea6fc25c
plan_head_after: a2623d74b3daeb64d1d6cad991ea7d3db1578631
actuals:
  tokens: 14000
  tasks: 2
  commits: 3
---

# Phase 1 Plan 05: The editor on the engine Summary

*Correction, 2026-12-13 (CodeRabbit on #361):* "every reply field the old worker sent is still sent (64 of 64)"
claims more than `test/support/workerFields.cjs` checks. It compares the union of the fields of each reply class: each
of the 64 class-and-field pairs seen in the old worker's replies is seen in at least one reply of that class from the
new one. A field missing from one reply passes when another reply of its class has it. The summary is otherwise kept
as it was.

The editor's worker is now `Engine.serve( self )` and its page talks to it through `EngineClient`; every reply field the old worker sent is still sent (64 of 64), the 29 STL files and the one looks record keep their recorded bytes through the editor's own worker entry, and the editor's 23 tests pass unedited.

## Run-time precondition: #175 NOT on main (the "without #175" path)

`git fetch origin main`, then `git cat-file -e origin/main:test/testWireValues.cjs`: exit 128 (probed by this run, after the orchestrator's own probe). origin/main is `8dda6a0`, which is also the merge base. Nothing extra was done: no rebase, no `values` field, no hand-off record, no hand-off files (`01-05-handoff.status` and `.sha256` do not exist). Every task committed as it went; `git status --porcelain` prints nothing after the last commit. #175's Plan 10 carries `values` onto the engine when #175 lands second; Plan 06 runs the probe again first.

## Commits (code worktree /Users/mor/dev/nurbs-ts/.claude/worktrees/193-engine-package, branch claude/193-engine-package, not pushed, tracks nothing)

- `bdc84c2` List the reply fields of the editor's worker by running it (#193): test/support/workerFields.cjs, test/support/engineHash.cjs (`looksDigest` exported; the two places that hashed looks inline use it).
- `edc6ab3` Run the editor on the engine: its worker serves the protocol (#193): editor/worker.ts, editor/main.tsx.
- `a2623d7` Check the editor's STL files and looks byte for byte through its worker (#193): test/testEngineEditor.cjs. Carries `Tested-Affected: pass, npm run check (897 passing, 0 pending) vs origin/main 8dda6a0` and `Tested-Tree: 9db18d84bea44bba39dc41cb8da14248fb978089` (equals `git rev-parse HEAD^{tree}`; the unpushed check printed its line before the amend). The sha `a2623d7` is the one after the Tested amend.

All three carry Co-Authored-By and Claude-Session in one trailer paragraph; each passed the pre-commit hook on its own (typecheck, layers, lint 50 warnings, cap 50).

## The reply fields (test/support/workerFields.cjs)

Requests, the same list for both workers: every one of the 32 baseline keys alone, each document's first output as an STL file (19 documents), the 6 shelf fixtures and italy-by-period (a baseline key with looks, so the shelf's own looks are listed) on the shelf, and the crank with `nodes.bore.in.of = "@nothing"` alone, on the shelf and as an STL file (the failures). No `test/fixtures/wires` exists on this branch.

Before the move (the rebased base's worker, `git show 8dda6a0:editor/worker.ts`, 41 s): 64 fields in 7 classes
- file (7): data, deviation, error, id (the old `stl`), ok, triangles, verdict
- part (9): face, idx, looks, names, normal, part, pos, seq, verdict
- part view (10): face, idx, looks, names, normal, part, pos, refine, seq, verdict
- refine (8): deviation, face, idx, names, normal, pos, refine, seq
- result failed (4): error, ms, ok, seq
- result ok (15): face, faces, idx, looks, model, ms, names, nodes, normal, ok, params, pos, seq, verdict, volume
- shelf (11): error, faces, ms, nodes, off, ok, params, seq, shelf, verdict, volume
- looks digest: editor/samples/ceramics/italy-by-period.graph.json#EBA_cup d719ceaac53c7e73

After the move (editor/worker.ts, about 3 minutes): 82 fields in the same 7 classes (file 10, part 11, part view 13, refine 10, result failed 7, result ok 17, shelf 14). The 18 added are the protocol's own: `kind` and `view` on every class, `format` and `failure` on file, `failure` on result failed, `failures` on shelf, `deviation` on part view. `--check` printed `kept every field: 64 fields in 7 classes; looks equal to the baseline on 1 keys` and exited 0. Both workers' looks digest equals the baseline's.

Mutation (restored, rebuilt, then the editor tests were green again): `model` removed from the engine's ok result reply made `--check` print `dropped: result ok model` and exit 1. The second mutation (`values` on the shelf summary) is for #175 on main and did not apply.

## The editor's STL files and looks (test/testEngineEditor.cjs)

2 passing, 40 s alone (the STL test 40 s, the looks test 0.3 s); mocha ends by itself. The STL test compares 29 files (every baseline record with an `stl`; count checked equal and at least 29): request `{ id : "<output>#1", doc, output, format : "stl" }` through `EngineClient.export`, reply kind "file", ok, `triangles` equal to the UInt32 at byte 80, `fileDigest` equal to the record's. The looks test compares 1 key (count checked equal to the number of records with looks and at least 1): editor/samples/ceramics/italy-by-period.graph.json#EBA_cup, the digest of the `looks` of the real worker's result reply equal to the record's. Each test passes on its own with `-g`.

Mutations (each restored): the STL id changed to `<output>#2` made the STL test fail (`AssertionError: editor/samples/art-nouveau-vase.graph.json#vase`, the first key; the header is part of the bytes); each look's face names replaced by their indices in `src/engine/Engine.ts` `looksOf` made the looks test fail (`...italy-by-period.graph.json#EBA_cup`). Both passed again once restored; `git diff -- src` was empty after each restore.

## What changed in editor/main.tsx

Only the transport: the import of `EngineClient`; `const engine = new EngineClient( new Worker( ... ) )` and `const shown3d = engine.view( "editor" )`; `evaluate()` calls `shown3d.evaluate( { seq : ++seq, doc, output, shelf } )`; the `onmessage` handler is `shown3d.listen( r => ... )` keeping the rules by `r.kind` (done ignored; a reply of an old seq dropped when SHELF is on or it is a part; part, refine, then result, shelf or refused ending the job; a refusal is shown as a failed result with its error and the seq it carries, else the current one; any other kind ignored); `requestStl` calls `engine.export( { id : key, doc, output, format : "stl" } )` with the key `${name}#${++stlSeq}` and no `name`, and turns a refusal into `{ ok : false, error }`. `StlReply` lost its `stl` field. No cast: `grep -c "as unknown as\|as any" editor/main.tsx` is 0, `onmessage` 0, `new Graph` in editor/worker.ts 0. The only cast of the worker entry is the file's own `self as unknown as EnginePort`.

## src/engine/Protocol.ts

No change. A DOM `Worker` is accepted as an `EnginePort` and the protocol's replies are assignable to `Result`, `Part` and `Mesh` without a cast (`npx tsc -p editor/tsconfig.json` passes).

## Pages for the owner's side-by-side look (not committed)

- Before: `/tmp/193-editor-before.html` (built from `git worktree add --detach ../193-before 8dda6a0`, removed afterwards; 2339 KB).
- After: `/tmp/193-editor-after.html` (2353 KB, built from `edc6ab3`'s tree; `npm run editor` also writes editor/dist/index.html).
- The check the owner is asked to make is in Task 1's human-check: the 11 samples of the Open menu, the shelf for "Pottery of ancient Italy, by period and form" and "Wall bracket", and the STL of "Crank and connecting rod" with `cmp`. It is queued for the end of the phase; nothing waits for it.

## Results

- `npm run check` on the clean committed tree (git status empty, before the Tested amend; the amend changes the message only): exit 0, **897 passing**, 0 pending (895 at Plan 04 plus the 2 new tests), layering passes, ratchets "no gate loosened relative to origin/main", lint 50 warnings (cap 50, unchanged). About 3 minutes.
- Editor tests (Controls, History, Meshes, Storage): 23 passing, 0 failing, no existing test file edited.
- `npx mocha --no-config --timeout 300000 test/testEngine.cjs test/testEngineViews.cjs`: 41 passing (2 minutes).
- `npx tsc -p editor/tsconfig.json`, `npm run typecheck`, `npm run layers`, `npm run lint`, `npm run editor`: pass.
- `git diff --name-only --diff-filter=MDR "$(git merge-base origin/main HEAD)" -- test` prints nothing; `git diff --quiet 77ec546 -- test/fixtures/engine-meshes.json` exits 0 (baseline unchanged); `git diff --quiet origin/main...HEAD -- package.json package-lock.json` exits 0; no `eslint-disable`, `@ts-ignore`, `as any`, `.only` or `.skip` in the four files this plan wrote or changed.

## Deviations from Plan

- **[Rule 2 - coverage] The field listing's request list is wider than the plan's.** The plan lists each document's first output alone; test/support/workerFields.cjs sends every baseline key alone (32) instead, because the one baseline key with looks (EBA_cup) is not the first output of its document, so the plan's list could never see a look; and it also puts italy-by-period on the shelf (it has more outputs than a shelf fixture) so the shelf's `looks` fields are listed. Without these, `looks` would be missing from the part and part view classes and the looks digest from the listing. The listing takes about 41 s for the old worker and about 3 minutes for the new one. No other deviation.
- Plan 01's pointer to `plan_head_before` ledger (protocol 0c) was not written to disk for this plan; the base is `f0e33e7` (Plan 04's head), which `git rev-list --count f0e33e7..HEAD` (3) confirms.
- Procedure slips, no effect: the first `cp -n` and `rm` of a restore step were interactive-aliased and stopped on a prompt; a stray `test/testEngineEditor.cjs.bak` from `sed -i.bak` was removed with `/bin/rm` before any commit; the file was restored from a good copy and diffed identical.

## Known Stubs

None.

## Threat Flags

None (no new network or file surface; T-01-16: the field list is derived by running the worker, and `--check` fails on a dropped field, mutation run once; T-01-SC: no package added).

## Deferred Issues

- #220 (open, unchanged): `Meshes.analysis( r )` differs after the view mesh was built on the same `r`; the engine keeps the editor's order.
- Not run here: a pixel or browser comparison of the two pages (Phase 3, #169); the editor's real Worker is not started by any test, only its worker entry on a MessagePort. The owner's side-by-side look covers it.
- #175 is not on main: the worker, page and STL test are committed. Plan 06 reads their absence of a hand-off record as "Plan 05 committed its worker itself", runs the probe again, and ports #175's test/testEditorWorkerValues.cjs only if #175 has landed by then.

## Self-Check: PASSED

Created and modified files exist (editor/worker.ts, editor/main.tsx, test/support/workerFields.cjs, test/support/engineHash.cjs, test/testEngineEditor.cjs); commits bdc84c2, edc6ab3 and a2623d7 are ancestors of HEAD on claude/193-engine-package; `git rev-list --count f0e33e7..HEAD` is 3; `git status --porcelain` empty; `/tmp/193-editor-before.html` and `/tmp/193-editor-after.html` exist.
