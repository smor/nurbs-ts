# 07e summary: the shelf planned in the preview worker, only what a value changes uploaded, the View menu rendered only on a change

Built on `claude/650-shelf-bar`, from 7c's tip (65d7c4e7). Not pushed.

## The result

**The shelf is further from the band than at 7c, once its trial pays what a value pays** (the review's B1, fixed
2026-12-25). Auto's estimate of the shelf is now **70, 89 and 74 ms** in three alternated rounds, against 64, 61 and
58 ms at 7c's tip and 40, 43 and 44 ms with this slice's trial before the fix (the band ends at 43, the bar is 35). In
`tools/exact-view/auto.cjs`: **23 of 97** by rays with each build, the same 23; the shelf at 104 ms (7c 67, before the
fix 44), on the mesh. The target of 96 of 97 is **not met**.

What changed is the measure, not a value. A value of the shelf is drawn at the screen's ratio: a drag on the shelf draws
no picture of its own (`drawsDrag`), each value is a result shown. 7c's trial, and this slice's before the fix, timed a
frame drawn offscreen at the drag's ratio (half as wide, half as high: 17.6 ms of GPU for the 73 pots). The trial now
shows its plan as a value's is and times it to the end of the picture on the canvas; those pictures took 22 to 25 ms
and 62 to 68 ms of GPU in turn. Traced with a timer query per draw: each 63 ms picture came right behind a piece's volume
pass (480 x 480 rays, 40 to 45 ms of GPU), started at every value. The passes now wait until the shelf's values pause
(`SHELF_VOLUME_IDLE_MS`, 300 ms: the owner's decision of 2026-12-22, the volume measured again only when a drag slows or
stops); the trial's pictures are then all 22 to 25 ms, and its estimate 65 ms (one run, after the three rounds below).
Slice 7f, making the GPU picture cheaper, is where the shelf's time can come down.

