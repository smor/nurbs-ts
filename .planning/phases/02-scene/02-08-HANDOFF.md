# 02-08 handoff (2026-12-12): stopped after the cuts; no row adds more than 1.96%, but 9 rows are over 5% on the scene's share

## Where it stands (read this first)

The owner's decisions of 2026-12-12 on #194: trace and cut the browser cost of pottery, the sphere and two cubes, and
every per-edit or per-part cost that multiplies on large graphs; fix the lingering `screens.mjs`; then re-time all 32
rows (21 edits per build) and re-take the 32 picture pairs; stop if a row is still over 5%.

- Six commits on `claude/194-scene-apps` (below), each with its measured effect. Nothing pushed.
- Run 4 (all 32 rows, 21 timed edits per build, at 8028f0d against 8f7c34a): **no row adds more than 1.96%** to its
  edit; 25 rows are faster, 13 of them by half or more (pottery 14.9 s -> 6.0 s, the sphere 20.5 -> 8.1 ms, two cubes
  10.4 -> 2.2 ms). But **9 rows fail the 5% rule on the scene's share** (`screens.mjs`: the scene's own time in Node
  over the rest of the after edit): the cuts made the rest of each edit faster, so the scene's unchanged time is now a
  larger share. The rule was not loosened.
- One more cut after run 4 (5de483b, the viewer's scene 2 to 4 times faster in Node) brings the 8 viewer rows' shares
  to at most 4.96% against run 4's browser medians, which is a projection, not a run: the viewer rows were not re-timed
  at 5de483b. Pottery's share (8.50%) is the editor's scene (`Scenes.part` for 146 parts an edit) and is not cut.
- Pictures: 32 of 32 pairs at 0 pixels at 8028f0d and again at 5de483b, the final commit (`02-08-screens-8028f0d.json`, `02-08-screens-5de483b.json`).
- Stopped here, as the decision says ("if any row is still over 5% ... stop and report"); the tracing had used 2 h 46 min
  of the 4 h.

**Question for the owner (one line):** with the edits now faster than before, should the scene's share be cut further
(next: keep each unchanged output's scene in the engine, as its normals are kept now), or read against the before
build's edit?

## The cuts (traced 01:23 to 04:10 UTC)

Method: headless Chrome 159 (SwiftShader) driven over the DevTools protocol, `Tracing` with CPU sampling on the page and
the worker and V8's GC events, both builds; per-edit windows marked with `performance.mark` (`02-08-trace/trace.mjs`,
`windows.mjs`, `show.cjs`); a count of the page's WebGL uploads per edit (`bufferData` wrapped, in `trace.mjs`); and
Node timings stage by stage (`stages.mjs`, `viewscene.mjs`, `shelfcost.cjs`).

| Commit | What | Measured |
|---|---|---|
| 1cbf459 | `screens.mjs` exits once its browsers are closed: Chrome's helpers (chrome_crashpad_handler, GoogleUpdater) held its stderr pipe | test in testScreens fails without it (ETIMEDOUT), 22 passing |
| 817017f | the viewer keeps its materials and parses its colours once: show() disposed every material, so three.js compiled the shaders again on every example (getProgramInfoLog 9.4 ms of the sphere's 17 ms page time), and paint() parsed a CSS colour per vertex (setStyle 3.1 ms) | trace, 20 edits: sphere 22.4 -> 8.5 ms, two cubes 11.2 -> 2.6 ms |
| 2baf6f2 | the editor lays its shelf out from each part's box, read once (`Shelf.boxes`), not `Shelf.arrange( Scenes.merge( every drawn part ) )` on every arrival, which grew with the square of the parts | Node, pottery: 135 ms -> 1.1 ms an edit, same layout |
| 8028f0d | the engine keeps each result's corner normals (`PackOptions.keep`) and `Graph` its closedness: a shelf edit repacked all 73 outputs, 72 of them from the cache, projecting every corner again (both builds) | Node, pottery edit: engine stages 20.4 s -> 2.7 s |
| 5de483b | `ViewScene.of` writes fields, indices and picks in one plain loop each (Float32Array.from with a mapping function was 64.5% of its time) | Node: mug 9.08 -> 2.38 ms, appliance base 7.86 -> 2.58, same bytes on all 20 examples |

Tried and dropped: drawing the editor's view once per animation frame (no gain: 4 edits 3.9, 4.7, 2.9, 4.9 s with it,
4.1, 4.2, 3.3, 3.4 s without, at 8028f0d).

Where pottery's browser time went before the cuts (pottery2-before/after traces, 3 edits each): the worker about 13 s
an edit on both builds, mostly `Meshes.analysis` and `Meshes.view` repacking the 72 unchanged outputs; the page mostly
WebGL `bufferData` (SwiftShader), 182 MB of analysis meshes and 26 MB of view meshes uploaded again every edit, on both
builds. The after build's "+0.9 s worker" of run 3 was mostly the page's backlog: the reply time is taken when the
page's listener runs, behind the uploads. The kept normals (8028f0d) cost memory: 36 bytes a triangle per mesh, about
300 MB for pottery's 8.5 million triangles, for as long as the graph's cache keeps the result (docs/engine.md).

Per-part costs still there, not cut (each grows with the outputs of a graph):

- The engine sends every output again on each shelf edit, and the page builds and uploads all of them again
  (pottery: 146 part replies, about 208 MB an edit, 2 to 5 s of `bufferData` on SwiftShader). Skipping an unchanged
  part needs a reply field saying so (a protocol change, the owner's call) or the page comparing bytes.
- `Parts.of` (`Scenes.part`) for each unchanged output: about 0.5 s of each pottery edit in Node (50 ns a triangle,
  spread over `split` and `part`, no single slow line); this is pottery's scene share.
- `Parts.lines` for each output, about 50 ms an edit.

## Run 4: all 32 rows after the cuts, 21 timed edits per build (2026-12-12 03:02 to 03:56 UTC)

At 8028f0d against 8f7c34a, the method of run 3 (`02-08-run4/run4.sh`: each sample in its own process with fresh
Chromes, pottery last and alone with `--timeout 1800`), merged by `02-08-run4/merge-times.mjs`. Data:
`02-08-times.json` (run 3 kept as `02-08-times.run3.json`); logs, the list, the scripts and `runs.log` in `02-08-run4/`.
The scene times are the Node ones of `02-08-speed.json` (editor 9bc9c65, viewer 77186f5), as in run 3.

Machine (`sysctl vm.loadavg vm.swapusage`): start 03:02:28, load 3.14 4.61 3.73, swap 1246.75 MB used of 2048 MB;
after the 31 other rows, 03:37:25, load 7.03 8.71 6.93 (the run's own Chromes), swap 1246.75 MB; after pottery,
03:55:31, load 12.07 12.52 11.19, swap 1246.75 MB. No `screens.mjs` lingered (exit 0 on all 32, no watchdog).

| Sample | Before ms | After ms | Added | Paired diff ms, median (p25/p75) | Scene's share | Worker before → after | Drawing before → after |
|---|---|---|---|---|---|---|---|
| Editor: Art nouveau vase | 1949.9 | 1952.0 | 0.74% | 14.4 (-32.4/31.8) | 0.60% | 1940.2 → 1949.2 | 7.4 → 2.6 |
| Editor: Vine column | 1875.0 | 1882.3 | 0.91% | 17.1 (-31.6/31.0) | 0.68% | 1868.6 → 1879.3 | 7.1 → 2.4 |
| Editor: Fern sprout | 600.7 | 598.2 | 0.57% | 3.4 (-23.0/16.2) | 0.63% | 596.4 → 596.3 | 4.4 → 1.9 |
| Editor: Tulip lamp | 738.9 | 734.6 | -0.91% | -6.7 (-18.2/7.7) | 0.50% | 733.7 → 732.8 | 5.4 → 2.0 |
| Editor: Helix frames: planes facing every way | 196.3 | 195.6 | -0.56% | -1.1 (-2.6/0.6) | 0.51% | 173.9 → 173.9 | 22.2 → 21.6 |
| Editor: Pottery of ancient Italy, by period and form | 14908.9 | 6043.5 | -60.61% | -9036.5 (-9705.5/-8529.6) | 8.50% | 13737.6 → 2778.7 | 1627.2 → 3257.8 |
| Editor: Wall bracket, with options (switches, a component) | 556.7 | 556.0 | -0.36% | -2.0 (-13.8/11.6) | 0.52% | 553.8 → 553.9 | 2.8 → 2.1 |
| Editor: Box less a cone, rounded | 102.5 | 103.4 | 0.49% | 0.5 (-5.5/2.9) | 2.45% | 100.8 → 102.2 | 1.6 → 1.2 |
| Editor: Crank and connecting rod | 390.9 | 395.1 | 0.10% | 0.4 (-9.1/7.9) | 0.63% | 388.1 → 393.4 | 3.2 → 1.8 |
| Editor: 507: flywheel with a pin | 1486.1 | 1517.9 | 1.96% | 29.1 (-51.4/67.5) | 0.35% | 1482.4 → 1515.8 | 3.7 → 2.1 |
| Editor: 507: six windows | 695.0 | 697.4 | 0.71% | 4.9 (-4.1/13.1) | 0.40% | 692.1 → 695.7 | 2.7 → 1.8 |
| Editor: 507: rim and spoke | 163.3 | 161.9 | -0.98% | -1.6 (-7.0/1.1) | 0.91% | 162.0 → 161.0 | 1.3 → 1.0 |
| Viewer: Exact circle | 7.3 | 3.1 | -58.90% | -4.3 (-5.3/-3.2) | 6.83% | 0.5 → 0.7 | 6.8 → 2.5 |
| Viewer: Interpolated trefoil | 7.5 | 3.5 | -52.00% | -3.9 (-4.4/-3.7) | 1.84% | 0.8 → 0.9 | 6.7 → 2.5 |
| Viewer: Fitted superellipse | 7.8 | 3.4 | -56.41% | -4.4 (-4.8/-4.0) | 1.52% | 1.0 → 0.9 | 6.9 → 2.5 |
| Viewer: Handle rail | 7.4 | 3.1 | -56.76% | -4.2 (-4.5/-3.9) | 1.53% | 0.4 → 0.5 | 7.0 → 2.6 |
| Viewer: Sphere | 20.5 | 8.1 | -58.05% | -11.9 (-12.8/-11.4) | 8.29% | 4.3 → 4.6 | 16.0 → 3.3 |
| Viewer: Torus | 21.4 | 8.2 | -61.21% | -13.1 (-13.6/-12.0) | 6.60% | 4.5 → 4.7 | 16.6 → 3.6 |
| Viewer: Saddle | 21.6 | 8.4 | -61.57% | -13.3 (-14.0/-12.8) | 6.69% | 4.2 → 4.5 | 17.3 → 3.7 |
| Viewer: Vessel wall | 87.4 | 21.4 | -79.52% | -69.5 (-79.1/-59.9) | 5.42% | 12.6 → 13.2 | 75.8 → 7.9 |
| Viewer: Sculpted grip | 45.3 | 19.5 | -53.42% | -24.2 (-34.3/-19.9) | 6.78% | 13.2 → 14.3 | 30.9 → 5.0 |
| Viewer: Mug with filleted handle | 224.4 | 139.9 | -36.54% | -82.0 (-89.8/-74.0) | 6.96% | 123.4 → 129.7 | 100.2 → 10.0 |
| Viewer: Boss, circular fillet (G1) | 329.0 | 281.8 | -15.32% | -50.4 (-59.8/-38.1) | 2.29% | 269.3 → 270.7 | 55.7 → 7.0 |
| Viewer: Box, G2 corners | 815.9 | 759.3 | -7.22% | -58.9 (-63.2/-56.0) | 0.52% | 745.2 → 745.7 | 71.6 → 9.5 |
| Viewer: Boss, G2 fillet | 339.9 | 293.1 | -11.53% | -39.2 (-54.9/-28.8) | 2.33% | 285.4 → 288.9 | 53.9 → 7.9 |
| Viewer: Appliance lid | 1169.0 | 1094.2 | -6.24% | -73.0 (-497.8/-57.4) | 0.73% | 1102.2 → 1083.2 | 66.9 → 8.5 |
| Viewer: Measuring cup | 965.4 | 908.8 | -6.28% | -60.6 (-74.4/-50.3) | 1.17% | 877.5 → 887.8 | 86.6 → 12.5 |
| Viewer: Appliance base | 161.8 | 102.1 | -36.22% | -58.6 (-64.5/-52.5) | 7.68% | 86.8 → 92.9 | 74.7 → 8.7 |
| Viewer: Capped pipe | 126.7 | 120.9 | -5.21% | -6.6 (-10.6/-4.5) | 1.65% | 113.0 → 117.9 | 14.0 → 2.9 |
| Viewer: Appliance base mesh | 95.6 | 47.4 | -51.57% | -49.3 (-51.1/-36.5) | 2.59% | 42.0 → 40.7 | 52.5 → 6.3 |
| Viewer: Mesh with holes | 112.3 | 29.5 | -71.95% | -80.8 (-84.9/-77.6) | 4.95% | 15.9 → 16.0 | 94.2 → 13.1 |
| Viewer: Two cubes on one edge | 10.4 | 2.2 | -78.85% | -8.2 (-8.3/-8.1) | 0.40% | 0.2 → 0.3 | 10.2 → 1.9 |

Rows that fail (all on the share, none on the added time): pottery 8.50%, sphere 8.29%, appliance base 7.68%, mug 6.96%,
exact circle 6.83%, sculpted grip 6.78%, saddle 6.69%, torus 6.60%, vessel wall 5.42%. Within 5%: 23 (largest added
1.96%, "507: flywheel with a pin"); mesh with holes has a share of 4.95%.

Pottery's drawing median rose 1627 -> 3258 ms while its worker fell 13738 -> 2779 ms: the uploads that overlapped the
worker's 13 s before now come after its 2.8 s.

### The viewer's scene in Node at 5de483b (projection only)

`speed.mjs --apps viewer` at 5de483b (`02-08-speed-viewer-5de483b.json`, 9 runs after 2), and the share against run 4's
after medians (which include the slower scene, so the real shares would be a little lower):

| Example | Scene ms 77186f5 -> 5de483b | Share |
|---|---|---|
| exact circle | 0.20 -> 0.15 | 4.96% |
| sphere | 0.62 -> 0.25 | 3.23% |
| torus | 0.51 -> 0.27 | 3.42% |
| saddle | 0.53 -> 0.16 | 1.96% |
| vessel wall | 1.10 -> 0.32 | 1.50% |
| sculpted grip | 1.24 -> 0.37 | 1.91% |
| mug with filleted handle | 9.11 -> 2.61 | 1.90% |
| appliance base | 7.28 -> 2.40 | 2.41% |

Every other viewer example is at most 2.05%. A green run needs the viewer rows re-timed at the final commit and the
editor's scene (pottery) cut, then the speed table re-measured in Node at that commit.

## Not done

- No re-time at 5de483b; no docs commit, check page, gate:fast, PR body, SUMMARY, STATE or ROADMAP (the scope after a
  green run). The docs draft still applies (`git apply --check`); its Shelf section should name `Shelf.boxes`.
- Before tree kept: `/private/tmp/claude-502/s/546047625057/scratchpad/02-08/check-before` (8f7c34a, built).


# Run 3: 21 timed edits per build (the owner's decision of 2026-12-12 on #194)

At 78da2fc against 8f7c34a, 2026-12-12 00:05 to 01:14 UTC. Method as runs 1 and 2 (one Chrome 159 per build on a
fresh profile, SwiftShader, 2 warm-up edits per build dropped, builds taking turns, the 5% rule on the median of the
paired differences), with 21 timed edits per build instead of 7. Each sample ran in its own process
(`screens.mjs --only <id>`), so every sample had fresh Chromes; the pottery shelf ran last, alone, with
`--timeout 1800` (the limit was already an option, `--timeout <s>`: no code change). The 32 files were merged by
`02-08-run3/merge-times.mjs`, which refuses parts that disagree on the commits, Chrome, flags, runs, warm-ups or
limit; `build.mjs`'s `timesData` recomputes every row of the merged file and accepts it. Data: `02-08-times.json`;
logs, the list, the scripts and `runs.log` in `02-08-run3/`.

Machine (`sysctl vm.loadavg vm.swapusage`; load is the 1, 5 and 15 min averages):

- start, 00:05:12: load 1.27 2.60 4.26, swap 1350.5 MB used of 3072 MB;
- after the 31 other rows, 00:50:51 (= pottery's start): load 7.66 8.75 6.84 (the run's own Chromes), swap 1342.5 MB;
- after pottery, 01:13:59: load 15.57 16.97 14.95, swap 1254.75 MB used of 2048 MB. Nothing else was busy just after
  (the top processes under 10% of a core each), so the load was the pottery run's own two Chromes (SwiftShader
  draws on every core).

Pottery opened on both builds in 183.5 s (the same as run 1). Its shelf reply says on both builds that 7 vessels
failed (#312).

| Sample | Before ms | After ms | Added | Paired diff ms, median (p25/p75) | Scene's share | Worker before → after | Drawing before → after |
|---|---|---|---|---|---|---|---|
| Editor: Art nouveau vase | 1938.6 | 1953.4 | 1.23% | 23.9 (-23.3/36.7) | 0.60% | 1931.5 → 1950.9 | 7.2 → 2.6 |
| Editor: Vine column | 1872.2 | 1870.1 | 0.45% | 8.4 (-16.3/18.6) | 0.69% | 1865.3 → 1867.5 | 7.0 → 2.4 |
| Editor: Fern sprout | 584.5 | 588.8 | 1.69% | 9.9 (-3.2/23.1) | 0.64% | 580.2 → 586.5 | 4.3 → 1.9 |
| Editor: Tulip lamp | 733.9 | 732.2 | -0.01% | -0.1 (-20.7/11.6) | 0.50% | 728.2 → 730.0 | 5.4 → 2.1 |
| Editor: Helix frames: planes facing every way | 196.0 | 194.9 | -0.26% | -0.5 (-5.0/1.4) | 0.52% | 173.3 → 173.1 | 22.5 → 21.7 |
| Editor: Pottery of ancient Italy, by period and form | 14988.0 | 16790.9 | **11.97%** | 1793.4 (408.1/2401.6) | 2.90% | 13670.5 → 14555.5 | 1541.1 → 1757.5 |
| Editor: Wall bracket, with options (switches, a component) | 557.5 | 554.2 | -0.61% | -3.4 (-7.8/1.0) | 0.52% | 555.1 → 552.1 | 2.7 → 2.1 |
| Editor: Box less a cone, rounded | 102.2 | 103.7 | 0.68% | 0.7 (-5.7/3.0) | 2.44% | 100.5 → 102.4 | 1.6 → 1.3 |
| Editor: Crank and connecting rod | 397.6 | 391.8 | 0.23% | 0.9 (-18.5/11.2) | 0.63% | 394.7 → 390.1 | 3.2 → 1.8 |
| Editor: 507: flywheel with a pin | 1511.1 | 1512.0 | 1.34% | 20.3 (-55.1/62.1) | 0.35% | 1507.0 → 1509.8 | 3.9 → 2.1 |
| Editor: 507: six windows | 697.7 | 693.5 | -0.50% | -3.5 (-14.0/7.7) | 0.40% | 695.0 → 690.8 | 2.7 → 1.8 |
| Editor: 507: rim and spoke | 164.1 | 163.3 | 0.00% | 0.0 (-8.2/2.4) | 0.90% | 162.7 → 162.4 | 1.3 → 1.1 |
| Viewer: Exact circle | 7.5 | 7.5 | 0.00% | 0.0 (-0.5/0.4) | 2.71% | 0.5 → 0.7 | 7.0 → 6.8 |
| Viewer: Interpolated trefoil | 7.6 | 7.0 | 0.00% | 0.0 (-1.0/0.4) | 0.91% | 0.8 → 0.9 | 6.6 → 6.3 |
| Viewer: Fitted superellipse | 7.4 | 7.3 | 2.70% | 0.2 (-0.5/0.8) | 0.70% | 0.9 → 0.9 | 6.5 → 6.1 |
| Viewer: Handle rail | 7.4 | 7.2 | -1.35% | -0.1 (-0.5/0.4) | 0.65% | 0.4 → 0.5 | 7.0 → 6.7 |
| Viewer: Sphere | 21.4 | 23.8 | **9.35%** | 2.0 (1.6/2.9) | 2.67% | 4.3 → 4.8 | 17.0 → 19.0 |
| Viewer: Torus | 21.4 | 22.0 | 3.74% | 0.8 (-1.2/2.4) | 2.36% | 4.4 → 4.7 | 16.6 → 17.0 |
| Viewer: Saddle | 21.7 | 20.9 | -1.84% | -0.4 (-1.5/0.2) | 2.59% | 4.3 → 4.6 | 17.5 → 16.3 |
| Viewer: Vessel wall | 77.8 | 78.5 | 1.41% | 1.1 (-7.4/12.9) | 1.42% | 13.6 → 13.4 | 63.3 → 63.7 |
| Viewer: Sculpted grip | 68.4 | 63.8 | -7.89% | -5.4 (-18.7/12.3) | 1.98% | 15.5 → 15.9 | 50.7 → 47.2 |
| Viewer: Mug with filleted handle | 220.8 | 227.7 | 4.12% | 9.1 (-2.5/17.3) | 4.17% | 122.3 → 129.4 | 98.8 → 98.5 |
| Viewer: Boss, circular fillet (G1) | 343.1 | 345.0 | -0.03% | -0.1 (-16.7/13.8) | 1.87% | 274.9 → 278.1 | 67.2 → 66.5 |
| Viewer: Box, G2 corners | 848.1 | 846.4 | -0.17% | -1.4 (-5.1/6.6) | 0.46% | 775.9 → 775.5 | 73.8 → 71.5 |
| Viewer: Boss, G2 fillet | 353.7 | 354.4 | 2.18% | 7.7 (-12.0/13.6) | 1.92% | 290.6 → 291.8 | 59.9 → 62.2 |
| Viewer: Appliance lid | 1188.6 | 1164.4 | -3.01% | -35.8 (-526.3/-6.5) | 0.69% | 1117.0 → 1095.6 | 69.6 → 66.4 |
| Viewer: Measuring cup | 979.4 | 992.1 | 1.75% | 17.1 (4.1/30.5) | 1.07% | 882.8 → 889.0 | 86.8 → 91.9 |
| Viewer: Appliance base | 162.2 | 166.7 | 3.95% | 6.4 (-5.2/9.8) | 4.57% | 88.4 → 93.5 | 73.1 → 72.5 |
| Viewer: Capped pipe | 128.9 | 131.6 | 0.39% | 0.5 (-4.6/8.5) | 1.52% | 114.8 → 117.0 | 13.9 → 14.1 |
| Viewer: Appliance base mesh | 98.0 | 101.7 | 1.02% | 1.0 (-5.0/13.0) | 1.19% | 40.2 → 40.2 | 57.6 → 59.3 |
| Viewer: Mesh with holes | 97.8 | 104.0 | 2.15% | 2.1 (-16.7/14.0) | 1.36% | 15.4 → 15.7 | 82.1 → 87.2 |
| Viewer: Two cubes on one edge | 9.7 | 10.4 | **7.22%** | 0.7 (-0.2/0.8) | 0.08% | 0.2 → 0.3 | 9.5 → 10.0 |

Over 5%: 3. (a) before 20 ms or more: Editor: Pottery of ancient Italy, by period and form 11.97%; Viewer: Sphere 9.35%. (b) under 20 ms: Viewer: Two cubes on one edge 7.22%.
Within 5%: 29 (the largest 4.12%); scene's share at most 4.57%; refused 0; runs 21.

Run 3 compared with runs 1 and 2 (added): pottery 15.88%, refused, 11.97%; sphere -0.90%, 0.90%, 9.35%; two cubes
on one edge -0.93%, 5.50%, 7.22%. No row is over 5% in all three runs: fitted superellipse (8.77%, 8.00%) and
appliance base (9.10%, 5.15%) are within 5% in run 3 (2.70%, 3.95%). The sphere's drawing median moved 17.0 → 19.0 ms
with its worker 4.3 → 4.8 ms; the paired difference's p25 is 1.6 ms, so after was slower on most pairs in this run.

Not traced, as asked. Found while running, not fixed (no code change in scope): a `screens.mjs` process lingers
after `run()` has returned and printed its result (vine column: about 7.5 min, until about 600 s after it opened),
on a pending handle. `02-08-run3/watchdog.sh` stopped such processes once the result was printed and no Chrome was
left (exit 143 in `runs.log`; 17 of 32); the data had been written before.

# Run 2 (2026-12-11, night): the quiet re-run, 7 viewer rows over 5% and pottery did not open

Same command and method as run 1, at 78da2fc against 8f7c34a, 2026-12-11 23:29 to 23:54 UTC. At the start: load
2.38 (1, 5, 15 min: 2.38 4.30 6.62), swap 1406.5 MB used of 3072 MB. At the end: load 6.81 (the run's own two
Chromes), swap 1350.5 MB. Data: `02-08-times.run2.json` and `02-08-times.run2.log`; run 1 is kept as
`02-08-times.run1.json`.

Result: 24 rows within 5% (the largest 4.32%, "507: flywheel with a pin"), 7 viewer rows over 5%, and the pottery
shelf refused: "did not finish within 600 s" while opening (run 1 opened it in 183.5 s). The scene's share is within
5% on every timed row (the largest 4.71%, appliance base).

| Sample | Before ms | After ms | Paired diff (median, p25/p75) | Added | Scene's share | Worker before → after | Drawing before → after | Run 1 added |
|---|---|---|---|---|---|---|---|---|
| Viewer: exact circle | 5.8 | 6.0 | 0.3 (0.1/0.9) | **5.17%** | 3.41% | 0.5 → 0.6 | 5.2 → 5.2 | 2.78% |
| Viewer: fitted superellipse | 7.5 | 8.1 | 0.6 (0.5/0.7) | **8.00%** | 0.63% | 0.9 → 1.2 | 6.7 → 6.9 | 8.77% |
| Viewer: handle rail | 7.2 | 7.8 | 0.4 (-0.2/0.7) | **5.56%** | 0.60% | 0.4 → 0.7 | 6.8 → 7.0 | 2.67% |
| Viewer: vessel wall | 80.1 | 81.0 | 6.4 (-1.8/9.3) | **7.99%** | 1.38% | 14.1 → 15.7 | 66.2 → 63.8 | -7.43% |
| Viewer: appliance base | 157.2 | 161.8 | 8.1 (-1.0/14.7) | **5.15%** | 4.71% | 90.3 → 94.2 | 68.3 → 71.2 | 9.10% |
| Viewer: appliance base mesh | 93.1 | 99.0 | 6.6 (-0.5/15.0) | **7.09%** | 1.22% | 41.3 → 42.6 | 53.0 → 53.2 | -1.25% |
| Viewer: two cubes on one edge | 10.9 | 11.5 | 0.6 (0.3/0.9) | **5.50%** | 0.08% | 0.2 → 0.2 | 10.7 → 11.3 | -0.93% |

Medians in ms; "worker" is the time until the reply, "drawing" the page's time from the reply to the drawn picture.
Only two rows are over 5% in both runs: fitted superellipse (a 0.6 ms edit) and appliance base. Of the run-1 rows
over 5%, mug with filleted handle and interpolated trefoil are within 5% now (0.62%, 1.27%). Not traced (the owner:
don't trace yet). Pottery was not tried again alone.

# Run 1 (2026-12-11, night): stopped on the browser times, the pottery edit adds 15.88% (limit 5%)

Code: `/Users/mor/dev/nurbs-ts/.claude/worktrees/194-scene-apps`, branch `claude/194-scene-apps`, at `78da2fc`, clean
tree. Nothing pushed. Plan ledger: started at 204192d (2 commits since: 77186f5, 78da2fc).

## Stop

Stop condition 1 of the run ("a sample over 5%") was met by the new browser timing (Task 1's `screens.mjs --time`).
Run: `node scripts/check-page/screens.mjs --app editor,viewer --root . --before <8f7c34a worktree> --time 7
--scene-times speed.json --out times`, at 78da2fc against 8f7c34a, 2026-12-11 22:55 to 23:20 UTC. Each sample opened
in one Chrome 159 per build (fresh profiles, SwiftShader), 2 warm-up edits per build dropped, then 7 timed, the builds
taking turns, the idle build's window minimized. Time = request posted to the worker until the first WebGL draw after
the redraw reply has finished, less the page's wait for its animation frame. Data: `02-08-times.run1.json` (32 rows).

Over 5% added (median paired difference over the before median):

| Sample | Before ms | After ms | Added | Scene's share | Reply before → after | Page before → after |
|---|---|---|---|---|---|---|
| Editor: pottery of ancient Italy | 14 644.7 | 17 043.1 | **15.88%** | 2.86% | 13 853.7 → 15 276.3 | 1 470.0 → 1 863.5 |
| Viewer: appliance base | 159.4 | 171.1 | **9.10%** | 4.44% | 88.9 → 97.4 | 72.0 → 76.4 |
| Viewer: fitted superellipse | 5.7 | 6.2 | **8.77%** | 0.83% | 0.8 → 1.1 | 4.8 → 5.2 |
| Viewer: mug with filleted handle | 217.6 | 231.8 | **5.93%** | 4.09% | 122.4 → 131.9 | 95.5 → 98.9 |
| Viewer: interpolated trefoil | 7.1 | 7.5 | **5.63%** | 0.85% | 0.9 → 0.9 | 6.2 → 6.5 |

The other 27 rows are within 5% (the largest 4.14%, viewer "Boss, circular fillet (G1)"); the 11 other editor samples
are between -3.26% and +3.31%. The scene's own share is within 5% on all 32 rows (the largest 4.44%, appliance base).

What the numbers say, without tracing:

- Pottery: Node (02-07, 9bc9c65, one process per build) measured this edit 4.97% *faster*; in the browser both the
  worker's reply (+1.4 s) and the page's drawing (+0.4 s) are slower after. The before build's page time is bimodal
  (70 to 84 ms on three runs, about 1.5 s on four), the after build's never under 1.6 s. The shelf reply says 7 vessels
  failed on both builds ("Maximum call stack size exceeded", #312), the same on both.
- The machine was not quiet: 16.2 GB of swap in use the whole run (of 17.4 GB), load 3.2 at the start and 9.2 at the
  end, Microsoft Defender at up to 85% of a core, the owner's own Chrome open. Pottery's two renderers reached 2.0 and
  1.2 GB. A rerun on a quiet machine may move these numbers; this run was not repeated.
- The two sub-10 ms viewer rows differ by 0.4 and 0.5 ms; the viewer's worker now writes the scene with `ViewScene.of`
  and hands it over, which is its share (0.1 ms there, 7 to 9 ms on the mug and the appliance base).

## Done

- **Task 1** `77186f5`: `screens.mjs --time` (the browser time of an edit, before and after, with the scene's share),
  `speed.mjs --apps viewer` (the viewer worker's own scene time in Node), the check page's band "Speed in the browser",
  docs/check-pages.md, testScreens 6 new tests (21 passing).
- `78da2fc` (Rule 1 fix found by the first run): the watcher took the pottery shelf's reply (`ok: false` because 7
  vessels fail, #312) for a run with no picture and refused the sample; a shelf whose some outputs failed is drawn with
  the others, so it is now timed and its failure noted. Both browsers are closed when one fails to open. testScreens 21
  passing.
- **Pictures**: 32 pairs (editor 12, viewer 20) at 77186f5 against 8f7c34a: **32 of 32 at 0 pixels**
  (`02-08-screens.json`; the code from 77186f5 to 78da2fc changes only the check-page scripts, docs and a test).
- **Viewer scene times** in Node at 77186f5 joined with the 02-07 editor rows (9bc9c65): `02-08-speed.json`.

## Not done (the stop)

- Task 2's docs: drafted, not committed. `02-08-docs-draft.patch` applies to the code worktree (scene.md, engine.md,
  architecture.md, packages.md); scene.md's "What it costs" has an `@BROWSER@` placeholder for the browser numbers.
- Task 3: no gate:fast, no check page, no coverage run. Drafts: `02-08-pr-body.draft.md` and `02-08-texts.draft.json`
  (their placeholders `@...@` wait for the browser numbers, the gate, the page link and the verdict; both say the browser
  rows are within 5%, which this run did not show).
- No SUMMARY, STATE or ROADMAP update.
- Before tree kept for a rerun: `/private/tmp/claude-502/s/546047625057/scratchpad/02-08/check-before` (a detached
  worktree at 8f7c34a, built, apps built); remove it with `git worktree remove --force` when done.
