---
phase: 02-first-rays
plans: [01, 02]
status: built, review findings fixed, awaiting re-review
requirements: [XV-05, XV-06, XV-07, XV-08, XV-09, XV-31]
---

# Phase 2 summary: first rays

Built in two stacked commits, one per PR (D-01):

- 02-01 on `claude/650-first-rays` (on `claude/650-view-adapters`, #653): the ray caster's plan (`RayPlans`,
  `Canonical.hits`), its TypeScript twin and the ray view (`createRayView`). Nothing the owner sees.
- 02-02 on `claude/650-rays-adapter` (on 02-01): the Rays adapter (`raysAdapter`, `softwareRenderer`), "Rays" in the
  View menu, the fallbacks and the note over the view.

## What changed in 02-02

- `packages/draw-three/src/RaysAdapter.ts` (new): the ray view's canvas laid over the mesh drawing (`.rays-view`, no
  pointer events), repainted after each drawing frame that moved the camera or the size, and at the next animation
  frame for a face lit by the hover. The mesh stands in, and `fallback()` says why, on a software GPU (read once, when
  the editor's view is made, from the mesh drawing's own canvas in `editor/main.tsx`; no canvas is made), for an operand with no formula, on the shelf, with no WebGL 2 or a lost
  context, and while a new tree's program compiles.
- `ViewAdapter.fallback()` (new member; the mesh adapter answers null).
- `editor/rays.ts` (new): the plan of a result's document (`Graph.previewTree`, `RayPlans.plan`). `editor/main.tsx`:
  both adapters offered; each request under Rays keeps the document it was built from; the hover asks the active
  adapter; choosing Rays sets the shading to Studio; the note `.view-note`.
- Tests: `test/testRaysAdapter.cjs` (new, its page `packages/draw-three/test/raysAdapter.ts`), `test/testEditorView.cjs`
  (two adapters in the menu; the editor under Rays on SwiftShader).
- Docs: `docs/architecture.md` (the Rays adapter, its limits), `docs/packages.md`.

## What ran (SwiftShader, the gate's device)

- `testRaysAdapter.cjs`, 3 passing: told the renderer is SwiftShader, no canvas and the words "the GPU is emulated in
  software here (SwiftShader): …"; an extruded sketch and a round each fall back with their feature named; the
  screenshot while the shader compiles is the mesh's (0.000 % of pixels differ), the rays reach the screen in 2.5 s;
  the pick grid (32 by 24 = 768 pixels): 768 named the same face as the mesh pick (11 faces), 0 differ on the outline,
  0 elsewhere.
- `testEditorView.cjs`, 4 passing: the menu lists Mesh and Rays; under Rays the note reads "Rays: the GPU is emulated
  in software here (SwiftShader): a picture by rays would hold the page up for seconds, so the mesh is drawn", no rays'
  canvas, the page answered in 3 ms and the hover named a face in 21 ms.

## What ran on the Mac's GPU (ANGLE on Metal, Apple M5; by hand, not in the gate)

- `testRaysAdapter.cjs`'s pick grid: 768 of 768 pixels name the same face; the program reached the screen in 31 ms
  (the driver had it cached).
- The editor on the wall bracket at 1280 by 800, device scale 2 (a scratch script after the spike's `latency.cjs`,
  draws counted on each canvas): the first rays picture 27 ms after choosing Rays. A slider dragged in 12 steps (width
  60 to 80 mm and back): input to the GPU preview's picture 2 to 17 ms, median 16 ms (one frame), both ways; the rays
  follow the exact result after the release: 816 ms for 80 mm (a new build), 36 ms back at 60 mm (the build cached).
  **The bar for later slices**: during a drag the picture follows in one frame (16 ms), drawn by the Blister preview;
  slice 4 draws the drag by rays and must not be slower.

## A fresh reviewer's findings, fixed (a second commit on each branch, 02-01's merged into 02-02's)

- 02-01: a shader that does not compile or link is never swapped in (`RayView.failure()`, `drawn()` false, the picture
  before kept); `testRayDraw.cjs` feeds broken GLSL. The shader's float32 depth is held to the twin's ray for ray off
  the edges (largest 0.00005 mm on SwiftShader over 1,666 to 7,267 pixels per part; budget 0.001 mm, so the twin's
  0.046 mm plus it stays under 0.05 mm). Also: `RAY_RIM` past rims, the round's side solved from the ray's point nearest
  the axis, TSDoc of `trace` and `uniformVectors`, `forceContextLoss` on dispose.
