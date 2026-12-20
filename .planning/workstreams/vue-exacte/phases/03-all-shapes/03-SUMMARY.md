# Phase 3 (slice 3 of #650): every shape of the spike: summary

Built on 2026-12-20, in two stacked branches, tip 0adefa4f; the table below is from that tip. Pipes are not built (see "Not built").

| Plan | Branch | Commits | What |
|---|---|---|---|
| 03-01 | `claude/650-all-shapes` (on `claude/650-rays-adapter`) | eab85018, 6fcc505f (merge of slice 2's first CodeRabbit fixes), f3274832, 2cf47b7b, d297a35c (merge of slice 2's second pass, 250725aa) | Extrusions of sketched and catalogue profiles, polyhedra, `Catalog.describe`; the extrusion taken from its point nearest its middle; a crossing one operand finds twice on a face kept once (`RayPlans.crossings`) |
| 03-02 | `claude/650-revolutions` (on 03-01) | c9dc00cd, e8e51c73 (merge), 3e931ac0, then the merge of d297a35c | Revolutions: `profile/revolve`, the `lathe` and `revolve` features, the catalogue's revolutions; `testRaysCoverage.cjs`; the crossing's parameter from the better-conditioned equation |

## Coverage

The Samples menu lists 15 JSON documents with 97 parts (outputs), plus the built-in "Box less a cone, rounded" (a round,
which waits for the exact part by decision). The rays draw **92 of the 97** within 1,024 uniform vectors (Metal's
fragment shader limit on the M5; `testRaysCoverage.cjs`, the pottery's 73 tagged `@slow`). The 5 not drawn are the pipes:

- `art-nouveau-vase` vase: the pipe "handle";
- `vine-column` column: the pipe "v1";
- `fern-sprout` sprout: the pipe "frond";
- `tulip-lamp` lamp: the pipe "stem";
- `helix-frames` tube: the pipe "tube".

The wider corpus (`testRaysCoverage.cjs`, @slow): every `*.graph.json` under `editor/samples` and `test/fixtures`, 71
documents with 366 outputs. The rays draw **304 of the 366**: 81 of the 86 under `editor/samples` (11 documents) and 223
of the 280 under `test/fixtures` (60 documents). The 62 not drawn:

- 45 pipes: the 5 menu parts above; their copies and variants in the fixtures (the art nouveau vase at 412, the vase's
  26 `before`/`after` slider fixtures `vase-*` other than `vase-h-0`); and the curve fixtures' tubes (`curve-inline`,
  `curve-kinds-inline`, `curve-kinds` tube, line_tube, poly_tube, cubic_tube, `curve-shared`, `geometry`);
- 10 sweeps: `sweep-end-cone-drum` drum; the curve fixtures' grooves, rings, nurbs_ring and levers;
- 3 not read without their components: `crank-pair` flywheel-1, flywheel-2, rod-2 (components resolved elsewhere);
- 2 not read: `vase-h-0` before and after ("a revolve's heights must increase", a fixture kept for that refusal);
- 1 round: `cone-cut` (it waits for the exact part, by decision);
- 1 refused union: `refused union` (a fixture kept for that refusal).

**Reconciling with the issue's "176 of 178".** Neither count is 178: the menu has 97 parts, `editor/samples` 86 outputs,
the whole corpus 366. The spike's 178 is given at the tag (`docs/research/exact-view.md`, "176 of the 178 sample
outputs") with no record of what it counted. The phase's measure is therefore the two counts above, written as tests:
92 of 97 on the menu and 304 of 366 on the corpus. The pipes (03-03) are 5 of the menu's 5 misses and 45 of the
corpus's 62: with them, 97 of 97 and 349 of 366. The krater, the amphora and every other pot are drawn.

## Tests on real output

- Membership against the exact faces, 4,000 points each, 0 wrong: plate, heart prism, U section, rounded polygon
  prism, star pyramid, icosahedron, frustum, torus, spherical sector, egg, conical tube, a revolve through four circles,
  the pottery's jug (`test/support/exactSolid.cjs` now starts its closest-point search from each border of a face too,
  with Newton's step along an edge: a revolve's top rim was misread from the cap's side alone).
- First point within 0.05 mm of the built part's export mesh at 0.002 mm, named as the built part names it: every
  catalogue entry with a description (500 rays each), the plate, the TV support's façade, support and attachment, the six
  windows, a revolve, the pottery's jug, amphora and krater (2,000 rays each; at most 3 rays of 1,549 further apart, the
  bound is 1 in 200).
- Volume within 0.2 %: plate -0.012 %, façade -0.026 %, windows +0.006 %, U section 0 %, star pyramid -0.008 %, snub
  cube -0.003 %, egg +0.020 %, jug -0.020 %, against the export mesh's volume at 0.002 mm; the torus against its closed
  form (below).
- `testRayDraw.cjs` on SwiftShader: the shader's float32 depth within 0.0003 mm of the twin; ray and mesh pictures
  differ on at most 0.906 % of a part's pixels (the amphora), all at edges; the torus 0.129 %, the egg 0.168 %. It found
  rows of pinholes where a ray runs along a parallel (the circle's square root lost float32's digits); fixed in
  3e931ac0, and on Metal the shader now misses no pixel the twin hits on the torus, the egg and the krater.
