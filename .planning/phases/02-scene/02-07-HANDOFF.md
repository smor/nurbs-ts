# 02-07 handoff (2026-12-11, 17:50 CET): paused for the owner's 18:00 stop

Code: `/Users/mor/dev/nurbs-ts/.claude/worktrees/194-scene-apps`, branch `claude/194-scene-apps`. Nothing pushed. Plan ledger: started at 15eea0e.

## Done (committed)

- **Task 1** `7a35e3d`: the editor draws result, refine and part replies from `Scenes.parts( reply.scene )[0]` through `editor/geometry.ts` `geometryOf` (no split or normal averaging on the page; `toGeometry` gone); `screens.mjs --strip-flat`. `test/testEditorScene.cjs`: 7 passing (vase, 507/D, cone-cut, a pottery vessel with material and bands, a union under two materials: position, normal and per-vertex face byte-equal to `editorSplit`, the same triangles and box, the same index and groups after `dress`). testEditorMeshes 4, testEngineEditor 2, testScreens 15 passing.
  - Pictures, pairs against 8f7c34a with `--strip-flat`: vase **0** pixels, "507: six windows" **0** pixels.
- **Task 2** `0c8156a`: `src/scene/Shelf.ts` (`layout`, `GAP`, `arrange`: each part node's `translation`, boxes from POSITION min/max, every other glTF field kept, buffers shared), exported as `Shelf`; `editor/shelf.ts` re-exports it; the editor's shelf merges the drawn parts' scenes and places pieces at their nodes' translations. `test/testSceneShelf.cjs`: 3 passing (pottery shelf request: every part's bounds equal three's box of `geometryOf`; moves equal main's layout re-typed from 8f7c34a). testCeramics 16 passing, unchanged.
  - Pictures with `--strip-flat`: "Crank and connecting rod" **0** pixels. The pottery shelf pair was started and **stopped** at 17:43 for the pause: not shot.

## In progress (uncommitted, does not pass yet)

- `test/support/engineHash.cjs` (modified, not committed): `digest` now hashes the reply's scene part (POSITION, NORMAL, per-vertex face, index, corner normals, names) and the old recipe is kept as `flatDigest`. Committing it alone would break every spec that compares digests with `test/fixtures/engine-meshes.json` (still the flat recipe). It belongs to the amendment commit.
- Re-derivation of `engine-meshes.json` (scratch `/private/tmp/claude-502/s/546047625057/scratchpad/02-07/rederive.cjs`): at 0c8156a, for each key, the flat digest of each reply is checked against the recorded one before the scene digest is taken. It finished at 17:43: "30 keys: every flat digest is the recorded one" (the 3 other keys record an error). Output: `.../02-07/engine-meshes.scene.json` (the recorded file with `analysis` and `view` replaced by scene digests), log `.../02-07/rederive.log`.

## Next

1. Pottery shelf pair with `--strip-flat` (3 to 6 min a shot).
2. Amendment: the engine stops sending `pos`, `idx`, `face`, `names`, `normal` in result/refine/part replies (the owner's text, issuecomment-7618867097, names those five; `looks` stays). Bump `ENGINE_PROTOCOL` to 2 (Protocol.ts: a removed field changes it; testEngineScene and testEngineValues check 1). Readers to switch to the scene: `engineHash.cjs` (as above) plus `engine-meshes.json` from the re-derivation; testEngine, testEngineViews, testEngineScene, testEngineNode, testEditorWorkerValues, testSceneSpeed, `scripts/check-page/speed.mjs` (lines 107, 179, 305), `scripts/check-page/data.mjs` (`piece`, `sceneRows`: take the flat reference from the build's own `Meshes` and check its `Parts.of` digest against the engine's scene), `examples/engine.mjs`. Remove `--strip-flat`. docs/engine.md says the fields are gone and why.
3. Task 3 (the viewer on `ViewScene`, Inspect on `FaceEdges.lines`).
4. The speed table, 12 samples, one per process (pottery with `NODE_OPTIONS=--max-old-space-size=8192`); stop if pottery's added time is over 5%.
5. All the pairs again on the final commit; SUMMARY.

## Numbers so far

No speed run yet in PR 3, so there is no pottery "added %" yet (PR 2 measured 11.83%). Before tree: `/private/tmp/claude-502/s/546047625057/scratchpad/02-07/before` (detached worktree at 8f7c34a, built, apps built), kept for the pictures and the timing; remove it with `git worktree remove` when done.
