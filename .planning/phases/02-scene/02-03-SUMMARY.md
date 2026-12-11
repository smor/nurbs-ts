---
phase: 02-scene
plan: 03
subsystem: scene
tags: [gltf, scene, check-page, three.js, khronos-validator, pull-request]
requires: [02-02]
provides:
  - "scripts/check-page/scene-viewer.mjs: a glTF viewer of three.js's GLTFLoader and Raycaster that names the face under a ray (bundled by esbuild, 649763 bytes)"
  - "check-page options --scene-file (the vase as .glb, .gltf and .bin, and the viewer) and --scenes (one row per document output, five ticks, the Khronos validator's verdict)"
  - "test/testScenePage.cjs"
  - "PR 1 of 3 of #194: smor/nurbs-ts#295, branch claude/194-scene-format, base main"
affects: [02-04]
tech-stack:
  added: []
  patterns: ["a viewer that is only the file format's own loader, as the proof that nothing of nurbs-ts is needed to read the file", "the page's table measured on the committed tree against a before build at PHASE_BASE"]
key-files:
  created:
    - scripts/check-page/scene-viewer.mjs
    - test/testScenePage.cjs
  modified:
    - scripts/check-page/data.mjs
    - scripts/check-page/build.mjs
    - scripts/check-page/page.html
    - docs/check-pages.md
    - scripts/check-layers.mjs
    - src/scene/Scene.ts
    - src/scene/Gltf.ts
    - src/solid/FaceEdges.ts
    - docs/scene.md
    - test/testScene.cjs
    - test/testLayers.cjs
key-decisions:
  - "Scenes.merge refuses what it cannot carry (textures, images, samplers, cameras, skins, animations, a second glTF scene, a view's items, another scene version) rather than dropping it; the first scene is taken whole"
  - "Every TRIANGLES primitive has a material: the editor's plain look (#8fa7bf, roughness 0.45, metalness 0.15, from plainLook in editor/main.tsx) where no look names a face, per value where a look lacks one, clamped to [0,1]"
  - "The layer check reads the `from` form on the raw source, as main does; only the new import forms read the comment-blanked text"
  - "Two scenes that both lack a nurbs-ts version still merge (absent equals absent)"
requirements-completed: [SCN-02, SCN-06]
duration: not measured as one run: Tasks 1 and 2 by the previous executor, the review fixes and Task 3 (about 4 h of wall clock, most of it the coverage runs, the gate, the check page and the pre-push hook) by this one
completed: 2026-12-11
status: complete
commits: 11
plan_head_before: e48f2fd48cdb925ef38ae8c8279390fb530d5643
plan_head_after: e89c7a5eb943d7d4ea753e61f5a279cb2996eaba
actuals:
  tokens: 25000
  tasks: 3
  commits: 11
---

# Phase 2 Plan 03: PR 1 shipped, with the vase as a .glb and the per-document scene table Summary

PR 1 of #194 is open as smor/nurbs-ts#295: the scene as plain glTF 2.0, a check page with the vase's `.glb` drawn by three.js's own
loader (813 rays, 0 wrong) and a table of every fixture and sample with the Khronos validator's verdict, after a fresh review that
found three blocking problems, all fixed and re-reviewed to a pass.

## PR and page

