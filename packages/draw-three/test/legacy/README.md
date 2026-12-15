# The frozen copy of main's drawing (#195)

`geometry.ts`, `looks.ts` and `previews.ts` are main's `editor/` files at 5fd6d79, copied byte for byte; `main.ts` is the
3D view of `editor/main.tsx` at 5fd6d79 (its `Viewport`: the renderer, the environment, the camera, the grid, the solid,
the previews, the pick and the lit face), as it was, cut to what a picture needs; `fit.ts` is its fit, as it was, taking
the camera and the orbit controls as arguments. The drawing specs
(`../testDrawThree.cjs`) draw the same data through this copy and through the adapter and compare the pictures with the
owner's pixel rule (a). These files must not change, except to copy more of main's drawing as it was at 5fd6d79 (the
viewer's and the playground's, by 03-04).

One deliberate change since then (#468, 2026-12-15): main started the solid on a bare `BufferGeometry`, so three.js
compiled the plain material with flat shading and the engine's exact normals were never drawn. `main.ts` now starts the
solid on an empty geometry with a normal attribute, as `src/View.ts` does, so the pairs keep comparing the same drawing.
