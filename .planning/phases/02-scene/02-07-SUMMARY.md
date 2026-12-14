---
phase: 02-scene
plan: 07
subsystem: apps-and-engine
tags: [gltf, editor, viewer, engine-protocol, shelf, performance, gc]
requires:
  - phase: 02-scene
    provides: "PR 1 (#295) and PR 2 (#301) merged into main at c464fa5; 02-06's pair mode for the pictures"
provides:
  - "The editor draws result, refine and part replies from Scenes.parts( reply.scene ) (editor/geometry.ts geometryOf)"
  - "src/scene/Shelf.ts: Shelf.layout and Shelf.arrange (each part node's translation), exported as Shelf"
  - "ENGINE_PROTOCOL 2: result, refine and part replies carry the glTF scene alone (no pos, idx, face, names, normal)"
  - "The viewer draws from ViewScene.of / ViewScene.read; Inspect.brep draws its edges with FaceEdges.lines"
  - "Meshes.pack, analysis and view take { reuse : true } (PackOptions); the engine packs into reused working buffers"
affects: [02-08, 507 (on hold: reads the scene when it resumes)]
tech-stack:
  added: []
  patterns: ["engine packed mesh in reused working buffers, copied into the scene at once", "exact inline arithmetic in Vec's order instead of allocating helpers on hot paths"]
key-files:
  created: [editor/geometry.ts, src/scene/Shelf.ts, test/testEditorScene.cjs, test/testSceneShelf.cjs, test/testViewerScene.cjs]
  modified: [editor/main.tsx, editor/shelf.ts, viewer/worker.ts, viewer/main.ts, src/engine/Engine.ts, src/engine/Protocol.ts, src/engine/Meshes.ts, src/solid/FaceEdges.ts, src/view/Inspect.ts, src/index.ts, scripts/check-page/data.mjs, scripts/check-page/speed.mjs, scripts/check-page/screens.mjs, examples/engine.mjs, docs/engine.md, docs/check-pages.md, test/support/engineHash.cjs, test/fixtures/engine-meshes.json, test/testEngine.cjs, test/testEngineScene.cjs, test/testEngineValues.cjs, test/testEditorWorkerValues.cjs, test/testScene.cjs]
key-decisions:
  - "ENGINE_PROTOCOL 1 -> 2: the flat mesh fields leave the result, refine and part replies (the owner's decision of 2026-12-11, issuecomment-7618867097); the five names stay reserved in PROTOCOL_FIELDS"
  - "engine-meshes.json re-derived as digests of each reply's scene part, anchored on the recorded flat digests at 0c8156a (30 keys)"
  - "The pottery sample's remaining cost was V8 full collections set off by the external memory of fresh packed-mesh ArrayBuffers, not the scene's own work: the engine now packs into reused working buffers"
  - "core/Vec left unchanged: FaceEdges computes its distances inline in Vec's order (same bits), so the speed comparison stays the scene's"
status: complete
plan_head_before: 15eea0e8f4fd22ab848459470a32df645c29f0b9
plan_head_after: 9bc9c65646398bbe1bde23727669809f98bf4161
commits: 7
metrics:
  started: 2026-12-11T16:27:43Z
  completed: 2026-12-11T21:45:00Z
  duration: "5 h 17 min, with the owner's pause from 18:00 to the resume"
actuals:
  tokens: 40600
  tasks: 3
  commits: 7
---

# Phase 2 Plan 07: the apps on the glTF scene, ENGINE_PROTOCOL 2, and the pottery sample under 5% Summary

**The editor and the viewer draw from glTF scenes, the engine sends the scene alone (ENGINE_PROTOCOL 2), and after the owner's "trace and cut" all 12 samples stay within 5% of main (the pottery shelf at -4.97%) with 32 of 32 picture pairs at 0 differing pixels.**

## Where

- Code: `/Users/mor/dev/nurbs-ts/.claude/worktrees/194-scene-apps`, branch `claude/194-scene-apps` (PR 3, base main), at
  `9bc9c65`, clean tree. Not pushed. Main's #300 is not merged in (the coordinator merges it after this plan).
- Commits since the ledger's `15eea0e` (7, measured with `git rev-list --count`):

| Commit | What |
|---|---|
| `7a35e3d` | Task 1: the editor draws single outputs from `Scenes.parts( reply.scene )[0]` (`editor/geometry.ts` `geometryOf`; `toGeometry` gone) |
| `0c8156a` | Task 2: `src/scene/Shelf.ts` (`layout`, `arrange`), the editor's shelf lays parts out on the scene's part nodes |
| `a45f5cb` | Amendment: no flat mesh fields in result, refine and part replies, `ENGINE_PROTOCOL` 2, every reader on the scene, `--strip-flat` removed, docs/engine.md |
| `40aceda` | testScene's digests through the scene (`engineHash.meshDigest`): I missed this reader in `a45f5cb` |
| `f4a90ed` | Task 3: the viewer on `ViewScene.of` / `ViewScene.read`, `Inspect.brep` on `FaceEdges.lines` |
| `45f331d` | Cut: the engine packs its meshes into reused working buffers (no more full collections) |
| `9bc9c65` | Cut: `FaceEdges` measures distances without allocating (same bits), the lines in half the time |

