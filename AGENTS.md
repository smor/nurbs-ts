# Working on this repository

These rules apply to everyone who changes this code: people, Claude, Copilot, Codex or any other agent. They
are short on purpose. Read them before your first change, and read `docs/architecture.md` for the layer you touch.

<!-- smor/.github:shared:start -->
## Shared rules (from smor/.github; edit them there, not here)

### The ledger is git and the issues
- State lives in git and in GitHub issues and PRs, never only in a session. A session starts by
  reading the repository's `AGENTS.md`, the issue it works on, and the git log. It leaves what the
  next session needs in a commit, an issue comment or a committed note.
- What has been checked is derived from what is committed (a check record, a trailer), not from a
  cache on one machine or from memory.
- A decision of the owner is written into the issue with its date: "**The owner's decision,
  2026-11-29:** …". It is then a rule, and the work cites it.

### Issues
- An issue says what was **seen** (with the case and the date), **why** it matters, what is
  **wanted** as a numbered list, the **tests** that prove it, and its **acceptance**: a command or
  check that passes when it is done. The issue forms in smor/.github ask for these. An agent
  writing an issue through the API uses the same headings.
- Labels move the work (the dispatcher in smor/workbench reads the same names):
  - `ready-for-agent`: fully specified, no open question. An agent may build it now.
  - `needs-author`: an agent asked a question in a comment and waits for the owner. Ask one
    question, in one line, and stop.
  - `blocked`: waits on another issue or an outside event, named in a comment.
  - `request`: asked by another project. The requester's own check closes the loop (below).
