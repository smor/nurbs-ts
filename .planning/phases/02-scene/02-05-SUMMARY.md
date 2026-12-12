---
phase: 02-scene
plan: 05
subsystem: check-page
tags: [speed, check-page, gltf, scene, transfer]
requires:
  - phase: 02-scene
    provides: "plan 04: the engine's replies carry glTF scenes (Parts.lines, Parts.of)"
provides:
  - "scripts/check-page/speed.mjs: edit-to-redraw times before and after, the scene's share measured inside each run, the transfer tick, per editor sample"
  - "check page option --speed and its band 'Speed: what the scene costs'"
affects: [plan 06 to 08 (PR 3), PR 2 (not opened: stop condition 1)]
tech-stack:
  added: []
  patterns: ["timers wrapped around Parts.lines and Parts.of on the loaded library", "a recording MessagePort walking every reply's ArrayBuffers"]
key-files:
  created: [scripts/check-page/speed.mjs, test/testSceneSpeed.cjs]
  modified: [scripts/check-page/build.mjs, scripts/check-page/page.html, docs/check-pages.md]
key-decisions:
  - "Stop condition 1 hit: the pottery sample's scene share is 18.2% (limit 5%); PR 2 is not opened, nothing is pushed"
  - "An edit may be named by hand (--only <title> --edit <path>), for a document whose geometry is text"
status: stopped
plan_head_before: af2f5903b74ede32b95f6cd4e995a826798fc32f
plan_head_after: 1ec78525500b729a3b7f6ac788127ed596db8e99
commits: 3
actuals:
  tokens: 12000
  tasks: 1
  commits: 3
---

# Phase 2 Plan 05: the speed table, stopped at stop condition 1 Summary

**The speed table and the "handed over, not cloned" tick exist and are tested, and 11 of the 12 editor samples add at most 4.6% to an edit; the pottery sample adds 18.2%, so PR 2 is not opened and the owner is asked on #194.**

## The question asked on #194 (stop condition 1, D-07)

"On the editor's pottery sample (73 vessels, 7.4 million triangles per shelf request) the glTF scene adds 18.2% to an edit's time (median of 9 interleaved runs, quartiles 17.7% to 23.8%; 26.4 s before, 46.3 s after), over the 5% limit, while the other 11 samples add at most 4.6%; PR 2 is not opened. Shall I (a) compute the edges after the result/shelf reply so the first picture does not wait for them, (b) make FaceEdges or the per-face split faster, or do you accept the cost for a shelf of this size?"
Comment: https://github.com/smor/nurbs-ts/issues/194#issuecomment-7611268705 ; #194 is labelled `needs-author`.

## The speed table (Apple M5, 10 cores, Node v24.21.0; 9 timed runs after 2 discarded; before = 8f7c34a, after = 374684d, the pottery row 1ec7852)

