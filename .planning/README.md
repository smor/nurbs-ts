# Planning notes

The GSD notes of the milestones: `PROJECT.md`, `REQUIREMENTS.md`, `ROADMAP.md`, `STATE.md`, and each phase's
research, plans, summaries and handoffs under `phases/`. Only the Markdown is kept on main. The measurements, logs
and pictures the notes cite (timing runs, traces, screenshots, check-page data) are kept, with the notes as they were,
under two tags:

- `archive/m1-phase2-plan`: the branch `claude/m1-phase2-plan` at fc1a648, phases 1, 2 and 4 with all their data;
- `archive/milestone-one-engine-one-view`: the retired milestone branch at e6ece65.

A clone of main alone may not have these tags. Fetch them first, then read a cited file:

```sh
git fetch origin 'refs/tags/archive/*:refs/tags/archive/*'
git show archive/m1-phase2-plan:.planning/phases/02-scene/<file>
```

Workstream `vue-exacte` (`.planning/workstreams/vue-exacte/`): the milestone "Exact view by rays" (#650, GitHub
milestone 7), one phase per slice, beside milestone 1's notes above. Its pictures (the exact view spike drawn by rays)
are on the branch `archive/vue-exacte-harvest` at 2b19e29, on top of the tag `spike/vue-exacte-v1`, under
`.planning/workstreams/vue-exacte/harvest/`; its `ROADMAP.md` links them at that commit
(`git fetch origin archive/vue-exacte-harvest`).

The owner's decision of 2026-12-13 (#355, issuecomment-7675190510): a milestone's phases land on main by pull request
on short branches, each in its own worktree; the planning notes land on main too. A milestone branch only when work
cannot land in safe pieces.