## What was built

- **Editor (Task 1):** result, refine and part replies are drawn from the scene part: position, normal and index are the
  scene's own views, no split or normal averaging on the page. `test/testEditorScene.cjs` (7 tests: vase, 507/D,
  cone-cut, a pottery vessel with material and bands, a union under two materials, an empty part, `light`): byte-equal
  vertices, normals and per-vertex faces to the editor's own split at 8f7c34a, the same triangles, box, index and groups
  after `dress`.
- **Shelf (Task 2):** `Shelf.arrange( scene, spec )` writes each part node's `translation` from the layout (boxes from
  the POSITION accessor's min and max), keeps every other glTF field, shares the buffers, leaves a part without
  triangles in place. `editor/shelf.ts` re-exports it; testCeramics unchanged (16 passing).
- **Amendment (the owner's decision of 2026-12-11):** the engine's mesh replies carry the scene alone; `looks` stays;
  `ENGINE_PROTOCOL` 2; `MeshArrays` removed. Readers switched: check page data (`data.mjs` builds the packed mesh locally
  and checks the engine's scene is made from it), speed table, `examples/engine.mjs`, the specs. docs/engine.md says the
  fields are gone, why (performance first, 507 on hold) and that Versions is 2.
- **Viewer (Task 3):** the worker posts `{ ok, id, ms, solid, scene }` with `ViewScene.of( view )`, the scene's one buffer
  transferred; main reads `ViewScene.read`. `Inspect.brep` takes its trim, natural and seam lines and the per-face lengths
  from `FaceEdges.lines`. `test/testViewerScene.cjs` (2 tests): all 20 examples read back byte-equal to the old `pack()`
  (re-typed from 8f7c34a), every buffer transferred once, each .glb valid in the Khronos validator.

## Digests

`test/fixtures/engine-meshes.json` was re-derived in `a45f5cb`: the hashed bytes changed because the replies no longer
carry the flat arrays the old recipe hashed. `engineHash.digest` now hashes the reply's scene part (`flatDigest` keeps the
old recipe). The re-derivation ran at `0c8156a`, flat fields still sent; for each of the 30 keys the reply's flat digest
was first checked against the recorded one ("30 keys: every flat digest is the recorded one"), then its scene digest was
written in place. 60 digest lines changed, nothing else. No later commit changed a digest.

## The speed table (D-07), and the cut

**Stop at f4a90ed:** pottery 9.33% added (before 17 992 ms, after 19 812 ms, 9 runs), reported; the owner decided to trace
and cut it first.

**Trace** (a scratch stage timer, one process per build, and `--trace-gc` / `--trace-incremental-marking`):

| Pottery edit, one process | before 8f7c34a | after f4a90ed | after, scene skipped | after 45f331d |
|---|---|---|---|---|
| Whole edit until the shelf reply | 14.0-14.1 s | 16.1-16.6 s | 14.0-14.2 s | 14.5-14.6 s |
| `Meshes.analysis` (code unchanged by the phase) | 13.1-13.2 s | 14.4-15.2 s | 13.1-13.4 s | 13.1-13.3 s |
| `Parts.lines` + `Parts.of` | none | 0.09 + 0.37-0.40 s | none | 0.08 + 0.36 s |
| Full (mark-compact) collections | 0 | 8, 0.73 s | 0 or 1 | 0 or 1, 0.02-0.05 s |

The scene's own work was about 0.45 s; the rest was V8. Each full collection was started by "external memory pressure".
The live heap after a forced collection was the same with and without the scene (2412 MB), so nothing was kept. The
cause: each output's fresh packed-mesh ArrayBuffers (about 430 MB an edit, now only an input to `Scenes.part`) lived on
while the scene was made from them and reached the old generation. Their external memory set off full collections of a
heap of several GB, and the incremental marking before each one also slowed the engine's other work.
Cut 1 (`45f331d`): the engine packs into reused working buffers (`{ reuse : true }`), the same bytes.
A second change, keeping `Scenes.part`'s own temporary arrays between calls, took the collections only from 8 to 7, and
measured nothing on top of cut 1; it was left out. Cut 2 (`9bc9c65`) came from "Box less a cone, rounded", which was over
5% at `45f331d` (6.64%, then 8.54% on a re-run). Its CPU profile showed half of `Parts.lines` in `Vec.normSquared` (a
reduce with a closure) and in the arrays of `Vec.dist`, `Vec.sub` and `Vec.mul`. `FaceEdges` now does that arithmetic
inline, in Vec's order: the same bits, checked by hashing `Parts.lines` and `FaceEdges.lines( r, null )` for 115 outputs
(fixtures, sample files, the 12 samples), 115 of 115 equal. `Parts.lines` on the box: 2.61 -> 1.24 ms.

**Final table at `9bc9c65`** against 8f7c34a: one sample per process run, 9 runs each, each build in its own process;
pottery with `NODE_OPTIONS=--max-old-space-size=8192` and `--edit nodes.EBA_cup.in.outer`. Added = median paired
difference / median before; the scene's share is information.

| Sample | before | after | added | scene's share |
|---|---|---|---|---|
| **Pottery of ancient Italy, by period and form** | 17 423.0 ms | 16 518.7 ms | **-4.97%** | 2.97% |
| Art nouveau vase | 2 015.0 | 2 018.7 | 0.08% | 0.58% |
| Vine column | 1 944.3 | 1 981.8 | 1.58% | 0.65% |
| Fern sprout | 600.9 | 607.3 | 1.13% | 0.64% |
| Tulip lamp | 756.8 | 762.4 | -0.01% | 0.50% |
| Helix frames: planes facing every way | 156.6 | 157.3 | 0.70% | 0.62% |
| Wall bracket, with options | 520.8 | 515.2 | 0.13% | 0.54% |
| Box less a cone, rounded | 82.3 | 89.0 | 2.24% | 2.85% |
| Crank and connecting rod | 344.6 | 349.8 | -0.19% | 0.68% |
| 507: flywheel with a pin | 1 676.3 | 1 676.9 | 0.47% | 0.32% |
| 507: six windows | 733.8 | 752.9 | 3.14% | 0.36% |
| 507: rim and spoke | 169.5 | 171.6 | 1.35% | 0.91% |

12 of 12 within 5%, every buffer transferred once on both builds. Pottery hands over 197.8 MB until the redraw, against
430.5 MB before, for the same 7 422 680 triangles. Pottery measured -3.50% at `45f331d`; the box -0.81% at `9bc9c65` in a
first run, 2.24% in the table's.

## Pictures

Pair mode against 8f7c34a at `9bc9c65` (clean tree, apps rebuilt): **editor 12 of 12 and viewer 20 of 20 at 0
differing pixels**, none refused. Earlier, at their own commits: the vase and "507: six windows" (7a35e3d), "Crank and
connecting rod" and the pottery shelf (0c8156a), all 0 pixels. The viewer's examples: scratch digests of every layer,
8f7c34a against f4a90ed, 20 of 20 equal. A lines or mesh layer with an empty index list draws nothing either way: before,
it carried the mesh's vertices, and `ViewScene` reads it back empty (its documented limit).

## Checks run

One spec at a time, after `npm run build` (the last run of each, on the tree that was committed):

| Spec | Passing |
|---|---|
| testEngine | 33 |
| testEngineScene | 8 |
| testEngineViews | 14 |
| testEngineNode | 6 |
| testEngineValues | 12 |
| testEditorWorkerValues | 6 |
| testEngineEditor | 2 |
| testSceneSpeed | 9 |
| testScene | 49 |
| testEditorScene | 7 |
| testScenePage | 14 |
| testCheckPage | 14 |
| testSceneShelf | 3 |
| testInspect | 9 |
| testViewerScene | 2 |
| testViewScene | 11 (at f4a90ed) |
| testScreens | 15 (at a45f5cb) |
| testCeramics | 16 (at 0c8156a) |

`npm run typecheck`, `layers`, `lint` (0 errors, 46 warnings, cap 50) and `ratchets` (tolerance literals 455, silent
catches 11, none risen) pass. `npm run editor` and `npm run viewer` build. Not run: npm test, gate:fast, gate:full.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] testScene digests after the re-derivation**
- **Found during:** Task 3's checks
- **Issue:** `a45f5cb` made `engineHash.digest` read a scene; testScene still passed packed meshes, so 6 of its tests failed
- **Fix:** `engineHash.meshDigest` (the scene `Parts.of` makes from a packed mesh); `digest` now refuses a value with no scene
- **Files modified:** test/support/engineHash.cjs, test/testScene.cjs
- **Commit:** `40aceda` (so `a45f5cb` alone has 6 failing testScene tests)

