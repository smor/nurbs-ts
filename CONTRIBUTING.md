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
4. `npm run gate:fast` must pass before the push, and `npm run gate:full` on main the night after. There is no CI on
   GitHub: the gates run on the machine that makes the change, and the nightly run adds the demos, the apps, the API
   docs and coverage (`npm run coverage`, which fails below its thresholds). Run `npm run apps` or `npm run coverage`
   yourself before a change that may break or lower them.

## Pull requests

Work is delivered as small, stacked pull requests. Each PR has one purpose and a passing gate, and its description
explains the method, with a reference when there is one.

## Gates

Every gate runs locally, on the machine that makes the change; GitHub runs none. A pull request's description
reports the gate's result with its counts.

| Gate | Where |
|---|---|
| Strict type check | pre-commit hook, `npm run gate:fast`, nightly `npm run gate:full` |
| Layering | pre-commit hook, `npm run gate:fast`, nightly `npm run gate:full` |
| Lint, with a warning cap | pre-commit hook, `npm run gate:fast`, nightly `npm run gate:full` |
| No gate loosened | pre-push hook, `npm run ratchets`, nightly `npm run gate:full` |
| Fast tests (untagged, and `@slow` of the touched specs) | `npm run gate:fast` |
| Full test suite, no `.only` | pre-push hook (`npm run check`), nightly `npm run gate:full` |
| No untagged test of 5 s or more (3 s or more is tagged `@slow`) | nightly `npm run gate:full` (`check-slow`) |
| Coverage thresholds | `npm run coverage`, nightly `npm run gate:full` |
| Demos, apps, API docs build | `npm run apps`, nightly `npm run gate:full` |

The thresholds are ratchets: the lint cap and the list of files exempt from the determinism rule only shrink,
coverage thresholds and compiler strictness only grow. When you improve a number, tighten its gate in the same
pull request so the gain is kept.

A test that asserts how long an operation took takes its budget from `test/support/perf.cjs`. The budget applies only
when `NIGHTLY=1` (the nightly run). In the everyday gate a busy machine makes a run slow,
not red, and the test still checks its geometry.

### Hooks

`.githooks/pre-commit` runs the type check, the layer check and lint (a few seconds). `.githooks/pre-push` runs
`npm run check`. `npm ci` installs them through the `prepare` script; to install them by hand, run
`git config core.hooksPath .githooks`. Use `--no-verify` only for a work-in-progress commit you will not push.

### Branch protection (maintainer)

The hooks are what binds a change before it leaves the machine; GitHub only makes sure `main` moves by pull request.
`main`'s ruleset ("main moves only by pull request", kept in `rulesets/` of smor/.github):

- Require a pull request before merging. While there is one maintainer, set required approvals to 0: GitHub
  counts whoever's account pushed the commits (including an agent working through that account) as the author,
  and an author cannot approve their own pull request. With a second reviewer, require one approval and review
  from Code Owners (`.github/CODEOWNERS`).
- No required status checks: no workflow runs on GitHub, so a required check would never report.
- Block force pushes and deletions, for administrators too.
