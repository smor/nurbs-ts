# Splitting into packages

The plan is for this library to become several packages in a monorepo. This note records the current module
boundaries and how they would map to packages, so new code respects them now.

## Layers today

| Folder | What it holds | Depends on |
|---|---|---|
| `core`, `eval` | NURBS data, parameter expressions (`core/Expr`), evaluation, fitting, intersection, tessellation (upstream verb, plus `Fit`, `Sweep`, `Offset`, `Transfinite`, `Fair`, `THB`) | each other |
| `geom` | object wrappers (`NurbsCurve`, `NurbsSurface`, …) | core, eval |
| `solid` | B-reps, surface/surface intersection, Booleans, fillets (new edges and own edges, `BrepEdges`), triangle meshes, makeability checks, implicit solids and lattices (`Implicit`), differential growth (`Growth`), parameterised primitive solids (`solid/primitives/`: `Profile`, `Profiles`, `Polyhedra`, `Primitives`, `Catalog`, and the Grasshopper-style builders `Nodes`), and the edges and seams of a Boolean result as lines (`FaceEdges`) | core, eval |
| `recipes` | parametric objects (vessels, mug, appliance, …) | core, eval, solid |
| `model` | the feature tree: documents of parameters and features regenerated into named solids (`Model`); a part's preview tree, the canonical solids' membership by formula (`Canonical`) and the plan a drawing adapter draws a preview from, with its GLSL (`PreviewPlans`, #497) | core, eval, solid |
| `io` | file formats: STEP export of B-rep results (`Step`), SVG export of profiles and planar curves (`Svg`) | core, eval, solid |
| `laser` | laser cutting on exact profiles (#380): the kerf's cut path (`Laser.kerf`, #690). **The owner's decision, 2026-12-21** (#690): it lives in the library, above `solid` (its offset, `ProfileOffset`, needs `Extrusion` and so most of the B-rep code), and moves into a workspace package once "brep" is one. Known limit: a step or a chamfer shorter than about the kerf at a concave corner is refused as a feature that narrow, until `ProfileOffset` drops a used-up segment (#699) | core, eval, solid |
| `view` | `Inspect`, display data for curves, surfaces, B-reps and meshes, and `ViewScene`, which writes such a view as a scene | core, eval, solid, scene |
| `scene` | the scene (#194): what is shown, as glTF 2.0 data. Its types (`Gltf`), how a part is built from an engine mesh (`Scenes.part`) and read back, how .glb and .gltf files are written and read (`Scenes`), and the shelf's layout of parts, written as each part node's translation (`Shelf`). Plain data: no engine, no view, no package, no framework | core (for `core/Fdlibm` only) |
| `engine` | the graph engine: evaluates documents for a page, a worker or a Node script through a typed message protocol (`Engine`, `EngineClient`, `Meshes`; [engine.md](engine.md)). It emits scenes (`Parts`) | core, eval, solid, model, scene |
| `playground/`, `viewer/` | single-file web apps, drawn through `@nurbs-ts/draw-three` | the library, the drawing adapter |
| `experimental` | parked work that no model, recipe or app uses yet: `IGA` (isogeometric analysis). Not in `src/index.ts`; import it by path (`dist/experimental/IGA.js`) | core, eval |

Dependencies only point down this table: no folder imports from one below it.

## Proposed packages

1. **nurbs**: `core`, `eval`, `geom`. `core` and `eval` import each other (the bounding box trees in `core` use
   `eval`), as they did upstream, so they belong in one package.
2. **mesh**: `TriMesh`, `MeshBVH`, `Makeable`, `Implicit`, `Growth`. These depend only on `core/Data`, `core/Vec`, `core/Fdlibm` and each other, so they
   can serve any mesh, not just ours.
3. **brep**: `Brep`, `SurfaceIntersect`, `BrepBoolean`, `BrepShell` (with `Seams`), `ShellMesher`, `PointInFace`, `MassProperties`, `Clearance`, `Extrusion`, `Lathe`, `Fillet`, `Shell`, and the primitives (`solid/primitives/`). Depends on nurbs and mesh.
4. **recipes**: depends on nurbs and brep.
5. **model**: `model/`. Depends on nurbs and brep. The modelling front end that recipes and apps build on.
6. **io**: `io/Step.ts`, `io/Svg.ts`. Depends on nurbs and brep. It could live in brep; on its own it keeps file formats out of the
   modelling package, and new formats (IGES, 3MF) join it.
7. **inspect**: `view/Inspect.ts`, which turns objects into plain layers, and `view/ViewScene.ts`, which writes a view as a
   scene. Depends on nurbs, brep, mesh and scene.
8. **engine**: `engine/`. Depends on nurbs, brep, model and scene. Evaluates documents off the main thread for the editor,
   Node scripts and 507; the apps talk to it through its protocol.
9. **scene**: `scene/`. What is shown, as glTF 2.0 data ([scene.md](scene.md)), and the shelf's layout of parts
   (`Shelf`). It depends on nothing but nurbs's `core/Fdlibm` (one function of it, for a colour), so it can serve any app,
   and no engine or view code.
10. **apps**: the playground, the viewer and the editor, which depend on everything above and draw through the drawing
    adapter (`@nurbs-ts/draw-three`), the only module that imports three.js.

## The workspace packages (#319)

nurbs-ts is an npm workspace (`workspaces` in `package.json`). **The owner's decision, 2026-12-12** (#197): sketches are
built as packages of their own first, and joined to the kernel later, so that the work runs beside the engine's. The
packages live under `packages/`, are private (nothing is published), and `npm install` links them into
`node_modules/@nurbs-ts/`. The layout is the proposal's ([research/sketches-proposal.md](research/sketches-proposal.md),
section 4).

| Package | Folder | What it holds | May import |
|---|---|---|---|
| `@nurbs-ts/constraints` | `packages/constraints` | the solving core shared by sketches, joints (#152) and rigging (#313), with no geometry ([constraints.md](constraints.md)): expression trees with exact derivatives, exact elimination of merges and fixes with its register, Levenberg–Marquardt with minimum-norm steps, the soft constraint of dragging, a result that names each constraint (#320); the diagnosis by SVD: freedom, displacements and flexions, dependent groups, rigid parts (#321) | nothing |
| `@nurbs-ts/sketch` | `packages/sketch` | the 2D sketch: since #322, sketch v0 (points, segments, circles, arcs, the constraints and dimensions of the word table, recorded orientations, checks, missing dimensions; [sketch.md](sketch.md)). Planned: 2D constructions, arrangement, named regions, SVG | `@nurbs-ts/constraints` by name; the library's `core` and `eval` by path |
| `@nurbs-ts/draw-three` | `packages/draw-three` | the drawing adapter (#195): the only module that imports three.js. `createDrawing( host, options )` gives a `Drawing` that the apps drive with plain data (parts as typed arrays, looks, previewed values, a camera as numbers; since #650 the shelf's labels are the overlay layer's) and that hands back plain data (a pick, a sphere, an RGBA picture): today's WebGL renderer, environment, grid, orbit controls, looks with their shader code, previews and picking, moved from the editor as they were; and `createStage( canvas, options )`, the viewer's and the playground's view (surfaces with the viewer's shadings or a clear-coated material, lines and points, a light that follows the camera or a sun with soft shadows, a pick that returns a triangle), moved from those apps as it was; and `createPreview( canvas, options )`, the GPU preview (#497, [scene.md](scene.md), "The GPU preview"): a part's operands drawn from their display meshes and resolved per pixel by a shader that arrives as text in the plan (`PreviewPlans` of `model`), so the adapter still reads no library file. The editor draws through it since 03-03, the viewer and the playground since 03-04; and `ViewAdapter` (#650), the interface the editor's 3D view is drawn through and its overlay layer reads (camera, projection, pick, capabilities), with `meshAdapter( drawing )`, main's mesh view as its first adapter ([architecture.md](architecture.md), "View adapters and the overlay layer"); and `createRayView( canvas, options )` (#650, slice 2), a part drawn by one ray per pixel against its operands' formulas, from a plan whose shader arrives as text (`RayPlans` of `model`), and `raysAdapter( drawing, host, options )`, the View menu's Rays, which lays it over the mesh drawing and falls back to the mesh on a software GPU, for an operand with no formula and while a shader compiles (`softwareRenderer()` names the software renderer) | `three` (its own dependency; the root's `dependencies` stay `cdt2d` and `robust-in-sphere`) |

How the sketch reaches the kernel without a cycle. The kernel's `model` will import the sketch (the sketch node, #323),
and the sketch needs `core` and `eval`, so neither can be a package the other installs. Until `core` and `eval` move into
the proposed package "nurbs", the sketch imports them by path from the library's build: `../../../dist/core/Vec.js` from
`packages/sketch/src`, which is the same path from `packages/sketch/dist`, so it works at run time too. Those two folders
are a TypeScript project of their own, `tsconfig.nurbs.json` (with the declarations of `src/types`), which the sketch's
`tsconfig.json` refers to: `tsc -b packages/sketch` builds them first, into `dist/`, then the sketch. The library's build
writes the same files from the same sources, so at run time there is one copy of each module (the sketch's `Vec` is the
library's `Vec`, which its smoke test checks). When the package "nurbs" exists, the path becomes its name.

What covers the packages, from the start:

* `npm run build` builds `tsc -b packages/constraints packages/sketch packages/draw-three`, bundles them, then the library; `npm run typecheck` checks both
  (for the packages it is the same `tsc -b`, so it also writes their `dist/` and the library's `dist/core` and `dist/eval`).
* Each package's `tsconfig.json` extends the library's and turns on the three strict flags the library does not have
  yet (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `strictPropertyInitialization`); `npm run ratchets`
  keeps every strict flag of a package's `tsconfig.json` on, as it does the library's, from the moment the package
  exists on main (it compares with main, so the pull request that adds a package is not held by it).
* Lint applies the library's rules to `packages/*/src` (the typed rules and the determinism rules included), under the
  same warning cap; coverage counts `packages/*/src` with the library's thresholds (not yet the drawing adapter's, whose code runs only in Chrome: see below); `audit:strictness` and the import
  cycles of `audit:tools` read the packages' sources too (a package names its tolerances in its own `src/Tolerances.ts`,
  which `audit:strictness` counts like `src/core/Constants.ts`: the owner's decision, 2026-12-12, on #320); knip treats each package as a workspace.
* The specs in `packages/<name>/test/*.cjs` run in both gates and in `npm test` (test/README.md).
* The drawing adapter's specs (#195) draw in headless Chrome (test/README.md, "The drawing specs need Google Chrome"):
  `packages/draw-three/test/testDrawThree.cjs` draws the same data through the adapter and through a frozen copy of main's
  drawing at 5fd6d79 (`packages/draw-three/test/legacy/`, which must not change but for the one exception its README records, #468), and holds each pair to the owner's pixel
  rule (a); `test/testAppsDraw.cjs` does the same with each app's real build: the editor's beside the frozen copy, the
  viewer's and the playground's beside the same app built with main's `main.ts` at 1247db4 (kept byte for byte as
  `legacy/<app>.main.ts.txt`, a text file so that the linters leave main's code as it was; `packages/draw-three/test/support/apps.cjs`
  builds both), the viewer through its shadings, fields and a grid of picks; `test/testAppsFrame.cjs` and
  `test/testPlaygroundStl.cjs` hold the viewer's and the playground's cameras and the STL bytes to main's, to the bit;
  `testDrawNode.cjs` checks with the
  TypeScript checker that no exported type of the package refers to a three.js declaration. Known limit: coverage does not
  count the package yet, because its code runs only in Chrome, which c8 does not see (it is not counted as uncovered
  either: c8 counts the files a Node test loads). Counting it from Chrome's precise coverage is the follow-up named on #195.
* `npm run layers` checks the table above: a package not listed in `scripts/check-layers.mjs` is refused, a package
  imports another one by name only, reads the library only through `dist/` and only the folders listed, and no file of
  `src/` (the entry point included) reaches into `packages/` by path. A workspace package is imported by its bare name,
  never a subpath, and a `/// <reference path>` counts as an import. Only `src/model` may import `@nurbs-ts/sketch` (as
  `nurbs-ts/sketch`, below), and no folder of `src/` imports `@nurbs-ts/constraints` yet. The refused tree `test/fixtures/layers/forbidden` breaks each
  rule once.
* The editor's overlay layer (`editor/overlay/`, #650: the HTML over the 3D view, which reads the view adapters through
  `ViewAdapter`): `npm run layers` lets a file there import only its own folder by path, `react`, and
  `@nurbs-ts/draw-three` by its bare name with `import type` or `export type` alone. A value of the drawing package
  (which would bundle a renderer), three.js, another package or another editor file is refused with its file and line
  (`test/testLayers.cjs`).

How a developer gets them (decided on #323, 2026-12-12, built by #323): one install, `nurbs-ts`, which exposes
`nurbs-ts/sketch` and `nurbs-ts/constraints` (subpath `exports` of `package.json`); the library's build bundles the two
packages into its own `dist/`, so the published `nurbs-ts` never depends on an unpublished `@nurbs-ts/*` package. The
packages are published on their own only when `core` and `eval` become the package "nurbs".

How the bundling works. `npm run build` first runs `tsc -b packages/constraints packages/sketch`, then
`scripts/bundle-packages.mjs`, which copies each package's `dist/` (JavaScript, declarations and maps) twice:

* into `dist/<name>/`, the published copy, where `../../../dist/core/…` becomes `../core/…` and `@nurbs-ts/constraints`
  becomes `../constraints/index.js`, so the copy runs on the library's own `dist/core` (one copy of each module);
* into `build/lib/<name>/` (ignored by git), the copy every bundle takes (the apps, and the tests and check pages that
  bundle editor or viewer modules), whose kernel imports point at `src/core/…`, so that a bundle holds one copy of the
  kernel: esbuild is given it by `alias` (`scripts/bundle-alias.cjs`), which comes before tsconfig paths.

TypeScript sees the packages' **sources** (the owner's decision of 2026-12-14 on #351): `tsconfig.json` and
`editor/tsconfig.json` map `nurbs-ts/sketch`, `nurbs-ts/constraints` and `@nurbs-ts/constraints` to
`packages/<name>/src/index.ts`, and their `rootDirs` (`src`, `dist`) let a package's kernel import
(`../../../dist/core/…`) find `src/core/…` while `dist/` is not built. So lint, `npm run typecheck`, `audit:tools` and an
editor need nothing built, and a fresh `npm ci && npm run gate:fast` passes. `tsconfig.json` emits nothing. Not chosen:
building before lint in `gate:fast`.

The limit of that choice: once `dist/` exists, the kernel import finds it first, so a checkout that keeps an older
`dist/` type-checks the packages against the older kernel (#463: the nightly's worktree read the night before's
`Fit`, and typecheck and `audit:tools` failed on `packages/sketch/src/Spline.ts`). The packages keep importing
`dist/` because that path is the same from `packages/sketch/src` and from `packages/sketch/dist`, so it works at run
time too (above). `gate:full` therefore builds first. Three other paths still read an older `dist/` the same way, and
can show a false red: `gate:fast` (lint and
`audit:tools` run before its build), typed lint (`eslint.config.js`'s `projectService` on `packages/*/src`), and the
`pre-commit` hook (typecheck and lint, no build: it can also pass a commit that a fresh build fails, which
`gate:fast`'s build then catches before the push). After a pull that adds a kernel API a package uses, run
`npm run build` (or delete `dist/`) first.

The build alone reads declarations, because tsc writes into `dist/` only files taken from `src/` (a package's source in
the program is an error, TS6059): `tsconfig.build.json` maps the self-references to `build/lib/<name>`, the copies
`bundle-packages` writes just before it, whose kernel imports name `src/` (resolving through `exports` would read
`dist/core`'s declarations, which the build is about to write: TS5055).

Then `tsc -p tsconfig.build.json` builds the library. `src/model` imports the sketch as `nurbs-ts/sketch`, the package's self-reference:
at run time Node resolves it through `exports` to `dist/sketch/index.js`. `npm run layers` counts that self-reference
as `@nurbs-ts/sketch` for the rule "only `src/model` may import the sketch", does not ask it to be a dependency, and
refuses `nurbs-ts/<x>` for any `<x>` the library does not export as a bundled package (the layering note of #323).

The check of the decision, run on #323 by hand: `npm pack`, then in a scratch project `npm install <tarball>`; there
`import { solveSketch } from "nurbs-ts/sketch"` runs and type-checks (NodeNext, `skipLibCheck` off), and `npm ls --all`
lists no `@nurbs-ts/*` package. A consumer needs a module resolution that reads `exports` (`node16`, `nodenext` or
`bundler`): the library's declarations name `nurbs-ts/sketch`, which the old `node` (node10) resolution cannot find.

## Rules to keep the split easy

* Don't import from a layer above (for example `solid` must not import from `recipes` or `view`).
* `TriMesh`, `MeshBVH`, `Makeable`, `Implicit` and `Growth` import nothing from the B-rep code.
* Rendering code (three.js) stays out of the library; `Inspect` returns plain arrays. Inside the repository, three.js
  is the drawing adapter's alone (below).
* The package rule: a file in `src/` imports a package only when it is a runtime dependency in `package.json`
  (`dependencies`: `cdt2d` and `robust-in-sphere` today), and a file under `src/scene` imports no package and no library
  file but `core/Fdlibm.ts`. A framework (three.js, React, React Flow) is a dependency of an app, never of `src/`; the
  library never imports the drawing adapter either (no folder of `src/` is allowed `@nurbs-ts/draw-three`).
* `src/index.ts` is generated; each package would get its own index the same way.
* Only the drawing adapter imports three.js (#195). `npm run layers` also reads every source file of the apps
  (`editor/`, `viewer/`, `playground/`), the tools (`scripts/`), the tests (`test/`) and every package's tests
  (`packages/<name>/test`), `.js`, `.jsx`, `.mjs` and `.cjs` files included (installed and built files, and the check's own
  inputs under `test/fixtures/layers/`, are not read). Every file under `packages/draw-three/` may import three.js; any
  other file may only when `scripts/three-imports.json` names it, in one of two parts:
  * `allowed`: a file that keeps its own three.js import for good, with its reason. A new entry needs its reason here
    too (`npm run ratchets` refuses one this page does not name in backticks). Today: `scripts/check-page/scene-viewer.mjs`, the
    check page's stand-alone glTF viewer, which proves that the scene needs no nurbs-ts code and so loads three.js and
    nothing of the library (the owner's named exception, #195 issuecomment-7689785186, and phase 2's D-04 on #194);
    `test/support/editorSplit.cjs`, phase 2's independent reference for the scene's vertices and normals, rebuilt with
    three's `computeVertexNormals`, a test oracle that is never shipped (D-35 of #195).
  * `notYetMoved`: an app file that a later pull request moves onto the adapter, with that pull request's plan. This
    part may only shrink: `npm run ratchets` refuses a file added to it. It is empty since 03-04: no app imports three.js.

  A named file that is missing, or imports no three.js any more, is refused by name, so the list cannot rot into a wider
  rule.

  Known limits: the check reads module specifiers, so three.js reached another way is not seen. Today that is the check
  page's parts band, which loads three.js r128 by a `<script>` tag (`scripts/check-page/page.html`; `.html` files are
  not read), with `test/testCheckPage.cjs` bundling three.js from an esbuild string to serve that tag in its tests, and
  the old verb demos under `examples/` (HTML pages with a copy of `three.min.js`; the folder is not read). None of these
  is the product's drawing; they are flagged to the owner on #195 with the adapter's pull requests. Also not seen: a
  relative path into `node_modules/three`, a `require` under another name (`createRequire`), `import.meta.resolve`,
  and the files at the repository's root.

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
* The shelf's layout moved from the editor into the scene layer (#194, `src/scene/Shelf.ts`): the apps arrange the
  engine's parts from data the scene holds, and any reader sees them where the editor draws them. It imports only the
  scene's own files, so `SCENE_ALLOWED` holds it as it stands and the table does not change (D-23 on #194).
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
* The workspace packages (#319) add rows of their own, under "The workspace packages" above, and narrow `src/`: a file
  of `src/` may no longer import anything outside `src/` by path, and only `src/model` may import `@nurbs-ts/sketch`.
  `constraints` imports nothing; `sketch` imports `@nurbs-ts/constraints` by name and `core` and `eval` through `dist/`.
* The three.js rule narrows the check (#195): `npm run layers` now also reads the apps, the tools, the tests and the
  packages' tests, and refuses three.js there outside `packages/draw-three/` and the files `scripts/three-imports.json`
  names (each one imported three.js when the rule came in). It widens nothing: no folder gains an import.
* The `draw-three` row (#195, 03-03) widens the table: a workspace package may now import a package from outside the
  workspace, `three`, by any of its paths (`three/examples/jsm/...` included); a workspace package is still imported by
  its bare name only. No folder of `src/` may import the adapter. The editor's own three.js imports leave the list, so
  the apps import three.js in fewer files than before.
