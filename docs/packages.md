# Splitting into packages

The plan is for this library to become several packages in a monorepo. This note records the current module
boundaries and how they would map to packages, so new code respects them now.

## Layers today

| Folder | What it holds | Depends on |
|---|---|---|
| `core`, `eval` | NURBS data, evaluation, fitting, intersection, tessellation (upstream verb, plus `Fit`, `Sweep`, `Offset`, `Transfinite`, `Fair`, `THB`) | each other |
| `geom` | object wrappers (`NurbsCurve`, `NurbsSurface`, …) | core, eval |
| `solid` | B-reps, surface/surface intersection, Booleans, fillets (new edges and own edges, `BrepEdges`), triangle meshes, makeability checks, implicit solids and lattices (`Implicit`), differential growth (`Growth`), parameterised primitive solids (`solid/primitives/`: `Profile`, `Profiles`, `Polyhedra`, `Primitives`, `Catalog`, and the Grasshopper-style builders `Nodes`), and the edges and seams of a Boolean result as lines (`FaceEdges`) | core, eval |
| `recipes` | parametric objects (vessels, mug, appliance, …) | core, eval, solid |
| `model` | the feature tree: documents of parameters and features regenerated into named solids (`Model`, `Expr`) | core, eval, solid |
| `io` | file formats: STEP export of B-rep results (`Step`) | core, eval, solid |
| `view` | `Inspect`, display data for curves, surfaces, B-reps and meshes | core, eval, solid |
| `scene` | the scene (#194): what is shown, as glTF 2.0 data. Its types (`Gltf`), how a part is built from an engine mesh (`Scenes.part`) and read back, and how .glb and .gltf files are written and read (`Scenes`). Plain data: no engine, no view, no package, no framework | core (for `core/Fdlibm` only) |
| `engine` | the graph engine: evaluates documents for a page, a worker or a Node script through a typed message protocol (`Engine`, `EngineClient`, `Meshes`; [engine.md](engine.md)). It emits scenes (`Parts`) | core, eval, solid, model, scene |
| `playground/`, `viewer/` | single-file web apps (three.js) | the library |
| `experimental` | parked work that no model, recipe or app uses yet: `IGA` (isogeometric analysis). Not in `src/index.ts`; import it by path (`dist/experimental/IGA.js`) | core, eval |

Dependencies only point down this table: no folder imports from one below it.

## Proposed packages

1. **nurbs**: `core`, `eval`, `geom`. `core` and `eval` import each other (the bounding box trees in `core` use
   `eval`), as they did upstream, so they belong in one package.
2. **mesh**: `TriMesh`, `MeshBVH`, `Makeable`, `Implicit`, `Growth`. These depend only on `core/Data`, `core/Vec`, `core/Fdlibm` and each other, so they
   can serve any mesh, not just ours.
3. **brep**: `Brep`, `SurfaceIntersect`, `BrepBoolean`, `BrepShell` (with `Seams`), `ShellMesher`, `MassProperties`, `Clearance`, `Extrusion`, `Lathe`, `Fillet`, `Shell`, and the primitives (`solid/primitives/`). Depends on nurbs and mesh.
4. **recipes**: depends on nurbs and brep.
5. **model**: `model/`. Depends on nurbs and brep. The modelling front end that recipes and apps build on.
6. **io**: `io/Step.ts`. Depends on nurbs and brep. It could live in brep; on its own it keeps file formats out of the
   modelling package, and new formats (IGES, 3MF) join it.
7. **inspect**: `view/Inspect.ts`, which turns objects into plain layers. Depends on nurbs, brep and mesh.
8. **engine**: `engine/`. Depends on nurbs, brep and model. Evaluates documents off the main thread for the editor, Node
   scripts and 507; the apps talk to it through its protocol.
9. **apps**: the playground, the viewer and the editor, which depend on everything above and on three.js.

## Rules to keep the split easy

* Don't import from a layer above (for example `solid` must not import from `recipes` or `view`).
* `TriMesh`, `MeshBVH`, `Makeable`, `Implicit` and `Growth` import nothing from the B-rep code.
* Rendering code (three.js) stays in the apps; `Inspect` returns plain arrays.
* `src/index.ts` is generated; each package would get its own index the same way.

The first two rules are checked by `npm run layers` (`scripts/check-layers.mjs`), on every commit and in the nightly gate. The
table in that script is the source of truth: narrowing it is always fine, widening it needs a line here saying
why.

Changes to the table, recorded:

* The `engine` row (#193) widens the table. The engine evaluates model documents and packs solid meshes, so it sits above
  `model` and `solid`, and no folder of the library imports it: it is a leaf, and it can become its own package.
* `geom` no longer depends on `exe` (#193): the worker dispatcher is gone, and verb's `…Async` methods compute on the
  calling thread. That narrows the table.
* The mesh modules may also import `core/Fdlibm` (#270): the elementary functions in software (a port of fdlibm), which
  every file in `src/` uses instead of `Math.sin`, `Math.pow` and the others so that results have the same bits on every
  JavaScript engine. It imports nothing, and `core/Vec`, which the mesh modules already use, depends on it.
* The `scene` row and the engine's import of it (#194) widen the table. The owner decided on 2026-12-10 (issue #194,
  issuecomment-7600426552) that the scene is glTF 2.0 itself and sits in a new layer underneath the engine and the apps:
  the engine emits scenes (SCN-05), so `engine` imports `scene`; `scene` itself imports no layer but `core`, and of
  that only `core/Fdlibm`, which a material's colour needs (the sRGB transfer function through `Fdlibm.pow`, so the bits
  agree on every engine). `SCENE_ALLOWED` in `scripts/check-layers.mjs` narrows the table at once: a file under
  `src/scene` may import only `core/Fdlibm.ts` and the scene's own files, checked as `MESH_ALLOWED` is. The scene is
  the proposed package "scene", between `core` and the engine.
