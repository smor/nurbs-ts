---
phase: 02-scene
plan: 02
subsystem: scene
tags: [gltf, scene, layering, package-rule, ViewScene, pass-through, KHR_brep]
requires: [02-01]
provides:
  - "scripts/check-layers.mjs: the package rule (no package in src/scene; only runtime dependencies in src/) in all five import forms, and scene in ALLOWED.view"
  - "test/testLayers.cjs (12 tests on temporary trees)"
  - "src/view/ViewScene.ts: ViewScene.of, ViewScene.read, VIEW_NORMAL_LENGTH_TOL, and the read types"
  - "test/testViewScene.cjs (8 tests, the field table)"
  - "Scenes.merge keeps what only a later scene holds at the top (SCN-03); 'the scene file's rules' in test/testScene.cjs (27 tests)"
  - "docs/scene.md, docs/packages.md and docs/architecture.md updated, docs/engine.md linked"
affects: [02-03, 02-04, 02-05, 02-07]
tech-stack:
  added: []
  patterns: ["table-driven proof that every field of a type has a place", "gate tested on temporary trees with the real script"]
key-files:
  created:
    - src/view/ViewScene.ts
    - test/testLayers.cjs
    - test/testViewScene.cjs
    - docs/scene.md
  modified:
    - scripts/check-layers.mjs
    - docs/packages.md
    - docs/architecture.md
    - docs/engine.md
    - src/index.ts
    - src/scene/Scene.ts
    - src/scene/Gltf.ts
    - test/testScene.cjs
key-decisions:
  - "PD-17 implemented as written: a View is a scene by ViewScene.of in the view layer (reading 3 of issuecomment-7601860089)"
  - "The package rule applies to src/index.ts too (the layer rules still skip it)"
  - "Scenes.merge adopts a later scene's top-level extras keys and extensions that the first lacks (first wins on conflict) and unites extensionsRequired"
requirements-completed: [SCN-02, SCN-03, SCN-04, SCN-06]
duration: about 35 min of wall clock (the commits are at 23:44, 23:49 and 23:55 CET)
completed: 2026-12-10
status: complete
commits: 3
plan_head_before: f2310adfc759dbe058daa84a3cbff529516f0417
plan_head_after: e48f2fd48cdb925ef38ae8c8279390fb530d5643
actuals:
  tokens: 26500
  tasks: 3
  commits: 3
---

# Phase 2 Plan 02: the scene's rules, ViewScene and docs/scene.md Summary

The gate now refuses a package in `src/scene` and any non-runtime package in `src/` (five import forms), Inspect's views are glTF
scenes that the Khronos validator accepts and that read back byte for byte as the arrays the viewer draws, a scene's unknown
fields and extensions survive every reader, writer and merge, and docs/scene.md describes it all with the KHR_brep route for #254.

Code worktree: `/Users/mor/dev/nurbs-ts/.claude/worktrees/194-scene-format`, branch `claude/194-scene-format`. Nothing is pushed, no PR opened (Plan 03).

## Commits (code branch)

