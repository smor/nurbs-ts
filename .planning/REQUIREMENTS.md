# Requirements: nurbs-ts, milestone 1 "One engine, one view"

**Defined:** 2026-11-30
**Core Value:** 507 builds its parts through the engine package, and the editor and the viewer draw through the one adapter with no visible change, while every result stays exact, deterministic and manifold.

Taken from the issues of GitHub milestone 1 and from `docs/roadmap.md` (milestone 1 column and its closing test). The
issue is the source of truth for each group; a requirement here never widens its issue.

## v1 Requirements

### Engine package (#193)

- [ ] **ENG-01**: The graph worker and the mesh packing (`editor/worker.ts`, `editor/meshes.ts`) live in an engine module with a typed message protocol
- [ ] **ENG-02**: A caller can evaluate a document (one output or the shelf) and receives the analysis mesh, then the view mesh
- [ ] **ENG-03**: A caller can request export files (STL now) and receives node states and failures
- [ ] **ENG-04**: The protocol passes fields it does not know through untouched
- [ ] **ENG-05**: One engine serves several views on a page and owns the content-hash cache
- [ ] **ENG-06**: `exe/Dispatcher` is replaced and verb's async methods keep working
- [ ] **ENG-07**: The editor runs on the engine with no visible change, and its tests pass unchanged
- [ ] **ENG-08**: A Node script evaluates a document through the same protocol
- [ ] **ENG-09**: 507 builds its parts through the engine module (checked in smor/507 through a `request` issue and its probe)

### Scene (#194)

- [ ] **SCN-01**: A plain-data scene extending `Inspect`'s `View` describes parts: mesh as transferable arrays, a face name per triangle, exact normals, edges and seams as polylines, a look, a transform
- [ ] **SCN-02**: Large arrays stay out of JSON as buffers and typed views, as glTF does
- [ ] **SCN-03**: Extra fields pass through untouched
- [ ] **SCN-04**: The scene has no framework and sits in the library's plain-data layers (`npm run layers` holds)
- [ ] **SCN-05**: The engine emits scenes, and the editor and the viewer read them
- [ ] **SCN-06**: A schema or TypeScript types document the scene, and a test round-trips one

### Drawing adapter (#195)

- [ ] **DRW-01**: One adapter is the only code that imports three.js, enforced by the layer check
- [ ] **DRW-02**: The adapter puts a scene, updates parts (mesh, transform, look, visibility), sets sections and the camera, picks a face name at a pixel, and renders to an image
- [ ] **DRW-03**: It uses `three.webgpu.js` (WebGPURenderer, WebGL 2 fallback), with zebra, curvature, looks and face-id shaders in TSL
- [ ] **DRW-04**: It batches parts (`BatchedMesh`), picks through a BVH or a GPU id buffer, and draws relative to the eye
- [ ] **DRW-05**: Drawing features (a material, an overlay, a tool) are added through a registration call
- [ ] **DRW-06**: The editor and the viewer draw through the adapter with no visible change, compared on fixtures
- [ ] **DRW-07**: The same pages work with WebGPU turned off (WebGL 2)

### Wire types (#175)

- [ ] **WIRE-01**: Wire types exist for point, vector, plane (frame), domain, curve, surface, solid, mesh, number, integer, boolean, text and colour
- [ ] **WIRE-02**: Each type has a JSON form with a schema, a colour and shape in the editor that forbid a wrong wire, a 3D preview, and the unambiguous conversions
- [ ] **WIRE-03**: Curves and points carry persistent names, as faces do
- [ ] **WIRE-04**: Existing nodes keep working; profiles, pipes and sweeps also accept a curve wire
- [ ] **WIRE-05**: A curve built by one node and wired into a pipe and a sweep equals the inline form to 1e-12
- [ ] **WIRE-06**: The format version and the stability rules of `docs/formats.md` are respected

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
- [ ] **BOOL-02**: Cutting six windows one by one (#66's `D-six-windows` repro) no longer doubles per cut; the time per cut is measured and stated in the test's budget
- [ ] **BOOL-03**: The results keep their volumes (23091 − N·1830.9 mm³ for N windows) and stay closed 2-manifolds

## v2 Requirements

Milestones 2 to 4 of `docs/roadmap.md`, planned when each starts (lists and lacing #176, node docs #178, curve families
#180 to #182, exact p-curves #32, sketch constraints #197, `nurbs-view`, headless render tests #169, glTF export #143, and
the rest).

## Out of Scope

| Feature | Reason |
|---------|--------|
| Editing `docs/roadmap.md` | Changed only by its own PR (owner, 2026-11-30) |
| npm packages, documentation site | "No rush" (roadmap decision) |
| OpenUSD export | Roadmap decision |
| xeokit code | Design reference only, AGPL-3.0 |
| Visible changes to the editor or the viewer | Milestone 1 requires "no visible change" |
| Fields as wire types | #175: "Field comes later, see the fields sub-issue" |

## Traceability

Which phases cover which requirements. Updated during roadmap creation.

| Requirement | Phase | Status |
|-------------|-------|--------|

**Coverage:**
- v1 requirements: 44 total
- Mapped to phases: 0
- Unmapped: 44 ⚠️

---
*Requirements defined: 2026-11-30*
*Last updated: 2026-11-30 after initial definition*