### Other deviations

- **The amendment over the plan:** the plan said "MUST NOT remove a flat reply field" and "no existing test changed". The
  owner's decision of 2026-12-11 supersedes both: testEngine, testEngineScene, testEngineValues, testEditorWorkerValues
  and testScene changed with the protocol, as did engineHash and the fixture. testCeramics is unchanged.
- **Performance cuts beyond the plan** (the owner's decision of 2026-12-11, "trace and cut"): `45f331d` and `9bc9c65`,
  both the same bytes, with the measured effect in each commit body.
- **`--strip-flat`** existed from `7a35e3d` to `a45f5cb` only: the replies no longer carry anything to strip.

## Known limits

- The engine's working buffers keep the size of the largest mesh packed so far (written in docs/engine.md).
- Known and out of scope: 7 pottery vessels fail in the browser with "Maximum call stack size exceeded" (#312).

## Self-Check: PASSED

- Files exist in the code worktree: editor/geometry.ts, src/scene/Shelf.ts, test/testEditorScene.cjs,
  test/testSceneShelf.cjs, test/testViewerScene.cjs.
- Commits `7a35e3d`, `0c8156a`, `a45f5cb`, `40aceda`, `f4a90ed`, `45f331d`, `9bc9c65` are ancestors of `claude/194-scene-apps` HEAD.
