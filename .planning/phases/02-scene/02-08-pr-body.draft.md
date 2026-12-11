Fixes #194

This is the last of the three pull requests of #194 (the owner's decision of 2026-12-10, issuecomment-7600600988: three stacked PRs, merged in order 1, 2, 3). PR 1 (#295, the format) and PR 2 (#301, the engine sending scenes) are already merged into main, so this PR, built on them, is against main directly, and #194 closes when it lands.

## What and why

The editor and the viewer now draw from the glTF scene, with no visible change (SCN-05, D-17, D-19).

- **The editor** draws every shape from the engine's glTF scenes (`Scenes.parts( reply.scene )`, `editor/geometry.ts`): a single output's result and its finer mesh, and each part of a shelf. It no longer splits the mesh per face on the page: the scene arrives split.
- **The shelf's layout** moved into the scene layer (`src/scene/Shelf.ts`): `Shelf.arrange` writes each part's place as the `translation` of its glTF node.
- **The engine sends the scene alone** (`ENGINE_PROTOCOL` 2): the flat mesh fields `pos`, `idx`, `face`, `names` and `normal` are gone from its result, refine and part replies (the owner's decision of 2026-12-11, issuecomment-7618867097: performance first, 507 catches up later).
- **The pottery sample's cost was traced and cut** (the owner's decision of 2026-12-11, issuecomment-7632068129): the engine packs its meshes into reused working buffers (fresh arrays set off V8's full collections), and the edges' distances are measured without allocating (the same bits). The pottery edit is now 4.97% faster than before the phase (issuecomment-7635939960).
- **The viewer** draws from a glTF scene its own worker writes (`ViewScene.of`, `ViewScene.read`); `Inspect.brep` draws its edges with `FaceEdges.lines`, as the engine does.
- **The check page** gains the browser's time from an edit to the redrawn picture (`screens.mjs --time`), before and after.
- **Docs**: docs/scene.md, docs/engine.md, docs/architecture.md and docs/packages.md describe the scene as built: who writes and who reads it, the shelf, the cost, the limits, and KHR_brep (KhronosGroup/glTF#2763) as the way exact data comes in #254.

## Check

Check page: @PAGE_LINK@

On it, the whole check of the phase (D-01):

| Success criterion of phase 2 | Where the page shows it |
|---|---|
| 1. What is shown is one glTF 2.0 scene, its large arrays in buffers (SCN-01, SCN-02) | "Scenes, per document": every fixture's scene, its counts, "Saved and read back" and "Valid glTF" (Khronos validator, 0 errors) |
| 2. One face name per triangle, every corner's exact normal bit for bit (SCN-01, D-05) | "Scenes, per document": the ticks "One face name per triangle", "Bytes the editor gets", "Every corner's exact normal" |
| 3. Extra fields pass through; the scene imports no framework and sits under the engine and the apps (SCN-03, SCN-04, D-09) | "The scene, as a plain glTF file": the vase as .glb, or .gltf plus .bin, drawn by three.js's own glTF loader with no nurbs-ts code; `npm run layers` in the gate below |
| 4. The editor and the viewer draw from the scene with no visible change (SCN-05, D-02, D-19) | "Pictures: before and after": @PAIRS@ pairs, each "0 pixels differ" |
| Speed: at most 5% added to an edit (D-07), arrays handed over, not cloned (D-08) | "Speed: what the scene costs" (Node) and "Speed in the browser" (the edit typed in the app's own field, to the drawn picture) |

- **Pictures:** @PAIRS_SENTENCE@
- **Speed in the browser:** @BROWSER_SENTENCE@
- **Speed in Node** (9bc9c65 against 8f7c34a, 9 runs after 2 discarded, each build in its own process): all 12 samples within 5%, the largest 3.14% (507: six windows); the pottery shelf's edit 4.97% faster; the scene's own share at most 2.97%. Every buffer handed over, not cloned, on both builds.
- **The gate:** @GATE@
- **Fresh review:** @VERDICT@

How to try it: `git pull`, then `npm run editor`, open `editor/dist/index.html`, choose the Art nouveau vase, change a number and press Enter: it redraws as before.

Not checked: a real graphics card (SwiftShader draws the pictures and the browser times); the playground (it keeps its own drawing until #195); gate:full; the Node speed table was measured at 9bc9c65 (the commits since change types and the check-page tools, not the bytes the engine sends); the pottery shelf's seven vessels that fail in the browser (#312) fail the same way before the phase.

## Readings for the owner

Each keeps your recorded decisions; answer with a word to overrule one.

1. **The shelf moved into the scene layer, written as node translations.** Your decisions of 2026-12-03 and 2026-12-09 on #194 have the apps arrange parts from data the engine reports, with the layout in the scene layer. It moved unchanged in arithmetic, and a part's place is written where glTF puts it: the `translation` of its node. Keep it there?
2. **"Exact bounds" read as the drawn mesh's box.** A part's box is its POSITION accessor's min and max, the box of the drawn vertices, which is what the shelf measured before and what glTF requires. A box of the exact surfaces would move the shelf by up to the mesh's chordal tolerance and change pixels (D-19); it can be added later as another field. Keep the drawn box?
3. **The viewer's scenes come from its own worker (reading 2 of the comment of 2026-12-10 on #194, issuecomment-7601860089, https://github.com/smor/nurbs-ts/issues/194#issuecomment-7601860089).** The viewer's examples are code (Inspect views), not documents, so the engine, which evaluates documents, has nothing to emit for them: the viewer reads the same glTF scene format, written by its own worker with `ViewScene.of`, until the drawing adapter (#195). Every document's scene comes from the engine. You can overrule this reading: the alternative is to move the viewer onto the engine now, ahead of #195.
4. **The editor's drawing order kept through `dress`.** The scene lists a part's triangles grouped by material; the editor's `dress` regroups them by style with a stable sort, which gives the index and groups it made from its own split before (checked by test/testEditorScene.cjs and the 0-pixel pictures). Keep it?

## Method

- The scene is glTF 2.0 (Khronos Group, *glTF 2.0 Specification*, 2021), with `EXT_mesh_features` and `EXT_structural_metadata` for face names, as built in PR 1 and PR 2.
- Pictures: headless Google Chrome 159 driven over the DevTools protocol, WebGL on SwiftShader, the 3D view shot once the app has answered and drawn, pixels compared with no tolerance (docs/check-pages.md, "Pictures of the apps").
- Browser time (new, `screens.mjs --time`): per sample one Chrome per build on a fresh profile; 2 warm-up edits per build dropped, then 7 timed, the builds taking turns; the edit made through the app's own control (the editor's field typed and committed with Enter, the page checked to send exactly that value; the viewer's example menu); timed in the page from the request to the worker to the end of the first drawing after the reply that redraws (WebGL `finish()`), less the page's wait for the animation frame it drew in. The verdict is the median of the paired differences over the before median; the scene's share is its own time in Node for the same edit over the browser's time minus it (docs/check-pages.md, "The time of an edit in the browser").
- Node time: as on PR 2's page, each build in its own long-lived process (the owner's decision of 2026-12-11, issuecomment-7616506181).

## Checklist

- [x] `npm run gate:fast` passes locally (`npm run gate:full` runs every night)
- [x] New behaviour has a test that checks a geometric property numerically (the editor's scene parts byte-equal to its own split before; the viewer's read arrays byte-equal to its worker's before; every shelf part's translation from its bounds)
- [x] Solids this change can produce are checked for manifoldness, with no welding to hide gaps (no geometry changes: the engine's digests of every fixture are unchanged)
- [x] No gate was loosened: strict flags, lint warning cap, coverage thresholds, layer table
- [x] Public API has TSDoc; `docs/` updated if behaviour, limits or layering changed
- [x] No new runtime dependency, or the reason is given above

## Known limits

From docs/scene.md: bounds are the drawn mesh's box, not the exact surfaces'; edges and seams are samples of the exact boundaries within the view mesh's chordal tolerance (on a fixed grid, #303; edges into a pole dropped, #302); one drawn normal per face and vertex, with every corner's exact normal beside it; band and motif looks in extras only; curves, points, planes, sections, exploded steps, measurements, annotations and camera views come later; exact NURBS data comes with #254, following KHR_brep. The engine's working buffers keep the size of the largest mesh packed so far (docs/engine.md). 507 reads the scene when it resumes (the flat fields are gone).

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01TCWuGQjmFWkewCyjFZQr18
