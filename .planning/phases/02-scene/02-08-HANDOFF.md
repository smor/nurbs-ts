# 02-08 handoff (2026-12-13, 12:30 UTC): the review's two blocking findings fixed; gate:fast green at 0dccc3a

**The owner's decision, 2026-12-13 (on #194, issuecomment-7671671985):** each sample's runs are split over 21 pairs of
short-lived processes, replacing the long-lived process per build of 2026-12-11.

- **0dccc3a** (code): docs/check-pages.md no longer describes a long-lived process (step 1, the speed table section, the
  ruled-out note on a child's start, the Kalibera and Jones reference); step 4 and the speed table cite
  issuecomment-7671671985; "42" is the tool's default, not part of the even-count decision. speed.mjs's header and
  PROCESSES comment say the same. Docs and comments only.
- **The PR body draft**: the owner's decisions (warm-up, even count and balanced verdict, self-test: 2026-12-12;
  Thue-Morse: issuecomment-7670186422; 21 short-lived pairs: issuecomment-7671671985) are split from the tool's own
  choices (the settling edit; `--predictable-gc-schedule`, the recorded departure from `--single-threaded-gc`).
  "Without an order effect" is gone. Known limits now say Thue-Morse is not a general fix, the browser self-test covers
  one sample, the two unbuilt fixes go to the standing speed-check issue after PR 3, and `Scenes.part`'s WORK arrays live
  for the module's life (up to twice the largest part) in the engine and the viewer's worker.
- **gate:fast** on the clean committed tree at 0dccc3a (tree b4f353dfa23850a085e650fe717bb99ec5033e4a): exit 0; lint 44
  warnings (cap 50); ratchets; audit:tools matches its baseline; **1449 untagged tests passing, then 109 @slow tests of
  the 33 touched spec files passing, 0 failing** (`02-08-gate-0dccc3a.log`). The speed tables and pictures are unchanged
  (no file under src/, editor/ or viewer/ changed since 1c5e0f5). The check page at d0fdf1d was not rebuilt.

# 02-08 handoff (2026-12-13, 11:40 UTC): green. Node run 15 (1c5e0f5) and browser run 17 (d0fdf1d, Thue-Morse order) pass every row with passing self-tests; 32 pairs at 0 pixels; gate:fast green at d0fdf1d; the check page, PR body, SUMMARY and STATE written; one limit of the Thue-Morse order found and written down

## Where it stands (read this first)

**The owner's decision, 2026-12-13 (on #194, issuecomment-7670186422):** option (a), the browser takes turns in the
Thue-Morse order; the GC-flag departure (`--predictable-gc-schedule` in place of `--single-threaded-gc`) is recorded
there too.

- **6d16eb1** (code worktree, claude/194-scene-apps): `screens.mjs --time` takes turns in `BROWSER_ORDER`,
  `'thue-morse'` (speed.mjs `thueMorse`); times.json records `order`; the page recomputes rows and the self-test in the
  record's order (alternating for an older record). The Node table keeps the alternating order. An odd count is still
  refused. Tests: for 22 runs each build first in 11, every even count up to 64 balanced, no run of every 2nd or 3rd
  edit all in one order; a fake with run 16's pattern reads 0.10% in both orders (alternating: +49.85% in one).
- **The Appliance lid A/A in the new order** (6d16eb1, 22 runs): -0.18% before first, -0.38% after first: passes
  (`02-08-trace13/lid-aa-tm.log`).
- **d0fdf1d**: docs/check-pages.md, "The browser's run order": the periodic worker collection, why the alternating order
  lined up with it, Thue-Morse's properties, the evidence, and **a limit found while writing it**: with 11 runs an order,
  the Thue-Morse order still leaves 6 of one order's runs slow when only one browser's worker is periodic (every 2nd
  edit), so that order's median reads it, as the alternating order did; and it splits every 3rd run 7 and 1 where the
  alternating order split it evenly. It cancels when both browsers are periodic, which is what run 16 and run 17 saw.
  The same limit is in the code comment and in a test. My proposal of 2026-12-13 claimed more than this; the owner
  should know that the order helps in the observed case but is not a general fix. A sturdier fix would be one of: refuse
  a row whose two orders disagree by more than the self-test's tolerance; or collect the worker's garbage before every
  timed edit (DevTools `HeapProfiler.collectGarbage` on the worker), as Node's settling edit does. Not done.
- **Browser, run 17** (d0fdf1d against 8f7c34a, 22 edits per build; 10:25 to 11:18 UTC; a first attempt at 10:13
  stalled with the vase's before page hidden before run 9, both pages idle for 10 minutes, so I stopped it and ran again,
  `times-stalled.log`): self-test on Box less a cone +0.29% / -0.39%. **32 of 32 rows within 5%**, the largest 0.50%
  (crank), 26 faster; the largest share 3.90% (box). The orders disagree widely on four viewer rows, all much faster
  after: Measuring cup -8.31% / -54.64% (both workers slow every 2nd edit, out of step; means -7.94%), Sculpted grip,
  Vessel wall and Interpolated trefoil (before medians noisy, the after build 2.7 to 3.8 times faster).
- **Node, run 15** (1c5e0f5): unchanged and still valid: `git diff --stat 1c5e0f5 -- src/` is empty, and the two commits
  since touch only scripts/check-page, test/testScreens.cjs and docs/check-pages.md. The pictures at 1c5e0f5 likewise.
- **gate:fast** at d0fdf1d on the clean committed tree (tree 4f62fe2): exit 0; lint 44 warnings (cap 50); ratchets;
  audit:tools matches; **1449 untagged tests passing, 109 @slow tests of 33 touched spec files passing, 0 failing**
  (`02-08-gate-d0fdf1d.log`). gate:full was not run.
- **Check page:** `/private/tmp/claude-502/s/546047625057/scratchpad/02-08/page2/index.html` (commit d0fdf1d), texts `02-08-texts.json`. Not published.
- **Written:** `02-08-pr-body.draft.md` (placeholders only for the review verdict and the page link), SUMMARY.md and
  STATE.md with the final numbers. ROADMAP.md had no numbers to replace (Phase 2 stays "In Progress" until the PR merges).
- **Not done (by instruction):** review, push, PR, publishing.

## The browser table, run 17 (d0fdf1d, Thue-Morse order)

| Sample | Before ms | After ms | Added (balanced) | Before first | After first | Scene's share | Verdict |
|---|---|---|---|---|---|---|---|
| Editor: Art nouveau vase | 1952.6 | 1957.9 | 0.30% | +1.41% | -0.80% | 0.56% | ok |
| Editor: Vine column | 1878.3 | 1872.5 | -1.07% | -0.58% | -1.57% | 0.49% | ok |
| Editor: Fern sprout | 592.8 | 592.0 | 0.22% | +0.03% | +0.40% | 1.05% | ok |
| Editor: Tulip lamp | 734.8 | 733.2 | -0.39% | -0.41% | -0.37% | 1.28% | ok |
| Editor: Helix frames: planes facing every way | 195.5 | 196.2 | -0.38% | +0.36% | -1.13% | 0.78% | ok |
| Editor: Pottery of ancient Italy, by period and form | 15261.2 | 3538.4 | -75.36% | -74.58% | -76.13% | 1.85% | ok |
| Editor: Wall bracket, with options (switches, a component) | 556.9 | 558.2 | -0.04% | -0.02% | -0.07% | 0.78% | ok |
| Editor: Box less a cone, rounded | 103.0 | 102.9 | -0.19% | -0.97% | +0.58% | 3.90% | ok |
| Editor: Crank and connecting rod | 392.8 | 394.7 | 0.50% | +1.02% | -0.03% | 0.96% | ok |
| Editor: 507: flywheel with a pin | 1495.4 | 1508.5 | 0.45% | +3.60% | -2.70% | 0.49% | ok |
| Editor: 507: six windows | 704.7 | 697.5 | 0.43% | +0.99% | -0.13% | 0.78% | ok |
| Editor: 507: rim and spoke | 164.3 | 164.2 | 0.15% | +1.03% | -0.73% | 1.67% | ok |
| Viewer: Exact circle | 7.0 | 3.0 | -58.57% | -58.57% | -58.57% | 0.95% | ok |
| Viewer: Interpolated trefoil | 7.5 | 2.6 | -59.33% | -64.00% | -54.67% | 0.82% | ok |
| Viewer: Fitted superellipse | 7.6 | 3.4 | -53.29% | -53.95% | -52.63% | 0.49% | ok |
| Viewer: Handle rail | 7.2 | 3.1 | -58.62% | -57.93% | -59.31% | 0.51% | ok |
| Viewer: Sphere | 21.5 | 8.3 | -61.86% | -60.47% | -63.26% | 1.40% | ok |
| Viewer: Torus | 21.2 | 8.2 | -60.47% | -57.41% | -63.53% | 1.61% | ok |
| Viewer: Saddle | 21.9 | 7.7 | -64.92% | -62.41% | -67.43% | 1.64% | ok |
| Viewer: Vessel wall | 72.4 | 19.1 | -68.58% | -61.46% | -75.69% | 1.57% | ok |
| Viewer: Sculpted grip | 50.3 | 18.6 | -65.11% | -79.32% | -50.89% | 1.93% | ok |
| Viewer: Mug with filleted handle | 221.9 | 133.3 | -39.97% | -41.01% | -38.94% | 1.88% | ok |
| Viewer: Boss, circular fillet (G1) | 317.5 | 268.4 | -15.36% | -17.99% | -12.73% | 0.67% | ok |
| Viewer: Box, G2 corners | 786.8 | 723.0 | -8.23% | -7.79% | -8.67% | 0.27% | ok |
| Viewer: Boss, G2 fillet | 325.3 | 282.0 | -14.63% | -15.92% | -13.34% | 0.64% | ok |
| Viewer: Appliance lid | 1149.3 | 1069.0 | -5.11% | -5.34% | -4.88% | 0.22% | ok |
| Viewer: Measuring cup | 1228.6 | 886.5 | -31.47% | -8.31% | -54.64% | 0.35% | ok |
| Viewer: Appliance base | 158.5 | 96.5 | -39.17% | -36.27% | -42.07% | 2.55% | ok |
| Viewer: Capped pipe | 128.6 | 118.1 | -8.40% | -8.71% | -8.09% | 0.52% | ok |
| Viewer: Appliance base mesh | 91.4 | 46.2 | -51.04% | -47.70% | -54.38% | 0.93% | ok |
| Viewer: Mesh with holes | 103.0 | 28.3 | -74.72% | -75.30% | -74.14% | 2.24% | ok |
| Viewer: Two cubes on one edge | 10.0 | 1.6 | -84.00% | -83.00% | -85.00% | 0.48% | ok |

Data: `02-08-run17/`, `02-08-trace13/` (the A/A in both orders, `reorder.mjs`, `peek.mjs`), `02-08-runs.log`.

# 02-08 handoff (2026-12-13, 10:30 UTC): the order effect is traced and the tool fixed; the final Node table passes (12 of 12 rows, 12 of 12 self-tests); the browser passes 31 of 32 rows, and "Appliance lid" reads 13.88% from a measuring flaw its own A/A shows (+40.66% in one order); stopped with one question

## Where it stands (read this first)

**The owner's decision, 2026-12-12 (on #194):** "Yes, let's get to the bottom of this, then document it for the future so
that the next tests are crystal clear!" Then, from the orchestrator after talking with the owner (2026-12-13): run the
full verdict table once, at the final commit, after the box cut and the pottery self-test fix are in; check the changes
on those two samples alone while working (working numbers, not the verdict).

**The question (one line):** the browser's "Appliance lid" row fails its own A/A (+0.48% / +40.66%): may I change the
browser's run order so that it cannot line up with a worker's garbage collection every 2nd or 3rd edit (proposal below,
about 2 hours with the re-run), or do you want something else?

