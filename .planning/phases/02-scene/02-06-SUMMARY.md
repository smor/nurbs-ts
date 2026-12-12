---
phase: 02-scene
plan: 06
subsystem: check-page
tags: [screenshots, headless-chrome, swiftshader, devtools-protocol, png, check-page]
requires:
  - phase: 02-scene
    provides: "PR 1 (#295) and PR 2 (#301), both merged into main at c464fa5"
provides:
  - "scripts/check-page/screens.mjs: reliable headless pictures of the editor's and the viewer's 3D view, three-shot stability runs, before-and-after pairs, --diagnose"
  - "scripts/check-page/png.mjs: PNG decode and encode, exact pixel count, no package"
  - "check page option --screens <screens.json> and its band 'Pictures: before and after'"
affects: [02-07, 02-08 (PR 3's 0-pixel pairs)]
tech-stack:
  added: []
  patterns: ["DevTools protocol over Node's own WebSocket", "readiness seen from outside by wrapping the page's Worker", "elements outside the 3D view that overlap it hidden before the shot"]
key-files:
  created: [scripts/check-page/screens.mjs, scripts/check-page/png.mjs, test/testScreens.cjs]
  modified: [scripts/check-page/build.mjs, scripts/check-page/page.html, docs/check-pages.md]
key-decisions:
  - "The 2026-12-10 stall is the moment of the shot, not SwiftShader: Chrome's one-shot --screenshot fires before the engine's worker answers, and --virtual-time-budget holds the worker itself"
  - "GPU flags kept: --use-angle=swiftshader --enable-unsafe-swiftshader (Chrome 159.0.8154.58)"
  - "The picture is of the 3D view alone: an element from outside the view that overlaps its box (the editor's toolbar in the large view) is hidden before the shot"
  - "Default time-out 10 minutes: the pottery shelf takes 3 to 6 minutes in the browser"
status: complete
plan_head_before: c464fa5d9cd9264b8e3624aabd6d8b8f5d0af5c1
plan_head_after: e9ccc0dfb05805686e5a96af9fdcf3fa141cb6d5
commits: 3
metrics:
  started: 2026-12-11T14:38:39Z
  completed: 2026-12-11T16:25:34Z
  duration: "1 h 47 min"
actuals:
  tokens: 20400
  tasks: 2
  commits: 3
---

# Phase 2 Plan 06: reliable headless pictures of the apps, and the pictures band Summary

**Headless Chrome 159 with SwiftShader now shoots every editor sample and viewer example identically three times (12 of 12, 20 of 20), the 2026-12-10 stall is explained (the shot came before the engine answered), and the pair run against the phase's base gives 0 differing pixels in all 32 pairs.**

## Where

- Code: `/Users/mor/dev/nurbs-ts/.claude/worktrees/194-scene-apps`, branch `claude/194-scene-apps`, made from `origin/main` at `c464fa5` (PR 1 #295 and PR 2 #301 both merged, so PR 3's base is main, not `claude/194-scene-engine`: "Stacked pull requests", the merged case). No merge since. Not pushed (the orchestrator runs the gate and pushes).
- Commits: `85ffcba` (Task 1), `d84433e` (Task 2), `e9ccc0d` (the pair mode's `--repeat`, so the band states what the run saw).
- `git diff --quiet origin/main...HEAD -- editor viewer src package.json package-lock.json` exits 0: no app code, no library code, no package.

## The 2026-12-10 stall: cause and fix

The flags that session used were not written down (not in the notes or on #194; the shell history was not readable to this session). Found from what the browser itself reports, with Google Chrome 159.0.8154.58 on macOS (Apple M5), on the editor's vase (`--diagnose`: console, exceptions, `webgl2` and `webgl` contexts, `SystemInfo.getInfo`):

- **Cause: the moment of the shot.** Chrome's own one-shot `--screenshot` shoots right after the page loads, before the engine's worker has answered: the picture shows "Building…" and an empty grid, every time (reproduced). With `--virtual-time-budget=20000` it is worse: virtual time holds the page's dedicated worker too; after the budget (1.7 s real) the engine had answered nothing, and 15 s later still nothing, while the vase is built in about 5 s when time runs.
- SwiftShader is not the cause: `--use-angle=swiftshader --enable-unsafe-swiftshader` gives both contexts on "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (LLVM 10.0.0)), SwiftShader driver)" and the vase is done in about 5.5 s.
- Other flags, one at a time: `--headless=new` alone draws on the Mac's GPU ("ANGLE Metal Renderer: Apple M5"); `--disable-gpu` and `--use-gl=swiftshader` give no WebGL context (three.js throws "Error creating WebGL context", the editor shows nothing); `--use-angle=swiftshader` alone works but warns that the automatic software fallback is deprecated.
- **Fix (tool side):** the shot waits for the app's own last answer, seen by wrapping the page's `Worker` from a script run before the page's (the editor's `done`, not superseded, for every evaluate request, one of them for the link's document; the viewer's answer to its example), then two frames, then shots two frames apart until two agree; a page still showing "Building", with an error, or late, is refused. Flags kept: `--use-angle=swiftshader --enable-unsafe-swiftshader`. Written in docs/check-pages.md, "Pictures of the apps".

## The pottery shelf (found in Task 2, traced and fixed)

The first full three-shot run gave 11 of 12 editor samples identical; the pottery shelf differed (39 pixels between shot 1 and shots 2 and 3). Further runs gave three stable states, 39, 109 and 147 pixels apart, each identical within its run; all differing pixels lay along the shelf's labels, none in the 3D drawing. Traced with whole-window pictures: in the large view (which the shelf turns on), the editor's toolbar overflows from the graph onto the 3D view, over its labels, and its sample menu was 358 px wide in some Chrome runs and 362 px in others (scanned in the pictures: the menu's edge at x 170 or 174 of the shot). Why Chrome gives one width or the other was not found (it came with a heavily loaded machine, load average up to 45, but not always). Proof on one load: making the menu 4 px wider moves 155 pixels of the shot with the toolbar shown, and 0 with it hidden. Fix: the tool hides elements from outside the 3D view that overlap its box before the shot (`hideOverlaps`); on every other sample this changes no pixel (each of the 11 other editor samples and 20 viewer examples compared before and after the rule: 0). The editor itself is unchanged.

Also on the pottery shelf: Chrome's "ResizeObserver loop completed with undelivered notifications" is kept as a note, not an error (no error object; the shot waits for two identical pictures anyway), and the shelf takes 3 to 6 minutes in the browser, so the default time-out is 10 minutes (the plan said 60 s; a time-out only bounds a page that never finishes).

## The runs (final tool, Chrome 159.0.8154.58, Apple M5, another job loading the machine)

| Run | Result | Time |
|---|---|---|
| Tracer: vase, editor, `--repeat 3` | identical (0, 0) | 22 s |
| Tracer: "Exact circle", viewer, `--repeat 3` | identical (0, 0) | 14 s |
| All 12 editor samples, `--repeat 3` | 12 of 12 with three identical shots, 0 reshots | 12.9 min (pottery about 3 min a shot) |
| All 20 viewer examples, `--repeat 3` | 20 of 20 with three identical shots, 0 reshots | 4.4 min |
| Pairs against PHASE_BASE `8f7c34a` (a `check-before` worktree, its apps built), `--app editor,viewer`, one shot per build | 32 of 32 pairs with 0 differing pixels | 11.1 min |
| Pair mode with `--repeat 2`, "Exact circle" | both builds' two shots identical, pair 0 | 14 s |

`editor/samples.ts` holds 12 samples, not 13 (as 02-05 found), so the set is 32 pairs, not 33. A trial page built with `--screens` (7.8 MB for 32 pairs) shows "32 pairs of pictures, and in every pair 0 pixels differ" and "0 pixels differ" under each pair (seen in headless Chrome).

## Checks run (serially, in the code worktree)

- `npm run typecheck`: exit 0. `npm run layers`: "every import in src/ follows docs/packages.md". `npm run lint`: 0 errors, 47 warnings (cap 50). `npm run ratchets`: "no gate loosened", "no count rose (tolerance-literals 459, silent-catches 11)".
- `npm run build`, then `test/testScreens.cjs` 15 passing; `test/testCheckPage.cjs` 14 passing; `test/testScenePage.cjs` 9 passing; `test/testSceneSpeed.cjs` 9 passing; 0 failing.
- Not run (the orchestrator's): `npm test`, `npm run check`, `gate:fast`, `gate:full`; nothing pushed.

## Deviations from Plan

1. **[Rule 3 - Base] PR 3's base is main, not `claude/194-scene-engine`.** PR 1 and PR 2 are merged; the branch was made from `origin/main` c464fa5 (the plan's "merged" case), and every "what this PR changes" check uses `origin/main`.
2. **[Rule 1 - Plan count] 12 editor samples, 32 pairs** (not 13 and 33).
3. **[Rule 1 - Bug] The pottery shelf's shots differed between runs**: traced to the editor's toolbar overlapping the 3D view; fixed by hiding overlapping elements from outside the view (above). Commit d84433e.
4. **[Rule 3 - Blocking] Time-out 10 minutes, not 60 s**: the pottery shelf takes 3 to 6 minutes in the browser.
5. **[Rule 2 - Honest page] The pair mode takes `--repeat N`** so that the band says what was seen ("each build was shot N times ... identical", or "shot once for this page") instead of a fixed sentence. Commit e9ccc0d.
6. **[Choice] The viewer's example is written to localStorage by the script run before the page's**, not set and then reloaded (PD-13): the same state, one load fewer.
7. **[Choice] Every http(s) request is failed** during shots: the apps' Google Fonts otherwise arrive or not; the pictures use the fallback font on both sides (written as a limit).

No test, gate, hook or threshold was loosened; no app or library file changed.

## Found, not in scope (for the owner)

In headless Chrome the editor's pottery shelf shows 7 vessels failing with "Maximum call stack size exceeded" (EBA_necked_jar, FBA_necked_jar, FBA_amphora, EIA2_jar, OP_necked_jar, AP_necked_jar, AP_krater, in the readout). It is the same at `8f7c34a` (the pair is 0 pixels), so it is not this phase's; in Node the shelf builds all 73 (02-05). Worth an issue: the browser worker's stack is smaller than Node's.

## Threat Flags

None beyond the plan's register: the debugging port listens on 127.0.0.1 only (checked with `lsof`: `TCP 127.0.0.1:<port> (LISTEN)`), each shot has a temporary profile removed afterwards, and only file:// pages of the built apps are opened, with the network off. Every Chrome this plan started was closed (one stuck page-shot of the trial page was stopped by its own pid); no `nurbs-ts-screens-*` profile is left.

## Self-Check: PASSED

Files exist in the code worktree (scripts/check-page/screens.mjs, scripts/check-page/png.mjs, test/testScreens.cjs, docs/check-pages.md with "Pictures of the apps" and `--screens`); commits 85ffcba, d84433e and e9ccc0d are ancestors of HEAD on claude/194-scene-apps; `git rev-list --count c464fa5..HEAD` prints 3; the tree is clean.
