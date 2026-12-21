# Phase 4 (slice 4 of #650): instant drag: summary

Built on 2026-12-20 and 2026-12-21, on slice 3's final tip (`claude/650-pipes`, aa5a5f43, PR #676), in three branches
stacked in this order (restacked after the review, B2):

| Branch | Commits | What |
|---|---|---|
| `claude/650-sketch-diagnosis` (on aa5a5f43) | 4433e2c1, 1088f8e6 | `@nurbs-ts/sketch`: `SolveSketchOptions.diagnosis`, an earlier diagnosis reused while only values move (additive); a diagnosis of another drawing refused; `testGoldenSolves.cjs`, the 180 sample and fixture sketches' results recorded at 683bec46 against the default path now |
| `claude/650-sketch-chance-checks` (on the sketch branch) | 7118ee70 | The chance checks read each point once (the same floats compared in the same order; the golden test holds it). Not additive: the owner is asked whether it may land; instant-drag lifts off it without a conflict if not |
| `claude/650-instant-drag` (on the chance checks) | the plan, then 04-01/02, 04-03, 04-04, the review's B1 | The preview engine and the drag drawn by rays; the volume by rays and the drag at ratio 1; the march's levers, the 32 crossings and their windows, the previews' programs kept, the latency tool |

## What the owner sees

- Under View, Rays: a slider dragged on any part the rays draw is drawn by rays at each value, from a preview tree a
  second worker of the engine answers (the page's thread solves no sketch: XV-15 counts 0 solves there, 27 in the
  workers). An older reply is never drawn over a newer one; the drag's last part stays until the exact result's plan.
- The readout gives the volume by rays: "By rays: 102.76 cm³, +0.13 % from the exact volume." after a build, and an
  approximate figure while dragging (a 160 grid while dragging, 480 after).
- The number field's thumb follows the drag (the spike's patch).

## Latency (XV-16), measured by hand on a laptop GPU, not a gate

`tools/exact-view/latency.cjs` drives the real editor at 1280 x 800, device scale 2, on a recent laptop GPU, View menu on
Rays; from a slider's input to the new picture by rays; median of 46 steps (forth and back, the first step left out),
two passes, the spike's tag (`pages/spike`) and this branch alternated in the same session, 2026-12-21.

| Part | Drag | Spike | Branch, pass 1 / 2 | Bar |
|---|---|---|---|---|
| Vine column | turns 1.5 to 2.5 | 26.6 / 18.3 | 25.7 / 26.9 | about 35 |
| EIA2 krater (the pottery's section, H 170 to 190) | H | 32.5 / 32.7 | 35.7 / 35.8 | about 45 |
| Helix tube | H 70 to 90 | 18.5 / 17.9 | 40.4 / 41.1 | 35 to 45 |
| Fern sprout | a 40 to 50 | 32.6 / 32.3 | 29.0 / 28.9 | 35 to 45 |

All four are within the bar. The way there (same tool, same session conditions):

| Step | Vine | Krater | Helix | Fern |
|---|---|---|---|---|
| Slice 3's march, the drag by rays (04-01..03) | 31.8 / 33.2 | 91.9 | 77.2 | 37.9 |
| + the chance checks read once (krater tree 36 to 18 ms) | 28.0 / 28.8 | 35.7 / 35.1 | 72.8 / 76.9 | 30.3 / 29.9 |
| + the previews' programs kept, 32 crossings | 25.7 / 26.9 | 35.7 / 35.8 | 40.4 / 41.1 | 29.0 / 28.9 |

- The krater was over: its preview tree cost 36 to 48 ms a value with the diagnosis reused; a third of it was the
  sketch's chance checks reading every point's position for each pair and each triple. Read once, 17 to 19 ms.
- The helix was over: its picture took 30 ms of the GPU's time a value (a single tube leaf kept 128 crossings, the
  arrays and their sort run per pixel), now 14 ms, as the spike's; and each build compiled the previews' programs again
  (freed before the new previews were drawn).