- Labels that keep knowledge, and never mean "build it" (a dispatcher must skip them):
  - `research`: a question being studied, with its sources and findings.
  - `inspiration`: something seen elsewhere worth remembering.
  - `experiment`: tried and measured, with the result written down.
  - `parked`: a good idea deliberately not built yet. It says when to revisit it ("revisit when
    …").

  An issue with one of these never gets `ready-for-agent`, and no agent starts work on it, even
  if both labels are there. To build from it, open a new issue that links it.
- Don't start work on an issue without `ready-for-agent`, unless the owner asked for it in words.
- Every issue has a **Size**, under its own heading (the forms ask for it):
  - `small`: one PR. The short path: a branch, the change, the gate, a PR. No GSD.
  - `milestone`: planned in phases with GSD. GSD is for milestones only. Its phases land on main by
    PR, each on a short branch in its own worktree, each passing the gate, as soon as it is ready;
    work not finished yet stays out of sight (not in a menu, behind a switch). A `milestone/<name>`
    branch only by exception, when the work cannot land in safe pieces; then main is merged into it
    every week and it lives as short a time as it can.

### One writer per change
- One job, one branch, one worktree, one writer. Parallel work goes across jobs, never inside one.
- Never work in the main checkout while other work lands there. An untracked file written in main
  can block a landing.
- Branches are named for the job (`fix/…`, `claude/…`, or the repository's own scheme).
- **Nothing reaches main without a pull request**, for agents and for the owner alike: no direct
  push, no bypass. A line (507's, workbench's) lands through a landing PR that workbench opens and
  merges once its required checks pass; a GSD milestone lands phase by phase, by PR. A commit
  that is only on one machine is not landed. The undo is `git revert`, also by PR.

### Gates decide, not the model
- Every repository has one gate command, named in its `AGENTS.md` (and in `workbench.json`,
  `gate`, once it uses smor/workbench). Run it before asking for a
  review and before a PR. Report its real result with counts ("111 tests pass, 1 skipped"), and
  say plainly what was not run.
- Test what lands: the gate runs on the tree that is committed, not on a working tree with other
  work or scratch in it.
- Tests read the real output (the built part, the evaluated surface, the rendered page), never
  constants retyped from the code or a function checked against itself.
- Never skip, disable or loosen a test, a gate or a hook to get green (`--no-verify` included). A waiver is written down with its
  reason, where the reviewer will judge it.

### Stop and ask
Report back with a one-line question instead of guessing when the change:
- goes against a recorded decision of the owner, or changes what the owner sees (a layout, an API,
  a public name);
- needs a change to shared code that other jobs or other repositories use;
- goes past twice its estimate.

Label the issue `needs-author` and park the job.

### Review
- A fresh reviewer, not the builder, reads the diff and the issue. Its job is to find what is
  wrong, not to approve.
- The verdict is **pass**, or **blocking findings**, each one concrete. The builder fixes them; the
  reviewer then looks again only at what it flagged.
- The builder says plainly when its job is done ("built"). A green check alone is not a report:
  the builder may still be working.
- An agent never merges a PR. The owner merges; the only exception is workbench's landing PRs,
  which merge by themselves once their required checks pass (code decides, not the model).

### Commits
- Subject: what changed, in plain words, with the issue or job it serves: `(#12)`, `Fixes #12`,
  `smor/<repo>#12`, or a job trailer (`Task:`, `Workbench-Job:`). The `commit-msg` hook refuses a
  commit that names none. Body: why, what was seen,
  and what the tests cover. Then **one** trailer paragraph, so `git interpret-trailers` reads all
  of them.
- Trailers every repository understands (the names smor/workbench writes and reads):
  - `Co-Authored-By:` and `Claude-Session:` on agent commits;
  - `Tested-Affected: pass, <what ran> vs <base> <sha>` and `Tested-Tree: <tree id>`: the gate's
    result and the exact tree it ran on. A landing compares `Tested-Tree` with the tree it would
    land, and re-tests when they differ;
  - `Workbench-Job:`, `Task: smor/<repo>#<n>`, `Agent-Run:` and `Model:` (the AI model) on a job
    run by workbench;
  - a repository's own trailers carry its prefix (507: `Speedrun-*`, which workbench still accepts).
- `git log --grep=Claude-Session` (or `--grep=Agent-Run`) answers "what did the agents do";
  reverting a run's commits undoes it.

### Pull requests
- Title: what the PR does for the owner, in plain words.
- Body, in this order (the PR template has it): `Fixes #n` and the reading chosen; **Changes**;
  **Tests**, with what ran and the counts; **Migration** when existing state needs a step; **Not
  in the repo** for anything changed outside git (a local prompt, a launchd agent).
- One PR does one issue or one tight group of findings from the same run. Say when it overlaps
  work owned by another thread or job.

### Waiting on another project
- Work that waits on another repository is written down, not remembered: a `request` issue in the
  provider's repository, and an entry in the requester's sentinels list (`sentinels/waiting.json`,
  run by `pnpm 507 sentinels` today and by smor/workbench's `sentinels` later).
- The request names an **acceptance** probe that the requester runs against the provider's build.
- A closed issue is only a heads-up. The work counts as ready when the probe passes on the build
  the requester really uses.

### What holds these rules
Rules that matter are enforced, not only written here. From hardest to softest:
1. **GitHub**: the ruleset "main moves only by pull request" on every repository, with no bypass
   (`rulesets/` and `scripts/rulesets.sh` in smor/.github). A repository's required checks sit
   in the same place.
2. **Git hooks**, in `.githooks/` (core.hooksPath): `commit-msg` refuses a commit that names no
   issue or job; `pre-push` refuses a push to main. They bind every agent and person on the
   machine, Claude or not. The shared ones live in `.githooks/smor/`, synced from smor/.github.
3. **Claude Code**: `.claude/settings.json` denies bypassing them (`--no-verify`, force push,
   changing core.hooksPath, merging a PR, editing `.githooks/` or the settings themselves). On
   the owner's machines, a guard from smor/dotfiles (`~/.claude/hooks/repo-guard`) also stops
   a session from writing to or committing in another repository's checkout.
4. **This file**: the why, and everything a check can't see.

An agent never loosens a rule that holds it. When one is in the way, stop, say which and why,
and label the issue `needs-author`.

### Writing for the owner
- The owner reads from a phone, often hours later. Lead with the result or the question. Use plain,
  full sentences; name files and commands exactly; keep the evidence (a path, a count, a picture)
  next to the claim.
- No secrets, tokens or machine caches in commits, issues or PRs.
<!-- smor/.github:shared:end -->

## Definition of done

A change is done when all of these hold:

1. `npm run gate:fast` passes locally before the push (layers, lint, ratchets, build, every test not tagged `@slow`
   and the `@slow` tests of the specs the change touches), and `npm run gate:full` (every check and test, the apps, coverage)
   passes on main the following night. A red night is fixed first, before new work. See `test/README.md`.
2. New behaviour has a test that states a geometric property and checks it numerically, for example "the
   fillet meets both faces with G1 continuity to 1e-6" or "the union is a closed 2-manifold of genus 0".
   A test that only checks that something "returns a result" is not enough.
3. Solids that the change can produce are checked for manifoldness (`Makeable`, or `manifold-3d` in tests).
   Manifold output is a hard requirement: never weld, snap or merge vertices to hide a gap or a crack. Fix the
   geometry instead.
4. Public API has TSDoc, and the method has a reference (author, title, venue, year) in a comment when it comes
   from the literature.
5. `docs/` is updated when behaviour, limits or layering change. Known limits are written down, not hidden.

## Ratchets: these only move one way

| Gate | Where | Rule |
|---|---|---|
| TypeScript strictness | `tsconfig.json` | Flags may be added, never removed |
| Lint warnings | `config.maxLintWarnings` in `package.json` | The cap may go down, never up |
| Coverage | `coverage` script in `package.json` | Thresholds may go up, never down |
| Layering | `scripts/check-layers.mjs` | Allowed imports may be narrowed; widening one needs a note in `docs/packages.md` |

If a gate blocks you, fix the code. Do not lower a threshold, raise the cap, add `eslint-disable`, `@ts-ignore`,
`as any`, `.only` or `.skip` to get past it. If a gate is genuinely wrong, change it in its own pull request
and explain why.

## Code conventions

- **Exact geometry first.** NURBS are to meshes what vector graphics are to bitmaps: keep working on the exact
  surfaces and curves for as long as possible. A mesh is an output (display, printing, an analysis that needs
  one) or a search aid (seeds, bounding volumes, ray tests), never the model's truth. Do not build an operation
  on a mesh when it can be built on the surfaces, and never turn a mesh back into the model's geometry. When an
  operation has to fall back to a mesh for now, say so in its documentation as a limit, with the exact way it
  should be done.
- **Layers.** Imports point down: core → eval → geom / solid → recipes → view. `npm run layers` enforces the
  table in `scripts/check-layers.mjs`. The mesh files (`TriMesh`, `MeshBVH`, `Makeable`) stay independent of
  NURBS so they can become their own package.
- **Nulls.** Write `T | null` (or an optional `x? : T`) when a value can be missing. Never assign `null` to a
  value typed `T`.
- **Tolerances.** Functions that compare lengths take an explicit `tol` and pass it on. No new magic epsilons;
  when a constant is needed, name it and say what it measures.
- **Determinism.** No `Math.random` in `src/`, with no exemptions (ESLint enforces it, and `npm run ratchets`
  refuses a file newly exempted from the rule). Where an algorithm only needs to avoid a symmetric split, use
  `core/Jitter.ts`, which draws a repeatable value from its inputs.
- **Numerics.** Prefer formulations that stay well conditioned (for example the collinear-normal equations in
  `SurfaceLoops`) over damping or retries. Say in a comment why a formulation is stable.
- **Unused things.** Delete dead code rather than commenting it out. Unused parameters that a signature needs
  start with `_`.
- **Dependencies.** The runtime depends on `cdt2d` and on its own exact in-circle predicate (`robust-in-sphere`,
  which `eval/Cdt` calls when its floating-point filter cannot decide). Adding a runtime dependency needs a reason
  in the pull request.

## Workflow

- Small, stacked pull requests, each with one purpose. Fill in this repository's pull request template (it
  replaces the shared one) and start its body with `Fixes #n`.
- Work for another repository (507's requests) arrives as a `request` issue and is built here, in this
  checkout's own sessions, by PR. A session of another repository never edits this checkout.
- Commit messages say what changed and why, in the imperative.
- **Spike branches** (#607, from the workshop #606): the owner prototypes on a `spike/<subject>` branch. Its commits
  cite the spike's issue like any commit, but `pre-commit` and the push gate skip it, so it is cheap to commit and
  push. A spike is never merged: Claude harvests it (#609), and its work reaches main by ordinary gated pull requests.
- Run one spec while iterating: `npm run build && npx mocha --no-config --timeout 60000 test/testFillet.cjs -g "box"`.
  `.mocharc.cjs` otherwise runs every spec.
- The tests run at two levels (`test/README.md`): `npm run gate:fast` in under two minutes before a push, and
  `npm run gate:full` every night (the whole suite, about 6 minutes on four cores, then coverage, about 30). A test
  that takes 3 seconds or more ends its title with ` @slow`; `npm run check-slow` on the nightly report fails at 5.
  Slow suites take their time budget from `test/support/budget.cjs`, which scales it under coverage only.
- **The owner checks behaviour, not code** (#278, `docs/check-pages.md`). The owner is the product owner and judges
  what a change does; the gates and a fresh reviewer agent judge the code. Before building, the issue gets a section
  "How you'll check it" (what to open, what to do, what to see, in plain words), and the owner approves it before work
  starts. Every pull request links a check page made with `npm run check-page` on its commit: the parts it affects
  before and after (in 3D where there is geometry), the numbers that matter with what changed highlighted, what was
  not checked, the gate counts and the reviewer's verdict. When something must run locally, it is one command on the
  page. A change with nothing visible says so, and its page shows that nothing visible changed. A question to the
  owner is a decision about behaviour (the options, with a recommendation), never "is this code right?".
- **Technical work lands on `agents`** (#666, the owner's decision of 2026-12-20). An issue labelled `auto` has
  nothing the owner would look at: no change in the editor, the apps, a layout, a public name or API, or a recorded
  decision. Only the owner sets `auto` (with `ready-for-agent`); an agent writing an issue may propose it in the
  text. Such an issue gets no pull request of its own and no check page, and needs no "How you'll check it": its
  branch starts from `origin/agents`, passes `gate:fast` and a fresh reviewer (`Reviewed: pass, <model>` trailer),
  is merged into `agents` with `git merge --no-ff`, gated again on the merged commit, and pushed (the pre-push hook
  gates it once more). Each cloud run first merges `origin/main` into `agents` when main moved. One standing pull
  request, `agents` → main, lists what `agents` holds and needs no check page; only the owner merges it, always
  with a merge commit (a squash makes `agents` conflict with main afterwards). Never rebase or force-push `agents`;
  the undo is `git revert` on it. Every issue without `auto` keeps the path above: its own pull request to main, a
  check page.
- **CodeRabbit on request** (the owner's decision of 2026-12-17). CodeRabbit reviews only a pull request labelled
  `coderabbit`, once; the owner sets the label. Suggest it, with its reason, on the pull request's second line and in
  the check page's texts (`"coderabbit"`), for kernel numerics, an intersection, a Boolean or a fillet, a tolerance, a
  gate, or a change you are unsure of (`docs/check-pages.md`, "CodeRabbit, suggested at the top").
- `npm run review-threads -- --pr <n>` lists the open CodeRabbit threads on a labelled PR.
- **No slowdown stays** (#371, the owner's decision of 2026-12-14). No change may make an edit slower, and a slowdown
  is never accepted, only fixed. It is proven after merge, every night: the night job times main against the last timed
  night's main, after `gate:full`, on the editor samples whose code changed (`npm run speed:nightly`), and a slower row
  opens a `perf` issue; the fix is a follow-up pull request or a revert. A pull request's check page no longer needs
  the speed band, and does not wait for the speed table. `gate:fast` prints a quick speed reading for a change under
  `src/` or `packages/`, which never blocks (`docs/check-pages.md`, "Speed is proven every night").

## For AI agents in particular

- Follow this file over any habit or default of yours.
- Do not claim a check passed unless you ran it and saw it pass in this session. Quote failures as they are.
- Do not change a gate, a hook, CI or this file as a side effect of another task.
- When a task conflicts with these rules, stop and say so instead of working around them.
