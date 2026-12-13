# Re-review: what the first review flagged

Re-reviewed 2026-12-01: `milestone/one-engine-one-view` at `74c9253`, against my first review of `62d0198`.
Read-only: nothing was edited, committed, pushed or commented, and nothing was built or run.

**Verdict: pass.** Both blocking findings are fixed, and every point the owner acted on is in the plans.

## Blocking findings

### B1. Phase 1 dropping #175's `values`: **fixed**

I traced each landing order. The editor no longer loses its previews silently in any of them:

| When #175 lands | What catches it | Where |
|---|---|---|
| Before 01-02 | Step 0 rebases. The result and the shelf summary carry `values`, `PROTOCOL_FIELDS` names it, and the test "carries #175's wire values" must pass | 01-02 lines 33, 143-151, 263; 01-03 |
| Between 01-02 and 01-05 | 01-05's Step 0 runs again, and `workerFields.cjs --check` runs the old and new workers on the same requests. It exits 1 on any dropped field, so the field list is no longer written by hand | 01-05 |
| While 01-05 or 01-06 runs (states A, B, C) | 01-06 ports `testEditorWorkerValues.cjs` to `EngineClient` and lands it in the same commit as the new worker. A git check enforces that one commit (01-06 line 245) | 01-06 |
| After 01-06, before the push | 01-09 re-runs the precondition on the final tree. It fails if origin/main holds `testWireValues.cjs` and the branch doesn't | 01-09 lines 32, 139-151, 179 |
| After the push, while the PR is open | No rebase or force-push: #193 gets `needs-author` with one question (01-09 lines 149-151). Separately, the rebase hits a conflict in `editor/worker.ts`, and #175's own test drives the old worker through `self.onmessage`, so `npm run check` fails loudly rather than silently | 01-09; the owner's comment on #193 |

The test-file exception is recorded as the owner's dated decision on #193 (issuecomment-7294211438), and the waiver goes
in the commit and the PR. That follows AGENTS.md ("a waiver is written down with its reason").

### B2. NURBS only tested at degree 1: **fixed**

04-03 Task 2 now covers all three cases I named:

* **A wrong basis for degree 2 or more:** `nurbs_circle` (degree 2) and `cubic` (degree 3) are compared at every sample
  with `Eval.rationalCurvePoint` to 1e-12. Their samples are also checked on geometry independent of `Eval`: radius 15
  and z = 0 to 1e-12, and equal to `curve/circle`'s ring at the knots and span midpoints.
* **A weight only in the numerator:** mutation (1) moves the span midpoints to radius 12.8, 2.2 mm off. The circle test
  fails.
* **A span error at a knot:** mutation (2) hits the zero-length span at the double knots, giving 0/0. The circle test
  fails.

The cubic's samples land exactly on its knots 1, 3 and 4, and the plan explains why the cubic alone can't catch a span
error (C2 continuity). The plan also says a mutation that fails no test means the tests are wrong. That is the right
rule.

## Points the owner acted on: all in place

* **D-18, the transform's input row (04-05, `04-UI-SPEC.md`):** the row follows what is wired, and released rows look
  unchanged. I counted 52 transform nodes in the 19 fixture documents, as 04-05 says.
* **`one-by-one-4` pinned (01-03):** the test asserts open edges and manifold-3d's refusal, citing
  `docs/booleans.md` and #66.
* **Text consumer:** #219 ("Graph: text gets a consumer", open) is linked from the limit (04-10).
* **Looks (01-05):** `testEngineEditor.cjs` compares the real worker's `looks` reply with the baseline digest.
* **Owner's visual check (04-09):** a blocking checkpoint with two documents in both themes, before 04-10.
* **D-20, extrude `outer` (04-04):** a rule by kind. A circle is taken in any plane, a NURBS curve only in z = 0, and
  other kinds are refused.

## New, not from the first review (not blocking)

* **The handoff between 01-05 and 01-06 is uncommitted.** In state A, 01-05 ends with an uncommitted working tree that
  01-06 picks up, checked by a status and sha256 record. It is guarded, but a crash or a stray edit between the two plans
  leaves work that exists only on one machine. Run 01-05 and 01-06 back to back in one sitting, and don't start other
  work in that worktree in between.
* **The open-PR window relies on someone noticing.** If #175 merges while #193's PR is open, the conflict and the gate
  fail loudly, but nothing posts the `needs-author` question on its own. Whoever rebases the PR should run 01-09's
  precondition check again.
* **01-05 grew to 527 lines.** The owner already accepted the size warning, but the hand-off logic is now the most
  complex part of the phase. If 01-05 runs past twice its estimate, AGENTS.md's stop rule applies.
