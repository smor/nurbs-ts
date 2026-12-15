---
gsd_state_version: "1.0"
milestone: v1.0
milestone_name: One engine, one view
status: between phases
stopped_at: Phase 3 re-planned after the owner narrowed it on 2026-12-14 (4 plans, 03-01 to 03-04; not started)
last_updated: "2026-12-13T19:00:00.000Z"
last_activity: 2026-12-14
last_activity_desc: Phase 3 (Drawing adapter, #195) re-planned to the adapter alone on today's WebGL renderer: 4 plans, one PR each (WebGPU to #389, add-ons to #390)
state_head: e0995b1df476ab10156c07f5a52dfcdf9acb6581
progress:
  total_phases: 7
  completed_phases: 3
  # plan counts are of the phases planned on main (1, 2, 3 and 4: 10 + 8 + 4 + 10); phase 7's plans are on claude/66-phase7-plan
  total_plans: 32
  completed_plans: 28
current_phase: 3
current_phase_name: Drawing adapter
---

# Project State

## Project Reference

See: .planning/PROJECT.md (updated 2026-11-30)

**Core value:** 507 builds its parts through the engine package, and the editor and the viewer draw through the one adapter with no visible change, while every result stays exact, deterministic and manifold.
**Current focus:** between phases. Phase 3 (Drawing adapter, #195) is the only phase left on the closing test's path; phase 7 (#66) has plans 07-01 and 07-02 in PR #276.

## Current Position

Phases 1 (Engine package, #193), 2 (Scene, #194) and 4 (Wire types, #175) are done: 28 of 28 plans (10 + 8 + 10).
Phase 3 (#195) is planned: 4 plans in `.planning/phases/03-drawing-adapter/`, one PR each, not started (re-planned 2026-12-14 after the owner narrowed it to the adapter alone on today's WebGL renderer; WebGPU and TSL to #389, add-ons to #390). Phases 5 and 6 are not started or planned. Phase 7 (#66) is planned on `claude/66-phase7-plan`, with 07-01 and
07-02 in PR #276. 3 needs 2 (done).
Last activity: 2026-12-14 — Phase 3 re-planned (#195): 4 plans, after the owner's narrowing; before that 2026-12-13, Phase 3 planned in 7 plans and Phase 2 done (#295, #301, #308, #349)

Progress: 3 of 7 phases [████░░░░░░] 43%

## Performance Metrics

**Velocity:**
- Total plans completed: 0
- Average duration: -
- Total execution time: 0 hours

**By Phase:**

| Phase | Plans | Total | Avg/Plan |
|-------|-------|-------|----------|
| - | - | - | - |

**Recent Trend:**
- Last 5 plans: -
- Trend: -

*Updated after each plan completion*
**Per-Plan Metrics:**

| Plan | Duration | Tasks | Files |
|------|----------|-------|-------|
| Phase 02 P07 | 5 h 17 min | 3 tasks | 27 files |
| Phase 02 P08 | about 16 h over five rounds | 2 tasks | 25 files |

## Accumulated Context

### Decisions

Decisions are logged in PROJECT.md Key Decisions table.
Recent decisions affecting current work:

- [Roadmap]: Seven phases, one per issue of GitHub milestone 1, each landing by its own `claude/<issue>-<slug>` branch and PR to main (the owner, 2026-11-30)
- [Roadmap]: Platform track 1 → 2 → 3. Phases 4, 5, 6 and 7 have no dependencies and run in parallel with it (roadmap decision)
- [Roadmap]: A milestone's phases land on main by PR on short branches, each in its own worktree, and the planning notes land on main too; a milestone branch only when work cannot land in safe pieces (the owner's decision of 2026-12-13, #355, issuecomment-7675190510). It replaces the milestone branch for `.planning/` notes of 2026-11-30, now retired (`archive/milestone-one-engine-one-view`, .planning/README.md). `docs/roadmap.md` is not edited by any phase (the owner, 2026-11-30)
- [Phase 02]: ENGINE_PROTOCOL 2: result, refine and part replies carry the glTF scene alone; the flat names stay reserved (owner's decision 2026-12-11)
- [Phase 02]: The engine packs its meshes into reused working buffers (Meshes PackOptions reuse): fresh packed-mesh ArrayBuffers set off V8 full collections that cost the pottery edit about 1.5 s
- [Phase 02]: engine-meshes.json digests are of each reply's scene part, re-derived at 0c8156a anchored on the recorded flat digests
- [Phase 02]: The engine keeps each unchanged output's scene (KeptScenes) and sends a copy; reuse by a verifying trace, with room for #315's fingerprint
- [Phase 02]: The speed tools time each build in 21 pairs of fresh processes, with --predictable-gc-schedule, a 50 ms pause and a settling edit before each timed edit (Node), and take turns in the Thue-Morse order in the browser (the owner's decision 2026-12-13, issuecomment-7670186422); a self-test (the new build against itself, both orders within 3%) comes before any verdict
- [Phase 02]: The predictable collection schedule replaced the brief's --single-threaded-gc: it alone removed both order effects (recorded on #194)
- [Phase 02]: Final tables: Node run 15 at 1c5e0f5, 12 of 12 within 5% and 12 self-tests passing; browser run 17 at d0fdf1d, 32 of 32 within 5%; 32 picture pairs at 0 pixels at 1c5e0f5
- [Phase 03]: Phase 3 is the adapter alone: `packages/draw-three` on today's WebGL renderer and shaders, a plain-data interface, 0 differing pixels as the goal under rule (a); WebGPU, TSL and the renderer label to milestone 5 (#389), add-ons to milestone 3 (#390) (the owner's decision, 2026-12-14, #195 issuecomment-7689785186)

### Pending Todos

None yet.

### Blockers/Concerns

- #193 and #175 have `ready-for-agent`; the other five do not (checked 2026-11-30). Planning may go ahead; a phase executes only once its issue has the label or the owner says so.
- [Phases 3, 4]: "No visible change" is read as applying to the existing fixtures; #175's wire colours and shapes are additions. The owner approved this reading with the roadmap, 2026-11-30.
- [Parallel tracks]: Phases 1 and 4 share the worker messages, and Phases 3, 4 and 6 share the editor's drawing code. The later PR rebases onto the earlier (ROADMAP.md, "Execution tracks").
- [Phase 4]: Planned with one warning accepted by the owner (2026-11-30): 04-10 Task 2's branch-1 `<automated>` verify counts 4 passing tests without naming them; its acceptance lines 338-339 run each named preview test and require EngineClient, which the orchestrator read as covering it. Two readings to confirm in the PR: a transform's input row changes look (D-12), and an integer from outside counts as a number (D-15).
- [Phase 1]: After the fresh review (REVIEW-FINDINGS.md, 2026-11-30) and its fixes, 10 plans. One warning accepted by the owner (2026-12-01): 01-05, 01-06 and 01-03 are long plan files (45-55 KB, inline shell checks); their token estimates are under budget (70% or less). One exception to 'no test file edited' (owner, #193 issuecomment-7294211438).
- [Review]: Fresh review then re-review of phases 1 and 4: verdict pass, 2026-12-01 (.planning/REVIEW-FINDINGS.md, .planning/REREVIEW-FINDINGS.md). Three notes for execution:
  - [Phase 1, state A]: 01-05 hands uncommitted work to 01-06. Run 01-05 and 01-06 back to back in one sitting, and start no other work in that worktree in between.
  - [Phase 1, open PR]: if #175 merges while #193's PR is open, whoever rebases the PR runs 01-09's precondition check again; nothing posts the needs-author question by itself.
  - [Phase 1, 01-05]: 527 lines, the most complex plan of the phase. If it runs past twice its estimate, AGENTS.md's stop rule applies.
- [Night of 2026-12-01, waiting for the owner]:
  - Phase 1 (#193): plans 01-01 to 01-09 built on claude/193-engine-package; fresh review (2 blocking, fixed) and re-review passed; PR #221 open, 912 passing. 01-10 waits for the owner's decision on the smor/507 request: .planning/phases/01-engine-package/01-10-CHECKPOINT.md (draft, options, three facts that change the plan).
  - Phase 4 (#175): plans 04-01 to 04-09 built on claude/175-wire-types (not pushed, 22 commits, 1237 passing). Two owner items: (1) 04-09's visual check, pages in .planning/phases/04-wire-types/check/ (built from d68dbda; editor unchanged since); (2) the review's blocking finding on circles in extrude.outer, question on #175 (issuecomment-7299166104, needs-author). 04-10 and the PR wait for both.
  - Opened overnight: #220 (view mesh changes the analysis mesh), #222 (editor references with a hyphen). The baseline correction on #193 was the owner's decision.
- [Phase 7]: #66 has no "Done when" section; Phase 7's criteria come from BOOL-01 to BOOL-03 in REQUIREMENTS.md.

## Deferred Items

Items acknowledged and deferred at milestone close, most recent first:

| Category | Item | Status | Deferred At | Milestone |
|----------|------|--------|-------------|-----------|
| *(none)* | | | | |

## Session Continuity

Last session: 2026-12-13T11:35:00.000Z
Stopped at: Completed 02-08-PLAN.md again with the final tables (review, push, PR and publishing left to the coordinator)
Resume file: None

## 2026-12-01, afternoon
- **Phase 4 (#175):**
  - The circle fix (B) is in 2f41c86, and the reviewer's re-check passed.
  - 04-10 is done (278e9b7, 92c959e): 1240 passing, with coverage at 96.86 / 91.46 / 94.65.
  - The #193 hand-over comment is posted (issuecomment-7315867936), and so is the #176 limit (issuecomment-7316321265).
  - The branch is pushed, and **PR #228** is open. It waits for the owner's review and merge.
- **Phase 1 (#193):**
  - PR #221 is open.
  - 01-10 is decided: the request goes out after the merge, with #227 as a prerequisite. The text is in 01-507-REQUEST.md.
  - ENG-09 stays open.
- **For a later roadmap PR** (`docs/roadmap.md` stays unedited for now):
  - line 49, the Wires row, still says "numbers and solids only";
  - line 50 gives the lint cap as 60, but it is 50;
  - #217, #218, #219 and #222 aren't named.
- #217's title still says `rail: "exact"`, but that name is taken.

## 2026-12-09
- **#228 merged** (18:59Z). #175 is closed, so phase 4 is done.
- Main was merged into the branch by another session (2cf77c8). That merge re-recorded `wire-baseline.json`:
  main's Boolean fixes moved 14 volumes. Checked against main's own build: all 32 parts match.
- b212b46 added test/testEngineValues.cjs (12 tests).
- Check page: https://claude.ai/artifact/DtyZUGPQJ8DtPMi99riFZY. It was built by
  scratchpad/check228/data.cjs, which is not in the repo yet.
- The owner works as product owner: every PR gets a check page (memory: owner-is-product-owner).
  The working agreement is still to be written as a PR.
- **Correction, same day:** the owner's decision of 2026-12-03 (#227 issuecomment-7362662229) moved ENG-09, #227 and
  the request to smor/507 out of milestone 1. They are not next work. Phase 5 (#177) is not planned.

## 2026-12-10
- **#279 merged** (the working agreement: a check page per PR, `npm run check-page`). The owner used a merge commit,
  so main's history has c266c7d and its revert; noted on #279 for `git bisect skip`.
- **#280 merged** (ENG-09 out of milestone 1). **#283 merged** (docs/roadmap.md: milestone 1 closes on our own
  tests; 507 through the engine, #227 and the request to smor/507 are milestone 3's, the owner's decision of
  2026-12-10 on #227). #219 and #222 set to milestone 2, #227 to milestone 3. #275 closed as replaced by #283.
- **Gap found in phase 4:** #230 (the owner's 2026-12-01 decisions on #175) pointed at #228's branch and never reached
  main. Its plane warning is carried in **PR #288** (with Fdlibm, for #270). Its other commit, fixture volumes to 1e-12
  relative, was left out: it loosens a test, the waiver isn't on #175, and it was only for Node 22 on GitHub CI, now
  removed. #230 is to be closed as replaced once #288 is merged.
- Next: the owner chooses the next phase (2 Scene, 5 Seeds, 6 Materials or 7 BVH); its check is agreed before planning.
- Still open: #217's title (`rail: "exact"` is taken).

## 2026-12-13
- **#349 merged** (14:47Z), after #295, #301 and #308 on 2026-12-11. #194 is closed, so phase 2 is done.
- The owner's decision on #355 (issuecomment-7675190510): phases land on main by PR on short branches, and the
  planning notes land on main (#361). The milestone branch is retired; its notes and data are under the archive tags
  (.planning/README.md).
- ENG-09 and the request to smor/507 are milestone 3's (#227), so they are not a blocker of milestone 1.

## 2026-12-14
- The owner narrowed phase 3 (#195 issuecomment-7689785186): the adapter alone, on today's WebGL renderer. WebGPU and
  TSL moved to #389 (milestone 5), add-ons to #390 (milestone 3). Phase 3 re-planned in 4 plans, one PR each: 03-01
  measure and decide (#169), 03-02 gates only, 03-03 the package and the editor, 03-04 the viewer, the playground and
  `Fixes #195`. DRW-03, DRW-04, DRW-05, DRW-07 and DRW-09's WebGPU half are marked moved in REQUIREMENTS.md.
