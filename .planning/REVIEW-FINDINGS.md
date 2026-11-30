# Review findings: milestone 1 plans, phases 1 and 4

Reviewed 2026-11-30 against `milestone/one-engine-one-view` at `62d0198` and `origin/main` at `8dda6a0`.
Read-only: nothing was edited, committed, pushed or commented.

**Verdict: blocking findings (2).** Everything else checked holds; the notes below are not blocking.

## Blocking

### B1. Phase 1 has no plan for #175's `values` if phase 4 lands first

* **Where:** 01-02 (`Protocol.ts`, `PROTOCOL_FIELDS`), 01-05 (the editor onto the engine).
* **What is wrong:** phase 4 only covers one landing order. 04-07 adds a `values` field to the replies of `editor/worker.ts`,
  and 04-10 branch 2 leaves a hand-over comment on #193 for the other order. But no phase 1 plan reads that comment or
  mentions `values`. 01-05 rewrites `editor/worker.ts` to "a worker whose only work is `Engine.serve`". Its must-have
  lists a closed set of fields: "pos, idx, face, names, normal, refine, deviation, ms, volume, faces, verdict, nodes,
  params, looks, shelf, off, part, error, data, triangles". `grep -n -i "values\|#175" 01-05-PLAN.md` finds nothing.
* **Failure scenario:** #175 merges first. Phase 1 rebases, and 01-05's `Engine.serve` worker replaces the worker that
  sent `values`. Every phase 1 check still passes, since they compare meshes, STL bytes and the 23 editor tests. The
  editor then silently loses its curve and point previews and readouts. Phase 4's own check never runs again.
* **Fix:** add a precondition to 01-02 and 01-05. If `git cat-file -e origin/main:test/testWireValues.cjs` succeeds
  (#175 on main), the engine's replies carry `values` as `Graph.values` gives them, `PROTOCOL_FIELDS` names it, and
  `test/testEditorWorkerValues.cjs` (from #175) passes through `EngineClient`. In other words, phase 1 runs 04-10's
  branch 1 check itself. Derive 01-05's field list from the `editor/worker.ts` on the rebased base, not from a fixed list.

### B2. NURBS curves on wires are only tested at degree 1

* **Where:** 04-03, Task 2 (curve kinds into pipes and sweeps).
* **What is wrong:** 04-03 compiles a NURBS literal into model expressions. It picks the knot span per sample, writes
  the basis as polynomials and supports weights. The only NURBS case tested is `poly`, a degree-1 literal with knots
  `[0, 0, 1, 2, 3, 3]`, where every basis function is linear. Degree 2 and above, weights, interior multiple knots and
  span selection at a knot value are never exercised. The definition of done asks for a numerical test of new behaviour.
  The roadmap's closing test for milestone 2 is "one curve wired into a pipe and a sweep".
* **Failure scenario:** a wrong basis polynomial for p ≥ 2, or a weight applied to only the numerator, passes every test
  of phase 4.
* **Fix:** add two cases checked against the kernel's own evaluator (`Eval.rationalCurvePoint`), an independent path,
  at every sample within 1e-12:
  * a rational quadratic circle (9 points, knots with double interior knots, weights √2/2) fed into a closed sweep, also
    compared with `curve/circle`'s ring;
  * a cubic non-rational curve with a sample landing exactly on an interior knot.

## Known open points from the brief

1. **04-10's accepted warning:** confirmed, it's covered. The automated verify fails on fewer than 4 passing or any
   "failing" line, and the acceptance runs each of the four named tests on its own (`-g "curve's preview"` and the
   others). A renamed or deleted test is caught by acceptance, not by verify. That is enough if the verifier runs the
   acceptance lines, which the GSD workflow does.
2. **An integer through Make component counts as a number:** consistent with conversion table version 1 (integer to
   number is implicit and lossless). It doesn't reinterpret D-15. Not blocking. Mention it in the PR as planned.
3. **A transform's input row changes look:** this can be avoided, so the owner should confirm. 04-05 draws the input row
   as the generic geometry port even when `of` holds a solid. Only the output row follows its input. If the input row
   also followed what is wired (the solid dot and the label "solid" when `of` is wired), every existing document would
   look exactly as before, and D-12 would still hold. Suggested: make the input row follow what is wired, as the output
   row does, and show the generic look only when nothing is wired.
4. **Manifold test on `one-by-one-2`:** honest. `docs/booleans.md` (line 384) records `one-by-one-4` and `-6` as having
   four open edges, and phase 7 (#66) owns them. Optional: add a test that asserts the current limit (open edges > 0 on
   `one-by-one-4`), so the fix in phase 7 has to flip it and the limit can't be forgotten.
5. **Estimates:** low confidence, as stated. AGENTS.md's "twice its estimate" stop rule applies. Nothing to change.
6. **No issue for a text consumer:** open it now and link it from the limit in `docs/formats.md`, as #217 and #218 were.
   "A later issue" with no number is a limit nobody owns.
7. **507 probe (01-09):** correctly gated behind a blocking owner checkpoint, and ENG-09 stays open. Not checked:
   smor/507 isn't reachable from this session.

## Non-blocking notes

* **Looks are checked against a re-implementation (01-01).** The baseline's `looks` digest is computed by
  `engineHash.cjs` copying `editor/worker.ts`'s mapping of faces through `r.faceNames`, not from the worker's real reply.
  01-05's `testEngineEditor.cjs` runs the real worker, but only for STL files. Suggested: have that test also compare the
  worker's `looks` reply with the baseline digest. AGENTS.md: "tests read the real output, never … retyped from the
  code".
* **No visual check of phase 4 by the owner.** Phase 1 builds before and after pages for a side-by-side look. Phase 4,
  which changes what the editor shows, has manual `<test>` steps but no blocking checkpoint. Suggested: one
  `checkpoint:human-verify` at the end of 04-09 with the two fixture documents in both themes.
* **Extrude `outer` and planarity (04-04).** It accepts a `curve/circle` on a tilted plane but refuses "a curve off
  z = 0". Say exactly which kinds must be planar and in which plane, so the refusal can't hit a valid tilted literal.
* **`rail` naming (04-01):** correct that #217 needs a free name. The released `rail` choice (open or closed) can't take
  "exact" without dropping closed and exact together. Keep the note in `docs/formats.md`.

## Checked against the code (all hold at `8dda6a0`)

* 19 fixture documents (5 + 3 + 5 + 5 + 1) and 23 editor tests (5 + 7 + 4 + 7).
* 14 + 11 + 3 `Dispatcher.dispatchMethod` calls, and only `geom` imports `exe`.
* The dispatcher already runs on the calling thread, so `promised()` keeps its behaviour.
* The layer table's rows, the coverage thresholds 95/89/91, and `maxLintWarnings` 50.
* `docs/booleans.md` line 384, and `test/test507.cjs` builds `one-by-one-2`, `-4` and `-6`.
* The owner's decisions on #175: the comments of 2026-11-30 match D-11 to D-17 as the plans quote them.

## Not checked

* The schema `$defs` counts (113, 128), the line references into `Graph.ts`, `04-UI-SPEC.md` in detail, and 04-02,
  04-06, 04-08 and 04-09 beyond their must-haves.
* Nothing was run. No build or test ran in this review.
