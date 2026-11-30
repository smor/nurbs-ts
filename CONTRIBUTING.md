# Contributing

## Setup

```
npm ci
npm run gate:fast  # the everyday gate: layers, lint, ratchets, build, the tests not tagged @slow (under two minutes)
npm run check      # typecheck, layer check, lint, ratchets, build and the full test suite
```

`npm ci` also points git at the hooks in `.githooks/` (see below). Contributors of every kind, people and AI
agents alike, follow [AGENTS.md](AGENTS.md): the definition of done and the rules that keep the baseline.

Node 20 or later. The runtime dependencies are `cdt2d` and its exact predicate `robust-in-sphere`. `manifold-3d` is a dev dependency that independently
checks that solids are valid manifolds.

## Everyday commands

| Command | What it does |
|---|---|
| `npm run build` | `tsc` → `dist/` (ES modules, declarations, source maps) |
| `npm run typecheck` | strict type check without emitting |
| `npm run layers` | checks that every import points down the layer table in `scripts/check-layers.mjs` |
| `npm run ratchets` | checks that no gate was loosened relative to `origin/main` (or a base given as argument) |
| `npm run lint` | ESLint (`eslint.config.js`). Warnings are capped: the cap may go down, never up |
| `npm test` | build, then every mocha spec in `test/` |
| `npm run gate:fast` | the everyday gate: layers, lint, ratchets, build, every test not tagged `@slow`, and the `@slow` tests of the specs the change touches (`test/README.md`) |
| `npm run gate:full` | the nightly gate: every check, every test with the wall-clock budgets on, `check-slow`, then coverage |
| `npx mocha --no-config --timeout 60000 test/testFillet.cjs -g "box"` | one spec file, filtered by test name (after a build) |
| `npm run coverage` | tests with c8 coverage, mapped back to `src/` (`coverage/index.html`); fails below the thresholds |
| `npm run docs` | API reference with TypeDoc → `docs/api/` |
| `npm run viewer` / `npm run playground` | build the single-file web apps |

## Making a change

1. Read `docs/architecture.md` for the layer you are touching, and keep imports pointing down
   (`docs/packages.md`).
2. Write the test first. State the geometric property you guarantee, such as "the fillet meets both faces with G1
   continuity to 1e-6", and check it numerically.
3. Keep tolerances explicit: take a `tol` and pass it on.
4. `npm run gate:fast` must pass before the push, and `npm run gate:full` on main the night after
   (`test/README.md`, "Two levels"). Run `npm run coverage` before a change that may lower coverage.

## Pull requests

Work is delivered as small, stacked pull requests. Each PR has one purpose, and its description explains the method,
with a reference when there is one, and says what ran with the counts.

## Gates

The gates run on the machine that makes the change: CI on a pull request only reads what they recorded.

| Gate | Every change | Every night (`npm run gate:full`) | CI |
|---|---|---|---|
| Strict type check | pre-commit hook; `npm run build` in `gate:fast` | yes | release tags, on demand |
| Layering | pre-commit hook, `gate:fast` | yes | release tags, on demand |
| Lint, with a warning cap | pre-commit hook, `gate:fast` | yes | release tags, on demand |
| No gate loosened (ratchets, against `origin/main`) | `gate:fast` | yes | |
| Fast tests: untagged, and `@slow` of the touched specs | `gate:fast` | | |
| Every test, no `.only`, wall-clock budgets on | | yes | release tags, on demand: Node 20, 22, 24 |
| No untagged test of 5 s or more (3 s or more is tagged `@slow`) | | `check-slow` | |
| Coverage thresholds | | yes | release tags, on demand, Node 22 |
| Demos, apps, API docs build (`npm run apps`) | | yes | release tags, on demand |
| A workbench job's commits carry a passing `Tested-Affected` and their `Tested-Tree` | `wb commit` writes them | | `trailers`, on every pull request |

The thresholds are ratchets: the lint cap and the list of files exempt from the determinism rule only shrink,
coverage thresholds and compiler strictness only grow. When you improve a number, tighten its gate in the same
pull request so the gain is kept.

A test that asserts how long an operation took takes its budget from `test/support/perf.cjs`. The budget applies only
when `NIGHTLY=1` (the nightly run, and CI's test jobs on release tags). In the everyday gate a busy machine makes a run slow,
not red, and the test still checks its geometry.

### Hooks

`.githooks/pre-commit` runs the type check, the layer check and lint (a few seconds). `.githooks/pre-push` runs
`npm run check`. `npm ci` installs them through the `prepare` script; to install them by hand, run
`git config core.hooksPath .githooks`. Use `--no-verify` only for a work-in-progress commit you will not push.

### Branch protection (maintainer)

The hooks can be skipped; the trailers check cannot. Protect `main` on GitHub with a ruleset (smor/.github's
`rulesets/`):

- Require a pull request before merging. While there is one maintainer, set required approvals to 0: GitHub
  counts whoever's account pushed the commits (including an agent working through that account) as the author,
  and an author cannot approve their own pull request. With a second reviewer, require one approval and review
  from Code Owners (`.github/CODEOWNERS`).
- Require one status check: `trailers`. It reads the commits' trailers in a few seconds and needs no build.
  Workbench's landing pull requests merge by themselves once it passes.
- Block force pushes and deletions, and apply the rules to administrators too.
