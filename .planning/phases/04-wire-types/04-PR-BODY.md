Fixes #175

A graph document can now wire 13 types of value (points, vectors, planes, domains, curves, surfaces, solids, meshes, numbers, integers, booleans, text, colours), the editor draws and checks them, and one curve built once feeds a pipe, a sweep and a two-rail sweep, equal to its inline form to 1e-12. Every existing fixture still compiles to the same model and builds the same volume and face names; graph documents stay version 2.

## What and why

**The reading chosen** (the owner's decisions on #175):

* The format, option A: 13 types, JSON forms, conversion table version 1, new node types and optional ports only, a curve kept as its definition and sampled by each consumer (D-11 to D-14, [2026-11-30](https://github.com/smor/nurbs-ts/issues/175#issuecomment-7288882042)). The sampled rail is a written limit, and exact rails are #217 (D-11). The Stability rule of docs/formats.md is untouched (D-12). Revolve outlines and the sweeps' sections keep their JSON outline, listed on #176 (D-13).
* Roadmap criterion 2 reads "a family colour and a label naming the type, one dot per port" (D-10, [2026-11-30](https://github.com/smor/nurbs-ts/issues/175#issuecomment-7283571836), and D-14).
* Make component takes numbers only from outside (D-15, [2026-11-30](https://github.com/smor/nurbs-ts/issues/175#issuecomment-7290057317)); typed component inputs are #218.
* Text travels on wires only to a node's readout (D-16, [2026-11-30](https://github.com/smor/nurbs-ts/issues/175#issuecomment-7290691855)); #219 gives it a consumer (D-19).
* Transform input rows show what is wired, as their output rows do, so every existing document looks as before (D-18, [2026-11-30, after the plan review](https://github.com/smor/nurbs-ts/issues/175#issuecomment-7293403487)).
* Where an extrude outline may lie (D-20, [2026-11-30](https://github.com/smor/nurbs-ts/issues/175#issuecomment-7294038380)), narrowed for circles by the owner's option (B) of [2026-12-01](https://github.com/smor/nurbs-ts/issues/175#issuecomment-7302987429): a circle wired into `profile/extrude.outer` is taken only in z = 0, built at its own radius with faces `{id}.*` and the exact volume; a tilted circle is refused naming z = 0; a radius or centre given as an expression (a number node included) is refused by name. Option (A), flat then placed, comes with the plane work.
* The overlap with #193 is checked on the code, not the text (D-17, [2026-11-30](https://github.com/smor/nurbs-ts/issues/175#issuecomment-7291562358)).

**Changes**

* `src/model/Wires.ts`: the 13 types, the lattice and conversion table version 1 (point to vector, number to domain, integer to number: lossless and implicit; solid to mesh: lossy, only through `mesh/from-solid`). The compiler and the editor both ask this one table, so the editor draws no wire the compiler refuses (a test checks it over every port of the registry).
* `src/model/Graph.ts`: new nodes `integer`, `boolean`, `text`, `colour`, `domain`, `point`, `vector`, `plane`, `curve`, `curve/function`, `curve/line`, `curve/arc`, `curve/circle`, `surface`, `mesh/from-solid`; optional ports `path` (pipe, sweep, sweep2), `path2` (sweep2), `outer` (extrude), and `geometry` in and out beside the released `of` and `solid` on the four transforms (a curve is mapped exactly and keeps its kind, a surface by its control points, a mesh by the rows of the map). Values carry persistent names built from ids (`moved/rail`), never indices. `Graph.values` gives every value with its name and, for the nodes in `view.preview`, the data to draw it. `schema/graph.v2.schema.json` is regenerated: it only grows.
* `src/model/WireValues.ts`: values as numbers, and previews (a curve's polyline, a surface's and a mesh's triangles) within a tolerance.
* Editor: five colour families and a label naming each type, one dot per port; a wrong wire cannot be drawn and the editor says why; converted wires say so (`point -> vector`); failed wires are red with an `x` chip and stay in the document; a Port types list; a control for each typed value; readouts for domain, integer, boolean, text and colour; Preview toggles (`view.preview`) and the previews in the 3D view with a hover card; the transforms' one input and one output port. Make component reads typed literals inside a component and refuses a wire from outside that is not a number: `Make component takes numbers only from outside, but "{node}" takes {a type} from "{source}", which is not selected: select it too, or leave "{node}" out`.
* The editor's worker sends `values` and the failing node and port with every evaluation.
* docs: formats.md ("Wire types", conversions table version 1, the limits), visual-programming.md, architecture.md.

## Method

Typed ports with a subtype lattice after Grasshopper and Blender's sockets (foundations.md section 3.13, PR #173). A NURBS curve is evaluated by the basis functions of its knot span (Piegl and Tiller, The NURBS Book, 2nd ed., Springer, 1997), checked in the tests against the kernel's own `Eval.rationalCurvePoint` to 1e-15 for a rational quadratic circle and a cubic. Colours were chosen from Blender's hue neighbourhoods and checked with the Machado, Oliveira and Fernandes (2009) simulation, then looked at with the browser's emulation (below).

## Tests

`npm run check` on the committed tree: typecheck, layers, lint (50 warnings, the cap is 50, none new), ratchets ("no gate loosened relative to origin/main"), build and every test: **1240 passing, 0 failing, 0 pending** (main has 854; this branch adds 386 in eight new files: testWires 122, testWireValues 37, testWireFixtures 1, testEditorWires 132, testEditorWireComponents 15, testEditorValues 39, testEditorWorkerValues 6, testEditorPreviews 34). `node scripts/check-ratchets.mjs origin/main` passes. `npm run coverage` passes its thresholds: lines 96.86% (95), branches 91.46% (89), functions 94.65% (91). The editor, viewer, playground and API docs build. No existing test, package.json, lockfile, hook, CI file, tsconfig, eslint config, mocharc, layer table or docs/roadmap.md changed.

What the tests state, as properties checked numerically:

* A shared curve equals its inline form: rail samples within 1e-12, volumes within 1e-12 relative, the same face names, closed 2-manifold by manifold-3d, for a pipe, a closed sweep, a groove and a two-rail sweep; a line, an arc, a circle, a cubic and a rational quadratic circle checked against the kernel's evaluator.
* An exact image: an arc, a line, a curve literal, a function curve and a circle under move, rotate, scale and place, at 9 values of t within 1e-12.
* A circle wired into extrude in z = 0: faces `ex.bottom`, `ex.top`, `ex.outer.0`, volume pi r^2 h within 1e-9, closed 2-manifold, equal to the released circle's; tilted, parallel and turned circles and an expression radius refused with the exact message.
* Names survive an upstream edit across three builds while the values change (a test shown able to fail by a mutation).
* Every fixture builds as recorded before the phase (`test/fixtures/wire-baseline.json`, 32 keys; `test/testFormats.cjs` unedited and passing).
* Previews lie on their curves within the tolerance (the deviation is measured independently by sampling the exact curve 4001 times).

Vision-deficiency check of the colours: run, in headless Google Chrome through the DevTools protocol (`Emulation.setEmulatedVisionDeficiency`), for protanopia, deuteranopia, tritanopia and achromatopsia in the light and the dark theme (theme tokens read back), on a scratch document with a node of every family, three converted wires, previews and a refused wire, and with the Port types list open. Every type was told by its label (tag, chip, list), not by colour; by colour alone some pairs run together as the UI spec's tables predicted (curves and numbers in the dark theme and placement and text-and-colour in the light theme under protanopia and deuteranopia; every family but the solids under achromatopsia). Not looked at: a selected wire, a hovered preview, a dragged wire, and people with a deficiency. The owner's own look at the two check pages was approved on 2026-12-01 ([comment](https://github.com/smor/nurbs-ts/issues/175#issuecomment-7315420721)). The result is in docs/visual-programming.md.

## Migration

None: graph documents stay version 2 and build the same. Every addition is a new node type, a new optional port or a new output, which the Stability rule already allows.

## Not in the repo

* The comment on #193, the engine phase: "Hand-over from #175 (wire types)", naming `values`, the preview fields and `failure` as what the engine's replies must carry, https://github.com/smor/nurbs-ts/issues/193#issuecomment-7315867936 (D-17, #193's engine is not on main).
* A comment on #176 naming the revolve-outline limit, as the owner asked.

## Overlap with #193

#193's engine (PR #221) is not on main, so this branch changes no engine file and leaves the hand-over above: whichever of the two lands second carries `values` onto the engine's replies (a `values` protocol field, `ENGINE_PROTOCOL` unchanged) and runs `test/testEditorWorkerValues.cjs` through `EngineClient`. This branch changes the editor's `worker.ts` and the top of `main.tsx` (`ref` and `edgesOf` moved to `editor/wires.ts`), which is where a rebase will meet #193. Whichever lands second rebases onto the first.

## Checklist

- [x] `npm run check` passes locally
- [x] New behaviour has a test that checks a geometric property numerically
- [x] Solids this change can produce are checked for manifoldness, with no welding to hide gaps
- [x] No gate was loosened: strict flags, lint warning cap, coverage thresholds, layer table
- [x] Public API has TSDoc; `docs/` updated if behaviour, limits or layering changed
- [x] No new runtime dependency (no package added at all)

## Known limits

All written in docs/formats.md ("Wire types", Limits) and docs/visual-programming.md:

* A pipe or a sweep follows a wired curve through its samples, not the exact NURBS: exact rails are [#217](https://github.com/smor/nurbs-ts/issues/217), as an option under a name free on all three nodes (`rail` already means open or closed, so `rail: "exact"` is not promised).
* Revolve outlines and the sweeps' sections keep their JSON outline, and an extrusion's `outer` takes no holes: [#176](https://github.com/smor/nurbs-ts/issues/176). A circle wired into `outer` is taken in z = 0 only, with a numeric radius and centre; a circle turned 180 degrees about x is refused (float residue in its plane).
* Make component takes numbers only from outside; a component's outputs are solids: [#218](https://github.com/smor/nurbs-ts/issues/218).
* Text travels on wires only to a node's readout: [#219](https://github.com/smor/nurbs-ts/issues/219) gives it a consumer.
* A document's outputs are solids only.
* The editor draws no wire for a reference whose output name holds a `-` (`@crank2.connecting-rod`); the compiler builds it. Older than this branch: [#222](https://github.com/smor/nurbs-ts/issues/222).

🤖 Generated with [Claude Code](https://claude.ai/code)

https://claude.ai/code/session_01TCWuGQjmFWkewCyjFZQr18