- **Pull request:** https://github.com/smor/nurbs-ts/pull/295 (base `main`, head `claude/194-scene-format`, "Part of #194"). Not merged (the owner merges, in order 1, 2, 3).
- **Check page:** built with `npm run check-page` on the pushed commit e89c7a5 and **not published**: this session has no way to publish privately for the
  owner. It is at `/private/tmp/claude-502/s/546047625057/scratchpad/02-03b/index.html` (35 MB, because it embeds the vase's three files). The PR body carries the literal line
  `Check page: CHECK_PAGE_LINK` for the orchestrator to replace after publishing the page privately. It was never published publicly.
- The page's scene band has the viewer's script tag (a data URL), the three downloads (`.glb`, `.gltf`, `.bin`) and the scenes band; every row of the table has all five
  ticks (1020 `"ok":true`, 0 `"ok":false` in the page's data), compared against a before build at PHASE_BASE 8f7c34a.

## Commits

Plan 03's 11 commits, measured from `plan_head_before` (`git rev-list --count e48f2fd..HEAD`):

| Commit | What |
|---|---|
| ab293b3 | Task 1: the vase as a .glb on the check page, drawn by three.js's glTF loader (tracer) |
| 5e366e8 | Task 2: the per-document scene table, with the validator's verdict |
| 5cd6c88 | review B1: layer check reads imports on the raw source (a regex literal hid imports) |
| 3efd048 | review B3: negative or fractional byteOffset, byteLength, byteStride refused |
| 19ae7ea | review B2: every triangle group has a material (the editor's plain look by default) |
| a9061d1 | review N4: stringOffsetType read from the property table's property |
| 9e31b00 | review N5: the page's scene file says which outputs it leaves out |
| 062aa95 | review N6: Douglas and Peucker cited in full |
| 31f2883 | review N2: the (0, 0, 1) normal of a triangle of no area, in docs/scene.md |
| e9332be | review N3: Scenes.merge refuses what it cannot join, offsets `pick`, docs narrowed |
| e89c7a5 | coverage tests (below), carrying the Tested-Affected and Tested-Tree trailers |

Tip of `claude/194-scene-format` as pushed (`git rev-parse HEAD`, equal to `origin/claude/194-scene-format`): `e89c7a5eb943d7d4ea753e61f5a279cb2996eaba`.
Phase base `PHASE_BASE` (= `PR_BASE` = origin/main, unmoved): `8f7c34a9955a8782f56c1cc8916ec6a1ef46b2f5`.

## The reviewer's verdict

First round, **blocking findings (3)**: B1 the layer check was fooled by regex literals (`const r = /a\/*/;` opened a fake block comment that hid later imports; main's script
refused the tree, the new one exited 0), B2 faces with no look had no material and drew as a black metal in any glTF viewer, B3 a negative or fractional accessor `byteOffset`
was accepted and returned another view's bytes. Notes N2 to N6 (N1, `ViewScene.of` refusing malformed layers, stays and is a reading for the owner). All fixed in the commits
above (B1 5cd6c88, B2 19ae7ea, B3 3efd048, N2 31f2883, N3 e9332be, N4 a9061d1, N5 9e31b00, N6 062aa95). Second round: **pass**; the reviewer re-ran its B1 proof tree (now
refused) and rebuilt the vase (materials 0, 1, 2; the plain look has metallic 0.15 and roughness 0.45).

## Numbers

- **Gate** (`npm run gate:fast` on the clean committed tree, tree `d844cb25a5506f34712a4b3c9db3351c5e7f2fd5`, exit 0): "1358 passing (3m)" for the untagged tests and "86 passing (2m)" for
  the `@slow` tests of the touched specs, 0 pending; layers, lint (47 warnings, cap 50), "ratchets: no gate loosened relative to origin/main" and build pass.
  Trailers on e89c7a5: `Tested-Affected: pass, npm run gate:fast (1358 passing and 86 passing @slow of the touched specs, 0 pending) vs origin/main 8f7c34a`, `Tested-Tree: d844cb25a5506f34712a4b3c9db3351c5e7f2fd5`
  (equal to `git rev-parse HEAD^{tree}`). The "Before an amend" check printed that the branch was not pushed and tracks nothing.
- **Coverage** (c8, `--lines 95 --branches 89 --functions 91` on `src/scene/**`, Parts, FaceEdges and ViewScene, running testScene and testViewScene, 49 passing): 100% statements, **93.42% branches**,
  100% functions, 100% lines (Scene.ts 93.41%, FaceEdges 97.1%, ViewScene 91.33%, Parts and Gltf 100%). The first run, after the review fixes, passed lines and functions but had
  **82.65% of branches** (Scene.ts 76.64%), under 89: the refusals of the readers and the optional parts of a hand-made glTF had no test. Three tests were added in e89c7a5 (a hand-made glTF with
  16-bit indices, no normals or names, every component type, an unaligned and a strided accessor; every refusal of `read`, the `.glb` chunks, `Scenes.array`, `toGlb`; `Scenes.part`'s input checks and
  merging scenes with no part). No threshold was changed.
- **Bundle:** the scene viewer, bundled by esbuild, 649763 bytes (three.js 0.187 and its GLTFLoader; metafile checked for no src/ or dist/).
- **Rays:** "the viewer names the face under a ray": 813 rays onto every 7th triangle of the vase's view part (5688 triangles), 0 wrong.
- **Khronos validator** over every fixture, analysis and view parts, and the merged scenes of the documents: 0 errors; warnings and informations by code (from the fixture test): `{"information UNSUPPORTED_EXTENSION":158,"information UNUSED_OBJECT":360}`.
- **Tokens:** this executor (the review fixes and Task 3) about 150000 harness-counted tokens, plus about 222000 for the previous executor of Tasks 1 and 2: about 370000 against the plan's
  `estimate.tokens` of 80000. That passes twice the estimate (stop condition 5); the orchestrator directed that the work go on rather than stop for a question. The `actuals.tokens` of the frontmatter is
  on the estimate's own scale, chars/4 over the added lines of the plan's realized diff (`git diff e48f2fd..HEAD`, 100227 characters): 25000. The two numbers measure different things.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Review findings B1, B2, B3** (and notes N2 to N6): fixed in new commits as listed above, each with tests (see the verdict).

**2. [Rule 3 - Blocking] Branch coverage under the threshold**
- **Found during:** Task 3 Step 2
- **Issue:** the subset's branch coverage was 82.65% against the repository's 89, mostly refusals and optional-field defaults of the readers.
- **Fix:** tests, not a changed threshold (see Numbers).
- **Files modified:** test/testScene.cjs
- **Commit:** e89c7a5 (which then carries the Tested trailers; the tests are in the tree the gate ran on).

**3. [Plan text vs repository] `plainLook`** is in `editor/main.tsx`, not `editor/looks.ts` as the instruction said; its colour comes from the CSS variable `--solid` (#8fa7bf). `Scenes` copies the values and a test reads them from the editor's source.

**4. [Practical] The pre-push hook** runs `npm run check` (several minutes); a push with a 170 s timeout was killed before it reached origin, then rerun in the background without a timeout and it succeeded. Nothing was force-pushed.

## Readings for the owner (in the PR body)

PD-15 (face names in EXT_mesh_features and EXT_structural_metadata); reading 1 of issuecomment-7601860089 (one drawn normal per face and vertex, every corner's exact normal beside it); reading 3 (`ViewScene.of`);
N1 (`ViewScene.of` refuses a malformed layer where the plan said refuse nothing: in PR 3 a view with one NaN position would be refused whole); `Scenes.merge` refuses what it cannot carry; two scenes
without a nurbs-ts version still merge. The "Multiple instances of Three.js" console warning on the check page (r128 from cdnjs for the page's own scripts, 0.187 bundled for the viewer, never meeting) is
named in the PR and on the page.

## Known Stubs

None.

## Threat Flags

None. The PR adds a devDependency (`gltf-validator`, pinned, the owner's recorded package check) and no network surface; the viewer runs on a local file.

## Next

PR 2 starts now from origin/claude/194-scene-format (stacked; the owner merges in order 1, 2, 3).

## Self-Check: PASSED

- `/private/tmp/claude-502/s/546047625057/scratchpad/02-03b/index.html`: found.
- Commits ab293b3 to e89c7a5 are ancestors of HEAD and of `origin/claude/194-scene-format`.
- `gh pr view` prints PR 295 OPEN, base main.
