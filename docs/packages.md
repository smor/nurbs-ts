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
| `view` | `Inspect`, display data for curves, surfaces, B-reps and meshes, and `ViewScene`, which writes such a view as a scene | core, eval, solid, scene |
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
7. **inspect**: `view/Inspect.ts`, which turns objects into plain layers, and `view/ViewScene.ts`, which writes a view as a
   scene. Depends on nurbs, brep, mesh and scene.
8. **engine**: `engine/`. Depends on nurbs, brep, model and scene. Evaluates documents off the main thread for the editor,
   Node scripts and 507; the apps talk to it through its protocol.
9. **scene**: `scene/`. What is shown, as glTF 2.0 data ([scene.md](scene.md)). It depends on nothing but nurbs's
   `core/Fdlibm` (one function of it, for a colour), so it can serve any app, and no engine or view code.
10. **apps**: the playground, the viewer and the editor, which depend on everything above and on three.js.

Two more are planned for sketches (#197), and will be the repository's first workspaces (#319). The owner decided on
2026-12-12 that sketches are built as dedicated monorepo packages first and integrated into the kernel later; the
layout below is the proposal's ([research/sketches-proposal.md](research/sketches-proposal.md), section 4). Neither
exists yet, and the layer table does not list them until #319 adds them:

* **constraints** (`packages/constraints`): the solving core shared by sketches, joints (#152) and rigging (#313):
  expression trees with exact derivatives, exact elimination, damped Newton, SVD and a named report. No geometry;
  depends on nothing.
* **sketch** (`packages/sketch`): the 2D sketch (entities, constraints, 2D constructions, arrangement, named regions,
  SVG). Depends on `constraints` and only on `core` and `eval` (part of the future nurbs package); in `src/`, only the `model`
  layer will import it.

## Rules to keep the split easy

* Don't import from a layer above (for example `solid` must not import from `recipes` or `view`).
* `TriMesh`, `MeshBVH`, `Makeable`, `Implicit` and `Growth` import nothing from the B-rep code.
* Rendering code (three.js) stays in the apps; `Inspect` returns plain arrays.
* The package rule: a file in `src/` imports a package only when it is a runtime dependency in `package.json`
  (`dependencies`: `cdt2d` and `robust-in-sphere` today), and a file under `src/scene` imports no package and no library
  file but `core/Fdlibm.ts`. A framework (three.js, React, React Flow) is a dependency of an app, never of `src/`.
* `src/index.ts` is generated; each package would get its own index the same way.

The layer rules and the package rule are checked by `npm run layers` (`scripts/check-layers.mjs`), on every commit and in the nightly gate. It reads
every import form (`import`, `export … from`, a side-effect import, `import = require`, a dynamic import, an import type and a
`require` call) with TypeScript's own parser, so comments, strings and regex literals neither hide an import nor make one. The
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
* The `view` row gains `scene` (#194) and widens the table. The view layer turns an Inspect view into a scene
  (`ViewScene`, `src/view/ViewScene.ts`) by one function, so that every field of a view has its place in the glTF scene
  and the viewer can read it back. This is reading 3 of the owner's comment of 2026-12-10 on #194
  (issuecomment-7601860089): the scene layer sits below `view`, so the view imports the scene and the scene needs
  nothing of Inspect. Nothing in the scene layer imports the view.
* The package rule narrows the table (#194): `npm run layers` now reads the module specifiers of every file in `src/` in
  all five forms (`import … from`, `export … from`, a bare `import "…"`, `import( "…" )` and `require( "…" )`). A file
  under `src/scene` may import no package at all, and any other file under `src/` only a runtime dependency of
  `package.json`. Until now the script ignored packages. It narrows what `src/` may do (the only packages imported today
  are `cdt2d` and `robust-in-sphere`, both dependencies); it exempts no file. Its tests are `test/testLayers.cjs`.
