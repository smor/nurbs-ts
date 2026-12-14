# Phase 3: Drawing adapter - Context

**Gathered:** 2026-12-13
**Status:** Ready for planning
**Source:** PRD express path. The PRD is #195 with the owner's three decisions on it: 2026-11-30 (the headless check
and where each half runs), 2026-12-13 (the approved "How you'll check it", issuecomment-7679869654) and 2026-12-13
(pixel rule (a), issuecomment-7679926338), with #169's questions, the phase's requirements (DRW-01 to DRW-09) and the
landing rule of 2026-12-13 (#355). The owner said "Planning of phase 3 starts now, with the plans on main by PR" on
2026-12-13 (issuecomment-7679926338).

<domain>
## Phase Boundary

One adapter is the only code that imports three.js. It draws the glTF scene the engine sends (phase 2) on three.js's
WebGPU renderer (`three.webgpu.js`), which falls back to WebGL 2 where WebGPU is missing. The editor, the viewer and
the playground draw through it, and look exactly as they did before. The first step answers #169 and picks the headless
render check that the before-and-after comparison runs on.

Not in this phase: the web components (`<nurbs-view>`, view cube, sections with exact caps, measurement, exploded
views: milestone 2 and later), picking to nodes (#179), exact data in the scene (#254), a second adapter.

</domain>

<decisions>
## Implementation Decisions

### How the owner checks the phase (approved 2026-12-13, #195 issuecomment-7679869654)
- **D-01:** Every PR of the phase has its own check page (`docs/check-pages.md`), and each page shows the part of the check below that its PR delivers.
- **D-02:** Nothing visible changes. The page shows every editor sample and every viewer example twice, today's drawing and the new one side by side, with a difference picture and the number of differing pixels: the same comparison as #194's pages, rendered headless by Chrome's SwiftShader on WebGL 2.
- **D-03:** Pixel rule (a) (the owner's decision, 2026-12-13, issuecomment-7679926338): no pixel may differ by more than 4 levels out of 255, and a differing pixel is allowed only on a 1-pixel edge. Any pixel past 4 levels, or any difference wider than a 1-pixel edge, fails the page and is shown circled. Faint edge differences are listed, not hidden. The test states its rule, and the rule is computed from the pictures, never judged by eye.
- **D-04:** It works with WebGPU and without it. One command opens the editor; the owner uses two tabs, one on WebGPU (the Mac's Chrome or Safari) and one forced to WebGL 2 with `?gpu=webgl2` in the address, turns the vase and the bracket in both and sees the same thing. A small label in a corner says which renderer is drawing; it shows only with the switch in the address, so the normal editor does not change.
- **D-05:** The first step finds out whether WebGPU can also be rendered headless. If it cannot, the page says plainly that the WebGPU half was checked by the owner on his machine, not by the gate.
- **D-06:** Clicking still finds the right face. On the page, a click on a face of the wall bracket shows the same face name as today, and the page lists, for each sample, the same pixels picked before and after, with the face name each one gives.
- **D-07:** Nothing is slower. Time to the first picture, and time per frame while turning, on each sample, before and after, measured with the documented method (`docs/check-pages.md`, "How speed is measured": a self-test first, alternating fresh processes, 21 pairs). Any slower row is traced, not accepted.
- **D-08:** Not for the owner to check (the gates do it): three.js is imported only by the adapter (the layer check refuses it anywhere else), and the editor, the viewer and the playground build and pass their tests.

### The headless check and where each half runs (the owner's decision, 2026-11-30, #195)
- **D-09:** The first step answers #169's five questions and picks one check: headless-gl in Node, or headless Chromium with SwiftShader (#169 names it "Playwright with headless Chromium"; phase 2 already drives the installed Google Chrome over the DevTools protocol with no package, `scripts/check-page/screens.mjs`). That step's PR closes #169, or comments on it with the result. #169 is in milestone 1 (checked 2026-12-13).
- **D-10:** The WebGL 2 half of the comparison runs headless inside `npm run check`, and therefore in the gate (`npm run gate:fast` runs it whenever the change can reach drawing code). WebGPU may not be available headless; if it is not, the docs and the page say how the WebGPU half is checked (for example a browser run with WebGPU enabled, kept out of the pre-push hook) and nothing claims the WebGPU half is checked where it is not.
- **D-11:** "No visible change" means the existing fixtures look the same before and after the move. Additions that other issues ask for (#175's wire colours and shapes, #177's nodes) are in scope.

### How the phase lands (the owner's decision of 2026-12-13, #355, and the brief of 2026-12-13)
- **D-12:** The phase lands on main in small PRs, each from its own short branch in its own worktree, each passing `npm run gate:fast` with a fresh review and a check page that delivers its part of D-01..D-07. No milestone branch.
- **D-13:** Work not finished stays out of sight: the adapter is built beside the apps, used only by tests and check pages, and the editor and the viewer switch to it only when it draws them identically (D-03). No PR changes what the owner sees before that.
- **D-14:** About 3 to 6 PRs, each with a size estimate.
- **D-15:** Every PR that touches drawing measures the time to the first picture and the frame time per sample with the documented method (D-07), and any slower row is traced. The measuring of frame time while turning does not exist yet (the browser band times an edit's redraw, `--time`); it is built and run on main before any drawing changes, so every later PR has a "before".

### Scope (from #195, REQUIREMENTS.md and ROADMAP.md)
- **D-16:** One adapter, the only code that imports three.js, enforced by `scripts/check-layers.mjs` (DRW-01). Today the check reads only `src/` and `packages/`; it must also read the apps (`editor/`, `viewer/`, `playground/`), and a test shows it refuses a three.js import from any other module (success criterion 5). Narrowing an allowed import is allowed; widening one needs a note in `docs/packages.md`.
- **D-17:** The adapter puts a scene, updates a part's mesh, transform, look and visibility, sets sections and the camera, picks a face name at a pixel, and renders to an image (DRW-02).
- **D-18:** It uses `three.webgpu.js` (WebGPURenderer, WebGL 2 fallback); zebra, curvature, looks and face ids are TSL shaders (DRW-03). three.js is r187 (`three@0.187.0`, devDependency today).
- **D-19:** It batches parts (`BatchedMesh`), picks through a BVH or a GPU id buffer, and draws relative to the eye (DRW-04).
- **D-20:** Drawing features (a material, an overlay, a tool) are added through a registration call, and one added that way appears in the rendered image with no change to the adapter's code (DRW-05, success criterion 7).
- **D-21:** `?gpu=webgl2` forces the fallback (D-04).
- **D-22:** Exact geometry first (AGENTS.md): the adapter draws the meshes the engine sends, as the glTF scene of phase 2; it never feeds geometry back to the engine or the model, and picking returns the face name of the triangle drawn at the pixel (the scene's face index per triangle), not new geometry.
- **D-23:** The owner accepts no slowdown, even a small one (owner's rule; memory "no small perf regressions"). A slower row is traced to its cause; it is never proposed for acceptance.

### Claude's Discretion
- How the adapter's interface is shaped (method names, types), within D-17 to D-22, as long as it is the only code that knows three.js and documents itself in TSDoc.
- Which headless check is chosen for D-09, with the reason written down, and how the WebGL 2 half runs in `npm run check` and the gate (a mocha spec driving headless Chrome, its time budget, `@slow` or not).
- How "a 1-pixel edge" is computed for D-03 (it must be a computed, tested rule on the pictures).
- How "before" pictures are kept once the old drawing code is gone (re-rendered from a base build in the same run, or stored references with a written refresh procedure).
- How picking is done (BVH or GPU id buffer), as long as every face tested on a fixture gives the name of the face drawn at that pixel (success criterion 6).
- How the PRs split the work within D-12 to D-15.

### Decided after the plans were written (2026-12-13)
- **D-24:** The renderer label (was Q-1; the owner's decision, 2026-12-13, #195 issuecomment-7682127668): "`?gpu=webgpu` also shows the renderer label, so both test tabs say which renderer is drawing. Without either switch, the editor shows no label." So `?gpu=webgpu` asks for WebGPU and the label names the renderer really drawing ("WebGPU", or "WebGL 2: WebGPU not available" when it fell back); `?gpu=webgl2` forces WebGL 2 with the label "WebGL 2" (D-21); with neither switch there is no label. The viewer and the playground get the same switch and label. This refines D-04's "only with the switch in the address": either switch shows it.
- **D-25:** The adapter's home (was Q-2; the builder's decision, not an owner question): the private workspace package `@nurbs-ts/draw-three` in `packages/draw-three`, because packaging has started (@nurbs-ts/sketch, @nurbs-ts/constraints) and the owner wants nurbs-ts usable as npm packages. Its cost (a package under `packages/*/src` joins the coverage thresholds, the strict-flag ratchet and typed lint, while its code runs only in Chrome) is met by 03-03-PLAN.md's coverage plan: Chrome's precise V8 coverage handed to c8 with the bundles' source maps, at the unchanged 95/89/91, and the GPU-free parts unit-tested in Node; if that cannot meet the thresholds, the work stops and asks. No threshold is lowered and nothing is excluded.
- **Building starts** once the plans PR merges and #195 gets `ready-for-agent` (the owner's decision, 2026-12-13, #195 issuecomment-7682127668).
- **The pixel rule stays strict** (was Q-3, now removed): D-03 is the owner's approved rule (issuecomment-7679926338). A pair passes only when no pixel is past 4 levels and every differing pixel is on a 1-pixel edge; faint edge differences are counted and listed, never hidden. If the tracer cannot meet it, the work stops and asks the owner with the counts table; the rule is never loosened by the work.

### Decided after the plans were written (2026-12-14)
- **D-26:** Add-ons in nurbs-ts's own terms (the owner's decision, 2026-12-14, #195 issuecomment-7683203899): "add-ons that 507 (or anyone) registers through the adapter (materials, overlays, tools) are described in nurbs-ts's own terms: plain data such as a colour, a roughness, a named effect, an overlay of lines. Handing an add-on three.js itself is allowed only as a labelled exception, never as the normal path. Why: an add-on written against three.js would break if the adapter moved away from three.js; with the adapter, a move should cost only a second adapter and its shaders." So `use()` (D-20) takes plain data typed in `packages/draw-three` (a material `{ color, roughness, metalness, opacity, effect? }` with `effect` a named `EffectId` the adapter implements; an overlay `{ lines : Float32Array, color, width }`; a tool as data and callbacks that receive nurbs-ts values such as a part, a face name and a point, never a three.js object), and the adapter translates the data to three.js. The one way an add-on gets three.js is the type `ThreeException`, named as the exception in its type name and TSDoc ("Not portable"), off unless the drawing is made with `allowThreeExceptions : true`, and listed in docs/architecture.md as not portable. The data types are the contract: a second adapter (Babylon.js, docs/research/viewers.md §4) implements the same data with its own shaders; a `ThreeException` add-on must be rewritten. This refines D-20 and replaces the research's Pattern 3, which handed features the `three/tsl` namespace and the renderer. Built in 03-04-PLAN.md, Task 3.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### The phase and its owner's decisions
- `.planning/ROADMAP.md`: Phase 3 (goal, first step, success criteria), "Milestone closing test", "How phases land"
- `.planning/REQUIREMENTS.md`: DRW-01 to DRW-09
- GitHub #195 with all its comments (`gh issue view 195 -R smor/nurbs-ts --comments`): the decisions of 2026-11-30, 2026-12-13 and 2026-12-14
- GitHub #169 (`gh issue view 169 -R smor/nurbs-ts`): the five questions the first step answers
- `AGENTS.md`, `CLAUDE.md`: definition of done, ratchets, layers, determinism, "the owner checks behaviour, not code"

### Design research
- `docs/research/viewers.md`: §4 "Drawing" (the adapter's interface, batches, picking, eye-relative drawing), §9 (WebGPU now, TSL shaders, headless tests)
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

- The owner's two-tab check uses the vase and the wall bracket (D-04); the picking click uses the wall bracket (D-06).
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

- Web components (`<nurbs-view>`, `<nurbs-customizer>`, `<nurbs-editor>`), the view cube, sections with exact caps, measurement, exploded views: milestone 2 and later (docs/roadmap.md).
- Picking to the node that made a face: #179.
- Compute shaders (GPU picking, culling, level of detail): speed-ups with a CPU path, only if a measured need appears (docs/research/viewers.md §9).
- A second adapter (Babylon.js): only if needed; the boundary's test is that it needs no change above the adapter.
- Exact data in the scene: #254, milestone 5.

</deferred>

---

*Phase: 03-drawing-adapter*
*Context gathered: 2026-12-13 via PRD express path (#195 and the owner's decisions on it)*
