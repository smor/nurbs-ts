# Roadmap: nurbs-ts

## Milestones

- 🚧 **v1.0 One engine, one view** - Phases 1-7 (GitHub milestone 1, in progress)

## Overview

Milestone 1 of `docs/roadmap.md` (agreed 30 November 2026), one phase per GitHub issue. The engine leaves the editor and
becomes a module with a typed protocol (#193). It emits one plain-data scene (#194), which a single three.js adapter
draws for the editor, the viewer and the playground (#195; narrowed by the owner on 2026-12-14 to today's WebGL renderer, WebGPU in #389). In parallel, the graph gains typed wires (#175) and seeded random nodes (#177),
parts get materials and weights (#196), and sequential Boolean differences stop doubling in time per cut (#66). Every result
stays exact, deterministic and manifold. `docs/roadmap.md` stays the record; this file only follows it.

## Execution tracks

The platform and the wires run in parallel (roadmap decision "Milestone 1: the platform and the wires in parallel"; the
owner's decision, 2026-11-30).

| Track | Phases | Order |
|---|---|---|
| Platform | 1 Engine package (#193), 2 Scene (#194), 3 Drawing adapter (#195) | 1, then 2, then 3: the engine emits the scene, and the adapter draws the scene |
| Wires | 4 Wire types (#175), 5 Seeds and random generator (#177) | No dependencies. Runs alongside the platform track; 4 and 5 can also run at the same time |
| Product data | 6 Materials library (#196) | No dependencies, can run at any time |
| Kernel | 7 BVH classification for Booleans (#66) | No dependencies, can run at any time |

Phase numbers are labels, not an order: only 1, 2 and 3 must land in sequence.

Code shared across tracks. Whichever PR lands second rebases onto the first; neither waits for the other:

- Phases 1 and 4: curve and point previews come from the worker. Once Phase 1 has landed, they go through the engine protocol.
- Phases 3 and 4: wire previews are drawn by whatever drawing code is on main. Once Phase 3 has landed, that is the adapter.
- Phases 3 and 6: the adapter's look shaders draw `look/material`. Phase 6 changes what a look's material refers to (a
  library id), not how it is drawn.
- Phases 4 and 5: the seed ports of Phase 5's nodes use the port types on main when Phase 5 lands.

## Phases

- [x] **Phase 1: Engine package** - The graph worker and its typed protocol move out of the editor into an engine module (#193; PR #221, merged 2026-12-02)
- [x] **Phase 2: Scene** - One plain-data scene, emitted by the engine and read by every app (#194; PRs #295, #301, #308 and #349, the last merged 2026-12-13)
- [ ] **Phase 3: Drawing adapter** - One three.js adapter, `@nurbs-ts/draw-three`, on today's WebGL renderer draws the editor, the viewer and the playground with no visible change (#195; narrowed 2026-12-14: WebGPU and TSL to #389, add-ons to #390)
- [x] **Phase 4: Wire types** - Points, vectors, planes, curves, surfaces and the rest travel on wires (#175; PR #228, merged 2026-12-09; the plane warning the owner decided on 2026-12-01 follows in PR #288)
- [ ] **Phase 5: Seeds and random generator** - Seeded, counter-based random draws and random nodes (#177)
- [ ] **Phase 6: Materials library** - Appearance and physical values from one library; a weight per part (#196)
- [ ] **Phase 7: BVH classification for Booleans** - Sequential Boolean differences stop doubling in time per cut (#66)

## Phase Details

### Phase 1: Engine package
**Goal**: The graph engine is a module of its own with a typed message protocol. The editor, several views on one page and Node scripts evaluate documents through it (507 through it is milestone 3's, #227).
**Issue:** #193
**Depends on**: Nothing
**Requirements**: ENG-01, ENG-02, ENG-03, ENG-04, ENG-05, ENG-06, ENG-07, ENG-08 (ENG-09, 507 building its parts through the engine and its acceptance probe in smor/507, moved to milestone 3 with #227: the owner, 2026-12-03 and 2026-12-10)
**Success Criteria** (what must be TRUE):
  1. The editor runs on the engine module with no visible change. Its existing tests pass without any test file being edited (one exception, the owner, 2026-11-30 on #193: if #175 is on main first, its test/testEditorWorkerValues.cjs is ported to EngineClient with every assertion kept), and for every fixture the meshes it receives are byte-identical to the meshes it received before the move.
  2. A Node script evaluates a fixture document through the same protocol and gets the same mesh bytes and volumes as the editor does for that document.
  3. For one output or for the shelf, a caller receives the analysis mesh, then the view mesh, then STL files on request, along with every node's state and failure. When a message carries fields the protocol does not know, those fields come back deep-equal.
  4. Two views on one page share one engine and its content-hash cache: when the second view asks for a document that is already evaluated, 0 nodes are evaluated again. `exe/Dispatcher` is gone, and the tests of verb's async methods pass.
**Plans:** 10 plans (sequential: one branch, one worktree, one writer)

Plans:
**Wave 1**
- [x] 01-01-PLAN.md — Baseline of the editor's meshes and STL files, then the mesh packing moved into src/engine/Meshes.ts, byte for byte (tracer; ENG-01, ENG-07)

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 01-02-PLAN.md — The engine protocol on one path: EngineClient, Engine and their messages, every fixture's first output byte-identical; #175's values on the result reply if #175 is on main (ENG-01, ENG-02, ENG-07)

**Wave 3** *(blocked on Wave 2 completion)*
- [x] 01-03-PLAN.md — The rest of the protocol: shelf, STL files byte for byte and checked for manifoldness on every shelf fixture, 507/D one-by-one-4's open edges pinned (#66), failures, unknown fields, refused requests; its types exported from nurbs-ts (ENG-02 to ENG-04)

**Wave 4** *(blocked on Wave 3 completion)*
- [x] 01-04-PLAN.md — Several views and clients share one engine; superseding per view; Engine.serve on real ports (ENG-05)

**Wave 5** *(blocked on Wave 4 completion)*
- [x] 01-05-PLAN.md — The editor runs on the engine with no visible change; its reply fields (derived from the worker it replaces), STL bytes and looks checked against the code before the move; with #175 on main, its values carried and its worker, page and STL test handed uncommitted to 01-06 (ENG-07)

**Wave 6** *(blocked on Wave 5 completion)*
- [x] 01-06-PLAN.md — With #175 on main, its test ported to EngineClient and its Plan 10 branch-1 check run here, the editor's worker landing in the one commit that ports it; without #175, nothing changes and a check says so (ENG-07)

**Wave 7** *(blocked on Wave 6 completion)*
- [x] 01-07-PLAN.md — verb's async methods without the dispatcher; the exe layer removed (ENG-06)

**Wave 8** *(blocked on Wave 7 completion)*
- [x] 01-08-PLAN.md — A Node script evaluates documents through the protocol in a worker thread (ENG-08)

**Wave 9** *(blocked on Wave 8 completion)*
- [x] 01-09-PLAN.md — Docs of the engine, the layers and the limits; the full gate (ENG-01, ENG-06, ENG-08)

**Wave 10** *(blocked on Wave 9 completion)*
- [x] 01-10-PLAN.md — The request to smor/507: decided and saved (01-507-REQUEST.md); the request itself moved out of milestone 1 with ENG-09 (owner, 2026-12-03)

**Cross-cutting constraints:** <!-- gsd:generated -->
- The editor's own tests (test/testEditorControls.cjs, testEditorHistory.cjs, testEditorMeshes.cjs, testEditorStorage.cjs: 23 passing at origin/main) pass with no existing test file edited
- Mesh equality means byte equality of the little-endian pos, idx, face and normal buffers plus string equality of the names (JSON of the names as UTF-8): the digest of test/support/engineHash.cjs

### Phase 2: Scene
**Goal**: What is shown is described once, as a plain-data scene that the engine emits and that every app reads.
**Issue:** #194
**Depends on**: Phase 1
**Requirements**: SCN-01, SCN-02, SCN-03, SCN-04, SCN-05, SCN-06
**Success Criteria** (what must be TRUE):
  1. The engine emits a scene for every evaluated document, and the editor and the viewer both read it. For every fixture, the parts they read are the scene's parts.
  2. For every fixture, each part in the scene carries one face name per triangle (the number of names equals the number of triangles), the tessellation's exact normals (bit-equal), edges and seams as polylines, a look and a transform.
  3. A test round-trips a scene (JSON plus binary buffers with typed views, as glTF does) and gets every array back bit for bit. Every field, known or unknown, comes back deep-equal, and no mesh array (positions, normals, indices, face names) is stored inside the JSON.
  4. A schema or TypeScript types document every field of the scene. `npm run layers` passes with the scene in the plain-data layers and no framework (three.js, React) imported by it.
**Plans:** 8/8 plans executed (sequential, in three stacked pull requests built tonight without waiting for merges, the owner's decision of 2026-12-10 on #194, issuecomment-7600600988: PR 1 against main, PR 2 against PR 1's branch, PR 3 against PR 2's branch; each PR's branch is made from the pushed tip of the one below; the owner merges them in order 1, 2, 3)

Plans:
**PR 1, `claude/194-scene-format` ("Part of #194")**

**Wave 1**
- [x] 02-01-PLAN.md — Tracer: the scene is glTF 2.0 (src/scene, a new layer under the engine and the apps, recorded in docs/packages.md in the same commit): the engine's parts split per face as the editor draws them, every triangle corner's exact normal carried bit for bit beside them (reading 1 of issuecomment-7601860089), face names through EXT_mesh_features, edges and seams from the exact faces (FaceEdges), written as .glb and as .gltf plus .bin and read back bit for bit; once the registry matches the owner's recorded package check (issuecomment-7601472835), every fixture's scene passes the Khronos glTF Validator (SCN-01, SCN-02, SCN-06; D-20 to D-23)

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 02-02-PLAN.md — `npm run layers` refuses a framework or a library file in the scene and records the view's import and the package rule in docs/packages.md; the View half as glTF (ViewScene, every field of a View in its place: reading 3 of issuecomment-7601860089); extras and extensions pass through; every edge case; docs/scene.md with the KHR_brep route for #254 (SCN-02, SCN-03, SCN-04, SCN-06; D-23, D-24)

**Wave 3** *(blocked on Wave 2 completion)*
- [x] 02-03-PLAN.md — Check page: the per-fixture table with the validator's verdict, the vase as a .glb to download, a stand-alone glTF viewer (three.js's GLTFLoader, bundled, no nurbs-ts code) naming the face under the pointer; ship PR 1 (SCN-02, SCN-06; D-22)

**PR 2, `claude/194-scene-engine` ("Part of #194"), made from the pushed tip of `claude/194-scene-format`, PR base `claude/194-scene-format`**

**Wave 4** *(blocked on Wave 3 completion: PR 1's branch on origin and its SUMMARYs written; no merge awaited)*
- [x] 02-04-PLAN.md — The engine sends a one-part glTF scene with every mesh reply, in its own buffer; every array and buffer transferred, not cloned, over a real MessageChannel; every fixture's scenes valid (SCN-05)

**Wave 5** *(blocked on Wave 4 completion)*
- [x] 02-05-PLAN.md — The speed table: edit-to-redraw-reply time before and after per sample, the share of the glTF scene as built at most 5%, the bytes handed over; ship PR 2 (SCN-05)

**PR 3, `claude/194-scene-apps` ("Fixes #194"), made from the pushed tip of `claude/194-scene-engine`, PR base `claude/194-scene-engine`**

**Wave 6** *(blocked on Wave 5 completion: PR 2's branch on origin and its SUMMARYs written; no merge awaited)*
- [x] 02-06-PLAN.md — Headless pictures made reliable first: the 2026-12-10 stall explained, three identical shots per sample, the pictures band (SCN-05)

**Wave 7** *(blocked on Wave 6 completion)*
- [x] 02-07-PLAN.md — The editor (single outputs, refinements, shelves via Shelf.arrange in src/scene) draws the glTF scene's split with no split of its own, and the viewer (ViewScene) draws from glTF scenes; Inspect on FaceEdges (SCN-05, SCN-03)

**Wave 8** *(blocked on Wave 7 completion)*
- [x] 02-08-PLAN.md — 0-pixel pairs for 13 editor samples (also from the scene alone) and 20 viewer examples, the browser's edit-to-redraw times, the docs; ship PR 3 (SCN-01 to SCN-06)

**Cross-cutting constraints:**
- test/fixtures/engine-meshes.json is never regenerated; `node test/support/engineHash.cjs | cmp - test/fixtures/engine-meshes.json` exits 0 on every branch
- No existing test file is edited; no package is added but the devDependency gltf-validator (Plan 01, pinned, after Plan 01 Task 2 re-reads the registry against the owner's recorded package check of 2026-12-10, issuecomment-7601472835, D-22; `dependencies` unchanged); no gate, cap, threshold or layer row is loosened (a widening of the layer table is recorded in docs/packages.md)
- "What this PR changes" is compared with the PR's base branch; "the apps before the phase" (before pictures, before timings, before builds) with origin/main as it was when PR 1's branch was made
- A fix to a pushed branch is a new commit, taken into the branch above by a merge, never a rebase or a force-push
- Work waits on the owner only at the four stop conditions the owner listed (a sample over 5%, a pixel difference with no traced and fixed cause, a gate failure that cannot be fixed without loosening, anything against a recorded decision): a one-line question on #194 and in the SUMMARY
- An agent never merges: the owner merges the three PRs, in order 1, 2, 3

### Phase 3: Drawing adapter
**Goal**: The editor, the viewer and the playground draw through one three.js adapter, `@nurbs-ts/draw-three` in `packages/draw-three`, on today's WebGL renderer and today's shaders, with a plain-data interface, and look exactly as they did before.
**Narrowed** (the owner's decision, 2026-12-14, #195 issuecomment-7689785186): phase 3 is the adapter alone. WebGPU, the TSL shaders and the renderer label move to milestone 5, #389 (replacing the decision of 2026-11-30, "WebGPU now"); add-ons and the plain-data decision of 2026-12-14 (issuecomment-7683203899) move to milestone 3, #390. The pixel rule (a) of 2026-12-13 stays, with 0 differing pixels as the goal.
**Issue:** #195, and #169 (headless render check; moves to milestone 1)
**Depends on**: Phase 2
**Requirements**: DRW-01, DRW-02, DRW-06, DRW-08, DRW-09 (its WebGL 2 half). Moved: DRW-03, DRW-04, DRW-07 and the WebGPU half of DRW-09 to #389; DRW-05 to #390 (REQUIREMENTS.md, traceability).
**First step** (the owner's decision, 2026-11-30): answer #169's five questions and pick the headless render check the fixture comparison runs on. Since the narrowing, the check is headless Chrome with SwiftShader on WebGL 2, which the check pages already use; no WebGPU probe (moved to #389). The step's PR closes #169, or comments on it with the result. The phase cannot wait for milestone 2.
**Success Criteria** (what must be TRUE):
  1. The editor, the viewer and the playground draw through the adapter with no visible change: on every sample, fixture and example, the pictures from before and after pass the pixel rule (a), the goal is 0 differing pixels, and every differing pixel is explained on the check page with its traced cause.
  2. #169 is answered: its questions have written answers from what ran, one headless check is chosen with the reason (headless Chrome, SwiftShader, WebGL 2), and #169 is closed by that PR or carries a comment with the result.
  3. The comparison runs headless on SwiftShader WebGL 2 inside `npm run check`, and inside `npm run gate:fast` whenever a drawing path changes; the docs say so.
  4. Only `packages/draw-three` imports three.js, besides the check pages' scene viewer and phase 2's named test oracle: `npm run layers` reads the apps, the tools and the tests, passes on the tree, and a test shows that it rejects a three.js import from any other module.
  5. The adapter puts a scene, updates a part's mesh, transform, look and visibility, sets a section and the camera, picks a face name at a pixel and renders to an image, through a plain-data interface that hands out no three.js type; picks give the same face names as before at every tested pixel.
  6. Nothing is slower: time to the first picture and frame time while turning, per sample, before and after, with the documented method; any slower row is traced and its cost removed.
  Moved: batching (`BatchedMesh`), eye-relative drawing and BVH or GPU-id picking to #389 (the builder's reading, flagged to the owner, 03-CONTEXT.md D-32); the registration call to #390.
**Plans:** 4 plans, one PR each, in order (waves 1 to 4), each on its own short branch from main
- [ ] 03-01-PLAN.md — Measure and decide: #169 answered (headless Chrome, SwiftShader, WebGL 2), rule (a) computed with the 0-pixel target and the explanations, first-picture and frame-time "before" rows on main, the playground pictured (M)
- [ ] 03-02-PLAN.md — Gates only: the layer check reads the apps, tools and tests and keeps three.js in the adapter, the list of apps not yet moved only shrinks, drawing changes pull the drawing specs, Chrome for the specs (S to M)
- [ ] 03-03-PLAN.md — The package on today's renderer beside a frozen copy of main's drawing, coverage and the plain-data check, then the editor switched: every editor sample at 0 pixels or explained, the same picks, speed rows (L; split point after the package)
- [ ] 03-04-PLAN.md — The viewer and the playground switched, sections, the list emptied, the docs (what moved to #389 and #390), `Fixes #195` (L; split point after the viewer)
**UI hint**: yes

### Phase 4: Wire types
**Goal**: Points, vectors, planes, curves, surfaces and the other value types travel on wires, so a curve built once can feed several nodes.
**Issue:** #175
**Depends on**: Nothing
**Requirements**: WIRE-01, WIRE-02, WIRE-03, WIRE-04, WIRE-05, WIRE-06
**Success Criteria** (what must be TRUE):
  1. A document wires a curve built by one node into a pipe and a sweep, and each result equals its inline form to 1e-12.
  2. Each of the 13 wire types (point, vector, plane, domain, curve, surface, solid, mesh, number, integer, boolean, text, colour) has a JSON form that validates against the schema, a family colour and a label naming its type in the editor (one dot per port; the owner, 2026-11-30), a 3D preview or a node readout, and its unambiguous conversions (a point to a vector, a number to a domain). The editor refuses a wire between incompatible types.
  3. Curves and points carry persistent names that stay the same across an edit of an upstream parameter, as face names do.
  4. Every existing fixture document evaluates to the same volumes and face names as before. Pipe and sweep paths and the extrude outline also accept a curve wire (the owner, 2026-11-30; revolve outlines and sweep sections are a written limit, listed on #176; exact rails are #217). Documents follow the format version and stability rules of `docs/formats.md`: the schema only grows.
**Plans:** 10 plans (sequential: one branch, one worktree, one writer)

Plans:
**Wave 1**
- [x] 04-01-PLAN.md — The owner's recorded format decision (D-11 to D-14); every fixture recorded; tracer through the library: one curve feeds a pipe and a sweep, equal to the inline form, refused where it does not fit (WIRE-01, WIRE-04, WIRE-05, WIRE-06)

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 04-02-PLAN.md — The fixture baseline's test on every commit; the tracer through the editor: a wrong wire refused from the compiler's table, curve ports and wires drawn in their colour with their type (WIRE-02, WIRE-05, WIRE-06)

**Wave 3** *(blocked on Wave 2 completion)*
- [x] 04-03-PLAN.md — Every wire type in the format: value nodes, JSON forms in the schema, conversions v1, lines, arcs, circles and NURBS curves into pipes and sweeps (open and closed), NURBS of degree 2 and 3 checked against the kernel's evaluator, Solid to mesh; text reaches no port (D-16) (WIRE-01, WIRE-02, WIRE-04, WIRE-06)

**Wave 4** *(blocked on Wave 3 completion)*
- [x] 04-04-PLAN.md — Transforms get a geometry port beside the released solid port, output kind following input (D-12); names carried by values; Extrude profile takes a closed curve (a circle in any plane, a NURBS curve in z = 0) (WIRE-03, WIRE-04, WIRE-06)

**Wave 5** *(blocked on Wave 4 completion)*
- [x] 04-05-PLAN.md — The editor's ports and wires for every type: family colours, type labels, a transform's two ports shown as one, each row showing what is wired (D-18), refusals while dragging (WIRE-02)

**Wave 6** *(blocked on Wave 5 completion)*
- [x] 04-06-PLAN.md — A control for each value, Make component taught typed literals (numbers only from outside, #218), chips, failed wires, the Port types legend (WIRE-02, WIRE-04)

**Wave 7** *(blocked on Wave 6 completion)*
- [x] 04-07-PLAN.md — Values and preview data from the library (Graph.values), names proven to survive an edit on built values; the editor's worker sends values and the failing node and port (WIRE-02, WIRE-03)

**Wave 8** *(blocked on Wave 7 completion)*
- [x] 04-08-PLAN.md — Readouts for domain, integer, boolean, text and colour; Preview toggles kept in view.preview (WIRE-02)

**Wave 9** *(blocked on Wave 8 completion)*
- [x] 04-09-PLAN.md — 3D previews of points, vectors, planes, curves, surfaces and meshes, names on hover; the owner's look at two documents in both themes, a blocking checkpoint before 04-10 (WIRE-02, WIRE-03)

**Wave 10** *(blocked on Wave 9 completion)*
- [x] 04-10-PLAN.md — Docs of the format and its limits (#217, #176, #218, text only to a readout linking #219; Stability unchanged), meeting #193 on main or handing over on #193, checked either way (D-17), every gate, the vision-deficiency check, the PR text (WIRE-01 to WIRE-06)
**UI hint**: yes

### Phase 5: Seeds and random generator
**Goal**: Random nodes take a seed and give the same values on every platform, and an item's value stays put when the list around it grows.
**Issue:** #177
**Depends on**: Nothing
**Requirements**: SEED-01, SEED-02, SEED-03, SEED-04, SEED-05, SEED-06
**Success Criteria** (what must be TRUE):
  1. The counter-based generator and the sequential stream in `core` reproduce their fixed test vectors bit for bit, and each cites its source in the code.
  2. Inserting an item into a list leaves every other item's drawn values exactly equal, and the same seed rebuilds the same document to the same bytes.
  3. Uniform, normal and integer draws, the Fisher–Yates shuffle, the Walker alias choice and the Vitter reservoir pass mean, variance and χ² checks at the sample size the test states.
  4. Random numbers, jitter, random reduce, shuffle and weighted pick are graph nodes, each with a seed port, and each passes criterion 2's checks.
**Plans**: TBD

### Phase 6: Materials library
**Goal**: Parts take their appearance and their density from one shared materials library, and a document reports the weight of each part.
**Issue:** #196
**Depends on**: Nothing
**Requirements**: MAT-01, MAT-02, MAT-03, MAT-04, MAT-05, MAT-06, MAT-07
**Success Criteria** (what must be TRUE):
  1. A document reports a weight per part equal to the part's volume times the density of its material. The density comes from the library, not from a value given by hand.
  2. The library validates against its versioned schema. Every first entry has a density, and the number of values without a cited source is 0. The first entries are S235, S355, C45, bolts 8.8, 10.9 and 12.9, A2, A4, 6061, 6082, brass, PLA, PETG, PMMA, MDF and birch plywood.
  3. A library that extends another by id, pinned by hash, resolves the base library's entries, and a base whose hash differs from the pin is refused. Colours, transparencies and finishes are variants of one entry.
  4. `look/material` takes a library id. The editor's pottery presets are library entries whose appearance values equal the presets' previous values.
**Plans**: TBD

### Phase 7: BVH classification for Booleans
**Goal**: Sequential Boolean differences stop doubling in time with each cut, and their results stay the same, so parts cut hole by hole or tooth by tooth build quickly.
**Issue:** #66
**Depends on**: Nothing
**Requirements**: BOOL-01, BOOL-02, BOOL-03
**Success Criteria** (what must be TRUE):
  1. Cutting six windows one by one (#66's `D-six-windows`) no longer doubles in time per cut. The test checks the shape, not absolute seconds: in one run, the 6th cut's time is at most 1.5 times the 1st cut's (the owner's decision, 2026-11-30; absolute budgets are flaky across machines and CI). #66 measured 0.72 s for 2 cuts, 2.37 s for 4 and 5.79 s for 6.
  2. After N windows (N = 1 to 6), the result's volume is 23091 − N·1830.9 mm³ to the tolerance the test states, and the result is a closed 2-manifold (checked with `manifold-3d` or `Makeable`).
  3. Boolean classification queries a bounding volume hierarchy instead of casting rays against each solid's whole tessellation, and every existing Boolean test passes unchanged.
**Plans**: TBD

## Milestone closing test

From `docs/roadmap.md`, "The test that closes each milestone":

> 1. **One engine, one view.** The engine package passes nurbs-ts's own tests; the editor and the viewer draw
>    through the adapter with no visible change; a part's weight comes from its material. (507 building its parts
>    through the engine moved out on 3 December 2026 and into milestone 3 on 10 December, #227.)

(Quoted as `docs/roadmap.md` reads since #283, merged 2026-12-10.)

| Part of the test | Delivered by | Checked by |
|---|---|---|
| The engine package passes nurbs-ts's own tests | Phase 1 (ENG-01 to ENG-08), done | `npm run gate:fast` and the nightly `gate:full`. (507 building through the engine, ENG-09, and its probe in smor/507 are milestone 3's, not part of this test: the owner, 2026-12-03 and 2026-12-10, #227.) |
| The editor and the viewer draw through the adapter with no visible change | Phase 1 (ENG-07), Phase 2 (SCN-05), Phase 3 (DRW-06) | The fixture comparison of Phase 3 on the headless check chosen for #169: headless Chrome with SwiftShader on WebGL 2, in `npm run check` and in gate:fast when drawing changes (DRW-09's WebGL 2 half; DRW-07 and the WebGPU half moved to #389, the owner, 2026-12-14) |
| A part's weight comes from its material | Phase 6 (MAT-04, MAT-06) | Phase 6's weight-per-part test |

Phases 4, 5 and 7 belong to the milestone but not to its closing test; each is closed by its own success criteria.

Reading of "no visible change": the editor and the viewer show the existing fixtures exactly as before the engine
(Phase 1) and the drawing (Phase 3) moved. Additions that the issues ask for, such as wire colours and shapes (#175) and
the new random nodes (#177), are new things on screen, not changes to what is already shown.

## How phases land

- Each phase works on its own short branch, `claude/<issue>-<slug>`, made from main, and has its own PR to main whose
  body starts with `Fixes #n`.
- `npm run gate:fast` passes before each push, and the PR reports the real counts. (The pre-push hook still runs `npm run check`; #267 would make it gate:fast.)
- Every PR has a check page for the owner (`docs/check-pages.md`, since #279).
- The planning notes land on main too, by PR on short branches; a milestone branch only when work cannot land in safe pieces (the owner's decision of 2026-12-13, #355). The milestone branch `milestone/one-engine-one-view` is retired (`archive/milestone-one-engine-one-view`, README.md).
- No phase changes `docs/roadmap.md`. A change to the plan is its own PR against that file.
- A phase starts executing once its issue has the `ready-for-agent` label or the owner says so in words. On 2026-11-30,
  #193 and #175 have the label; the other five do not.
- Phase 1's PR landed before 507's probe; ENG-09 moved to milestone 3 with #227 and is ticked there.

| Phase | Issue | Branch |
|---|---|---|
| 1. Engine package | #193 | `claude/193-engine-package` |
| 2. Scene | #194 | `claude/194-scene` |
| 3. Drawing adapter | #195 | one short branch per PR: `claude/195-measure`, `claude/195-gates`, `claude/195-editor`, `claude/195-viewer` (03-01-PLAN.md) |
| 4. Wire types | #175 | `claude/175-wire-types` |
| 5. Seeds and random generator | #177 | `claude/177-seeds` |
| 6. Materials library | #196 | `claude/196-materials` |
| 7. BVH classification for Booleans | #66 | `claude/66-bvh-classification` |

## Progress

**Execution order:** see "Execution tracks". Only 1 → 2 → 3 is a sequence; 4, 5, 6 and 7 can run at any time, in parallel.

| Phase | Plans Complete | Status | Completed |
|-------|----------------|--------|-----------|
| 1. Engine package | 10/10 | Complete | 2026-12-02 (#221) |
| 2. Scene | 8/8 | Complete | 2026-12-13 (#295, #301, #308, #349) |
| 3. Drawing adapter | 0/4 | Planned (narrowed 2026-12-14) | - |
| 4. Wire types | 10/10 | Complete; the plane warning in PR #288 | 2026-12-09 (#228) |
| 5. Seeds and random generator | 0/TBD | Not started | - |
| 6. Materials library | 0/TBD | Not started | - |
| 7. BVH classification for Booleans | 0/TBD | Not started | - |