- The helix is still the slowest (about 40 ms against the spike's 18): the rest is the preview engine's round trip and
  the volume measured at each value. Its mean (65 ms) carries the first rounds' 180 to 220 ms steps (the first values
  of the drag), which the median leaves out. Next lever if the owner wants it lower: measure the volume only once the
  drag rests (it is a readout, not the picture), or let the drag's tree skip its warnings.

### Measured again after the windows (the review's B1), 2026-12-21

The same tool and session conditions, on the tip with the windows and the tube's clamps; spike / branch, two passes:

| Part | Spike | Branch | Bar |
|---|---|---|---|
| Vine column | 17.5 / 18.2 | 26.0 / 26.9 | about 35 |
| EIA2 krater | 31.9 / 32.9 | 34.3 / 35.5 | about 45 |
| Helix tube (the sample) | 17.1 / 17.5 | 40.8 / 40.9 | 35 to 45 |
| Fern sprout | 31.8 / 30.3 | 28.8 / 28.7 | 35 to 45 |
| Worst case: a helix of 8 turns seen along its axis (R 23 to 27) | 53.2 / 51.1 | 56.9 / 55.7 | over |
| A helix of 15 turns seen along its axis (its rays fill the list: 32 crossings) | 89.3 / 88.5 | 80.0 / 80.1 | over |

The windows changed none of the four parts' latencies. The many-turn helices are over the bar on both the spike and the
branch (slice 7's Auto keeps the mesh for parts over the bar). On them the volume by rays agrees with pi r^2 L (8 turns:
15.80 cm³ against 15,803 mm³) while the built pipe reports 13.03 cm³ (the readout says +21 %); the 15-turn rail, sampled
4 times a turn, reads 29.35 against 13.74. Not investigated in this slice.

## Tests run on these trees (single specs, one at a time)

- `packages/sketch/test/*.cjs`: 70 passing (with 70566e78). A one-off comparison of `solveSketch`'s whole result, as
  JSON, before and after each sketch commit on every sketch document under `editor/samples` and `test/fixtures`: 180 of
  180 identical, both times (the script is not in the repository).
- `testRayShapes`, `testRaysCoverage`, `testRayPlans`: 184 passing with every number the same as slice 3's for the seven
  pipes; at 32 crossings, every first point, membership and volume the same, and the coverage unchanged (still every
  part of the menu and the same outputs of the wider corpus).
- `testRayDraw`: 29 passing (bent pipe 29 and helix 43 differing pixels, as before; the shader within 0.00004 mm of the
  twin).
- `testDrawThree -g "same previews again"`: 1 passing; it fails on the code before the fix.
- On the final tree: `testEditorRays` 9, `testRaysAdapter` 8, `testEnginePreview` 4, `testPreviewTree` 23 and
  `testEditorGpuPreview` 2 passing (XV-15 with the thumb and the field following the drag), 0 failing.
- The gate (`npm run gate:fast`) ran on the sketch branch's first commit (2074 untagged and 525 @slow passing); not yet on
  either tip.

## After the review (B1, B2 and the notes), on the restacked tip

Run one at a time on the tip of `claude/650-instant-drag`: the sketch package 72, `testRayPlans` 31, `testRayShapes`
152, `testRaysCoverage` 3 (the coverage unchanged), `testEditorRays` 9, `testRaysAdapter` 8, `testEnginePreview` 4,
`testPreviewTree` 23, `testDrawThree -g previews` 2, `testEditorGpuPreview` 2, `testRayDraw` 31 passing, 0 failing. On
`claude/650-sketch-diagnosis` alone: the sketch package 72 passing, the golden test 180 of 180. The 40 plates' volume
on the GPU is 32000.0 mm³ against 32000; the slot row shows no background at the 69 sampled pixels past a full list.

## Still open

- The gate on both tips (waits its turn behind slice 3's PRs and #672).
- The rebase on slice 3's amended `claude/650-pipes` once it is final.
- A fresh review, the check pages and the PRs (not opened: the brief asks for a report first).
