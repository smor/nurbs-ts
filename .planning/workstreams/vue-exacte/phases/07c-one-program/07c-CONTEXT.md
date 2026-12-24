# Phase 7c: One program for every part — Context

**Issue:** #650, slice 7c. **Requirements:** XV-37, XV-38. **Depends on:** phase 7b (`claude/650-fast-booleans`, PR #711,
not merged at the start). **Branch:** `claude/650-one-program`, from #711's head (d00f23d7). **Gathered:** 2026-12-22.

## The owner's decisions this phase rests on

- 2026-12-21 (#650, one program for every part): one generic program reads the part from a data texture (the tree, the
  leaves' kinds and their numbers), compiled once and kept in the browser's shader cache; every part's first picture is
  drawn by it with no compile; the part's specialised program compiles in the background and takes over for drags, with
  the same picture, proven by a test; no part's drag gets slower. Acceptance: for every menu output, the time from opening
  to the first ray picture includes no shader compile, measured cold and warm.
- 2026-12-22 (#650): the fix for slice 7b's fresh-cache drag wait (a program's first draw holding the ray worker up to
  about 5 s) is a second worker, in this slice.
- 2026-12-22 (#650): the rays draw in a worker (7b, D-09); 7c builds on the same worker.
- 2026-12-22: never put a mesh on screen in place of the rays to hide a GPU stall.
- 2026-12-14 (#371): no change may make an edit slower; a slowdown is traced and fixed, never argued away.
- 2026-12-22 (decision A): the 0.2-0.7 s page stall at a part's first picture (the GPU process compiles every context's
  programs on one thread) stays a known limit; option B (hold the plan until the mesh's looks link) stays available.

## What is there at the start (7b)

- A plan carries `glsl` (the reference program) and, where a lever applies, `fast`. The view compiles `glsl` at once
  (the first picture waits for it: about 4 to 10 s cold on a recent laptop GPU, much less warm), then, once the input
  has rested 1.5 s (`RAY_SWAP_IDLE_MS`), compiles `fast` and swaps it in (`RayView.kept`, `keeping`).
- The view draws in one worker (`RayWorker.ts`, `RayViewWorker.ts`); the page path stays where no worker can draw.
- The volume by rays compiles a program of its own per tree (`volumeOf`), from the reference `glsl`.
- A shelf's plan reads its numbers from a float texture (`texture`, `RAY_DATA_WIDTH` texels a row) and traces islands.

## Decisions of this phase

- **D-01. The generic program is the reference program of every kind, its tree read from the texture.**
  `RayPlans.GENERIC` is one GLSL: every kind's membership and crossings (as the reference `glsl` writes them, the
  generic root solver, no culling), the hit lists 32 long (`RAY_MAX_HITS`) with the plan's own length read as a number,
  the leaves, windows, kinds, offsets and islands read from the texture's header and tables, and the expression as a
  postfix of bits in a uint (each n-ary operator folded from the left; a plan nested deeper than 31 has no `code`, and
  is drawn as in 7b). A part is one island whose box holds every ray, so the generic program always traces islands
  (`#define RAY_ISLANDS`): the same crossings, judged the same way, in the same order. A plan gives its tree as `code`
  (`RayPlan.code`), constant for its key; the view puts code, rows and values in one float texture
  (`RayPlans.genericData`'s layout).
- **D-02. The generic program is compiled with every look feature** (looks, glaze, grain, eight paint layers, every
  motif and the SVG motifs), so that one program serves every part's looks. Where a feature is unused the result is the
  same bytes (a glaze of 0 multiplies by 1 and adds 0; a grain of 0 returns the colour, and its roughness clamp is under
  three's own floor of 0.0525 and over its ceiling of 1). The byte-for-byte specs prove it on plain and dressed parts.
- **D-03. Curvature is not in the generic program.** Under Curvature the part's own program is compiled as in 7b (the
  probes would make the generic program a third longer to compile, for a shading chosen by hand). A known limit.
- **D-04. The view keeps one generic program per context, compiled at its creation in the background** (the editor gives
  `RayViewOptions.generic`), its first draw made on a one-pixel target and on the canvas while hidden, so the compile and
  the driver's first-draw work are done before any part comes. A part's first picture is the generic program's, at once
  (a texture upload, no compile); then the part's own program (`fast` where there is one, else `glsl`) is compiled and
  takes over: in one context (the page path, or a single worker) by 7b's swap, after the same rest; with two workers, by
  the second worker (D-05). The reference `glsl` is no longer drawn first where the generic program can draw the plan.
- **D-05. Two workers** (the owner's decision of 2026-12-22). The page makes two ray workers, each with its own canvas
  and context, the generic program compiled in both (the second after the first, so it finds the browser's cache warm).
  The front worker draws what is on screen: the generic program for a part it has no own program for, or the part's own
  program. The back worker compiles the latest part's own program, once the input has rested (at once when the front
  cannot draw the part), and draws it once on its hidden canvas, so that the compile and its first draw hold the back's
  thread only. Then the back takes the latest numbers, size and camera, draws a picture, and once the GPU has finished it
  the page shows its canvas and hides the other at the next frame: they swap roles, and drags go to the new front. Every
  call that sets what a picture shows (plan, size, camera, looks, colours, shading, highlight, the input's state) goes
  to both; a picture, a pick, a frame time and a volume go to the front. A lost context in either is a loss for the pair;
  once both are back, both forget their programs and the part is given again. Where the second worker cannot be made,
  one worker draws as in D-04.
- **D-06. The volume**: in the front, the generic program's volume (`RAY_VOLUME`, compiled once with it) while the part's
  own program is not in; the back compiles the part's own volume program with its picture program, so a part's volume
  never compiles in the front. Its numbers are the same (byte-identical lengths, so the same sum), tested.
- **D-07. Measures** follow the brief: single specs at nice 15 while iterating, paced per-value traces (timer queries,
  fences polled the same way on both builds) at a load under 2, three pairs per drag, the vine (turns 1.5-2.1 and
  1.5-2.5) plus a few parts; at most one GPU measurement run per version, three for the final one.

## Out of scope

- Previews over the rays (7d); the shelf under the bar (its own slice); generic counting (8).
- Making the generic program fast enough to keep for drags: the part's own program takes over.

## Estimate

Two days: the generic program and its specs (half a day), the view's generic-first path and its specs (half), the two
workers and their specs (half), the measures and docs (half). Past four days, stop and report.
