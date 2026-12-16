# Interactive builds: why a slider move takes seconds, and quality profiles per task

Research for #449 (15 December 2026), on main at 1247db4b. The owner saw on 14 December that moving a slider of the
batten bracket in a check page's configurator takes a long time, and decided on 15 December that the answer belongs to
the core, as settings that can be configured per viewer and per task ("look into LOD"). This note says how a build runs
today, what was measured, what a quality profile per task would hold, what each idea of the issue is worth against the
measurements, and which small issues to file. Nothing in `src/` was changed. The scripts that made every number are in
[interactive-builds/](interactive-builds/) and are named beside each table.

> **Update, 16 December 2026.** The preview this note recommends (item 1, a mesh Boolean of the operands' meshes with
> manifold-3d, and the engine's `preview` reply and provider of section 4) was **not built**. The owner chose instead, on
> 15 December, a preview the GPU resolves per pixel from the operands (image-space CSG on canonical operands, #497,
> merged as PR #512 on 16 December): no Boolean, no mesh made from one, no engine reply, drawn in the page. So the
> `preview` field of the quality profiles is dropped from #476, #478 now covers only the parts the GPU preview cannot
> draw (`shell`, `round`, lattices, free surfaces), and the manifold-3d prototype below stays a measurement and a
> possible test witness. The measurements of the exact build, and issues 4 to 7, are unchanged.

The short answer:

* **The mesh tolerance is not the cost.** Meshing the batten bracket's exact shell takes 0.07 to 0.11 s at every
  tolerance from 1 mm to 0.02 mm. A level of detail that only changes the chordal and angle tolerance gains nothing here.
* **The exact Boolean is the cost**: 6 to 7 s of an edit, of which 3.3 to 3.7 s is intersecting 243 pairs of faces. Then
  the exact shell that the view mesh is cut from costs 1.7 s more.
* **The cache saves the operands, not the Boolean.** The bracket is one Boolean of 19 operands, so changing one corner
  radius runs the whole Boolean again: 5.9 s instead of 7.1 s.
* **Two things do change the picture, both measured in a prototype.** A preview from a mesh Boolean of the operands'
  own meshes is ready in 0.06 to 0.6 s once the operands are known (getting them takes 0.01 to 0.4 s on an edit, 1 s on a first build) with the right genus and the volume within 0.03 %. Keeping the intersection of
  each pair of faces from one build to the next brings an edit of one cutter from 5.9 s to 2.9 s with the same bytes.
* So the profiles per task are worth building, but what they must control is **which work is done** for a task (a
  preview, the exact build, the view mesh), more than how fine a mesh is.

## 1. How a build runs today

### The document, the model and the cache

`Graph.evaluate` (`src/model/Graph.ts:512`) compiles the graph document into a model document and hands it to its one
`Model` (`src/model/Graph.ts:499`). `Model.evaluate` (`src/model/Model.ts:270`) gives every feature a content hash: its
type, its resolved values and its inputs' hashes (`Model.ts:292` to `314`). Its cache is one `Map` that lives as long as
the model and is never emptied (`Model.ts:266`); a stage is looked up under `stage:id:hash` (`Model.ts:319`).

Two stages are cached:

* `tree` (`Model.ts:417`): a feature's operands (its "leaves", each a `BrepSolid`) and the Boolean expression over them.
  A transform's or a Boolean's tree is its operands' trees put together. No Boolean runs here.
* `solid` (`Model.ts:478`): the result of **one N-ary Boolean over all the leaves** of the output's tree
  (`BrepBoolean.evaluate`, `Model.ts:508`). A tree of any depth is cut once.

So the cache answers at once when nothing changed, and keeps the leaves that an edit did not touch. But any edit that
changes one leaf changes the hash of the output, and the whole Boolean runs again. The verdict is computed on every
evaluation, cached or not (`Model.verdict`, `Model.ts:534`).

### The Boolean

`BrepBoolean.evaluate` (`src/solid/BrepBoolean.ts:208`) meshes each operand on its faces' grids (`:213`), intersects
every pair of faces of different operands whose boxes meet (`:225` to `:246`, `SurfaceIntersect.analyze` at `:234`),
joins the branches, cuts and triangulates every face again, and classifies the pieces. Its own mesh is the **analysis
mesh**. Three things in it are set by the operands' face grids (`BrepFace.divs`, for example 24 by 96 for a cylinder,
`Model.ts:987`, and 12 for a box, `Model.ts:975`): the search grid of the intersections (`searchDivs`, `:2252`), the
spacing of the points along an intersection curve (`cell`, `:2245`), and the triangles of the analysis mesh. The grids
are part of the model: they change the result's samples, so they are not a display setting.

Active zones, which skip pairs that cannot matter, are computed for 3 to 16 operands only (`:2270`, a truth table of
the expression). The bracket has 19.

### The meshes and where their tolerances are set

| Mesh | Made by | Tolerance, and where it is set |
|---|---|---|
| Analysis mesh | the Boolean itself | none: the faces' grids (`BrepFace.divs`), set by each primitive (`Model.ts:975`, `987`, `992`, `1005`) |
| View mesh | `Graph.exportMesh( r, "view" )` (`Graph.ts:552`) from the exact shell | 0.1 mm and 20 degrees: `PRESETS.view`, `src/solid/ShellMesher.ts:42`; named by `Meshes.DISPLAY`, `src/engine/Meshes.ts:66` |
| Print mesh, STL | `Meshes.printStl` (`Meshes.ts:212`) | 0.02 mm: `PRESETS.print`, `ShellMesher.ts:41` |
| A `mesh` node of a document | `Graph.valuesOf` (`Graph.ts:2257`) | the node's own `tolerance` input (default 0.1 mm) |
| Previews of curves and surfaces | `Graph.values` (`Graph.ts:2211`) | `GraphValuesOptions.tolerance`, default 0.1 mm (`Graph.ts:2213`) |
| Clearance search meshes | `Graph.clearance` (`Graph.ts:600`) | `GraphClearanceOptions.chordal` |

The view and print meshes need the result's **exact shell** (`ShellBuilder.fromResult`, `src/solid/BrepShell.ts:96`),
built once per result and kept with each tolerance's mesh (`Graph.ts:501`, `:680`).

### The engine

`Engine` (`src/engine/Engine.ts`) owns one `Graph` (`:111`). An evaluate request (`:203`) runs `graph.evaluate`, packs
the analysis mesh into a scene and sends `result`; then it yields one macrotask (`yieldToQueue`, `:26`) and asks whether
a newer request of the same view has arrived (`superseded`, `:336`). If not, it builds the view mesh and sends `refine`,
then `done`. The check never happens inside an evaluation: a Boolean that runs is not interrupted
([engine.md](../engine.md), "Known limits"). The engine keeps the scenes of each view's latest result per output
(`src/engine/KeptScenes.ts:146`), so an edit that leaves an output unchanged sends a copy.

### Who drives it

* **The editor** (`editor/main.tsx`) has one `EngineClient` over a worker whose whole source is `Engine.serve( self )`
  (`editor/worker.ts`, `main.tsx:110`). It sends one request at a time and remembers that another is wanted
  (`evaluate`, `main.tsx:166`). `noteTime` (`main.tsx:151` to `160`) keeps the last three build times: a gesture is
  rebuilt live while their median is under 120 ms, and only on release once it passes 250 ms.
* **The viewer and the playground** do not use the engine yet. The viewer's worker calls `BrepBoolean.evaluate` on its
  examples (`viewer/worker.ts:42`, `:48`); the playground's worker has two `Model`s of its own
  (`playground/worker.ts:189`, `:219`). They move to the engine with the drawing adapter (#195).
* **The check page's configurator** (`scripts/check-page/configurator-worker.mjs`, #411) has its own worker, which calls
  `new Graph().evaluate()` (`:15`, `:46`) and sends the analysis mesh as flat arrays. The page sends a build on every
  `input` event, once per animation frame (`configurator-page.mjs:260`, `:273`), and when a build is still running it
  ends the worker and starts a new one (`:63`, `:185`). The new worker has no cache and cold code.
* **The check page's pictures and numbers** are made in Node with `new Graph()` per sample and the view mesh
  (`scripts/check-page/data.mjs:101`, `:116`).

## 2. Measurements

The machine: a cloud container, 4 cores of an Intel Xeon at 2.3 GHz, 15 GB, Node 22.23.5. Every row is the median of 3
runs, each in a process of its own unless the row says otherwise; the three values are given where they spread. The
documents: `test/fixtures/check-pages/411/batten-bracket.graph.json` (the bracket as #411 froze it),
`editor/samples/wall-bracket.graph.json` and `test/fixtures/formats/crank.graph.json`.

`editor/samples/batten-bracket.graph.json`, which the issue names, is not on main: it is in #285, which is open. The
copy of #285's branch (f8b74b04) was measured too. It has four switches and a clamp more, the same 19 operands, and the
same times within the spread (7.08 s for the first build, 26,436 triangles).

The issue measured 10.4 to 11.2 s for one build. Here the first build takes 7.1 s. The machine and the day's main differ;
this note does not say which of the two explains it.

### A first build, stage by stage

`node docs/research/interactive-builds/stages.mjs <root> <document> [output] [--warm]`. "Warm" builds once first, in the
same process, so the code is compiled.

| Stage | Batten bracket | Wall bracket | Crank, flywheel | Crank, rod |
|---|---|---|---|---|
| `Graph.evaluate`, cold process | 7,052 ms (6,944 to 7,298) | 1,550 ms | 1,117 ms | 782 ms |
| `Graph.evaluate`, warm process | 6,338 ms (6,245 to 7,490) | 1,241 ms | not run | 592 ms |
| Analysis mesh | 26,212 triangles, 51 faces | 8,030, 28 faces | 19,404, 6 faces | 9,096, 8 faces |
| Its scene (pack, edges, `Parts.of`) | 142 ms | 51 ms | 108 ms | 56 ms |
| Exact shell (`ShellBuilder.fromResult`) | 1,728 ms | 350 ms | 712 ms | 308 ms |
| View mesh, 0.1 mm and 20° | 114 ms, 1,104 triangles | 28 ms, 220 | 38 ms, 388 | 27 ms, 172 |
| Print mesh, 0.02 mm | 102 ms, 1,940 triangles | 17 ms, 342 | 33 ms, 826 | 16 ms, 320 |
| Mesh at 0.1 mm, no angle | 75 ms, 938 triangles | 14 ms, 196 | 16 ms, 376 | 11 ms, 162 |
| Mesh at 0.5 mm and 30° | 82 ms, 724 triangles | 15 ms, 172 | 17 ms, 212 | 13 ms, 124 |
| Mesh at 1 mm | 71 ms, 384 triangles | 14 ms, 114 | 16 ms, 130 | 10 ms, 70 |
| Exact normals of the view mesh | 32 ms | 12 ms | 15 ms | 6 ms |

The view mesh was meshed first in each process, so its row carries the mesher's first-call cost. Reading: the mesher's
time hardly depends on the tolerance on these parts, because most of it is the edges and the triangulation of flat
faces. The costs are the Boolean and the exact shell.

### Inside the Boolean

`node docs/research/interactive-builds/phases.mjs <root> <document> [--set id=value]...` wraps the kernel's functions
with timers. Batten bracket, first build in the process, 7,370 ms in all; the Boolean 6,248 ms:

| Phase | Time | Share of the Boolean |
|---|---|---|
| Intersecting 243 pairs of faces (`SurfaceIntersect.analyze`) | 3,690 ms | 59 % |
| Triangulating the faces, cut and uncut (`FaceMesher.mesh`, the operands' meshes included) | 1,591 ms | 25 % |
| Triple points | 409 ms | 7 % |
| Classifying the pieces | 124 ms | 2 % |
| The rest (joining branches, regions, names) | about 430 ms | 7 % |

`node --cpu-prof` on an engine session of two builds (20.7 s), by self time: `eval/Eval.js` 29.9 % (of which
`surfacePointGivenNM` 12.4 %), the garbage collector 11.4 %, `solid/BrepBoolean.js` 10.5 %, `solid/Brep.js` 7.2 %,
`core/Vec.js` 5.1 % (of which `zeros1d`, an allocation, 3.1 %), `solid/BrepShell.js` 5.0 %, `core/Mesh.js` 4.8 %,
`core/LazyMeshBoundingBoxTree.js` 4.3 %, `solid/SurfaceIntersect.js` 3.9 %. This agrees with the issue's table: no
single hot spot, and about 15 % in allocation and collection.

### One slider change, through the engine

`node docs/research/interactive-builds/engine.mjs <root> <document> [output] --set id=value ... --back`: one
`EngineClient.local()` session, the defaults, then each edit, then the defaults again. "To result" is when the analysis
mesh arrives, "to refine" when the view mesh does.

Batten bracket (26 solid nodes):

| Request | To result | To refine | Nodes built | What ran again |
|---|---|---|---|---|
| The defaults, first | 8,564 ms (8,407 to 10,563) | 10,658 ms | 26 of 26 | everything |
| `rw` 1 → 1.5 (the window's corners) | 6,935 ms | 9,091 ms | 10 | the window (2 nodes), the 7 unions and the difference: the whole Boolean |
| `slotW` 10 → 9 | 6,602 ms | 8,510 ms | 7 | the slot (3 nodes) and the Boolean |
| `hole` 4.5 → 5 | 7,150 ms | 9,187 ms | 16 | the four holes (8 nodes) and the Boolean |
| `alpha` 135 → 130 | 7,036 ms | 9,114 ms | 17 | the profile, the window, two holes, the slot, one end and the Boolean |
| `L` 80 → 85 | 7,418 ms | 9,578 ms | 22 | nearly everything |
| The defaults again | 272 ms | 309 ms | 0 | nothing; see below |

Wall bracket and crank:

| Request | To result | To refine | Nodes built |
|---|---|---|---|
| Wall bracket, the defaults | 1,769 ms | 2,206 ms | 13 |
| `notch_w` 12 → 14 | 1,192 ms | 1,562 ms | 3 |
| `width` 60 → 62 | 1,310 ms | 1,370 ms | 11 |
| `t` 4 → 5 | 1,117 ms | 1,355 ms | 12 |
| The defaults again | 42 ms | 51 ms | 0 |
| Flywheel, the defaults | 1,335 ms | 2,145 ms | 7 |
| `crank` 20 → 22 (the pin moves) | 854 ms | 1,599 ms | 2 |
| `pinR` 2.5 → 3 | 929 ms | 1,846 ms | 6 |
| The defaults again | 170 ms | 200 ms | 0 |
| Connecting rod, the defaults | 917 ms | 1,250 ms | 7 |
| `rod` 72 → 75 | 615 ms | 937 ms | 5 |
| `pinR` 2.5 → 3 | 632 ms | 963 ms | 5 |
| The defaults again | 84 ms | 89 ms | 0 |

Reading:

* **No sample is live.** The editor rebuilds live under 120 ms. Every edit that changes something is 0.6 s or more, so
  every one of these parts is rebuilt on release only, in the editor too.
* **A warm cache saves 1.2 to 2 s of 8.5 s on the bracket**, and part of that is the compiled code, not the cache.
* **Going back to values already built is not live either**: 272 ms on the bracket, 170 ms on the flywheel. Of the
  bracket's 272 ms, the verdict takes about 150 ms (it is computed again on every evaluation) and the analysis scene
  about 120 ms (the engine keeps one scene per output, the latest, so the scene of the earlier result is built again).

### In a browser: today's configurator worker against the engine

`node docs/research/interactive-builds/browser.mjs <root> <document> rw=1.5` in Playwright's headless Chromium 158 on
the same machine (4 cores reported), the bracket. "Today's worker" is the configurator's bundle (783 KB); "the engine"
is a bundle of `Engine.serve( self )` (816 KB), driven by plain protocol messages.

| What | Today's worker | The engine's worker |
|---|---|---|
| Starting a worker until it answers (parsing the bundle) | not measured | 32 ms |
| First build | 7,030 ms | 7,152 ms to result, 8,740 ms to refine |
| The edit `rw` 1 → 1.5, worker kept | 5,596 ms | 5,688 ms to result, 7,246 ms to refine |
| The defaults again | 131 ms | 228 ms to result |
| **A drag of 10 moves, 100 ms apart, then release: from the last move to the part** | **8,437 ms** (each move ends the worker; the last build starts cold) | **5,855 ms** to result (one request on release, worker kept) |
| Two builds at once, each in its own worker (before and after) | not run | 8,096 ms to result, 9,764 ms to refine; the edit 6,293 ms |

Reading: on a desktop, parsing the bundle is not the cost (32 ms). Ending the worker costs the cache and the compiled
code: 8.4 s against 5.9 s. Item 6 of the issue is worth about 30 % of a drag here. Two builds side by side cost about
10 % each on four cores; a phone with fewer fast cores will pay more. **Nothing was measured on a phone.**

### Prototype: a preview from a mesh Boolean

`node docs/research/interactive-builds/meshpreview.mjs <root> <document> [output]` takes the operands the model hands to
the Boolean, meshes each on its own grids (`BrepSolid.tessellate`, what the Boolean already does first), and combines
the meshes along the model's own tree with manifold-3d 3.5.5 (a mesh Boolean in WebAssembly, Apache-2.0, 543 KB, today
a dev dependency of the tests). "Grid" scales every face's grid. Each time is the median of 5 in one process.

| Part | Grid | Operand meshes | Mesh Boolean | Triangles | Volume against exact | Genus |
|---|---|---|---|---|---|---|
| Batten bracket (19 operands) | 1 | 120 ms | 470 ms | 14,938 | −0.030 % | 6, as exact |
| | 0.5 | 37 ms | 127 ms | 5,062 | −0.023 % | 6 |
| | 0.25 | 12 ms | 47 ms | 2,222 | +0.005 % | 6 |
| Wall bracket (6) | 1 | 41 ms | 80 ms | 6,478 | +0.00003 % | 2, as exact |
| | 0.25 | 4 ms | 7 ms | 600 | +0.006 % | 2 |
| Flywheel (3) | 1 | 46 ms | 68 ms | 19,190 | 0.000 % | 1, as exact |
| | 0.25 | 4 ms | 6 ms | 1,298 | −1.07 % | 1 |
| Connecting rod (3) | 1 | 32 ms | 56 ms | 8,208 | 0.000 % | 2, as exact |
| | 0.25 | 2 ms | 4 ms | 596 | +0.06 % | 2 |

The mesh Boolean's time includes copying the meshes into its arrays. The prototype handles unions, differences,
intersections and transforms; a `shell`, a `round` and a lattice are not handled. Reading: a preview of the bracket is
ready in 60 ms at a quarter of the grid and in 0.6 s at the full grid, against 6 to 7 s for the exact part. These times
start once the operands are known. The prototype gets them by hooking `BrepBoolean.evaluate` after a full exact build;
from `Graph.evaluate` to the start of the Boolean takes 994 ms on a first build, then 12 ms (`rw`), 137 ms (`alpha`) and
402 ms (`L`) on an edit. No API returns a model's tree and operands without running the Boolean today (`Model.evaluate`
always builds), so a preview needs that stage first (#478). It is a
mesh: it has no exact faces, no names, no verdict, and its volume is an approximation.

### Prototype: the same exact Boolean on coarser grids

`node docs/research/interactive-builds/coarse.mjs <root> <document> 1,0.5,0.25` runs the exact Boolean with every face
grid scaled, warm:

| Grid | Batten bracket | Triangles | Volume | Wall bracket | Triangles |
|---|---|---|---|---|---|
| 1 | 6,497 ms | 26,212 | 15,812.87 | 1,235 ms | 8,030 |
| 0.5 | 4,172 ms | 10,386 | 15,827.94 | 884 ms | 2,442 |
| 0.25 | 3,297 ms | 5,400 | 15,849.17 | 765 ms | 888 |

Closed, genus 6 and 51 faces at every grid. Reading: half the time at best, and never "at once". A coarse exact Boolean
is not a preview. It also is not the model: the volume read from its mesh moves by 0.2 %.

### Prototype: keeping each pair of faces' intersection

`node docs/research/interactive-builds/phases.mjs ... --memo` (a plain recursive copy; `CLONE=structured` uses `structuredClone`) keeps what `SurfaceIntersect.analyze` returns for a pair of
surfaces, keyed by the two surface objects (an operand that an edit did not touch keeps its faces) and the options, and
hands out a copy. Times are `Graph.evaluate`, in one process after the first build.

| Edit | Today | With the pairs kept | Pairs found again |
|---|---|---|---|
| Bracket, `rw` 1 → 1.5 (1 operand of 19 changes) | 5,881 ms | 2,877 ms | 192 of 250 |
| Bracket, `slotW` 10 → 9 (1 operand) | 5,572 ms | 2,660 ms | 194 of 239 |
| Bracket, `hole` 4.5 → 5 (8 operands) | 6,026 ms | 4,583 ms | 147 of 243 |
| Bracket, `alpha` 135 → 130 (the profile and 7 more) | 5,648 ms | 5,497 ms | 22 of 232 |
| Wall bracket, `notch_w` 12 → 14 (1 operand of 6) | 995 ms | 476 ms | 46 of 54 |
| Wall bracket, `width` 60 → 62 (every operand) | 1,168 ms | 1,143 ms | 0 of 54 |

The results are the same bytes: the SHA-256 of the mesh's vertices and triangles, the face of each triangle, the face
names and the corner parameters is equal with and without the memo on all 11 builds compared (7 of the batten bracket,
4 of the wall bracket). What remains of the 2.9 s: triangulating every face again (0.7 s), triple points (0.3 s), the
pairs that changed (0.55 s), and about 1 s of joining and regions. One trap found on the way: copies made with
`structuredClone` made the *rest* of the Boolean 2 s slower (the same edit took 5.8 s), presumably because the copies'
arrays and objects have other internal shapes than the kernel's own; a plain recursive copy does not. A real version
must not hand `structuredClone`d data to the kernel.

### Tried and not kept: active zones past 16 operands

On a copy of the build with the limit of `BrepBoolean.activeBoxes` raised from 16 to 24, the bracket's first build took
8,055 ms instead of 7,370 ms: computing the boxes took 885 ms and skipped 17 of 243 pairs. Not a gain on this part.

### Found in passing

The wall bracket sample is **open** at `width` 61, 62 and 70 (64 to 66 open edges; the verdict says "visual", so
nothing is hidden), and closed at 60, 63 and 64. This is a fault of the kernel, not of this study, and it needs an issue
of its own. Whether it is already known was not established.

### Not measured

* Nothing on a phone, and nothing on Safari or Firefox.
* The check page itself (`npm run check-page --configurator`) was not built and driven: the browser rows drive the same
  worker bundle from a test page.
* WebAssembly for the kernel's own loops, and the gain of fewer allocations in `eval/Eval.js` (#369 claims 28 % on the
  pottery; not run here).
* A preview drawn on the GPU (image-space CSG).
* The preview's time on a `shell` or a `round`.
* Memory: the size of the model's cache after many edits (it is never emptied), and of a memo of pairs.

## 3. Quality profiles per task

### What other tools do

* **Rhino** keeps the mesh a document draws separate from its exact surfaces, with two named presets and a custom one:
  "Jagged and faster", "Smooth and slower" and "Custom" (Robert McNeel & Associates, "Mesh" document properties, Rhino 6
  help, read 15 December 2026). The custom controls are a density, a maximum angle, a maximum aspect ratio, minimum and
  maximum edge lengths, the "maximum distance, edge to surface" and "minimum initial grid quads" (McNeel, "Rhino mesh
  settings", knowledge base, read the same day). Both a distance and an angle, as `ShellMesher` has.
* **Grasshopper** computes every solution on the exact geometry and draws it through preview meshes, whose quality is a
  setting of the document with five values: none, low quality, high quality, the Rhino document's, or custom
  (`GH_PreviewMesh` and `GH_Document.PreviewMeshType`, Grasshopper API reference, read 15 December 2026). Nothing is
  added to the Rhino document until the user bakes. A slider that is dragged starts a new solution at every step; users
  ask for a mode that waits for release, and work around it by typing the value or with a Data Dam component (T.
  Peugeot and M. Siegrist, "Wish: a refrain from computing mode for slider interaction", McNeel forum, 2020). The
  editor's on-release rule is that mode.
* **Onshape** generates display data at named levels: "Unloaded (Bounding Box)", Coarse, Medium, Fine and Extra Fine. It
  chooses a part's level from its size and its distance from the camera, a selection raises it to Fine, Extra Fine is
  used only in "View in high quality", and a part can be set coarser by hand (PTC, "Graphics area display data",
  Onshape help, read 15 December 2026). The levels are of the display data only.
* **Fusion** has graphics presets named for the trade: "Performance", "Quality" and "Custom" (Autodesk, "Fusion
  preferences reference", read 15 December 2026). How its timeline decides which features to compute again after an
  edit could not be confirmed from Autodesk's pages, so this note says nothing about it.
* **Open CASCADE**, and CadQuery on top of it, mesh a shape by two numbers: a linear deflection, "the distance between
  a curve and its tessellation", and an angular deflection between neighbouring segments, for which the guide gives 12
  to 20 degrees as a default. The linear one is absolute, so the application must choose it for its models, or take it
  relative to the size of each edge with a scale factor per level of detail. The mesh is stored in the shape and checked
  against the deflection asked the next time (Open CASCADE Technology 7.9, "Mesh" user guide, read 15 December 2026).
  CadQuery's STL export takes `tolerance` (0.001) and `angularTolerance` (0.1), relative by default (CadQuery,
  "Importing and exporting files", read 15 December 2026). This is what `Graph.exportMesh` already does, presets and
  cache included.
* **OpenSCAD** is the closest to "preview, then exact": its preview (F5) draws the tree of solids with an image-space
  method and computes no geometry, and its render (F6) computes the real result; the preview can show artifacts that
  "will not affect the render" (OpenSCAD FAQ, read 15 December 2026). The preview's library is OpenCSG (F. Kirsch and
  J. Döllner, "OpenCSG: a library for image-based CSG rendering", USENIX Annual Technical Conference, FREENIX track,
  2005).
* **three.js** has `LOD`: several prepared objects, each shown from a distance on, with a hysteresis "to avoid
  flickering at LOD boundaries" (three.js documentation, `LOD`, read 15 December 2026). This is level of detail in the
  first sense of the term (J. H. Clark, "Hierarchical geometric models for visible surface algorithms", Communications
  of the ACM 19(10), 1976; D. Luebke, M. Reddy, J. D. Cohen, A. Varshney, B. Watson and R. Huebner, "Level of Detail
  for 3D Graphics", Morgan Kaufmann, 2002): which of several meshes to **draw**. It saves drawing time for many
  objects far away. Our cost is building one part, so `LOD` does not apply; the hysteresis does, and `noteTime` already
  has one.

What to take: named levels that a person can read (Rhino, Onshape, Fusion); a distance and an angle, with presets and a
custom value (Rhino, Open CASCADE); the exact model never depends on the level (all of them); a preview that is another
method than the exact one, and says so (OpenSCAD); waiting for release when a build is slow (what Grasshopper's users
ask for). What none of them has, and the owner asks for: the level chosen **per task**.

### The design

A **quality profile** says, for one task, which work the engine does and how fine each mesh is. It never reaches the
model: `Model`, `BrepBoolean` and the content hashes do not read it, so the exact result is the same bytes under every
profile. A test holds that (issue 1 below).

The tasks, and the defaults proposed (today's behaviour is kept wherever a row says "as today"):

| Task | When | Preview first | Exact build | Analysis mesh | View mesh | Print mesh |
|---|---|---|---|---|---|---|
| `moving` | a gesture lasts (a slider or a handle is held) | yes, when exact builds are slow; grid 0.25 | only while exact builds are live (the pacing rule) | with the exact build | no | no |
| `editing` | a value is committed (release, a typed value, a wire) | yes, when the exact build is slow | yes | yes, sent first, as today | 0.1 mm, 20°, as today | no |
| `viewing` | a document is opened to be looked at | no | yes | not sent | 0.1 mm, 20°; later the density proven for the screen (#251) | no |
| `export` | a file is asked for | no | yes | no | no | 0.02 mm, as today |
| `analysis` | a measure, a check, a check page's numbers | no | yes | yes | no | on request |

What a profile holds:

* `preview`: nothing, or how to make one: the method (`"operands"`: the operands' own meshes, drawn as they are, or
  `"mesh-boolean"`: a mesh Boolean of them, from a provider the application gives) and the grid scale. A preview is a
  reply of its own kind, so nothing can take it for a result (see below).
* `exact`: `"always"`, `"when-live"` or `"never"`.
* `meshes`: whether the analysis mesh is sent, the view mesh's tolerance or none, the print mesh's tolerance. A
  tolerance is `{ chordal, angle?, maxEdge? }`, today's `MeshTolerance`.
* `pacing`: `liveBelow` (120 ms), `releaseAbove` (250 ms) and `window` (3 builds): the editor's rule, as numbers.
* `budget`: the times the task should meet (`previewMs`, `exactMs`), read by the speed rows of issue 6 and shown by a
  page that wants to say "the exact part in about N s".

How a viewer or an editor picks and overrides:

1. The library has the named defaults: `Quality.PROFILES.moving` and so on.
2. An application overrides any field for all its views: `new Engine( { quality : { viewing : { meshes : { view : {
   chordal : 0.02 } } } } } )`, or the same on `EngineClient` for one page.
3. A view overrides for itself: `engine.view( "before", { quality : ... } )`. A check page's "before" and "after" are
   two views.
4. A request names its task, and may override once: `view.evaluate( { doc, task : "moving" } )`. A request without a
   task is `editing`, which is today's behaviour, so every client of today keeps working.

`Quality.resolve( task, ...overrides )` merges them in that order and gives the profile used; the engine sends its name
back on the replies, so a page can show which one made what it draws.

Where it lives:

* `src/engine/Quality.ts`: the types, the named defaults and `resolve`. Plain data and one pure function. It lives in
  the engine, not in `src/core`, which is the NURBS package (`docs/packages.md`); the engine may import `solid`, so the
  `viewing` and `export` profiles read their tolerances from `ShellMesher`'s `"view"` and `"print"` presets, the same
  numbers in one place. Every app and viewer that talks to the engine reads it from there.
* `src/engine/Pacing.ts`: `noteTime` as a small class (`note( ms )`, `live`, `typical`), moved out of
  `editor/main.tsx` unchanged, so the check page and the viewer use the same rule.
* `src/engine`: the `task` and `quality` fields of an evaluate request (added, so `ENGINE_PROTOCOL` stays 2), the
  profile on the replies, and the stages a profile switches off. A `preview` reply: `kind : "preview"`, `preview : true`,
  `method`, `grid`, a scene, and no volume, no verdict, no face names. The engine imports no package, so a mesh Boolean
  comes from outside: `new Engine( { preview : provider } )`.
* `packages/preview-manifold` (new, later): the provider that wraps manifold-3d. Only it imports manifold-3d; the
  root's runtime dependencies stay as they are.
* `packages/draw-three`: nothing new to compute. It draws a preview dimmed, from a flag on the part.

Two rules keep AGENTS.md's "exact geometry first":

* A preview is output only. Nothing reads it back: no measure, no export, no verdict, no input of another node. It is a
  reply kind of its own, and the scene's part carries `preview : true`.
* A preview is always replaced. The engine sends one only when an exact build of the same request follows, or when the
  profile says `exact : "never"` for a task that is itself temporary (`moving`); the page then asks `editing` on release.

One limit to say now: the engine runs one evaluation at a time and does not interrupt it. A preview asked while an
exact Boolean runs waits for it, up to 6 s on the bracket. Issue 7 below removes that. Until then the page waits for the
exact build before a new gesture's previews arrive, or uses a second worker for previews.

## 4. The issue's ideas against the measurements

Times are for one edit of the batten bracket on this machine, in Node unless said otherwise. "Today" is 6.9 s to the
exact result through the engine and 8.4 s after a drag in the check page.

| Idea | Expected gain | Cost | Risk |
|---|---|---|---|
| **1. Preview, then exact: a mesh Boolean of the operands' meshes** | something to see in 0.07 to 1 s on an edit (operands 0.01 to 0.4 s, then 0.06 to 0.6 s) instead of 6 to 8 s; the exact part arrives as before | a reply kind, a provider package, a label in the editor and the check page; about three small PRs | a new dependency for the preview (manifold-3d, in a package of its own); `shell` and `round` not covered at first, so those parts get no preview; a preview that looks final unless it is clearly labelled |
| 1b. Preview: the same exact Boolean on a coarse grid | 6.5 s → 3.3 s at best | small | it is neither fast nor the model: **not kept** |
| 1c. Preview: only a coarser view mesh | 114 ms → 71 ms of a 9 s edit | none | **not kept**: no gain |
| 1d. Preview: the operands drawn as they are, the cutters as ghosts | 12 to 120 ms, no dependency | small | shows the stock and the tools, not the part; kept as the fallback when no provider is given |
| **2. Cancel and isolate** | the check page stops losing its cache: 8.4 s → 5.9 s after a drag (Chromium); real cancelling removes up to 6 s of waiting behind a stale build | isolate: issue 2 (small). Cancel: the Boolean run in steps, issue 7 | cancel touches the Boolean's control flow, not its numbers; its test is "the same bytes as today" |
| **3. Rebuild only what changed: keep each pair of faces' intersection** | 5.9 s → 2.9 s when one cutter changes, 6.0 → 4.6 s for the four holes, nothing when the profile changes; wall bracket 1.0 → 0.48 s | one small PR in `BrepBoolean` and `Model`; memory for the kept pairs | results depend on a cache: the test is the same bytes with and without, on every fixture; the key must be the faces' exact data, not their order; no `structuredClone` |
| 3b. Early cut-off and shared subgraphs (#358) | nothing on these edits: each changes the solid, and the leaves are already cached | as #358 says | none here; it stays worth it for graphs with hundreds of nodes |
| 3c. Beyond the pairs: keep each face's triangulation, and the exact shell's faces and edges | of the 2.9 s left, up to 0.7 s; of the 1.7 s shell, unknown | medium, two more caches | not measured: file only after 3 lands and is measured |
| 3d. A cache hit answers at once | going back to built values: 272 ms → live (under 120 ms), on every part | small: keep the verdict with the solid, keep the scenes of the last few results | memory of the kept scenes |
| **4. The kernel's own speed** | allocation and collection are about 15 % of the time; `Eval` 30 %. #369 claims 28 % on the pottery | several PRs, each proven by the nightly table | none to the results if the bytes stay equal; **not measured here**, WebAssembly included |
| 4b. Active zones past 16 operands | none: 0.7 s slower | — | **not kept** |
| **5. A speed budget** | no speed by itself; it keeps what is won | rows in the nightly table (#371) | an absolute time on a shared machine is noisy: the nightly table compares main with main, and the budget is a second, looser line |
| **6. The check page follows the editor's rule, through the engine** | part of 2: 8.4 s → 5.9 s; and the page gets previews and profiles for free | issue 2 | a "before" build older than the engine keeps today's worker, so two paths stay |

To the owner's question of 14 December, "is the web hopeless because the kernel is not in C++?": these measurements
say no. Three of the four large gains above are about doing less work (not ending the worker, not intersecting pairs
that did not change, not waiting for the exact part before showing anything), and they would be the same gains in C++.
The fourth, the kernel's own speed, is where the language could matter, and it was not measured.

## 5. The issues to file

In order. Each is `small` (one PR) unless it says otherwise. Issue 1 is the one to build first: it is the piece of the
core that every later issue reads, and the check page's configurator uses it in issue 2.

### Issue 1 (#476, build this first). Quality profiles per task, in the core and the engine

**Seen.** 2026-12-15, research for #449 (`docs/research/interactive-builds.md`). What a build makes is fixed in four
places: the view mesh's tolerance in `src/solid/ShellMesher.ts:42` and `src/engine/Meshes.ts:66`, the print mesh's in
`ShellMesher.ts:41`, the live and on-release thresholds in `editor/main.tsx:151`, and the order "analysis mesh, then
view mesh" in `src/engine/Engine.ts:203`. A page cannot ask for less (no view mesh while a slider is held) or for
something else (a finer view mesh for one viewer). On the batten bracket the view mesh's exact shell costs 1.7 s of
every edit, wanted or not.

**Why.** The owner's decision, 2026-12-15 (#449): the settings belong to the core, configurable per viewer and per
task (viewing only, while editing, moving). Every later step of #449 (the check page on the engine, a preview, a speed
budget) needs one place that says what a task gets.

**Wanted.**
1. `src/engine/Quality.ts`: the type `QualityProfile` (`preview`, `exact`, `meshes`, `pacing`, `budget`, as in the
   research note, section 3), the named defaults `moving`, `editing`, `viewing`, `export` and `analysis`, and
   `Quality.resolve( task, ...overrides )`. With TSDoc. Not in `src/core`, which is the NURBS package.
2. The `viewing` and `export` profiles read their mesh tolerances from `ShellMesher`'s `"view"` and `"print"` presets:
   the same numbers, in one place.
3. `src/engine/Pacing.ts`: the editor's `noteTime` rule as a class, with the profile's `pacing` numbers; the editor uses
   it and behaves as before.
4. The engine: an evaluate request may carry `task` (default `"editing"`) and `quality` (overrides); `new Engine( {
   quality } )` and `engine.view( id, { quality } )` override for an engine and for a view. The engine does only the
   stages the profile asks for: no `refine` when `meshes.view` is none, no analysis scene when it is not wanted. Every
   reply names the task. `ENGINE_PROTOCOL` stays 2; `docs/engine.md` gets the fields and a section "Quality profiles".
5. The `preview` field is in the type and the defaults, and the engine ignores it for now (issue 3 uses it). The docs
   say so as a known limit.
6. The editor sends `task : "moving"` while a gesture lasts and `"editing"` on release. With today's defaults nothing
   it draws changes.

**Tests.**
- *The exact result does not depend on the profile*: for `wall-bracket#bracket`, the batten bracket fixture and
  `N-stacked-rings#solid`, the result under each of the five tasks has the same analysis digest as the mesh baseline,
  the same volume and the same genus (read from the replies and from `checkClosedManifold`, not from constants).
- *A request without a task is today's*: the digests of every reply in `test/testEngine.cjs` are unchanged.
- *A profile switches a stage off*: a `moving` request with `meshes.view` none is answered by `result` and `done` with
  no `refine`; an `export` request's print mesh is within 0.02 mm of the exact faces (its measured `deviation`).
- *Overrides merge in order*: a view's override of the view mesh to 0.02 mm gives a `refine` whose measured deviation
  is at most 0.02 mm, while another view of the same engine stays at 0.1 mm.
- *Pacing*: the class gives the editor's sequence on recorded build times (live, then on release past 250 ms, live
  again under 120 ms).

**Acceptance.** `npm run gate:fast` passes with the tests above, and
`node docs/research/interactive-builds/engine.mjs` on the batten bracket shows the same times as the note's table for
requests without a task (no slowdown, proven by the nightly table as #371 says).

**Size.** small

**How you'll check it.** Nothing you can see changes in this step, and its check page says so. On the check page you
will find a table with the five tasks (moving, editing, viewing, export, analysis) and what each one makes, and the
line "the exact part is the same under every task", with the volume and the number of faces of the bracket shown once
per task: five equal rows. If you open the editor on the wall bracket and move a slider, it behaves as it does today.

### Issue 2 (#477). The check page's configurator builds through the engine, on release when builds are slow

**Seen.** 2026-12-14, the owner, on a phone, #285's check page: a slider move of the batten bracket takes a long
time. Measured 2026-12-15 in Chromium on the cloud machine: after a drag of 10 moves the part arrives 8.4 s after the
last move, because each move ends the worker (`scripts/check-page/configurator-page.mjs:63`, `:185`) and the last build
starts with no cache and cold code. Through a kept engine worker the same release takes 5.9 s.

**Why.** Item 6 of #449 (the owner, 2026-12-14: "the check page should use the same engine and the adapter we built").
It is also where previews (issue 3) and the pairs kept (issue 4) reach the check page without more work.

**Wanted.**
1. Each build of the configurator is an `EngineClient` over a worker that runs `Engine.serve`, bundled from that
   build's `dist/`. The page draws from the engine's glTF scenes.
2. It uses `Pacing` and the tasks of issue 1: `moving` while a slider is held, `editing` on release. With slow builds
   nothing is sent before release.
3. A worker is never ended to cancel. A newer request supersedes the older one in the engine.
4. The numbers the page shows (volume, closed, genus, verdict, faces, open edges) stay Node's: read from the engine's
   replies and the scene, by the same rules as `data.mjs`.
5. A "before" build that has no engine (older than `src/engine`) keeps today's worker, and the page says which path
   each side uses.
6. `docs/check-pages.md` says how the configurator builds.

**Tests.**
- The configurator's spec drives a page in the headless browser: after a drag of 10 moves, one evaluate request was
  sent, and the worker was never restarted.
- The numbers shown for the fixture `test/fixtures/check-pages/configurator.graph.json` equal `data.mjs`'s `measure` in
  Node (volume, closed, genus, faces).
- A "before" build without `Engine` still builds through the old worker.

**Acceptance.** `npm run gate:fast` passes, and `node docs/research/interactive-builds/browser.mjs` (or the spec's own
timing) shows the release-to-part time of the bracket under the first-build time, not above it.

**Size.** small

**How you'll check it.** Open the check page of this change on your phone and go to the configurator. Drag the angle
slider back and forth, then let go. While you drag, the last part stays on screen, dimmed, and the status says it will
build when you let go. After you let go, the part appears once. On a desktop it takes about 6 s for the batten bracket
instead of about 8 s; on a phone, longer, and the page shows the time it took. It is not fast yet: that is the next
two steps.

### Issue 3 (#478). A preview at once, labelled, then the exact part

**Seen.** 2026-12-15, the prototype in `docs/research/interactive-builds/meshpreview.mjs`: a mesh Boolean of the
operands' own meshes gives the batten bracket in 60 ms (a quarter of the grid) to 590 ms (the full grid), once the
operands are known (getting them takes 12 to 402 ms on an edit, 994 ms on a first build), with the exact
part's genus (6) and its volume within 0.03 %. The exact part takes 6 to 7 s.

**Why.** Item 1 of #449: show something at once, then the exact part. AGENTS.md, "Exact geometry first": a mesh is an
output or a search aid, never the model. So the preview must be a different kind of answer, and must say what it is.

**Wanted.**
1. A `Model`/`Graph` stage that returns an output's tree and its operands without running the Boolean, with its own
   test (the operands are the ones the exact build cuts, and asking for them changes no cache entry's result).
2. The engine answers a request whose profile asks for a preview with a `preview` reply before `result`: a scene, the
   method, the grid, and no volume, verdict or face names. `ENGINE_PROTOCOL` stays 2 (a kind is added).
3. `new Engine( { preview : provider } )`: the provider gets the operands' meshes and the model's tree and returns a
   mesh. Without a provider the method is `"operands"`: the first solid drawn as it is and the tools as ghosts.
4. `packages/preview-manifold`: the provider with manifold-3d. Only this package imports it. A tree it cannot follow (a
   `shell`, a `round`, a lattice) gives no preview, and the reply says why.
5. The editor and the check page draw a preview dimmed, with the word "Preview" on the view and no numbers beside it.
   "Download STL" and every measure wait for the exact part.
6. `docs/engine.md`, `docs/scene.md` and `docs/packages.md` say what a preview is and is not.

**Tests.**
- *A preview stays a preview*: for the batten bracket and the wall bracket, the `result` after a preview has the same
  analysis digest, volume and genus as with previews off.
- *The preview is the right shape*: its mesh is a closed 2-manifold of the exact part's genus, and its volume is within
  0.5 % of the exact volume (checked with `checkClosedManifold` and the exact result, per part).
- *Nothing reads it*: an export or a measure asked while only a preview is shown is answered from the exact build.
- *The label*: the editor's spec finds the word "Preview" while only a preview is drawn, and not after `result`.

**Acceptance.** `npm run gate:fast` passes; on the batten bracket the preview reply arrives within 1 s in Node on the
gate's machine, and the nightly table has the row (issue 6).

**Size.** small for the engine and the package; a second small PR for the editor and the check page.

**How you'll check it.** On your phone, in the configurator, drag the angle slider of the bracket. The part follows
your finger as a dimmed shape with the word "Preview" on it, and no volume is shown. Let go: after some seconds the
exact part replaces it, the word goes away, and the numbers appear. If you download the STL, it is always the exact
part's.

### Issue 4 (#479). Keep each pair of faces' intersection between builds

**Seen.** 2026-12-15, the prototype in `docs/research/interactive-builds/phases.mjs --memo`. The bracket is one Boolean
of 19 operands; changing one of them intersects all 243 pairs of faces again (3.3 to 3.7 s of 5.9 s). With each pair's
intersection kept, the edit takes 2.9 s, 192 of 250 pairs are found again, and the result is the same bytes.

**Why.** Item 3 of #449: rebuild only what changed. `docs/research/best-of-the-science.md` §4.2 named this idea as
"our own, and untested"; it is now tested.

**Wanted.**
1. `BrepBoolean.evaluate` takes an optional store of pair intersections, keyed by the two faces' exact data (surface,
   periodicity) and the options that reach `SurfaceIntersect.analyze`, never by the faces' positions in a list.
2. `Model` owns one store and hands it to its Booleans, so it lives with the model's cache.
3. What the store hands out is never changed by the Boolean (a copy, or the Boolean stops writing into branches it did
   not make). No `structuredClone`: the note says why.
4. A bound on the store's size, named, with what it measures.
5. `docs/booleans.md` and `docs/engine.md` say what is kept and when it is found again.

**Tests.**
- *The same bytes*: for every key of the mesh baseline, and for a sequence of edits of the batten bracket and the wall
  bracket (one cutter, several, the profile, and back), the result with the store equals the result of a fresh `Graph`
  bit for bit (mesh, faces, names, corner parameters).
- *It is used*: after changing one cutter of the batten bracket, at least 150 pairs are found in the store (the count
  is reported by the Boolean, not assumed).
- *Manifold*: each result is a closed 2-manifold of genus 6 (`checkClosedManifold`).

**Acceptance.** `npm run gate:fast` passes, and `phases.mjs` on the batten bracket shows the edit of one cutter at
half the time of main or less.

**Size.** small

**How you'll check it.** In the configurator, change "Rayon des coins de l'ajour" (one cutter) and let go: the exact
part arrives in about half the time it took before this change. Change "Angle BAC": it takes as long as before, because
the angle moves the profile, which every cutter meets. The check page shows both times, before and after.

### Issue 5 (#480). A build that is already known answers at once

**Seen.** 2026-12-15: going back to values that were built takes 272 ms on the batten bracket, 170 ms on the flywheel:
over the 120 ms under which a drag is live. About 150 ms is the verdict, computed on every evaluation
(`src/model/Model.ts:534`), and about 120 ms the analysis scene, since the engine keeps only each output's latest scene.

**Why.** Moving a slider back and forth over values already built should follow the finger.

**Wanted.**
1. The verdict is kept with the solid it judges, under the same hash.
2. The engine keeps the scenes of the last few results of an output (a named, small number), not only the latest.

**Tests.** A sequence A, B, A on the batten bracket: the third request builds 0 nodes, its replies have the first
request's digests, and (in the nightly table) its time is under 120 ms.

**Acceptance.** `npm run gate:fast` passes; the engine session of the note shows "the defaults again" under 120 ms on
the three samples.

**Size.** small

**How you'll check it.** Move a slider to a new value, wait for the part, move it back to the old value: the old part
comes back at once, with no "Building…".

### Issue 6 (#481). A speed budget for a slider move, in the nightly table

**Seen.** 2026-12-15: the nightly table (#371) times the editor's samples' edits; it has no row for "a slider move of
the batten bracket" and none for the time to a first picture.

**Why.** Item 5 of #449, and "no slowdown stays" (#371): what the steps above win must be kept.

**Wanted.**
1. Rows for the batten bracket, the wall bracket and the crank: one cutter's edit to `result`, to `refine`, and (once
   issue 3 lands) to `preview`.
2. The profiles' `budget` numbers are shown beside the measured ones; a row over its budget is reported like a slower
   row.
3. The budget's first numbers are the owner's decision (question 3 below).

**Tests.** The speed table's self-test covers the new rows; a row made slower on purpose in the test is reported.

**Acceptance.** `npm run speed:nightly` prints the new rows.

**Size.** small

**How you'll check it.** The night's report has three new lines per part, in plain words: "Batten bracket, one slider
move: preview after … ms, exact part after … s", each with the budget next to it and a mark when it is over.

### Issue 7 (#482). A newer request stops a Boolean that is running

**Seen.** 2026-12-15: the engine checks for a newer request only between stages (`src/engine/Engine.ts:336`). A new
gesture started while the bracket's Boolean runs waits up to 6 s before its first preview.

**Why.** Item 2 of #449 (cancel). With issue 4, the pairs a stopped Boolean has already intersected are kept, so its
work is not lost.

**Wanted.**
1. `BrepBoolean` can be run in steps (between pairs of faces, between faces): `evaluate` runs every step at once and
   gives today's result; the engine runs the steps with a pause for its queue every so often, and drops them when the
   request is superseded.
2. No shared memory and no ended worker: the pause is the engine's `yieldToQueue`.

**Tests.** The same bytes as `evaluate` on every baseline key when run in steps; a superseded request is answered by
`done` with `superseded` true within a named time of the newer request's arrival; the newer request's result equals a
fresh build's.

**Acceptance.** `npm run gate:fast` passes, with no row slower in the nightly table.

**Size.** small, if the Boolean's phases split cleanly; otherwise it stops and asks.

**How you'll check it.** In the configurator, let go of a slider, and while "Building…" shows, grab it again: the
preview follows your finger at once instead of waiting for the build you no longer want.

### Later, not specified yet

These wait for the numbers of the issues above: keeping each face's triangulation and the exact shell's faces between
builds (after issue 4 is measured); fewer allocations in `eval/Eval.js` (#369 is open); what WebAssembly would change
for the kernel's loops (a study, with a measurement); a preview drawn on the GPU. #358 stays as it is filed; it does not
help these edits.

## 6. Questions for the owner

1. **What may a preview be?**
   (a) The operands drawn as they are, the tools as ghosts: no dependency, 12 to 120 ms, but it shows the stock and the
   tools, not the part.
   (b) A mesh Boolean of the operands' meshes with manifold-3d, in a package of its own: 60 to 590 ms, looks like the
   part, adds a 543 KB WebAssembly file to pages that want previews.
   (c) Drawn on the GPU from the operands (as OpenSCAD's preview): no mesh Boolean, not measured, the most work.
   Recommended: (b), with (a) when a page gives no provider. The preview is never read back, and the exact part always
   follows.
2. **How is a preview marked?** (a) Dimmed, with the word "Preview" on the view, no numbers, and exports waiting for
   the exact part. (b) The same, with approximate numbers marked "≈". Recommended: (a). An approximate volume beside a
   part invites using it.
3. **The budget.** Proposed for the batten bracket on a desktop: a preview within 200 ms, the exact part within 3 s
   once issue 4 lands (today 6 to 7 s). 200 ms holds for a corner radius (`rw`: operands in 12 ms) at a quarter grid,
   not for a length or the angle (`L`: 402 ms, `alpha`: 137 ms before the mesh Boolean starts). For a phone nothing was measured: (a) set the phone's budget after the check
   page of issue 2 shows the times on your phone; (b) set it now as three times the desktop's. Recommended: (a).
4. **While a slider is held and builds are slow, does the exact build start?** (a) No: preview only, exact on release
   (the editor's rule today). (b) Yes, in the background, restarted at each pause. Recommended: (a). On a phone (b)
   takes the processor from the preview.
5. **Where may the profiles be overridden?** (a) In the application and per view only (code). (b) Also in the
   document (`view.quality`), so a document can ask for a finer view. Recommended: (a) now. The document describes the
   model; how finely it is drawn is the viewer's business. (b) can be added later without breaking anything.
6. **The names.** `moving`, `editing`, `viewing`, `export`, `analysis`, under the word "quality profile" (the tools
   read above say "quality" or "level of detail" for the mesh only). Or "level of detail" throughout. Recommended:
   "quality profile", and the note keeps "level of detail" for the mesh's fineness.
7. **The wall bracket is open at widths 61, 62 and 70.** (a) File it as a kernel fault now. (b) Leave it until the
   configurator shows it. Recommended: (a).
