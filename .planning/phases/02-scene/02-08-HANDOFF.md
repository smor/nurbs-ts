# 02-08 handoff (2026-12-12, night): stopped on the browser times, the pottery edit adds 15.88% (limit 5%)

Code: `/Users/mor/dev/nurbs-ts/.claude/worktrees/194-scene-apps`, branch `claude/194-scene-apps`, at `78da2fc`, clean
tree. Nothing pushed. Plan ledger: started at 204192d (2 commits since: 77186f5, 78da2fc).

## Stop

Stop condition 1 of the run ("a sample over 5%") was met by the new browser timing (Task 1's `screens.mjs --time`).
Run: `node scripts/check-page/screens.mjs --app editor,viewer --root . --before <8f7c34a worktree> --time 7
--scene-times speed.json --out times`, at 78da2fc against 8f7c34a, 2026-12-11 22:55 to 23:20 UTC. Each sample opened
in one Chrome 159 per build (fresh profiles, SwiftShader), 2 warm-up edits per build dropped, then 7 timed, the builds
taking turns, the idle build's window minimized. Time = request posted to the worker until the first WebGL draw after
the redraw reply has finished, less the page's wait for its animation frame. Data: `02-08-times.json` (32 rows).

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
