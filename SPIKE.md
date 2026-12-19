# Spike: exact view (#614)

1. **What I want to see:** an edit that is instant. A slider moves and the part redraws at once, from its operands' exact formulas, with no mesh, even if some models are not covered.
2. **What I liked:** _(the owner's to write)_
3. **What I cheated on:**
   - the gates were skipped while it was built; since 2026-12-19 `gate:fast` passes, its tests aligned with the spike
     (a revolution's membership is checked to its bisection's 1.2e-7 mm, not 1e-9: a written waiver in `testPreviewTree`);
   - shared code changed in `packages/sketch` (`diagnosis`), and a static `Model.previewing` flag;
   - with no GPU (a software WebGL, as headless Chrome's), a picture by rays takes about a minute of the page's thread
     and the page freezes meanwhile: the two editor specs that need the rays wait up to 15 min (a written waiver in
     `testEditorGpuPreview` and `testEditorShading`), and the dev server's reload spec gives the ray canvas no WebGL;
     the fix is a fallback to the mesh on a software GPU;
   - main's shading menu (#256: Studio, Zebra, Curvature from the view mesh) is hidden while rays draw the part, as the
     spike asks for no view mesh;
   - the debug hook `window.__pickBoth` is still in;
   - looks are drawn by rays (materials, grain, bands and friezes, as `Looks.ts` places them), but lit by an analytic
     sky, not the exact view's room environment, and placed in the operands' box, not the built part's; an SVG motif
     (8 at most) is drawn by the browser into an atlas, and the exact view shows one at its next picture;
   - a shelf is drawn by rays as one tree: every output in the place `Shelf.layout` gives it from its preview tree's box
     (a box from the control points, so a column may be a little wider than the meshes' layout made it), its numbers
     read from a float texture once they pass the uniforms (the pottery: 73 revolutions, about 23,000 vec4), each ray
     tracing only the islands its path enters; the pottery's first picture comes 3.5 to 4.5 s after it is opened, of
     which about 3 s solve its 73 sketches on the page's thread (a later edit's trees take 16 ms); no volume is measured
     on the shelf.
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
