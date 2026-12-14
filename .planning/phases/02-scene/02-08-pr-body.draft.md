Fixes #194

This is the last of the three pull requests of #194 (the owner's decision of 2026-12-10, issuecomment-7600600988: three stacked PRs, merged in order 1, 2, 3). PR 1 (#295, the format) and PR 2 (#301, the engine sending scenes) are already merged into main, so this PR, built on them, is against main directly, and #194 closes when it lands.

## What and why

The editor and the viewer now draw from the glTF scene, with no visible change (SCN-05, D-17, D-19).

- **The editor** draws every shape from the engine's glTF scenes (`Scenes.parts( reply.scene )`, `editor/geometry.ts`): a single output's result and its finer mesh, and each part of a shelf. It no longer splits the mesh per face on the page: the scene arrives split.
- **The shelf's layout** moved into the scene layer (`src/scene/Shelf.ts`): `Shelf.arrange` writes each part's place as the `translation` of its glTF node.
- **The engine sends the scene alone** (`ENGINE_PROTOCOL` 2): the flat mesh fields `pos`, `idx`, `face`, `names` and `normal` are gone from its result, refine and part replies (the owner's decision of 2026-12-11, issuecomment-7618867097: performance first, 507 catches up later).
- **The pottery sample's cost was traced and cut** (the owner's decisions of 2026-12-11 and 2026-12-12 on #194): the engine packs its meshes into reused working buffers, and the edges' distances are measured without allocating (the same bits); the engine keeps the scene of each output an edit leaves unchanged and sends a copy of it, checked by a verifying trace (the result from the graph's cache, the name, face names, looks, mesh settings, and the surfaces bit for bit; Mokhov, Mitchell and Peyton Jones, ICFP 2018), with room for the fingerprint #315 will send; the editor lays its shelf out from each part's box, read once (`Shelf.boxes`); the viewer keeps its materials and writes its scene in plain loops; `Scenes.part` computes into working arrays kept between parts. A pottery shelf edit now takes 3.5 s in the browser against 15.3 s on main, and builds 2 scenes instead of 146.
- **The viewer** draws from a glTF scene its own worker writes (`ViewScene.of`, `ViewScene.read`); `Inspect.brep` draws its edges with `FaceEdges.lines`, as the engine does.
- **The check page** gains the browser's time from an edit to the redrawn picture (`screens.mjs --time`), before and after.
- **The speed tools time both builds alike, and check themselves first.** The owner's decisions: one untimed warm-up of each build's engine, an even run count with each build first in half the runs, the verdict balanced over the two orders, and a self-test before any verdict (the new build timed against itself must read within 3% of 0% in both orders, or the tool refuses) (2026-12-12 on #194); the browser's Thue-Morse run order (2026-12-13, issuecomment-7670186422); and each sample's runs split over 21 pairs of new, short-lived processes, in place of the long-lived process per build of 2026-12-11 (2026-12-13, issuecomment-7671671985). The tool's own choices, found by tracing: an untimed settling edit before each timed edit in Node (another process's edit made macOS take back the waiting process's freed pages), and V8's `--predictable-gc-schedule` in both builds' processes with a 50 ms pause, a recorded departure from the brief's `--single-threaded-gc`, which left one of the two order effects in place (issuecomment-7670186422). docs/check-pages.md, "How speed is measured", gives the method, the four effects found, what was ruled out and the limits.
- **Docs**: docs/scene.md, docs/engine.md, docs/architecture.md and docs/packages.md describe the scene as built: who writes and who reads it, the shelf, the cost, the limits, and KHR_brep (KhronosGroup/glTF#2763) as the way exact data comes in #254.

## Check

Check page: @PAGE_LINK@

On it, the whole check of the phase (D-01):

| Success criterion of phase 2 | Where the page shows it |
|---|---|
| 1. What is shown is one glTF 2.0 scene, its large arrays in buffers (SCN-01, SCN-02) | "Scenes, per document": every fixture's scene, its counts, "Saved and read back" and "Valid glTF" (Khronos validator, 0 errors) |
| 2. One face name per triangle, every corner's exact normal bit for bit (SCN-01, D-05) | "Scenes, per document": the ticks "One face name per triangle", "Bytes the editor gets", "Every corner's exact normal" |
| 3. Extra fields pass through; the scene imports no framework and sits under the engine and the apps (SCN-03, SCN-04, D-09) | "The scene, as a plain glTF file": the vase as .glb, or .gltf plus .bin, drawn by three.js's own glTF loader with no nurbs-ts code; `npm run layers` in the gate below |
| 4. The editor and the viewer draw from the scene with no visible change (SCN-05, D-02, D-19) | "Pictures: before and after": 32 pairs, each "0 pixels differ" |
| Speed: at most 5% added to an edit (D-07), arrays handed over, not cloned (D-08) | "Speed: what the scene costs" (Node) and "Speed in the browser" (the edit typed in the app's own field, to the drawn picture) |

- **Pictures:** 32 of 32 pairs (the editor's 12 samples, the viewer's 20 examples) at 0 pixels, at 1c5e0f5.
- **Speed in Node** (run 15, 1c5e0f5 against 8f7c34a; 42 runs per build over 21 pairs of processes, the pottery shelf over 3; the predictable collection schedule, a 50 ms pause and a settling edit before each timed edit): all 12 samples within 5%, the largest 4.18% (507: rim and spoke) and 3.39% (Box less a cone, rounded); the pottery shelf's edit 1.46 s against 21.2 s. Each sample's self-test (the new build against itself) read within 3% of 0% in both orders, the largest 2.08% (the pottery shelf). Every buffer handed over, not cloned, on both builds.
- **Speed in the browser** (run 17, d0fdf1d against 8f7c34a; 22 edits per build after 2 warm-ups, in the Thue-Morse order): the self-test on Box less a cone read +0.29% and -0.39%. All 32 rows within 5%, the largest 0.50% (Crank and connecting rod), 26 faster than before; the scene's share at most 3.90% (Box less a cone, with run 15's Node scene times). The viewer's Measuring cup reads -31.47% from two orders that disagree (-8.31% and -54.64%): both browsers' workers collect every 2nd edit, out of step; its means read -7.94%, still faster.
- **The gate:** `npm run gate:fast` passes on the committed tree at 0dccc3a, tree b4f353d (layers; lint, 44 warnings of a cap of 50; ratchets; the tools' audit, matching its baseline; build; 1449 untagged tests passing, then 109 @slow tests of the 33 touched spec files passing; 0 failing). gate:full was not run.
- **Fresh review:** @VERDICT@

How to try it: `git pull`, then `npm run editor`, open `editor/dist/index.html`, choose the Art nouveau vase, change a number and press Enter: it redraws as before.

Not checked: a real graphics card (SwiftShader draws the pictures and the browser times); the playground (it keeps its own drawing until #195); gate:full; the Node table and the pictures were taken at 1c5e0f5 (the commits since change only the check-page scripts, their tests and docs/check-pages.md, no file under src/, editor/ or viewer/); the browser's self-test covers its quickest editor sample only; the pottery shelf's seven vessels that fail in the browser (#312) fail the same way before the phase.

## Readings for the owner

Each keeps your recorded decisions; answer with a word to overrule one.

1. **The shelf moved into the scene layer, written as node translations.** Your decisions of 2026-12-03 and 2026-12-09 on #194 have the apps arrange parts from data the engine reports, with the layout in the scene layer. It moved unchanged in arithmetic, and a part's place is written where glTF puts it: the `translation` of its node. Keep it there?
2. **"Exact bounds" read as the drawn mesh's box.** A part's box is its POSITION accessor's min and max, the box of the drawn vertices, which is what the shelf measured before and what glTF requires. A box of the exact surfaces would move the shelf by up to the mesh's chordal tolerance and change pixels (D-19); it can be added later as another field. Keep the drawn box?
3. **The viewer's scenes come from its own worker (reading 2 of the comment of 2026-12-10 on #194, issuecomment-7601860089, https://github.com/smor/nurbs-ts/issues/194#issuecomment-7601860089).** The viewer's examples are code (Inspect views), not documents, so the engine, which evaluates documents, has nothing to emit for them: the viewer reads the same glTF scene format, written by its own worker with `ViewScene.of`, until the drawing adapter (#195). Every document's scene comes from the engine. You can overrule this reading: the alternative is to move the viewer onto the engine now, ahead of #195.
4. **The editor's drawing order kept through `dress`.** The scene lists a part's triangles grouped by material; the editor's `dress` regroups them by style with a stable sort, which gives the index and groups it made from its own split before (checked by test/testEditorScene.cjs and the 0-pixel pictures). Keep it?

## Method

- The scene is glTF 2.0 (Khronos Group, *glTF 2.0 Specification*, 2021), with `EXT_mesh_features` and `EXT_structural_metadata` for face names, as built in PR 1 and PR 2.
- Pictures: headless Google Chrome 159 driven over the DevTools protocol, WebGL on SwiftShader, the 3D view shot once the app has answered and drawn, pixels compared with no tolerance (docs/check-pages.md, "Pictures of the apps").
- Browser time (new, `screens.mjs --time`): per sample one Chrome per build on a fresh profile; 2 warm-up edits per build dropped, then 22 timed, the builds taking turns in the Thue-Morse order (each first in 11; Thue 1912, Allouche and Shallit 1999; the owner's decision of 2026-12-13, issuecomment-7670186422), so that a worker collecting its garbage every 2nd edit falls in both orders; the edit made through the app's own control (the editor's field typed and committed with Enter; the viewer's example menu); timed in the page from the request to the worker to the end of the first drawing after the reply that redraws (WebGL `finish()`), less the page's wait for the animation frame. The verdict is the balanced estimate below; the scene's share is its own time in Node over the browser's time minus it. A self-test on the quickest editor sample comes first.
- Node time: each build in its own process, 21 pairs of new, short-lived processes a sample (the owner's decision of 2026-12-13, issuecomment-7671671985; Kalibera and Jones, "Rigorous Benchmarking in Reasonable Time", ISMM 2013: variation between executions is a level of its own), one untimed warm-up of each engine (the owner's decision of 2026-12-12), V8's `--predictable-gc-schedule` in both, a 50 ms pause and an untimed settling edit before each timed edit (the tool's choices), 42 runs alternating which build runs first. A self-test on each sample comes first (the owner's decision of 2026-12-12).
- The verdict in both: the mean of the median paired difference of the runs where the before build ran first and of those where the after build did, over the before median (the owner's decision of 2026-12-12); both orders are shown on the page. The self-test (the new build against itself) must read within 3% of 0% in both orders, or no verdict is given.
- What each step guards against, the four effects found in this plan (V8's clock-driven collection, an offset between processes, the pages another process takes back, the tool's own garbage), the worker's periodic collection in the browser, what was ruled out, and the known limits are in docs/check-pages.md, "How speed is measured".

## Checklist

- [x] `npm run gate:fast` passes locally (`npm run gate:full` runs every night)
- [x] New behaviour has a test that checks a geometric property numerically (the editor's scene parts byte-equal to its own split before; the viewer's read arrays byte-equal to its worker's before; every shelf part's translation from its bounds)
- [x] Solids this change can produce are checked for manifoldness, with no welding to hide gaps (no geometry changes: the engine's digests of every fixture are unchanged)
- [x] No gate was loosened: strict flags, lint warning cap, coverage thresholds, layer table
- [x] Public API has TSDoc; `docs/` updated if behaviour, limits or layering changed
- [x] No new runtime dependency, or the reason is given above

## Known limits

From docs/scene.md: bounds are the drawn mesh's box, not the exact surfaces'; edges and seams are samples of the exact boundaries within the view mesh's chordal tolerance (on a fixed grid, #303; edges into a pole dropped, #302); one drawn normal per face and vertex, with every corner's exact normal beside it; band and motif looks in extras only; curves, points, planes, sections, exploded steps, measurements, annotations and camera views come later; exact NURBS data comes with #254, following KHR_brep. The engine's working buffers keep the size of the largest mesh packed so far, and the engine keeps the scenes it sent (217 MB for the pottery shelf) until an output leaves the document or the connection goes (docs/engine.md). 507 reads the scene when it resumes (the flat fields are gone). `Scenes.part` keeps its working arrays (`WORK` in src/scene/Scene.ts) for the module's life, up to twice the largest part made so far, in the engine and in the viewer's worker alike.

From docs/check-pages.md, on speed: the Thue-Morse order cancels the case observed in the browser (both browsers' workers collecting every 2nd or 3rd edit, out of step), but it is not a general fix: when only one browser's worker collects every 2nd edit, 6 of one order's 11 runs are slow and that order's median reads it, as with the alternating order, and it splits every 3rd run 7 and 1. The browser's self-test runs on one sample only (the quickest editor sample), so on the others it is each row's two orders, shown under its verdict, that show such a case (the viewer's Measuring cup: -8.31% and -54.64%, means -7.94%). Two fixes are not built and go to the standing speed-check issue after this PR: refusing a row whose two orders disagree by more than 3%, and collecting the worker's garbage before each timed edit. In Node the predictable collection schedule makes allocation cost more than in the browser (the box's edges 2.83 ms against 0.92 ms), so the Node verdict is a little harsh on a build that allocates more.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01TCWuGQjmFWkewCyjFZQr18