**The levers** (per probe, before the 10 ms margin; probes went from 40 to 55 ms at 7c to 29 to 33 ms, the first probe
of a trial 34 to 74 ms):
- the page plans no shelf: 8 to 11 ms less on the page;
- the document goes as a change of its text (the owner's decision of 2026-12-23): the hop to the worker fell from about
  5 ms to 0.3 ms or less;
- the View menu renders again only when its words change (`editor/viewStatus.ts`): the editor used to render again
  whole after each timed value, 16 ms on the pottery's page, and the next value waited 8 to 10 ms for it; it also held
  the page while the frame's fence was polled, so a frame of 17.6 ms on the GPU was seen 19 to 31 ms after its draw, and
  is seen 20 to 24 ms after it now, with 7c's poll;
- the worker's work stayed between 5 and 6 ms: the trees, then one piece boxed and packed again.

**Two earlier readings were wrong**, each found by a review. The first (41 or 42 ms): the trial reused the last plan and
told the page once. The second (40 to 43 ms): the trial paid the plan and the menu's render, but threw its plan away and
timed an offscreen frame, so it paid neither the plan shown (the post of 0.3 MB to the ray worker, the texels written and
uploaded, the pieces dressed, their volumes asked), nor the picture on the canvas at the screen's ratio, nor the engine's
solve of a changed piece (the engine's cache answered every tree).

**Seeing the fence sooner was tried and dropped.** Auto's timed pictures and a drag's poll the fence alike, as at 7c. Four schemes were measured (alternated pairs, 2026-12-24); each made a
single part's drag slower, with its frames longer on the GPU's own clock: polls while the GPU draws slow it.
- every millisecond, each timer set from a message: the vine 1.5–2.5 20.8 ms at the median high and 40.2 at the p90,
  against 19.1 and 35.6 (7c);
- waiting out the frame's expected time, then polling: the vine about 1 ms slower at the median;
- five polls a millisecond apart around the expected end, beside 7c's, from 4 ms: the TV support 9.4 ms against 8.1;
- the same from 6 ms: the vine 19.0 ms against 18.5, timer queries 9.8 to 11.2 ms against 9.3 to 9.8.
A fifth, the added polls on the trial's frame only, saw the trial's frame sooner than a drag sees its pictures; it was
dropped before review (not allowed: the trial must time what a value costs).

## What was built

- **The plan in the preview worker** (`editor/shelfPlanning.ts`, `editor/worker.ts`). The editor's worker serves the
  engine through a port. That port turns a shelf request carrying `raysShelf` (`{ maxVectors, have, trial }`) into the
  shelf's plan before the reply leaves. The numbers are transferred, and the programs are sent only for a key the page
  does not hold. The worker keeps each piece's boxes and its leaves' packing by the piece's key, using
  `RayPlanOptions.pack`, a new additive option in `src/model/RayPlans.ts`. It also keeps the last plan when no piece
  changed, except for a trial round. The page (`editor/rays.ts`, `editor/previewTrees.ts`) plans no shelf, neither at a
  result nor in Auto's trial.
- **The document as a change of its text** (`editor/docText.ts`). The page finds where the request's text (the editor's
  `JSON.stringify` of the document) parts from the text it sent last, and sends only that span. The worker keeps the
  last text and its document, with where each node lies in the text, and parses again only the nodes the span touches.
  - Any other change is parsed whole. A worker that does not hold the base text refuses it, and the page sends the
    whole text.
  - The change is found in the text, never in the objects, because the editor changes some documents in place.
  - In Node on the pottery: 0.12 ms to find the change, 0.39 ms to apply it, against 7.4 ms to clone the document.
- **Only the changed texels uploaded** (`packages/draw-three/src/RayView.ts`, `writeTexels`). A value of the same tree
  is written in place into the texture each program reads: the part's own program and the generic program. Only the
  changed texels are uploaded, as update ranges cut at the texture's rows. A texture not uploaded yet, a plan of
  another layout, or any texture after a lost context is restored, is uploaded whole.
- **The View menu's words in a status** (`editor/viewStatus.ts`, `editor/main.tsx`). What the View menu and the Rays
  note show lives in a small status that changes only when the words do; only the menu and the note read it
  (`useSyncExternalStore`), so a timed value that changes nothing they show renders nothing. `editor/overlay/ViewMenu.tsx`
  is unchanged.
- **A trial round pays what a value pays** (the review's B1). The shelf's round (`editor/rays.ts`, `shelfRound`) asks
  the same document as a trial and shows the plan through a value's own path (`showShelfPlan`: presented, the pieces
  dressed, their volumes asked), then times it from the ask to the GPU's end of the picture on the canvas, as
  `sampleLive` times a value; no offscreen frame. A single part's round is 7c's. The trial goes on with the latest round
  asked for the part, so a shelf result kept again during the trial no longer leaves it with no verdict.
  - The engine solves one sketch afresh: the preview request's new `afresh` (`src/engine/Protocol.ts`, `Engine.ts`,
    `Graph.ts`, `Model.ts`), set by the worker's port for a trial. The sketch of the most entities and constraints is
    solved without its cached solve, with its drawing's last diagnosis as a value's would be, and nothing new is kept:
    the trees are the same and the cache as it was. `Model.sketchSolves` counts the solves. Additive: a request without
    it is answered as before, and a value other than `true` is refused.
  - The worker parses the document's largest node again (as before), reuses no plan, and packs the piece of the most
    leaves again; the plan names that piece's numbers to upload again (`RayData.reupload`, from `pieceSpans`: its
    leaves' rows, numbers and culling boxes and its own islands' boxes). The ray view writes and uploads those texels as
    a value that changed them would (`markTexels`, `packages/draw-three/src/RayView.ts`). Additive and opt-in.
  - The textures a lost context gives back to upload whole are now kept per view (`floatTextures`), not per module.
  - `editor/liveViewMenu.tsx`: the View menu and the Rays note moved out of `main.tsx`, so a spec can render them.
- Tried and dropped: four ways of seeing the fence sooner (above, "The result"). `RayView.ts` holds 7c's poll again, with
  a comment that records them.
- Tried and dropped: waiting for a quiet page between probes. The GPU slowed down in the pause, and the shelf's 17.6 ms
  frame then took 27 to 28 ms.

## Not done from the plan

- The messages to the ray workers still carry the whole plan, transferred, not only the changed numbers (success
  criterion 3, second half: only half of criterion 3 is met). It is a copy of 0.3 MB on the page, under a millisecond.

## Specs

