# Review brief: milestone 1 plans, phases 1 and 4

For a fresh reviewer session. Written 2026-11-30.

## Your job

Review the GSD plans for **phase 1 (#193, engine package)** and **phase 4 (#175, wire types)** before any of them is
executed. You are not the builder. Look for what is wrong, not for reasons to approve (AGENTS.md, "Review").

Your verdict is **pass**, or **blocking findings**, each one concrete: the plan and task, what is wrong, the evidence
(a line, a command and its output, an issue comment), and what would fix it. Separate blocking findings from
non-blocking notes.

**Rules for this review:**
* Read-only. Do not edit plans or source, do not commit, push, comment on issues or open PRs.
* Write your findings to a new file `.planning/REVIEW-FINDINGS.md` in the same worktree, or return them as text.
* Do not run anything that writes outside a scratch directory.
* Quote failures as they are. Say plainly what you did not check.

## Where everything is

* **Worktree:** `/Users/mor/dev/nurbs-ts/.claude/worktrees/m1`, on branch `milestone/one-engine-one-view`. This branch
  holds only `.planning/` notes and is never merged with code.
* **On GitHub:** https://github.com/smor/nurbs-ts/tree/milestone/one-engine-one-view/.planning (commit `62d0198`).
* **Note:** `.planning/` is listed in this machine's `.git/info/exclude`, so `git status` does not show untracked files
  there. The plans are tracked and committed.

| What | Path |
|---|---|
| Rules for every contributor | `AGENTS.md` (definition of done, ratchets, one writer per change) |
| The agreed long-term plan (the record; not changed by these phases) | `docs/roadmap.md` |
| Project, constraints, the owner's decisions | `.planning/PROJECT.md` |
| Requirements (ENG-01..09, WIRE-01..06) | `.planning/REQUIREMENTS.md` |
| Roadmap: phases, criteria, execution tracks, how phases land | `.planning/ROADMAP.md` |
| State, accepted warnings, concerns | `.planning/STATE.md` |
| Phase 1 plans | `.planning/phases/01-engine-package/01-01-PLAN.md` … `01-09-PLAN.md` |
| Phase 4 plans | `.planning/phases/04-wire-types/04-01-PLAN.md` … `04-10-PLAN.md` |
| Phase 4 UI design contract (approved) | `.planning/phases/04-wire-types/04-UI-SPEC.md` |
| Phase 4 API-coverage declaration | `.planning/phases/04-wire-types/COVERAGE.md` |
| Codebase map (local notes only, not tracked) | `.planning/codebase/ARCHITECTURE.md`, `STRUCTURE.md`, `STACK.md`, `INTEGRATIONS.md` |

The owner's decisions are recorded as dated comments on the issues: `gh issue view 175 --comments`,
`gh issue view 195 --comments`, `gh issue view 66 --comments`. Related issues: #193, #175, #217 (exact rails),
#218 (typed component inputs, milestone 3), #176 (lists, its list now holds the deferred curve inputs).

## How the plans land

* Each phase works on its own branch cut from `origin/main` (`claude/193-engine-package`,
  `claude/175-wire-types`), in its own worktree under `.claude/worktrees/`, and reaches main through one PR with
  `Fixes #n`. No agent merges a PR.
* Plans within a phase run one after another: one branch, one worktree, one writer.
* Phases 1 and 4 run in parallel. They share `editor/worker.ts` and `editor/main.tsx`. The later PR rebases onto the
  earlier one. Phase 4's plan 04-10 meets #193 on main, or leaves a hand-over comment on #193, checked either way.
* Gate: `npm run check` before every push, with counts reported.

## Phase 1: Engine package (#193), 9 plans

| Plan | What |
|---|---|
| 01-01 | Baseline of the editor's meshes and STL bytes for 19 fixtures (32 keys), then the mesh packing moved to `src/engine/Meshes.ts`, byte for byte (tracer) |
| 01-02 | One output of every fixture through `EngineClient` → `Engine` → `Meshes`, byte-identical |
| 01-03 | Shelf, STL bytes, manifoldness on one output of each shelf fixture, failures, unknown fields, refusals; protocol types exported from `src/index.ts` |
| 01-04 | Several views share one engine (0 nodes rebuilt for a second view), superseding per view, `Engine.serve` |
| 01-05 | The editor runs on the engine with no visible change; its STL digests compared automatically to the baseline |
| 01-06 | verb's async methods without `exe/Dispatcher`; the exe layer removed |
| 01-07 | A Node script evaluates documents through the protocol in a worker thread |
| 01-08 | Docs, layers, limits; the full gate |
| 01-09 | The request to smor/507, behind a blocking checkpoint for the owner; ENG-09 stays open until 507's probe passes |

Planning history: the plan checker ran four times. It raised scope warnings, which led to the split into 9 plans, a
missing export and STL bytes checked only by hand, both now fixed by the owner's guided revision. The last check
found 0 blockers and 0 warnings.

## Phase 4: Wire types (#175), 10 plans

| Plan | What |
|---|---|
| 04-01 | The owner's recorded format decision; every fixture recorded (`test/fixtures/wire-baseline.json`); tracer: one curve feeds a pipe and a sweep, equal to the inline form to 1e-12 |
| 04-02 | The baseline's test on every commit; the tracer through the editor |
| 04-03 | Every wire type in the format: value nodes, JSON forms in the schema, conversions v1, lines, arcs, circles and NURBS curves into pipes and sweeps, Solid to mesh; text reaches no port |
| 04-04 | Transforms get an optional `geometry` port beside the released `solid` port, output kind following input; names carried by values; extrude takes a closed curve |
| 04-05 | Editor ports and wires: family colours, type labels, a transform's two ports shown as one, refusals while dragging |
| 04-06 | A control per value, Make component typed literals (numbers only from outside), chips, failed wires, legend |
| 04-07 | `Graph.values` and preview data; names proven to survive an upstream edit; the worker sends values and failures |
| 04-08 | Readouts for domain, integer, boolean, text and colour; Preview toggles |
| 04-09 | 3D previews of points, vectors, planes, curves, surfaces and meshes; names on hover |
| 04-10 | Docs and limits, meeting #193 (or the hand-over comment), every gate, the vision-deficiency check, the PR text |

The owner's decisions on #175, all on 2026-11-30, are D-01 to D-17:
* the subtype lattice and the generic `geometry` port only on polymorphic nodes;
* lossless implicit conversions only;
* colour says the kind of value, shape and line say how many: one dot per port, every wire solid;
* the UI spec approved with its defaults;
* mesh is a `geometry` kind;
* no existing number port becomes an `integer` port;
* format option A, open to exact rails later (#217);
* the `geometry` port beside `solid`, so the Stability rule is unchanged;
* WIRE-04 amended;
* Make component takes numbers only from outside (#218);
* text goes only to a readout;
* the #193 hand-over is checked on the code.

Planning history: the plan checker ran six times, and the owner settled each blocker by a recorded decision. The last
check found 0 blockers and 1 warning, which the owner accepted (see below).

## Known open points: confirm or challenge these

1. **The accepted warning (04-10 Task 2).** The branch-1 `<automated>` verify counts 4 passing tests without naming
   them. The orchestrator's reading is that acceptance lines 338–339 run each named test and require `EngineClient`.
   Is that enough, given how the executor uses verify versus acceptance lines?
2. **Integer through Make component (04-06).** An integer from outside is passed on as a number. This is the
   planner's reading of D-15's "numbers only", not the owner's words.
3. **A visible change to existing documents (04-05).** A transform's released input row changes look to the generic
   port. It follows from D-12, but the milestone rule says "no visible change" on existing fixtures.
4. **Manifold limit (01-03).** manifold-3d rejects 507/D `one-by-one-4` and `one-by-one-6`, a limit already in
   `docs/booleans.md`, so the test uses `one-by-one-2`. Is that fixture choice honest, or does it hide the case that
   matters?
5. **Uncalibrated estimates.** Every token estimate has confidence low and 0 calibration samples. The largest are
   04-04 (70k), 04-07 (68k) and 04-03 (64k) of a 100k budget.
6. **No issue for a text consumer.** The text limit says "a later issue" without opening one.
7. **The 507 probe (01-09).** ENG-09 depends on smor/507, which this repository cannot change.

## What to check (suggested, not exhaustive)

* **Correctness against the code.** Do the plans' claims match the code at `origin/main`? Check file paths, symbols,
  counts (19 fixtures, 32 keys, 23 editor tests, 113 schema `$defs`) and line references.
* **Definition of done (AGENTS.md):**
  * every new behaviour has a test that checks a property numerically;
  * solids are checked for manifoldness, with no welding;
  * public API has TSDoc;
  * docs are updated and limits written down.
* **Gates only tighten.** No plan may lower a threshold, raise the lint cap, add a suppression or edit an existing test
  to pass.
* **Format stability.** Phase 4 must only grow the graph v2 schema, and every saved document must build the same
  bytes. Check that nothing in 04-01 to 04-04 takes a name or a default that blocks #217's later option.
* **Checks that can fail.** For each `<automated>` verify and acceptance line, ask what output would show it doing
  nothing. Flag any check that passes by construction.
* **The parallel overlap.** Phases 1 and 4 both touch `editor/worker.ts` and `editor/main.tsx`. Is the rebase rule
  enough, or will one phase's tests break the other's?
* **Decisions honoured.** Every owner decision on #175, #195 and #66 appears in the plans, and none is reinterpreted.
