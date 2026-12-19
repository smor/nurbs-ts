# Spike: exact view (#614)

1. **What I want to see:** an edit that is instant. A slider moves and the part redraws at once, from its operands' exact formulas, with no mesh, even if some models are not covered.
2. **What I liked:** _(the owner's to write)_
3. **What I cheated on:**
   - the gates were skipped while it was built; since 2026-12-19 `gate:fast` passes, its tests aligned with the spike
     (a revolution's membership is checked to its bisection's 1.2e-7 mm, not 1e-9: a written waiver in `testPreviewTree`);
   - shared code changed in `packages/sketch` (`diagnosis`), and a static `Model.previewing` flag;
   - the debug hook `window.__pickBoth` is still in;
   - looks are drawn by rays (materials, grain, bands and friezes, as `Looks.ts` places them), but lit by an analytic
     sky, not the exact view's room environment, and placed in the operands' box, not the built part's; an SVG motif
     (8 at most) is drawn by the browser into an atlas, and the exact view shows one at its next picture; a shelf of
     several outputs is not drawn by rays (the pottery shows its meshes, 74 s to build).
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