- testEditorRays: 20 of 20. New in this slice:
  - The worker's plan equals one composed afresh, number for number, on two boxes and on the 73 pots (@slow); the
    comparison covers the leaves' kinds, offsets, the bounds and the texture's layout.
  - When one piece changes, only that piece is packed, and the result equals a plan made from nothing. A trial round
    reuses no plan: it composes one, packs the largest piece again, and equals a plan made from nothing.
  - The page's source puts back the programs the worker leaves out.
  - The text's change: applying it gives the new text, on 400 random texts.
  - The worker's document equals the page's text through 40 edits made in place, nodes replaced, added and removed,
    and changes outside the nodes; a node edit parses that node alone; the engine changes no object of the document
    (@slow).
  - Through the worker's port: the plan of a document edited in place is the plan of the page's text; a new worker
    refuses a change, and the page sends the whole text; no reply carries the text back.
- testEditorAuto: 33 of 33. New: a trial and a drag of twelve live values, wired as `main.tsx` wires them, tell the
  status 15 times and render the menu twice, once per change of its words (a status that renders at every tell fails
  it). testEditorView: 4 of 4.
  Also: the page makes no shelf plan (5 requests, 0 page plans), the trial's rounds ask as trials,
  and the worker composes a plan for each request.
- testRayShelfDraw, the upload specs (the part's own program, then the generic program, two specs so that each stays
  within the gate's 600 s quiet limit), on the page and in the worker (`RAYS_WORKER=1`): 2 of 2 each.
  - The own program uploads 132 of 1,024 texels, exactly its changed ones, and the generic program 129 of 1,024.
  - The same value again uploads nothing.
  - The pictures equal those of a texture made anew, byte for byte, for both programs. For the generic program also: a
    shelf of two pots written in place over three (fewer numbers, the same height), against the same two pots after a
    taller texture of eight.

- The review's B1 (2026-12-25). Run on the tree before the fix (f61b916c, built apart, the new specs copied in), the
  first four below fail there, and so does the changed "shelf is one part" (its offscreen frames, now one). The fifth
  failed with the trial's one-line fix taken out, the draw spec's restore with the refresh taken out; the View menu's
  spec renders a file new in this pass, so it was not run there:
  - testEnginePreview, "a preview with afresh solves one sketch again…": on the pottery, the first preview solves its
    sketches, the same again none, a trial exactly one, then none again; the trees equal; `afresh: 1` is refused.
  - testEditorAuto, "a round of the shelf's trial goes through a value's path…": each round's plan presented, dressed,
    its volumes asked, timed to the picture's end on the canvas (a sample at least its 10 ms plus the margin), no
    offscreen frame but the first round's; every round's plan the result's, number for number, with a piece's spans to
    upload again; the source asked as a trial at each round.
  - testEditorAuto, "each piece's spans … are its own": over every piece, disjoint, and covering every number but the
    boxes of islands pieces share.
  - testEditorAuto, "the worker's port asks the engine to solve afresh for a trial…": through `Engine.serve` and the
    real port, the trial's plan names the spans of the piece of the most leaves; a value's, none.
  - testEditorAuto, "a shelf result kept again during the trial…": the trial reaches its verdict with every probe timed.
  - testRayShelfDraw (own program, page and worker): the same value with two spans to upload uploads exactly their 7
    texels (3, and 12 floats from the third widened to 4), the pictures unchanged; after a lost context restored, the next
    value uploads all 1,024 texels and its pictures are those of the texture made anew, byte for byte (with the restore's
    refresh taken out: 132 texels, failing).
  - testEditorView, "the live View menu renders again only when its words change, through main.tsx's wiring": the real
    `LiveViewMenu` rendered by React in Chrome, 15 tells and two changes of the words: three renders.
  - testEditorAuto 37 of 37; testEnginePreview 6 of 6.
- testEditorRays, "measures no volume while the shelf's values come quickly…": six values faster than the pause, no
  volume pass; the changed piece measured once after the last (fails with the passes started at once). 21 of 21.
- testRaysAdapter's two-worker spec (7c's) failed once in the gate: its first change of roles was not seen within 60 s.
  It waits for the programs compiled before it, one after another in SwiftShader's compiler: 34 s alone, 48 to 52 s
  with two other specs running (three runs, each ending in the same state, the same counts). No race found: its waits
  for a change of roles now have their own bound (`PAIR_FLIP_MS`, 180 s); no assertion changed.

