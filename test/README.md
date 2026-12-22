# Tests

Mocha specs in `test/*.cjs`, run against the build in `dist/`, in parallel (`.mocharc.cjs`). Each test states a
geometric property and checks it numerically (AGENTS.md, "Definition of done").

The workspace packages (`packages/*`, #319) keep their specs in `packages/<name>/test/*.cjs`, run against the package's
own `dist/`. Both gates run them with the library's (`scripts/specs.mjs` lists the files), and so does a plain
`npm test`; `npm test -w packages/<name>` builds and runs one package's alone.

## Two levels

The tests run at two levels, so that the everyday gate stays under two minutes and nothing is left untested.

| Level | Command | When | What runs |
|---|---|---|---|
| Fast | `npm run gate:fast` | before every push, and for every job workbench lands | layers, lint, ratchets, `audit:tools`, the build, the editor's type check when a file under `editor/` changes (below), the tests not tagged `@slow` of the spec files the change can reach (below), and the `@slow` tests of the spec files the change touches |
| Full | `npm run gate:full` | every night, on a quiet machine, and before a release | the build first (#463), then typecheck, the editor's typecheck (`typecheck:editor`), layers, lint, ratchets, `audit:tools`, every test with the wall-clock budgets on (`NIGHTLY=1`), `check-slow`, `npm run apps` (the demos, the apps and the API docs), and the suite again under coverage |

`npm run check` still runs every check and every test in one go.

**Workers** (#658). Both levels, `npm test` and the coverage run use the same number of mocha workers, set in one place,
`test/support/workers.cjs` (read by the gates and by `.mocharc.cjs`): on a Mac, its performance cores (`sysctl -n
hw.perflevel0.physicalcpu`, called as `/usr/sbin/sysctl`); elsewhere, or on a Mac that does not answer it, the logical cores less one, mocha's own
default. Inside the test processes (mocha and its workers, not the gates' build and apps steps), `GOMAXPROCS=2`, so that the esbuild a spec starts to bundle an app uses at most 2
threads. Why: mocha's default counts a Mac's efficiency cores as full ones (9 workers on an M5 with 4 performance and 6
efficiency cores), and each worker's esbuild took every core; one `gate:fast` loaded the owner's Mac to 38 on
2026-12-20, and tests failed for the load. The gates print the count first (`gate:fast: 4 workers (the performance
cores, hw.perflevel0.physicalcpu), esbuild 2 threads in each`). To time the gate at another count, set it by hand:
`GATE_WORKERS=6 npm run gate:fast`.

smor/workbench runs both levels from `workbench.json`: `wb commit` runs `gate:fast` on exactly the tree it commits
and records the result in the `Tested-Affected` and `Tested-Tree` trailers, and `wb nightly` runs `gate:full` on
main's tip at 23:30 (fetched first and tested as `origin/main`: the main checkout's local `main` goes stale), in its own worktree, with the report in `.cache/workbench/nightly/` (a red night raises a notification on the Mac, or through ntfy when `notify` is set).
Once `gate:full` has finished, the same night job runs the speed table on that commit (`npm run speed:nightly`, #371):
it times main against the last timed night's main on the editor samples whose code changed, on a quiet machine, and a
slower row opens a `perf` issue. Speed is proven there, not before merge (`docs/check-pages.md`, "Speed is proven every
night"). For a change under `src/` or `packages/`, `gate:fast` ends with a quick speed reading of the samples it
touches, which never fails the gate and is stopped at 120 s.
Install the night job once per machine with `npm run nightly:install` (`wb schedule --install`); `npx wb schedule --print` shows it first.
The job runs in a login shell (`zsh -l` on a Mac), which reads `~/.zprofile` but not `~/.zshrc`: `node` and `npx` must be
on the PATH set there, or the night fails at once with `command not found` (507's night jobs did, from 2026-11-30).

### What the pre-push hook tests

`.githooks/pre-push` runs the shared check (nothing is pushed to main), then hands git's lines to
`scripts/push-gate.mjs` (#340), which vouches for the commit each pushed ref points to (its tip, not every commit
below it, as for a PR), not for the folder that is checked out:

- a commit whose `Tested-Tree:` trailer names its own tree (what `wb commit` writes from its gate run), `HEAD`
  included: it passed on exactly that tree, and is not run again (the owner's decision of 2026-12-13 on #340, extended
  to `HEAD` the same day). Nothing runs in place then, so what lies beside `HEAD` in the working tree does not matter;
- `HEAD` without such a trailer, with nothing beside it in the working tree: `gate:fast` runs in place. A tracked
  change or an untracked file beside `HEAD` (ignored files, such as `dist/`, do not count) refuses the push and is
  named, since `gate:fast` would test it and the push does not send it: commit it, or `git stash -u`;
- any other commit (`git push origin other:branch`, or a landing that `wb land` retested on a newer main, which keeps
  the old trailer): `gate:fast` runs on it in a scratch worktree, after its own `npm ci --prefer-offline` and a build (a link to this
  checkout's `node_modules` would lead the workspace packages back here), and the worktree is removed afterwards;
- an annotated tag counts by the commit it names; a delete (`git push origin :branch`) sends no tree and is not tested.

A red gate on any of them refuses the push, and so does Ctrl-C (the scratch worktree is still removed). So a green push
vouches for the tree at the tip of every ref that left the machine, a `Tested-Tree:` trailer being taken on trust: the
hook checks that it names the commit's own tree, not that a gate really ran on it.

Known limit (the owner's decision, 2026-12-13): the scratch worktree is not a sandbox. Its `npm ci` (with the
packages' install scripts), its build and its `gate:fast` are the pushed commit's own code, and they run with your
access: your environment (minus `GIT_*`), your files, your network and your tokens. Removing the worktree does not undo
what they did. That is the same as checking the commit out and running `npm ci && npm run gate:fast` yourself, so push
only commits you would run: your own or your agents' work, not an unread branch fetched from someone else.

### What the fast level runs

The quick steps (layers, lint, ratchets, `audit:tools`, the build) always run. A change that names a file under
`editor/` (changed, added or deleted) also runs the editor's type check, `npm run typecheck:editor` (`tsc --noEmit -p
editor`, about 3 s), before the tests, and an error fails the gate (#604; the owner's decision of 2026-12-18): esbuild
builds the editor without checking its types, and `npm run typecheck` reads `src/` only, so three type errors in
`editor/main.tsx` once passed `gate:fast` and were found by a review (#602). The gate prints `editor type check: yes (n
files under editor/)` or `no (…)`, and its `wb-summary` line ends with `editor types` when it ran. A change to `src/` alone
can break the editor's types too (a renamed export): the nightly `gate:full`, which runs the check every night, finds it. The untagged tests are chosen by what
changed since the merge base with `origin/main` (#337), each changed file by its case:

| The file | The specs that run |
|---|---|
| a spec file (`test/*.cjs`, `packages/*/test/*.cjs`) | that spec |
| docs: Markdown anywhere, `docs/**`, an image outside a `src/` folder | none, except a spec that writes the file's path as a quoted string (`testScene` reads `'docs/scene.md'`; a bare path in a comment does not count; a quoted one in a comment does, which only runs a spec too many) |
| a package's file (`packages/<p>/**`) | the specs of `<p>` and of the packages that depend on it (by their manifest, or by their sources naming `@nurbs-ts/<p>` in any form), and every spec that names `@nurbs-ts/<p>` or one of those; every spec when the library's `src/` names `<p>` or one of those, since a library spec then reaches it through `dist/` |
| a library module `src/**/X.ts` (#567), except `src/index.ts` | the specs that reach it: those that write, as a word, a name that `X` or a module importing it (directly or through others) exports, read from `src/`'s import graph with TypeScript's parser; those that load `dist/<path>.js` of such a module, or a package whose sources do; and every spec whose reach cannot be decided (below) |
| an editor file a spec bundles (#567) | the specs whose esbuild bundles include it (the bundle's metafile lists its inputs), and those that reach the editor without naming its files (below) |
| anything else: `src/index.ts`, a deleted module, an editor file in no spec's bundle (`editor/dev.mjs`, `editor/build.mjs`), `scripts/**`, `test/support/**`, `package.json`, the lock file, a `tsconfig*.json`, `.mocharc.cjs`, `eslint.config.js`, an unknown file | every spec |

The specs of all the changed files run together, and one file of the last row runs everything: an unknown file means
"run everything", never "run nothing". So does a branch with no change at all. The gate prints the case it chose, for
example `docs only: 0 specs`, `package sketch: 3 specs`, `spec, docs: 1 spec`, `src: 65 specs` or `everything (src/index.ts): 127 specs`, and the same
words go into its `wb-summary` line (the `Tested-Affected` trailer). `node scripts/gate-fast.mjs --list` prints the
choice, untagged and `@slow`, without running anything; when the choice is not "everything", it names under it, for
each spec, the changed file that pulled it in (`testGeom.cjs <- src/geom/EllipseArc.ts`). Inside a package, `npm test -w packages/<p>` builds that
package and what it references when they are stale (`tsc -b`), and runs that package's specs only. The nightly
`gate:full` still runs every spec.

How a spec's reach is read (#567, `scripts/spec-reach.mjs`). Text is searched, not code, so a name in a comment
selects a spec: one spec too many, never one too few. A spec reaches every module of `src/`, and runs for any change
there, when its code is not all on the page or a name could be built at run time: it (or a helper it requires) loads a
path that is not a literal, uses `child_process`, `worker_threads`, `vm` or `esbuild`, names the package as
`nurbs-ts/…`, writes `src`, `dist` or `build` as a path segment in a string, loads `dist/index.js` other than by
`var lib = require(…)` (or `….default`, or `var { A, B } = require(…)`), or uses the library object other than as
`lib.Name` (`lib[…]`, `lib.ns[…]`, or `lib` passed along). A src/ file that imports a workspace package (`nurbs-ts/sketch`)
imports the library modules the package loads by their `dist/` path. On 2026-12-20, 67 of the 127 specs are undecided,
so a change to a leaf module such as `src/geom/EllipseArc.ts` runs 68 specs, and one to `src/core/Jitter.ts`, which 80
modules import, runs 124. A spec reaches the editor files it names ('editor/x.ts', or `path.join(…, 'editor', 'x.ts')`) and every input
of their bundles; one that names the editor otherwise (a folder, the app's name) or loads code another way, as above
but esbuild, reaches every editor file. A change to `editor/values.ts` runs 48 specs.

Limits of that reading: a spec that keeps a namespace in a variable of its own (`var geom = lib.geom`) and indexes it
(`geom[name]`), or passes `lib.geom` along, is not seen as dynamic. A helper's static `import … from` (in an `.mjs`
helper) is not followed, only `require(…)` and `import(…)`. An apostrophe earlier on a line (`/* it's */`) can hide a
string from the search. The editor's entries are bundled with esbuild for the browser; an entry that fails to bundle
(today `editor/main.tsx` and `editor/components.ts`) makes its specs reach every editor file. The specs that bundle or run scripts (the 64 above) could be narrowed further
by reading their bundles' metafiles too.

A limit: a doc counts as read by a spec only when the spec writes its whole path from the repository's root in quotes.
A spec that builds the path in pieces (`path.join(ROOT, 'docs', 'scene.md')`) or relative to itself
(`'../docs/scene.md'`) is not found, and a change to that doc alone would run none of its tests. Write the path whole.

### `@slow`

A test that takes 3 seconds or more ends its title with ` @slow`. The fast level runs it only when the change
touches its spec file, or a source file `src/**/X.ts` whose name `X` the spec file names as a word (for example a
change to `src/solid/BrepBoolean.ts` runs the `@slow` tests of every spec that names `BrepBoolean`). A package's source
file `packages/<p>/src/**/X.ts` is looked for in the package's own specs and in the specs that name `@nurbs-ts/<p>` only,
so that a generic name such as `index` does not pull in the library's.
A spec that draws (#195) also names the paths that reach its drawing, on a line of its own:
`// gate:fast draws: editor/ viewer/ scripts/check-page/` (root-relative prefixes, separated by spaces; a spec may have
several such lines). A changed, deleted or renamed file that starts with one of them runs that spec's `@slow` tests, so
a change to an app, the check page's tools or the drawing adapter cannot skip the drawing tests: an app's file name is
not a word such a spec writes, and the word search alone would miss it.
A slow spec that does not draw may name such paths the same way when the word search cannot find what it
depends on (`packages/sketch/test/testGoldenSolves.cjs`: the sketch and constraints sources, #680).
`node scripts/gate-fast.mjs --list` prints which spec files a change pulls in, without running them. Every `@slow`
test runs every night.
When the editor's type check or the untagged tests fail, the fast level does not start the `@slow` tests (#659): its
verdict is already red, and the extra run would only load the machine. It prints
`gate:fast: @slow tests not run: an earlier step failed`, and its `wb-summary` line says so. Fix the red tests and run
the gate again to see the `@slow` ones; `gate:full` still runs every test and reports every failure.

The tag is kept honest by numbers, not by hand: the nightly run writes a mocha JSON report (`out/test-report.json` by
default, or `--report <path>`), and `npm run check-slow -- <report>` fails when an untagged test took 5 seconds or more.
A test's time varies by up to half between runs, so the failure sits above the 3-second tagging line: the untagged
tests between 3 and 5 seconds are listed, not failed. It also lists the `@slow` tests that now take under 0.3 seconds
and could lose the tag. The night runs `check-slow` whenever the every-test step wrote its report, red or green (#657):
a failed test is in the report with its time, so a red night does not hide a slow untagged test. Only a run stopped
before it wrote a report leaves `check-slow` not run.

On 2026-11-30, on four cores: the full suite is 854 tests in about 5.5 minutes; 63 of them are `@slow` and take 81% of
the CPU time; the other 791 run in about 80 seconds.

### The drawing specs need Google Chrome (#195)

The specs that draw (the apps and the drawing adapter, in headless Chrome on WebGL 2) get their browser from
`test/support/chrome.cjs`, the way the check page's pictures do (`scripts/check-page/screens.mjs`): `CHROME` when it is
set, else the newest Chrome Headless Shell in Puppeteer's or Playwright's cache (`npx @puppeteer/browsers install
chrome-headless-shell@stable --path ~/.cache/puppeteer` installs one). It runs with `--use-angle=swiftshader
--enable-unsafe-swiftshader`, so WebGL 2 is drawn on SwiftShader, in software, and the pixels do not depend on the
machine's GPU. When no Chrome is found, or `CHROME` names a path that does not exist, a spec that needs it fails with
"Google Chrome is needed by this spec and was not found …: install it, or set CHROME to its path (test/README.md)". It
never skips: a machine without Chrome cannot pass a drawing test it did not run. In a container that runs as root,
Chrome also needs `--no-sandbox`: point `CHROME` at a two-line script that adds it. `test/testChrome.cjs` tests the
helper.

The drawing specs today: `packages/draw-three/test/testDrawThree.cjs` (the adapter beside the frozen copy of main's
drawing: the wall bracket with its picks and a lit face, a pottery vessel in its looks, every kind of preview, the same
picture twice) and `test/testAppsDraw.cjs` (each app's real build beside main's drawing: the editor's wall bracket; the
viewer through its shadings, stripes, fields and a 40-pixel grid of picks on four examples; three playground samples,
one made for a machine), and `test/testPreviewDraw.cjs` (#497: the GPU preview of the batten bracket fixture beside the
exact part's view mesh, by depth and normal per pixel; `PREVIEW_SPEC_OUT=<dir>` writes its pictures, which the check page's band reads), and the live panel of
`test/testCheckPagePreview.cjs` (#497: the check page's GPU preview band, driven by its sliders). All are `@slow`; their
`// gate:fast draws:` lines bring them into `gate:fast` when the drawing changes. `DRAW_SPEC_OUT=<dir>` writes their
pictures and differences there.

`test/testRayDraw.cjs` and `test/testRayShelfDraw.cjs` read two more variables, for a run by hand on a real GPU and never set by a gate:
`RAYS_GPU=1` opens Chrome with the device's own GPU (`--enable-gpu`) instead of SwiftShader, and `RAYS_SHELF_ALL=1`
makes the shelf's coverage spec (testRayShelfDraw) compare all 73 of the pottery's pots instead of two of three. `tools/exact-view/shelf.cjs
--coverage` sets both (#650, slice 6).

### Wall-clock budgets

A test that asserts how long an operation took takes its budget from `support/perf.cjs`. The budget applies only when
`NIGHTLY=1`; in the everyday gate a busy machine makes a run slow, not red, and the test still checks its geometry.
Time budgets of slow suites scale under coverage (`support/budget.cjs`).

### Strictness counts

`npm run audit:strictness` counts, in the parsed sources of `src/`, the signs of hidden failures and silent
adjustments (#297, part of the routine in #296):

- **tolerance literals**: numeric literals with 0 < v ≤ 1e-3 written in place, outside `src/core/Constants.ts` where
  named tolerances live (AGENTS.md, "Tolerances");
- **silent catches**: a `catch` that neither rethrows nor reads the error it caught, so the failure and its reason
  are lost;
- reported only, to be sorted by hand: `return null` statements and calls to `clamp…` functions.

The first two are ratchets: `npm run ratchets` (in both levels) fails when either is higher than on the merge base
with `origin/main`, and `check-ratchets` fails when that check is taken out of the script. On 2026-12-11 they stood
at 459 and 11. Like the other ratchets, the check passes with a note when `origin/main` is not there (run
`git fetch` first). `--json` prints the counts and the files for other tools.

### What the standard tools find

What the usual TypeScript tools find is held to today's level and may only fall (#299, part of #296):

- **typescript-eslint `strict-type-checked`** on `src/` (the rules that read the types: conditions that are always
  true, errors thrown as strings, `!` assertions, unsafe `any`). On 2026-12-11 (with the scene work of #194), 960 problems are held in
  `eslint-suppressions.json`, ESLint's own bulk suppressions: a new problem fails `npm run lint`, and so does a fixed
  one until its entry is pruned with `npx eslint --prune-suppressions`. Never add to the file with `--suppress-all`.
- **`npm run audit:tools`** (`scripts/audit-tools.mjs`), in `gate:fast`, `gate:full` and `check`:
  - the compiler flags `tsconfig.json` does not turn on yet, counted per file with `tsc` (2026-12-11:
    `noUncheckedIndexedAccess` 9526, `exactOptionalPropertyTypes` 37, `strictPropertyInitialization` 10). When a
    flag reaches 0 the script asks for it to be turned on, and the compiler then holds it;
  - import cycles in `src/` from dependency-cruiser (`.dependency-cruiser.cjs`, `npm run cycles` shows them): 12;
  - knip (`knip.jsonc`): unused files, exports, types and dependencies. It must find none.

  The counts are in `quality-baseline.json`. A count above it fails; a count below it fails too and asks for
  `npm run audit:tools -- --update`, so an improvement is recorded and can't be lost.

The tools need a newer Node than the library: Node 20.19 or later on the 20 line, 22.13 or later on the 22 line, or
24 and later (knip and dependency-cruiser 17 refuse the others), while the library itself runs on Node 20 and later
(`engines` in `package.json`). The gates are run on those versions.

`check-ratchets` refuses a change that raises any count in `eslint-suppressions.json` or `quality-baseline.json`
against `origin/main`, or that takes `audit:tools` out of `gate:fast` or `check`.

### Fixtures, not samples

The editor's samples (`editor/samples/`, listed in `editor/samples.ts`) are for people: they may be added, changed or
removed without touching a test. No spec reads `editor/samples/*.graph.json` (the owner's decision on #623,
2026-12-19). A spec that needs one of those documents reads its frozen copy in `test/fixtures/samples/`, and the
baselines (`test/fixtures/engine-meshes.json`, `test/fixtures/wire-baseline.json`) name the copies. A fixture moves only
on purpose: its baselines are regenerated by their recorders, and the commit says why. Only the specs about the gallery
itself read `editor/samples.ts`: `testEditorSamples`, which checks that every sample is a valid graph document, and the
speed tools, which bundle it.

### Running one spec

```
npm run build && npx mocha --no-config --timeout 60000 test/testFillet.cjs -g "box"
```

`-g @slow` or `-g @slow --invert` picks one level within a spec.

### When a run hangs

A gate ends red with the failure; it never hangs (#272). Two things hold that:

* **The cause, fixed.** Under `--parallel`, mocha 10.7 sends each finished test back from its worker with the test's
  `err` (`Test#serialize`) and walks that error's enumerable properties to make it sendable, with no check for a
  reference cycle: only the event's own error goes through `breakCircularDeps`. should.js's `AssertionError` holds a cycle
  (`err.assertion.params.assertion` is `err.assertion`), so every failed should.js assertion made the worker spin for
  ever, and the run printed nothing more and never ended. A plain `Error` or a `node:assert` failure did not hang, and
  neither did the size of the values compared nor a MessagePort left open: those were what made the hangs look
  random. The root hooks in `test/support/gateHooks.cjs` (loaded by `.mocharc.cjs` and by the gates' own runs) make the
  property that leads back non-enumerable after each test, so the error is sent with its message, actual, expected and
  diff. It was seen on 2026-12-02 in four runs (#264's branch three times, #228's merge once); each failure was an
  ordinary should.js assertion.
* **A watchdog, for any other cause.** `scripts/mocha-watchdog.mjs` runs the suite for `gate:fast` and for `gate:full`
  ("every test" and "coverage"). A run that prints nothing and finishes no test for 10 minutes (`IDLE_LIMIT_MS`, the longest
  budget a test declares; times
  `COVERAGE_SLOWDOWN` under coverage) is stopped with its workers. The gate prints the failures the run had recorded, lists the spec
  files that had not finished, runs each of them on its own without `--parallel` (where it prints its failure, or is
  named as hanging on its own too), and fails. The root hooks write each finished test to the file named by
  `GATE_PROGRESS`, which is how the watchdog tells a parallel run that is working (a spec file prints only when all of
  it is done) from one that hangs. If a spec's own `afterEach` fails, mocha skips the root hook after it, so that test's
  error keeps its cycle and can still hang the run: the watchdog catches it then, as any other hang. A signal that ends
  the gate (Ctrl-C, SIGTERM, SIGHUP) is passed on to the run's process group, and the group is killed when the gate
  exits, so a stopped gate leaves no mocha behind. Until a run first prints text or finishes a test, mocha is still
  starting, and the start-up has its own limit (`startMs`, the same 10 minutes by default): the watchdog's tests use a
  1.5 s quiet limit, which a busy machine's mocha start-up went past (#309).

`test/testGateWatchdog.cjs` runs the fixture specs of `test/fixtures/gate/` (a should.js failure, one on a large
Float32Array, one that leaves a MessagePort open, a test that never ends, one that passes a test then never ends, a file that
loads slowly and one that never loads) under the watchdog.