Times are medians of the time from sending an edited document to the result (or shelf) reply, in ms, with the 25th to 75th percentile; share = the time inside Parts.lines and Parts.of over the rest of that run, median (25th to 75th); bytes = handed over up to the redraw reply, before / after (the scene's own buffer, corner normals included, is the difference).

| Sample | Before | After | Share | Bytes before / after | Handed over |
|---|---|---|---|---|---|
| Art nouveau vase | 2148.6 (2068.9-2191.7) | 2088.9 (2048.3-2148.7) | 0.51% (0.49-0.52) | 4.12 MB / 8.58 MB | yes |
| Vine column | 1995.5 (1958.0-2017.8) | 1987.9 (1986.7-2001.1) | 0.47% (0.45-0.47) | 3.84 MB / 8.00 MB | yes |
| Fern sprout | 659.1 (639.4-675.4) | 642.8 (637.8-672.7) | 0.89% (0.85-0.94) | 2.20 MB / 4.58 MB | yes |
| Tulip lamp | 749.2 (747.8-761.3) | 763.9 (742.1-773.8) | 0.80% (0.78-0.81) | 2.93 MB / 6.09 MB | yes |
| Helix frames | 176.3 (156.8-184.2) | 174.4 (158.0-180.8) | 1.11% (0.83-1.28) | 0.47 MB / 0.98 MB | yes |
| Pottery of ancient Italy (shelf, 73 outputs) | 26356 (edit named by hand) | 46299 | **18.23% (17.70-23.80)**, per run 9.1% to 30.0% | 430.5 MB / 893.6 MB (scene 463.1 MB, 7.42 M triangles) | yes |
| Wall bracket | 627.0 (617.6-644.4) | 633.1 (613.4-642.0) | 0.71% (0.66-0.78) | 0.46 MB / 1.00 MB | yes |
| Box less a cone, rounded | 89.2 (85.8-89.8) | 90.9 (90.2-92.8) | **4.58% (4.55-4.78)**, largest run 4.80% | 0.27 MB / 0.59 MB | yes |
| Crank and connecting rod | 402.9 (385.5-413.2) | 411.2 (379.7-419.1) | 0.76% (0.72-0.77) | 1.13 MB / 2.36 MB | yes |
| 507: flywheel with a pin | 1680.3 (1668.0-1707.2) | 1661.6 (1658.2-1697.4) | 0.51% (0.49-0.58) | 1.18 MB / 2.57 MB | yes |
| 507: six windows | 802.9 (777.4-824.3) | 743.8 (741.3-748.1) | 0.49% (0.48-0.50) | 0.66 MB / 1.41 MB | yes |
| 507: rim and spoke | 165.3 (164.0-169.0) | 166.1 (162.1-168.1) | 1.03% (0.92-1.05) | 0.14 MB / 0.31 MB | yes |

`editor/samples.ts` holds 12 samples, not the 13 the plan counts (the 13th grep match is the interface's own `title` field). In every row the number of wrapped Parts.of calls equals the number of mesh replies, every scene read with `Scenes.parts` has `cornerNormals`, every edit gave a mesh no other edit gave, and both builds handed every buffer over. The scene's own buffer holds the corner normals at 36 bytes per triangle (checked in the test).
Reading of the box row: 4.58% is under the limit, by 0.4 point; the sample is small (90 ms), so its scene costs about 4 ms.
Reading of the pottery row: the whole request is 46 s after against 26 s before, a difference (+19.9 s, pairs 16.3 s to 20.9 s) larger than the 18% share alone explains; the rest is not in Parts.of (the 463 MB scene buffer being allocated and handed over, and the machine being under heavy memory pressure while it ran: load average about 6, swap nearly full). The share is the verdict (D-07), and it is over the limit.

## Deviations from Plan

**1. [Rule 1 - Plan inconsistency] Bytes per redraw reply, same-root test.** The plan's test asks the bytes handed over "after" to exceed those "before" by 36 bytes per triangle with the same root for both builds, which cannot hold (both have scenes). The test checks the scene's own bytes (`bytes.after.scene >= 36 * triangles`, and `after.total == flat + scene`); against a real before build the table shows the difference.

**2. [Rule 3 - Blocking] The pottery sample has no number to edit.** Its 73 freeform vessels hold their shape as profile text, and no number of its nodes changes the mesh: the first full run searched every candidate for about 3.3 hours and said "no edit found", before any share was seen for it. `--only <title> --edit <path>` names an edit by hand (the first number written in that text is multiplied; every factor is checked to give a mesh no other gives); the method and timers are unchanged. Chosen: `nodes.EBA_cup.in.outer`, the first vessel's profile. Commit a474ae0.

**3. [Rule 1 - Bug] Heap exhaustion on the pottery sample.** Each run kept its replies' scenes alive to check the corner normals at the end; 73 outputs per request filled the 4 GB heap after 14 minutes. The check is now made right after each run. What is timed is unchanged. Commit 1ec7852. The other 11 rows were measured at 374684d, before these two changes, which touch neither their edits nor their timing.

No test, gate, hook or threshold was loosened.

## Tests

`test/testSceneSpeed.cjs`: 9 tests (the statistics on fixed lists, the interleaving, the edits, the edit in a text, the refusals, one real run on "Fern sprout" with its share between 0 and 1 and one wrapped Parts.of call per mesh reply, a dropped or doubled transfer entry failing with the field named, the timers restoring what they wrap). Last full run, before the two later commits: 8 passing; after them the new and the real-run tests passed on their own (5 fast ones, then the real run and the dropped-entry test); the whole file was not re-run in one go, and neither was `npm run gate:fast` (Task 2 was not started).

## Not done (Task 2 and the rest)

No coverage run, no gate, no check page built, nothing pushed, no PR. The code worktree `/Users/mor/dev/nurbs-ts/.claude/worktrees/194-scene-engine` holds the three commits of this plan on `claude/194-scene-engine` (374684d, a474ae0, 1ec7852), after Plan 04's; scratch: speed.json (11 rows and the "no edit found" first try of the pottery), speed-italy.json, speed-merged.json in `/private/tmp/claude-502/s/546047625057/scratchpad/02-05/`.

Estimate 59000 tokens; spent on the plan so far about 12000 tokens of diff (chars/4); the context used is higher, because the measurement waited for hours.

## Threat Flags

None.

## Self-Check: PASSED

Files exist (scripts/check-page/speed.mjs, test/testSceneSpeed.cjs); commits 374684d, a474ae0 and 1ec7852 are ancestors of HEAD on claude/194-scene-engine.