## CodeRabbit's review of #718 (2026-12-25)

Nine findings, each fixed with a spec that fails before the fix:
- A trial round asked the shelf's source before checking it was still current, and the source keeps one ask waiting:
  a round could take the place of a value's waiting ask, the value never shown and the rays left off. The round now asks
  only for the shelf still shown with no value of it asked (testEditorAuto, "a trial round never takes the place…").
- A shelf picture the GPU did not finish within the fence's wait was taken as superseded, and the trial could end with
  no verdict. It now counts as AUTO_NO_ANSWER_MS, as a single part's frame does; a lost context ends the trial, as
  before (testEditorAuto, "…does not finish counts as no answer").
- `Graph.previewTree` dropped `afresh` for a model document (version 1) (testEnginePreview).
- The pair fenced the outgoing front in `settled()` during a change of roles, though only the incoming view was given
  the latest picture; it now fences the view that drew it (testRayViewPair).
- A camera or a size given during a change of roles, after the incoming picture was answered for, was not waited for
  before the swap; such a change now counts as a new picture to wait for (testRayViewPair).
- A shading or looks given while the back compiled ended its wait unfinished, and the back was not asked for the new
  variant: Curvature could stay off screen. The back is now asked again (testRayViewPair).
- A view alone back on a tree whose own program's compile was dropped by another tree stayed on the generic program,
  never kept; its own program is now asked again (testRayDraw).
- An own program swapped in over the generic picture was said kept before the GPU finished its first picture; it is now
  kept only after (testRayDraw, with the GPU's fences held). `drawn()` still answers for the plan's picture: the generic
  picture before it is of the same tree, byte for byte.
- testRayShelfDraw's upload specs read the shelf selection that `RAYS_SHELF_ALL=1` empties; they keep their own three
  pots.

## Measures after the review's B1 (recent laptop GPU, 2026-12-25)

The same rules as below. A = 7c's tip, C = this slice before the fix (f61b916c), B = with the fix. Three rounds of
the shelf's trial, each in a rotated order (the second round was thrown away once, outside work rising to 5.5 cores, and
made again):

| round | A | C | B |
|---|---|---|---|
| 1 | mesh, 64 ms | rays, 40 ms | mesh, 70 ms |
| 2 | mesh, 61 ms | rays, 43 ms | mesh, 89 ms |
| 3 | mesh, 58 ms | mesh, 44 ms | mesh, 74 ms |

B's probes (a debug build that logged them, three runs): the first round 54 to 74 ms, the second 134 to 146 ms (the
part's own program's first full pictures, 7c's cost), the third 54 to 58 ms; the round before them is retaken (the
generic program still on screen). GPU time of the canvas's pictures in B's trial: 22 to 25 ms and 62 to 68 ms in turn;
the same with no piece uploaded again (one run). A and C time an offscreen frame at the drag's ratio: 17.6 ms.

`auto.cjs`, one round, A C B: 23 of 97 each, the same 23 outputs; the shelf 67, 44 and 104 ms, on the mesh each time.

## Earlier measures (recent laptop GPU, 2026-12-24, this tip: acfe5d02; the trial before the review's B1)

Every run started at a load under 2 (the 1-minute average) and was kept only if the CPU of the work outside the runner
rose by less than half a core meanwhile; a run that failed this was thrown away and made again. The system's log daemon,
a closing headless browser and the system's shader compiler (seen at a full core while the vine's tree changes,
compiling the round's own shaders) are not counted as outside work. A = 7c's tip, B = this tip.

The shelf's trial, 3 alternated pairs. Each probe total is ms before the 10 ms margin:

| run | A probes | A verdict | B probes | B verdict |
|---|---|---|---|---|
| 1 | (first lost), 51.2, 48.0 | mesh, 61 ms | 73.6, 29.5, 29.0 | rays, 40 ms |
| 2 | 40.2, 51.5, 48.7 | mesh, 58 ms | 49.6, 29.9, 32.9 | rays, 43 ms |
| 3 | 44.2, 48.4, 55.3 | mesh, 57 ms | 33.5, 31.1, 29.5 | rays, 41 ms |

