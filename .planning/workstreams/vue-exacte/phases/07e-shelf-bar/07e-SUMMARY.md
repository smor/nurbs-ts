# 07e summary: the shelf's plan in the preview worker, and only what a value changes uploaded

Built on `claude/650-shelf-bar`, from 7c's tip (65d7c4e7). Not pushed.

## The result

The target is **not met**. Under Auto, `tools/exact-view/auto.cjs` still counts **23 of 97** outputs drawn by rays on a
recent laptop GPU, as at 7c: the shelf took 61 ms with 7c's tip and 50 ms with 7e, past the 43 ms band. In three
alternated runs of the shelf's trial alone, its estimate fell from 59 or 60 ms (7c) to 47 to 53 ms (7e), past the band
by 4 to 10 ms.

**An earlier reading was wrong.** The first report of this slice gave the shelf 41 or 42 ms, within the band. A review
found that the trial measured less than a real value costs:
- each round asked the same document, so the worker gave the last plan again, with no layout and no plan (1.5 ms against
  8.5 ms in Node);
- the trial told the page once after its probes, not after each, so the page's View menu render (16 ms) between probes
  was not timed, while a drag's timed values each set it off.

Both are fixed: a trial round asks as a trial (`ShelfPlanAsk.trial`), and the worker then reuses no plan and boxes and
packs the largest piece again, as a value that changes it would; each probe is told again. Of the earlier claim's fall
(57 to 60 ms down to 41 or 42), about 5 or 6 ms was the measurement, not the levers (46 to 48 ms measured honestly
with the same fence poll as the claim; the poll was then put back to 7c's, below). Every number below was measured
again with each pair started at a load under 2, and thrown away if other work rose during it.

**The levers' real gain**, per probe, 7c against 7e (before the 10 ms margin; probes went from 40 to 53 ms to 33 to
43 ms):
- the page plans no shelf: 8 to 11 ms less on the page;
- the document goes as a change of its text (the owner's decision of 2026-12-23): the hop to the worker fell from about
  5 ms to 0.3 ms or less;
- the worker's work stayed between 5 and 6 ms: the trees, then one piece boxed and packed again.

**Where the shelf's time goes now** (7e): 5 to 6 ms in the worker; 8 to 10 ms waiting for the page, which renders the
View menu again after each timed value; and 19 to 31 ms for the frame, 17.6 ms of GPU for 73 pots at the drag's ratio,
then its fence. Then the 10 ms margin. To come under the band, the shelf needs 4 to 10 ms less. Outside the GPU, two
pieces could give it:
- the menu's render after each value: 8 to 10 ms of waiting;
- seeing the fence sooner: the poll is held to 4 ms by the browser after five timers. Polling every millisecond made
  the estimate 46 to 48 ms, but slowed single parts' drags, so it was dropped (below). A poll that waits out most of the
  frame's expected GPU time and then polls finely might give both; it was not tried.

The GPU frame was not started, as asked.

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
- Tried and dropped: polling the fence every millisecond, each timer set from a message to escape the browser's 4 ms
  hold on chained timers. On the vine 1.5–2.5 it gave 20.8 ms at the median high and 40.2 at the p90, against 19.1 and
  35.6 at 7c's tip and 19.4 and 28.5 with 7c's poll put back; its frames also took longer on the GPU's own clock (timer
  queries 11.0 to 12.2 ms against 9.3 to 10.5). The poll is 7c's again (95b27f67).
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
- testEditorAuto: 32 of 32. The page makes no shelf plan (5 requests, 0 page plans), the trial's rounds ask as trials,
  and the worker composes a plan for each request.
