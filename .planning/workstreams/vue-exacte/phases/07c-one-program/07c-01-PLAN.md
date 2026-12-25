---
phase: 07c-one-program
plan: 01
type: execute
wave: 1
depends_on: []
files_modified:
  - src/model/RayPlans.ts
  - packages/draw-three/src/RayView.ts
  - packages/draw-three/src/RayWorker.ts
  - packages/draw-three/src/RayViewWorker.ts
  - packages/draw-three/src/RayViewPair.ts
  - packages/draw-three/src/RaysAdapter.ts
  - packages/draw-three/src/index.ts
  - packages/draw-three/test/rays.ts
  - packages/draw-three/test/raysAdapter.ts
  - editor/main.tsx
  - test/testRayPlans.cjs
  - test/testRayDraw.cjs
  - test/testRayShelfDraw.cjs
  - test/testRaysAdapter.cjs
  - docs/architecture.md
autonomous: true
requirements: [XV-37, XV-38]

estimate:
  tasks: 5
  days: 2 (stop and report past 4)
  pull_requests: 1 (branch claude/650-one-program, base main, after #711)
  confidence: medium (the two workers' hand-over and the GPU process's single compile thread are the unknowns)

must_haves:
  truths:
    - 'The generic program''s depth, normal, leaf and shaded pictures equal the part''s own program''s byte for byte on SwiftShader: a box, cylinder, cone, prism, extrusion, polyhedron, revolution and tube, Booleans of several (TV support, six windows, 507 flywheel), a dressed part (looks with glaze, grain and layers) and the shelf of three (testRayDraw, testRayShelfDraw), on the page path and with RAYS_WORKER=1'
    - 'The volume by the generic program equals the own program''s (testRayDraw)'
    - 'A view made with the generic program draws a new part''s first picture with no shader handed to WebGL between the plan and the picture, then swaps the part''s own program in with the same bytes, and is kept on it (testRayDraw, both paths)'
    - 'The postfix of every sample''s expression evaluates as Canonical.evaluate on random leaf bits, and a plan nested past the depth has no code (testRayPlans)'
    - 'With two workers, the part''s own program is compiled and first drawn in the back worker only; the front draws every value meanwhile; then the page shows the back''s canvas, with the same bytes, and the next values are drawn there (testRaysAdapter)'
    - 'A lost context in either worker shows the mesh, and once restored both draw again (testRaysAdapter)'
    - 'No compile between opening a menu output and its first picture by rays, cold and warm, on a recent laptop GPU (compile.cjs and a link count, by hand)'
    - 'No drag is slower: paced per-value traces, three pairs alternated at a load under 2, the vine 1.5-2.1 and 1.5-2.5 and a few parts; and the fresh-cache drag wait of 7b gone (by hand)'
---

# Plan 07c-01: one generic program, and a second worker for first draws

## Tasks

1. **The generic program** (`RayPlans`): `code` per plan (header, leaves' kinds, offsets and islands, the postfix,
   the islands' tables; a part one island holding every ray), `GENERIC` (the reference program of every kind, read from
   the texture), `genericData` (code, rows, values in one texture). testRayPlans: the postfix evaluates as
   `Canonical.evaluate` on every sample's form and random bits; the tables decode to the plan's kinds, offsets and
   islands; a form nested past the depth gives no code. Commit.
2. **The generic-first view** (`RayView`): `options.generic` compiled at creation in the background (one-pixel target
   and the hidden canvas), with every look feature; a new key with `code` drawn by it at once (its data texture); then
   the part's own program (`fast ?? glsl`) compiled after the rest and swapped in (`kept`). The generic volume program
   while the own one is not in. A role for the pair (`RayView.role`: `whole`, `front`, `back`). Worker messages carry
   `code` and the role. Specs in testRayDraw (both paths): generic against own byte for byte per kind, on the Booleans,
   a dressed part and (testRayShelfDraw) the shelf; the volumes equal; no shader between plan and first picture; the swap
   keeps the bytes. Commit.
3. **Two workers** (`RayViewPair.ts`, `RaysAdapter`, `editor/main.tsx`): the pair's hand-over (D-05), its canvases'
   classes and display, its loss and restore, its fallback to one worker. Specs in testRaysAdapter. Commit.
4. **Measures** (by hand, on a recent laptop GPU): `compile.cjs`-style first-picture timing and link counts, cold and
   warm; paced traces before (7b head d00f23d7) and after, alternated; the fresh-cache drag; `auto.cjs` once per version,
   three on the final.
5. **Docs**: architecture's ray sections, the summary with the counts, traces and known limits. Commit.
