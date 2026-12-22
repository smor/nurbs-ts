# Phase 7b (slice 7b of #650): Fast Booleans, and the rays in a worker: summary

Built on 2026-12-21 and 22 on `claude/650-fast-booleans`, from `claude/650-auto` at 40e15964. Not pushed; the gate has
not run (the coordinator's lock decides when). The PR, when asked, has base `main` and merges after #698 and #703.

## What the owner sees

- Under Auto, on a recent laptop GPU (auto.cjs, one run on the final tree, 2026-12-22): 22 of the menu's 97 outputs timed
  and drawn by rays, and the vase drawn by rays but not timed in that run ("the page stayed busy"); counted alone, the vase
  is timed at about 17 ms and kept on rays, so 23 of 97 (20 before this slice). Every output is drawn by rays except Helix
  frames (previewed values, slice 7d) and the pottery shelf (73 outputs, judged at 60 ms against the 35 ms bar). The
  shelf is its own slice: its frame is now about 21 ms; the rest is its round trip and plan for a value (about 30 ms) and
  the 10 ms margin.
- Drags are faster (latency.cjs on the final tree, each value timed to the GPU's end of its own picture by a fence,
  median ms, before (40e15964) → after, one pair alternated, 20 s after the first picture): TV assemblage 61.2 → 9.0,
  support 22.0 → 8.9, façade 50.9 → 8.9, attache 37.6 → 14.1; the 507 flywheel 19.7 → 5.5, its overlap 20.2 → 5.4, the
  wheel 19.4 → 5.3; the six windows' five 8.5-8.7 → 5.3-6.2; fern 15.5 → 13.4; sketched plate 30.3 → 19.0. The vine
  column, dragged across a change of its tree (turns 1.5 to 2.5), is mixed in medians and better in means: 20.7, 23.2,
  24.0 → 23.1, 25.0, 17.2 (means 332, 247, 29 → 63, 61, 46: the page path froze on the new tree's compile, up to 5 s).
- The vine column per value, traced stage by stage (#371, after f18377f9; inputs paced so that both builds draw all 23
  values, each picture's end read by a fence polled the same way on both and its GPU time by a timer query; 3 pairs
  alternated at a load under 2; median ms, 40e15964 → after): turns 1.5 to 2.1, 19.8, 36.3, 21.6 → 15.8, 16.2, 16.6;
  turns 1.5 to 2.5, 36.2, 37.4, 23.3 → 28.4, 17.4, 21.4, and on the values the second tree draws with its first program
  (8 to 15), 30.2 → 25.5 over the three pairs (one pair 23.3 → 24.9). Before f18377f9 those values took 40.6 against
  25.3: the volume by rays, drawn right behind each picture, ran with it as one batch in the worker. A drag at one input
  every 16 ms, each input to the first picture of its value or a later one: 81.2 → 53.3 (1.5 to 2.1), 99.0 → 92.3 (1.5 to
  2.5). The owner's fallback (2026-12-22, #650: the volume measured again only when a drag slows or stops) was not needed.
- The page no longer freezes while a part's program compiles: the rays draw in a worker (the owner's decision of
  2026-12-22). The page's longest stall until the first picture by rays: vase 3.7-7.4 s → 0.58-0.65 s, tulip 7.5-7.6 s
  → 0.71-0.74 s, vine 3.7 s → 0.20-0.22 s; during the swap to the faster program, 5-14 ms. The first picture comes as
  soon as before.
- The batten bracket, on the mesh at 483 ms before, is drawn by rays at about 19 ms.

## Known limits

- **The first-picture stall of 0.2-0.7 s stays** (the owner's decision A of 2026-12-22): the browser's GPU process runs
  every context's commands on one thread, and the mesh drawing's program with the part's looks, made after the plan is
  sent, waits for the worker's compile. With the mesh alone, 19-27 ms. The way to remove it later is to hold the plan
  until the mesh's programs are linked, for at most 2 s: the stall would fall under 50 ms and the rays' first picture would
  come about 1 s later. three's `compileAsync` for the mesh was tried and made it worse (the tulip 3.2 s).
- **On a fresh shader cache only**, a drag in the seconds after the faster program's compile starts may wait up to about
  5 s: its first draw holds the worker's thread (two holds of about 5.8 s on the vine). A second context in the same
  worker does not help (its first draw held the thread 5.8 s too); the fix, a second worker, is in slice 7c (the owner's
  decision of 2026-12-22). No mesh is put on screen meanwhile (the owner's rule).

## What was built

1. Leaves culled per ray by their padded control-point boxes, and the root solver written for its degree
   (`RayPlans`, `RayRoots.glslFor`); both in a plan's second program `fast`, the first program being the reference.
2. The swap: the view draws the first program, compiles `fast` in the background and swaps it in (`RayView.kept`,
   `keeping`); Auto times only the program kept.
3. The worker (D-09): `RayWorker.ts` (`serveRayView`), `RayViewWorker.ts` (`createWorkerRayView`), `editor/rayWorker.ts`
   bundled as `RAY_WORKER_SOURCE` by build.mjs and dev.mjs; SVG motifs read on the page (`SvgHost`); picks answered at
   once (the rays' answer once known for that pixel, the mesh's until then); fallback to the page where a worker cannot
   draw. The plan's numbers are transferred: handing a plan to the worker costs at most 0.2 ms during a drag (14
   updates of 2,244 to 3,220 floats).
4. Auto's dropped first frame is asked again while it times out (`AUTO_WARM_TRIES`): the faster program's compile for a
   render target took 5.9 s on the vase, and probes after it counted 2000 ms each.
5. The faster program is compiled only once no value has been dragged for `RAY_SWAP_IDLE_MS` (1.5 s), and swapped in
   after a drag (`RayView.moving`): compiled during a drag, it slowed the vine's drag from 23-27 ms to 34.
6. One picture in flight (`RayViewWorker`): the worker answers a render once the GPU has finished it, and the latest plan,
   size and camera wait meanwhile. Sent one by one, the vine's values reached the screen 40 to 90 ms after their input.
7. latency.cjs times each value to the GPU's end of its own draw, by a fence nothing waits for, on the page and in the
   worker alike (`fenceDraws`). Before, the first draw after an input was often the previous value's, and a read-back
   after each draw held the worker.
8. The volume by rays is drawn once the GPU has finished the picture before it (`RayView.volume`, a fence): sent right
   behind it, the driver may run the two as one batch, and the picture is seen only once the volume is done.

## Proof

- Byte for byte on SwiftShader (first and faster program against the reference plan; depth, normal, leaf, shaded):
  TV support, the six windows one by one, 507 flywheel, krater, the shelf of three with its volumes; on the page path and,
  by hand, on the worker path (`RAYS_WORKER=1`). Checked on SwiftShader only: GLSL ES has no `precise`, so another
  driver may differ in the last bit.
- On the final tree (1ceb4acb), run by hand at nice 15, one file after the other: testRayDraw on the page path 40 of 40,
  and with `RAYS_WORKER=1` 40 of 40 (25 min each). Before 1ceb4acb the worker path gave 38 of 40: two specs whose compile
  the stand-in for KHR_parallel_shader_compile finished before the page's next call; they now hold it. Earlier, under
  `taskpolicy -b`, a worker-path run took 2 h, and the five specs that wait for the faster program (the four identities and the swap spec) passed 32 and
  timed out at 600 s; each passed alone at nice 15, in 104 to 292 s (the 507 flywheel the slowest). testRaysAdapter: 15
  passing at nice 15 (under `taskpolicy -b`, 14 and one timing failure). testEditorAuto: 31 passing at nice 15 (under
  `taskpolicy -b`, 29 and two timing failures). Earlier in the slice: testRayShelfDraw on the worker path 4, testRayPlans
  54, testRayRoots 5, testEditorDev 11.
- In the gate, the worker path is covered by testRaysAdapter (SwiftShader gives WebGL 2 in a worker). The gate does not
  set `RAYS_WORKER`, so it runs testRayDraw and testRayShelfDraw on the page path only; their worker-path runs above were
  by hand. #709 makes the gate run them on the worker path.

## Open

- **The shelf** keeps the mesh (60 ms): a slice of its own, for its round trip and plan per value.
- **Helix frames**: slice 7d.
- **A second worker** for a program's first draw: slice 7c.
- **Under background priority** (`taskpolicy -b`) the specs that wait for the faster program on SwiftShader may pass their
  600 s timeout; the gate's priority decides whether that matters.
