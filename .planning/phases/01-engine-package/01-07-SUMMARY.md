---
phase: 01-engine-package
plan: 07
subsystem: geom
tags: [engine, dispatcher, async, layers]
requires: ["01-06"]
provides:
  - "src/geom/Promised.ts: promised<T>( f : () => T ) : Promise<T>, f computed at once on the calling thread, its throw a rejection"
  - "the 28 ...Async methods of NurbsCurve (14), NurbsSurface (11) and Intersect (3) on promised()"
  - "src/exe, the exe namespace and the Dispatcher export removed; ALLOWED.geom = core, eval"
affects: [01-09]
tech-stack:
  added: []
  patterns: ["a promise executor that runs the computation: value at once, throw as rejection"]
key-files:
  created: [src/geom/Promised.ts, test/testPromised.cjs]
  modified: [src/geom/NurbsCurve.ts, src/geom/NurbsSurface.ts, src/geom/Intersect.ts, src/index.ts, scripts/check-layers.mjs]
  removed: [src/exe/Dispatcher.ts]
key-decisions:
  - "PD-7: verb's ...Async methods keep their promise API and compute on the calling thread; work off the main thread is the engine's (whole documents in a worker)"
requirements-completed: [ENG-06]
status: complete
commits: 1
plan_head_before: a2623d74b3daeb64d1d6cad991ea7d3db1578631
plan_head_after: deec35787c2f44d0f3743e7ac3fdc823d3a8a1f4
actuals:
  tokens: 9000
  tasks: 1
  commits: 1
---

# Phase 1 Plan 07: verb's async methods without the dispatcher Summary

The upstream dispatcher is gone: every `...Async` method of NurbsCurve, NurbsSurface and Intersect now returns `promised( () => Class.method( args ) )`, the exe layer is removed, and geom may import only core and eval. The 19 async tests and all 101 tests of test/testGeom.cjs pass unedited.

## Commit (code worktree /Users/mor/dev/nurbs-ts/.claude/worktrees/193-engine-package, branch claude/193-engine-package, not pushed, tracks nothing)

- `deec357` Compute verb's async methods without the upstream dispatcher (#193). Carries Co-Authored-By, Claude-Session, `Tested-Affected: pass, npm run check (902 passing, 0 pending) vs origin/main 8dda6a0` and `Tested-Tree: a4e88821b88ccd569083971e6f3226d0628a3068` (equals `git rev-parse HEAD^{tree}`). The sha is the one after the Tested amend (the commit was `da83f56` before it; the unpushed check printed its line first).

## Results

- Before (HEAD a2623d7): `npx mocha --no-config test/testGeom.cjs -g "async"` 19 passing; whole spec 101 passing.
- After: 19 passing for `-g "async"`; whole spec 101 passing; test/testGeom.cjs not edited.
- `node -e "import('./dist/index.js')..."` (no `Dispatcher`, no `exe` on the module or the default export): exit 0.
- `npm run check` on the clean committed tree: exit 0. Typecheck, layering, lint (47 warnings, 0 errors, cap 50), ratchets ("no gate loosened relative to origin/main"), **902 passing, 0 pending, 0 failing** (about 3 minutes). 897 before, plus the 5 new tests.
- Acceptance: `src/exe/Dispatcher.ts` absent; `git grep '"../exe/' -- src` prints nothing; `grep -c "exe :" scripts/check-layers.mjs` 0; `promised(` count 14 in NurbsCurve.ts, 11 in NurbsSurface.ts, 3 in Intersect.ts; the test-file gate (`git diff --name-only --diff-filter=MDR origin/main...HEAD -- test | grep -v ...`) prints nothing; `git diff --name-only origin/main...HEAD -- examples` prints nothing; `git diff --quiet origin/main...HEAD -- package.json package-lock.json .githooks .github tsconfig.json eslint.config.js .mocharc.cjs examples` exits 0.
- Baseline fixture unchanged since 77ec546 (`git log -1 --format=%H -- test/fixtures/engine-meshes.json`): `git diff --quiet 77ec546 -- test/fixtures/engine-meshes.json` exits 0.
- Mutations (each restored, rebuilt, 5 passing again): `promised` letting a throw escape (`const v = f(); return Promise.resolve(v)`) fails 2 of test/testPromised.cjs; deferring the work with `setTimeout` fails 2; a throwaway `src/geom/Zmut.ts` importing a throwaway `src/exe/X.ts` makes `npm run layers` report `"geom" may not depend on "exe"` (both removed).
- All 11 commits of origin/main..HEAD carry Claude-Session.

## Deviations from Plan

- **[Rule 2 - missing test] test/testPromised.cjs added** (a new file, no existing test touched; not in the plan's files_modified). AGENTS.md asks for a test of new behaviour; `promised` is new. 5 tests: the value is computed before `promised` returns; a throw is a rejection and not a throw at the call; `pointAsync` equals `point` exactly; `closestPointAsync(null)` rejects (its sync twin throws); the built library has no `exe` and no `Dispatcher`.
- **[Rule 1 - Bug, found by the compiler] Two declared result types were wrong** and are fixed to the real types of the eval functions, no cast: `NurbsCurve.closestParamAsync` is `Promise<number>` (was `Promise<Point>`), `NurbsSurface.normalAsync` is `Promise<Point>` (was `Promise<Array<Array<Vector>>>`). The untyped dispatcher hid them; the tests never read the type.
- **Stale build output removed**: `dist/exe/` (gitignored, left by tsc from earlier builds) was deleted so the "no exe" checks read the real build. Not tracked, no git effect.
- Lint warnings fell from 50 to 47 (the dispatcher's `any`s are gone). The cap in package.json was left at 50 because the plan and its verification require package.json unchanged; lowering it to 47 would be a separate small PR.
- Everything else as written. No auth gates, no stubs, no threat flags (T-01-11 accepted as planned; T-01-SC holds: package.json and package-lock.json untouched).

## Issues seen (not fixed here)

- **examples/surfaceIsocurves.html is already broken at origin/main**, and unrelated to src/exe: it loads the vendored upstream bundle examples/js/verb.min.js, sets `verb.exe.WorkerPool.basePath = "js/"` (line 31) and calls `srf.isocurveAsync( u, true )` (line 49). The vendored worker pool then starts `new Worker( "js/verb.js" )`, a file the repository does not hold (`examples/js` has verb.min.js but no verb.js), so its isocurves never arrive. examples/ is untouched by this plan. The owner may want a small issue for it.
- test/testGeom.cjs line 8 still holds a comment `// console.log(verb.exe.WorkerPool.basePath);` (dead upstream text in an existing test; not edited).
- docs/roadmap.md line 58 still says the dispatcher "is replaced by the engine package"; docs/packages.md, docs/architecture.md and README.md follow in Plan 09 (the layer table narrowing needs no note).

## Known Stubs

None.

## Self-Check: PASSED

src/geom/Promised.ts and test/testPromised.cjs exist; src/exe does not; commit deec357 is HEAD of claude/193-engine-package; `git status --porcelain` printed nothing after the amend; every number above was printed by a command run in this session.
