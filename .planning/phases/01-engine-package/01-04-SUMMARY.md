---
phase: 01-engine-package
plan: 04
subsystem: engine
tags: [engine, views, superseding, serve, message-port, cache]
requires: ["01-03"]
provides:
  - "src/engine/Engine.ts: Engine.serve( port, engine ), superseding kept per connection (WeakMap keyed by EngineSend) and view id"
  - "src/engine/Client.ts: EngineView.close, EngineClient.close, view( id ) refuses an open id, EngineClient.local( engine ) keeps one connection per client"
  - "test/testEngineViews.cjs: 10 tests"
affects: [01-05]
tech-stack:
  added: []
  patterns: ["one connection = one send function; the engine keys its per-view state by it", "a closed in-process channel drops what is posted and what is on its way, as a MessagePort does"]
key-files:
  created: [test/testEngineViews.cjs]
  modified: [src/engine/Engine.ts, src/engine/Client.ts]
key-decisions:
  - "A reply for a view that is closed or unknown goes to the client's own listener (EngineClient.listen), as the plan says; closing a view also drops its listeners"
  - "Evaluating or listening on a closed view throws an Error naming the view"
requirements-completed: [ENG-05]
status: complete
commits: 1
plan_head_before: 52b210eef287e9ceb315e4af9814ef8b9b2adddc
plan_head_after: f0e33e7
actuals:
  tokens: 9000
  tasks: 1
  commits: 1
---

# Phase 1 Plan 04: Several views and clients on one engine Summary

Two views on one client, and two clients on one engine, share the engine's content-hash cache (the second asks for an evaluated document and builds 0 nodes, at least 1 "cached", with the baseline's digests), a newer request stops only the older work of the same view of the same connection, and `Engine.serve` answers over a real `node:worker_threads` MessagePort.

## Commit (code worktree /Users/mor/dev/nurbs-ts/.claude/worktrees/193-engine-package, branch claude/193-engine-package, not pushed, tracks nothing)

