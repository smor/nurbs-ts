# 07e summary: the shelf's plan in the preview worker, and only what a value changes uploaded

Built on `claude/650-shelf-bar`, from 7c's tip (65d7c4e7). Not pushed.

## The result

The target is **not met**. Under Auto, `tools/exact-view/auto.cjs` still counts **23 of 97** outputs drawn by rays on a
recent laptop GPU, as at 7c. The shelf's estimate fell from 57 to 60 ms (7c) to 41 or 42 ms in three alternated runs of
the shelf's trial alone, which puts it on rays, within the band. But `auto.cjs`, where the shelf comes late in a long run
of samples, judged it at 44 ms and then 51 ms, past the 43 ms band, so the shelf stays on the mesh there.

**The question for the owner** (decision D-07 of the context): what is left is the engine's round trip and the frame.
The round trip is about 5 ms to clone the 1.2 MB document into the worker and 5 to 6 ms to build the 73 trees there. The
frame is 17.6 ms of GPU for 73 pots at the drag's ratio. Should the next slice make the shelf's frame cheaper, or
reduce the round trip by sending only what a value changes in the document?

## What was built

- **The plan in the preview worker** (`editor/shelfPlanning.ts`, `editor/worker.ts`). The editor's worker serves the
  engine through a port. That port turns a shelf request carrying `raysShelf` (`{ maxVectors, have }`) into the shelf's
  plan before the reply leaves. The numbers are transferred, and the programs are sent only for a key the page does not
  hold. The worker keeps each piece's boxes and its leaves' packing by the piece's key, using
  `RayPlanOptions.pack`, a new additive option in `src/model/RayPlans.ts`. It also keeps the last plan when no piece
  changed. The page (`editor/rays.ts`, `editor/previewTrees.ts`) plans no shelf, neither at a result nor in Auto's
  trial.
- **Only the changed texels uploaded** (`packages/draw-three/src/RayView.ts`, `writeTexels`). A value of the same tree
  is written in place into the texture each program reads: the part's own program and the generic program. Only the
  changed texels are uploaded, as update ranges cut at the texture's rows. A texture not uploaded yet, or a plan of
  another layout, is uploaded whole.
- **The trial tells the page once.** The page's answer to each probe was the View menu rendered again (16 ms). It
  delayed the next probe's tree by 6 to 9 ms. The trial now tells the page once all its probes are taken.
  - Waiting for a quiet page between probes was tried and dropped. The GPU slowed down in the pause, and the shelf's
    17.6 ms frame then took 27 to 28 ms.
- **The fence poll's 1 ms timer** is set from a message, so the browser's clamp of nested timers to 4 ms never applies.

## Not done from the plan

- The messages to the ray workers still carry the whole plan, transferred, not only the changed numbers (success
  criterion 3, second half). It is a copy of 0.3 MB on the page, under a millisecond.
- The document is still sent whole with each shelf request. The editor changes some documents in place
  (`G().nodes[id] = …`), so a part that did not change cannot be told apart by its objects.

## Specs

- testEditorRays: 17 of 17. Four specs are new:
  - The worker's plan equals one composed afresh, number for number.
  - The same holds on the 73 pots, @slow.
  - When one piece changes, only that piece is packed, and the result equals a plan made from nothing.
  - The page's source puts back the programs the worker leaves out.
- testEditorAuto: 33 of 33. Two specs are new:
  - The page makes no shelf plan: 5 requests, 0 page plans.
  - The trial's listener is told once its probes are taken.
- testRayShelfDraw, the new upload spec, on the page and in the worker (`RAYS_WORKER=1`): 1 of 1 each.
  - The own program uploads 132 of 1,024 texels, exactly its changed ones, and the generic program 129 of 1,024.
  - The same value again uploads nothing.
  - The pictures equal those of a texture made anew, byte for byte.

## Measures (recent laptop GPU, 2026-12-23)

The shelf's trial, 3 alternated pairs, A = 7c tip, B = 7e. Each probe total is ms before the 10 ms margin:

| run | A probes | A verdict | B probes | B verdict |
|---|---|---|---|---|
| 1 | 41.6, 50.1, 55.4 | mesh, 60 ms | 37.2, 32.3, 32.3 | rays, about 42 ms |
| 2 | 44.2, 51.4, 48.6 | mesh, 58 ms | 43.0, 32.2, 30.7 | rays, about 42 ms |
| 3 | 41.8, 50.1, 48.1 | mesh, 58 ms | 32.7, 31.0, 31.0 | rays, about 41 ms |

`auto.cjs` gave 23 of 97 with A (the shelf at 60 ms) and 23 of 97 with B (the shelf at 51 ms, load 3.9).

The drags 7c traced (#371). Each run is paced, with 3 alternated pairs, A = 7c tip and B = 7e. The numbers are
per-input ms to the picture's end: the median of the three runs' high end, then the median p90.

| drag | A | B | non-GPU part, A against B |
|---|---|---|---|
| vine 1.5–2.5 (first runs, load under 2) | 18.5, p90 35.9 | 19.6, p90 37.7 | 4.5 against 4.1 |
| vine 1.5–2.5 (run again, load 3.2) | 17.8, p90 44.4 | 17.7, p90 26.4 | 3.2 against 3.0 |
| vine 1.5–2.1 | 17.0, p90 22.1 | 16.3, p90 20.1 | 3.7 against 3.0 |
| TV support 2.5–3.5 | 8.2, p90 9.6 | 7.2, p90 9.0 | 2.2 against 2.9 |
| flywheel lv 5–7 (first runs, load 2.8 to 3.4) | 5.6, p90 7.1 | 6.6, p90 7.4 | 1.4 against 1.5 |
| flywheel lv 5–7 (run again, load 3.2) | 5.6, p90 7.2 | 5.4, p90 6.1 | 1.4 against 1.3 |

- The first runs of the vine 1.5–2.5 and of the flywheel had B 1 ms slower. That was in the GPU's own time for the same
  program and the same uniforms: these plans read uniforms, not a texture, so 7e changes nothing on their GPU path. The
  part outside the GPU was equal or lower.
- The runs again had B equal or faster on both.