| Task | Commit | Subject |
|---|---|---|
| 1 (tracer) | `9de6b47` | Check that the scene imports no package and only core/Fdlibm, and src/ only its runtime dependencies (#194) |
| 2 | `30a7c35` | Write Inspect's views as glTF scenes and read back the arrays the viewer draws (#194) |
| 3 | `e48f2fd` | Keep a scene's unknown fields and extensions, test every edge of its files, and document the scene (#194) |

`git rev-list --count f2310ad..HEAD` prints 3. The tree is clean. The tracer gate ran as the plan says: `npm run layers` exits 0 and
test/testLayers.cjs passes, so the tracer was verified end to end before the expansion tasks (auto mode not needed: it is a straight
sequence).

## Tests, with counts

- `npx mocha --no-config --timeout 120000 test/testLayers.cjs`: **12 passing, 0 failing** (about 0.5 s). A clean tree passes; a framework in the scene, a view file in the scene, core/Vec in the scene, a bare `import "react"` in the view, a dynamic `import()` of the scoped `@xyflow/react` in the engine (named whole), a dependency (cdt2d) imported from the scene, a `require()`, an `export … from` in the entry point and an engine file importing the view are each refused; comments and strings are not taken for imports; `npm run layers` on the real tree exits 0.
- `npx mocha --no-config --no-parallel --timeout 600000 test/testViewScene.cjs`: **8 passing, 0 failing** (about 1.5 s). "Every field of a View has its place in the scene…" is one of them (the table test, plus a second test of the hand-made view through .glb and .gltf + .bin).
- `npx mocha --no-config --no-parallel --timeout 1500000 test/testScene.cjs -g "the scene file's rules"`: **27 passing, 0 failing** (about 3 s), "a name shared by two faces is listed once" (as "two faces that share one name are one entry of the property table…") and "the two extensions' rules hold" among them.
- All three files together: 54 passing, 0 failing (test/testScene.cjs also holds Plan 01's 7, whose "every fixture" test took about 1 min).
- `npm run typecheck`, `npm run layers` ("Layering: every import in src/ follows docs/packages.md."), `npm run lint` (0 errors, 47 warnings, cap 50, unchanged), `npm run ratchets` ("no gate loosened relative to origin/main"): pass.
- Guards: `git diff --name-only --diff-filter=MDR origin/main...HEAD -- test` prints nothing; `git diff --quiet origin/main...HEAD -- src/view/Inspect.ts viewer` exits 0; `git diff f2310ad -- package.json package-lock.json` is empty (no package added, `dependencies` unchanged).
- Mutations: with `_VIEW_NORMAL`'s NaN restoration removed, testViewScene fails (7 passing, 1 failing); with Scenes.merge's `defineProperty` turned into an assignment, the `__proto__` test fails. Both were put back and rebuilt.
- `gate:fast` was not run: it belongs to the last plan of the PR (Plan 03).

## The validator on the views

Khronos glTF Validator, every view's .glb (circle, patch, cube, D-six-windows, the hand-made views, the tolerance cases, the empty layers): **0 errors, no warnings, no hints**; informations by code over all views: `UNUSED_OBJECT` 68 (the overlay nodes outside the scene's tree, the pick accessors that no primitive references). D-six-windows: 5 layers, 19 items, 63 nodes, 1614024 buffer bytes.

## The table of a View's fields and their places (reading 3 of issuecomment-7601860089, D-13, as built)

| Field | Place in the glTF | Read back as |
|---|---|---|
| `View.title`, `kind`, `facts`, `items` | glTF scene `extras["nurbs-ts"]` | `title`, `kind`, `facts`, `items` |
| `View.layers` | nodes under the model frame, in order | `layers` |
| `ViewLayer.name` | node `name` | `name` |
| `ViewLayer.kind` | primitive `mode` and node `layer.kind` | `kind` |
| `ViewLayer.color` | material `baseColorFactor` (linear) and node `layer.color` | `color` |
| `visible`, `dashed`, `itemColors` | node `layer` extras | the same names |
| `positions` | POSITION | `pos` (Float32Array = `Math.fround`) |
| `indices` | primitive indices | `idx` (Uint32Array, null when none) |
| `normals` | NORMAL, or `_VIEW_NORMAL` | `nrm` (NaN restored) |
| `pick` | accessor named in the primitive's extras | `pick` (Float32Array) |
| `fields` and each field's `values`, `unit`, `symmetric` | `_FIELD_n`, extras `fields` and `noData` | `fields` |
| `ViewItem.label`, `type`, `facts`, `overlay` | scene extras `items`; overlay = nodes outside the tree | the same |

## Deviations from Plan

None that needed a Rule 1 to 3 fix beyond what is listed; no stop condition was met. Four additions beyond the plan's file list, each small and in the plan's spirit:

1. **[Rule 2 - correctness] `Pack` exported from src/scene/Scene.ts** so ViewScene uses the one packer (alignment 8, no overlap) instead of a copy.
2. **[Rule 2] `doubleSided?: boolean` added to `GltfMaterial`** (src/scene/Gltf.ts), set on mesh layers, so a generic viewer shows a surface from both sides. Not read back.
3. **[Rule 2 - SCN-03] `Scenes.merge` adopts the top-level extras and extensions of later scenes** (see readings 2).
4. The package rule is applied to `src/index.ts` as well (the layer rules still skip it), so an entry-point import of a framework fails.

## Readings taken (to overrule if wrong)

1. **SCN-04, "no framework".** The scene imports no package at all and no library file but core/Fdlibm.ts; the rest of src/ imports only the runtime `dependencies` of package.json (cdt2d, robust-in-sphere). `node:` built-ins in src/ would also be refused (none exist). DOM and worker globals are not part of the rule.
2. **SCN-03, "extra fields pass through", for `Scenes.merge`.** Every field and extension of every object of every part is kept (per-object extras and extensions, deep-equal). At the top, where scenes meet (asset, glTF root extras and extensions, the glTF scene, the model frame), a later scene's keys that the first lacks are added (own properties defined, never assigned), the first scene's value wins on a conflict, and `extensionsUsed` and `extensionsRequired` are unions; an extension's data has no general merge. This is stated in `Scenes.merge`'s TSDoc and in docs/scene.md. The merge's own indices that are offset are the plan's list plus the two extensions' (a primitive's property table, the buffer views of the names), which cannot be left alone.
3. **D-13 / reading 3 (taken, as the plan says).** A View turns into a scene by one function in the view layer; the scene layer knows nothing of Inspect; `ALLOWED.view` gains `scene`. PR 1's body should restate it so the owner can overrule it.
4. **A layer with no draw.** A layer with no vertices, or a lines or mesh layer whose `indices` is `[]`, is a node with no mesh and reads back with empty arrays (`idx` an empty Uint32Array for lines and mesh, null for points; `pick` and `nrm` null; no fields). A layer with vertices but no `indices` is written non-indexed and reads back `idx` null. A points layer that carries `indices` is written indexed.
5. **Refusals of ViewScene.of.** It refuses what no viewer could draw (a non-finite position, positions not three per vertex, normals or field values not one per vertex, indices that are not whole numbers within the vertices or not a multiple of 2 or 3, a pick that is not a whole number below 2^24, an unknown kind), naming the layer. The plan said "refusing nothing a View can hold"; real Inspect views never hit these, and glTF could not carry them.
6. **VIEW_NORMAL_LENGTH_TOL** is applied strictly (`< 5e-4`), on the float32 values written, with `Math.sqrt`. The tests put the lengths at 0.9 and 1.1 times the constant either side; both sides pass the validator.
7. **Positions in `ViewScene.of` and Math.fround.** `read` gives `Math.fround` of the view's numbers; a view number whose float32 is infinite in a field is written as the no-data value and read back as NaN (the worker would have posted Infinity there; no real field reaches it).
8. **`test/testScene.cjs` "a name shared by two faces is listed once".** The plan said "moved from Plan 01"; Plan 01's file held no such test, so it is written new, as one test with the order-of-names and own-table assertions, named "two faces that share one name are one entry of the property table, a part's feature IDs index only its own table, and names keep the order in which triangles first meet them".

