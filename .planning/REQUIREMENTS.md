# Requirements: nurbs-ts, milestone 1 "One engine, one view"

**Defined:** 2026-11-30
**Core Value:** 507 builds its parts through the engine package, and the editor and the viewer draw through the one adapter with no visible change, while every result stays exact, deterministic and manifold.

Taken from the issues of GitHub milestone 1 and from `docs/roadmap.md` (milestone 1 column and its closing test). The
issue is the source of truth for each group; a requirement here never widens its issue.

## v1 Requirements

### Engine package (#193)

- [x] **ENG-01**: The graph worker and the mesh packing (`editor/worker.ts`, `editor/meshes.ts`) live in an engine module with a typed message protocol
- [x] **ENG-02**: A caller can evaluate a document (one output or the shelf) and receives the analysis mesh, then the view mesh
- [x] **ENG-03**: A caller can request export files (STL now) and receives node states and failures
- [x] **ENG-04**: The protocol passes fields it does not know through untouched
- [x] **ENG-05**: One engine serves several views on a page and owns the content-hash cache
- [x] **ENG-06**: `exe/Dispatcher` is replaced and verb's async methods keep working
- [x] **ENG-07**: The editor runs on the engine with no visible change, and its tests pass unchanged
- [x] **ENG-08**: A Node script evaluates a document through the same protocol
- ~~**ENG-09**: 507 builds its parts through the engine module~~ Moved out of milestone 1 by the owner's decision of 2026-12-03 (#227 issuecomment-7362662229); milestone 1 closes on nurbs-ts's own tests

### Scene (#194)

- [x] **SCN-01**: A plain-data scene extending `Inspect`'s `View` describes parts: mesh as transferable arrays, a face name per triangle, exact normals, edges and seams as polylines, a look, a transform
- [x] **SCN-02**: Large arrays stay out of JSON as buffers and typed views, as glTF does
- [x] **SCN-03**: Extra fields pass through untouched
- [x] **SCN-04**: The scene has no framework and sits in the library's plain-data layers (`npm run layers` holds)
- [x] **SCN-05**: The engine emits scenes, and the editor and the viewer read them
- [x] **SCN-06**: A schema or TypeScript types document the scene, and a test round-trips one

### Drawing adapter (#195)

