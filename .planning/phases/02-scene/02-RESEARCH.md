# Phase 2: Scene — research and design

**Issue:** #194. **Requirements:** SCN-01 to SCN-06. **Depends on:** phase 1 (the engine, on main since #221).
**Started on:** the owner's choice "#66 now, phase 2 after" (2026-12-02 23:36 UTC, relayed). Plan first, no code
before the owner's review. **Asked of the design:** leave room for exact data (surfaces, trim curves, edge curves)
to join the scene later, for milestone 5's exact view (#254, planned in PR #262, not merged).

## 1. What is shown today, and how (main at 13112d6)

| app | gets geometry from | carries | draws |
|---|---|---|---|
| editor (`editor/main.tsx`) | the engine (`EngineClient`, view "editor") | `MeshArrays`: `pos` f32, `idx` u32, `face` u32 per triangle, `names`, `normal` f32 (9 per triangle, exact, 0 where none); `looks`; shelf layout computed in the editor (`editor/shelf.ts`) | faces, one material, looks (`editor/looks.ts`), face picking by name; **no edges, seams, zebra, curvature or sections** |
| viewer (`viewer/`) | `Inspect` (`src/view/Inspect.ts`) in its own worker, no engine | `View`: layers (points, lines, mesh) as plain arrays, normals, `pick` item indices, fields, dashed seams; items with facts | faces, trim and natural edges, dashed seams, fillet rails, zebra and isophotes, curvature fields, picking by item |
| playground | its own worker | `THREE.Mesh` | out of scope (not in SCN-05) |

So the same thing is described twice (`MeshArrays` and `View`), and only `Inspect.brep` makes edge and seam
polylines (by walking each face's uv loops). The engine sends none. `ShellMesher` samples every edge to mesh the
view mesh (`samples`: parameters and vertex ids) but does not return them. Exact edges exist as `ShellEdge` (curve,
p-curves, faces left and right) in `src/solid/BrepShell.ts`.

Byte equality that must hold: `test/fixtures/engine-meshes.json` (analysis, view and STL digests per fixture key),
`test/testEngine*.cjs`, `test/testEditorMeshes.cjs`, `test/testDeterminism.cjs` with `mesh-hashes.json`,
`test/testInspect.cjs`, and 507's planned probe (the same analysis digest).

## 2. Design

**Where.** A new folder `src/scene`, plain data only: types, the codec, `Scene.fromView`. It imports `core` and
`view` (to extend `View`); `engine` gains `scene`; the new rows go into `scripts/check-layers.mjs` with a line in
`docs/packages.md` (as for the engine). The layer check gets a rule it lacks today: no `three`, `react` or
`react-dom` import under `src/` (SCN-04, and phase 3's DRW-01 builds on it).

**Shape** (TypeScript types are the documentation, with a JSON schema generated for the JSON form):

```
Scene    { scene: 1, parts: Part[], overlays?: ViewLayer[], items?: ViewItem[], ...extras }
Part     { id, name, mesh: Mesh, edges?: Lines, seams?: Lines, look?: Look, transform: number[16], ...extras }
Mesh     { pos, idx, face, normal, names }     // the engine's MeshArrays, the same typed arrays
Lines    { pos, idx, edge?, names? }           // segments; edge = which named edge each segment belongs to
```

- **Part = one output, or one shelf piece.** `transform` is a 4×4 column-major matrix in 64-bit numbers. **The engine
  never lays parts out** (the owner's decision on #194, 2026-12-03): it emits every part at its model position (identity transform) with its
  exact bounds. Layouts are a way of looking at parts (they read `view`, which `Graph.hash` leaves out of the
  engine's cache key), and they are many: the shelf (editor/shelf.ts) and 2D nesting on sheets (today in 507,
  `packages/fab/src/laser.ts`) exist, exploded views and assemblies will come. So `src/scene/Layout.ts` defines one
  interface (parts with exact bounds in; a transform and a frame per part, frames and labels out), with the shelf
  and a nesting layout as its first two implementations. Apps pick one and set the transforms in their own scene;
  labels are drawn by the apps.
- **In memory** (engine to app, `postMessage`): typed arrays, transferred. A part's `mesh` holds **the same typed
  arrays** as the reply's `pos`, `idx`, `face`, `normal`, so nothing is copied and every digest stays as it is.
- **On disk / as JSON** (`SceneCodec.write` / `read`): glTF's split. The JSON holds `buffers` (one, base64 or a
  separate .bin), `bufferViews` and `accessors`; every typed array becomes an accessor reference. Read back, every
  array is bit-equal and every field, known or unknown, deep-equal (SCN-02, SCN-03, SCN-06).
- **Extras** pass through: any field the types do not name, at any level, is kept (the engine's rule, protocol
  names reserved).

**Room for exact data (asked by the owner).** Reserved now, filled by milestone 5 (#254), checked by a test today:
- `Part.exact?: { faces: ExactFace[], edges: ExactEdge[] }`, with `ExactFace { name, surface: NurbsRef, loops }`
  and `ExactEdge { name, curve: NurbsRef, faces: [string, string] }`, where `NurbsRef` points to accessors (knots,
  control points as 64-bit, weights) exactly as the mesh does. Face and edge **names** are the same strings as the
  mesh's `names` and the lines' `names`, so a picked triangle leads to its exact face.
- Phase 2 defines the types and the codec handles them (a test round-trips a part carrying a cylinder face and a
  circle edge, bit for bit); the engine does not fill them yet. That keeps milestone 5 an addition, not a format
  change, and matches glTF's lesson (64-bit for exact data, `docs/research/viewers.md` §6).

**Edges and seams.** From the meshes themselves, so they always match what is drawn:
- view mesh: `ShellMesher` returns its edge samples (vertex ids per edge, seams flagged); `Lines` index the mesh's
  `pos`, no new points;
- analysis mesh: the segments where the triangles' face names differ.
The editor does not draw them in this phase (no visible change); phase 3's adapter does.

**The viewer.** Its worker keeps `Inspect`, then turns the `View` into a scene (`Scene.fromView`: mesh layers to
parts, line and point layers to overlays, items kept); `viewer/main.ts` draws from the scene. The pixels stay as
they are because the arrays are the same numbers (checked array by array).

## 3. Questions for the owner (at the plan review)

1. **Edges of the analysis mesh:** from face-name boundaries (no seams there), and seams only on the view mesh. OK?
2. **Answered** (the owner's decision on #194, 2026-12-03): the engine does not lay parts out; layouts live in `src/scene` behind one interface,
   because there are many (shelf, 2D nesting, more to come).
   **Decided (the owner, #194, 2026-12-03):** `view.layouts` (named entries, each with a `kind` and its params)
   replaces `view.shelf`, with no default key: the default is no layout. A conversion script rewrites nurbs-ts's
   documents; 507's are converted when 507 next moves. Kerf goes with the machine settings, never in a layout.
   A converted document no longer opens on the shelf by itself: the editor lets the user pick (it may remember the
   last choice per document outside the format).
3. **The exact-data slot** as above (reserved types, round-trip test, not filled until #254). OK, or keep it out
   of phase 2 entirely?
