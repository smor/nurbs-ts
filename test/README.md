# Tests

Mocha specs in `test/*.cjs`, run against the build in `dist/`, in parallel (`.mocharc.cjs`). Each test states a
geometric property and checks it numerically (AGENTS.md, "Definition of done").

## Two levels

The tests run at two levels, so that the everyday gate stays under two minutes and nothing is left untested.

| Level | Command | When | What runs |
|---|---|---|---|
| Fast | `npm run gate:fast` | before every push, and for every job workbench lands | layers, lint, ratchets, `audit:tools`, the build, every test not tagged `@slow`, and the `@slow` tests of the spec files the change touches |
| Full | `npm run gate:full` | every night, on a quiet machine, and before a release | typecheck, layers, lint, ratchets, `audit:tools`, the build, every test with the wall-clock budgets on (`NIGHTLY=1`), `check-slow`, `npm run apps` (the demos, the apps and the API docs), and the suite again under coverage |

`npm run check` still runs every check and every test in one go.

### `@slow`

A test that takes 3 seconds or more ends its title with ` @slow`. The fast level runs it only when the change
touches its spec file, or a source file `src/**/X.ts` whose name `X` the spec file names as a word (for example a
change to `src/solid/BrepBoolean.ts` runs the `@slow` tests of every spec that names `BrepBoolean`).
`node scripts/gate-fast.mjs --list` prints which spec files a change pulls in, without running them. Every `@slow`
test runs every night.

The tag is kept honest by numbers, not by hand: the nightly run writes a mocha JSON report (`out/test-report.json` by
default, or `--report <path>`), and `npm run check-slow -- <report>` fails when an untagged test took 5 seconds or more.
A test's time varies by up to half between runs, so the failure sits above the 3-second tagging line: the untagged
tests between 3 and 5 seconds are listed, not failed. It also lists the `@slow` tests that now take under 0.3 seconds
and could lose the tag.

On 2026-11-30, on four cores: the full suite is 854 tests in about 5.5 minutes; 63 of them are `@slow` and take 81% of
the CPU time; the other 791 run in about 80 seconds.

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
  true, errors thrown as strings, `!` assertions, unsafe `any`). On 2026-12-11, 813 problems are held in
  `eslint-suppressions.json`, ESLint's own bulk suppressions: a new problem fails `npm run lint`, and so does a fixed
  one until its entry is pruned with `npx eslint --prune-suppressions`. Never add to the file with `--suppress-all`.
- **`npm run audit:tools`** (`scripts/audit-tools.mjs`), in `gate:fast`, `gate:full` and `check`:
  - the compiler flags `tsconfig.json` does not turn on yet, counted per file with `tsc` (2026-12-11:
    `noUncheckedIndexedAccess` 9205, `exactOptionalPropertyTypes` 37, `strictPropertyInitialization` 10). When a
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

### Running one spec

```
npm run build && npx mocha --no-config --timeout 60000 test/testFillet.cjs -g "box"
```

`-g @slow` or `-g @slow --invert` picks one level within a spec.