- **Node, run 15** (1c5e0f5 against 8f7c34a, the tool's defaults: 42 runs over 21 pairs of processes, the predictable
  collection schedule, a 50 ms pause, a settling edit before each timed edit; 04:08 to 08:43 UTC; load 1.5 to 3.1,
  swap 1.5 to 1.8 GB): **all 12 rows within 5%, all 12 self-tests within 3% of 0% in both orders.** Largest: box less a
  cone 3.39%, rim and spoke 4.18%. The pottery shelf 21.2 s -> 1.46 s.
- **Browser, run 16** (1c5e0f5 against 8f7c34a, 22 timed edits per build after 2 warm-ups; 08:44 to 09:39 UTC): the
  self-test on box less a cone read -0.39% / +0.48%. **31 of 32 rows within 5%.** "Appliance lid" (viewer) reads
  **13.88%, over**: before first -6.16%, after first +33.93%. Its means are 1273.3 ms before and 1284.1 ms after (+0.85%).
- **Why Appliance lid reads 13.88%** (traced, 09:40 to 09:50 UTC):
  - Each browser's worker makes a slow edit (about 1.55 s against 1.08 s: the reply itself, so the worker's own garbage
    collection) at a fixed period of edits. In run 16 the before build was slow on runs 3, 6, 9, ... (every 3rd) and the
    after build on runs 2, 4, 6, ... (every 2nd). In run 5 (57d1242) it was the other way round: before every 2nd, after
    on 6, 12, 15, 18, 21. So the period is the heap's state on the day, not a build.
  - The run order alternates with period 2 (`order`: before first on even j). A build slow on every 2nd edit has all its
    slow edits in one order, so that order's median moves by 40% and the balanced mean by 14 to 20%.
  - The A/A proves it: the after build against itself on Appliance lid, the same tool, 22 runs
    (`02-08-trace13/lid-aa.log`): before first +0.48%, after first **+40.66%**, balanced 20.57%; the self-test refuses.
  - Node does not show this: its predictable schedule and settling edits make every timed edit's history the same
    (12 of 12 self-tests within 2.1%).
- **Proposal (not done):** run the browser in an order that has no short period, so that a period-2 or period-4 effect
  lands in both orders alike: the Thue-Morse sequence (ABBA BAAB ...: t(2k) = t(k), so the edits of every 2nd run follow
  the same sequence and split evenly; Prouhet 1851, Thue 1912; used for fair alternation by Palacios-Huerta, "Tennis
  tiebreaks and the Thue-Morse sequence", 2012), padded to an even count with each build first in half. Then the A/A on
  Appliance lid in the browser (5 min), and the browser table again (70 min). The Node table keeps its order (its
  self-tests pass). Alternatives: (b) the browser self-test on every sample (about 2.5 hours a run), which would refuse
  the row rather than measure it; (c) take the row as measured, with this evidence.
- **gate:fast** on the clean committed tree at 1c5e0f5 (tree 2f3ef20): exit 0; layers; lint 44 warnings (cap 50);
  ratchets; audit:tools matches its baseline; build; **1447 untagged tests passing**, then **109 @slow tests of the 33
  touched spec files passing**, 0 failing (`gate-1c5e0f5.log`). gate:full was not run.
- **Pictures** at 1c5e0f5: **32 of 32 pairs at 0 pixels** (the editor's 12 samples, the viewer's 20 examples; 09:42 to 09:53 UTC; `02-08-screens-1c5e0f5.json`).
- **Not done, because the browser is not green:** the check page, the final PR body, SUMMARY.md, STATE.md and ROADMAP.md
  (they still show dfce4e0). No push, PR, review or publishing.

## The commits of this round (code worktree, claude/194-scene-apps, on top of fc3c1bb)

| Commit | What |
|---|---|
| 8258458 | The speed tables: each build in fresh processes over 21 pairs, the predictable collection schedule, a 50 ms pause, and the self-test (A/A, both orders within 3%) before any verdict, in Node and the browser |
| bc796f7 | docs/check-pages.md, "How speed is measured" |
| fc3c1bb | One sample per invocation (without `--only`, findEdit tried every pottery number for 15 min and 4 GB) |
| f480f59 | `Scenes.part` computes into working arrays kept between parts (about 5 MB of new arrays a request on the box, twice a request); 36 scenes, 0 differ |
| 8cf562f | The settling edit before each timed edit (`--settle`, on by default), and the tool's own checks without garbage in one build (`sceneDigest`, `keepsCornerNormals`) |
| 1ee09a3 | The docs: the fourth effect, the tool's garbage, V8's schedule with the settling edit, the box cut |
| 6565014 | FaceEdges' index reads through checked helpers (gate:fast's audit was red at 1ee09a3: 30 noUncheckedIndexedAccess errors from 71058ad) |
| 1c5e0f5 | One reader per kind of array in FaceEdges (the generic one cost 4.4 ms a box request against 2.9) |

## The four effects found, and what was ruled out

1. **V8's clock-driven collection schedule** (runs 12 and 13's traces): a marking cycle started by time, finished in the
   next edit of whichever process ran. Fixed by `--predictable-gc-schedule` in both builds' processes.
2. **A process-level offset**: two fresh processes of the same build differ by up to 4%. Fixed by 21 pairs of processes
   (3 and 7 pairs let a rim and spoke self-test read over 3%).
3. **The pages the other process takes** (the pottery self-test refused in run 13: +28.47% / -31.05%). After the other
   process's edit, an edit took 2148 ms against 1494 back to back, with 486 655 minor page faults against 56 033 and
   1764 ms of system time against 144. A 3 s pause changed nothing. Fixed by the settling edit; the pottery self-test then
   read +0.33% / +0.52% (working number, 2 pairs) and +2.08% / -0.90% in run 15.
4. **The tool's own garbage in the after build's process**: the fingerprint and the corner-normals check read the
   scene through `Scenes.parts` (every corner's normal anew), collected in the next timed edit. Fixed by `sceneDigest`
   and `keepsCornerNormals`.

Ruled out, each with its experiment (docs/check-pages.md, "Ruled out, and why", has the numbers): the processor's clock,
efficiency cores and thread placement (another core kept busy, or each waiting process kept busy, changed neither effect;
strictly alternating runs removed the short-edit effect); the shared caches (256 MB swept before every edit changed
nothing); file access and module loading (the warm-up runs first, and the effect was the same in the last pairs as in
the first); a child's start overlapping the last child's exit (the two processes live for the whole sample); one part of
the collector alone (concurrent marking, concurrent sweeping, the parallel scavenge, the memory reducer, a fixed young
generation); `--single-threaded-gc` alone (it left the long-edit effect, fern +6.55% / -0.67%, and with the predictable
schedule fern took 800 against 668 ms); and V8's own schedule with the settling edit (rim and fern within 0.5% A/A, but
the box +5.75% A/A and 2.25% then 6.90% B/A).

## Run 13 (fc3c1bb, before the settling edit) and the working numbers

Run 13 (42 runs, 21 pairs, no settling edit): 10 rows within 5% with passing self-tests; box less a cone **5.35%**
(self-test +1.39 / -0.98); the pottery shelf **refused** (self-test +28.47 / -31.05). Data: `02-08-run13/`.

Working numbers, on those two samples alone, with the real tool's `measureSample` (`02-08-trace12/ab.mjs`,
`work1.log`); these were never a verdict:

