---
phase: 04-wire-types
plan: 10
subsystem: docs
tags: [docs, formats, wire-types, gates, hand-over, vision-check, pr]
requires: [04-01, 04-02, 04-03, 04-04, 04-05, 04-06, 04-07, 04-08, 04-09]
provides:
  - docs/formats.md "Wire types" with conversion table version 1 and the limits (#217, #176, #218, #219)
  - docs/visual-programming.md and docs/architecture.md describing wire types, values and previews
  - the hand-over comment on #193 (its engine is not on main)
  - every gate passed on the final tree and recorded in its last commit
  - the pull request text (04-PR-BODY.md)
affects: []
tech-stack:
  added: []
  patterns: ["the format's conversion table is copied row for row from Wires.CONVERSIONS and checked by a script", "a hand-over to a parallel phase is a comment the check reads back, not a mention"]
key-files:
  created: []
  modified:
    - docs/formats.md
    - docs/visual-programming.md
    - docs/architecture.md
key-decisions:
  - "Followed D-11 to D-20 and the owner's option (B) of 2026-12-01: docs/formats.md writes the circle outline as z = 0 only, numeric radius and centre, not the older 'a circle in any plane'"
  - "Task 2 took branch 2 (#193's engine is not on main): no engine file, one hand-over comment on #193"
  - "The exact-rail option of #217 is not promised under the name rail: exact (rail already means open or closed on the sweeps)"
requirements-completed: [WIRE-01, WIRE-02, WIRE-03, WIRE-04, WIRE-05, WIRE-06]
duration: about 1 h 50 min
completed: 2026-12-01
status: complete
actuals:
  tokens: 6800
  tasks: 3
  commits: 2
plan_head_before: 2f41c869c82e249a4113b0093577012ed2a6182d
plan_head_after: 92c959ee94cc38a62e362b954504d2746509e669
---

# Phase 4 Plan 10: The format written down, every gate on the final tree, and the pull request text Summary

The wire types, the conversions and their limits are in docs/formats.md, the editor's new behaviour in docs/visual-programming.md and docs/architecture.md; #193's engine is not on main, so the hand-over is a comment on #193 read back with gh; the colour check ran in headless Chrome with vision-deficiency emulation in both themes; every gate passed on the committed tree (1240 passing, 0 pending), whose tree id the last commit records.

## Commits (code worktree `/Users/mor/dev/nurbs-ts/.claude/worktrees/175-wire-types`, branch `claude/175-wire-types`, not pushed)

- `278e9b7` Document wire types: the format, the conversions, the editor and their limits (#175). Task 1: docs/formats.md, docs/visual-programming.md, docs/architecture.md.
- `92c959e` Record the vision-deficiency check of wire colours (#175). Task 3 step 1, the branch's last commit, gated and then amended with the record below. Its trailer paragraph:
  - `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`
  - `Claude-Session: https://claude.ai/code/session_01TCWuGQjmFWkewCyjFZQr18`
  - `Tested-Affected: pass, npm run check (1240 passing, 0 pending), check-ratchets, coverage (96.86% lines, 91.46% branches, 94.65% functions), editor, viewer, playground and docs builds vs origin/main 8dda6a0b20fdbb4714afc4b0119ce21b70171f4b`
  - `Tested-Tree: a28ae6864af75c6aae6fb9090604973c1896b130`, equal to `git rev-parse HEAD^{tree}`.

`278e9b7` was amended once (message only: "checked by a one-line script" in place of "by hand") before any gate ran, after `git fetch origin` and an empty `git branch -r --contains HEAD`. `92c959e` was amended once, after the gates, under the same two conditions (`git branch -r --contains HEAD` printed nothing). `git rev-list --count 2f41c86..HEAD` prints 2 (the ledger in the git dir); the branch has 25 commits over origin/main. Nothing was pushed or force-pushed.

## Task 2: meeting #193

- **Branch decision:** after `git fetch origin main`, `git cat-file -e origin/main:src/engine/Engine.ts` fails ("path does not exist in origin/main"): **branch 2**. origin/main is still `8dda6a0`.
- **Remote check before the step:** `first=$(git rev-list --reverse origin/main..HEAD | head -n 1)`, `git branch -r --contains "$first"` printed nothing, exit 0. No remote ref `origin/claude/175-wire-types` exists.
- **Route:** none. `git merge-base --is-ancestor origin/main HEAD` exits 0 (main is already in the branch), so no rebase and no merge ran. Phase 1's PR #221 is open and not merged; the branch was not rebased onto it.
- **Hand-over comment on #193, posted once** (`gh issue comment 193 --body-file`, body word for word the plan's, written with the Write tool): https://github.com/smor/nurbs-ts/issues/193#issuecomment-7315867936
- **Read-back** (`gh issue view 193 --json state,comments --jq 'select(.state == "OPEN") | .comments[] | select(.body | startswith("Hand-over from #175 (wire types):") and contains("values") and contains("preview") and contains("failure")) | .url' | grep .`) printed the URL above and exited 0; the count of comments starting "Hand-over from #175 (wire types):" is 1; `git diff --quiet origin/main...HEAD -- src/engine docs/engine.md` exits 0 (no engine file on the branch).

## Gate results (on the committed tree, `git status --porcelain` empty before and after)

- `npm run check`: typecheck, layers ("every import in src/ follows docs/packages.md"), lint (50 warnings, 0 errors, cap 50: no new warning), ratchets ("no gate loosened relative to origin/main"), build, mocha: **1240 passing, 0 failing, 0 pending**, 1 min 51 s.
- `node scripts/check-ratchets.mjs origin/main`: "no gate loosened relative to origin/main", exit 0.
- `npm run coverage`: 1240 passing; statements 96.86%, branches 91.46%, functions 94.65%, lines 96.86% (thresholds lines 95, branches 89, functions 91), exit 0.
- `npm run editor && npm run viewer && npm run playground && npm run docs`: exit 0 (editor/dist/index.html 2500 KB, viewer/dist/index.html 1208 KB, playground/dist/index.html 1214 KB, API docs generated).
- `node test/support/wireBaseline.cjs | cmp - test/fixtures/wire-baseline.json`: identical (every existing fixture compiles to the same model, volume and face names). `test/testFormats.cjs` is in the 1240, unedited.
- Per-file counts of the branch's new test files, run alone: testWires 122, testWireValues 37, testWireFixtures 1, testEditorWires 132, testEditorWireComponents 15, testEditorValues 39, testEditorWorkerValues 6, testEditorPreviews 34: 386 in all, so main has 854.
- The plan's verification lines: the Tested-Tree line prints `a28ae6864af75c6aae6fb9090604973c1896b130` and passes (four trailer keys in the one paragraph); every one of the 25 commits of origin/main..HEAD carries `Co-Authored-By: Claude` and `Claude-Session: https://`; `grep -c "^pass, npm run check .* vs origin/main <merge-base>$"` on the Tested-Affected value prints 1.
- `git diff --name-only --diff-filter=MDR origin/main...HEAD -- test` prints nothing; `git diff --quiet origin/main...HEAD -- package.json package-lock.json .githooks .github tsconfig.json eslint.config.js .mocharc.cjs scripts/check-layers.mjs docs/roadmap.md` exits 0.
- The Stability section of docs/formats.md (`## Stability` to `## Using`) is byte for byte origin/main's (`diff` prints nothing).
- Task 1 acceptance greps: `Wire types` 1, `#217` 2, `#176` 2, `Make component takes numbers only from outside` 2 with `issues/218` within 8 lines, `Text travels on wires only to a node's readout` 1, the fixed last sentence "Text has no consumer yet; [#219](https://github.com/smor/nurbs-ts/issues/219) gives it one." 1, `issues/219` within 8 lines of the text limit's title 1 and any other issue there 0; in docs/visual-programming.md `#218` 1, `only to a node's readout` 1, `issues/219` 1, `Solid to mesh` 1, "Curves are not yet wires" 0; every conversion's note is found in docs/formats.md (0 missing, by a one-line node script over `Wires.CONVERSIONS`); `npm run docs` passes.

## The vision-deficiency check (run, with what was seen)

- **How:** headless Google Chrome (the installed app, `--headless=new`, software GL), driven by a script over the DevTools protocol (a scratch script outside the repository): `Emulation.setEmulatedVisionDeficiency` for protanopia, deuteranopia, tritanopia, achromatopsia and none, with `Emulation.setEmulatedMedia` `prefers-color-scheme` light and dark (the tokens `--w-curve`, `--w-placement`, `--bg` were read back each time: `#0a9275`/`#3d24a8`/`#eef0f2` light, `#00d6a3`/`#6a58d6`/`#12161b` dark). Screenshots were looked at by the executor, in the scratchpad (not committed). The browser was closed; no process of mine is left.
- **Pages:** the editor built from this tree (`EDITOR_START`, output in the scratchpad) on (a) a scratch document with a node of every family (number, integer, boolean, domain, point, vector, plane, text, colour, a function curve into a pipe, a line moved, a surface, a box, a moved box, Solid to mesh), three converted wires (`integer -> number`, `point -> vector`, `number -> domain`) and `view.preview` on eight values, all with positions; (b) `test/fixtures/wires/refused.graph.json` as it is. 5 deficiencies x 2 themes for each (40 screenshots, plus canvas and 3D crops of (a)), and (a) with the Port types list open in both themes under none, deuteranopia and achromatopsia.
- **Seen:**
  - Normal vision, both themes: the five families are clearly different (orange numbers, indigo placement, teal curves, grey-blue solids, raspberry text and colour); chips, tags and the list read.
  - Every type could be told by its label (the tag after the port's name, the chip on a converted or failed wire, the names in the Port types list), in all eight combinations. No type depended on colour alone.
  - By colour alone, as the UI spec's tables predicted: light, protanopia: placement (blue) and text-and-colour (slate blue) look alike; light, deuteranopia: curves and text-and-colour are both grey; light, tritanopia: numbers and text-and-colour are both reddish (salmon against crimson); dark, protanopia and deuteranopia: curves (pale) come close to numbers (gold) and to the grey of text-and-colour; dark, tritanopia: placement and solids are both slate; achromatopsia, both themes: numbers, placement, curves and text-and-colour are the same grey, the solids a lighter one with a wider wire.
  - The refused wire (`refused.graph.json`) is read through its chip "x point -> solid", its row "x Point (p) gives a point" and the BAD pill under achromatopsia (light) and tritanopia and achromatopsia (dark), not through red.
  - The 3D previews (curves olive or beige against the blue placement glyphs, light and dark, under protanopia and deuteranopia) are told apart.
- **Not seen:** a selected wire, a hovered preview and its card, a wire being dragged, the thinnest margins under each simulation checked pixel by pixel, and anyone with a colour vision deficiency. The owner's look at the two check pages (plan 04-09) was approved on 2026-12-01 and is separate.
- Recorded in docs/visual-programming.md in the colour line (commit `92c959e`) and in the PR text.

## Deviations from Plan

**1. [Instruction of this run] The #176 comment was NOT posted.** The plan's Task 1 posts one comment on #176 naming the revolve-outline limit; this run's rule 3 allows the #193 hand-over as the one outward action. #176 has no comment (checked: `gh issue view 176 --comments | grep -c -i revolve` prints 0), so the plan's two #176 acceptance lines (one comment starting "From #175", word for word) do not hold yet. The orchestrator should post it, word for word:

```
From #175 (the owner's decision, 2026-11-30, https://github.com/smor/nurbs-ts/issues/175#issuecomment-7288882042): profile/revolve outlines and the sweeps' sections keep their JSON outline and take no curve wire yet; listed here as the owner asked; written in docs/formats.md.
```

then `gh issue view 176 --json comments --jq '.comments[].body | select(startswith("From #175"))' | cmp - <(printf '%s\n' "<that text>")` exits 0. The component limit (D-15) and the text limit (D-16) are not listed on #176.

**2. [Instruction of this run, narrowing D-20] No "a circle in any plane".** The plan's acceptance `grep -c "in any plane" docs/formats.md` is superseded: the owner's option (B) of 2026-12-01 narrowed it. docs/formats.md says a circle wired into `outer` is taken only drawn in z = 0, built at its own radius (faces `{id}.bottom`, `{id}.top`, `{id}.outer.0`, exact volume), with a numeric radius and centre; a tilted circle, a parallel one and an expression radius (a number node included) are refused by name; a circle turned 180 degrees about x is refused (float residue in its plane; run and confirmed on this tree). `grep -c "drawn in z = 0"` prints 1. The help sentence quoted in the plan ("a circle in any plane ...") no longer exists in the code; docs follow the code.

**3. [Instruction of this run] No `rail: "exact"`.** #217's title and example use `rail: "exact"`, but `rail` is the released open/closed choice on the sweeps. docs/formats.md and docs/visual-programming.md say the option needs a name free on all three nodes and promise no name. The owner may want to retitle #217.

**4. [Formatting] The text limit's last sentence is on its own, indented line inside its list item** (two spaces), not an unindented line, so the list does not break; the fixed-string grep finds it whole, and its title and link sit within 8 lines of each other with no other issue link in them.

**5. [Placement] "Wire types" sits between "Sweeps" and "Outputs"** (after the paragraph "A wire is ..."), which is where the wires paragraph already was; "after Nodes" in the plan, since Nodes, Profiles and Sweeps are one stretch.

**6. [Interpretation] The colour check used scratch pages.** The plan names `types.graph.json`; it has no `view.nodes`, so the automatic layout stacks nodes over each other. A scratch document with a node of every family, positioned, and the refused fixture as it is were used instead; the Port types list was opened on the first. `types.graph.json` itself was not opened in the emulation.

**7. [Process] Branch name.** The pre-commit assertion of the agent definition allows only `agent-*` branches inside a worktree; this run directs commits to `claude/175-wire-types`, as for Plans 01 to 09. No protected branch was touched.

**8. [Process] Stray scratch directory.** One `Write` went to a mistyped scratchpad path (`/private/tmp/claude-502/-Users-mor/dev/...`); the file and its directory were removed with `/bin/rm`. Nothing in any repository was affected.

## Pull request text

At `/Users/mor/dev/nurbs-ts/.claude/worktrees/m1/.planning/phases/04-wire-types/04-PR-BODY.md`: starts "Fixes #175", the reading chosen with each decision's link, Changes, Method, Tests with counts and the vision check, Migration (none), Not in the repo (the #193 comment with its URL; the #176 comment, which the orchestrator posts first), the overlap with #193 (branch 2), the checklist and the known limits with #217, #176, #218, #219 and #222.

## Stale in docs/roadmap.md (not edited, for the owner's own PR)

- Line 49, the table row "Wires | numbers and solids only | typed wires (#175), lists and lacing (#176)": #175's half is now done once this merges.
- Line 50, "Lint | 50 warnings under a cap of 60": the cap in package.json is 50 (pre-existing, not this phase's).
- The roadmap names none of #217 (exact rails), #218 (typed component inputs), #219 (a consumer for text) or #222 (the editor's hyphen reference), which this phase's limits link; they could join their milestones' tracks.

## Known Stubs

None. (docs/visual-programming.md and docs/formats.md name each limit and link its issue; no placeholder remains.)

## Threat Flags

None. T-04-13: every count above comes from commands run on the committed tree in this session, with `git status --porcelain` empty before and after; the vision check is written as run, with what was not seen. T-04-17: the hand-over was read back before posting (0 existing), posted once through `--body-file`, and read back after (1, with the URL). T-04-18: the branch is unpushed (no remote contains any commit), the two amends are of unpushed commits, nothing was rebased or force-pushed. T-04-SC: `git diff --quiet origin/main...HEAD -- package.json package-lock.json` holds; no package added.

## Self-Check: PASSED

- Files found: docs/formats.md, docs/visual-programming.md, docs/architecture.md (code worktree); 04-PR-BODY.md and this file (milestone worktree).
- Commits `278e9b7` and `92c959e` are ancestors of HEAD on `claude/175-wire-types`; the hand-over comment is read back (1).
