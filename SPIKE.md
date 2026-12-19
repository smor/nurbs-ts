# Spike: exact view (#614)

1. **What I want to see:** an edit that is instant. A slider moves and the part redraws at once, from its operands' exact formulas, with no mesh, even if some models are not covered.
2. **What I liked:** _(the owner's to write)_
3. **What I cheated on:**
   - no gates, and no test (`test/testEditorGpuPreview.cjs` is stale);
   - shared code changed in `packages/sketch` (`diagnosis`), and a static `Model.previewing` flag;
   - the debug hook `window.__pickBoth` is still in;
   - the material colour is not applied to the preview.
4. **What is still unclear:**
   - how to land it in safe pieces;
   - what still needs a mesh (STL export, the verdict);
   - an "Analysis mesh" the owner saw once and that was never reproduced;
   - two kernel issues (#612 and #613).
5. **How to run it:** `npm run build && npm run editor && open editor/dist/index.html`
6. **How it was measured:** `tools/exact-view/README.md`. It covers:
   - the tools: first compile, frame time to a fraction of a millisecond, alternating before and after, the preview's
     volume against the exact one;
   - the lessons learned while measuring.