- box B/A after the settling edit, `sceneDigest` and the working arrays (8cf562f's tree): 3.93%;
- the old after build against the new one (working arrays alone): -0.49%;
- box B/A at 6565014 (one generic reader): 5.53%; with one reader per kind (1c5e0f5): 3.51%;
- the pottery self-test with the settling edit, 8 runs over 2 pairs: +0.33% / +0.52%.

## The Node table, run 15 (1c5e0f5, 42 runs over 21 pairs; the pottery shelf 3 pairs)

| Sample | Before ms | After ms | Added (balanced) | Before first | After first | Scene's share | Self-test before first | Self-test after first |
|---|---|---|---|---|---|---|---|---|
| Art nouveau vase | 2162.4 | 2178.1 | 0.85% | +1.04% | +0.66% | 0.50% | -0.10% | +0.02% |
| Vine column | 2142.6 | 2126.0 | 0.39% | -0.11% | +0.89% | 0.41% | -0.01% | -0.24% |
| Fern sprout | 671.3 | 673.4 | 0.66% | +0.69% | +0.64% | 0.91% | +0.38% | +0.19% |
| Tulip lamp | 855.0 | 862.3 | 0.15% | -0.63% | +0.93% | 1.10% | +0.28% | +0.41% |
| Helix frames: planes facing every way | 185.7 | 187.2 | 0.81% | +0.88% | +0.74% | 0.82% | +0.00% | +0.43% |
| Pottery of ancient Italy, by period and form | 21179.1 | 1461.2 | -93.04% | -91.96% | -94.12% | 4.47% | +2.08% | -0.90% |
| Wall bracket, with options (switches, a component) | 624.1 | 626.6 | 0.98% | +0.91% | +1.05% | 0.70% | -0.59% | +0.68% |
| Box less a cone, rounded | 92.1 | 95.6 | 3.39% | +3.62% | +3.15% | 4.29% | +0.10% | -0.33% |
| Crank and connecting rod | 415.7 | 419.4 | 0.91% | +0.37% | +1.46% | 0.88% | -0.43% | +0.57% |
| 507: flywheel with a pin | 1839.3 | 1856.8 | 1.60% | +1.23% | +1.96% | 0.40% | +0.26% | -0.25% |
| 507: six windows | 858.5 | 860.7 | 1.36% | +1.07% | +1.66% | 0.65% | +0.83% | +0.39% |
| 507: rim and spoke | 173.2 | 180.7 | 4.18% | +3.28% | +5.09% | 1.48% | -0.61% | -0.35% |

The rim and spoke row moved from -0.41% (run 13) to 4.18%: its before build took 173.2 ms against 180.7 ms in run 13,
the after build 180.7 against 178.6. The settling edit sped the before build's rim edit by 4% and not the after
build's; its self-test passed (-0.61% / -0.35%). It is within 5%, but it is the row nearest the limit, and its share of
scene time is 1.48%: the rest is not the scene's.

## The browser table, run 16 (1c5e0f5, 22 edits per build; self-test on box less a cone -0.39% / +0.48%)

| Sample | Before ms | After ms | Added (balanced) | Before first | After first | Scene's share | Verdict |
|---|---|---|---|---|---|---|---|
| Editor: Art nouveau vase | 1945.1 | 1946.7 | -0.08% | +1.35% | -1.51% | 0.56% | ok |
| Editor: Vine column | 1876.5 | 1881.6 | -0.25% | +1.12% | -1.61% | 0.48% | ok |
| Editor: Fern sprout | 591.9 | 590.5 | -1.55% | -0.56% | -2.53% | 1.05% | ok |
| Editor: Tulip lamp | 738.2 | 735.0 | -0.41% | -0.28% | -0.53% | 1.28% | ok |
| Editor: Helix frames: planes facing every way | 193.4 | 195.7 | 1.65% | -2.27% | +5.58% | 0.77% | ok |
| Editor: Pottery of ancient Italy, by period and form | 14897.4 | 3300.6 | -76.87% | -74.19% | -79.56% | 1.94% | ok |
| Editor: Wall bracket, with options (switches, a component) | 558.7 | 556.8 | -0.26% | -0.82% | +0.30% | 0.79% | ok |
| Editor: Box less a cone, rounded | 102.1 | 103.2 | 1.37% | +0.69% | +2.06% | 3.90% | ok |
| Editor: Crank and connecting rod | 391.8 | 390.2 | 0.17% | +0.00% | +0.33% | 0.97% | ok |
| Editor: 507: flywheel with a pin | 1500.7 | 1504.2 | 0.66% | +5.02% | -3.70% | 0.49% | ok |
| Editor: 507: six windows | 698.3 | 702.5 | 1.73% | +3.21% | +0.24% | 0.77% | ok |
| Editor: 507: rim and spoke | 163.7 | 165.3 | 1.01% | +0.92% | +1.10% | 1.68% | ok |
| Viewer: Exact circle | 6.4 | 2.8 | -56.25% | -54.69% | -57.81% | 1.02% | ok |
| Viewer: Interpolated trefoil | 7.1 | 2.0 | -65.49% | -56.34% | -74.65% | 1.17% | ok |
| Viewer: Fitted superellipse | 6.7 | 2.6 | -61.94% | -64.18% | -59.70% | 0.65% | ok |
| Viewer: Handle rail | 5.7 | 1.6 | -73.04% | -73.04% | -73.04% | 0.97% | ok |
| Viewer: Sphere | 20.5 | 7.3 | -64.72% | -62.29% | -67.15% | 1.60% | ok |
| Viewer: Torus | 21.3 | 7.4 | -63.53% | -58.82% | -68.24% | 1.82% | ok |
| Viewer: Saddle | 21.7 | 8.0 | -63.51% | -62.82% | -64.20% | 1.59% | ok |
| Viewer: Vessel wall | 73.5 | 19.2 | -69.43% | -63.17% | -75.70% | 1.56% | ok |
| Viewer: Sculpted grip | 46.7 | 18.6 | -61.50% | -68.02% | -54.97% | 1.93% | ok |
| Viewer: Mug with filleted handle | 216.8 | 131.6 | -39.68% | -39.08% | -40.28% | 1.92% | ok |
| Viewer: Boss, circular fillet (G1) | 334.9 | 268.1 | -19.24% | -17.80% | -20.69% | 0.66% | ok |
| Viewer: Box, G2 corners | 783.8 | 715.8 | -8.30% | -7.83% | -8.76% | 0.27% | ok |
| Viewer: Boss, G2 fillet | 325.9 | 281.7 | -13.38% | -15.87% | -10.89% | 0.64% | ok |
| Viewer: Appliance lid | 1118.5 | 1071.7 | 13.88% | -6.16% | +33.93% | 0.18% | adds 13.88% to the edit, over 5% |
| Viewer: Measuring cup | 1208.7 | 1141.4 | -6.48% | -5.45% | -7.50% | 0.27% | ok |
| Viewer: Appliance base | 158.2 | 94.3 | -40.71% | -40.46% | -40.96% | 2.63% | ok |
| Viewer: Capped pipe | 128.4 | 117.8 | -8.64% | -8.64% | -8.64% | 0.52% | ok |
| Viewer: Appliance base mesh | 92.2 | 45.1 | -48.81% | -46.75% | -50.87% | 0.95% | ok |
| Viewer: Mesh with holes | 102.0 | 26.4 | -75.63% | -78.57% | -72.68% | 2.36% | ok |
| Viewer: Two cubes on one edge | 11.4 | 2.7 | -76.75% | -77.19% | -76.32% | 0.27% | ok |

Data: `02-08-run15/` (per-sample logs and JSON, `speed.json`, `speed-viewer.json`, the script), `02-08-run16/`
(`times/times.json`, `times.log`, the script), `02-08-trace13/` (the Appliance lid A/A), `02-08-trace11/` and
`02-08-trace12/` (the experiments). The load and swap of every run are in `02-08-runs.log`.

# 02-08 handoff (2026-12-12, 19:15 UTC): the balanced verdict is in (e21b29b), one cut (71058ad); 11 of 12 Node rows pass, "507: rim and spoke" is over at 7.89% and stayed over after 2 hours of tracing; stopped

## Where it stands (read this first)

**The owner's decision, 2026-12-12 (on #194):** the speed tools use an even run count, with each build first equally
often; the 5% verdict is read from the order-balanced estimate; both orders' medians are shown on the check page.
The green state below this section (dfce4e0, the run-10 table) was read with the old estimator (the median of all
paired differences) and is superseded. SUMMARY.md, STATE.md and ROADMAP.md still describe it; they were not updated,
because this work is not green.

- **e21b29b, the balanced verdict** (code worktree, branch claude/194-scene-apps):
  - `speed.mjs` refuses an odd run count and fewer than 8 runs.
  - `added` = the mean of the before-first and the after-first medians of the paired differences, over the median of
    all before runs. Each order's runs, medians and added time are recorded and printed.
  - The browser `--time` verdict (`screens.mjs`) and the scene's share use the same estimate.
  - The check page shows both orders under each verdict.
  - Covered by docs/check-pages.md and by tests: testSceneSpeed 13 passing, testScreens 23 passing.
- **Run 11** (e21b29b, the whole Node table, 42 runs per build, each build in its own process after the warm-up,
  15:58 to 17:06 UTC): 11 rows OK. Box less a cone was over at 6.11% (before first +5.94%, after first +6.28%).
- **71058ad, the cut**: `FaceEdges` evaluates its samples with its own loop over reused arrays, the same arithmetic as
  `Eval.rationalSurfacePoint`.
  - Same bytes: 204 line sets, 123180 segments, 0 differ (`02-08-trace11/samelines.log`).
  - A new @slow test in testScene compares every sample bit for bit, on the vase, 507/D, the cone cut and the crank.
  - Effect: `Parts.lines` went from 2.0 to 1.5 ms an edit in the engine. Box less a cone alone went from 6.11% to
    1.62%, and to 2.59% in the full table.
- **Run 12** (71058ad, the whole Node table, 42 runs, 17:52 to 19:00 UTC; load 1.5 to 2.8, swap 966 MB of 2048 MB):
  every row OK except **"507: rim and spoke", 7.89% balanced, OVER**:
  - before first: 160.0 to 154.7 ms, -1.79%;
  - after first: 154.6 to 182.1 ms, +17.57%;
  - its scene is 1.43 ms an edit, a share of 0.84%.

### The Node table by order (added time, %; 42 runs per build)

| Row | run 11 before first | run 11 after first | run 11 balanced | run 12 before first | run 12 after first | run 12 balanced |
|---|---|---|---|---|---|---|
| Art nouveau vase | 5.10 | -3.73 | 0.68 | 3.74 | -4.73 | -0.50 |
| Vine column | 2.72 | -1.70 | 0.51 | 4.20 | -2.40 | 0.90 |
| Fern sprout | 10.24 | -6.87 | 1.69 | 9.10 | -7.90 | 0.60 |
| Tulip lamp | 6.33 | -8.41 | -1.04 | 4.91 | -5.04 | -0.06 |
| Helix frames | 0.95 | 1.49 | 1.22 | -0.33 | -1.22 | -0.77 |
| Pottery (informational in Node) | -86.63 | -92.69 | -89.66 | -84.29 | -92.39 | -88.34 |
| Wall bracket | 1.34 | 0.52 | 0.93 | -0.53 | -1.03 | -0.78 |
| Box less a cone | 5.94 | 6.28 | **6.11** | 3.55 | 1.63 | 2.59 |
| Crank and connecting rod | 0.77 | 0.12 | 0.45 | 0.81 | -0.12 | 0.34 |
| 507: flywheel with a pin | 3.56 | -3.22 | 0.17 | 3.71 | -2.78 | 0.46 |
| 507: six windows | 1.64 | 1.88 | 1.76 | 0.78 | -0.36 | 0.21 |
| 507: rim and spoke | -7.34 | 14.67 | 3.66 | -1.79 | 17.57 | **7.89** |

Viewer: 20 examples, 42 runs, in both runs (`02-08-run11/speed-viewer.json`, `02-08-run12/speed-viewer.json`).

### Rim and spoke, traced (`02-08-trace11/`)

The cut in 71058ad can only remove work, yet this row went from 3.66% (run 11) to 7.89% (run 12). On the large rows,
the build that runs second is slower. On this row, the build that runs first is slower, and by more in one order
than in the other. The balanced estimator cancels an order effect only when it is the same size in both orders, and
here it is not.

| Experiment | Tool | Result |
|---|---|---|
| The table's way (each build in its own process), 12 runs | `apart.mjs` | 8.99% (before first +2.47%, after first +15.51%) |
| The same with a copy of the after build | `apart.mjs ... var-control` | 2.96% (-6.55%, +12.46%) |
| The after build with kept scenes bypassed (`sceneOf` returns `build()`) | `var-nokeep` | 3.50% (-4.97%, +11.97%): the kept scenes are not the cause |
| The after build's scene timers off (`apart(after, false)`) | `vs/` | 10.38% (+7.41%, +13.34%) |
| The after build against a copy of itself, twice | `var-same` | -2.71% (-10.31%, +4.88%) and 0.57% (-9.69%, +10.82%) |
| Collector on the main thread only (`node --single-threaded-gc`), twice | `apart.mjs` | 5.24% (+3.98%, +6.49%) and 2.68% (+0.09%, +5.26%) |
| One build, one process, edits back to back, 30 runs | `gap.mjs` | before 155.1, after 160.1 ms: +3.2% |
| The same, with another core kept busy | `gap.mjs` | before 156.1, after 163.8 ms: +4.9% |
| The same with a 155 ms pause between edits | `gap.mjs` | before 160.1, after 162.2 ms: +1.3% |
| The same with a 200 ms pause, no busy core | `gap.mjs` | before 196.1, after 199.9 ms: +1.9% |
| The after build with no view mesh (diagnosis only) | `var-noview` | -6.04% and -9.42%: building the view mesh is this row's added work |

`Graph.evaluate` was timed in each process (`evalpid.log`). The order effect sits in `evaluate`, which is the same
code on both builds: about 178 ms when the build runs first in a pair and about 153 ms when it runs second. GC traces
(`apart-gc.log`) show the same collector work in both processes: 949 and 945 scavenges, about 100 ms in total each,
and 8 mark-compacts each.

**Reading.** On this row the speed table measures a bimodal effect of the process that runs first. The collector's
helper threads are part of it: with `--single-threaded-gc`, the two orders come within 2 to 5 points of each other.
The after build's own added work, measured in one process with no pairing, is 1.3 to 4.9%. At 42 runs, the table's
balanced value on this row moves by about 4 points from run to run (3.66% and 7.89% at code that only lost work), so
the row sits on the 5% line. Bypassing the kept scenes did not change it (trace7 already found no
after-build CPU cost over 0.5 ms an edit in any function).

## Not done (the stop, as the task asked: "Stop with the breakdown if a row stays over after about 2 hours of tracing")

- Rim and spoke is over in run 12. The run count was not raised.
- Questions for the owner:
  - Should the Node table run with `--single-threaded-gc` in each child, so the order effect is not mostly the
    collector's threads? That is a change to the measuring tool.
  - Or should it time each build with a pause between edits?
- The browser rows were not re-checked with the balanced estimator.
  - The chosen way is to re-time them with 22 runs (`02-08-run6b/run6b.sh`, about an hour; pottery last, with
    `--timeout 1800`). It measures the final code, with each build first in 11 runs.
  - Recomputing run 5's 21 runs by dropping run 21 (`02-08-trace11/rebalance.mjs`) would measure 57d1242's code, not
    71058ad's, and would drop a pair chosen after the fact.
- Not run at 71058ad: the pictures (all 32), the check page, `npm run gate:fast`, the full testScene, audit:tools.
- The PR body draft, SUMMARY, STATE and ROADMAP were not updated.
- **Before tree kept** for the reruns: `/private/tmp/claude-502/s/546047625057/scratchpad/02-08/check-before`
  (detached at 8f7c34a, built). Remove it with `git worktree remove --force` when done.
- The scratch builds `var-*` and `vs/` (under the same `02-08/`) are patched copies used only for diagnosis.

**Data:** `02-08-run11/` and `02-08-run12/` hold per-sample JSON and logs, the scripts, and `runs.log` with load and
swap for every run. `02-08-trace11/` holds the trace tools and logs.


# 02-08 handoff (2026-12-12, 14:20 UTC): green. Every row passes both 5% tests in both tables; docs, pairs, page, gate, PR body and SUMMARY done; review, push and PR left to the coordinator

## Where it stands (read this first)

**Correction (2026-12-12, after the review of dfce4e0):** an earlier version of this paragraph called the re-timing
below an owner's decision. It was not one in words. After run 6, the orchestrator read the owner's decisions of
2026-12-11 and 2026-12-12 on #194 as meaning three things: the Node table's added time is a verdict too, noise is
answered with more runs under the same rule, and what stays over is traced and cut. On that reading it asked for the
two rows to be re-timed with 21 runs, then the whole table with 21 and then 41 runs. The owner has not said in words
that more runs answer noise in the Node table. The runs below rest on the orchestrator's reading, and the owner can
still overrule it.

- **Run 7** (10:45 UTC, 8721745, 21 runs, the two rows of run 6 alone): helix frames 2.67%, box less a cone 3.18%.
- **Run 8** (10:46 to 11:38, the whole table at 21 runs): one row over, "507: rim and spoke" at 5.88% (it was 2.00% at
  9 runs).
- **Traced** (`02-08-trace7/`): a CPU profile of rim and spoke on both builds, 41 edits each, shows no cost in the after
  build (median before 176.1 ms, after 173.5 ms; the self-time difference is under 0.5 ms an edit in every function). Its
  paired differences are bimodal: the build that runs first in a pair is about 25 ms slower, on both builds. The median
  of a ±20 ms bimodal spread lands on either cluster's inner edge, so a 9-run or 21-run verdict on a 160 ms edit swings.
  The 41-run re-time of rim and spoke alone (run 9): 1.39%.
- **Run 10** (11:43 to 12:50, the whole Node table at 41 runs, one sample per invocation, each build in its own process,
  merged): **all 12 within 5%**, largest 2.59% (Box less a cone, rounded). Swap rose from 838.69 MB to 1426.75 MB used
  during the run; load stayed under 3.3.
- **Browser shares recomputed** with run 10's Node scene times on run 5's runs (57d1242): **32 of 32 within 5% on both**;
  largest added 2.86% (Box less a cone), largest share 3.98% (pottery).
- **Docs: dfce4e0** (the draft applied, with run 10's and run 5's numbers and `Shelf.boxes`).
- **Pictures at dfce4e0: 32 of 32 at 0 pixels** (`02-08-screens-dfce4e0.json`).
- **gate:fast at dfce4e0** on the clean committed tree: exit 0, 1437 untagged + 106 @slow passing, 0 failing.
- **Check page** built locally, not published: `/private/tmp/claude-502/s/546047625057/scratchpad/02-08/page/index.html`.
- **PR body** drafted (`02-08-pr-body.draft.md`): placeholders only for the verdict and the page link.
- **SUMMARY, STATE, ROADMAP, REQUIREMENTS** updated.
  - `state.advance-plan` refused STATE.md's position format, and `update-progress` skipped: the milestone heading is
    missing in ROADMAP.md.
  - The session, the metric and the decisions are recorded.
- The before tree was removed at the end, since the work finished green.
- **Data:**
  - `02-08-speed.json` is run 10's.
  - `02-08-times.json` holds run 5's browser runs with run 10's shares; the original run 5 file is
    `02-08-times.run5.json`.
  - The rest is in `02-08-run7/`, `02-08-run8/`, `02-08-run9/` and `02-08-run10/` (logs, scripts, `runs.log`, the gate's
    log).


# Run 6 handoff (2026-12-12, 10:40 UTC): the warm-up is in; all 32 browser rows now pass both tests, but 2 of the 12 Node rows are over 5% on their own added time; stopped

## Where it stands (read this first)

The owner's decision of 2026-12-12 on #194: the Node speed table warms the scene code up once before timing any sample,
as the browser timings do; its own commit; then re-measure the Node table, recompute the browser shares, and carry on
with the docs, the page, the gate, the PR body and SUMMARY/STATE/ROADMAP if every row passes both 5% tests.

- **Built: 8721745**, "Warm the speed table's scene code up once before it times any sample, on both builds alike
  (#194)".
  - Editor rows: each build's session (each in its own process) evaluates `WARMUP_DOC` before its first run, untimed and
    not counted. `WARMUP_DOC` is a box and a cylinder; it is evaluated once as a shelf and once as one output, each on a
    view of its own. Both builds answer it the same way (9 replies each, about 0.3 s).
  - Viewer rows: every example is answered once, untimed, before any is timed.
  - docs/check-pages.md says so. Two new tests in testSceneSpeed check that the warm-up runs, builds 6 scenes, counts no
    scene time and no `Parts.of` call, and is not among the timed answers (12 passing).
- **Node table re-measured at 8721745** (`02-08-run6/`, 10:00 to 10:32 UTC): 12 editor samples, each build in its own
  process, 9 runs after 2, pottery alone with its edit given by hand; the viewer's 20 examples, 9 runs.
  - The exact circle's scene time is now 0.030 ms (it was 0.192 ms when timed first).
- **Browser shares recomputed** with these Node scene times on run 5's browser runs (57d1242; the later commits change no
  scene byte; `02-08-run6/reshare.mjs`, using screens.mjs's own `timeRow` and `nodeSceneTime`;
  `02-08-run6/times-reshared.json`). I did not re-time the browser.
  - **All 32 browser rows are within 5% on both tests.**
  - Largest added: 2.86% (Box less a cone, rounded). Largest share: 3.63% (Box less a cone); pottery 3.51%; the circle
    0.90% (was 6.19%).
- **But the Node table's own verdict now fails on 2 of its 12 rows** (the time the after build adds in Node; speed.mjs
  marks it "OVER 5%", and the page would show it). Neither row fails in the browser:
  - "Helix frames: planes facing every way": 5.86% (151.9 -> 156.3 ms; the paired difference's median is 8.9 ms,
    p25/p75 -1.3/19.5). Run 5 had 0.58%; the browser has -0.41%.
  - "Box less a cone, rounded": 11.25% (81.7 -> 88.8 ms; median 9.2 ms, p25/p75 -2.9/17.3). Run 5 had -6.23%; the
    browser has 2.86% over 21 runs.
  - Both are 9-run medians of edits under 160 ms, with spreads wider than the difference. With the warm-up, the before
    build got faster on box less a cone (96.6 -> 81.7 ms) and the after build barely moved (90.5 -> 88.8 ms).
  - I did not run them again looking for a green result.
