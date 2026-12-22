# Phase 7b (slice 7b of #650): Fast Booleans, and the rays in a worker: summary

Built on 2026-12-21 and 22 on `claude/650-fast-booleans`, from `claude/650-auto` at 40e15964. Not pushed; the gate has
not run (the coordinator's lock decides when). The PR, when asked, has base `main` and merges after #698 and #703.

## What the owner sees

- Under Auto, 23 of the menu's 97 outputs are drawn by rays on a recent laptop GPU (auto.cjs, one run, 2026-12-22;
  20 before): every output except Helix frames (previewed values, phase 7d) and the pottery shelf (73 outputs).
  **The goal of 96 is not met**: the shelf is judged at 61 to 62 ms against the 35 ms bar. Its frame is now about 21 ms;
  the rest is the shelf's round trip and plan for a value (about 30 ms) and the 10 ms margin. The levers of this slice do
  not reach that part.
- Drags are faster where the Booleans were slow (latency.cjs, median ms, before → after): TV assemblage 56 → 15-16,
  façade 44 → 15, attache 34-35 → 16, support 20-22 → 15, the 507 three 17-18 → 15.6, fern 22-23 → 16, sketched plate
  26 → 16, vine column 23-27 → 17 (once its faster program is in); the six windows' five stay at the frame floor (15.6-15.8
  both).
- The page no longer freezes while a part's program compiles: the rays draw in a worker (the owner's decision of
  2026-12-22). The page's longest stall until the first picture by rays: vase 3.7-7.4 s → 0.58-0.65 s, tulip 7.5-7.6 s →
  0.71-0.74 s, vine 3.7 s → 0.20-0.22 s; during the swap to the faster program, 5-14 ms. The first picture by rays comes
  as soon as before (vase 11.3-11.7 s → 11.2-12.5 s from load; tulip 11.9-12.9 → 11.7-13.0; vine 12.7-13.7 → 12.7-14.2).
- The batten bracket, on the mesh at 483 ms before, is drawn by rays at about 19 ms.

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

## Proof

- Byte for byte on SwiftShader (first and faster program against the reference plan; depth, normal, leaf, shaded):
  TV support, one-by-one-6, 507 flywheel, krater, the shelf of three with its volumes; on the page path and again on the
  worker path (`RAYS_WORKER=1`).
- testRayDraw on the worker path: 37 of 37 (36 in the full run, then the swap spec after its fix); testRayShelfDraw on
  the worker path: 4 passing; testRaysAdapter: 15 passing (two new: the worker's picture is the page path's, 0.000 %
  differs, 192 picks the same, the picture after a lost context the same; a failing worker and a browser without
  `transferControlToOffscreen` draw on the page); testRayPlans 54, testRayRoots 5, testEditorAuto 31, testEditorDev 11.
- SwiftShader gives WebGL 2 in a worker, so the gate reads the worker path.

## Open

- **The shelf** keeps the mesh (61-62 ms), so 23 of 97, not 96. Its frame is no longer the cost; its round trip is.
- **A drag while the faster program compiles** (the first 20 s or so on the vine) measured 34 ms on the worker path,
  against 23-27 ms before this slice (no background compile then): the compile in the browser's GPU process delays the
  frames. Once the faster program is in, 17 ms. Auto does not time those drags, but the owner would feel them.
- **The page still stalls 0.2-0.7 s** at a first picture: the mesh drawing's own program compile (the part's looks,
  arriving after the plan) waits for the GPU process while it translates the worker's program. With the mesh alone,
  19-27 ms. Target was under 50 ms.