- 02-02: `RaysAdapter.colors` on a theme change (spec: the background reads 16,20,24 and the part red after it); a
  shader failure keeps the mesh with a note quoting the driver ("ERROR: 0:207: 'this' : Illegal use of reserved word");
  the "mesh while compiling" check asserted every time (a comment of the run in the GLSL defeats the shader caches);
  four edits of the width under Rays on SwiftShader reach the readout in 508 to 701 ms; the View menu's own words
  ('the extrusion "plate" is not drawn by rays yet', 'the rounding "rounded" is not drawn by rays yet'), and "no WebGL
  2" its own words; the hover repaints only when the face lit changes; the document of the result shown is kept for
  every request, so Rays chosen later plans the result's own document.
- Where B4's time goes (the edit-to-readout bound stays 1 s; 715 to 889 ms inside the gate, 509 to 623 ms alone): timed
  in the page with marks on the worker's post and on the readout's volume (a scratch script, SwiftShader, the wall
  bracket's width 62 to 68 mm). The page posts the request 2 to 3 ms after the slider's release; the worker's build, as
  the readout reports it, takes 463 to 523 ms of the 509 to 623; the reply's round trip and React's render of it take
  the remaining 20 to 150 ms. Under Mesh the same edits take the same time (the build 543 to 574 ms with the gate
  running beside them). So it is the kernel's build of the exact part on the CPU, not SwiftShader and not the Rays
  adapter: with a software GPU the adapter returns before planning (`maxVectors()` is null), and the page's only extra
  work per request is keeping the document's text, already made for the undo baseline. Nothing to fix in this slice;
  the margin shrinks when the machine is loaded, because the build competes for its cores.
- B4, measured again on the page's own thread (the re-review): the edit-to-volume time is the worker's build, flaky
  under load and no proof that the page never freezes, so the spec now reads the page itself. A `longtask` observer
  showed one task of 136 to 174 ms when Rays was chosen after a few edits: reading the renderer's name
  (`getParameter(UNMASKED_RENDERER_WEBGL)`) on a fresh context waited on the GPU process, busy with the mesh's
  drawing (a profile: `getParameter` 31 ms of JavaScript, 108 ms native). The editor now reads the name once, from the
  mesh drawing's own context, when the view is made (`softwareRenderer( canvas )`, no new context). Since then: no long
  task at all after choosing Rays (none of 50 ms or more), a round trip through the page 0 to 2 ms right after each edit
  while the worker builds, and the edits' median 557 to 579 ms under Rays against 649 to 684 ms under Mesh. The spec
  asserts no task of 200 ms or more, each round trip under 1 s, each edit's own volume within 5 s, and Rays' median at
  most Mesh's plus 100 ms. XV-09's wording in REQUIREMENTS.md says this intent. The words for a part with too many
  operands, and for a primitive inside a component, are the rays' own too.
- Left as limits: no watchdog on the first picture's time for a CPU renderer the name list misses; the editor's
  rounded-part note is checked at the adapter level only (on SwiftShader the editor's note is the software GPU's).

## CodeRabbit's review of #655, fixed

- After a failed edit, Rays chosen drew the part it drew before, older than the mesh's: `editor/rays.ts` `RaysFeed` keeps
  the last result of the one solid that built, with its document read as it arrives (also past the 20 records kept),
  and plans it before the adapter is made active (`test/testEditorRays.cjs`).
- A context lost at the first picture's fence: the failed wait counted as finished and the canvas came back over the
  mesh. `RayView`'s fence now says false for a failed wait or a lost context, and the adapter drops any picture asked
  before the loss. While lost, `maxVectors()` is null (it was a negative budget that refused the part) and the editor
  plans again when the context is back (`RaysFeed.retry`). The loss always tells the editor, also with the canvas hidden.
- Restored: the listeners run after three's own (it had not restored its state yet, so the canvas was shown blank); the
  programs are dropped (`RayView.forget`) and compiled anew, the canvas shown only with the part drawn. Three specs in
  `test/testRaysAdapter.cjs` (each failed before the fix).
- The "mesh while compiling" screenshot no longer relies on the compile lasting: the first picture's fence is held as
  unfinished while it is taken.

## Not tested

- The rays drawing during a drag: by design (D-06) they follow exact results; the drag keeps the GPU preview.
- A context lost by a real GPU (the specs lose it with `WEBGL_lose_context`, and fail the fence's wait as a lost context
  answers).
- Pictures on another GPU than the M5.
