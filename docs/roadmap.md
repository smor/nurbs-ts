# Roadmap: kernel, engine, editor and viewer

The long-term plan, agreed on 30 November 2026. Make the exact kernel and the graph engine a platform that 507 and any
page can embed, with our own view on WebGPU, and build only what no standard or library already gives. Five tracks
run in parallel over five milestones, and each milestone ends with a test that 507 or a fixture can run.

The research behind it: [research/viewers.md](research/viewers.md) (engines, exploded views, materials, standards,
recipes) and [research/foundations.md](research/foundations.md) (the geometry library, #173 and #174). This file is
the record; when the plan changes, change it here in a pull request.

## What is great and unique to us

Every track protects these.

* **Exact Booleans in the browser.** Trimmed NURBS faces meet along refined intersection curves shared vertex for
  vertex, so results are watertight without welding, and without OpenCascade compiled to WebAssembly or meshes.
* **A verdict on every result.** Buildable, unproven or visual, with the reasons, plus per-machine makeability checks.
* **Persistent face names as a contract**, from the feature history, stable across edits, tested on every fixture.
* **Determinism and incremental rebuilds**: the same document gives the same bytes; a content-hash cache rebuilds
  only what an edit changed.
* **A document format with rules**: a schema that only grows, components pinned by hash, stability rules.
* **Analysis on exact geometry**: zebra and curvature from exact normals, mass properties, clearance, certificates.
* **Generative range in one kernel**: fitting, fairing, THB splines, lattices and differential growth next to the
  solid modeller.
* **Discipline**: gates that only tighten (AGENTS.md), methods cited from the literature, limits written down.

## Keep

* The layering and its check (`npm run layers`): no rendering in the library.
* Graph documents (v2) as the source of truth: the recipe. No standard describes recipes in a form that is used.
* The engine's design: a worker, content-hash cache, analysis mesh then view mesh, the newest edit wins, exports on
  request.
* String ids and persistent face names.
* The verdicts and makeability checks.
* three.js (MIT), behind one adapter, on its WebGPU renderer.
* React Flow for the canvas: the document is ours, so the canvas stays replaceable.
* AGENTS.md's gates, the schema ratchet, determinism tests, citations.

## Improve

| area | today | improved |
|---|---|---|
| Boolean speed | rays against each solid's whole tessellation; six windows in a row take 7 s (#66) | a bounding volume hierarchy for classification; Booleans of results by [exact-booleans.md](exact-booleans.md) |
| Boolean robustness | the limits in [booleans.md](booleans.md) | each limit closed by a fixture; certification on wherever affordable |
| Exact edges in STEP | trim curves are polylines; p-curves left to the reader (#32) | exact p-curves on both faces |
| Drawing code | written twice; `editor/main.tsx` mixes canvas and 3D | one scene format and one adapter for every app |
| Engine | inside the editor | a package with a typed protocol |
| Document format | refuses unknown keys, so it cannot be extended without forking | extensions on glTF's pattern |
| Wires | 13 typed wires (#175, done): number, integer, boolean, domain, point, vector, plane, curve, surface, solid, mesh, text, colour | lists and lacing (#176); text reaching a port (#219); exact rails on wired curves (#217) |
| Tests of what is drawn | none | headless rendering checks (#169) |
| Lint | 47 warnings under a cap of 50 | the cap ratcheted down |

## Drop or park

Nothing is removed before what replaces it is in place and tested.

* The playground and the viewer become pages built on `nurbs-view`.
* The upstream worker dispatcher (`exe/Dispatcher`) is replaced by the engine package, keeping verb's async methods.
* Upstream HTML examples give way to catalogue pages generated from the registry (#178).
* Model documents (v1) stay readable but stop growing.
* Recipes written as code become graph documents in the catalogue (#148), their code kept as tests until then.
* xeokit: a design reference only (AGPL-3.0).
* Parked: isogeometric analysis (`experimental/IGA`).

## Missing

| area | missing | issues |
|---|---|---|
| graph | points, vectors, planes, curves, surfaces on wires; lists and lacing; seeds; docs per node | #174 to #178 |
| geometry library | the families of #180 to #191 | #180 to #191 |
| 2D sketches | constraints and a solver, the Fusion way, so models feel solved ([research](research/sketches.md), [proposal](research/sketches-proposal.md)) | #197, #318 to #334 |
| assemblies | placements, instances, joints, motion, bills of materials | #152, #150 |
| materials | a shared library, appearance and physical values | #196 |
| exchange | STEP import, face names and a recipe link in STEP, glTF, 3MF | #88, #143, #145 |
| view | scene, three.js adapter (WebGPU later, #389), view cube, sections with exact caps, measurement, exploded views, picking to nodes | #194, #195, #389, #179 |
| exact view | curves, shading, silhouettes and face outlines exact to half a pixel at any zoom | milestone 5, #251 to #261, and #293 before #254 |
| embedding | `nurbs-view`, `nurbs-customizer`, `nurbs-editor` web components | to open |
| packaging | the packages of [packages.md](packages.md) on npm, a documentation site | no rush |

## The plan

The milestones are GitHub milestones 1 to 5, and 7 ("Exact view by rays", below), each with its issues; new work for a milestone gets an issue there first.
Milestone 5, the exact view, was planned on 2 December 2026 ([research/exact-view.md](research/exact-view.md)). It
starts on milestone 1's scene (#194, [scene.md](scene.md)) and adapter (#195). Its kernel issues (#251 to #253, #261)
need no GPU; they moved to milestone 1 on 2 December 2026 and back to milestone 5 on 13 December 2026 (the owner's
decisions, on #251 and on #355). The table below has no column for it: its work is in the kernel and view tracks, in
milestone 5's issues.

| track | milestone 1: one engine, one view | milestone 2: curves on wires | milestone 3: customize and exchange | milestone 4: assemblies and motion |
|---|---|---|---|---|
| platform | engine package (#193); scene format (#194); three.js adapter on today's WebGL renderer, the only code that imports three.js (#195); headless render check (#169) | document extensions | the engine carries what 507 reads (#227), then 507 builds through it; add-ons for the adapter in plain data (#390); npm packages and a documentation site, when needed | stable APIs for other projects |
| library and wires | wire types (#175) | lists and lacing (#176); node docs (#178); points, curves, arcs (#180 to #182); exact rails on wired curves (#217); text reaching a port (#219) | analysis, blends, modify, regions, surfaces (#183 to #188) | distributions, Voronoi, fields (#189 to #191) |
| kernel | BVH classification for Booleans (#66) | exact p-curves (#32); sketch constraints and their solver (#197) | Booleans of results (exact-booleans plan) | Boolean limits closed; certification by default |
| view and embedding | editor, viewer and playground on the adapter, no visible change | `nurbs-view`: view cube, sections with exact caps; the editor draws every wire the compiler accepts (#222) | `nurbs-customizer` with typed inputs from outside (#218); picking to nodes, measurement (#179) | exploded views played in the view |
| product data | materials schema and a small library a part takes in one gesture (#196); weights per part later | STEP face names and recipe link; glTF export (#143) | STEP import (#88); 3MF export (#145) | joints (#152), explode directions, bill of materials |

The test that closes each milestone:

1. **One engine, one view.** The engine package passes nurbs-ts's own tests; the editor and the viewer draw
   through the adapter with no visible change; a part takes, in one gesture, a material from a small library
   (plastic, metal, clay) and is drawn with it. (Weights per part left this test on 18 December 2026, #196.) (507 building its parts
   through the engine moved out on 3 December 2026 and into milestone 3 on 10 December, #227.)
2. **Curves on wires.** A document wires one curve into a pipe and a sweep and matches the inline form to 1e-12; a
   profile drawn as a sketch with constraints solves, says whether it is fully constrained, and solves again when a
   dimension changes; a plain HTML page embeds `nurbs-view` with the view cube and a capped section only; a STEP
   export re-imports in OpenCascade with every face's name.
3. **Customize and exchange.** 507 builds its parts through the engine package (#227); a customizer page for a
   507 part exports STEP and 3MF that OpenCascade and a slicer read as closed solids; a supplier bolt imported from
   STEP cuts its own hole.
4. **Assemblies and motion.** A 507 mechanism explodes along its joint axes, never through a part, with a weight per
   part and a bill of materials.
5. **Exact view.** On every fixture, at 1x, 20x and 1,000x, on WebGPU and WebGL 2, the surface point behind each pixel
   projects within half a pixel of it, the surface that should be in front wins each pixel (covering accuracy, as
   [research/exact-view.md](research/exact-view.md) defines it), and no background shows through a closed solid,
   seams included.

### Where milestone 1 stands (18 December 2026)

| phase | issue | state |
|---|---|---|
| 1 Engine package | #193 | done (#221) |
| 2 Scene format | #194 | done, as glTF 2.0 (#295, #301, #308, #349) |
| 3 Drawing adapter | #195, #169 | done (#195 closed on 15 December) |
| 4 Wire types | #175 | done (#228, #288) |
| 5 Seeds | #177 | moved out on 18 December 2026, with #174 (the foundation library); its work is kept as patches |
| 6 Materials | #196 | not started; the only phase left on the closing test's path (looks, not weights) |
| 7 Boolean speed | #66 | done (#66 closed on 14 December) |

On 18 December 2026, #356 (Booleans decide by majority vote) left milestone 1, blocked on #357, and so did the
slowdowns #391 to #393 (`where:local`). The planning notes of phases 1, 2 and 4 are in `.planning/phases/`; phase 7's are on branch `claude/66-phase7-plan`
(`.planning/phases/07-boolean-speed/`), until they land with its PRs.

### The order of milestone 5 (17 December 2026)

Agreed by the owner on 17 December 2026, after the shader workshop (#564). Milestone 5 starts once milestone 1 is
closed (the owner's wish, same day); only the pull requests already written for it (#530, #538) may land before. The
order: the pixel judge first, then the edges and
normals already in pull requests, then extruded and revolved profiles as the first slice of exact faces, then the
analyses, and the general case last, because it is the least certain (about 60 % at 1,000x,
[research/exact-view.md](research/exact-view.md)).

| step | issues | why here |
|---|---|---|
| 1 The pixel judge | #257 | every later step is measured by it |
| 2 Exact edges and normals | #255 (PR #530), #256 (PR #538) | already in pull requests |
| 3 Profiles, the first slice of exact faces | #543, then #259 for profiles | the technique of #259 on its simple case; with planes, profiles cover 76 % of the samples' face area (workshop probe), and more as sketches get used |
| 4 Analyses | #379 | one shader line each once exact normals are drawn |
| 5 The general case and 1,000x | #258, #259, #260, #389 | the hardest part: trimmed free faces, seams, float32 at 1,000x |

### Exact view by rays (20 December 2026)

GitHub milestone 7, #650. The exact view spike (#614, tag `spike/vue-exacte-v1`) drew 176 of the 178 sample outputs by
rays from their operands' closed-form formulas, with no mesh: a slider moved and the picture followed in about 45 ms on
the krater; the volume by rays was within 0.06 to 0.13 % of the exact one. It cheated on the way (`SPIKE.md` at the tag),
so it is a specification, not code to merge. This milestone rebuilds it in safe, tested pieces without losing anything of
main's mesh path. Its planning notes are in `.planning/workstreams/vue-exacte/`, and the harvest of the spike (its
reusable parts and its shortcuts, with file and line) is a comment on #614.

The principle is **view adapters**: the 3D view draws through one interface (camera, pick, capabilities), and "Auto"
picks the adapter per part and per machine, all reading the same exact kernel. An **overlay layer** in HTML, independent
of any canvas, holds the menus, shelf labels, hover cards, badges and notes, and asks the active adapter only for the
camera, the pick and its capabilities.

The owner's decisions of 20 December 2026, quoted from #650:

1. "**A milestone of its own** ("Exact view by rays", GitHub milestone 7), started now behind a switch. It replaces,
   for this work, the decision of 2026-12-17 that milestone 5 waits for milestone 1 to close. Milestone 5's exact patches
   (#257, #543, #259, #379, #258) keep their order and become a fourth adapter later."
2. "**"Auto" is the default adapter at the end:** rays when the GPU can trace them, generic counting for a part with no
   formula, the mesh on a software GPU."
3. "**#570 is reframed:** mesh functions stay, reserved to meshes; the list that shrinks counts only exact decisions made
   on a mesh (comment on #570)."
4. "**The switch is a menu in the overlay layer**, like Blender's "Viewport Display", at least during development:
   Auto, Rays, Mesh. What becomes of it is decided at the end."
5. "**One industrialisation at a time (#611):** the other spikes (#622, #634, #639) stay spikes until this one ends."
6. "**Autonomous run:** one agent session drives the milestone to its end in its own worktrees. Every slice is a pull
   request **stacked** on the previous one; the agent never merges and never waits for a merge (the owner merges when he
   wants; the next PR is retargeted to main once its base merges)." Each PR passes `gate:fast` and a fresh reviewer
   agent's verdict before the next slice starts; the agent sets the `coderabbit` label itself when AGENTS.md's criteria
   hold, with the reason on the PR's second line.

On the same day the owner allowed slice 4 to add to the shared package `@nurbs-ts/sketch`, without asking, the option
that reuses an earlier diagnosis while a value moves, provided it is purely additive and lands in a pull request of its
own with its tests (comment on #650); altering an existing behaviour of the package is a "Stop and ask".

The slices, each visible end to end, each one or a few stacked pull requests with its gate and check page:

| slice | what you see | issues |
|---|---|---|
| 0 Harvest and planning | nothing (the harvest on #614, the workstream, this section) | #650 |
| 1 Adapters and overlays | the "View" menu with Mesh; 0 pixel of difference | #650 |
| 2 First rays | the wall bracket under "Rays"; with no GPU the editor stays responsive and draws the mesh | #650 |
| 3 Every shape of the spike | 176 of 178 sample outputs by rays | #650, #613, #633 |
| 4 Instant drag | the picture follows the slider while the build runs; the volume by rays in the readout | #650, #371, #612 |
| 5 Looks by rays | materials and motifs by rays; zebra and curvature back under rays | #650, #633, #646 |
| 6 Shelf by rays | the pottery shelf in one tree, a volume per part | #650 |
| 7 Auto by default | "Auto" the default; a mesh only for export, printing and the verdict, per part | #650, #640 |
| 8 Generic counting | a fillet or a sweep drawn by counting, rays keeping the fast path | #650, #618 |

The test that closes it: `npm run gate:fast` passes on every pull request of the stack; on its top, the editor test that
opens every sample under "Auto" finds 176 or more of 178 outputs drawn by rays, the coverage test (ray pixels and the
built part's differ only on the outline, at most 1 %) and the volume test (within 0.2 % of the exact volume) pass, and on
a software GPU the editor draws the mesh and answers within 1 s. No slowdown against the spike (#371): from a slider to
the new picture, the krater about 45 ms and the vine column about 35 ms; the shelf's trees 16 ms after an edit.

## Principles

1. **Exact first.** Meshes are views of the geometry, never the truth.
2. **The recipe is ours, the results are standard**: STEP AP242, glTF 2.0, 3MF.
3. **No framework below the drawing adapter.**
4. **Extend, never fork.** 507 takes the stack and changes only what it must; what proves general moves back.
5. **Borrow before building.** Only what has no good answer elsewhere is invented.
6. **Every step is a pull request that passes the gates,** and every milestone ends in a test someone can run.

## Decisions

Taken on 29 and 30 November 2026:

* xeokit is a design reference only.
* WebGPU now, through three.js's WebGPU renderer with its WebGL 2 fallback; shaders in TSL; compute only as a
  speed-up.
* 507 uses as much of the stack as it can and changes only what it must, through extension points.
* Graph documents stay the main format; STEP AP242 is a first-class result.
* Milestone 1: the platform and the wires in parallel.
* Build a 2D sketch with constraints and a solver, the Fusion way.
* npm packages: no rush.
* No OpenUSD export.

Taken later:

* 2 December 2026: milestone 5, the exact view, planned ([research/exact-view.md](research/exact-view.md)).
* 3 December 2026: milestone 1 closes on nurbs-ts's own tests; 507 is left alone while nurbs-ts is nailed down
  (#227).
* 10 December 2026: 507 building through the engine, #227 and the request to smor/507 belong to milestone 3.
* 10 December 2026 (on #194): the scene is glTF 2.0, and exact NURBS data in it follows Khronos's proposed `KHR_brep`
  rather than an extension of our own; #293 looks at it again before #254 is planned.
* 13 December 2026 (#355): a milestone's phases land on main by pull request, on short branches, each in its own
  worktree, each passing the gate and its check page; a milestone branch only when work cannot land in safe pieces.
  The planning notes land on main too. #250's stages 3 to 6 are in milestone 4; #251, #252, #253 and #261 in
  milestone 5.
* 14 December 2026 (on #195): milestone 1's drawing adapter is the adapter alone, on today's WebGL renderer and
  shaders, with a plain-data interface. WebGPU and the TSL shaders move to milestone 5, the exact view (#389),
  replacing "WebGPU now" of 30 November. Add-ons for the adapter (materials, overlays, tools, in plain data) go to
  milestone 3 (#390).
* 15 December 2026 (on #453): meshes are produced only where they serve. 3MF and glTF are the project's mesh
  formats, both carrying our metadata; STL stays for compatibility. Exporting or importing a mesh is fine; a mesh
  that serves nothing (kept, stored or computed only to carry the model around) is not made.
* 17 December 2026 (#564): milestone 5 starts after milestone 1 closes and runs in the order of "The order of
  milestone 5" above; #543 joins milestone 5 as
  the first slice of exact faces (profiles).
* 18 December 2026 (#196, workshop #591): milestone 1 closes on looks, not weights: a part takes a material from a
  small library in one gesture and is drawn with it; weights per part come later. Seeds (#177) leave milestone 1
  for the milestone that builds #174, and #356 leaves it, blocked on #357.
* 20 December 2026 (#650): the exact view by rays is a milestone of its own (GitHub milestone 7), started now behind a
  switch, in the slices of "Exact view by rays" above. For this work it replaces the decision of 17 December that
  milestone 5 waits for milestone 1; milestone 5's exact patches keep their order and become a fourth adapter. "Auto" is
  the default adapter at the end; #570 counts only exact decisions made on a mesh; one spike is industrialised at a time
  (#611); one agent session drives the milestone to its end by stacked pull requests that the owner merges.
