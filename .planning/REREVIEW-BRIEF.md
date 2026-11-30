# Re-review brief: what the first review flagged

For the reviewer of `.planning/REVIEW-FINDINGS.md`. Written 2026-12-01.

## Your job

Look again **only at what you flagged**: the two blocking findings, B1 and B2, and the points of your review that the
owner acted on. This is not a new review (AGENTS.md: "the reviewer then looks again only at what it flagged").

For each item below, decide whether it is **fixed** or **still blocking**. For a blocking one, give concrete evidence:
a plan and line, a command and its output. New problems you notice in passing go in a short separate list, marked
"new, not from the first review".

**Rules:** read-only. Do not edit, commit, push or comment. Write your verdict to `.planning/REREVIEW-FINDINGS.md`, or
return it as text.

**Where:** `/Users/mor/dev/nurbs-ts/.claude/worktrees/m1`, branch `milestone/one-engine-one-view`, commit `74c9253`
(also on GitHub). Your first review was against `62d0198`. `git diff 62d0198 74c9253 -- .planning/` shows every
change.

## Blocking findings

### B1. Phase 1 had no plan for #175's `values` if phase 4 lands first

What changed:
* **Precondition, 01-02 Step 0 and 01-05 Step 0.** After `git fetch origin main`, the plans test
  `git cat-file -e origin/main:test/testWireValues.cjs`. If #175 is on main, the engine's result replies (01-02) and
  shelf summary (01-03) carry `values`, and `PROTOCOL_FIELDS` names it.
* **Field list taken from the code, 01-05.** The list of reply fields is derived from the replaced worker, not
  written by hand. `test/support/workerFields.cjs --check` runs the worker of the rebased base and the new worker on
  the same requests, and exits 1 on any dropped field.
* **Port of #175's test, new plan 01-06.** `test/testEditorWorkerValues.cjs` is ported to `EngineClient` and 04-10's
  branch-1 check runs. Three cases:
  * **A:** #175 is on main when 01-05 runs. 01-05 hands over uncommitted work, recorded in `01-05-handoff.status`
    and `.sha256` and compared by a check that can fail.
  * **B:** #175 lands later. The plan rebases onto main and amends, only after an unpushed check passes.
  * **C:** #175 is not on main. Nothing changes, and a check says so.

  A git check enforces that the worker change and the port land in one commit.
* **Owner's exception, on #193 (issuecomment-7294211438):** the ported file is the only test file edited, and only
  when #175 is on main.

Look at: `01-02-PLAN.md`, `01-03-PLAN.md`, `01-05-PLAN.md`, `01-06-PLAN.md`, `01-09-PLAN.md` (the final re-check).
Does your failure scenario still happen in any order? That scenario: #175 merges first, phase 1 rebases, and the
editor silently loses its previews.

### B2. NURBS curves on wires were only tested at degree 1

What changed in `04-03-PLAN.md`, Task 2:
* **`nurbs_circle` into `nurbs_ring`:** a rational quadratic circle (9 control points, knots
  `[0,0,0,1,1,2,2,3,3,4,4,4]`, weights alternating 1 and √2/2) wired into a closed sweep. Every sample is checked
  against `Eval.rationalCurvePoint` to 1e-12, and the ring is also compared with `curve/circle`'s ring.
* **`cubic` into `cubic_tube`:** a non-rational cubic (knots `[0,0,0,0,1,3,4,4,4,4]`) wired into a pipe, sampled at
  u = i/2, so that samples land exactly on the knots 1, 3 and 4. Checked against the same evaluator to 1e-12.
* **Two mutation runs:** weights applied in the numerator only, and the span set one lower at an interior knot. Each
  must make the circle test fail.

Does a wrong basis for degree 2 or more, a half-applied weight, or a span error at a knot now fail a test?

## Points the owner acted on

| Your point | What the owner decided | Where |
|---|---|---|
| 3. A transform's input row changes look | **Avoided** (D-18): the input row shows what is wired; the generic look only when nothing is wired; the UI spec has a dated amendment | `04-05-PLAN.md`, `04-UI-SPEC.md` (generic-port section), #175 |
| 4. Manifold test on `one-by-one-2` | **Pinned**: a test asserts `one-by-one-4` still has open edges and that manifold-3d refuses it, citing docs/booleans.md and #66 | `01-03-PLAN.md` |
| 6. No issue for a text consumer | **Opened #219**, and the limit in docs/formats.md links it (D-19) | `04-10-PLAN.md`, #219 |
| Looks checked against a re-implementation | 01-05's test compares the real worker's `looks` reply with the baseline | `01-05-PLAN.md` |
| No visual check of phase 4 by the owner | A blocking `checkpoint:human-verify` at the end of 04-09: two documents, both themes | `04-09-PLAN.md` |
| Extrude `outer` and planarity | A rule by kind (D-20, recorded on #175): a circle in any plane, a NURBS curve only in z = 0, other kinds refused as not drawable | `04-04-PLAN.md` |

Points 1, 2, 5 and 7 needed no change; you judged them fine or advisory.

## Also changed since your review (so you know, not for re-review)

* **Paths:** every planning path a plan uses from its code worktree is absolute. The code worktrees have no
  `.planning/` folder, because `.planning/` isn't on main.
* **Before rewriting history:** an unpushed check runs before any rebase or amend. There is never a force-push.
* **Commit trailers:** every plan uses AGENTS.md's commit trailers. The last commit of each gated plan carries
  `Tested-Affected` and `Tested-Tree`, and a check compares `Tested-Tree` with `HEAD^{tree}`.
* **Plan counts:** phase 1 now has 10 plans (01-06 is new; the later plans are renumbered). Phase 4 has 10.
* **Accepted warning:** 01-05, 01-06 and 01-03 are long plan files. The owner accepted this, and it is in
  `STATE.md`.
