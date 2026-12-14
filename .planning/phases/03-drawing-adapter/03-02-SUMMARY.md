# 03-02 summary: gates only (#195)

- BASE: origin/main 5fd6d79. Branch `claude/project-thread-krelqh` (the cloud session's branch name; the plan named
  `claude/195-gates`).
- 03-01 shipped as PR #399 (merged b626761). Its Task 3, the "before" speed rows, was dropped: since #371 (the owner's
  decision of 2026-12-14) speed is proven every night, and a pull request makes no speed claim.

## What changed

- `scripts/three-imports.json`: `allowed` = `scripts/check-page/scene-viewer.mjs`, `test/support/editorSplit.cjs`;
  `notYetMoved` = the four editor files (03-03), `viewer/main.ts` and `playground/main.ts` (03-04).
- `scripts/check-layers.mjs`: the third walk over editor/, viewer/, playground/, scripts/, test/ and packages/*/test
  (.ts .tsx .mts .cts .js .jsx .mjs .cjs); stale or missing list entries refused; second success line.
- `scripts/check-ratchets.mjs`: `notYetMoved` may only shrink; a new `allowed` entry needs docs/packages.md to name it
  in backticks; the list removed is refused.
- `scripts/gate-fast.mjs`: `// gate:fast draws: <prefixes>` lines pull a spec's @slow tests.
- `test/support/chrome.cjs`, `test/testChrome.cjs`: the drawing specs' Chrome, failing plainly when missing.
- docs/packages.md (the rule, its two lists, the known limits, the recorded change), test/README.md.

## Deviations from the plan

- testChrome's WebGL test takes about 0.2 s, so it is not tagged @slow (the repository tags 3 s or more) and the spec
  has no draws line; it runs whenever every spec runs, and every night.
- A packages/draw-three folder needs its row in the layer table, which comes with the adapter (03-03): the case shows
  three.js passes there and the only error is the missing row.
- The fresh review added: .jsx files read; the limits of a specifier-based check written down (the check page's parts
  band loads three.js r128 by a script tag, testCheckPage.cjs serves it from an esbuild string, examples/ has verb's
  old demos).

## Tests

- test/testLayers.cjs: 26 → 39 cases. test/testGates.cjs: +10 (5 ratchet, 5 draws). test/testChrome.cjs: 2.
- Review: blocking findings (2), fixed in d5a049c; re-review of the flagged points: pass.