- `f0e33e7` Share one engine between views and clients; serve it on real ports (#193): `src/engine/Engine.ts`, `src/engine/Client.ts`, `test/testEngineViews.cjs`. Pre-commit hook passed on its own (typecheck, layers, lint 50 warnings, cap 50). Carries Co-Authored-By, Claude-Session, `Tested-Affected: pass, npm run check (895 passing, 0 pending) vs origin/main 8dda6a0` and `Tested-Tree: 0f3bcd82e3b9bfde86d76b13a186270ba5dd93e3` (equals `git rev-parse HEAD^{tree}`; the unpushed check printed its line before the amend). The sha `f0e33e7` is the one after the Tested amend (`ac31d30` before it).

## What changed

- Engine: `latest` is a `WeakMap<EngineSend, Map<string, number>>`; `handle` passes its `send` to `evaluate`/`shelf`/`superseded`. `Engine.serve( port, engine = new Engine() )` makes one `send` per port, listens for `message`, calls `port.start?.()`, returns the engine; TSDoc names which ports fit. TSDoc of `handle` states where superseding is checked and that a running Graph evaluation is not interrupted.
- Client: `view( id )` throws an Error naming the id when it is open (an automatic id skips open ones); `EngineView.close()` frees the id and routes later replies to `EngineClient.listen`; `EngineClient.close()` drops views, exports and listeners, ignores later replies and calls `port.close?.()`; the in-process channel gained `close` (drops posted and in-flight messages). `EngineClient.local( engine )` now creates ONE `send` per client (before, it made a new function per message, which would have given every request its own connection).

## Tests (test/testEngineViews.cjs, 10 tests, 7 s alone)

1. two views of one client: 2nd builds 0 nodes, >= 1 cached; analysis and view digests equal the 1st's and the baseline's (507/E-flush-union rim-spoke)
2. two clients on one engine, both view "main": same numbers; a client of another engine builds again
3. view "main" on two clients, same tick, different documents, the second with seq 7: neither superseded, baseline digests
4. same view, two requests, same tick: request 1 result then done superseded true, no refine; request 2 result, refine, done superseded false
5. two views, one request each: both result, refine, done superseded false
6. an export beside a running view request: the STL digest equals the baseline, the evaluation is not superseded
7. real MessagePort (`MessageChannel`, `Engine.serve( port2 )`, `new EngineClient( port1 )`) with the baseline's digests, and a second port on the same engine builds 0 nodes
8. child process (`node -e`, 15 s timeout) over a MessageChannel that closes ONLY the client: prints "result,refine,done" and exits by itself
9. duplicate id throws naming it; automatic ids skip open ones; after `close()` replies reach the client's listener, the view's own listener hears nothing, the id is free and the new view hears its own (0 built); evaluating on a closed view throws
10. a closed client hears nothing more and its pending run is never settled

## Results

- `npm run check` on the clean committed tree (git status empty, on `ac31d30`; the amend changes the message only): exit 0, **895 passing**, 0 pending (885 + 10), layering passes, ratchets "no gate loosened", lint 50 warnings (cap 50, unchanged).
- `npx mocha --no-config --timeout 300000 test/testEngineViews.cjs test/testEngine.cjs`: 41 passing, mocha exits by itself.
- `npm run typecheck`, `npm run layers`, `npm run lint`: pass.
- `git diff --name-only --diff-filter=MDR origin/main...HEAD -- test` prints nothing; package.json and package-lock.json untouched; `git diff --quiet 77ec546..HEAD -- test/fixtures/engine-meshes.json` exits 0 (baseline unchanged). No #175 wire values on this branch (not part of this plan).
- Analysis before view order unchanged (#220); the cached second evaluation gives the baseline analysis bytes (test 1 and 2).

## Mutation runs (each restored; the build and the tests green after)

- Newest seq kept by view name alone (connection ignored): test 3 fails (1 failing, 9 passing). Test 3 gives the second client seq 7 because with equal seqs the mutation is invisible.
- `Engine` with a new `Graph` per request (no shared cache): tests 1, 2, 7 and 9 fail (4 failing, 6 passing).
- `EngineClient.close` not closing the port: test 8 (the child process) fails by timeout (1 failing, 9 passing). The in-test MessagePort test does not catch it because closing `port2` also ends `port1` in Node; the child closes only the client for that reason.
- Guard "a changed existing test": a line appended to test/testEditorMeshes.cjs makes `git diff --name-only --diff-filter=MDR origin/main -- test` print that file (the plan's `origin/main...HEAD` form only sees committed changes, so the mutation was checked against the working tree); restored, it prints nothing.

## Deviations from Plan

None in behaviour. Notes:

- The plan's guard mutation would only show up in the three-dot diff once committed; it was run against the working tree instead and never committed.
- `EngineView`'s constructor gained a fourth, defaulted parameter (`release`); `EngineView` is constructed only by `EngineClient.view`.
- Procedure slip, no effect: a first mutation batch used `cp` (aliased interactive) and hung on a prompt; it was killed and the source restored from the good copy before any further run. `git diff` of the engine files was checked to hold only the intended changes before the commit.

## Known Stubs

None.

## Threat Flags

None (T-01-05: close on client and view, tested by the child process; T-01-13: per-connection superseding, tested by two clients naming "main"; T-01-SC: no package added).

## Deferred Issues

- #220 (open, unchanged): `Meshes.analysis( r )` differs after the view mesh was built on the same `r`; the engine keeps the editor's order.
- Not in this phase: sharing one engine across browser tabs (SharedWorker); no docs page names the engine yet (`grep` of docs/ for `EngineClient` and `src/engine` finds nothing), so no docs change here.

## Self-Check: PASSED

test/testEngineViews.cjs, src/engine/Engine.ts and src/engine/Client.ts exist; `f0e33e7` is an ancestor of HEAD on claude/193-engine-package (`git rev-list --count 52b210e..HEAD` is 1); `git status --porcelain` empty.