Per probe, A against B: the hop to the worker 4.6 to 5.0 ms against 0.3 or less; the worker's work 5.2 to 5.6 against
5.5 to 6.3; the page after the reply 8.5 to 10.4 against 0.2 or less; waiting for the page before the reply (the menu's
render after the last value) 7.1 to 11.1 against 0.3 or less; the frame's round trip 20.0 to 24.0 against 20.0 to 24.3
(B's first probes 24 to 48).

`auto.cjs`, one pair: 23 of 97 with A (the shelf at 60 ms) and 23 of 97 with B (the shelf at 46 ms, past the band).

The drags 7c traced (#371), paced, alternated. Per-input ms to the picture's end: the median of the runs' high end, then
the median p90. (The trace sees a frame's end through its own fence, polled in steps of up to 4 ms.)

| drag | runs | A | B |
|---|---|---|---|
| vine 1.5–2.5 | 3 | 21.1, p90 46.6 | 19.2, p90 33.5 |
| vine 1.5–2.1 | 3 | 17.0, p90 21.9 | 16.8, p90 20.5 |
| TV support 2.5–3.5 | 3 | 8.1, p90 9.8 | 7.6, p90 9.8 |
| flywheel lv 5–7 | 12 | 5.5, p90 7.2 | 6.0, p90 7.7 (12 more rounds: 5.55 and 7.40 against 5.55 and 7.15, below) |

**The flywheel: no slowdown of this slice's; the 0.5 ms was the GPU's state in each run.** The 12 pairs above read B
0.5 ms slower. Bisected (2026-12-25), each build timed in turn in 6 rounds, with a byte-identical copy of 7c's build
(A0, built from 41d8e874, which changes only the plans) as a control:

| build | high end per run (ms) | runs at 6.3 ms or more |
|---|---|---|
| A, 7c's tip | 5.4 6.0 5.5 7.2 5.7 6.9 | 2 |
| A0, the same bytes | 5.6 5.4 5.5 5.5 5.8 5.5 | 0 |
| 123df775 | 5.5 6.3 5.3 5.5 6.4 5.6 | 1 |
| 0c4d0a18 | 5.5 6.8 6.5 5.9 5.7 5.5 | 2 |
| 834dd818 | 5.8 6.8 5.4 5.4 5.4 5.5 | 1 |
| this tip | 5.8 5.5 7.1 5.4 5.4 5.7 | 1 |

No commit brings the slow runs. Then 12 rounds of A, A0 and this tip, in rotated order:

| build | median high end | median p90 | median timer query | slow runs |
|---|---|---|---|---|
| A, 7c's tip | 5.55 | 7.15 | 2.40 | 3 of 12 |
| A0, the same bytes | 6.10 | 7.45 | 2.65 | 6 of 12 |
| this tip | 5.55 | 7.40 | 2.40 | 4 of 12 |

Mann-Whitney on the high ends: this tip above A, U = 64 of 144 (72 is a tie); A0 above A, 85.5. The same bytes differ
from A by more than this tip does. What makes a run slow, over the 60 runs of the 12 pairs above and the bisect: the GPU's own time in
that run. Each of the 14 slow runs had a timer query of 2.6 ms or more, and none of the 46 fast runs had more than 2.6.
7c's fence poll checks at each turn for a millisecond, then by a chained timer: a frame of the GPU's slower state ends
past the poll near 4 ms and is seen at the next one, about 5.5 ms after its issue. Over every run so far, the slow runs
were 7 of 30 for A, 6 of 18 for A0 and 10 of 30 for this tip. The poll's step is 7c's; the schemes that shortened it
slowed other drags (above).

Earlier measures of this slice, kept for the record (each dropped): at 60bd64ee (before the View menu lever) the
shelf's trial gave 47, 53 and 50 ms against 59 or 60, its frames 19.2 to 30.6 ms. With the View menu lever and a fence
that waited out the expected time before polling, on every frame (ad3a56e0), 39, 42 and 39 ms and 96 of 97 in
`auto.cjs`, but the vine about 1 ms slower; with five polls added around the expected end from 4 ms, on every frame
(b8941452), 40, 39 and 38 ms and 96 of 97, but the TV support 1.1 to 1.3 ms slower. 4edcaf8c (the added polls on the trial's
frame only) was not measured on the shelf and is not allowed.
