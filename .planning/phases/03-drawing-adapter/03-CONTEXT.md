# Phase 3: Drawing adapter - Context

**Gathered:** 2026-12-13
**Narrowed:** 2026-12-14, by the owner (#195 issuecomment-7689785186): the adapter alone, on today's WebGL renderer and
today's shaders. D-27 to D-35 below record it; the earlier decisions it moves or changes are marked where they stand.
**Status:** Ready for planning (re-planned 2026-12-14 in four plans, 03-01 to 03-04)
**Source:** PRD express path. The PRD is #195 with the owner's three decisions on it: 2026-11-30 (the headless check
and where each half runs), 2026-12-13 (the approved "How you'll check it", issuecomment-7679869654) and 2026-12-13
(pixel rule (a), issuecomment-7679926338), with #169's questions, the phase's requirements (DRW-01 to DRW-09) and the
landing rule of 2026-12-13 (#355). The owner said "Planning of phase 3 starts now, with the plans on main by PR" on
2026-12-13 (issuecomment-7679926338).

<domain>
## Phase Boundary

One package, `packages/draw-three` (`@nurbs-ts/draw-three`), is the only code that imports three.js (besides the check
page's scene viewer, the owner's named exception). It draws the glTF scene the engine sends (phase 2) on today's
`WebGLRenderer` with today's shaders, moved as they are: the editor's looks (`onBeforeCompile`), its previews' thick
lines and points, the viewer's analysis shaders, the playground's shadows. The editor, the viewer and the playground
draw through it with no visible change, aiming at pixel-identical pictures. Its interface is plain data (scenes, face
names, colours, lines, camera numbers), never three.js objects, so add-ons and other adapters can plug in later. The
first step answers #169 and picks the headless render check that the before-and-after comparison runs on.

Not in this phase: WebGPU, the TSL shaders, the `?gpu=` switch and its label, batching, eye-relative drawing and picking
by BVH or GPU id buffer (milestone 5, the exact view, #389); add-ons and the registration call (milestone 3, #390); the
web components (`<nurbs-view>`, view cube, sections with exact caps, measurement, exploded views: milestone 2 and
later), picking to nodes (#179), exact data in the scene (#254), a second adapter.

</domain>

<decisions>
## Implementation Decisions

### How the owner checks the phase (approved 2026-12-13, #195 issuecomment-7679869654)
- **D-01:** Every PR of the phase has its own check page (`docs/check-pages.md`), and each page shows the part of the check below that its PR delivers.
- **D-02:** Nothing visible changes. The page shows every editor sample and every viewer example twice, today's drawing and the new one side by side, with a difference picture and the number of differing pixels: the same comparison as #194's pages, rendered headless by Chrome's SwiftShader on WebGL 2.
- **D-03:** Pixel rule (a) (the owner's decision, 2026-12-13, issuecomment-7679926338): no pixel may differ by more than 4 levels out of 255, and a differing pixel is allowed only on a 1-pixel edge. Any pixel past 4 levels, or any difference wider than a 1-pixel edge, fails the page and is shown circled. Faint edge differences are listed, not hidden. The test states its rule, and the rule is computed from the pictures, never judged by eye.
- **D-04:** *(Changed by D-28: the WebGPU tab, the `?gpu=webgl2` switch and the label move to #389. What stays: one command opens each app, and nothing the owner sees has changed.)* It works with WebGPU and without it. One command opens the editor; the owner uses two tabs, one on WebGPU (the Mac's Chrome or Safari) and one forced to WebGL 2 with `?gpu=webgl2` in the address, turns the vase and the bracket in both and sees the same thing. A small label in a corner says which renderer is drawing; it shows only with the switch in the address, so the normal editor does not change.
- **D-05:** *(Moved to #389 by D-28 and D-33: no WebGPU probe in this phase.)* The first step finds out whether WebGPU can also be rendered headless. If it cannot, the page says plainly that the WebGPU half was checked by the owner on his machine, not by the gate.
- **D-06:** Clicking still finds the right face. On the page, a click on a face of the wall bracket shows the same face name as today, and the page lists, for each sample, the same pixels picked before and after, with the face name each one gives.
- **D-07:** Nothing is slower. Time to the first picture, and time per frame while turning, on each sample, before and after, measured with the documented method (`docs/check-pages.md`, "How speed is measured": a self-test first, alternating fresh processes, 21 pairs). Any slower row is traced, not accepted.
- **D-08:** Not for the owner to check (the gates do it): three.js is imported only by the adapter (the layer check refuses it anywhere else), and the editor, the viewer and the playground build and pass their tests.

### The headless check and where each half runs (the owner's decision, 2026-11-30, #195)
- **D-09:** The first step answers #169's five questions and picks one check: headless-gl in Node, or headless Chromium with SwiftShader (#169 names it "Playwright with headless Chromium"; phase 2 already drives the installed Google Chrome over the DevTools protocol with no package, `scripts/check-page/screens.mjs`). That step's PR closes #169, or comments on it with the result. #169 is in milestone 1 (checked 2026-12-13).
- **D-10:** *(Kept for the WebGL 2 half; the WebGPU half moves to #389, D-28.)* The WebGL 2 half of the comparison runs headless inside `npm run check`, and therefore in the gate (`npm run gate:fast` runs it whenever the change can reach drawing code). WebGPU may not be available headless; if it is not, the docs and the page say how the WebGPU half is checked (for example a browser run with WebGPU enabled, kept out of the pre-push hook) and nothing claims the WebGPU half is checked where it is not.
- **D-11:** "No visible change" means the existing fixtures look the same before and after the move. Additions that other issues ask for (#175's wire colours and shapes, #177's nodes) are in scope.

### How the phase lands (the owner's decision of 2026-12-13, #355, and the brief of 2026-12-13)
- **D-12:** The phase lands on main in small PRs, each from its own short branch in its own worktree, each passing `npm run gate:fast` with a fresh review and a check page that delivers its part of D-01..D-07. No milestone branch.
- **D-13:** *(Kept. With the code moved as it is, the package is built and compared beside the apps first, and each app switches in the PR that proves its pictures, D-27 and D-34.)* Work not finished stays out of sight: the adapter is built beside the apps, used only by tests and check pages, and the editor and the viewer switch to it only when it draws them identically (D-03). No PR changes what the owner sees before that.
- **D-14:** About 3 to 6 PRs, each with a size estimate. *(Re-planned as four PRs, D-34.)*
- **D-15:** Every PR that touches drawing measures the time to the first picture and the frame time per sample with the documented method (D-07), and any slower row is traced. The measuring of frame time while turning does not exist yet (the browser band times an edit's redraw, `--time`); it is built and run on main before any drawing changes, so every later PR has a "before".

### Scope (from #195, REQUIREMENTS.md and ROADMAP.md)
- **D-16:** *(Kept; the importers allowed are named in D-35.)* One adapter, the only code that imports three.js, enforced by `scripts/check-layers.mjs` (DRW-01). Today the check reads only `src/` and `packages/`; it must also read the apps (`editor/`, `viewer/`, `playground/`), and a test shows it refuses a three.js import from any other module (success criterion 5). Narrowing an allowed import is allowed; widening one needs a note in `docs/packages.md`.
- **D-17:** *(Kept, through a plain-data interface, D-30. No app sets sections today; the adapter gets them with three's clipping planes and a test of its own, in 03-04.)* The adapter puts a scene, updates a part's mesh, transform, look and visibility, sets sections and the camera, picks a face name at a pixel, and renders to an image (DRW-02).
- **D-18:** *(Replaced by D-27: today's `WebGLRenderer` and today's shaders; `three.webgpu.js` and TSL move to #389, D-28.)* It uses `three.webgpu.js` (WebGPURenderer, WebGL 2 fallback); zebra, curvature, looks and face ids are TSL shaders (DRW-03). three.js is r187 (`three@0.187.0`, devDependency today).
- **D-19:** *(Moved to #389 by D-32; picking keeps today's method, three's Raycaster, inside the adapter.)* It batches parts (`BatchedMesh`), picks through a BVH or a GPU id buffer, and draws relative to the eye (DRW-04).
- **D-20:** *(Moved to #390 by D-29.)* Drawing features (a material, an overlay, a tool) are added through a registration call, and one added that way appears in the rendered image with no change to the adapter's code (DRW-05, success criterion 7).
- **D-21:** *(Moved to #389 by D-28.)* `?gpu=webgl2` forces the fallback (D-04).
- **D-22:** Exact geometry first (AGENTS.md): the adapter draws the meshes the engine sends, as the glTF scene of phase 2; it never feeds geometry back to the engine or the model, and picking returns the face name of the triangle drawn at the pixel (the scene's face index per triangle), not new geometry.
- **D-23:** The owner accepts no slowdown, even a small one (owner's rule; memory "no small perf regressions"). A slower row is traced to its cause; it is never proposed for acceptance.

### Claude's Discretion
- How the adapter's interface is shaped (method names, types), within D-17 to D-22, as long as it is the only code that knows three.js and documents itself in TSDoc.
- Which headless check is chosen for D-09, with the reason written down, and how the WebGL 2 half runs in `npm run check` and the gate (a mocha spec driving headless Chrome, its time budget, `@slow` or not).
- How "a 1-pixel edge" is computed for D-03 (it must be a computed, tested rule on the pictures).
- How "before" pictures are kept once the old drawing code is gone (re-rendered from a base build in the same run, or stored references with a written refresh procedure).
- How picking is done (BVH or GPU id buffer), as long as every face tested on a fixture gives the name of the face drawn at that pixel (success criterion 6). *(Settled by D-32: today's Raycaster, inside the adapter.)*
- How the PRs split the work within D-12 to D-15.

### Decided after the plans were written (2026-12-13)
- **D-24:** *(Moved to #389 with WebGPU, by the owner's decision of 2026-12-14, D-28.)* The renderer label (was Q-1; the owner's decision, 2026-12-13, #195 issuecomment-7682127668): "`?gpu=webgpu` also shows the renderer label, so both test tabs say which renderer is drawing. Without either switch, the editor shows no label." So `?gpu=webgpu` asks for WebGPU and the label names the renderer really drawing ("WebGPU", or "WebGL 2: WebGPU not available" when it fell back); `?gpu=webgl2` forces WebGL 2 with the label "WebGL 2" (D-21); with neither switch there is no label. The viewer and the playground get the same switch and label. This refines D-04's "only with the switch in the address": either switch shows it.
- **D-25:** *(Kept, and now the owner's own words: "one package, `packages/draw-three`" (issuecomment-7689785186). Its coverage plan is kept: 03-03-PLAN.md, Task 3.)* The adapter's home (was Q-2; the builder's decision, not an owner question): the private workspace package `@nurbs-ts/draw-three` in `packages/draw-three`, because packaging has started (@nurbs-ts/sketch, @nurbs-ts/constraints) and the owner wants nurbs-ts usable as npm packages. Its cost (a package under `packages/*/src` joins the coverage thresholds, the strict-flag ratchet and typed lint, while its code runs only in Chrome) is met by 03-03-PLAN.md's coverage plan: Chrome's precise V8 coverage handed to c8 with the bundles' source maps, at the unchanged 95/89/91, and the GPU-free parts unit-tested in Node; if that cannot meet the thresholds, the work stops and asks. No threshold is lowered and nothing is excluded.
- **Building starts** once the plans PR merges and #195 gets `ready-for-agent` (the owner's decision, 2026-12-13, #195 issuecomment-7682127668).
- **The pixel rule stays strict** (was Q-3, now removed): D-03 is the owner's approved rule (issuecomment-7679926338). A pair passes only when no pixel is past 4 levels and every differing pixel is on a 1-pixel edge; faint edge differences are counted and listed, never hidden. If the tracer cannot meet it, the work stops and asks the owner with the counts table; the rule is never loosened by the work.

### Decided after the plans were written (2026-12-14)
- **D-26:** *(Moved to #390 with the add-ons, by the owner's decision of 2026-12-14, D-29. Its principle lives on in D-30: the interface is plain data.)* Add-ons in nurbs-ts's own terms (the owner's decision, 2026-12-14, #195 issuecomment-7683203899): "add-ons that 507 (or anyone) registers through the adapter (materials, overlays, tools) are described in nurbs-ts's own terms: plain data such as a colour, a roughness, a named effect, an overlay of lines. Handing an add-on three.js itself is allowed only as a labelled exception, never as the normal path. Why: an add-on written against three.js would break if the adapter moved away from three.js; with the adapter, a move should cost only a second adapter and its shaders." So `use()` (D-20) takes plain data typed in `packages/draw-three` (a material `{ color, roughness, metalness, opacity, effect? }` with `effect` a named `EffectId` the adapter implements; an overlay `{ lines : Float32Array, color, width }`; a tool as data and callbacks that receive nurbs-ts values such as a part, a face name and a point, never a three.js object), and the adapter translates the data to three.js. The one way an add-on gets three.js is the type `ThreeException`, named as the exception in its type name and TSDoc ("Not portable"), off unless the drawing is made with `allowThreeExceptions : true`, and listed in docs/architecture.md as not portable. The data types are the contract: a second adapter (Babylon.js, docs/research/viewers.md §4) implements the same data with its own shaders; a `ThreeException` add-on must be rewritten. This refines D-20 and replaces the research's Pattern 3, which handed features the `three/tsl` namespace and the renderer. Was to be built in 03-04-PLAN.md, Task 3, before the narrowing.

### The phase narrowed (the owner's decision, 2026-12-14, #195 issuecomment-7689785186)
The owner's words: "phase 3 is narrowed to the adapter alone. 1. This issue: one package, `packages/draw-three`, the only code that imports three.js (besides the check-page scene viewer), on today's WebGL renderer and today's shaders. The editor, the viewer and the playground draw through it with no visible change, aiming at pixel-identical pictures. The layer check keeps three.js inside the package. The adapter's interface is plain data (scenes, face names, colours, lines), never three.js objects, so add-ons and other adapters can plug in later. 2. WebGPU and the TSL shaders move to milestone 5, the exact view: #389. This replaces the decision of 30 November 2026, "WebGPU now". The renderer-label decision of 2026-12-13 moves with it. 3. Add-ons are parked for milestone 3, when 507 builds through the engine: #390. The plain-data decision of 2026-12-14 (issuecomment-7683203899) moves with them. 4. The pixel rule (a) of 2026-12-13 stays. With the same renderer, the goal is 0 differing pixels."
- **D-27:** The adapter alone, on today's renderer (item 1). `packages/draw-three` draws with three.js's `WebGLRenderer` and today's shaders, moved as they are: the editor's renderer settings, environment, grid, camera and controls, its part geometry and lit face (`editor/geometry.ts`), its looks with their `onBeforeCompile` shader code (`editor/looks.ts`), its previews' `Line2`/`LineMaterial` lines and point `ShaderMaterial` (`editor/previews.ts`), its labels (`CSS2DRenderer`); the viewer's renderer, sun, colour fields, creased normals and analysis `ShaderMaterial`; the playground's renderer, soft shadows and floor. "As they are" means the same three.js objects with the same settings, in the same order, so the pictures can be identical; the TypeScript is only adapted to the package's strict flags and lint (no behaviour change). Where the package's lint forbids a call the moved code makes (the elementary functions of #270, such as the `Math.tan` in `editor/previews.ts`'s mark scaling), the same number is obtained another way (computed by the app and handed in, or through a three.js method that gives the same bits, checked by a test), never by exempting the package from the rule. Replaces D-18.
- **D-28:** WebGPU and TSL go to milestone 5, #389 (item 2). Moved there: `three.webgpu.js`, `WebGPURenderer` and its fallback, the TSL shaders, the `?gpu=` switches and the renderer label (D-04's two tabs, D-21, D-24), the headless WebGPU probe and the WebGPU half of the comparison (D-05, D-10's second half), and the requirements DRW-03, DRW-07 and DRW-09's WebGPU half. The research's WebGPU measurements stay in 03-RESEARCH.md, marked "moved to #389", for that milestone.
- **D-29:** Add-ons go to milestone 3, #390 (item 3). Moved there: the registration call (D-20), add-ons as plain data with the labelled exception (D-26), DRW-05 and the phase's old success criterion 7. This phase writes one sentence in docs/architecture.md: add-ons will plug into the plain-data interface, per #390 (03-04).
- **D-30:** The interface is plain data (item 1). Everything that crosses the package's boundary is a plain value: the scene's parts in the shape `Scenes.parts` gives them (typed arrays, read and never copied), face names, colours as CSS strings, lines as arrays of points with a colour and a width in pixels, camera numbers, pictures as RGBA bytes, picks as `{ part, face, point }`. The editor turns its graph values into drawable lines, points and marks itself; the package draws them. A test reads the package's public declarations with the TypeScript checker and finds no exported type that refers to a three.js declaration (03-03).
- **D-31:** The target is 0 differing pixels (item 4). Rule (a) (D-03) stays the pass rule and is computed by `compareRule`; with the same renderer each PR aims at 0 differing pixels. Any differing pixel, even within rule (a), is explained on the check page with its traced cause (a file of explanations the page reads; the page build refuses to finish with a differing pair left unexplained). A difference whose cause cannot be traced stops the work and goes to the owner. LEVELS and EDGE_STEP are never changed by the work.
- **D-32:** Batching, eye-relative drawing and BVH or GPU-id picking go to #389 too (the builder's reading of the owner's text, flagged to the owner in 03-01's PR). Each changes the pixels or the method: eye-relative matrices change the rounding of every vertex's position; `BatchedMesh` cannot carry the editor's per-face material groups and changes the draw order; a GPU id pass or a BVH replaces today's picking. The owner's text keeps "today's WebGL renderer and today's shaders, aiming at pixel-identical pictures", and #389 is the exact view, where these belong. DRW-04 moves to #389. Picking keeps today's method inside the adapter: three's `Raycaster` against the drawn meshes, the face index of the hit triangle turned into the face's name (D-06, D-22); the same pixels give the same names before and after.
- **D-33:** The headless check (D-09) is headless Google Chrome with SwiftShader on WebGL 2, already driven by the check pages (`scripts/check-page/screens.mjs`), with no package installed. The first PR answers #169 from what it runs (the same pixels twice, the time per picture) and from headless-gl's own documentation; no WebGPU probe is needed now, and #169's answer says the WebGPU question moved to #389.
- **D-34:** Four PRs (D-12, D-14): 03-01 measure and decide (#169 answered, `compareRule` with the 0-pixel target and its explanations, first-picture and frame-time measuring with the "before" rows on main); 03-02 gates only (the layer check reads the apps, the tools and every test folder, with a list of apps not yet moved that may only shrink; drawing changes pull the drawing specs; the Chrome helper for the drawing specs); 03-03 the package, and the editor draws through it; 03-04 the viewer and the playground draw through it, sections, the list emptied, the docs, `Fixes #195`. The gates have a PR of their own because AGENTS.md says a gate is never changed as a side effect of another task, and so the owner sees a PR that only tightens. 03-03 names a split point (the package proven beside the apps, then the editor's switch), which would make five.
- **D-35:** Who may import three.js (D-16, the owner's item 1): every file under `packages/draw-three/` (its sources and its tests, including the frozen copy of today's drawing the gate compares with), the check page's scene viewer (`scripts/check-page/scene-viewer.mjs`, the owner's named exception), and, as a reading flagged to the owner, phase 2's test oracle `test/support/editorSplit.cjs` (never shipped; it rebuilds the editor's split with three's `computeVertexNormals` as an independent reference, and four checks use it). Until each app switches, its files are listed as not yet moved, and that list only shrinks.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### The phase and its owner's decisions
- `.planning/ROADMAP.md`: Phase 3 (goal, first step, success criteria), "Milestone closing test", "How phases land"
- `.planning/REQUIREMENTS.md`: DRW-01 to DRW-09
- GitHub #195 with all its comments (`gh issue view 195 -R smor/nurbs-ts --comments`): the decisions of 2026-11-30, 2026-12-13 and 2026-12-14
- GitHub #169 (`gh issue view 169 -R smor/nurbs-ts`): the five questions the first step answers
- GitHub #389 (milestone 5, the exact view: WebGPU, TSL, batching, eye-relative drawing, GPU picking) and #390 (milestone 3: add-ons); the owner's narrowing, #195 issuecomment-7689785186
- `AGENTS.md`, `CLAUDE.md`: definition of done, ratchets, layers, determinism, "the owner checks behaviour, not code"

### Design research
- `docs/research/viewers.md`: §4 "Drawing" (the adapter's interface; its batches, GPU picking and eye-relative drawing are #389's now), §9 (WebGPU and TSL: #389's now; headless tests)
- `docs/roadmap.md`: Principles ("No framework below the drawing adapter") and Decisions
- `docs/architecture.md`, `docs/packages.md`: layers and package boundaries; `scripts/check-layers.mjs` enforces them; `test/testLayers.cjs` tests the check

### What draws today (every file that imports three.js on main @ beb3f04)
- `editor/main.tsx`, `editor/looks.ts` (looks GLSL through `onBeforeCompile`), `editor/previews.ts`, `editor/geometry.ts`
- `viewer/main.ts`, `playground/main.ts`
- `scripts/check-page/scene-viewer.mjs` (the check page's stand-alone glTF viewer; phase 2's D-04 requires it to load no nurbs-ts code)
- Tests that import three.js: `test/testSceneShelf.cjs`, `test/testEditorPreviews.cjs`, `test/testEditorScene.cjs`, `test/testLayers.cjs` (fixture only)

### The scene the adapter draws (phase 2)
- `src/scene/` and `docs/scene.md`: the glTF 2.0 scene, face names (one index per triangle), exact normals, edges and seams
- `src/engine/` and `docs/engine.md`: the engine's replies carry the scene (ENGINE_PROTOCOL 2)
- `.planning/phases/02-scene/02-CONTEXT.md`, `02-08-SUMMARY.md`: how the apps were moved to the scene with 0 differing pixels

### Checks and measuring
- `docs/check-pages.md`: making a check page; "Pictures of the apps" (`screens.mjs`: headless Chrome over the DevTools protocol, SwiftShader flags, why pictures stalled); "How speed is measured" (21 pairs, self-test, Thue-Morse order in the browser, `--predictable-gc-schedule`); "The time of an edit in the browser: `--time`"
- `scripts/check-page/screens.mjs`, `speed.mjs`, `png.mjs`, `data.mjs`, `build.mjs`; `test/testScreens.cjs`
- `test/README.md` ("Two levels", "What the pre-push hook tests"), `scripts/gate-fast.mjs`, `test/support/budget.cjs`

### Neighbours
- #175 (wire previews are drawn by whatever drawing code is on main), #196 (phase 6: looks draw `look/material`), #179 (picking to nodes, later), #254 (exact data in the scene, milestone 5), #293 (KHR_brep watch)

</canonical_refs>

<specifics>
## Specific Ideas

- The picking click uses the wall bracket (D-06). (The two-tab WebGPU check of D-04 moved to #389.)
- The playground also moves onto the adapter (the layer rule D-16 leaves it no other way). The approved check names only
  the editor and the viewer; the playground's pictures are added to the same comparison so that its "no visible change"
  is shown, not assumed.
- The check page's stand-alone scene viewer (`scripts/check-page/scene-viewer.mjs`) must keep loading no nurbs-ts code
  (phase 2, D-04), so it keeps its own three.js import, named in the layer check as the one tool outside the product
  that may, with that reason.
- Gate: `npm run gate:fast` before every push, with real counts. Under `--parallel`, a failing should.js assertion hangs
  the gate (#272, #273): run a failing spec alone with `npx mocha --no-config --no-parallel`.

</specifics>

<deferred>
## Deferred Ideas

- WebGPU, TSL, the `?gpu=` switch and its label, `BatchedMesh`, eye-relative drawing, picking by BVH or GPU id buffer: milestone 5, the exact view, #389 (D-28, D-32).
- Add-ons (materials, overlays, tools) and the registration call: milestone 3, #390 (D-29).
- Web components (`<nurbs-view>`, `<nurbs-customizer>`, `<nurbs-editor>`), the view cube, sections with exact caps, measurement, exploded views: milestone 2 and later (docs/roadmap.md).
- Picking to the node that made a face: #179.
- Compute shaders (GPU picking, culling, level of detail): speed-ups with a CPU path, only if a measured need appears (docs/research/viewers.md §9).
- A second adapter (Babylon.js): only if needed; the boundary's test is that it needs no change above the adapter.
- Exact data in the scene: #254, milestone 5.

</deferred>

---

*Phase: 03-drawing-adapter*
*Context gathered: 2026-12-13 via PRD express path (#195 and the owner's decisions on it); narrowed 2026-12-14 (issuecomment-7689785186)*
