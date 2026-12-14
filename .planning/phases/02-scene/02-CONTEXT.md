# Phase 2: Scene - Context

**Gathered:** 2026-12-10
**Status:** Ready for planning
**Source:** PRD express path. The PRD is the owner's decision of 2026-12-10 on #194
(https://github.com/smor/nurbs-ts/issues/194#issuecomment-7597849387), with #194's own text and the phase's
requirements. The owner said "Go with 2" and approved the check in words on 2026-12-10, which starts the phase
(ROADMAP.md, "How phases land").

<domain>
## Phase Boundary

What is shown is described once, as a plain-data scene that the engine emits and that every app reads. Each part
carries its mesh as transferable arrays, one face name per triangle, the tessellation's exact normals, edges and seams
as polylines, a look and a transform. The editor and the viewer draw from the scene instead of building their own
descriptions, with no visible change. The drawing code itself (one adapter for every app, WebGPU) is phase 3 (#195),
not this phase.

</domain>

<decisions>
## Implementation Decisions

### How the owner checks the phase (the owner's decision, 2026-12-10, #194)
- **D-01:** Every PR of the phase has its own check page (`docs/check-pages.md`), and each page shows the part of the check below that its PR delivers.
- **D-02:** No visible change: before-and-after screenshots of the editor and the viewer on every sample, with the computed pixel difference under each pair, which must be 0.
- **D-03:** The headless screenshots are made reliable first. (Seen on 2026-12-10: headless Chrome with SwiftShader stopped drawing the 3D view for every page, including one that had rendered earlier that day; the view stayed on "Building…".)
- **D-04:** The scene alone is enough: a small stand-alone viewer on the page opens only a scene file, with no nurbs-ts code. It draws the part with its edges and shows a face's name when the pointer is over it.
- **D-05:** A table for every sample and fixture: one face name per triangle, normals bit-equal, and a save-and-reload round trip that returns every number bit for bit. Each is a ✓ or a ✗ with the reason.
- **D-06:** A downloadable scene (the vase): its JSON plus its binary buffer, as glTF stores them.
- **D-07:** Speed: for every sample, the time from an edit to the redrawn picture, before and after, and the share spent building the scene. Building the scene adds at most 5% to any sample's time. A sample over 5% means the PR is not ready.
- **D-08:** A test checks that no large array is copied: arrays are transferred, not cloned.
- **D-09:** That the scene imports no framework is checked by `npm run layers` in the gate.

### How the phase lands (the owner's decision, 2026-12-10, #194)
- **D-10:** About three PRs to main, each from its own short branch made from main: (1) the format, the round trip, the table and the stand-alone viewer; (2) the engine emitting scenes; (3) the editor and the viewer drawing from them, with the 0-pixel pictures. #254 (milestone 5) builds on this through SCN-03.

### Why the scene is cheap (told to the owner on 2026-12-10 when they asked whether the scene could make processing slow; their "Yes" to the check rests on it)
- **D-11:** Large arrays are handed over from the engine's worker to the page as transferable buffers, not copied.
- **D-12:** Face names are not stored as text for every triangle: each part lists its names once, and each triangle holds a small integer index into that list. (One index per triangle, so the count of face-name entries equals the number of triangles.)

### Scope (from #194, REQUIREMENTS.md and ROADMAP.md)
- **D-13:** The scene extends `Inspect`'s `View` (SCN-01).
- **D-14:** Large arrays stay out of the JSON, as buffers and typed views, as glTF does (SCN-02).
- **D-15:** Extra fields pass through untouched (SCN-03). #254 (milestone 5) will add exact data (Bézier patches, trims, u, v per vertex) to the scene and relies on this.
- **D-16:** The scene has no framework and sits in the library's plain-data layers (SCN-04).
- **D-17:** The engine emits scenes, and the editor and the viewer read them (SCN-05).
- **D-18:** A schema or TypeScript types document the scene, and a test round-trips one (SCN-06).
- **D-19:** "No visible change" means the editor and the viewer show the existing fixtures exactly as before (ROADMAP.md, "Milestone closing test").

### The scene's format and home (the owner's decision, 2026-12-10, #194 issuecomment-7600426552)
- **D-20:** The scene **is glTF 2.0** itself, not a format of our own: parts are glTF meshes on nodes (float32 positions and the exact normals, bit-equal; edges and seams as line primitives; looks as materials; the transform on the node), JSON plus binary buffers with buffer views and accessors. In memory between the worker and the page, the buffers are transferred (D-11). Because glTF attributes are per vertex, a part's vertices are split per face (the form the editor already builds for drawing) so each triangle keeps its exact normals and its face.
- **D-21:** Face names: one face index per triangle into a per-part list of names (D-12), carried with `EXT_mesh_features` (feature IDs) or `extras`; the plan picks one and says why. Unknown fields pass through in `extras` and `extensions` (D-15).
- **D-22:** Every fixture's scene passes the Khronos glTF Validator with no errors, and the downloadable vase (D-06) is a `.glb` (or `.gltf` plus `.bin`) that opens in any glTF viewer. The stand-alone viewer (D-04) may be any glTF viewer that loads no nurbs-ts code.
- **D-23:** The scene's code lives in a **new `scene` layer** underneath the engine and the apps (it imports no other layer but what plain data needs), recorded in `docs/packages.md`.
- **D-24:** Exact NURBS data is not in this phase. It comes in milestone 5 (#254) following Khronos's proposed `KHR_brep` (https://github.com/KhronosGroup/glTF/pull/2763, draft of 2026-12-08). This phase only keeps the room for it (D-15).

### Claude's Discretion
- How our parts, names and looks map onto glTF objects (within D-20 to D-22), and the file names inside the `scene` layer.
- How the engine's protocol carries a scene (a new reply, or an extension of the current one), as long as every reply field the apps read today is kept until they no longer read it.
- How the headless screenshots are made reliable (D-03), and which tool drives the browser.
- How the edit-to-redraw time and the scene's share of it are measured so that 5% is a real signal and not noise (D-07).
- What the stand-alone viewer is built with (D-04), as long as it loads no nurbs-ts code and works offline on a check page.
- How the three PRs split the work within D-10.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### The phase and its owner's decisions
- `.planning/ROADMAP.md` — Phase 2 (goal, success criteria), "Milestone closing test", "How phases land"
- `.planning/REQUIREMENTS.md` — SCN-01 to SCN-06
- GitHub #194 and its comment https://github.com/smor/nurbs-ts/issues/194#issuecomment-7597849387 — the approved check (`gh issue view 194 --comments`)
- `AGENTS.md`, `CLAUDE.md` — definition of done, ratchets, layers, determinism, numerics

### Design research
- `docs/research/viewers.md` — §4 "Scene" and "Drawing" (what the scene holds and why)
- `docs/architecture.md`, `docs/packages.md` — layers and package boundaries; `scripts/check-layers.mjs` enforces them

### What draws today
- `src/view/Inspect.ts` — `View`, `ViewLayer`, `ViewItem`, `IndexedLayer` (what the scene extends); `test/testInspect.cjs`
- `src/engine/Protocol.ts`, `src/engine/Engine.ts`, `src/engine/Client.ts`, `src/engine/Meshes.ts` — the engine and its replies (phase 1)
- `editor/worker.ts`, `editor/main.tsx`, `editor/previews.ts`, `editor/looks.ts` — the editor's side (three.js lives in `main.tsx`, `previews.ts`, `looks.ts`)
- `viewer/main.ts`, `viewer/worker.ts`, `viewer/examples.ts`, `viewer/build.mjs` — the viewer's side

### Baselines and checks
- `test/support/engineHash.cjs`, `test/fixtures/engine-meshes.json`, `test/testEngine.cjs` — every fixture's meshes, recorded and compared byte for byte
- `test/support/budget.cjs` — time budgets for slow suites
- `docs/check-pages.md`, `scripts/check-page/build.mjs`, `scripts/check-page/data.mjs`, `scripts/check-page/page.html` — how check pages are built
- GitHub #169 — the headless check for what the editor draws (open, milestone 1)

### Neighbours
- GitHub #195 — phase 3, the drawing adapter that will draw the scene
- GitHub #254 — milestone 5, exact data carried in the scene (relies on SCN-03)

</canonical_refs>

<specifics>
## Specific Ideas

- The downloadable example is the vase sample (D-06).
- The check page's speed table lists every sample with its time before, after, and the scene's share (D-07).
- Gate: `npm run gate:fast` before every push, with real counts. Under `--parallel`, a failing should.js assertion hangs the gate (#272, #273): run a failing spec alone with `npx mocha --no-config --no-parallel`.

</specifics>

<deferred>
## Deferred Ideas

- Exact NURBS data in the glTF scene through `KHR_brep`: #254, milestone 5 (D-24).

- Curves, points, planes and frames, section planes, exploded steps, measurements, annotations and camera views in the scene: #194 lists them as later.
- Exact data in the scene (Bézier patches, trims, u, v per vertex): #254, milestone 5.
- One drawing adapter for every app, on WebGPU with a WebGL 2 fallback: phase 3, #195.

</deferred>

---

*Phase: 02-scene*
*Context gathered: 2026-12-10 via PRD express path (the owner's decision on #194)*
