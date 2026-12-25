# 07e summary: the shelf planned in the preview worker, only what a value changes uploaded, the View menu rendered only on a change

Built on `claude/650-shelf-bar`, from 7c's tip (65d7c4e7). Not pushed.

## The result

The shelf's own trial now comes **within the band**: Auto's estimate fell from 57 to 61 ms (7c) to **40, 43 and 41 ms**
in three alternated pairs, against the 43 ms band (the bar is 35). But in `tools/exact-view/auto.cjs`, which opens the 97
outputs one after another, the shelf took **46 ms** and stays on the mesh: **23 of 97** by rays, as at 7c (the shelf at
60 ms there with 7c's tip). So the target of 96 of 97 is **not met**: the shelf sits on the band's edge, under it alone,
past it by 3 ms after the 12 documents opened before it. Past the band after both levers below, the GPU frame was not
started, as asked: it is the owner's question.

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

**An earlier reading was wrong.** The first report gave the shelf 41 or 42 ms: its trial reused the last plan and told the
page once, not after each probe; a review found it. Both are fixed: a trial round asks as a trial (`ShelfPlanAsk.trial`),
the worker reuses no plan and packs the largest piece again, and each probe is told to the page as a drag's value is.

**Seeing the fence sooner was tried and dropped.** Auto's timed frame and a drag's pictures poll the fence alike, as at
7c, so that the trial costs what a value costs. Four schemes were measured (alternated pairs, 2026-12-24); each made a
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

## Measures (recent laptop GPU, 2026-12-24, this tip: acfe5d02)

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
