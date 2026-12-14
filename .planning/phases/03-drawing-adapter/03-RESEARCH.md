# Phase 3: Drawing adapter - Research

**Researched:** 2026-12-13
**Domain:** three.js r187 on WebGPURenderer (WebGL 2 fallback) as one adapter under two apps and a playground; headless picture comparison
**Confidence:** MEDIUM (the headless facts and the first parity numbers were measured here; the TSL ports, BatchedMesh, picking, speed and the apps' real bundles were not)

> **Narrowed by the owner on 2026-12-14 (#195 issuecomment-7689785186; 03-CONTEXT.md D-27 to D-35).** Phase 3 is the
> adapter alone, `packages/draw-three`, on today's `WebGLRenderer` and today's shaders, with a plain-data interface.
> WebGPU, TSL, the `?gpu=` label, `BatchedMesh`, eye-relative drawing and GPU-id or BVH picking are **moved to #389**
> (milestone 5, the exact view); the registration call and add-ons are **moved to #390** (milestone 3). The sections
> below that concern them are kept as they were, with their measurements, for those milestones, and marked "moved to
> #389" or "moved to #390". What still applies to phase 3: the headless check (headless Chrome with SwiftShader on
> WebGL 2), the comparison design and rule (a) (now with 0 differing pixels as the target), the speed method, the layer
> check and the package's ratchets (Pitfalls 3, 7, 8, 9, 10), the inventory of what each app uses from three.js, and
> #169's answers (without the WebGPU probe). The proposed split into PRs is replaced by D-34 (four PRs).

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions
- **D-01:** Every PR of the phase has its own check page (`docs/check-pages.md`), and each page shows the part of the check below that its PR delivers.
- **D-02:** Nothing visible changes. The page shows every editor sample and every viewer example twice, today's drawing and the new one side by side, with a difference picture and the number of differing pixels: the same comparison as #194's pages, rendered headless by Chrome's SwiftShader on WebGL 2.
- **D-03:** Pixel rule (a) (the owner's decision, 2026-12-13, issuecomment-7679926338): no pixel may differ by more than 4 levels out of 255, and a differing pixel is allowed only on a 1-pixel edge. Any pixel past 4 levels, or any difference wider than a 1-pixel edge, fails the page and is shown circled. Faint edge differences are listed, not hidden. The test states its rule, and the rule is computed from the pictures, never judged by eye.
- **D-04:** It works with WebGPU and without it. One command opens the editor; the owner uses two tabs, one on WebGPU (the Mac's Chrome or Safari) and one forced to WebGL 2 with `?gpu=webgl2` in the address, turns the vase and the bracket in both and sees the same thing. A small label in a corner says which renderer is drawing; it shows only with the switch in the address, so the normal editor does not change.
- **D-05:** The first step finds out whether WebGPU can also be rendered headless. If it cannot, the page says plainly that the WebGPU half was checked by the owner on his machine, not by the gate.
- **D-06:** Clicking still finds the right face. On the page, a click on a face of the wall bracket shows the same face name as today, and the page lists, for each sample, the same pixels picked before and after, with the face name each one gives.
- **D-07:** Nothing is slower. Time to the first picture, and time per frame while turning, on each sample, before and after, measured with the documented method (`docs/check-pages.md`, "How speed is measured": a self-test first, alternating fresh processes, 21 pairs). Any slower row is traced, not accepted.
- **D-08:** Not for the owner to check (the gates do it): three.js is imported only by the adapter (the layer check refuses it anywhere else), and the editor, the viewer and the playground build and pass their tests.
- **D-09:** The first step answers #169's five questions and picks one check: headless-gl in Node, or headless Chromium with SwiftShader (#169 names it "Playwright with headless Chromium"; phase 2 already drives the installed Google Chrome over the DevTools protocol with no package, `scripts/check-page/screens.mjs`). That step's PR closes #169, or comments on it with the result. #169 is in milestone 1 (checked 2026-12-13).
- **D-10:** The WebGL 2 half of the comparison runs headless inside `npm run check`, and therefore in the gate (`npm run gate:fast` runs it whenever the change can reach drawing code). WebGPU may not be available headless; if it is not, the docs and the page say how the WebGPU half is checked (for example a browser run with WebGPU enabled, kept out of the pre-push hook) and nothing claims the WebGPU half is checked where it is not.
- **D-11:** "No visible change" means the existing fixtures look the same before and after the move. Additions that other issues ask for (#175's wire colours and shapes, #177's nodes) are in scope.
- **D-12:** The phase lands on main in small PRs, each from its own short branch in its own worktree, each passing `npm run gate:fast` with a fresh review and a check page that delivers its part of D-01..D-07. No milestone branch.
- **D-13:** Work not finished stays out of sight: the adapter is built beside the apps, used only by tests and check pages, and the editor and the viewer switch to it only when it draws them identically (D-03). No PR changes what the owner sees before that.
- **D-14:** About 3 to 6 PRs, each with a size estimate.
- **D-15:** Every PR that touches drawing measures the time to the first picture and the frame time per sample with the documented method (D-07), and any slower row is traced. The measuring of frame time while turning does not exist yet (the browser band times an edit's redraw, `--time`); it is built and run on main before any drawing changes, so every later PR has a "before".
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

### Questions raised while planning, now settled (03-CONTEXT.md)
- **Q-1: The renderer label in the WebGPU tab.** Decided by the owner, 2026-12-13 (#195 issuecomment-7682127668), now D-24: `?gpu=webgpu` also shows the label, naming the renderer really drawing; `?gpu=webgl2` forces WebGL 2 with the label; with neither switch nothing shows.
- **Q-2: The adapter's home and public name.** The builder's decision, D-25: the workspace package `@nurbs-ts/draw-three` in `packages/draw-three`, because packaging has started (@nurbs-ts/sketch, @nurbs-ts/constraints) and the owner wants nurbs-ts usable as npm packages. *(See Pitfall 8 below: a package under `packages/*/src` is counted by coverage and typed-lint ratchets; 03-03-PLAN.md's coverage plan prices that in.)*

### Deferred Ideas (OUT OF SCOPE)
- Web components (`<nurbs-view>`, `<nurbs-customizer>`, `<nurbs-editor>`), the view cube, sections with exact caps, measurement, exploded views: milestone 2 and later.
- Picking to the node that made a face: #179.
- Compute shaders (GPU picking, culling, level of detail): speed-ups with a CPU path, only if a measured need appears.
- A second adapter (Babylon.js).
- Exact data in the scene: #254, milestone 5.
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| DRW-01 | One adapter is the only code that imports three.js, enforced by the layer check | "Layer check" section: the script reads only `src/` and `packages/` (`scripts/check-layers.mjs`); the package rule refuses sub-paths such as `three/webgpu` (Pitfall 7); named exceptions are needed for `scripts/check-page/scene-viewer.mjs` and any frozen reference page |
| DRW-02 | The adapter puts a scene, updates parts, sets sections and camera, picks a face name, renders to an image | Inventory table maps each app feature to an interface method; readback API in r187 is `readRenderTargetPixelsAsync` (Renderer.js:3576) |
| DRW-03 | *(moved to #389)* `three.webgpu.js`, with zebra, curvature, looks and face-id shaders in TSL | TSL exports checked in `build/three.tsl.js` (fwidth, frontFacing, reflect, atan, uniformArray, Loop, bitAnd, shiftRight, select, If, batch, renderOutput verified present); `onBeforeCompile` does not apply to node materials |
| DRW-04 | *(moved to #389, D-32)* Batches (`BatchedMesh`), picks through BVH or GPU id buffer, draws relative to the eye | Picking and eye-relative sections; BatchedMesh cannot carry the editor's per-face material groups (Pitfall 4) |
| DRW-05 | *(moved to #390, D-29)* Drawing features added through a registration call | Pattern 3 as changed by D-26 (add-ons as plain data: material, overlay and tool, translated to three.js by the adapter; three.js only through the labelled `ThreeException`); proven by a test that registers an add-on of plain data from a file with no three.js import and finds it in the rendered image |
| DRW-06 | Editor and viewer draw through the adapter with no visible change, compared on fixtures | Parity experiment below: out of the box the WebGPURenderer does NOT meet rule (a) (moved to #389); with today's WebGLRenderer and shaders moved as they are, the target is 0 differing pixels (D-31) |
| DRW-07 | *(moved to #389)* The same pages work with WebGPU turned off (WebGL 2) | Verified: with the Phase-2 Chrome flags `requestAdapter()` returns null and WebGPURenderer falls back to WebGL 2 by itself, with pixels identical to `forceWebGL` |
| DRW-08 | A first step answers #169 and picks the headless check | Recommendation: headless Chrome + SwiftShader (already built); reasons under "#169's five questions" |
| DRW-09 | Each half states where it runs | WebGL 2: headless SwiftShader in `npm run check` (phase 3). WebGPU: moved to #389; headless IS possible here (SwiftShader-Vulkan or Metal), see the probe table; claims limited to what was run |
</phase_requirements>

## Summary

The phase is feasible but its first and hardest question is not the adapter's interface: it is whether three r187's WebGPURenderer can draw the editor's picture within the owner's rule (a). I measured it. The same scene (the wall bracket as the engine sends it, the editor's `MeshStandardMaterial` with vertex colours, RoomEnvironment image-based light, ACES tone mapping at exposure 1.05, a translucent grid) was drawn by today's `WebGLRenderer` and by `WebGPURenderer` on its WebGL 2 backend, both in headless Chrome 159 on SwiftShader at 800 by 600. Out of the box 22,945 of 480,000 pixels differ, by at most 17 levels; 1,113 pixels differ by more than 4, nearly all on silhouette edges (my edge test), and 6 inside faces by 5. So rule (a) fails today, for a known reason: `WebGPURenderer` resolves its multisampled picture in linear half-float and tone-maps afterwards in a separate pass ("Unlike in `WebGLRenderer`, this is done in a separate render pass", `Renderer.js` `_getFrameBufferTarget` comment), where `WebGLRenderer` tone-maps and encodes each sample before the resolve. The fixes I tried (the experimental `DirectRenderPipeline`, an 8-bit intermediate, a hand-made inline output transform) did not work. The tracer PR must solve this before anything else is built on it, and must say so plainly if it cannot (then it is the owner's decision, not ours).

The headless questions have clear answers. Headless Chrome with SwiftShader is the check to pick: it runs the real pages, it is already built and deterministic (same pixels twice in every configuration I ran), and headless-gl cannot run these renderers (no multisampling, WebGL 1 conformance only, no canvas; see #169's own list). WebGPU is available headless on this Mac in two ways: the machine's Metal adapter with plain `--headless=new`, and a SwiftShader Vulkan adapter with `--enable-unsafe-webgpu` added to the Phase-2 flags. Both are deterministic on one machine, but pictures differ across adapters by up to 34 to 40 levels even for the same code, so the WebGPU half can be a smoke and self-consistency check, not a rule-(a) pixel comparison against the old drawing.

**Primary recommendation:** Land a tracer first that draws one sample through a small adapter on SwiftShader WebGL 2 and finds, with the computed rule, a configuration that meets rule (a) (inline per-sample output transform with an 8-bit multisampled target is the candidate to try); if none exists, stop and ask the owner. Build the speed "before" (first picture, frame time while turning) on main in the same first PR.

## Measured this session

Everything in this block was run here (Chrome 159.0.8154.58, Apple M5, macOS 27.2, Node 24.21.0, three 0.187.0 from the worktree's `node_modules`), by scripts under `/private/tmp/claude-502/s/546047625057/scratchpad/research-03/` (nothing in the repository was written). An agent in this session then asked me to stop all heavy work; I stopped after these runs and no Chrome is running. Machine load was high at times, so **no timing below is a speed result**.

### WebGPU headless probe (D-05, DRW-09) [VERIFIED: run here] (moved to #389)

A page calling `navigator.gpu.requestAdapter()`, `requestDevice()`, drawing a gradient into an rgba8 texture and reading it back with `copyTextureToBuffer`, opened from `file://` (`isSecureContext` was true), launched through `scripts/check-page/screens.mjs`'s `launch()`.

| Flags (all with `--headless=new`) | Adapter | Device and readback | Same pixels twice |
|---|---|---|---|
| none | vendor `apple`, architecture `metal-3`, `isFallbackAdapter: false` | ok | yes (hash `f0446cc5` twice) |
| `--enable-unsafe-webgpu` only | same Metal adapter | ok | yes |
| `--use-angle=swiftshader --enable-unsafe-swiftshader` (the Phase-2 `GPU_FLAGS`) | **`requestAdapter()` returns null** (`navigator.gpu` exists) | none | n/a |
| `GPU_FLAGS` + `--enable-unsafe-webgpu` | vendor `google`, architecture `swiftshader`, `isFallbackAdapter: true` | ok | yes (hash `c0ed4245`, 5 runs) |
| `--enable-unsafe-webgpu --use-webgpu-adapter=swiftshader --enable-unsafe-swiftshader` | same SwiftShader adapter | ok | yes (hash `c0ed4245`, 2 runs) |
| `--enable-unsafe-webgpu --use-webgpu-adapter=swiftshader` (no `--enable-unsafe-swiftshader`), with or without `--enable-features=Vulkan` | SwiftShader adapter | device made, but `mapAsync` fails: `AbortError: ... A valid external Instance reference no longer exists.` | n/a (2 runs) |
| `--enable-unsafe-webgpu --use-webgpu-adapter=swiftshader --disable-gpu` | none (`requestAdapter()` returns null) | none | n/a |

Consequences: (1) with the flags `screens.mjs` already uses, three falls back to WebGL 2 by itself, so "WebGPU turned off" is exactly the existing headless configuration; (2) the WebGPU half can run headless with `GPU_FLAGS + --enable-unsafe-webgpu` (CPU, SwiftShader-Vulkan, the same on any machine with this Chrome) or on the real GPU with no flag (Metal, machine-dependent); (3) `--enable-unsafe-swiftshader` is required for a readback to work on the SwiftShader WebGPU adapter. The pixel hashes of the two adapters differ (`f0446cc5` against `c0ed4245`) on a simple gradient already.

### Fallback behaviour (moved to #389) [VERIFIED: `node_modules/three/src/renderers/common/Renderer.js` lines 899-935, `webgpu/WebGPURenderer.js` lines 38-59, and run here]

`WebGPURenderer` has `forceWebGL`; otherwise `await renderer.init()` tries `WebGPUBackend.init`, which throws `THREE.WebGPUBackend: Unable to create WebGPU adapter.` (`WebGPUBackend.js:225`) when the adapter is null, and `Renderer.init` then calls `getFallback` and builds a `WebGLBackend` (warning "WebGPURenderer: WebGPU is not available, running under WebGL2 backend."). Run here with `GPU_FLAGS`: backend `WebGL2(fallback)`, and the picture had 0 pixels different from `forceWebGL`. `await renderer.init()` is required before `render()`; calling `renderAsync()` logs "has been deprecated. Use `render()` and `await renderer.init()`".

### Pixel parity of today's drawing against WebGPURenderer (DRW-06) [VERIFIED: run here; one sample, one material] (moved to #389: phase 3 keeps today's WebGLRenderer, so this gap does not arise in it)

Scene: the wall bracket's view mesh (264 vertices, 220 triangles, 28 face names), a copy of editor/main.tsx's setup (`MeshStandardMaterial({ color:"#8fa7bf", metalness:0.15, roughness:0.45, vertexColors:true })`, `PMREMGenerator.fromScene(new RoomEnvironment(), 0.04)`, ACESFilmic at exposure 1.05, `GridHelper(200, 20)` at opacity 0.18, `PerspectiveCamera(35)` fitted as `fit()` does), 800 by 600, pixel ratio 1, `antialias:true, alpha:true`, page background white, pictures taken with `Page.captureScreenshot` like `screens.mjs`. "Differ" counts pixels with any channel different; "> 4" counts pixels whose largest channel difference is above 4; "edge" is my approximation (a pixel whose 3 by 3 neighbourhood has a channel step of 24 or more in either picture), so the edge/interior split is indicative only.

| Comparison | differ | > 4 levels | of which edge / interior | max |
|---|---|---|---|---|
| WebGLRenderer twice (SwiftShader) | 0 | 0 | | 0 |
| WebGPURenderer, WebGL 2 backend, twice | 0 | 0 | | 0 |
| WebGPURenderer on SwiftShader WebGPU, twice | 0 | 0 | | 0 |
| WebGPURenderer on Metal WebGPU, twice | 0 | 0 | | 0 |
| `WebGLRenderer` vs `WebGPURenderer` WebGL 2 backend, both antialiased, SwiftShader | 22,945 | 1,113 | 1,107 / 6 | 17 (interior max 5) |
| the same, both with antialiasing off | 12,624 | 67 | 67 / 0 | 6 (interior max 4); 9,375 pixels at exactly 4 |
| `DirectRenderPipeline` (r187's inline output, documented "With the WebGL backend, antialias has no effect") vs old | 20,153 | 12,534 | | 76 |
| 8-bit intermediate target (`outputBufferType: UnsignedByteType`) vs old | 81,255 | 1,124 | | 17 |
| hand-made inline output (`contextNode.context({ getOutput })` with `renderOutput`, as `DirectRenderPipeline._updateContext` does) | 140,049 | 132,389 | | 83 (washed-out picture: not solved) |
| `WebGLRenderer` vs `WebGPURenderer` on SwiftShader WebGPU | 27,480 | 7,161 | 1,754 / 5,407 | 39 (interior max 14) |
| WebGL 2 backend vs WebGPU backend, same SwiftShader adapter | 17,358 | 6,731 | 1,283 / 5,448 | 38 |
| `WebGLRenderer`, SwiftShader vs Metal (ANGLE) | 27,944 | 4,411 | 419 / 3,992 | 34 |
| `WebGPURenderer` WebGPU, SwiftShader vs Metal | 27,933 | 2,521 | 267 / 2,254 | 37 |

What it says:
1. **Determinism holds** in every configuration on one machine: the same pixels twice. Phase 2's finding about SwiftShader carries over to WebGPURenderer.
2. **Rule (a) fails out of the box on the WebGL 2 backend**, by 1,113 pixels, nearly all on edges. Cause (read in `Renderer.js` `_getFrameBufferTarget` and `currentSamples`): WebGPURenderer renders the scene into a half-float multisampled target, resolves it in linear space, then tone-maps and sRGB-encodes in a quad pass; `WebGLRenderer` tone-maps and encodes in each fragment, so the multisample resolve averages encoded values. At a half-covered pixel between a mid-grey face and the white page that is about 14 to 17 levels apart (my arithmetic, matches the 17 measured). [VERIFIED: measured; mechanism: CITED from the three source comment above]
3. With antialiasing off on both sides the shading differs by at most 6 levels (4 inside faces), and 9,375 pixels differ by exactly 4. The cause of that block of 4s is **not established**; the likeliest is the translucent grid lines, which `WebGLRenderer` blends in encoded space and the output pass blends in linear space. Unverified: look at the 4-level pixels' positions first.
4. **The WebGPU backend is further from today's picture than the WebGL 2 backend** (max 39, 7,161 pixels above 4, 5,407 inside), and **different adapters differ from each other** (34 to 37 levels) for the same code. So rule (a) can only be a statement about the pinned device (SwiftShader, WebGL 2), and the WebGPU half needs its own, looser, honestly stated check (see Validation Architecture). Why the WebGPU backend differs (line rasterisation of the grid, multisample patterns, environment filtering) was not looked at.
5. Inside faces, a 4 percent share of the pixels differ by 1 to 5 levels in contour bands. Whether such faint interior differences are allowed was open when this was written (OQ-1 below); it is resolved: strict, the owner's rule (D-03).

### Bundle size [VERIFIED: run here, esbuild minified, not gzipped, IIFE] (the WebGPU build's numbers: moved to #389)

The experiment's page (scene above, OrbitControls, RoomEnvironment): with `three` 736 KB; with `three/webgpu` (the bare `three` import pointed at `build/three.webgpu.js` by an esbuild plugin so that addons share one copy) 1,096 KB: +360 KB, +49 percent. File sizes in `node_modules/three/build`: `three.module.js` 658,900 B, `three.webgpu.js` 1,350,894 B, `three.core.js` 1,474,799 B (shared), `three.tsl.js` 1,065,544 B. The real apps' bundles were not built (they are embedded as one HTML file by each `build.mjs`: `editor/build.mjs`, `viewer/build.mjs`, `playground/build.mjs`).

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Scene data (glTF parts, face index per triangle, looks) | `src/scene` (library, plain data) | `src/engine` emits it | Phase 2; the adapter only reads `ScenePart` (`Scenes.parts`) |
| Drawing, batching, looks shaders, face-id picking, readback | the adapter (browser, GPU) | `three.webgpu.js` | The only code that imports three.js (DRW-01) |
| Camera control (orbit), CSS labels over the view | adapter (the apps may not import `OrbitControls` or `CSS2DRenderer`) | apps decide when | Both come from `three/examples/jsm`, so they are three.js code |
| Choosing WebGPU or WebGL 2 (`?gpu=webgl2`) | the app reads the address, passes an option | adapter applies `forceWebGL` | D-21; the label text comes from the adapter's report of the backend really drawing |
| Face names, previews' values, hover cards | apps (React, DOM) | adapter returns the face name at a pixel | D-22: the adapter returns names it was given, never geometry |
| Picture comparison, rule (a), speed rows | `scripts/check-page` (Node, Chrome over DevTools) | `test/*.cjs` | Gates, not the model, decide (AGENTS.md) |
| Layer rule for three.js | `scripts/check-layers.mjs` | `test/testLayers.cjs` | Gate |

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| three (`three/webgpu`, `three/tsl`) | 0.187.0, present in root `package.json` devDependencies | WebGPURenderer, node materials, TSL | Decided (D-18). [VERIFIED: `node_modules/three/package.json` version "0.187.0", exports `./webgpu` and `./tsl`] |
| @types/three | ^0.187.0, present | Types for the adapter | Already a devDependency [VERIFIED: package.json] |
| esbuild | ^0.28.2, present | Bundles each app into one HTML file; esbuild is also how specs bundle editor modules | Existing build path [VERIFIED: package.json, `editor/build.mjs`] |
| Google Chrome, DevTools protocol over Node's WebSocket | Chrome 159.0.8154.58 installed at `/Applications/Google Chrome.app` | Headless render check | Phase 2's tool; no package [VERIFIED: ran it] |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| `three/addons` (`OrbitControls`, `RoomEnvironment`, `CSS2DRenderer`, `lines/webgpu/Line2.js`, `BufferGeometryUtils.toCreasedNormals`) | in 0.187.0 | Controls, environment, labels, thick lines, creased normals | Inside the adapter only. Addons import from `"three"`: an app bundle must point `"three"` at `three.webgpu.js` (esbuild plugin as in the experiment) so that there is one copy [VERIFIED: ran it; `lines/webgpu/Line2.js` imports `Line2NodeMaterial` from `three/webgpu`] |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Headless Chrome + SwiftShader | headless-gl (`gl`) in Node | Not installed here; from #169's own text: WebGL 2 opt-in and not conformance-tested, no antialiasing, `preserveDrawingBuffer` ignored, no canvas, needs X server on Linux. It cannot reproduce the multisampled pictures the editor makes, and three's WebGPURenderer WebGL 2 backend needs more WebGL 2 than it advertises [ASSUMED]. Cannot run WebGPU at all. Rejected |
| Playwright | The existing DevTools-protocol driver | Playwright is a package with a browser download (not installed); the driver already exists and ran here. Rejected |
| GPU id buffer | `three-mesh-bvh` | A new runtime dependency needs a reason in the PR (AGENTS.md); not needed if the id buffer works. Not recommended |
| GPU id buffer | the repository's `src/solid/MeshBVH.ts` | A library file in the `mesh` list whose imports are restricted; a package may import only the folders in its `PACKAGES` row (`library: ["core","eval"]`), so using it widens the table and needs a note in `docs/packages.md`. Not recommended |

**Installation:** none. No new package is recommended. (`three` and `@types/three` are already devDependencies; moving `three` to the adapter package's `dependencies` is a manifest change in the package, not a new package.)

**Version verification:** `node_modules/three/package.json` reads `0.187.0` [VERIFIED]. No `npm view` run (the instruction was not to touch the network or install; no new package is proposed).

## Package Legitimacy Audit

| Package | Registry | Age | Downloads | Source Repo | Verdict | Disposition |
|---------|----------|-----|-----------|-------------|---------|-------------|
| three | npm | n/a, already a dependency | n/a | github.com/mrdoob/three.js | not re-run (already installed and locked) | Approved: existing |
| @types/three | npm | n/a, already a dependency | n/a | DefinitelyTyped | not re-run | Approved: existing |
| gl (headless-gl) | npm | not checked | not checked | github.com/stackgl/headless-gl | not run | **Not recommended**; if its spike is ever done it is `[ASSUMED]` and must be gated by a `checkpoint:human-verify` |
| three-mesh-bvh | npm | not checked | not checked | not checked | not run | **Not recommended** (no need) |

**Packages removed due to [SLOP] verdict:** none (no new package proposed)
**Packages flagged as suspicious [SUS]:** none

## Architecture Patterns

### System Architecture Diagram

```
 engine reply (glTF scene, phase 2)
        |  Scenes.parts(scene) -> ScenePart {position, normal, face, index, looks, transform, edges, seams}
        v
 app (editor / viewer / playground)  -- owns DOM, React, face names, hover cards, ?gpu=webgl2
        |  drawing.put( parts ) / drawing.update( id, {mesh|transform|look|visible} )
        |  drawing.camera( ... ) / drawing.sections( ... ) / drawing.use( addOn )   <- registration call: plain data (D-26)
        v
 ADAPTER (only importer of three.js)
   |-- renderer factory: WebGPURenderer({ forceWebGL, antialias }) ; await init() ; backend report
   |-- part store: BatchedMesh batches keyed by material kind ; per-part instance matrix (eye-relative)
   |-- node materials: studio (MeshStandard/Physical node), looks (TSL), analysis (zebra / isophote / curvature colour)
   |-- add-on registry: material | overlay | tool as plain data, translated to three.js here (D-26); three.js handed out only to a labelled ThreeException, off by default
   |-- controls (orbit), labels (CSS2D), previews' lines and points (Line2 node material, TSL points)
   |-- render(): colour pass -> canvas          pick(x,y): id pass (1 px scissor, no MSAA) -> readback -> face index -> name
   |-- toImage(): render target -> readRenderTargetPixelsAsync -> RGBA bytes
        v
 canvas  <-- WebGPU backend (Metal / SwiftShader-Vulkan) or WebGL 2 backend (fallback)

 gates:  Chrome over DevTools -> page -> PNG -> png.mjs compare(rule a) ; speed rows (first picture, frame time)
```

### Recommended Project Structure
```
packages/draw-three/            # D-25 (the builder's decision); name @nurbs-ts/draw-three, private
├── package.json                # dependencies: three
├── tsconfig.json               # as packages/sketch: composite, the three strict flags on
├── src/
│   ├── index.ts                # the public interface (types and createDrawing)
│   ├── Backend.ts              # renderer factory, forceWebGL, backend report
│   ├── Parts.ts                # BatchedMesh store, transforms, eye-relative matrices
│   ├── Looks.ts                # TSL port of editor/looks.ts
│   ├── Analysis.ts             # zebra, isophotes, scalar-field colour in TSL
│   ├── Pick.ts                 # face-id pass and readback
│   ├── Lines.ts                # thick lines, points, previews' primitives
│   ├── Features.ts             # registration call
│   └── Controls.ts             # orbit, labels, fit
└── test/*.cjs                  # specs that drive Chrome (see Validation Architecture)
```

### Pattern 1: Output transform kept per sample (the parity pattern to find) (moved to #389)
**What:** Tone-map and encode each fragment inside the material and resolve multisampling on encoded 8-bit values, as `WebGLRenderer` does. **When:** every colour pass that must match today's pictures. **Status:** not solved here; the tracer's job. Candidates to try, in order: (1) `renderer.toneMapping = NoToneMapping` with the output node transform applied through `contextNode` (my hand-made attempt gave a washed-out picture, probably a second conversion somewhere: check `renderer.outputColorSpace` and the node material's own `colorSpace` handling); (2) an `UnsignedByteType`, `samples: 4` render target with the inline transform, then a copy to the canvas; (3) on the WebGPU backend only, the canvas's native multisampling with the inline transform. On the WebGL 2 backend the default framebuffer has native multisampling only if `renderer.currentSamples > 0` when the context is created (`WebGLBackend.js:221`: `antialias: renderer.currentSamples > 0`), so set tone mapping after `init()` (as the experiment did) or the context is created without it.

### Pattern 2: Face id by a pass of its own (moved to #389; phase 3 picks with today's Raycaster, D-32)
**What:** A second pass over the same parts with a TSL material that writes the face index as colour (the scene's `vertices.face` is a `Float32Array` of whole numbers: 2^24 names at most, the reason `MAX_NAMES` exists in `src/scene/Scene.ts`), into a non-multisampled `RGBA8` target, scissored to one pixel; read back with `renderer.readRenderTargetPixelsAsync( target, x, y, 1, 1 )` (`Renderer.js:3576`). It returns the face drawn at the pixel by construction, including occlusion by previews. Encode the index in three bytes. Colour-managed output must be off for that pass (no tone mapping, working colour space).
**Oracle:** the test computes, in plain Node from the same arrays and the camera matrices, the nearest triangle under the same pixel (a ray against every triangle), and the two must give the same face name at every pixel tested.

### Pattern 3: The registration call (changed by D-26, 2026-12-14; moved to #390 with D-26 by the owner's narrowing, D-29)
**Changed by D-26** (the owner's decision of 2026-12-14, #195 issuecomment-7683203899; 03-CONTEXT.md): add-ons are plain data in nurbs-ts's own terms, never factories handed three.js. `drawing.use( { id, material?, overlay?, tool? } )` takes a material `{ color, roughness, metalness, opacity, effect? }` (`effect` a named `EffectId` the adapter implements with its own shaders), an overlay `{ lines : Float32Array, color, width, opacity? }` and a tool as data and callbacks that receive nurbs-ts values (`{ part, face, point, pixel }`); the adapter translates the data to three.js. The only way an add-on gets three.js is the labelled exception `ThreeException` (its TSDoc "Not portable", off unless the drawing is made with `allowThreeExceptions : true`). The data types are the contract a second adapter (Babylon.js, docs/research/viewers.md §4) implements with its own shaders. **Test for success criterion 7, as planned (03-04-PLAN.md, Task 3):** an add-on of plain data in test/fixtures/draw/addon-sample.mjs, a file with no three.js import (asserted), appears in the picture, in a commit that changes no adapter source; the exception's type name and TSDoc are asserted. The original text follows, kept for the record and superseded where it hands features the `three/tsl` namespace and the renderer:

**What (superseded by D-26):** `drawing.use( { id, material?, overlay?, tool? } )` where each part is a factory taking the adapter's small context (the `three/tsl` namespace and the renderer's colour settings are handed in, so a 507 feature needs no three import of its own). **Test for success criterion 7:** a test registers a feature (for example an overlay that draws a coloured quad) and finds its colour in the rendered image; the adapter's source files are unchanged in that PR.

### Pattern 4: Highlight and looks as uniforms, not CPU loops (moved to #389 with BatchedMesh; phase 3 keeps today's vertex-colour lit face and looks)
Today the editor writes a colour attribute per vertex to light one face (`editor/geometry.ts` `light`, a loop over every vertex) and regroups the index per look (`editor/looks.ts` `dress`). With `BatchedMesh` (one material for the whole batch, no geometry groups) both must become data read in the shader: the per-vertex face index (`vertices.face`) compared with a uniform `lit` face; each face's style from a small uniform array or lookup texture indexed by `face`. That removes the CPU loop and the regrouping, and is the only way to keep looks with batching. [ASSUMED: BatchedMesh has no per-draw material groups; verify in the batching spike]

### Anti-Patterns to Avoid
- **Passing app code a THREE object.** Anything three-typed that leaves the adapter breaks DRW-01. The apps today use `THREE.Color` for CSS tokens, `Box3` for fitting, `Raycaster`, `OrbitControls`, `CSS2DObject`: all of them move inside.
- **`onBeforeCompile` and raw `ShaderMaterial` GLSL.** Neither runs on node materials; they must be ported to TSL (looks, zebra, `LineMaterial`, `pointMaterial`).
- **A mesh as truth.** The adapter draws what the scene sent and returns names; no repair, welding or recomputation (AGENTS.md "Exact geometry first").
- **Judging pictures by eye or by the old "0 pixels"**: the rule is computed (Pattern: Validation Architecture).

## Inventory: what each file uses from three.js and the interface method it maps to

[VERIFIED: read in this session: `editor/main.tsx` 8-11 and 540-725, `editor/looks.ts`, `editor/geometry.ts`, `editor/previews.ts` imports and key lines, `viewer/main.ts`, `playground/main.ts` imports and 217-271, `scripts/check-page/scene-viewer.mjs` imports, tests' esbuild lines]

| Use today | Where | Adapter interface |
|---|---|---|
| `WebGLRenderer({ antialias, alpha })`, pixel ratio min(dpr,2), ACES, exposure 1.05 (editor) / 1.0 (viewer, playground) | `editor/main.tsx:571-575`, `viewer/main.ts:21-24`, `playground/main.ts:219-223` | `createDrawing( host, { forceWebGL?, exposure?, ... } )`, returns `{ backend: "webgpu" \| "webgl2" }` for the label |
| `PMREMGenerator.fromScene(RoomEnvironment, 0.04)` as `scene.environment` | all three apps | adapter default environment |
| `DirectionalLight` "sun" following the camera (viewer 1.2) or fixed (playground 1.4, with `PCFSoftShadowMap` shadows and a `ShadowMaterial` floor at 0.18) | `viewer/main.ts:26-28`, `playground/main.ts:222-262` | `lights` option; shadows are a playground feature: say in the PR whether they are kept (D-11 says the existing look must stay) |
| `MeshStandardMaterial` (`vertexColors`, polygon offset, double side) | editor, viewer, previews | studio material |
| `MeshPhysicalMaterial` with `onBeforeCompile` (looks: paint bands, motifs, grain, clearcoat, 8 layers, a 6-by-5 Greek key by integer bit tests) | `editor/looks.ts` | TSL look (`Looks.ts`); `uniformArray`, `Loop`, `bitAnd`, `shiftRight`, `atan`, `smoothstep` exist [VERIFIED: in `build/three.tsl.js` exports] |
| `ShaderMaterial` zebra and isophotes (`fwidth`, `gl_FrontFacing`, `reflect`, `asin`, `atan`) | `viewer/main.ts:129-168` | TSL: `fwidth`, `frontFacing`, `reflect`, `atan`, `normalView`, `positionView`, `normalWorld` [VERIFIED: exported] |
| Per-vertex colour for fields, items, picked face (viewer `paint`) | `viewer/main.ts:171-200` | scalar-field colour map as a TSL lookup, `lit`/`picked` as uniforms (Pattern 4) |
| `LineBasicMaterial`, `LineDashedMaterial` (`computeLineDistances`), `PointsMaterial` (screen-size points) | `viewer/main.ts:96-110`, `GridHelper` in editor | lines/points overlay; dashed line needs `LineDashedNodeMaterial` [ASSUMED] |
| `Line2`, `LineMaterial`, `LineSegments2`, `LineGeometry`, `WireframeGeometry2` (previews, widths in pixels, `setResolution`) | `editor/previews.ts:13-17` | `lines/webgpu/Line2.js` with `Line2NodeMaterial` [VERIFIED: files exist]; raw-GLSL point sprites (`pointMaterial`) to TSL |
| `toCreasedNormals` | `viewer/main.ts`, `playground/main.ts` | done inside the adapter for scenes with no normals |
| `OrbitControls` (damping in viewer), fit-camera maths with `Box3`, `Sphere` | all | `drawing.orbit()`, `drawing.fit( ids, { front } )` |
| `Raycaster` (faceIndex), preview picks with `ray` and distance `before` | `editor/main.tsx:624-647`, `viewer/main.ts:268-282`, `editor/previews.ts:368` | `drawing.pick( x, y ) -> { part, face, name, distance? } \| null`; preview picks need the same GPU pass or CPU path for line and point primitives (not tested here) |
| `CSS2DRenderer`, `CSS2DObject` (shelf labels) | `editor/main.tsx:577,720-730` | `drawing.label( text, position )` |
| `setAnimationLoop` (viewer, playground) vs render-on-demand (editor `controls.addEventListener("change", render)`) | | `drawing.render()` explicit, `drawing.loop( fn )`; keep each app's schedule unchanged (speed) |
| Dispose of geometries and looks' materials | `editor/main.tsx:552` | `update`/`remove` own disposal |
| Tests importing three | `test/testSceneShelf.cjs:18`, `testEditorPreviews.cjs:14`, `testEditorScene.cjs:22` bundle `editor/geometry.ts` and `previews.ts` with esbuild plus `export * as THREE from "three"` and read the built objects | These three specs test the **old** app modules; they move to testing the adapter's output through its interface (or are retired with the old modules in the switch PR, each by its own PR). `testLayers.cjs` mentions three only as a fixture string |
| `scripts/check-page/scene-viewer.mjs` imports `three` and `three/addons` GLTFLoader and OrbitControls | its own bundle; `build.mjs` refuses any non-three import; `test/testScenePage.cjs:61-64` checks the bundle holds three.js and itself | stays as is (phase 2 D-04); the layer check names it as the one tool outside the product that may import three, with that reason |

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| PNG decode/encode, pixel diff | a new decoder | `scripts/check-page/png.mjs` (`decode`, `encode`, `diff`), extended with a rule-(a) comparison | Tested against the PNG spec (`test/testScreens.cjs`) |
| Chrome launch, DevTools session, waiting for the app | a second driver, Playwright | `launch`, `Cdp`, `openApp`, `shoot`, `watcher`, `shotsOf` in `screens.mjs` | Written in phase 2 with the stalls and the hidden-overlap issues solved |
| Speed method | a new protocol | `speed.mjs` (`thueMorse`, `balanced`, self-test) and `screens.mjs --time` | Owner-approved method (2026-12-13) |
| Backend choice and fallback | feature detection of `navigator.gpu` | `WebGPURenderer` with `forceWebGL`, and its own `getFallback` on `init()` failure | Verified to cover "gpu exists, adapter null" as well as "no gpu" |
| Environment lighting | a hand-made light | `PMREMGenerator` + `RoomEnvironment` from three | Within 5 interior levels of the old result on the bracket [VERIFIED: measured above]; glossy materials not yet measured |
| Thick lines | triangle strips by hand | `Line2NodeMaterial` via `three/addons/lines/webgpu/Line2.js` | Existing, same pixel-width semantics as `LineMaterial` [ASSUMED same look: measure] |
| Picking | a new ray tracer in the adapter | the id pass, with a Node-side triangle oracle in the test only | Occlusion-correct by construction |

**Key insight:** the risk is not API coverage; it is that the new renderer's output pipeline is deliberately different ("more correct") from the old one, and the owner's rule says the pictures must stay the same.

## Runtime State Inventory

Not a rename or migration phase; omitted. One related fact: the editor persists its document in `localStorage` and the viewer stores `verb-viewer` (the chosen example); neither stores renderer state, so `?gpu=webgl2` needs no migration.

## Common Pitfalls

### Pitfall 1: Rule (a) fails at silhouette edges because of multisample resolve order (moved to #389)
**What goes wrong:** 1,107 edge pixels differ by up to 17 levels with an unmodified WebGPURenderer. **Why:** linear half-float resolve then tone map, against per-sample tone map. **How to avoid:** the tracer PR finds a pipeline that resolves encoded values (Pattern 1) and proves it with the computed rule; the other fixes tried here failed. **Warning signs:** differences concentrated on silhouettes and the grid.

### Pitfall 2: `antialias` and the WebGL 2 backend's context (moved to #389)
**What goes wrong:** `DirectRenderPipeline` is documented as having no multisampling on the WebGL backend (12,534 pixels above 4 levels, max 76), and the default framebuffer's multisampling depends on the sample count at the moment the context is created. **How to avoid:** call `await renderer.init()` before setting `toneMapping`; test that the picture has antialiased edges (count of non-extreme edge pixels), so that "no antialias" cannot pass unnoticed.

### Pitfall 3: A pixel rule that cannot be computed the same way by two readers
**What goes wrong:** "a 1-pixel edge" and "any difference wider than a 1-pixel edge" are not defined. My measurement shows interior contour bands of 1 to 5 levels in about 4 percent of pixels; read strictly they fail. **How to avoid:** the first PR writes the definition and runs it on the tracer's pictures; OQ-1 is resolved: the strict reading is the owner's rule (D-03), so these bands must be removed at their cause (03-03's output transform), never allowed.

### Pitfall 4: BatchedMesh and the editor's per-face looks (moved to #389)
**What goes wrong:** `dress()` makes one material per style and regroups the index (`g.addGroup`). A `BatchedMesh` has one material and no groups. **How to avoid:** Pattern 4 (style by face index in the shader); until then a look part is drawn as its own mesh, not in a batch. [ASSUMED]

### Pitfall 5: WebGPURenderer is async and its readback is async (moved to #389)
**What goes wrong:** `render()` before `init()` fails; the editor's `pick()` is synchronous (called on every pointermove, returns the face at once, then lights it and re-renders); a GPU id readback is asynchronous. **How to avoid:** the adapter's `pick` returns a promise; the editor's hover handler applies the latest answer only (a counter), as it already ignores superseded replies. Speed: a 1-pixel pass per pointermove; measure.

### Pitfall 6: The watcher times WebGL draw calls (moved to #389: with WebGLRenderer the existing watcher times the adapter as it times the apps)
**What goes wrong:** `screens.mjs`'s `watcher` wraps WebGL draw calls and `finish()` to find the end of a drawing (`docs/check-pages.md`, "The time of an edit in the browser"). On the WebGPU backend there are none. **How to avoid:** the WebGL 2 backend (which uses WebGL 2 calls) is timed as today; a WebGPU timing needs `queue.onSubmittedWorkDone()` and is a separate, newer measurement, run headless on Metal or SwiftShader-Vulkan and labelled as such. [ASSUMED that the WebGL 2 backend's draw calls are all among the wrapped ones: check at the start]

### Pitfall 7: The package rule refuses `three/webgpu` (still applies in phase 3, to `three/examples/jsm/...`: the adapter imports OrbitControls, RoomEnvironment, CSS2DRenderer, Line2 and the BufferGeometryUtils by sub-path)
**What goes wrong:** in `scripts/check-layers.mjs`, a package may import by bare name only: `else if (spec != pkg) errors.push( ... "a workspace package is imported by its bare name" )` fires for every package listed in a package's `packages` row, not just workspace packages. `three/webgpu`, `three/tsl` and `three/addons/...` would all be refused as soon as `three` is listed. **How to avoid:** a small, test-covered change that applies the bare-name rule to workspace packages only (narrowing the message, widening nothing else; note it in `docs/packages.md`).

### Pitfall 8: A package under `packages/*/src` joins the coverage and strictness ratchets
**What goes wrong:** `npm run coverage` includes `packages/*/src/**` with thresholds 95/89/91 (lines, branches, functions); `ratchets` keeps the three strict flags on for each package; typed lint applies to `packages/*/src`; knip has a workspace entry for each package. A browser-only adapter driven by Chrome specs adds uncovered lines to the nightly coverage. **How to avoid:** either put the adapter outside `packages/` (Q-2 option (b): a folder such as `draw/` that the layer check names) or arrange that the Chrome-driven specs run under coverage and cover the sources (c8 reports the browser's code only if instrumented: it would not). Do not lower a threshold or add an exclude (AGENTS.md); an exclude would be a gate change in its own PR with the owner told. **Recommendation:** the planner puts this to the owner with Q-2, with the recommendation that the adapter lives outside `packages/*/src` unless the coverage question is solved. **Resolution:** the coverage question is solved by plan, so the adapter lives in `packages/draw-three` (D-25, the builder's decision): 03-03-PLAN.md hands Chrome's precise V8 coverage of the adapter's bundles to c8 with their source maps, at the unchanged thresholds, and unit-tests the GPU-free parts in Node; if the thresholds cannot be met that way, the work stops and asks. [VERIFIED: `package.json` coverage script text; `docs/packages.md` "What covers the packages"]

### Pitfall 9: `gate:fast` does not run an @slow Chrome spec when an app file changes
**What goes wrong:** `scripts/gate-fast.mjs` takes the @slow tests of a changed `src/**/X.ts` or `packages/<p>/src/**/X.ts` by file name only. A change in `editor/`, `viewer/` or `playground/` runs every untagged spec and **no** @slow spec unless the spec file itself changed. A Chrome-driven picture spec will take 3 s or more and so be `@slow`. D-10 wants the WebGL 2 half to run in the gate "whenever the change can reach drawing code". **How to avoid:** a small, stricter change to `gate-fast.mjs` (changes under `editor/`, `viewer/`, `playground/`, `scripts/check-page/` pull in the drawing specs, listed in the spec by a marker the script reads), in its own PR or task and reported to the owner. [VERIFIED: read `scripts/gate-fast.mjs` lines 120-135]

### Pitfall 10: Real Chrome in a mocha spec has no precedent here
`test/testScreens.cjs` and `testScenePage.cjs` use stand-ins, not a real Chrome. A spec that launches Chrome needs: its path (`CHROME` or the default), a fresh profile (`launch` does this), `.timeout(budget(...))` from `test/support/budget.cjs`, cleanup (`launch`'s `close` kills the helper that holds stderr), and a plain failure with the instruction if Chrome is missing: AGENTS.md forbids skipping to get green. Parallel specs: Chrome with SwiftShader uses the CPU; several Chrome specs in the mocha worker pool compete (the speed work shows how load changes timing); drawing specs should not assert times.

## Code Examples

### Backend choice and fallback (verified by running) (moved to #389)
```javascript
// Source: node_modules/three/src/renderers/webgpu/WebGPURenderer.js (r187) and the experiment in this session
import * as THREE from "three/webgpu";
const renderer = new THREE.WebGPURenderer( { antialias : true, alpha : true, forceWebGL : new URLSearchParams( location.search ).get( "gpu" ) == "webgl2" } );
await renderer.init();                       // falls back to the WebGL 2 backend by itself when requestAdapter() gives null
const backend = renderer.backend.isWebGPUBackend ? "webgpu" : "webgl2";   // what the label shows
renderer.setPixelRatio( 1 );
renderer.toneMapping = THREE.ACESFilmicToneMapping;   // after init(): see Pitfall 2
renderer.toneMappingExposure = 1.05;
```

### One bundle with addons on the same copy of three (verified by running) (moved to #389: with plain `three` and its examples every bundle already has one copy)
```javascript
// esbuild plugin used in the experiment: make a bare "three" import (from addons) the WebGPU build
const toWebgpu = { name : "three-is-webgpu", setup( b ) { b.onResolve( { filter : /^three$/ }, () => ( { path : require.resolve( "three/build/three.webgpu.js" ) } ) ); } };
```
(`three.module.js` and `three.webgpu.js` both import `three.core.js`, so classes are shared.)

### A headless WebGPU adapter with the Phase-2 flags (verified by running) (moved to #389)
```javascript
// flags: GPU_FLAGS from scripts/check-page/screens.mjs plus one more
const WEBGPU_FLAGS = [ "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--enable-unsafe-webgpu" ];   // adapter: google / swiftshader
// without --enable-unsafe-webgpu the same flags give navigator.gpu with requestAdapter() === null: three falls back to WebGL 2
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| `renderer.renderAsync()` | `await renderer.init()` then `render()` | deprecation warning seen at r187 | use the new form |
| `renderer.waitForGPU()` | removed (error in r187) | | do not use; read back instead |
| `WebGLRenderer` tone mapping in the fragment | separate output pass on a half-float target in WebGPURenderer | r17x onward | cause of the edge differences |
| `LineMaterial` (raw GLSL) | `Line2NodeMaterial` via `lines/webgpu/*` | r17x | previews' lines move to it |
| `onBeforeCompile` | TSL nodes (`colorNode`, `roughnessNode`, `outputNode`) | | looks to TSL |

**Deprecated/outdated:** `getColorBufferType()` renamed `getOutputBufferType()` (r182).

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | headless-gl cannot run the WebGPURenderer WebGL 2 backend and has no multisampling (from #169's text, not tested) | Alternatives, #169 | Low: the choice stays Chrome; the issue's own list already disqualifies it for multisampled pictures |
| A2 | The 9,375 pixels at exactly 4 levels (antialias off) are the translucent grid blended in linear instead of encoded space | Measured, point 3 | Medium: if they are shading, interior parity is harder |
| A3 | BatchedMesh has one material and no groups, so looks need Pattern 4 | Pitfall 4 | Medium: the batching PR's size |
| A4 | Relative-to-eye drawing does not change pixels beyond rule (a): three multiplies model and view matrices in JavaScript doubles per object before upload; vertices are float32 either way; at the editor's scale (mm, within 1e4) float32 error is ~1e-3 mm, far below a pixel | Eye-relative section | Low-Medium: unmeasured; test by drawing a part at 1e5 mm |
| A5 | The WebGL 2 backend's draw calls are all among those `watcher` wraps | Pitfall 6 | Medium: first-picture and frame times would be missed |
| A6 | Glossy looks (clearcoat, roughness 0.15) will differ from today by more than the bracket's matte material did | Measured | High: not rendered; the amphora and cup parts are dumped but untested |
| A7 | `LineDashedNodeMaterial`, `PointsNodeMaterial` size attenuation off, and `Line2NodeMaterial` reproduce today's line and point looks | Inventory | Medium |
| A8 | Speed: WebGPURenderer's extra full-screen output pass and half-float target, node-graph shader building at first use, async init, and +360 KB bundle make slower first pictures and slower frames under SwiftShader likely | Speed | High: D-23 forbids accepting a slowdown; measure in the first PR |
| A9 | `?gpu=webgl2` needs no persistent state | Runtime State | Low |

## Open Questions (RESOLVED)

1. **OQ-1 (for the owner, with numbers from the tracer): are faint differences inside faces allowed?** Rule (a) reads "no pixel may differ by more than 4 levels, and a differing pixel is allowed only on a 1-pixel edge", and "any difference wider than a 1-pixel edge fails". On the bracket, with antialiasing off, 12,624 pixels differ by at most 6 levels, 9,375 of them by exactly 4; many are inside faces or along grid lines. Options: (a) read strictly: any difference off a 1-pixel edge fails, even 1 level; (b) read as: no pixel above 4 levels anywhere, and faint differences (1 to 4 levels) listed, with the ones wider than a 1-pixel edge listed apart. **Recommendation:** (b), no pixel above 4 levels anywhere, the number of pixels differing at all listed per sample, and a 1-pixel edge defined as below. The tracer PR reports the counts under both readings so the owner decides on data.
   **Resolution:** resolved: strict, the owner's rule (D-03, issuecomment-7679926338: no pixel past 4 levels, a differing pixel only on a 1-pixel edge; faint edge differences listed, not hidden). compareRule's verdict is strict only and it lists the faint edge pixels (03-01-PLAN.md PD-2); if 03-03 cannot meet it, the work stops and asks the owner with the table (03-03-PLAN.md Task 3), and the rule is never loosened.
2. **Can rule (a) be met at all with WebGPURenderer?** Unknown: the first PR answers it. If not, "the work stops and asks" (the owner's option (b) text) rather than loosening the rule.
   **Resolution:** answered by 03-03-PLAN.md (the output-transform task and its checkpoint) and stop condition 1 in 03-01-PLAN.md's conventions: the rule is never loosened by the work.
3. **Frame time and first picture:** unmeasured; the first PR gives the "before" on main.
   **Resolution:** 03-01-PLAN.md Task 3 builds `--draw` (first picture, frame time while turning) and records the before rows of every sample on main (PD-9).
4. **Who runs the nightly coverage for browser-only code?** (Pitfall 8) goes with the package decision (D-25).
   **Resolution:** 03-03-PLAN.md's coverage task: the browser's V8 coverage is handed to c8 under `npm run coverage` (nightly, gate:full), with no threshold lowered and no exclusion; if that cannot work, the work stops and asks (stop condition 4); every later PR's ship task runs the coverage check (D-25).
5. **A frozen reference for "before" after the old code is gone.** See comparison design below; the owner's discretion item, recommendation given.
   **Resolution:** 03-01-PLAN.md PD-3: the frozen legacy reference `packages/draw-three/test/legacy-reference.mjs` (03-03-PLAN.md, grown in 03-04-PLAN.md), proven faithful by 0 differing pixels against main's real app for each part it copies (W4 in 03-04 to 03-07), and main re-rendered in the same run for the check pages.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Node | everything | yes | 24.21.0 | |
| Google Chrome | headless pictures, WebGPU probe | yes | 159.0.8154.58 at `/Applications/Google Chrome.app` | `CHROME` variable; none if absent (spec fails with instruction) |
| WebGPU adapter, headless, Metal | WebGPU half on the real GPU | yes (Apple M5, `metal-3`) | | |
| WebGPU adapter, headless, SwiftShader-Vulkan | WebGPU half, machine independent | yes with `--enable-unsafe-webgpu` added to `GPU_FLAGS` | | |
| esbuild | bundling | yes | ^0.28.2 | |
| headless-gl, Playwright | not needed | not installed | | not recommended |
| CI | none (no `.github/workflows`) | no | | gates run on the owner's Mac |

**Missing dependencies with no fallback:** none.

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | mocha ^10.6.0 with should ^13, specs `test/*.cjs` and `packages/*/test/*.cjs`; no browser test framework |
| Config file | `.mocharc.cjs` (parallel, `forbid-only`, timeout `budget(20000)`) |
| Quick run command | `npm run build && npx mocha --no-config --timeout 120000 test/<spec>.cjs -g "<name>"` (or `packages/draw-three/test/<spec>.cjs`) |
| Full suite command | `npm run gate:fast` before a push; `npm run gate:full` nightly |

### The comparison design (Q7)
- **Where both renderers meet in one run:** each of the two builds is a page; `screens.mjs --before <root>` already shoots both in one run in alternating order on one Chrome. During the phase the base build (main, old drawing) and the branch build (adapter) are two worktrees, as `docs/check-pages.md` "Making one" step 2.
- **Rule (a), computed.** Add to `png.mjs` a function `compareRule( before, after, { levels: 4 } )` returning: `over` (pixels with a channel above 4, always failing), `faint` (pixels differing by 1 to 4, listed with positions), `edgeOnly`/`interior` split, and the picture of the failing pixels circled. **Definition of a 1-pixel edge (proposal):** a pixel is an edge pixel when, in the *before* picture, the largest channel step to any of its 8 neighbours is at least `EDGE_STEP` (try 24: my experiment's value); an allowed faint difference is one on an edge pixel or on a pixel 8-adjacent to one (a band of width 3 at most around a contour). Anything else that differs is "wider than a 1-pixel edge" (counted; fatal: OQ-1 is resolved strict, the owner's rule, D-03; faint edge differences are still listed). Tested like `png.mjs` today: hand-made pictures with a known edge, a 2-pixel-wide difference, a 5-level pixel, and a flat faint region. The thresholds are named constants stated in the test.
- **"Before" after the old drawing is deleted.** Recommendation: (1) on PR check pages, the base build re-rendered in the same run (existing `--before`), as long as the old code exists on a base commit; the last PR to compare against old code is the switching PR, whose "before" is main before it. (2) For the gate, keep a **small frozen legacy reference page**, `test/fixtures/draw/legacy-reference.mjs` (planned since the narrowing at `packages/draw-three/test/legacy-reference.mjs`, a frozen copy of main's drawing for each app, 03-03 and 03-04): about 100 lines that draw the plain studio look and the looks of a fixture set with the old three.js `WebGLRenderer` and `MeshStandardMaterial` (the editor's exact settings), bundled by the spec, named in the layer check as a second tool outside the product that may import three, with the reason "frozen reference of the pre-adapter drawing". The spec renders old and new in the same Chrome in the same run: no stored pictures, no Chrome-version drift. Stored PNG references are not recommended (they would fail with every Chrome update on the owner's Mac, which updates itself; a refresh procedure would train people to refresh). The owner may prefer stored references: that is his discretion item, not a research fact.
- **The WebGPU half.** Not rule (a) (measured: 34 to 40 levels from the old picture, 6,000+ pixels above 4). It is checked as: (i) the page draws with the adapter reporting `webgpu` (the label's data) on `GPU_FLAGS + --enable-unsafe-webgpu`; (ii) no console error; (iii) picking gives the same face names as on WebGL 2 at the same pixels; (iv) the picture is within a **stated looser tolerance of the WebGL 2 picture of the same adapter** (a mean-absolute-difference and a share of pixels above a level, to be set from the first runs and written in the test), and equal to itself on a second run; (v) on the owner's side, the two-tab look (D-04). Where it runs: headless on SwiftShader-Vulkan in a separate command (not the pre-push hook), and on Metal by flag `--webgpu-metal`. Nothing says it is pixel-equal to the old drawing.

### Phase Requirements → Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| DRW-01 | three imported only by the adapter and two named tools; a three import elsewhere (app, test, script) is refused | spec on a temp tree, as `testLayers.cjs` does, plus the real tree | `npx mocha --no-config test/testLayers.cjs` and `npm run layers` | extend `test/testLayers.cjs`: Wave 0 |
| DRW-02 | put a scene; update mesh, transform, look, visibility; sections; camera; pick; render to image, each by a numeric check on the image or the pick | Chrome spec | `npx mocha --no-config --timeout 120000 packages/draw-three/test/testDraw.cjs` | no: Wave 0 |
| DRW-03 | WebGPURenderer with TSL looks, zebra, curvature, face-id; every look combination compiles (8 layers, each motif) with no console error | Chrome spec | same spec, `-g "looks"` | no: Wave 0 |
| DRW-04 | batches share a draw; eye-relative drawing of a part at 1e5 mm equals the part at the origin within rule (a); every face on a fixture picks to the oracle's name | Chrome spec with a Node-side oracle | `-g "pick"`, `-g "eye"` | no: Wave 0 |
| DRW-05 | an add-on of plain data (D-26), from a file with no three.js import, appears in the image; adapter files unchanged by it; `ThreeException` named as the exception and refused by default | Chrome spec + source check | `packages/draw-three/test/testDrawAddOns.cjs`, `npm run layers` | no: Wave 0 |
| DRW-06 | every editor sample, viewer example, playground sample: rule (a) old vs new | `screens.mjs --before` with `compareRule`; spec on the smaller frozen fixtures | `node scripts/check-page/screens.mjs --app editor,viewer --root . --before "$BEFORE" --repeat 3 --out shots` and the spec | no: Wave 0 |
| DRW-07 | the same pages with `?gpu=webgl2` (and with no adapter) pass the same comparison | same, with `GPU_FLAGS` (no adapter) and `?gpu=webgl2` | same | no |
| DRW-08 | #169 answered in a doc with the five answers, check chosen | doc plus `gh issue comment` or close; the probe script's output kept | `node scripts/check-page/gpu-probe.mjs` (new) | no |
| DRW-09 | each half states where it runs; the WebGPU half's command and flags | doc + spec naming the flags; the page says what ran | `npm run gate:fast`; the WebGPU command | no |

### Sampling Rate
- **Per task commit:** the one spec being built, `-g` filtered.
- **Per wave merge:** `npm run gate:fast`.
- **Phase gate:** the full suite green, `npm run gate:full` green on main the following night, check pages with the rule-(a) table, the speed rows (self-test first, 21 pairs) and the pick list.

### Wave 0 Gaps
- [ ] `scripts/check-page/png.mjs`: `compareRule` and its tests in `test/testScreens.cjs`
- [ ] `scripts/check-page/gpu-probe.mjs` (the probe used here, kept) and a doc `docs/research/headless-render.md` (the #169 answer)
- [ ] a Chrome-driving mocha spec and its helper in `test/support/` (launch with `screens.mjs`'s `launch`, bundle a fixture page with esbuild, take a picture, close)
- [ ] `scripts/check-layers.mjs` reads `editor/`, `viewer/`, `playground/`, `scripts/`, `test/` with named exceptions, and its tests
- [ ] `scripts/gate-fast.mjs`: drawing-affecting paths pull the drawing specs (Pitfall 9)
- [ ] `screens.mjs`: time to the first picture and frame time while turning, with a self-test (see Speed)

## Security Domain

Security enforcement is not set to false in the config that I read (I did not open `.planning/config.json`; treat as enabled).

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication / V3 Session / V4 Access Control | no | no accounts or sessions |
| V5 Input Validation | yes | the adapter draws data from `Scenes.parts` (validated by `Scenes.part`/schema in phase 2); a `ScenePart` with a face index beyond `names` or non-finite positions must be refused before upload, not drawn |
| V6 Cryptography | no | none |
| V12 Files and resources / V14 Configuration | partly | the check driver: Chrome opens only `file://` pages with `http(s)` requests failed (existing); `--enable-unsafe-webgpu` and `--enable-unsafe-swiftshader` are for the pinned local pages only, never for general browsing |

### Known Threat Patterns for this stack

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Script-injected text in labels (`CSS2DObject` takes a DOM element) | Tampering | set `textContent`, never markup (as `editor/main.tsx` does) |
| Debugging port left open by the driver | Information disclosure | bound to 127.0.0.1, fresh profile, closed in `finally` (existing `launch`) |
| `</script>` inside an inlined bundle | Tampering | the build scripts already escape it |

## Speed (Q9)

**What exists** [VERIFIED: read]: `scripts/check-page/speed.mjs` (Node edit times; `thueMorse`, `balanced`, self-test `SELF_TEST_TOL` 3%); `screens.mjs --time N` (browser edit to the end of the first WebGL draw after the reply, `finish()`, Thue-Morse order, `TIME_WARMUPS` 2, self-test on the quickest sample, window of the other build minimised). 21 pairs of fresh processes and `--predictable-gc-schedule` are the Node method (`docs/check-pages.md`).
**What must be added (D-15, in the first PR):** (1) **time to the first picture:** from `Page.navigate` (use `performance.timeOrigin`, so the page's own clock) to the end of the first draw after the sample's result, per sample, per build, 21 fresh browsers each in the Thue-Morse order, with a self-test (the after build against itself); (2) **frame time while turning:** after the first picture, `Input.dispatchMouseEvent` drags on the canvas for a fixed path (OrbitControls reads pointer events), the page records `requestAnimationFrame` intervals and, per frame, the render call's JavaScript time and the time to `gl.finish()`; the editor renders on `change` events, so measure per rendered frame, not per animation frame. Both under SwiftShader (CPU: it measures the whole draw cost) and a JS-side figure that is not dominated by rasterisation. (3) the same on the WebGPU backend as a **separate, labelled** table (headless Metal, `queue.onSubmittedWorkDone()`), not mixed in the WebGL 2 verdict. Run on main before any drawing change (the "before"), with the machine quiet (an agent asked in this session for no heavy work while speed tables ran; the plans must say "run alone").
**Speed risks to name** (all [ASSUMED] except the bundle size): the output pass and half-float intermediate target (a full-screen pass plus roughly double the fill under a CPU rasteriser); WebGPURenderer builds shaders from node graphs in JavaScript at first use of each material and geometry layout (first picture, and each new look combination); async `init()` and pipeline creation; +360 KB (+49%) minified on the experiment's bundle, more parse and compile time for a file embedded in HTML; PMREM generation is a node-based implementation in the WebGPU build; the id pass per pointermove; WebGL 2 backend overhead against `WebGLRenderer`'s tuned state cache. Per D-23 none of these is accepted: each slower row is traced to its cause.

## Layer check and package location (Q10)

[VERIFIED: read `scripts/check-layers.mjs`, `docs/packages.md`, `test/testLayers.cjs`]
- The script walks `src/` and `packages/<name>/src` only. To cover `editor/`, `viewer/`, `playground/`, `scripts/`, `test/` it needs a third walk with a rule: *a module imports `three` or any `three/...` only if it is in the adapter or in a short named list* (`scripts/check-page/scene-viewer.mjs`, the frozen legacy reference; reason written beside each). It already parses with TypeScript (`.ts`, `.tsx`, `.mts`, `.cts`); `.mjs`, `.cjs` and `.js` are skipped by `files()` and must be added to the extensions for the new walk (a `require( "three" )` in a spec bundles string would be read as a string, not an import, by the parser: only real imports count; the specs bundle editor modules with a `stdin` string, which the checker does not read, and those specs disappear or change anyway). `test/` specs call `require` on built files; check that no spec `require`s three directly.
- Staging: the new walk starts with the apps in an explicit "not yet moved" list (`editor/`, `viewer/`, `playground/`) that each switching PR shrinks, and the check fails if a listed file no longer imports three (so the list cannot rot). Narrowing only.
- Tests: `test/testLayers.cjs` builds temp trees and runs the script; add cases for `editor/x.ts`, `viewer/y.ts`, `scripts/z.mjs`, `test/w.cjs` importing `three`, `three/webgpu`, `three/addons/...` (refused), and the named exceptions (accepted), and a case that the "not yet moved" list holds only files that import three.
- The package rule for the adapter's `three/...` sub-paths: Pitfall 7.
- Apps import the adapter by name (`@nurbs-ts/draw-three`, D-25). `editor/tsconfig.json` uses `moduleResolution: Bundler`, no `paths`; `npm install` links the workspace package into `node_modules/@nurbs-ts/`; esbuild resolves it through its `exports` (`dist/index.js`), so **`tsc -b packages/draw-three` must run before an app build**: add it beside `build`'s `tsc -b packages/constraints packages/sketch` (in `package.json`'s `build` script) and the `apps` script's order. Alternative (Q-2 (b)): a folder imported by relative path, no build step, and typed by the editor's tsconfig include list.
- Apps are not type-checked by `npm run typecheck` (it checks `src` and the packages); the editor has its own `editor/tsconfig.json` with `noEmit`. [VERIFIED: package.json `typecheck`, `editor/tsconfig.json`] Where the editor's typecheck runs is not clear from what I read: the planner should find it before moving code.
- `docs/packages.md` must say: the adapter row (what it holds, what it may import: `three` only, and `@nurbs-ts` packages by name, not `src/`), that three.js is imported by the adapter, the legacy reference and the scene-viewer only, and the narrowing of the bare-name rule. Add a "Changes to the table, recorded" bullet, as the previous phases did.
- `docs/research/viewers.md` §4 names `packages/draw-three`; this phase does not edit `docs/roadmap.md` (the owner's rule).

## #169's five questions, answered for this repository

1. **Does three r187 run on headless-gl?** `WebGLRenderer` requires WebGL 2 (three r163 onward, from #169); headless-gl's WebGL 2 is opt-in and untested against the 2.0 suite (#169's text). `WebGPURenderer`'s WebGL 2 backend creates its own canvas and context (`domElement.getContext("webgl2")`, `WebGLBackend.js:227`, and a `context` option exists at line 227) and uses half-float colour buffers and multisampled render targets, which headless-gl does not offer (no antialiasing, per #169). **Not run** (the brief forbids installing it); verdict from documentation: no. [ASSUMED for the specifics]
2. **Can the viewer be drawn outside the page?** Yes, through the adapter and headless Chrome: the adapter takes a host element and a scene, not React state; the check pages already run the real apps headless. A Node-side drawing is not needed.
3. **Deterministic?** Yes on one machine: 0 differing pixels between two runs for `WebGLRenderer`, WebGPURenderer WebGL 2, and WebGPURenderer WebGPU on SwiftShader and on Metal [VERIFIED]. Across adapters no: SwiftShader against Metal differ by up to 34 levels for the old renderer, 37 for the new on WebGPU [VERIFIED]. So references (if any) are per adapter; the pinned one is SwiftShader WebGL 2 (CPU, same on every Mac with that Chrome; a Chrome update can change it: hence same-run comparisons, not stored pictures).
4. **Cost.** Install: nothing (Chrome already installed; no package). Per picture: from `docs/check-pages.md`, every editor sample takes under 10 s headless except the pottery shelf, 3 to 6 minutes, and the vase about 5.5 s of which most is the engine; a small adapter fixture picture in my experiment took roughly 1 to 2 s including a fresh Chrome (loaded machine: indicative only). 0 install steps for the owner against a native dependency with install scripts for headless-gl.
5. **Against Playwright.** Playwright adds a package and a browser download; the repository's own driver (DevTools over Node's WebSocket, no package) already does the job and ran here. **Pick: headless Google Chrome with SwiftShader, driven by `screens.mjs`'s `launch`.** The #169 PR answers each point in `docs/research/headless-render.md` and closes #169, or comments with the result (the owner's decision of 2026-11-30).

## Proposed split into PRs (Q11) (replaced by 03-CONTEXT.md D-34: four PRs after the narrowing)

Each PR: own branch and worktree, `gate:fast`, fresh review, a check page, the speed rows where drawing is touched. Sizes: S (under 300 changed lines), M (300 to 800), L (800 to 1500).

| # | PR | Delivers | Early unknowns it answers | Size |
|---|----|----------|---------------------------|------|
| 1 | **Measure and decide (#169)** | `docs/research/headless-render.md`; `gpu-probe.mjs` and the WebGPU flags (DRW-08, DRW-09); `png.mjs` `compareRule` with tests and the edge definition; `screens.mjs` first-picture and frame-time-while-turning with self-test; the "before" numbers on main; #169 closed or commented | Speed method exists before any drawing change (D-15); headless WebGPU answered (D-05); the rule is computable | M |
| 2 | **Tracer: one sample through the adapter on SwiftShader WebGL 2** | adapter skeleton in its home (D-25), `createDrawing`, put a scene, render to an image, `forceWebGL`; frozen legacy reference page; the bracket within rule (a); Pitfalls 1, 2 and 7 settled; layer check extended with the "not yet moved" list | **Can WebGPURenderer meet rule (a)?** If not, STOP and ask the owner with the table; first-picture and frame-time row for the one sample; bundle size of an app-sized adapter | M (L if the parity pipeline is hard) |
| 3 | **Parts and looks** | `BatchedMesh` store, update mesh/transform/look/visibility, sections, camera, eye-relative matrices, TSL looks, face-lit as uniform, registration call (DRW-05) | glossy looks parity (A6), batching with looks (A3), eye-relative at 1e5 mm (A4) | L |
| 4 | **Picking and previews' primitives** | face-id pass and `pick` with the Node oracle on every face of the bracket and a looks fixture (D-06, criterion 6); Line2 node material, points; labels; orbit; `gate-fast.mjs` rule (Pitfall 9) | GPU id buffer on both backends; pointermove cost; line looks (A7) | M to L |
| 5 | **The editor switches** | editor (and its previews) on the adapter; `?gpu=webgl2` and `?gpu=webgpu` with the label (D-24); the 12 editor samples at rule (a); the pick list; speed rows; the editor's "not yet moved" entry removed; the three old three-importing specs replaced | 12 samples, the pottery shelf with 73 parts (batching and time) | L |
| 6 | **The viewer and the playground switch, and closing** | zebra, isophotes, curvature fields in TSL; viewer examples and playground at rule (a); shadows decision; "not yet moved" list empty; the WebGPU half documented; `Fixes #195` | analysis shaders parity, playground shadows | L |

The editor and viewer switch only in PRs 5 and 6, when the pictures pass (D-13). PRs 1 and 2 hold every risk the owner cannot see: the rule, headless WebGPU, speed method, pixel parity.

## Sources

### Primary (HIGH confidence)
- Run here: headless Chrome 159.0.8154.58 probes and renders (scripts in the scratch folder `research-03/`)
- `node_modules/three/src/renderers/common/Renderer.js` (init, fallback, `_getFrameBufferTarget`, `currentSamples`, `readRenderTargetPixelsAsync`), `webgpu/WebGPURenderer.js`, `common/DirectRenderPipeline.js`, `webgl-fallback/WebGLBackend.js:221-227`, `build/three.tsl.js` exports
- Repository files: `scripts/check-page/screens.mjs`, `png.mjs`, `scene-viewer.mjs`, `scripts/check-layers.mjs`, `scripts/gate-fast.mjs`, `docs/check-pages.md`, `docs/packages.md`, `docs/research/viewers.md`, `test/README.md`, `package.json`, `editor/*.ts(x)`, `viewer/main.ts`, `playground/main.ts`
- GitHub #195 (comments of 2026-11-30 and 2026-12-13) and #169

### Secondary (MEDIUM confidence)
- #169's description of headless-gl (the issue's own list, not checked against the project)

### Tertiary (LOW confidence)
- Speed risks and BatchedMesh limits (A3, A8): reasoning from the sources, not measured

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH (no new package; versions read)
- Headless facts (WebGPU probe, determinism, fallback): HIGH (run here)
- Pixel parity: MEDIUM (one sample, one matte material; mechanism read; fix not found)
- Architecture, picking, batching, TSL ports, speed: MEDIUM-LOW (read, not run)

**Research date:** 2026-12-13
**Valid until:** about 14 days (three.js and Chrome move fast; re-run the probe table if Chrome updates)

## Project Constraints (from CLAUDE.md and AGENTS.md)

- `npm run gate:fast` before every push; `npm run gate:full` nightly; report real counts; never skip, disable or loosen a test, gate or hook; never `--no-verify`.
- Ratchets only move one way: TypeScript strictness flags (a package turns on the three strict flags), lint warning cap 50 (may go down), coverage thresholds (may go up), layering (narrow freely, widen with a note in `docs/packages.md`). No `eslint-disable`, `@ts-ignore`, `as any`, `.only`, `.skip`.
- New behaviour has a test that states a property and checks it numerically; public API has TSDoc; `docs/` updated when layering or limits change; known limits written down.
- Exact geometry first; imports point down; no `Math.random` in `src/`; tolerances named; null as `T | null`; unused parameters start with `_`; adding a runtime dependency needs a reason in the PR.
- The owner checks behaviour, not code: the issue has "How you'll check it" (approved), and each PR links a check page from `npm run check-page` with before/after pictures, numbers highlighted, what was not checked, gate counts and the reviewer's verdict.
- Stop and ask on: a recorded owner decision being gone against, shared-code changes, or going past twice an estimate. One question, one line, `needs-author`.
- One writer per job and branch; an agent never merges; commits name the issue; `Co-Authored-By` and `Claude-Session` trailers.
- Do not change a gate, a hook, CI or `AGENTS.md` as a side effect of another task (the `gate-fast.mjs` and layer-check changes above are their own tasks, reported).
