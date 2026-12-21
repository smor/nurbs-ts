# Phase 5: Looks by rays — Research

**Issue:** #650, slice 5. **Requirements:** XV-17, XV-18, XV-19. **Base:** `claude/650-instant-drag` at 1a67766b.
**Gathered:** 2026-12-21, from the harvest on #614 (tag `spike/vue-exacte-v1`), the code at 1a67766b and three.js r187's
shader sources (`node_modules/three/src/renderers/shaders`).

## What exists before this phase

- **The mesh view's looks** (`packages/draw-three/src/Looks.ts`, `dress`): a face's style is its last `material` look and
  every `band` and `motif` look over it in order. Each style is a `MeshPhysicalMaterial` (or the view's own
  `MeshStandardMaterial` for a face with no look) whose shader paints bands and friezes from the object position `vObj` in
  the geometry's box (`uBox`: the box's centre x, y and its bottom and top z), with a value-noise grain on the colour and
  the roughness. Seven motifs (band, meander, wave, zigzag, dots, rays, checker); 8 paint layers.
- **The mesh view's light** (`View.ts`): no light objects, only `scene.environment`, a PMREM of three's `RoomEnvironment`
  (sigma 0.04), ACES filmic tone mapping at the editor's exposure 1.05; the canvas is transparent over the page.
- **The mesh view's analysis shadings** (`ExactSurface.ts`, `analysisMaterial`): zebra (the reflected view ray's angle
  round the view's vertical axis, 12 stripes) and the mean curvature (blue concave, white flat, red convex, 0.1 /mm at
  full colour), both from the exact NURBS normal at the triangle's interpolated (u, v), toneMapped false.
- **The ray view** (`RayView.ts`): a `RawShaderMaterial` per plan; the part lit from the eye (35 % ambient), one colour
  for every face, the hovered face mixed towards blue; five rays on edges; data pictures (depth, normal, leaf) and the
  pick from the same program; the volume from a program of its own. `RAY_OWN_VECTORS` = 24.
- **The Rays adapter** offers `studio` only (`RAYS_CAPABILITIES`); the editor's shading menu falls back to Studio under
  Rays.
- **The spike** (`Looks.ts`, `RayPreview.ts`, `SvgMotifs.ts` at the tag): the looks' GLSL shared by both views
  (`LOOK_FUNCTIONS`), the organic motifs (vine, flower, feather, spiral) drawn from distances to simple shapes, SVG motifs
  in a global atlas of 8 cells (a ninth covers nothing, silently), the looks per *leaf* in a texture, lit by an analytic
  sky with GGX and Karis's split-sum fit: its colours differ from the mesh view's (the harvest's shortcut). No test of
  the looks' colours against the mesh view; one of each leaf's look (`testPreviewTree` 550).

## three.js r187 and a ray-traced pixel

- `meshphysical.glsl.js`'s fragment is a sequence of chunks; its lighting reads `vViewPosition` (a varying: the
  fragment's view-space position, negated), `normal` and `nonPerturbedNormal` (set in `normal_fragment_begin`),
  `diffuseColor`, `roughnessFactor` and `metalnessFactor`. Everything else (`PhysicalMaterial`, the IBL through
  `textureCubeUV` of the PMREM, the multiple-scattering compensation through the `dfgLUT` texture the renderer sets on any
  material that declares it, the clear coat, tone mapping, the output colour space) follows from those.
- So a `MeshPhysicalMaterial` drawn on one triangle over the canvas, with `onBeforeCompile` turning the varying
  `vViewPosition` into a global set from the ray's hit, `normal` into the hit's exact normal (view space), and
  `diffuseColor`, `roughnessFactor`, `metalnessFactor` and `material.clearcoat` into the hit's style, lights a ray hit as
  the mesh view lights a fragment, with three's own code. `ExactSurface.exactLit` already changes three's shaders this way.
- One catch: `lights_physical_fragment` adds a *geometry roughness* from `dFdx` / `dFdy` of the normal across the 2 x 2
  pixel quad. Called per ray in non-uniform control flow (the edge rays), derivatives are undefined; and across a face
  boundary the ray picture's quad mixes two faces, where the mesh view's never does (each triangle is rasterised with its
  own helper lanes). The pixel's centre ray computes it in uniform flow, zero where the quad's leaf or face differs, and
  the edge rays reuse it.
- Clear coat: three compiles `USE_CLEARCOAT` only for a material whose `clearcoat` is above 0. The ray material keeps it
  compiled (`clearcoat` 1) and sets `material.clearcoat` per hit; at 0 the clear coat's terms are multiplied by 0, so a
  face without glaze is lit exactly as the standard material lights it (a physical material at ior 1.5 and specular
  intensity 1 has the standard's F0 of 0.04 and F90 of 1).
- `MAX_FRAGMENT_UNIFORM_VECTORS` counts the active uniforms: three's physical material adds about 20 vectors (its
  material and envmap uniforms, the view matrix, the camera's position); `RAY_OWN_VECTORS` is measured from the linked
  program (`gl.getActiveUniform`) in a test, not guessed.

## Curvature by rays

The plan's GLSL gives the hit's normal (`gN`), not its curvature. Writing the second derivatives of eight closed forms
(revolutions from a profile's curvature, tubes from the canal surface's) twice, in TypeScript and GLSL, is a phase of its
own. The mean curvature can instead be read from exact normals at exact surface points: from the hit p with outward
normal n and tangents t1, t2, probe rays cast down -n from p + h t_i + h n and p - h t_i + h n meet the same face at p_i±
with exact normals n_i±. With dp_i = p_i+ - p_i- and dn_i = n_i+ - n_i-, the shape operator S (dn = -S dp, the
Weingarten equation; do Carmo, "Differential Geometry of Curves and Surfaces", 1976, section 3-2) in the tangent basis
solves a 2 x 2 system, and the mean curvature is half its trace. Central differences err by O(h² κ³): at h = 0.02 mm a
2 mm radius tube's curvature is off by about 1e-4 of itself. In float32, a point 200 mm from the origin has a spacing of
1.5e-5 mm, about 1/2,700 of 2h; a relative floor (h at least 2e-5 of |p|) keeps large parts to the same share.

## SVG motifs

Drawn by the browser as an image (no script runs) into a canvas cell, read as alpha in the shader. The spike's global atlas
of 8 cells is a shortcut twice: a cap, and a texture shared across renderers. An atlas per renderer, grown by rows, its
cell side halved past the device's `MAX_TEXTURE_SIZE`, removes both. The cell of an SVG is known before it is drawn (the
shader reads an empty cell until then), and the view draws again once it is.

## Open bugs this phase meets

- #646 (a switch wears the looks of both its sides): the spike's vase offered its two dresses through a switch; this
  phase keeps the art nouveau dress only.
- #633 (closest point NaN near a pole): the curvature test reads the kernel's exact curvature by closest point; its sample
  pixels stay off poles, and the test says so if one is met.