- Stopped here, as the decision says ("if anything fails, stop with the breakdown"). Not done: the docs commit, the
  picture pairs (no code changed since 57d1242 except the check-page tool and tests, and 10fee15's loop, which keeps the
  same bytes), the check page, the PR body, SUMMARY/STATE/ROADMAP. Nothing pushed.
- **gate:fast passes at 8721745** on the clean committed tree (exit 0; 1437 untagged tests passing, then 106 @slow
  tests of the touched spec files, 0 failing; `02-08-run6/gate-fast-8721745.log`). The before tree
  is kept.

**Question for the owner (one line):** must the Node table's added time pass 5% too, now that both rows it fails
(helix 5.86%, box less a cone 11.25%, 9-run medians of 9 ms on 80 to 160 ms edits) are within 5% in the browser
(-0.41%, 2.86% over 21 runs)? Or is the browser the verdict and the Node table the source of scene times only?

### The Node table at 8721745, with the warm-up

| Sample | Before ms | After ms | Added | Paired diff ms, median (p25/p75) | Scene ms | Scene's share in Node |
|---|---|---|---|---|---|---|
| Art nouveau vase | 2008.5 | 2029.3 | 0.11% | 2.2 (-7.8/20.8) | 8.80 | 0.44% |
| Vine column | 1967.5 | 1976.9 | 0.62% | 12.3 (-28.6/29.7) | 6.86 | 0.35% |
| Fern sprout | 596.9 | 602.2 | 1.95% | 11.7 (-6.1/30.4) | 4.00 | 0.67% |
| Tulip lamp | 756.1 | 755.9 | 1.13% | 8.5 (-28.1/29.8) | 4.27 | 0.56% |
| Helix frames: planes facing every way | 151.9 | 156.3 | **5.86%** | 8.9 (-1.3/19.5) | 1.14 | 0.71% |
| Pottery of ancient Italy, by period and form | 16922.9 | 1886.8 | -89.15% | -15087.3 (-15721.5/-14446.1) | 115.14 | 5.89% |
| Wall bracket, with options (switches, a component) | 556.6 | 556.8 | 0.14% | 0.8 (-25.9/9.8) | 2.79 | 0.46% |
| Box less a cone, rounded | 81.7 | 88.8 | **11.25%** | 9.2 (-2.9/17.3) | 3.64 | 3.80% |
| Crank and connecting rod | 348.1 | 361.8 | 3.50% | 12.2 (7.7/35.2) | 2.72 | 0.73% |
| 507: flywheel with a pin | 1697.0 | 1700.0 | 0.97% | 16.5 (-24.8/26.2) | 5.60 | 0.33% |
| 507: six windows | 764.2 | 774.4 | 1.32% | 10.1 (-0.7/14.0) | 2.99 | 0.39% |
| 507: rim and spoke | 169.7 | 171.0 | 2.00% | 3.4 (1.4/18.7) | 1.17 | 0.71% |

Viewer scene times at 8721745 (ms, median of 9): circle 0.030, trefoil 0.034, superellipse 0.032, rail 0.034, sphere
0.124, torus 0.131, saddle 0.128, vessel wall 0.306, grip 0.367, mug 2.635, the rest in `02-08-run6/speed.json`.

Machine: start 09:56:06, load 2.45 2.25 4.34, swap 854.69 MB used of 2048 MB; after the editor rows, 10:18:20, load 3.51
4.76 4.52, swap 838.69 MB; after pottery, 10:32:31, load 2.89 3.48 3.93.


# Run 5 handoff (2026-12-12, 09:40 UTC): kept scenes built; 31 of 32 rows within 5% on both tests; the exact circle fails on the scene's share (6.19%), a warm-up artefact of the Node measurement; stopped

## Where it stands (read this first)

The owner's decision of 2026-12-12 on #194: start fix (1), keep each unchanged output's scene in the engine, with no
protocol change; then re-measure the Node speed table, re-time the 32 browser rows and re-take the 32 picture pairs, and
carry on with the docs and the rest only if every row is within 5% on both the added time and the scene's share. The
owner's addition of the same day: shape the cache for #315 (fingerprints), with a verifying trace, one entry per output
and room for its fingerprint.

- **Built**: 57d1242 keeps each output's scenes in the engine (`src/engine/KeptScenes.ts`). On the pottery shelf in Node an
  edit now builds 2 scenes, not 146: 1.74, 1.97 and 1.88 s for three edits through `Engine.handle` (5de483b: 2.7 s of
  engine stages). Replies are unchanged (same fields, same bytes; 3 new tests compare kept with scratch, byte for byte).
- **Run 5** (all 32 rows at 57d1242 against 8f7c34a, 21 edits per build): **no row adds more than 2.86%**; 31 rows are
  within 5% on the scene's share too (pottery 4.47%, was 8.50%). **One row fails: the exact circle, 6.19% on the share.**