- testRayShelfDraw, the upload specs (the part's own program, then the generic program, two specs so that each stays
  within the gate's 600 s quiet limit), on the page and in the worker (`RAYS_WORKER=1`): 2 of 2 each.
  - The own program uploads 132 of 1,024 texels, exactly its changed ones, and the generic program 129 of 1,024.
  - The same value again uploads nothing.
  - The pictures equal those of a texture made anew, byte for byte, for both programs. For the generic program also: a
    shelf of two pots written in place over three (fewer numbers, the same height), against the same two pots after a
    taller texture of eight.

## Measures (recent laptop GPU, 2026-12-24)

Every run below started at a load under 2 (the 1-minute average) and was kept only if the CPU of the work outside the
runner rose by less than half a core meanwhile; a run that failed this was thrown away and made again. (An earlier set,
measured at a load of 3 to 8, was thrown away whole.)

The shelf's trial, 3 alternated pairs, A = 7c tip, B = 7e (this tip). Each probe total is ms before the 10 ms margin:

| run | A probes | A verdict | B probes | B verdict |
|---|---|---|---|---|
| 1 | 41.6, 50.4, 50.0 | mesh, 60 ms | 33.4, 40.5, 37.1 | mesh, 47 ms |
| 2 | 42.0, 48.9, 53.2 | mesh, 59 ms | 41.1, 37.6, 43.0 | mesh, 53 ms |
| 3 | 40.0, 49.3, 49.2 | mesh, 59 ms | 39.6, 42.9, 39.4 | mesh, 50 ms |

Per probe, A against B: the hop to the worker 4.8 to 5.6 ms against 0.3 or less; the worker's work 5.1 to 6.3 against 5.5
to 5.8; the page after the reply 8.3 to 10.6 against 0.5 or less; waiting for the page before the reply (the menu's
render after the last value) 8.5 to 10.2 against 8.1 to 10.1; the frame's round trip 19.7 to 24.0 against 19.2 to 30.6
(B's first probe 24 to 31).

With the fence polled every millisecond (dropped, below), the same trial gave B 46 to 48 ms against A 59 to 65 ms, B's
frames 17.8 to 21.8 ms.

`auto.cjs`, one pair: 23 of 97 with A (the shelf at 61 ms) and 23 of 97 with B (the shelf at 50 ms).

The drags 7c traced (#371), paced, 3 alternated runs each, A = 7c tip and B = 7e (this tip). The numbers are per-input
ms to the picture's end: the median of the runs' high end, then the median p90. (The trace sees a frame's end through
its own fence, polled in steps of up to 4 ms: a high end is known to about 4.5 ms per input, its median much closer.)

| drag | A | B | C (B with the fence polled every ms, dropped) |
|---|---|---|---|
| vine 1.5–2.5 | 19.1, p90 35.6 | 19.4, p90 28.5 (C's runs: the same code) | B as first built: 20.8, p90 40.2 |
| vine 1.5–2.1 | 16.9, p90 19.1 | 17.0, p90 19.4 | |
| TV support 2.5–3.5 | 8.9, p90 10.2 | 7.7, p90 9.2 | |
| flywheel lv 5–7 (6 runs each) | 5.5, p90 6.9 | 6.0, p90 7.5 | |

- The vine 1.5–2.5 was run as A, B (the 1 ms poll) and C (7c's poll) in rotation. C's code is this tip's, but for a
  branch of the message handler that the poll never takes; so C's runs stand for this tip.
- The vine 1.5–2.1: each stage is within 0.1 ms (tree 2.4 to 2.6, plan 0.5 to 0.6, hop, worker 0.1), and the GPU time
  is the same (timer queries 8.9 to 9.0 ms each side); the 0.1 ms at the median is below what the trace can tell.
- TV support: B faster, its frames shorter on the GPU's own clock (timer queries 3.2 to 3.3 ms against 3.5 to 4.7).
- **The flywheel is open.** Over six runs each, B's median high is 0.5 ms above A's and its p90 0.6 ms above. Not
  resolved:
  - every stage the trace sees is within 0.1 ms (tree 0.8 to 0.9, plan 0.2, hop, worker), and so are the GPU span and
    the timer queries;
  - the highs, A 5.2, 5.4, 5.5, 5.5, 6.4, 7.1 and B 5.5, 5.6, 5.9, 6.1, 6.6, 6.9, do not differ significantly
    (Mann-Whitney U = 11, where 5 or less is needed at p < 0.05), and A's own runs spread over 1 ms;
  - no change of 7e runs on a flywheel value: its values are drawn by the part's own program from uniforms (no texture
    written), the single part's tree source is unchanged, and the worker's port adds one map lookup per message.

  The night's speed job (#371) times main against the night before and will open a `perf` issue if it is real.