- **The krater, held by a waiver** (03-02, after the review): it differs from its mesh on 1.10 % of its pixels, past
  #650's 1 %. The reviewer measured why: 592 of the 607 differing pixels are "deeper", 536 of them by 0.1 to 0.3 mm,
  where the depth changes by 8.3 mm a pixel (median), and 95 % of the ray depths lie within the mesh's 3 x 3 depth range:
  the comparison counts slope sampling, not the rays. It is back in `testRayDraw.cjs`, with its shader-vs-twin checks,
  held to 1.12 % by a written waiver that gives these numbers. 03-02b (`claude/650-slope-aware-pixels`) makes the
  comparison slope-aware and removes the waiver: a pixel's own depth gap decides (0.1 mm), except where the mesh's depth
  is steep (more than 1 mm a pixel), where the rays' depth must lie more than 0.1 mm outside the mesh's 3 x 3 depth
  range. The krater 1.104 % -> 0.093 %, the amphora 0.906 % -> 0.126 %, every part under 0.2 %. A leaf moved 0.1, 0.15
  and 0.3 mm along a flat face's normal is flagged on 69.4, 69.7 and 71.0 % of the sketched plate's pixels (the
  re-review found the range used everywhere let 0.15 mm hide: 2 pixels flagged).
- **Rays within 1e-4 of level** (03-02, after the review): the torus, the egg and the jug, 8,640 rays each (dz in 0,
  +-1e-9, +-1e-7, +-1e-5, +-1e-4; 40 heights and the end parallels and 1e-6, 1e-4, 1e-2 of the span inside them; 5
  directions; 4 offsets). The test found false crossings that the review's probe had missed, now fixed in
  `CanonicalRevolution` (TypeScript and GLSL): crossings at a ray's nearest point when it never reaches the point's
  radius; the circle's other half taken before the next root's own crossing (now taken after the segment's roots); a
  touch between two roots, and a touch's second half off by the ray's rise. Every crossing now flips the membership along
  the ray, or lies within 1e-7 of the size of the surface (near a top or bottom parallel, where t is ill-conditioned), or
  is a graze within `RAY_RIM` (torus 23,047 + 374 + 220 of 23,641; egg 11,153 + 107 + 30 of 11,290; jug 20,710 + 0 + 20
  of 20,730), and every first point is within 0.05 mm of the reference (torus: its implicit equation, largest 0.00011 mm;
  egg and jug: the export mesh).
- Volume: the torus is now held to its closed form 2 pi^2 R r^2 = 14212.23 mm3 (+0.0064 % along the axis, +0.0011 %
  across); the export mesh at 0.002 mm is 0.039 % short of it and the report's view mesh 0.32 % (a data point on #612).
- The face that names a point: the earliest leaf among the group's crossings whose normal does not vanish (100 % of
  names agree with the built part on the TV support), not slice 2's second pass's first normal against the ray; its
  cone-apex fallback is kept (d297a35c).

## Speed, by hand on Metal (Apple M5, ANGLE Metal, Chrome Headless Shell), 640 x 480

A scratch script times each part: the first program on the canvas after its plan, then 40 frames, each a camera move
and a pick read (which waits for the GPU; so it is a picture and a pick pass). Not in the repository.

| Part | Leaves | vec4 | Crossings kept | First program (ms) | Frame median (ms) | Frame 90th (ms) |
|---|---|---|---|---|---|---|
| sketched plate | 1 | 43 | 29 | 2681 | 8.3 | 11.8 |
| TV support façade | 9 | 394 | 128 | 1692 | 58.3 | 79.8 |
| TV support assembly | 16 | 773 | 128 | 2357 | 72.1 | 88.2 |
| six windows | 13 | 130 | 94 | 3009 | 30.2 | 34.9 |
| wall bracket | 6 | 28 | 16 | 1233 | 0.6 | 2.1 |
| crank | 3 | 12 | 12 | 795 | 1.0 | 1.3 |
| pottery EIA2 krater | 1 | 366 | 128 | 192 (program shared) | 49.7 (127.2 before the segment cull) | 59.3 |
| pottery EIA2 necked jar | 1 | 476 | 128 | 2007 | 37.1 (141.4 before) | 42.2 |
| pottery EBA amphora | 1 | 366 | 128 | 41 (program shared) | 36.9 (118.3 before) | 37.1 |
| pottery AP krater | 1 | 463 | 128 | 1992 | 51.7 (162.5 before) | 60.2 |
| catalogue torus | 1 | 21 | 24 | 21 (program shared) | 6.6 | 7.5 |
| catalogue egg | 1 | 13 | 12 | 21 (program shared) | 4.1 | 5.0 |
| catalogue star prism | 1 | 47 | 32 | 2564 | 11.3 | 13.2 |
| catalogue snub cube | 1 | 156 | 2 | 378 | 1.8 | 3.3 |

The slider-to-picture bar (#371) does not move: a drag keeps the GPU preview, which refuses the new meshless leaves with
the words it had before (D-03), as it refused lathes, revolves and catalogue primitives. The rays follow exact results
only. Frames of 30 to 70 ms on the pots and the TV support are slow for orbiting; the next levers are a tighter bound on
a revolution's crossings than 6 per segment (every pot keeps 128) and a bounding volume per leaf (slice 6).

Seen, not caused by this phase: `Graph.previewTree` of a pot on a fresh graph takes 4.5 to 5 s (the 291-node document is
evaluated; 03-01's tree, which refused the lathe, took as long). The editor's Rays view pays it once on the main thread
for the pottery.

## Not built

- Pipes and tubes along a curve (the spike drew them by sphere tracing a distance, `previewTubeAt`, with a list of
  segments and warm starts): five menu parts. A plan of its own.
- A part turn (a lathe of less than 360 degrees), a twisted or tapered extrusion, a curve above degree 3, the catalogue's
  ellipsoid, lofted vase and bent pipe: the mesh stays.

## Gates

See the commits' `Tested-Affected` trailers: gate:fast on each committed tree, the only failure main's #652
(`testViewLeavesResult` 33 vs 32).