- **Why the circle fails**: its Node scene time (0.19 ms) is the first example's, not the circle's. `speed.mjs --apps
  viewer` times the viewer's examples in order, 2 warm-ups each, and the circle comes first, so it pays for warming up
  `ViewScene.of`. Timed after the other three curve examples, the same scene (19704 bytes) takes 0.024 ms, a share of about
  0.7% (`02-08-trace/circle-order.mjs`, two processes in each order, below). The rule was not loosened and the measurement
  was not changed: changing how the speed table warms up is a change to a gate, for the owner to decide.
- **Pictures**: 32 of 32 pairs at 0 pixels at 57d1242 (`02-08-screens-57d1242.json`).
- **gate:fast** was red on this branch before this round, from earlier commits (it had not been run on them): at 57d1242
  `audit:tools` stopped on 5de483b's ViewScene loop (21 indexed-access errors against a baseline of 19) and 2baf6f2's
  unused export `boxes` in Shelf.ts (knip); 10fee15 fixes both and records the lower count (19 -> 15; same scene bytes
  on all 20 viewer examples, 21 specs passing). Then one untagged test failed, testGateWatchdog's quiet limit:
  testViewerScene (f4a90ed) declared `budget(900000)` above the watchdog's 600 s; 24c92db gives it 600 s (its slowest
  test takes 15.8 s). **`npm run gate:fast` passes at 24c92db on the clean committed tree** (09:31 to 09:39 UTC, exit 0: layers, lint 44
  warnings of a cap of 50, ratchets, audit:tools, build; 1435 untagged tests passing, then the @slow tests of 33 touched
  spec files, 106 passing; 0 failing, 0 pending; log `02-08-run5/gate-fast-24c92db.log`). Run 5 and the pairs are at 57d1242; the two later commits change no scene byte (checked
  above) and were not re-timed.
- Stopped here, as the decision says. Not done: the docs commit (the draft still applies; its "In Node" numbers must
  become run 5's and its Shelf section name `Shelf.boxes`), the check page, the PR body, SUMMARY, STATE, ROADMAP.
  Nothing pushed. Branch head: 24c92db (57d1242, 10fee15, 24c92db new in this round).
  The before tree is kept: `/private/tmp/claude-502/s/546047625057/scratchpad/02-08/check-before` (8f7c34a, built).

**Question for the owner (one line):** may `speed.mjs` warm up `ViewScene.of` once on every example before it times any of
them (its own commit, then re-time the circle), or does the circle's 6.19% stand as a failure?

## Fix (1): the kept scenes (57d1242)

- One entry per output name per view of each connection: the result its scenes were built from, and its analysis and
  view scenes, each with its trace and a `fingerprint` field left null for #315 to fill once, when a scene is built.
- A scene is reused only when its trace verifies, checked on each request, not by a dirty flag: the same result object
  from the graph's content-hash cache (the output's node, inputs and every upstream result unchanged), the same output
  name, face names, looks and mesh settings (`Meshes.DISPLAY`, `Meshes.ON_FACE`), and the result's surfaces bit for bit
  as they were when the scene was built (the exact shell moves control points in place, #220). Cited: Mokhov, Mitchell and
  Peyton Jones, "Build Systems a la Carte", ICFP 2018 (the comment on `traceOf`).
- A renamed or swapped output finds another result object under its name, so it never takes the old entry. An output
  that leaves the document is let go at the view's next request; a view's entries go with its connection.
- Copy against rebuild (pottery shelf, Node): copying all 146 kept scenes (217 MB) takes 0.56 to 0.89 s over three
  rounds, about what `Parts.of` alone takes to build them (0.52 to 0.58 s, the same bytes to allocate); building them from
  the results costs far more (the exact corner normals alone were 19 s of an edit without kept normals). The engine
  copies on send, so a transfer never detaches what is kept.
- Memory: 217 MB of kept scenes for pottery's 73 outputs, on top of the graph's cache (docs/engine.md, known limits). The
  kept corner normals of 8028f0d (about 300 MB) are removed: a kept scene holds what they saved.
- The speed table now times `KeptScenes.copy` and `KeptScenes.surfaces` as the scene's time (`speed.mjs` `wrapParts`,
  docs/check-pages.md), so an output sent from the cache is not counted as free.