- [ ] **DRW-01**: One adapter is the only code that imports three.js, enforced by the layer check
- [ ] **DRW-02**: The adapter puts a scene, updates parts (mesh, transform, look, visibility), sets sections and the camera, picks a face name at a pixel, and renders to an image
- ~~**DRW-03**: It uses `three.webgpu.js` (WebGPURenderer, WebGL 2 fallback), with zebra, curvature, looks and face-id shaders in TSL~~ Moved to milestone 5, #389, by the owner's decision of 2026-12-14 (#195 issuecomment-7689785186); phase 3 keeps today's WebGL renderer and shaders
- ~~**DRW-04**: It batches parts (`BatchedMesh`), picks through a BVH or a GPU id buffer, and draws relative to the eye~~ Moved to milestone 5, #389, with the WebGPU work (the owner's decision of 2026-12-14 (#195 issuecomment-7689785186), as read by the planner: these change pixels or the picking method; flagged to the owner, 03-CONTEXT.md D-32); phase 3 keeps today's picking
- ~~**DRW-05**: Drawing features (a material, an overlay, a tool) are added through a registration call~~ Moved to milestone 3, #390, by the owner's decision of 2026-12-14 (#195 issuecomment-7689785186); phase 3's interface is plain data so add-ons can plug in later
- [ ] **DRW-06**: The editor and the viewer draw through the adapter with no visible change, compared on fixtures
- ~~**DRW-07**: The same pages work with WebGPU turned off (WebGL 2)~~ Moved to milestone 5, #389, by the owner's decision of 2026-12-14 (#195 issuecomment-7689785186)
- [ ] **DRW-08**: A first step answers #169's questions and picks the headless render check (headless-gl in Node, or Playwright with headless Chromium/SwiftShader); its PR closes #169 or comments the result, and #169 moves to milestone 1 (owner, 2026-11-30)
- [ ] **DRW-09**: Each half of the fixture comparison states where it runs: WebGL 2 headless in `npm run check`; WebGPU where a device is really available, as a separate check outside the pre-push hook if not headless. It is never claimed as checked where it is not (owner, 2026-11-30) *(Since the owner's decision of 2026-12-14 (#195 issuecomment-7689785186): phase 3 delivers the WebGL 2 half; the WebGPU half moved to #389.)*

### Wire types (#175)

- [x] **WIRE-01**: Wire types exist for point, vector, plane (frame), domain, curve, surface, solid, mesh, number, integer, boolean, text and colour
- [x] **WIRE-02**: Each type has a JSON form with a schema, a family colour and a label naming its type in the editor (one dot per port; the owner, 2026-11-30), refusal of a wrong wire, a 3D preview or a node readout, and the unambiguous conversions
- [x] **WIRE-03**: Curves and points carry persistent names, as faces do
- [x] **WIRE-04**: Existing nodes keep working; pipe and sweep paths and the extrude outline also accept a curve wire (the owner, 2026-11-30: revolve outlines and sweep sections keep their JSON outline, a written limit, listed on #176)
- [x] **WIRE-05**: A curve built by one node and wired into a pipe and a sweep equals the inline form to 1e-12
- [x] **WIRE-06**: The format version and the stability rules of `docs/formats.md` are respected

### Seeds (#177)

- [ ] **SEED-01**: `core` has a counter-based generator (Philox/Threefry, or a PCG hash) and a sequential stream (PCG or xoshiro), each with its citation
- [ ] **SEED-02**: Uniform, normal and integer draws; Fisher–Yates shuffle; Walker alias weighted choice; Vitter reservoir k of n
- [ ] **SEED-03**: Nodes for random numbers, jitter, random reduce, shuffle and weighted pick, each with a seed port
- [ ] **SEED-04**: Same seed gives the same values on every platform (fixed test vectors)
- [ ] **SEED-05**: Inserting an item leaves the other items' values unchanged
- [ ] **SEED-06**: Draws pass mean, variance and χ² checks at a stated sample size

### Materials (#196)

- [ ] **MAT-01**: A materials library as plain data with a versioned schema: stable id, standard or grade, physical values with sources (density first), glTF appearance, sheet thicknesses where relevant
- [ ] **MAT-02**: Colours, transparencies and finishes are variants of one entry
- [ ] **MAT-03**: Libraries extend one another by id, pinned by hash
- [ ] **MAT-04**: `look/material` takes a library id, and mass properties take the density from the part's material
- [ ] **MAT-05**: First entries (S235, S355, C45, bolts 8.8/10.9/12.9, A2, A4, 6061, 6082, brass, PLA, PETG, PMMA, MDF, birch plywood), each value with its source
- [ ] **MAT-06**: A document reports a weight per part from its materials
- [ ] **MAT-07**: The editor's pottery presets are library entries

### Boolean speed (#66)

- [ ] **BOOL-01**: Boolean classification uses a bounding volume hierarchy instead of rays against each solid's whole tessellation
- [ ] **BOOL-02**: Cutting six windows one by one (#66's `D-six-windows` repro) no longer doubles per cut: in one run, the 6th cut takes at most 1.5 times the 1st. No absolute budget in seconds (owner, 2026-11-30)
- [ ] **BOOL-03**: The results keep their volumes (23091 − N·1830.9 mm³ for N windows) and stay closed 2-manifolds

## v2 Requirements

Milestones 2 to 4 of `docs/roadmap.md`, planned when each starts (lists and lacing #176, node docs #178, curve families
#180 to #182, exact p-curves #32, sketch constraints #197, `nurbs-view`, glTF export #143, and
the rest).

## Out of Scope

| Feature | Reason |
|---------|--------|
| Editing `docs/roadmap.md` | Changed only by its own PR (owner, 2026-11-30) |
| npm packages, documentation site | "No rush" (roadmap decision) |
| OpenUSD export | Roadmap decision |
| xeokit code | Design reference only, AGPL-3.0 |
| Changes to what the editor or the viewer already show | Milestone 1 requires "no visible change" on the existing fixtures; additions the issues ask for (#175's wire colours and shapes, #177's nodes) are in scope |
| Fields as wire types | #175: "Field comes later, see the fields sub-issue" |

## Traceability

Which phases cover which requirements. Updated during roadmap creation.

| Requirement | Phase | Status |
|-------------|-------|--------|
| ENG-01 | Phase 1 | Complete (#221) |
| ENG-02 | Phase 1 | Complete (#221) |
| ENG-03 | Phase 1 | Complete (#221) |
| ENG-04 | Phase 1 | Complete (#221) |
| ENG-05 | Phase 1 | Complete (#221) |
| ENG-06 | Phase 1 | Complete (#221) |
| ENG-07 | Phase 1 | Complete (#221) |
| ENG-08 | Phase 1 | Complete (#221) |
| ENG-09 | milestone 3 (#227) | Moved out (owner, 2026-12-03 and 2026-12-10) |
| SCN-01 | Phase 2 | Complete (#295, #301, #349) |
| SCN-02 | Phase 2 | Complete (#295, #301, #349) |
| SCN-03 | Phase 2 | Complete (#295, #301, #349) |
| SCN-04 | Phase 2 | Complete (#295, #301, #349) |
| SCN-05 | Phase 2 | Complete (#295, #301, #349) |
| SCN-06 | Phase 2 | Complete (#295, #301, #349) |
| DRW-01 | Phase 3 | Pending |
| DRW-02 | Phase 3 | Pending |
| DRW-03 | milestone 5 (#389) | Moved out (owner, 2026-12-14, issuecomment-7689785186) |
| DRW-04 | milestone 5 (#389) | Moved out (owner, 2026-12-14, issuecomment-7689785186; the planner's reading, D-32, flagged) |
| DRW-05 | milestone 3 (#390) | Moved out (owner, 2026-12-14, issuecomment-7689785186) |
| DRW-06 | Phase 3 | Pending |
| DRW-07 | milestone 5 (#389) | Moved out (owner, 2026-12-14, issuecomment-7689785186) |
| DRW-08 | Phase 3 | Pending |
| DRW-09 | Phase 3 (WebGL 2 half); WebGPU half to milestone 5 (#389) | Pending |
| WIRE-01 | Phase 4 | Complete (#228) |
| WIRE-02 | Phase 4 | Complete (#228) |
| WIRE-03 | Phase 4 | Complete (#228) |
| WIRE-04 | Phase 4 | Complete (#228) |
| WIRE-05 | Phase 4 | Complete (#228) |
| WIRE-06 | Phase 4 | Complete (#228) |
| SEED-01 | Phase 5 | Pending |
| SEED-02 | Phase 5 | Pending |
| SEED-03 | Phase 5 | Pending |
| SEED-04 | Phase 5 | Pending |
| SEED-05 | Phase 5 | Pending |
| SEED-06 | Phase 5 | Pending |
| MAT-01 | Phase 6 | Pending |
| MAT-02 | Phase 6 | Pending |
| MAT-03 | Phase 6 | Pending |
| MAT-04 | Phase 6 | Pending |
| MAT-05 | Phase 6 | Pending |
| MAT-06 | Phase 6 | Pending |
| MAT-07 | Phase 6 | Pending |
| BOOL-01 | Phase 7 | Pending |
| BOOL-02 | Phase 7 | Pending |
| BOOL-03 | Phase 7 | Pending |

**Coverage:**
- v1 requirements: 46 total
- Mapped to phases: 46
- Unmapped: 0 ✓
- Moved out of milestone 1 (counted above with their new home): ENG-09 (milestone 3, #227); DRW-03, DRW-04, DRW-07 and DRW-09's WebGPU half (milestone 5, #389); DRW-05 (milestone 3, #390)

---
*Requirements defined: 2026-11-30*
*Last updated: 2026-12-14 after the owner narrowed phase 3 (#195 issuecomment-7689785186): DRW-03, DRW-04, DRW-05, DRW-07 and DRW-09's WebGPU half moved; before that 2026-11-30, after roadmap approval (DRW-08, DRW-09, BOOL-02 changed by the owner)*
