# 02-07 handoff (2026-12-11, evening): stopped on the pottery sample's speed, 9.33% added (limit 5%)

Code: `/Users/mor/dev/nurbs-ts/.claude/worktrees/194-scene-apps`, branch `claude/194-scene-apps`, at `f4a90ed`, clean
tree. Nothing pushed. Plan ledger: started at 15eea0e (5 commits since).

## Stop

The amendment's stop condition was met: pottery's speed, measured on its own at `f4a90ed` against the phase base 8f7c34a,
comes out over 5%:

- `NODE_OPTIONS=--max-old-space-size=8192 node scripts/check-page/speed.mjs --before <8f7c34a worktree> --only "Pottery of ancient Italy, by period and form" --edit nodes.EBA_cup.in.outer --out speed-pottery.json`
- 9 runs, each build in its own process. Before: median 17 992 ms (p25 17 612, p75 18 547). After: median 19 812 ms
  (p25 19 578, p75 21 041). Median of the paired differences: 1 679 ms (p25 1 580, p75 2 356). **Added: 9.33%, over
  5%.** The scene's own share (`Parts.lines` and `Parts.of`): 3.58% (p25 3.43%, p75 3.79%). Every buffer transferred
  once, before and after.
- Bytes handed over until the redraw: 430.5 MB before (all flat arrays), 197.8 MB after (all scene); 7 422 680
  triangles on both sides. So removing the flat fields more than halved the bytes, and the edit still costs 9.33% more.
  PR 2 measured 11.83% with the flat fields still sent.
- The other 11 samples were not timed, and the final picture pairs (editor 12, viewer 20) were not shot.

## Done (committed in the code worktree)

- **Task 1** `7a35e3d`: the editor draws from `Scenes.parts( reply.scene )[0]` (`editor/geometry.ts` `geometryOf`).
  Pairs against 8f7c34a: vase 0 pixels, "507: six windows" 0.
- **Task 2** `0c8156a`: `src/scene/Shelf.ts` (`Shelf.arrange` writes each part node's translation); the editor's shelf
  uses it. Pairs: "Crank and connecting rod" 0 pixels; **pottery shelf 0 pixels** (shot after the resume, at `0c8156a`
  with `--strip-flat`).
- **Amendment** `a45f5cb`: the result, refine and part replies no longer carry `pos`, `idx`, `face`, `names` and
  `normal` (`looks` stays); `ENGINE_PROTOCOL` 2; `MeshArrays` gone; every reader reads the scene (check page data,
  speed table, `examples/engine.mjs`, the specs); `--strip-flat` removed; docs/engine.md says it, and why.
  `test/fixtures/engine-meshes.json` re-derived: the hashed bytes changed because the replies no longer carry the flat
  arrays. It was re-derived at `0c8156a`; each of the 30 keys was first checked against its recorded flat digest; 60
  digest lines changed.
- `40aceda`: testScene's digests go through the scene the engine makes (`engineHash.meshDigest`). I missed this spec
  in `a45f5cb`, so `a45f5cb` alone has 6 failing testScene tests.
- **Task 3** `f4a90ed`: the viewer's worker posts `ViewScene.of( view )` (scene buffer transferred), main reads
  `ViewScene.read`, `Inspect.brep` draws its edges with `FaceEdges.lines`. Scratch digests of the 20 examples, 8f7c34a
  against `f4a90ed`: 20 of 20 equal (a layer with an empty index list draws nothing and digests as "nothing" on both
  sides). `test/testViewerScene.cjs` 2 passing. The viewer's picture pairs were not shot.

## Checks run (one spec at a time, after `npm run build`)

testEngine 32, testEngineScene 8, testEngineViews 14, testEngineNode 6, testEngineValues 12, testEditorWorkerValues 6,
testEngineEditor 2, testSceneSpeed 9, testScenePage 14, testCheckPage 14, testScreens 15, testEditorScene 7,
testSceneShelf 3, testScene 49, testViewerScene 2, testViewScene 11, testInspect 9: all passing. `npm run typecheck`,
`layers`, `lint` (0 errors, 46 warnings, cap 50) and `ratchets` (tolerance literals 455, silent catches 11, none risen)
pass. Not run: npm test, gate:fast, gate:full.

## Next (after the owner decides on the 9.33%)

1. The other 11 samples of the speed table, one per process run.
2. All picture pairs on the final commit (editor 12, viewer 20).
3. The SUMMARY, replacing this handoff.

The before tree `/private/tmp/claude-502/s/546047625057/scratchpad/02-07/before` (detached worktree at 8f7c34a, built,
apps built) is kept for that; remove it with `git worktree remove` when done. The pottery run's record:
`/private/tmp/claude-502/s/546047625057/scratchpad/02-07/speed-pottery.json`.