- Tests (`test/testEngineKept.cjs`, 3): an output an edit leaves alone is not rebuilt and equals the scene built from
  scratch, byte for byte, on the shelf and on one-output requests; wall-bracket (#220) is rebuilt once after the shell,
  then kept, each equal to scratch; a parameter, an upstream node, the looks, a rename, two names swapped, and a removed
  then re-added output each rebuild exactly the changed scenes, and a removed output's buffers are let go. Each test fails
  when the trace leaves out the looks or the surfaces, or when the kept copy itself is sent. 160 engine, scene, speed and
  graph specs passing, their engine-meshes digests unchanged; testEditorScene 7 passing.

## Run 5: all 32 rows with kept scenes, 21 timed edits per build (2026-12-12 08:08 to 09:03 UTC)

At 57d1242 against 8f7c34a, the method of run 4 (`02-08-run5/run5.sh`: each sample in its own process with fresh
Chromes, pottery last and alone with `--timeout 1800`), merged by `02-08-run4/merge-times.mjs`. The scene times are the
Node ones re-measured at 57d1242 (`02-08-speed.json`: `speed.mjs` editor, 12 samples, each build in its own process, 9
runs after 2; pottery alone with its edit given by hand, `--edit nodes.EBA_cup.in.outer`, put in by
`02-08-run5/put-row.cjs`; the viewer's 20 examples, 9 runs after 2). Data: `02-08-times.json` (run 4 kept as
`02-08-times.run4.json`, its speed file as `02-08-speed.run4.json`); logs, scripts and `runs.log` in `02-08-run5/`.

Node speed table at 57d1242: every editor sample adds at most 3.63% ("507: six windows"); pottery 16820 -> 1942 ms
(-88.24%), its scene 145 ms (7.98% of the rest in Node, the copies of 144 unchanged scenes and the 2 changed ones built).

Machine (`sysctl vm.loadavg vm.swapusage`): Node table from 07:32:00, load 1.66 2.12 2.26, swap 862.69 MB used of
2048 MB. Browser rows from 08:08:05, load 2.33 2.29 2.23, swap 862.69 MB; after the 31 other rows, 08:43:10, load 8.19
9.25 7.34 (the run's own Chromes), swap 862.69 MB; after pottery, 09:02:31, load 11.27 12.44 11.46, swap 854.69 MB.
Exit 0 on all 32.

| Sample | Before ms | After ms | Added | Paired diff ms, median (p25/p75) | Scene's share | Worker before → after | Drawing before → after |
|---|---|---|---|---|---|---|---|
| Editor: Art nouveau vase | 1955.3 | 1966.7 | 1.27% | 24.8 (-12.9/42.0) | 0.35% | 1948.0 → 1964.2 | 7.4 → 2.6 |
| Editor: Vine column | 1892.8 | 1882.2 | -0.81% | -15.3 (-29.4/22.0) | 1.70% | 1885.7 → 1879.4 | 7.0 → 2.3 |
| Editor: Fern sprout | 583.9 | 594.8 | 2.21% | 12.9 (-12.7/28.4) | 0.70% | 579.4 → 592.8 | 4.4 → 1.9 |
| Editor: Tulip lamp | 739.6 | 737.1 | -0.39% | -2.9 (-7.5/2.1) | 0.55% | 733.9 → 735.1 | 5.3 → 2.1 |
| Editor: Helix frames: planes facing every way | 193.8 | 195.5 | -0.41% | -0.8 (-7.3/7.6) | 0.58% | 171.5 → 173.8 | 22.4 → 22.0 |
| Editor: Pottery of ancient Italy, by period and form | 14433.5 | 3397.0 | -74.50% | -10753.6 (-11953.1/-9524.9) | 4.47% | 13657.8 → 2564.4 | 91.1 → 802.9 |
| Editor: Wall bracket, with options (switches, a component) | 554.0 | 554.7 | 0.02% | 0.1 (-5.5/3.8) | 0.50% | 551.6 → 552.4 | 2.7 → 2.1 |
| Editor: Box less a cone, rounded | 101.4 | 103.9 | 2.86% | 2.9 (1.3/5.2) | 2.65% | 99.9 → 102.6 | 1.6 → 1.3 |
| Editor: Crank and connecting rod | 391.5 | 392.6 | -0.03% | -0.1 (-6.5/6.7) | 0.67% | 388.6 → 390.7 | 3.2 → 1.7 |
| Editor: 507: flywheel with a pin | 1494.5 | 1506.6 | -0.85% | -12.7 (-54.7/68.9) | 0.39% | 1490.6 → 1504.6 | 3.7 → 2.0 |
| Editor: 507: six windows | 705.0 | 703.5 | 0.51% | 3.6 (-8.7/21.0) | 0.42% | 702.3 → 701.6 | 2.7 → 1.8 |
| Editor: 507: rim and spoke | 163.9 | 164.3 | 0.06% | 0.1 (-1.7/2.9) | 0.79% | 162.7 → 163.3 | 1.4 → 1.1 |
| Viewer: Exact circle | 7.4 | 3.3 | -56.76% | -4.2 (-4.5/-3.8) | 6.19% | 0.6 → 0.7 | 6.9 → 2.6 |
| Viewer: Interpolated trefoil | 6.3 | 3.3 | -55.56% | -3.5 (-5.2/-2.4) | 1.65% | 0.8 → 0.9 | 5.3 → 2.5 |
| Viewer: Fitted superellipse | 7.4 | 3.4 | -54.05% | -4.0 (-4.4/-3.2) | 1.29% | 0.8 → 1.0 | 6.4 → 2.6 |
| Viewer: Handle rail | 7.2 | 3.0 | -61.11% | -4.4 (-5.0/-4.2) | 1.32% | 0.4 → 0.5 | 6.8 → 2.5 |
| Viewer: Sphere | 20.9 | 8.4 | -61.24% | -12.8 (-13.4/-11.2) | 3.37% | 4.4 → 4.4 | 16.3 → 3.9 |
| Viewer: Torus | 21.1 | 6.7 | -64.93% | -13.7 (-13.9/-12.7) | 4.11% | 4.4 → 4.4 | 16.5 → 2.3 |
| Viewer: Saddle | 21.4 | 7.1 | -66.36% | -14.2 (-14.7/-13.3) | 2.24% | 4.3 → 4.3 | 16.9 → 2.6 |
| Viewer: Vessel wall | 73.4 | 22.0 | -69.89% | -51.3 (-61.4/-41.0) | 1.42% | 12.7 → 12.5 | 62.4 → 7.7 |
| Viewer: Sculpted grip | 57.5 | 19.1 | -66.96% | -38.5 (-52.3/-32.5) | 1.89% | 13.8 → 13.8 | 43.6 → 5.6 |
| Viewer: Mug with filleted handle | 221.1 | 132.7 | -38.99% | -86.2 (-91.6/-81.0) | 1.97% | 123.4 → 123.9 | 99.8 → 8.6 |
| Viewer: Boss, circular fillet (G1) | 326.2 | 277.4 | -12.88% | -42.0 (-65.3/-37.7) | 0.65% | 273.0 → 271.1 | 52.5 → 6.4 |
| Viewer: Box, G2 corners | 821.4 | 757.1 | -8.18% | -67.2 (-72.0/-60.0) | 0.26% | 750.0 → 745.5 | 70.4 → 8.9 |
| Viewer: Boss, G2 fillet | 349.4 | 299.3 | -13.25% | -46.3 (-65.6/-34.2) | 0.76% | 288.6 → 286.2 | 56.2 → 12.2 |
| Viewer: Appliance lid | 1187.8 | 1091.8 | -10.24% | -121.6 (-561.8/-51.5) | 0.26% | 1112.1 → 1086.4 | 67.4 → 8.8 |
| Viewer: Measuring cup | 955.5 | 880.8 | -8.15% | -77.9 (-656.5/-45.1) | 0.43% | 870.8 → 875.4 | 87.7 → 8.5 |
| Viewer: Appliance base | 162.1 | 100.3 | -36.15% | -58.6 (-66.8/-55.4) | 2.54% | 88.9 → 89.3 | 73.3 → 9.5 |
| Viewer: Capped pipe | 128.6 | 118.6 | -8.86% | -11.4 (-13.6/-7.7) | 0.49% | 114.7 → 115.1 | 14.1 → 3.2 |
| Viewer: Appliance base mesh | 94.1 | 47.7 | -47.29% | -44.5 (-53.8/-37.7) | 0.93% | 40.8 → 40.6 | 54.3 → 7.2 |
| Viewer: Mesh with holes | 105.2 | 23.1 | -78.61% | -82.7 (-90.6/-77.5) | 2.71% | 15.1 → 15.7 | 90.3 → 7.4 |
| Viewer: Two cubes on one edge | 11.5 | 2.8 | -76.52% | -8.8 (-9.1/-8.2) | 0.27% | 0.2 → 0.3 | 11.3 → 2.5 |

Over 5%: 1. (a) before 20 ms or more: none. (b) under 20 ms: Viewer: Exact circle -56.76%.
Within 5%: 31 (the largest 2.86%); scene's share at most 6.19%; refused 0; runs 21.

Pottery: the worker 13658 -> 2564 ms; the page 91 -> 803 ms (the before build's uploads overlap its 13.7 s worker).

### The circle, measured in both orders (`02-08-trace/circle-order.mjs`, the worker driven as `speed.mjs` drives it)

| Order | Circle, median of 9 after 2 | Trefoil | Superellipse | Rail |
|---|---|---|---|---|
| circle first (as `speed.mjs`) | 0.192 ms, 0.143 ms | 0.069, 0.044 | 0.041, 0.041 | 0.040, 0.040 |
| circle last | 0.024 ms, 0.024 ms | 0.073, 0.087 | 0.042, 0.048 | 0.023, 0.024 |

The scenes are 19704 to 21288 bytes each. Against the browser's 3.3 ms, 0.024 ms is a share of 0.73%.


# Run 4 handoff (2026-12-12, earlier): stopped after the cuts; no row adds more than 1.96%, but 9 rows are over 5% on the scene's share

## Where it stands (read this first)

The owner's decisions of 2026-12-12 on #194: trace and cut the browser cost of pottery, the sphere and two cubes, and
every per-edit or per-part cost that multiplies on large graphs; fix the lingering `screens.mjs`; then re-time all 32
rows (21 edits per build) and re-take the 32 picture pairs; stop if a row is still over 5%.

- Six commits on `claude/194-scene-apps` (below), each with its measured effect. Nothing pushed.
- Run 4 (all 32 rows, 21 timed edits per build, at 8028f0d against 8f7c34a): **no row adds more than 1.96%** to its
  edit; 25 rows are faster, 13 of them by half or more (pottery 14.9 s -> 6.0 s, the sphere 20.5 -> 8.1 ms, two cubes
  10.4 -> 2.2 ms). But **9 rows fail the 5% rule on the scene's share** (`screens.mjs`: the scene's own time in Node
  over the rest of the after edit): the cuts made the rest of each edit faster, so the scene's unchanged time is now a
  larger share. The rule was not loosened.
- One more cut after run 4 (5de483b, the viewer's scene 2 to 4 times faster in Node) brings the 8 viewer rows' shares
  to at most 4.96% against run 4's browser medians, which is a projection, not a run: the viewer rows were not re-timed
  at 5de483b. Pottery's share (8.50%) is the editor's scene (`Scenes.part` for 146 parts an edit) and is not cut.
- Pictures: 32 of 32 pairs at 0 pixels at 8028f0d and again at 5de483b, the final commit (`02-08-screens-8028f0d.json`, `02-08-screens-5de483b.json`).
- Stopped here, as the decision says ("if any row is still over 5% ... stop and report"); the tracing had used 2 h 46 min
  of the 4 h.

**Question for the owner (one line):** with the edits now faster than before, should the scene's share be cut further
(next: keep each unchanged output's scene in the engine, as its normals are kept now), or read against the before
build's edit?

## The cuts (traced 01:23 to 04:10 UTC)

Method: headless Chrome 159 (SwiftShader) driven over the DevTools protocol, `Tracing` with CPU sampling on the page and
the worker and V8's GC events, both builds; per-edit windows marked with `performance.mark` (`02-08-trace/trace.mjs`,
`windows.mjs`, `show.cjs`); a count of the page's WebGL uploads per edit (`bufferData` wrapped, in `trace.mjs`); and
Node timings stage by stage (`stages.mjs`, `viewscene.mjs`, `shelfcost.cjs`).

| Commit | What | Measured |
|---|---|---|
| 1cbf459 | `screens.mjs` exits once its browsers are closed: Chrome's helpers (chrome_crashpad_handler, GoogleUpdater) held its stderr pipe | test in testScreens fails without it (ETIMEDOUT), 22 passing |
| 817017f | the viewer keeps its materials and parses its colours once: show() disposed every material, so three.js compiled the shaders again on every example (getProgramInfoLog 9.4 ms of the sphere's 17 ms page time), and paint() parsed a CSS colour per vertex (setStyle 3.1 ms) | trace, 20 edits: sphere 22.4 -> 8.5 ms, two cubes 11.2 -> 2.6 ms |
| 2baf6f2 | the editor lays its shelf out from each part's box, read once (`Shelf.boxes`), not `Shelf.arrange( Scenes.merge( every drawn part ) )` on every arrival, which grew with the square of the parts | Node, pottery: 135 ms -> 1.1 ms an edit, same layout |
| 8028f0d | the engine keeps each result's corner normals (`PackOptions.keep`) and `Graph` its closedness: a shelf edit repacked all 73 outputs, 72 of them from the cache, projecting every corner again (both builds) | Node, pottery edit: engine stages 20.4 s -> 2.7 s |
| 5de483b | `ViewScene.of` writes fields, indices and picks in one plain loop each (Float32Array.from with a mapping function was 64.5% of its time) | Node: mug 9.08 -> 2.38 ms, appliance base 7.86 -> 2.58, same bytes on all 20 examples |

Tried and dropped: drawing the editor's view once per animation frame (no gain: 4 edits 3.9, 4.7, 2.9, 4.9 s with it,
4.1, 4.2, 3.3, 3.4 s without, at 8028f0d).

Where pottery's browser time went before the cuts (pottery2-before/after traces, 3 edits each): the worker about 13 s
an edit on both builds, mostly `Meshes.analysis` and `Meshes.view` repacking the 72 unchanged outputs; the page mostly
WebGL `bufferData` (SwiftShader), 182 MB of analysis meshes and 26 MB of view meshes uploaded again every edit, on both
builds. The after build's "+0.9 s worker" of run 3 was mostly the page's backlog: the reply time is taken when the
page's listener runs, behind the uploads. The kept normals (8028f0d) cost memory: 36 bytes a triangle per mesh, about
300 MB for pottery's 8.5 million triangles, for as long as the graph's cache keeps the result (docs/engine.md).

Per-part costs still there, not cut (each grows with the outputs of a graph):

- The engine sends every output again on each shelf edit, and the page builds and uploads all of them again
  (pottery: 146 part replies, about 208 MB an edit, 2 to 5 s of `bufferData` on SwiftShader). Skipping an unchanged
  part needs a reply field saying so (a protocol change, the owner's call) or the page comparing bytes.
- `Parts.of` (`Scenes.part`) for each unchanged output: about 0.5 s of each pottery edit in Node (50 ns a triangle,
  spread over `split` and `part`, no single slow line); this is pottery's scene share.
- `Parts.lines` for each output, about 50 ms an edit.

## Run 4: all 32 rows after the cuts, 21 timed edits per build (2026-12-12 03:02 to 03:56 UTC)

At 8028f0d against 8f7c34a, the method of run 3 (`02-08-run4/run4.sh`: each sample in its own process with fresh
Chromes, pottery last and alone with `--timeout 1800`), merged by `02-08-run4/merge-times.mjs`. Data:
`02-08-times.json` (run 3 kept as `02-08-times.run3.json`); logs, the list, the scripts and `runs.log` in `02-08-run4/`.
The scene times are the Node ones of `02-08-speed.json` (editor 9bc9c65, viewer 77186f5), as in run 3.

Machine (`sysctl vm.loadavg vm.swapusage`): start 03:02:28, load 3.14 4.61 3.73, swap 1246.75 MB used of 2048 MB;
after the 31 other rows, 03:37:25, load 7.03 8.71 6.93 (the run's own Chromes), swap 1246.75 MB; after pottery,
03:55:31, load 12.07 12.52 11.19, swap 1246.75 MB. No `screens.mjs` lingered (exit 0 on all 32, no watchdog).

| Sample | Before ms | After ms | Added | Paired diff ms, median (p25/p75) | Scene's share | Worker before → after | Drawing before → after |
|---|---|---|---|---|---|---|---|
| Editor: Art nouveau vase | 1949.9 | 1952.0 | 0.74% | 14.4 (-32.4/31.8) | 0.60% | 1940.2 → 1949.2 | 7.4 → 2.6 |
| Editor: Vine column | 1875.0 | 1882.3 | 0.91% | 17.1 (-31.6/31.0) | 0.68% | 1868.6 → 1879.3 | 7.1 → 2.4 |
| Editor: Fern sprout | 600.7 | 598.2 | 0.57% | 3.4 (-23.0/16.2) | 0.63% | 596.4 → 596.3 | 4.4 → 1.9 |
| Editor: Tulip lamp | 738.9 | 734.6 | -0.91% | -6.7 (-18.2/7.7) | 0.50% | 733.7 → 732.8 | 5.4 → 2.0 |
| Editor: Helix frames: planes facing every way | 196.3 | 195.6 | -0.56% | -1.1 (-2.6/0.6) | 0.51% | 173.9 → 173.9 | 22.2 → 21.6 |
| Editor: Pottery of ancient Italy, by period and form | 14908.9 | 6043.5 | -60.61% | -9036.5 (-9705.5/-8529.6) | 8.50% | 13737.6 → 2778.7 | 1627.2 → 3257.8 |
| Editor: Wall bracket, with options (switches, a component) | 556.7 | 556.0 | -0.36% | -2.0 (-13.8/11.6) | 0.52% | 553.8 → 553.9 | 2.8 → 2.1 |
| Editor: Box less a cone, rounded | 102.5 | 103.4 | 0.49% | 0.5 (-5.5/2.9) | 2.45% | 100.8 → 102.2 | 1.6 → 1.2 |
| Editor: Crank and connecting rod | 390.9 | 395.1 | 0.10% | 0.4 (-9.1/7.9) | 0.63% | 388.1 → 393.4 | 3.2 → 1.8 |
| Editor: 507: flywheel with a pin | 1486.1 | 1517.9 | 1.96% | 29.1 (-51.4/67.5) | 0.35% | 1482.4 → 1515.8 | 3.7 → 2.1 |
| Editor: 507: six windows | 695.0 | 697.4 | 0.71% | 4.9 (-4.1/13.1) | 0.40% | 692.1 → 695.7 | 2.7 → 1.8 |
| Editor: 507: rim and spoke | 163.3 | 161.9 | -0.98% | -1.6 (-7.0/1.1) | 0.91% | 162.0 → 161.0 | 1.3 → 1.0 |
| Viewer: Exact circle | 7.3 | 3.1 | -58.90% | -4.3 (-5.3/-3.2) | 6.83% | 0.5 → 0.7 | 6.8 → 2.5 |
| Viewer: Interpolated trefoil | 7.5 | 3.5 | -52.00% | -3.9 (-4.4/-3.7) | 1.84% | 0.8 → 0.9 | 6.7 → 2.5 |
| Viewer: Fitted superellipse | 7.8 | 3.4 | -56.41% | -4.4 (-4.8/-4.0) | 1.52% | 1.0 → 0.9 | 6.9 → 2.5 |
| Viewer: Handle rail | 7.4 | 3.1 | -56.76% | -4.2 (-4.5/-3.9) | 1.53% | 0.4 → 0.5 | 7.0 → 2.6 |
| Viewer: Sphere | 20.5 | 8.1 | -58.05% | -11.9 (-12.8/-11.4) | 8.29% | 4.3 → 4.6 | 16.0 → 3.3 |
| Viewer: Torus | 21.4 | 8.2 | -61.21% | -13.1 (-13.6/-12.0) | 6.60% | 4.5 → 4.7 | 16.6 → 3.6 |
| Viewer: Saddle | 21.6 | 8.4 | -61.57% | -13.3 (-14.0/-12.8) | 6.69% | 4.2 → 4.5 | 17.3 → 3.7 |
| Viewer: Vessel wall | 87.4 | 21.4 | -79.52% | -69.5 (-79.1/-59.9) | 5.42% | 12.6 → 13.2 | 75.8 → 7.9 |
| Viewer: Sculpted grip | 45.3 | 19.5 | -53.42% | -24.2 (-34.3/-19.9) | 6.78% | 13.2 → 14.3 | 30.9 → 5.0 |
| Viewer: Mug with filleted handle | 224.4 | 139.9 | -36.54% | -82.0 (-89.8/-74.0) | 6.96% | 123.4 → 129.7 | 100.2 → 10.0 |
| Viewer: Boss, circular fillet (G1) | 329.0 | 281.8 | -15.32% | -50.4 (-59.8/-38.1) | 2.29% | 269.3 → 270.7 | 55.7 → 7.0 |
| Viewer: Box, G2 corners | 815.9 | 759.3 | -7.22% | -58.9 (-63.2/-56.0) | 0.52% | 745.2 → 745.7 | 71.6 → 9.5 |
| Viewer: Boss, G2 fillet | 339.9 | 293.1 | -11.53% | -39.2 (-54.9/-28.8) | 2.33% | 285.4 → 288.9 | 53.9 → 7.9 |
| Viewer: Appliance lid | 1169.0 | 1094.2 | -6.24% | -73.0 (-497.8/-57.4) | 0.73% | 1102.2 → 1083.2 | 66.9 → 8.5 |
| Viewer: Measuring cup | 965.4 | 908.8 | -6.28% | -60.6 (-74.4/-50.3) | 1.17% | 877.5 → 887.8 | 86.6 → 12.5 |
| Viewer: Appliance base | 161.8 | 102.1 | -36.22% | -58.6 (-64.5/-52.5) | 7.68% | 86.8 → 92.9 | 74.7 → 8.7 |
| Viewer: Capped pipe | 126.7 | 120.9 | -5.21% | -6.6 (-10.6/-4.5) | 1.65% | 113.0 → 117.9 | 14.0 → 2.9 |
| Viewer: Appliance base mesh | 95.6 | 47.4 | -51.57% | -49.3 (-51.1/-36.5) | 2.59% | 42.0 → 40.7 | 52.5 → 6.3 |
| Viewer: Mesh with holes | 112.3 | 29.5 | -71.95% | -80.8 (-84.9/-77.6) | 4.95% | 15.9 → 16.0 | 94.2 → 13.1 |
| Viewer: Two cubes on one edge | 10.4 | 2.2 | -78.85% | -8.2 (-8.3/-8.1) | 0.40% | 0.2 → 0.3 | 10.2 → 1.9 |

Rows that fail (all on the share, none on the added time): pottery 8.50%, sphere 8.29%, appliance base 7.68%, mug 6.96%,
exact circle 6.83%, sculpted grip 6.78%, saddle 6.69%, torus 6.60%, vessel wall 5.42%. Within 5%: 23 (largest added
1.96%, "507: flywheel with a pin"); mesh with holes has a share of 4.95%.

Pottery's drawing median rose 1627 -> 3258 ms while its worker fell 13738 -> 2779 ms: the uploads that overlapped the
worker's 13 s before now come after its 2.8 s.

### The viewer's scene in Node at 5de483b (projection only)

`speed.mjs --apps viewer` at 5de483b (`02-08-speed-viewer-5de483b.json`, 9 runs after 2), and the share against run 4's
after medians (which include the slower scene, so the real shares would be a little lower):

| Example | Scene ms 77186f5 -> 5de483b | Share |
|---|---|---|
| exact circle | 0.20 -> 0.15 | 4.96% |
| sphere | 0.62 -> 0.25 | 3.23% |
| torus | 0.51 -> 0.27 | 3.42% |
| saddle | 0.53 -> 0.16 | 1.96% |
| vessel wall | 1.10 -> 0.32 | 1.50% |
| sculpted grip | 1.24 -> 0.37 | 1.91% |
| mug with filleted handle | 9.11 -> 2.61 | 1.90% |
| appliance base | 7.28 -> 2.40 | 2.41% |

Every other viewer example is at most 2.05%. A green run needs the viewer rows re-timed at the final commit and the
editor's scene (pottery) cut, then the speed table re-measured in Node at that commit.

## Not done

- No re-time at 5de483b; no docs commit, check page, gate:fast, PR body, SUMMARY, STATE or ROADMAP (the scope after a
  green run). The docs draft still applies (`git apply --check`); its Shelf section should name `Shelf.boxes`.
- Before tree kept: `/private/tmp/claude-502/s/546047625057/scratchpad/02-08/check-before` (8f7c34a, built).


# Run 3: 21 timed edits per build (the owner's decision of 2026-12-12 on #194)

At 78da2fc against 8f7c34a, 2026-12-12 00:05 to 01:14 UTC. Method as runs 1 and 2 (one Chrome 159 per build on a
fresh profile, SwiftShader, 2 warm-up edits per build dropped, builds taking turns, the 5% rule on the median of the
paired differences), with 21 timed edits per build instead of 7. Each sample ran in its own process
(`screens.mjs --only <id>`), so every sample had fresh Chromes; the pottery shelf ran last, alone, with
`--timeout 1800` (the limit was already an option, `--timeout <s>`: no code change). The 32 files were merged by
`02-08-run3/merge-times.mjs`, which refuses parts that disagree on the commits, Chrome, flags, runs, warm-ups or
limit; `build.mjs`'s `timesData` recomputes every row of the merged file and accepts it. Data: `02-08-times.json`;
logs, the list, the scripts and `runs.log` in `02-08-run3/`.

Machine (`sysctl vm.loadavg vm.swapusage`; load is the 1, 5 and 15 min averages):

- start, 00:05:12: load 1.27 2.60 4.26, swap 1350.5 MB used of 3072 MB;
- after the 31 other rows, 00:50:51 (= pottery's start): load 7.66 8.75 6.84 (the run's own Chromes), swap 1342.5 MB;
- after pottery, 01:13:59: load 15.57 16.97 14.95, swap 1254.75 MB used of 2048 MB. Nothing else was busy just after
  (the top processes under 10% of a core each), so the load was the pottery run's own two Chromes (SwiftShader
  draws on every core).

Pottery opened on both builds in 183.5 s (the same as run 1). Its shelf reply says on both builds that 7 vessels
failed (#312).

| Sample | Before ms | After ms | Added | Paired diff ms, median (p25/p75) | Scene's share | Worker before → after | Drawing before → after |
|---|---|---|---|---|---|---|---|
| Editor: Art nouveau vase | 1938.6 | 1953.4 | 1.23% | 23.9 (-23.3/36.7) | 0.60% | 1931.5 → 1950.9 | 7.2 → 2.6 |
| Editor: Vine column | 1872.2 | 1870.1 | 0.45% | 8.4 (-16.3/18.6) | 0.69% | 1865.3 → 1867.5 | 7.0 → 2.4 |
| Editor: Fern sprout | 584.5 | 588.8 | 1.69% | 9.9 (-3.2/23.1) | 0.64% | 580.2 → 586.5 | 4.3 → 1.9 |
| Editor: Tulip lamp | 733.9 | 732.2 | -0.01% | -0.1 (-20.7/11.6) | 0.50% | 728.2 → 730.0 | 5.4 → 2.1 |
| Editor: Helix frames: planes facing every way | 196.0 | 194.9 | -0.26% | -0.5 (-5.0/1.4) | 0.52% | 173.3 → 173.1 | 22.5 → 21.7 |
| Editor: Pottery of ancient Italy, by period and form | 14988.0 | 16790.9 | **11.97%** | 1793.4 (408.1/2401.6) | 2.90% | 13670.5 → 14555.5 | 1541.1 → 1757.5 |
| Editor: Wall bracket, with options (switches, a component) | 557.5 | 554.2 | -0.61% | -3.4 (-7.8/1.0) | 0.52% | 555.1 → 552.1 | 2.7 → 2.1 |
| Editor: Box less a cone, rounded | 102.2 | 103.7 | 0.68% | 0.7 (-5.7/3.0) | 2.44% | 100.5 → 102.4 | 1.6 → 1.3 |
| Editor: Crank and connecting rod | 397.6 | 391.8 | 0.23% | 0.9 (-18.5/11.2) | 0.63% | 394.7 → 390.1 | 3.2 → 1.8 |
| Editor: 507: flywheel with a pin | 1511.1 | 1512.0 | 1.34% | 20.3 (-55.1/62.1) | 0.35% | 1507.0 → 1509.8 | 3.9 → 2.1 |
| Editor: 507: six windows | 697.7 | 693.5 | -0.50% | -3.5 (-14.0/7.7) | 0.40% | 695.0 → 690.8 | 2.7 → 1.8 |
| Editor: 507: rim and spoke | 164.1 | 163.3 | 0.00% | 0.0 (-8.2/2.4) | 0.90% | 162.7 → 162.4 | 1.3 → 1.1 |
| Viewer: Exact circle | 7.5 | 7.5 | 0.00% | 0.0 (-0.5/0.4) | 2.71% | 0.5 → 0.7 | 7.0 → 6.8 |
| Viewer: Interpolated trefoil | 7.6 | 7.0 | 0.00% | 0.0 (-1.0/0.4) | 0.91% | 0.8 → 0.9 | 6.6 → 6.3 |
| Viewer: Fitted superellipse | 7.4 | 7.3 | 2.70% | 0.2 (-0.5/0.8) | 0.70% | 0.9 → 0.9 | 6.5 → 6.1 |
| Viewer: Handle rail | 7.4 | 7.2 | -1.35% | -0.1 (-0.5/0.4) | 0.65% | 0.4 → 0.5 | 7.0 → 6.7 |
| Viewer: Sphere | 21.4 | 23.8 | **9.35%** | 2.0 (1.6/2.9) | 2.67% | 4.3 → 4.8 | 17.0 → 19.0 |
| Viewer: Torus | 21.4 | 22.0 | 3.74% | 0.8 (-1.2/2.4) | 2.36% | 4.4 → 4.7 | 16.6 → 17.0 |
| Viewer: Saddle | 21.7 | 20.9 | -1.84% | -0.4 (-1.5/0.2) | 2.59% | 4.3 → 4.6 | 17.5 → 16.3 |
| Viewer: Vessel wall | 77.8 | 78.5 | 1.41% | 1.1 (-7.4/12.9) | 1.42% | 13.6 → 13.4 | 63.3 → 63.7 |
| Viewer: Sculpted grip | 68.4 | 63.8 | -7.89% | -5.4 (-18.7/12.3) | 1.98% | 15.5 → 15.9 | 50.7 → 47.2 |
| Viewer: Mug with filleted handle | 220.8 | 227.7 | 4.12% | 9.1 (-2.5/17.3) | 4.17% | 122.3 → 129.4 | 98.8 → 98.5 |
| Viewer: Boss, circular fillet (G1) | 343.1 | 345.0 | -0.03% | -0.1 (-16.7/13.8) | 1.87% | 274.9 → 278.1 | 67.2 → 66.5 |
| Viewer: Box, G2 corners | 848.1 | 846.4 | -0.17% | -1.4 (-5.1/6.6) | 0.46% | 775.9 → 775.5 | 73.8 → 71.5 |
| Viewer: Boss, G2 fillet | 353.7 | 354.4 | 2.18% | 7.7 (-12.0/13.6) | 1.92% | 290.6 → 291.8 | 59.9 → 62.2 |
| Viewer: Appliance lid | 1188.6 | 1164.4 | -3.01% | -35.8 (-526.3/-6.5) | 0.69% | 1117.0 → 1095.6 | 69.6 → 66.4 |
| Viewer: Measuring cup | 979.4 | 992.1 | 1.75% | 17.1 (4.1/30.5) | 1.07% | 882.8 → 889.0 | 86.8 → 91.9 |
| Viewer: Appliance base | 162.2 | 166.7 | 3.95% | 6.4 (-5.2/9.8) | 4.57% | 88.4 → 93.5 | 73.1 → 72.5 |
| Viewer: Capped pipe | 128.9 | 131.6 | 0.39% | 0.5 (-4.6/8.5) | 1.52% | 114.8 → 117.0 | 13.9 → 14.1 |
| Viewer: Appliance base mesh | 98.0 | 101.7 | 1.02% | 1.0 (-5.0/13.0) | 1.19% | 40.2 → 40.2 | 57.6 → 59.3 |
| Viewer: Mesh with holes | 97.8 | 104.0 | 2.15% | 2.1 (-16.7/14.0) | 1.36% | 15.4 → 15.7 | 82.1 → 87.2 |
| Viewer: Two cubes on one edge | 9.7 | 10.4 | **7.22%** | 0.7 (-0.2/0.8) | 0.08% | 0.2 → 0.3 | 9.5 → 10.0 |

Over 5%: 3. (a) before 20 ms or more: Editor: Pottery of ancient Italy, by period and form 11.97%; Viewer: Sphere 9.35%. (b) under 20 ms: Viewer: Two cubes on one edge 7.22%.
Within 5%: 29 (the largest 4.12%); scene's share at most 4.57%; refused 0; runs 21.

Run 3 compared with runs 1 and 2 (added): pottery 15.88%, refused, 11.97%; sphere -0.90%, 0.90%, 9.35%; two cubes
on one edge -0.93%, 5.50%, 7.22%. No row is over 5% in all three runs: fitted superellipse (8.77%, 8.00%) and
appliance base (9.10%, 5.15%) are within 5% in run 3 (2.70%, 3.95%). The sphere's drawing median moved 17.0 → 19.0 ms
with its worker 4.3 → 4.8 ms; the paired difference's p25 is 1.6 ms, so after was slower on most pairs in this run.

Not traced, as asked. Found while running, not fixed (no code change in scope): a `screens.mjs` process lingers
after `run()` has returned and printed its result (vine column: about 7.5 min, until about 600 s after it opened),
on a pending handle. `02-08-run3/watchdog.sh` stopped such processes once the result was printed and no Chrome was
left (exit 143 in `runs.log`; 17 of 32); the data had been written before.

# Run 2 (2026-12-11, night): the quiet re-run, 7 viewer rows over 5% and pottery did not open

Same command and method as run 1, at 78da2fc against 8f7c34a, 2026-12-11 23:29 to 23:54 UTC. At the start: load
2.38 (1, 5, 15 min: 2.38 4.30 6.62), swap 1406.5 MB used of 3072 MB. At the end: load 6.81 (the run's own two
Chromes), swap 1350.5 MB. Data: `02-08-times.run2.json` and `02-08-times.run2.log`; run 1 is kept as
`02-08-times.run1.json`.

Result: 24 rows within 5% (the largest 4.32%, "507: flywheel with a pin"), 7 viewer rows over 5%, and the pottery
shelf refused: "did not finish within 600 s" while opening (run 1 opened it in 183.5 s). The scene's share is within
5% on every timed row (the largest 4.71%, appliance base).

| Sample | Before ms | After ms | Paired diff (median, p25/p75) | Added | Scene's share | Worker before → after | Drawing before → after | Run 1 added |
|---|---|---|---|---|---|---|---|---|
| Viewer: exact circle | 5.8 | 6.0 | 0.3 (0.1/0.9) | **5.17%** | 3.41% | 0.5 → 0.6 | 5.2 → 5.2 | 2.78% |
| Viewer: fitted superellipse | 7.5 | 8.1 | 0.6 (0.5/0.7) | **8.00%** | 0.63% | 0.9 → 1.2 | 6.7 → 6.9 | 8.77% |
| Viewer: handle rail | 7.2 | 7.8 | 0.4 (-0.2/0.7) | **5.56%** | 0.60% | 0.4 → 0.7 | 6.8 → 7.0 | 2.67% |
| Viewer: vessel wall | 80.1 | 81.0 | 6.4 (-1.8/9.3) | **7.99%** | 1.38% | 14.1 → 15.7 | 66.2 → 63.8 | -7.43% |
| Viewer: appliance base | 157.2 | 161.8 | 8.1 (-1.0/14.7) | **5.15%** | 4.71% | 90.3 → 94.2 | 68.3 → 71.2 | 9.10% |
| Viewer: appliance base mesh | 93.1 | 99.0 | 6.6 (-0.5/15.0) | **7.09%** | 1.22% | 41.3 → 42.6 | 53.0 → 53.2 | -1.25% |
| Viewer: two cubes on one edge | 10.9 | 11.5 | 0.6 (0.3/0.9) | **5.50%** | 0.08% | 0.2 → 0.2 | 10.7 → 11.3 | -0.93% |

Medians in ms; "worker" is the time until the reply, "drawing" the page's time from the reply to the drawn picture.
Only two rows are over 5% in both runs: fitted superellipse (a 0.6 ms edit) and appliance base. Of the run-1 rows
over 5%, mug with filleted handle and interpolated trefoil are within 5% now (0.62%, 1.27%). Not traced (the owner:
don't trace yet). Pottery was not tried again alone.

# Run 1 (2026-12-11, night): stopped on the browser times, the pottery edit adds 15.88% (limit 5%)

Code: `/Users/mor/dev/nurbs-ts/.claude/worktrees/194-scene-apps`, branch `claude/194-scene-apps`, at `78da2fc`, clean
tree. Nothing pushed. Plan ledger: started at 204192d (2 commits since: 77186f5, 78da2fc).

## Stop

Stop condition 1 of the run ("a sample over 5%") was met by the new browser timing (Task 1's `screens.mjs --time`).
Run: `node scripts/check-page/screens.mjs --app editor,viewer --root . --before <8f7c34a worktree> --time 7
--scene-times speed.json --out times`, at 78da2fc against 8f7c34a, 2026-12-11 22:55 to 23:20 UTC. Each sample opened
in one Chrome 159 per build (fresh profiles, SwiftShader), 2 warm-up edits per build dropped, then 7 timed, the builds
taking turns, the idle build's window minimized. Time = request posted to the worker until the first WebGL draw after
the redraw reply has finished, less the page's wait for its animation frame. Data: `02-08-times.run1.json` (32 rows).

Over 5% added (median paired difference over the before median):

| Sample | Before ms | After ms | Added | Scene's share | Reply before → after | Page before → after |
|---|---|---|---|---|---|---|
| Editor: pottery of ancient Italy | 14 644.7 | 17 043.1 | **15.88%** | 2.86% | 13 853.7 → 15 276.3 | 1 470.0 → 1 863.5 |
| Viewer: appliance base | 159.4 | 171.1 | **9.10%** | 4.44% | 88.9 → 97.4 | 72.0 → 76.4 |
| Viewer: fitted superellipse | 5.7 | 6.2 | **8.77%** | 0.83% | 0.8 → 1.1 | 4.8 → 5.2 |
| Viewer: mug with filleted handle | 217.6 | 231.8 | **5.93%** | 4.09% | 122.4 → 131.9 | 95.5 → 98.9 |
| Viewer: interpolated trefoil | 7.1 | 7.5 | **5.63%** | 0.85% | 0.9 → 0.9 | 6.2 → 6.5 |

The other 27 rows are within 5% (the largest 4.14%, viewer "Boss, circular fillet (G1)"); the 11 other editor samples
are between -3.26% and +3.31%. The scene's own share is within 5% on all 32 rows (the largest 4.44%, appliance base).

What the numbers say, without tracing:

- Pottery: Node (02-07, 9bc9c65, one process per build) measured this edit 4.97% *faster*; in the browser both the
  worker's reply (+1.4 s) and the page's drawing (+0.4 s) are slower after. The before build's page time is bimodal
  (70 to 84 ms on three runs, about 1.5 s on four), the after build's never under 1.6 s. The shelf reply says 7 vessels
  failed on both builds ("Maximum call stack size exceeded", #312), the same on both.
- The machine was not quiet: 16.2 GB of swap in use the whole run (of 17.4 GB), load 3.2 at the start and 9.2 at the
  end, Microsoft Defender at up to 85% of a core, the owner's own Chrome open. Pottery's two renderers reached 2.0 and
  1.2 GB. A rerun on a quiet machine may move these numbers; this run was not repeated.
- The two sub-10 ms viewer rows differ by 0.4 and 0.5 ms; the viewer's worker now writes the scene with `ViewScene.of`
  and hands it over, which is its share (0.1 ms there, 7 to 9 ms on the mug and the appliance base).

## Done

- **Task 1** `77186f5`: `screens.mjs --time` (the browser time of an edit, before and after, with the scene's share),
  `speed.mjs --apps viewer` (the viewer worker's own scene time in Node), the check page's band "Speed in the browser",
  docs/check-pages.md, testScreens 6 new tests (21 passing).
- `78da2fc` (Rule 1 fix found by the first run): the watcher took the pottery shelf's reply (`ok: false` because 7
  vessels fail, #312) for a run with no picture and refused the sample; a shelf whose some outputs failed is drawn with
  the others, so it is now timed and its failure noted. Both browsers are closed when one fails to open. testScreens 21
  passing.
- **Pictures**: 32 pairs (editor 12, viewer 20) at 77186f5 against 8f7c34a: **32 of 32 at 0 pixels**
  (`02-08-screens.json`; the code from 77186f5 to 78da2fc changes only the check-page scripts, docs and a test).
- **Viewer scene times** in Node at 77186f5 joined with the 02-07 editor rows (9bc9c65): `02-08-speed.json`.

## Not done (the stop)

- Task 2's docs: drafted, not committed. `02-08-docs-draft.patch` applies to the code worktree (scene.md, engine.md,
  architecture.md, packages.md); scene.md's "What it costs" has an `@BROWSER@` placeholder for the browser numbers.
- Task 3: no gate:fast, no check page, no coverage run. Drafts: `02-08-pr-body.draft.md` and `02-08-texts.draft.json`
  (their placeholders `@...@` wait for the browser numbers, the gate, the page link and the verdict; both say the browser
  rows are within 5%, which this run did not show).
- No SUMMARY, STATE or ROADMAP update.
- Before tree kept for a rerun: `/private/tmp/claude-502/s/546047625057/scratchpad/02-08/check-before` (a detached
  worktree at 8f7c34a, built, apps built); remove it with `git worktree remove --force` when done.