## Known Stubs

None.

## Threat Flags

None beyond the register. T-02-04 held (a test builds a file whose asset extras hold an own `__proto__` key; every object read, merged or re-written has Object.prototype, and `({}).polluted` stays undefined). T-02-05 held (14 refusals tested with their messages). T-02-06 held (testLayers.cjs). T-02-SC: no package added.

## Stop condition 5 (context)

Estimate: 90000 tokens (`estimate.tokens`); `actuals.tokens` 26500 is chars/4 over the realized diff (106135 added characters). Context spent by this executor at the end, my own estimate (no counter is available to me): about 140000 tokens, below the 180000 line. No stop condition (1 to 5) was met; nothing was posted on #194 and no label was added.

## Next

Ready for 02-03. Nothing is pushed; the orchestrator updates STATE.md and ROADMAP.md.

## Self-Check: PASSED

- `scripts/check-layers.mjs`, `test/testLayers.cjs`, `src/view/ViewScene.ts`, `test/testViewScene.cjs`, `docs/scene.md`, `docs/packages.md`, `docs/architecture.md`, `docs/engine.md`, `src/index.ts`, `src/scene/Scene.ts`, `src/scene/Gltf.ts`, `test/testScene.cjs`: present and committed in the code worktree.
- Commits `9de6b47`, `30a7c35`, `e48f2fd` are ancestors of HEAD (`e48f2fd`).
