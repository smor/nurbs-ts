# 07c summary: one generic program, and a second ray worker

Built on `claude/650-one-program`; slice 7b (#711) merged on main and main merged in (a merge). Not pushed.

## What was built

- **The generic program** (`RayPlans.GENERIC`, `genericData`, `RayPlan.code`): one fragment program, the reference
  program of every kind, reads the part from a data texture (header, leaves' kinds, offsets and islands, the expression
  as a postfix of bits, the islands' tables, then the rows and values). A part is one island holding every ray.
- **The generic-first view** (`RayViewOptions.generic`, roles `whole`, `front`, `back`): the generic program compiled
  once when the view is made (one-pixel target, canvas, volume on a float target), with every look feature; a plan with a
  tree for it is drawn by it at once; the part's own program follows after the rest, or in the other worker.
- **Two workers** (`createRayViewPair`, `RaysAdapter`, `editor/main.tsx`): the front draws what is on screen, the back
  compiles the part's own program and draws it once on its hidden canvas, then the canvases swap at a frame.

## Specs (SwiftShader)

- testRayPlans, the generic program's tables and postfix: 11 of 11.
- testRayDraw, generic against the part's own program, byte for byte: wall bracket, egg, dressed krater (page path);
  egg and dressed krater (worker path); volumes of the TV support and the krater equal to the last bit (both paths);
  the whole-mode swap on the egg (both paths). The other nine parts of GENERIC_PARTS were not run one by one here.
- testRayShelfDraw, the shelf of three, generic against its reference plan: 1 of 1 (page path).
- testRaysAdapter, the whole file: 19 of 19 (the two pair specs: a one-worker loss; a drag to a new tree). The
  breaking-worker spec failed 3 times in 6 with two workers (the frame was asked after the page had gone on without the
  worker, so it waited for the page view's compile); it now asks the frame as the worker breaks: 6 of 6.
- Whole spec files after main's merge (page path): testRayDraw 56 of 56, testRayShelfDraw 5 of 5, testRayPlans 65 of
  65, testEditorAuto 31 of 31, testEditorView 4 of 4, testRaysCoverage 3 of 3.
- gate:fast, three runs: 2175 / 2176 / 2176 passing and 4 / 3 / 4 failing; the @slow step was not reached. The
  failures are testEditorAuto's two shelf specs ("no view mesh again", "picture took 67 to 81 ms past the 35 ms bar"),
  testGoldenSolves and testTransfinite timeouts. origin/main alone, same machine and hour, failed the same testEditorAuto
  specs (plus a third, and two check-page specs of the comparison worktree's links): load, not this slice. Both
  testEditorAuto shelf specs pass alone on both builds (2 of 2 runs each). The gate is not green here.
- The full generic program compiles in about 325 s on SwiftShader, once per browser run.

## Measures (recent laptop GPU, by hand)

- Bench, the vine at 2.5 turns, full frame 2560x1600: reference program 103 ms, faster program 63.7 ms, generic 122 ms
  (+19% over reference). Volume at 160x160 about 16 ms with each.
- First picture of a part after its pick, Rays on, warm cache: 7b links 3 programs first (3.9 to 4.8 s after the pick);
  7c draws it by the generic program 0 to 2 ms after its plan, 0 programs linked (TV stand, six windows, vine, crank,
  sketched plate, art nouveau, the pottery). Cold cache: Rays chosen to on screen 4.7 to 5.1 s (the generic compile).
- Paced traces, the vine, own latency medians per pair, 7b against 7c (before the routing fix): turns 1.5 to 2.1:
  17.4 / 16.8 / 16.3 against 16.3 / 17.3 / 16.6; turns 1.5 to 2.5: 22.0 / 21.0 / 21.3 against 20.1 / 21.4 / 21.3
  (p90 48.1 / 40.4 / 59.1 against 48.2 / 42.1 / 46.9). GPU time per value on 1.5 to 2.5: 10.4 against 14.4 ms (more values
  on the generic or first program while the tree changes).
- Not measured: paced traces of the final version (with routing), the TV support and the flywheel, the fresh-cache
  drag, auto.cjs. The machine's load stayed above 2 for three hours from programs outside this work.

## Review fixes (after a fresh review)

- RayViewPair: the front changes only at the swap; the caller's showing kept by the pair (`display`); a swap dropped
  when overtaken, the tree changed, a worker broke or a context was lost; a new tree's first program compiled in the back
  at once (the front's generic picture no longer counts as keeping it; trees with no faster program too); a worker's
  held key cleared when it is given another tree and on forget; `current` false for a routed tree; the second canvas
  removed in the one-worker fallback. testRayViewPair.cjs 5 of 5 (all 5 fail before).
- A view alone compiles a new tree's first program at once after the generic picture, during a drag too, as 7b
  (testRayDraw's drag spec: page and worker paths pass, fails before).
- testRayShelfDraw's generic spec compares the shaded picture too: 0 pixels differ.

## The stall while the back compiles (traced 2026-12-23)

- Mechanism, from Chrome traces of the vine column (turns 1.5 to 2.5): a program's first draw runs on the GPU process's
  main thread, which every context's commands wait for, so a compile in the back worker still holds the front's
  pictures. Warm cache: the volume program's first draw held the GPU main thread 382 ms, value 11 took 403 ms (the 387 and
  434 ms values of the paced pairs). Empty shader cache: the first program's two first draws took 3.5 s each, the
  front's values 13 and 14 waited 3.4 to 3.6 s each (the driver's compile, which no change of ours shortens).
- Fix: the back no longer compiles the volume program during a drag (only at rest, role `back`), and a volume asked
  while the input has not rested and the part's own volume program is not compiled is measured by the generic
  program's volume program (the same number to the last bit); the part's own is compiled at rest. Specs:
  testRaysAdapter's pair drag (fails before), testRayDraw's drag (page and worker paths, fails before).
- The back's first draw of a program is one pixel of its hidden canvas (scissor), the whole picture drawn once at the
  swap: during a drag the back's pictures share the GPU with the front's (value 8 of the vine: 105 and 107 ms before,
  39 and 80 ms after, load near 2.9). Spec: testRaysAdapter's pair drag counts one-pixel canvas draws (fails before).
- A render asked with nothing changed since the last whole picture draws nothing (every call that can change the picture,
  a program swapped and a context given back mark the canvas stale): the front drew the new tree's picture twice, the
  second one holding value 8 on the worker's thread. Value 8 of the vine: 56, 46 and 21 ms after (load 3.2 to 3.9).
  Spec: testRayDraw "draws no picture for a render asked with nothing changed", page and worker paths (fails before).
  The same camera and size given again (the page gives them with each picture) change nothing: the size no longer
  resizes the canvas then, which would clear it.
- During a swap the drag's values go to the incoming worker alone, which comes on screen once it has drawn the last one
  given; a dropped swap gives the front the latest value at once. Specs: testRayViewPair, two new (both fail before).
- startUpgrade's retry with the first program after a faster one that did not compile now keeps `now`.

## CodeRabbit's review (PR #714)

- RayViewPair: a pair whose first worker broke while the second started is not ready; a part whose own program did not
  compile in the back answers a later `kept()` at once (false); a volume asked during a swap is measured by the incoming
  worker; `forget()` drops a swap under way and gives the incoming worker back its back role; a swap whose picture the
  GPU gave no answer for (`settled()` null) is dropped and asked again; a lost context in the back worker alone leaves the
  front drawing (the caller is told only of the front's), and the back's programs are forgotten once it is back.
  testRayViewPair, six new specs (all six fail before). testRaysAdapter's pair spec now loses the back's context (the rays
  stay, the front draws each value), then the front's too (the mesh), then gives both back (the rays again); it failed
  before at "the rays still drawn".
- RayView: a first program put aside and drawn again (a drag back to its tree) still asks its faster program after the
  rest; a plan cancelled for the program on screen (another tree and back in one turn) no longer takes the generic program
  off the scene; an SVG motif painted late marks the canvas stale; the volume borrowed from the generic program compares
  the program's key with its looks. Specs: testRayDraw's drag spec (now dressed, and back to the egg through the bracket),
  "given another tree and the first again in one turn", "an SVG motif read late".
- The worker's options leave `swapped` out (a function cannot be posted).
- Tests: the slice's new cases read frozen copies in `test/fixtures/samples/` (the TV support added, in `rays/`, out of the folder listings); the held compile in
  testRaysAdapter outlasts every wait, and its first screenshot is taken before the release.

## The fresh review of the CodeRabbit fixes

- B1: a lost back context no longer ends any wait with false (which left the mesh on screen until the next edit): a
  tree routed to the back is drawn by the front, which answers its wait; one the front cannot draw waits for the back.
  testRayViewPair, two new specs (both fail before).
- A worker's `settled` asked while a picture waits behind the one in flight is sent after that picture, so a change of
  roles is proven on the last value given (new spec on RayViewWorker with a stand-in worker; fails before).
- A change of roles the GPU did not answer for is tried again only at the next rest, and gives up at the first unanswered
  wait (the null-answer spec now drags on after it; fails before).
- A back restored after a lost context alone is taken in once the input has rested (the back-loss spec; fails before).
- `refused` only on a real compile failure; a lost context during the back's compile ends no wait.
- The second worker broken while it starts: the first draws alone (new spec; fails before).
- `reuse` compiles the faster program in a view alone or the back, never on a pair's front (no spec: needs a pair on a
  GPU; the whole view's spec, finding 1's, still passes).
- New testRayDraw spec: a failed tree given while the generic program's plan is pending keeps the generic program.

## Known limits

- No Curvature in the generic program: a part shaded by curvature waits for its own program (in the back worker).
- A tree nested deeper than 30 levels (a stack of 31 bits) has no code and keeps slice 7b's path.
- The specs pay the generic program's SwiftShader compile, about 325 s per spec file that uses it.
- After a lost context in the back worker alone, the back compiles its generic program anew once the input has rested:
  that compile's first draw holds the GPU's process, and the front's pictures, while it lasts (up to the cold-cache
  compile), out of a drag but not out of the next edit. Seen on SwiftShader as a front's loss told late or a picture
  after it held for minutes; the adapter spec therefore loses the front before giving the back its context again.
- A GPU that never answers a picture's fence holds the front's values at most one fence's wait (2 s) per change of roles
  tried, which is tried again only at the next rest.
- In a worker, the page's `programs()` state is sent after a plan and after an own program is swapped in, not after looks
  that need the program made again (`refeature`): it can be stale until the next plan. Seen in testRayDraw's drag spec,
  which now gives the looks before the plan; not changed here.
- The generic program costs about 1.2x the reference program on the GPU; during a tree change a drag's GPU time per
  value is higher until the own program flips in.
