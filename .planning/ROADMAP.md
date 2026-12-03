# Roadmap: nurbs-ts

## Milestones

- 🚧 **v1.0 One engine, one view** - Phases 1-7 (GitHub milestone 1, in progress)

## Overview

Milestone 1 of `docs/roadmap.md` (agreed 30 November 2026), one phase per GitHub issue. The engine leaves the editor and
becomes a module with a typed protocol (#193). It emits one plain-data scene (#194), which a single three.js WebGPU adapter
draws for the editor and the viewer (#195). In parallel, the graph gains typed wires (#175) and seeded random nodes (#177),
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

- [ ] **Phase 1: Engine package** - The graph worker and its typed protocol move out of the editor into an engine module (#193)
- [ ] **Phase 2: Scene** - One plain-data scene, emitted by the engine and read by every app (#194)
- [ ] **Phase 3: Drawing adapter** - One three.js WebGPU adapter (WebGL 2 fallback) draws the editor and the viewer (#195)
- [ ] **Phase 4: Wire types** - Points, vectors, planes, curves, surfaces and the rest travel on wires (#175)
- [ ] **Phase 5: Seeds and random generator** - Seeded, counter-based random draws and random nodes (#177)
- [ ] **Phase 6: Materials library** - Appearance and physical values from one library; a weight per part (#196)
- [ ] **Phase 7: BVH classification for Booleans** - Sequential Boolean differences stop doubling in time per cut (#66)

## Phase Details

### Phase 1: Engine package
**Goal**: The graph engine is a module of its own with a typed message protocol. The editor, several views on one page, Node scripts (and later 507) all evaluate documents through it.
**Issue:** #193
**Depends on**: Nothing
**Requirements**: ENG-01, ENG-02, ENG-03, ENG-04, ENG-05, ENG-06, ENG-07, ENG-08 (ENG-09 moved to a later milestone, **The owner's decision, 2026-12-03** (#193, #227))
**Success Criteria** (what must be TRUE):
  1. The editor runs on the engine module with no visible change. Its existing tests pass without any test file being edited (one exception, the owner, 2026-11-30 on #193: if #175 is on main first, its test/testEditorWorkerValues.cjs is ported to EngineClient with every assertion kept), and for every fixture the meshes it receives are byte-identical to the meshes it received before the move.
  2. A Node script evaluates a fixture document through the same protocol and gets the same mesh bytes and volumes as the editor does for that document.
  3. For one output or for the shelf, a caller receives the analysis mesh, then the view mesh, then STL files on request, along with every node's state and failure. When a message carries fields the protocol does not know, those fields come back deep-equal.
  4. Two views on one page share one engine and its content-hash cache: when the second view asks for a document that is already evaluated, 0 nodes are evaluated again. `exe/Dispatcher` is gone, and the tests of verb's async methods pass.
  5. ~~507 builds its parts through the engine module~~: moved to a later milestone by **The owner's decision, 2026-12-03** (#193, #227). Phase 1 closes on criteria 1 to 4.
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
- [ ] 01-10-PLAN.md — The request to smor/507, behind the owner's checkpoint (ENG-09). Moved with ENG-09 to a later milestone (**The owner's decision, 2026-12-03** (#193, #227)); not part of phase 1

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
**Plans**: TBD

### Phase 3: Drawing adapter
**Goal**: The editor and the viewer draw through one three.js adapter on the WebGPU renderer, with WebGL 2 as the fallback, and look exactly as they did before.
**Issue:** #195, and #169 (headless render check; moves to milestone 1)
**Depends on**: Phase 2
**Requirements**: DRW-01, DRW-02, DRW-03, DRW-04, DRW-05, DRW-06, DRW-07, DRW-08, DRW-09
**First step** (the owner's decision, 2026-11-30): answer #169's five questions and pick the headless render check the fixture comparison runs on: headless-gl in Node, or Playwright with headless Chromium (SwiftShader). The step's PR closes #169, or comments on it with the result. The phase cannot wait for milestone 2.
**Success Criteria** (what must be TRUE):
  1. The editor and the viewer draw through the adapter with no visible change: on every fixture, the images from before and after the move differ by no more than the pixel tolerance that the comparison test states.
  2. With WebGPU turned off, the same pages render through WebGL 2 and pass the same fixture comparison. Zebra, curvature, looks and face ids are TSL shaders on `three.webgpu.js`.
  3. #169 is answered: its questions have written answers, one headless check is chosen with the reason, and #169 is closed by that PR or carries a comment with the result.
  4. Each half of the comparison says where it runs. The WebGL 2 half runs headless inside `npm run check`. The WebGPU half runs wherever a WebGPU device is really available. If that is not headless, it runs as a separate check (for example Playwright with WebGPU enabled), outside the pre-push hook, and the docs say how and when it runs. Nothing claims the WebGPU half is checked where it is not.
  5. The adapter is the only code that imports three.js: `npm run layers` passes on the tree, and a test shows that the check rejects a three.js import from any other module.
  6. The adapter puts a scene, updates a part's mesh, transform, look and visibility, sets a section and the camera, and renders to an image. Parts are batched with `BatchedMesh` and drawn relative to the eye. Picking (through a BVH or a GPU id buffer) returns, at every face tested on a fixture, the name of the face drawn at that pixel.
  7. A drawing feature (a material, an overlay or a tool) added through the registration call appears in the rendered image without any change to the adapter's code.
**Plans**: TBD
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
**Plans:** 5 plans (sequential: one branch, one worktree, one writer). Research: `phases/07-boolean-speed/07-RESEARCH.md` (measurements, profile, the seven sources read in full, notes in `07-reading/`). Waiting on the owner's review (2026-12-03) before any code.

Plans:
**Wave 1**
- [ ] 07-01-PLAN.md — Baseline before any change: stage timings in the report, the per-cut bench, mesh hashes of every Boolean fixture (BOOL-02, BOOL-03)

**Wave 2** *(blocked on Wave 1 completion)*
- [ ] 07-02-PLAN.md — The same result found faster: a segment index in sharedStretches and insertTriplePoints, one tessellation per face; every hash equal (BOOL-02)

**Wave 3** *(blocked on Wave 2 completion)*
- [ ] 07-03-PLAN.md — Exact active zones finer than a face: three-valued expression, certified sub-patch boxes, pairs by box trees (BOOL-01, BOOL-02)

**Wave 4** *(blocked on Wave 3 completion)*
- [ ] 07-04-PLAN.md — Coincident operands decided once: the copy whose operand matters carries the boundary; owner's checkpoint on changed hashes (BOOL-02, BOOL-03)

**Wave 5** *(blocked on Wave 4 completion)*
- [ ] 07-05-PLAN.md — The shape test (6th cut at most 1.5 times the 1st), volumes and manifoldness for N = 1 to 6, docs (BOOL-01 to BOOL-03)

## Milestone closing test

From `docs/roadmap.md`, "The test that closes each milestone":

> 1. **One engine, one view.** 507 builds its parts through the engine package; the editor and the viewer draw
>    through the adapter with no visible change; a part's weight comes from its material.

| Part of the test | Delivered by | Checked by |
|---|---|---|
| ~~507 builds its parts through the engine package~~ | Moved to a later milestone (**The owner's decision, 2026-12-03** (#193, #227)) | Milestone 1 closes on nurbs-ts's own tests; `docs/roadmap.md` changes by its own PR |
| The editor and the viewer draw through the adapter with no visible change | Phase 1 (ENG-07), Phase 2 (SCN-05), Phase 3 (DRW-06, DRW-07) | The fixture comparison of Phase 3 on the headless check chosen for #169: the WebGL 2 half in `npm run check`, the WebGPU half where a WebGPU device is available (DRW-09) |
| A part's weight comes from its material | Phase 6 (MAT-04, MAT-06) | Phase 6's weight-per-part test |

Phases 4, 5 and 7 belong to the milestone but not to its closing test; each is closed by its own success criteria.

Reading of "no visible change": the editor and the viewer show the existing fixtures exactly as before the engine
(Phase 1) and the drawing (Phase 3) moved. Additions that the issues ask for, such as wire colours and shapes (#175) and
the new random nodes (#177), are new things on screen, not changes to what is already shown.

## How phases land

- Each phase works on its own short branch, `claude/<issue>-<slug>`, made from main, and has its own PR to main whose
  body starts with `Fixes #n`.
- `npm run check` passes before each push (the pre-push hook runs it), and the PR reports the real counts.
- The milestone branch `milestone/one-engine-one-view` holds only `.planning/` notes and is never merged with code.
- No phase changes `docs/roadmap.md`. A change to the plan is its own PR against that file.
- A phase starts executing once its issue has the `ready-for-agent` label or the owner says so in words. On 2026-11-30,
  #193 and #175 have the label; the other five do not.
- ENG-09 and plan 01-10 left milestone 1 (**The owner's decision, 2026-12-03** (#193, #227)); phase 1 closes on its criteria 1 to 4, met by PR #221.

| Phase | Issue | Branch |
|---|---|---|
| 1. Engine package | #193 | `claude/193-engine-package` |
| 2. Scene | #194 | `claude/194-scene` |
| 3. Drawing adapter | #195 | `claude/195-drawing-adapter` |
| 4. Wire types | #175 | `claude/175-wire-types` |
| 5. Seeds and random generator | #177 | `claude/177-seeds` |
| 6. Materials library | #196 | `claude/196-materials` |
| 7. BVH classification for Booleans | #66 | `claude/66-bvh-classification` |

## Progress

**Execution order:** see "Execution tracks". Only 1 → 2 → 3 is a sequence; 4, 5, 6 and 7 can run at any time, in parallel.

| Phase | Plans Complete | Status | Completed |
|-------|----------------|--------|-----------|
| 1. Engine package | 0/10 | Planned | - |
| 2. Scene | 0/TBD | Not started | - |
| 3. Drawing adapter | 0/TBD | Not started | - |
| 4. Wire types | 0/10 | Planned | - |
| 5. Seeds and random generator | 0/TBD | Not started | - |
| 6. Materials library | 0/TBD | Not started | - |
| 7. BVH classification for Booleans | 0/TBD | Not started | - |
