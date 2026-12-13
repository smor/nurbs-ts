---
phase: 02-scene
plan: 01
subsystem: scene
tags: [gltf, scene, EXT_mesh_features, EXT_structural_metadata, gltf-validator, face-edges]
requires: []
provides:
  - "src/scene/Gltf.ts, src/scene/Scene.ts: the scene as glTF 2.0 (Scenes.part, parts, array, merge, transfer, toGlb, fromGlb, toGltf, fromGltf, linearColor)"
  - "src/engine/Parts.ts: Parts.of, Parts.looks"
  - "src/solid/FaceEdges.ts: FaceEdges.lines"
  - "test/support/sceneChecks.cjs, test/support/editorSplit.cjs, test/testScene.cjs"
  - "the scene layer row, SCENE_ALLOWED and the engine's import of the scene, with their note in docs/packages.md"
affects: [02-02, 02-03, 02-04, 02-05]
tech-stack:
  added: ["gltf-validator 2.0.0-dev.3.10 (devDependency, pinned)"]
  patterns: ["per-face vertex split as the editor's toGeometry", "face names once in the binary through EXT_mesh_features + EXT_structural_metadata", "our extras under the single key nurbs-ts"]
key-files:
  created:
    - src/scene/Gltf.ts
    - src/scene/Scene.ts
    - src/engine/Parts.ts
    - src/solid/FaceEdges.ts
    - test/support/editorSplit.cjs
    - test/support/sceneChecks.cjs
    - test/testScene.cjs
  modified:
    - src/index.ts
    - scripts/check-layers.mjs
    - docs/packages.md
    - package.json
    - package-lock.json
key-decisions:
  - "PD-1 to PD-5, PD-15, PD-16, PD-18 of the plan implemented as written (the scene is glTF 2.0; one root node, the model frame; a node and mesh per part; every corner's exact normal in an accessor named by the mesh's extras)"
  - "Test (g) leaves a mesh's looks out when it searches the JSON for the part's list of names (a look names the faces it covers and may cover all of them); see Readings taken"
requirements-completed: [SCN-01, SCN-02, SCN-06]
duration: about 1 h 15 min of wall clock (executor start 21:25 UTC, end 22:41 UTC)
completed: 2026-12-10
status: complete
commits: 4
plan_head_before: 8f7c34a9955a8782f56c1cc8916ec6a1ef46b2f5
plan_head_after: f2310adfc759dbe058daa84a3cbff529516f0417
actuals:
  tokens: 34000
  tasks: 4
  commits: 4
---

# Phase 2 Plan 01: the scene as glTF 2.0 Summary

The vase and every fixture of the engine's recorded meshes now become glTF 2.0 parts (vertices split per face as the editor
splits them, every triangle corner's exact normal kept bit for bit in its own accessor, face names through
EXT_mesh_features and EXT_structural_metadata, edges and seams as LINES, looks as materials), written as .glb and as
.gltf plus .bin, read back bit for bit, and valid for the Khronos validator with 0 errors.

PHASE_BASE (origin/main when the branch was made): `8f7c34a9955a8782f56c1cc8916ec6a1ef46b2f5`.
Code worktree: `/Users/mor/dev/nurbs-ts/.claude/worktrees/194-scene-format`, branch `claude/194-scene-format`. Nothing pushed.

## Commits (code branch)

| Task | Commit | Subject |
|---|---|---|
| 1 (tracer) | `0c21d29` | Make the scene glTF 2.0: the vase's engine mesh as a part with every corner's exact normal, written as .glb and read back bit for bit (#194) |
| 3 | `0aabab7` | Build a scene part from the engine's mesh as the editor splits it, and check every corner's exact normal (#194) |
| 4, step 0 | `294a0d7` | Add Khronos's glTF Validator as a devDependency, to check every scene (#194) |
| 4 | `f2310ad` | Give scene parts their edges and seams from the exact faces, and check every fixture's scene with the Khronos validator (#194) |

Task 2 changes no file, so it has no commit. `git rev-list --count 8f7c34a..HEAD` prints 4. The tree is clean.

## Task 2: the registry check (2026-12-10, before the install)

`npm view gltf-validator repository.url maintainers license version --json`:

```json
{ "repository.url": "git+https://github.com/KhronosGroup/glTF-Validator.git",
  "maintainers": ["emackey <ed-cesium@snappymaria.com>", "khronos <webservices@khronosgroup.org>"],
  "license": "Apache-2.0", "version": "2.0.0-dev.3.10" }
```

`npm view gltf-validator@2.0.0-dev.3.10 version` printed `2.0.0-dev.3.10`. The plan's automated check exited 0. Every fact
matches the owner's recorded package check (issuecomment-7601472835: Khronos's repository, maintainers khronos and emackey,
Apache-2.0, 2.0.0-dev.3.10). `git diff --quiet HEAD -- package.json package-lock.json` exited 0 after it (nothing installed
in Task 2). Task 4 then installed it with `--save-exact`: one line in `devDependencies`, 8 lines in the lock file, with its
integrity; `dependencies` unchanged.

## Tests, with counts

- `npx mocha --no-config --no-parallel --timeout 1500000 test/testScene.cjs`: **7 passing, 0 failing** (about 1 min). Each takes 2 to 46 s and carries ` @slow`.
  - the tracer (vase as .glb and .gltf plus .bin, checks (a) to (j) of Task 1);
  - "the engine's part builder": the vase through `Parts.of` (`checkPart`), a part with three triangle groups, and the failures that must fail (one flipped bit of one corner normal: named by triangle 7 corner 1; no corner normals);
  - "FaceEdges gives the lines Inspect.brep draws" (vase, D-six-windows, cone-cut);
  - "edges and seams lie on the drawn surface" (vase, D-six-windows);
  - "every fixture: one face name per triangle, the editor's bytes, valid glTF, a bit-for-bit round trip".
- `npx mocha --no-config --timeout 300000 test/testInspect.cjs`: 9 passing, 0 failing.
- `npm run typecheck`, `npm run layers` ("Layering: every import in src/ follows docs/packages.md."), `npm run lint` (0 errors, 47 warnings, cap 50, unchanged), `npm run ratchets` ("no gate loosened relative to origin/main"): pass.
- `node test/support/engineHash.cjs | cmp - test/fixtures/engine-meshes.json`: exit 0, no mesh moved.
- `git diff --name-only --diff-filter=MDR origin/main...HEAD -- test` prints nothing; `git diff --quiet origin/main...HEAD -- src/view test/fixtures` exits 0.
- The plan's package check (`dependencies` equal, one `devDependencies` line, `gltf-validator` at 2.0.0-dev.3.10): exit 0.
- `gate:fast` was not run: it belongs to the last plan of the PR (Plan 03).

## Facts the plan asked to record

- Fixture keys: **33 in test/fixtures/engine-meshes.json, 30 evaluated** (3, the `crank` keys, carry `error` and need a component resolver: "no resolver" is the plan's own instruction). 30 keys give 60 parts (analysis and view; every key has a view mesh), 19 documents, 19 merged scenes holding the 60 parts.
- Validator: 0 errors on every part's .glb and every merged .glb. Warnings and informations by code over all runs: `information UNSUPPORTED_EXTENSION` 158 (EXT_mesh_features and EXT_structural_metadata, which it does not know), `information UNUSED_OBJECT` 360 (the corner normals' accessor and the property tables' buffer views); no warnings, no hints.
- Split vertices over engine vertices: vase analysis 37173 over 35528 (1.046); all 60 parts together 347858 over 300355 (1.158). I did not record the per-part maximum ratio.
- Corners whose own exact normal differs from their vertex's drawn normal: 8981 over the 60 parts (vase analysis: 1224 corners, largest angle 0.000 degrees to three decimals). Largest angle: **180.0000 degrees at `editor/samples/vine-column.graph.json#column` (analysis)**, information only, not an error (the drawn normal there is what the editor draws today; the exact one is kept bit for bit). Worth a look in Plan 03's table.
- Corner normals' bytes for the vase's analysis part: 2558160 (71060 triangles x 36), equal to the engine's `normal` array byte for byte. The vase's analysis scene is 4452056 bytes of buffer and 1948 bytes of JSON (without lines).
- "every fixture" took 46.6 s (one engine process, no coverage).
- Lines: on the vase, D-six-windows and cone-cut, `FaceEdges.lines( r, null )` equals Inspect.brep's layers number for number, and `FaceEdges.lines( r, 0.1 )` equals them after the micrometre rounding. Vase: 2881 trim, 1113 natural, 537 seam segments on the result's mesh, 354, 282, 82 on the view mesh. Every line vertex of the vase and D-six-windows view parts lies within 0.0487 and 0.0497 mm of the view mesh (0.102 and 0.100 mm allowed).
- `Parts.of` on the vase (including edges and seams) takes about 20 ms; the plan 05 timer will measure it properly.

## Deviations from Plan

None that needed a rule. Two readings are listed below; no Rule 1 to 3 fix was made, no stop condition was met.

## Readings taken (to overrule if wrong)

1. **"32 or more" keys (Task 4 acceptance).** The recorded baseline has 33 keys, 3 of them with `error` (components that need a resolver), so 30 evaluate. The test asserts 30 or more and prints 30; 32 cannot hold without a resolver, which the plan forbids ("no resolver"). The 3 error keys are left out, as the plan says ("every key without `error`").
2. **Test (g), "a part's list of names only in the binary".** The `EBA_cup` part has one look that covers all five face names, and a look names the faces it covers (the engine's own looks, as it sends them, PD-3). Searching the JSON for the part's list of names therefore finds that look's list. `sceneChecks.checkJson` leaves the meshes' `looks` out of that search (the numbers walk still covers everything). The names themselves (the property table) are in the binary only.
3. **NORMAL for a vertex with no engine normal and only zero-area triangles** is `NO_NORMAL` (0, 0, 1), where the editor leaves (0, 0, 0): the check against the editor's split expects NO_NORMAL there (PD-16).
4. **Group `start` and `count` in `ScenePart.groups` are in triangles**, not indices (the plan left the unit open).
5. **Test titles carry ` @slow`** for every test of 2 s or more, since 3 s can be crossed under load (the plan only asks for 3 s).
6. **Inspect.brep's rounding.** The lean comparison rounds `FaceEdges` positions with `Math.round( x * 1e3 ) / 1e3`, the rounding Inspect itself does.

## Known Stubs

None.

## Threat Flags

None beyond the plan's register: `Scenes.fromGlb`/`fromGltf` check the header, chunks, buffers, views and accessors before a typed array is made, and `Scenes.array` refuses an accessor without a buffer view (so no count read from a file allocates more than the bytes it names); Scenes copies objects with `structuredClone`, never `Object.assign` (T-02-01, T-02-02, T-02-23; their tests are Plan 02's). T-02-03 held: `cmp` on the recorded meshes exits 0. T-02-SC: the registry facts matched the owner's check before the install.

## Stop condition 5 (context)

Estimate: 98000 tokens (`estimate.tokens`). Context spent by this executor at the end of the plan, my own estimate (no counter is available to me): about 165000 tokens, below the 196000 line. No stop condition (1 to 5) was met; nothing was posted on #194 and no label was added.

## Next

Ready for 02-02. Nothing is pushed; the orchestrator updates STATE.md and ROADMAP.md.

## Self-Check: PASSED

- `src/scene/Gltf.ts`, `src/scene/Scene.ts`, `src/engine/Parts.ts`, `src/solid/FaceEdges.ts`, `test/support/editorSplit.cjs`, `test/support/sceneChecks.cjs`, `test/testScene.cjs`: present in the code worktree.
- Commits `0c21d29`, `0aabab7`, `294a0d7`, `f2310ad` are ancestors of HEAD (`f2310ad`).
