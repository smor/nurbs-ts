# The scene

The scene is what is shown, described once, as **glTF 2.0** itself. The owner decided this on 2026-12-10 (issue #194,
issuecomment-7600426552): there is no scene format of our own, only glTF 2.0 with the extensions and `extras` that glTF
provides for the rest. Any glTF viewer opens what the library writes, and the Khronos glTF Validator checks every scene
the tests make. The code is `src/scene` (types in `Gltf.ts`, the writers and readers in `Scene.ts`) and
`src/view/ViewScene.ts`; their TSDoc is the reference for each function and each field, and this note says how the pieces
fit. A reader of this note and of the [glTF 2.0 specification](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html)
alone can write a scene that `Scenes.parts` reads.

## Who writes it, who reads it

* **Writers.** The engine writes a scene for a document's outputs (`Parts.of`, which calls `Scenes.part`): every mesh
  reply of the engine carries a one-part scene in its `scene` field (`result`, `refine` and each shelf `part`, see
  [engine.md](engine.md)), and nothing else for its mesh, in a buffer of its own that is handed over with the reply; the
  check page's per-document table and downloads take their scenes from those replies. `ViewScene.of` writes an Inspect
  view as a scene, in the same layer rules: the viewer's worker writes its examples that way.
* **Readers.**
  * **The editor** draws every mesh from the engine's scenes: a single output's `result` and `refine`, and each `part` of a
    shelf, read with `Scenes.parts( reply.scene )` (`editor/main.tsx`), and drawn by the drawing adapter
    (`packages/draw-three/src/Parts.ts`, #195). It draws the scene's vertices, split per face, and
    their NORMAL as they are, with no split or normal averaging of its own. A shelf's parts are laid out by `Shelf.arrange`
    (below) on the scene of the parts drawn (`Scenes.merge` of the part replies).
  * **The viewer** draws from glTF scenes too, but its own worker writes them: `ViewScene.of` in `viewer/worker.ts` (its one
    buffer handed over), `ViewScene.read` in the page. Its examples are code (Inspect views of curves, surfaces and solids),
    not documents, so the engine, which evaluates documents, has nothing to emit for them. This is reading 2 of the owner's
    comment of 2026-12-10 on #194 (issuecomment-7601860089), which the owner can overrule; the viewer moves to the engine
    with the drawing adapter (#195). Every document's scene comes from the engine.
  * **A reader of the exact normals.** The corner normals (`cornerNormals`, below) give every triangle corner's exact
    normal, bit for bit, through `Scenes.parts`. The editor does not draw them: it draws NORMAL, as it always has.
  * The check page's stand-alone glTF viewer (three.js's own glTF loader, no nurbs-ts code), any glTF viewer, and phase 3's
    adapter (#195).
* **Where it sits.** The scene layer is below the engine, the view and the apps (see [packages.md](packages.md)). It
  imports no package, no framework and no library file but `core/Fdlibm`; `npm run layers` checks this on every commit. A
  three.js adapter, when it comes in phase 3, lives in an app or in a package of its own, never in `src/scene`.

## What a scene holds

In memory a scene is `{ gltf, buffers }`: the glTF JSON, and its binary buffers as `ArrayBuffer`s with no `uri`. A worker
hands the buffers to a page without copying them (`Scenes.transfer` lists each once). Every position in the file is
the engine's number, in millimetres.

* **The model frame.** Node 0 is the root of every scene. Its `matrix` (`MODEL_FRAME`) maps the engine's millimetres to
  glTF's metres and the engine's z-up to glTF's y-up, so that any glTF viewer shows a part upright and at its size. Its
  extras say `{ "nurbs-ts": { "frame": true } }`.
* **A part** is a node under the model frame, named for the output, with `extras["nurbs-ts"].part = true`, and one mesh.
  The mesh has one TRIANGLES primitive per material, in the order the first triangle of each comes, then one LINES primitive
  for the edges and one for the seams, each with `extras["nurbs-ts"].role` (`"faces"`, `"edges"`, `"seams"`).
* **Vertices are split per face**, as the editor splits them, so that each face keeps its own normals. POSITION, NORMAL and
  `_FEATURE_ID_0` are shared by a part's triangle primitives; the indices are UNSIGNED_INT. NORMAL is what the editor draws:
  the engine's exact normal at the corner that made the vertex, or the average that three.js's `computeVertexNormals`
  gives where there is none. The array is the same for every reader.
* **Looks** are materials: a look of kind `material` becomes a glTF material (`baseColorFactor` from the look's colour
  through the sRGB transfer function, `metallicFactor`, `roughnessFactor`; `KHR_materials_clearcoat` only for a look with a
  clearcoat). A look names the faces it covers. Every TRIANGLES primitive has a material and every material has all three
  factors, because glTF's own defaults (metallic 1, roughness 1) would draw a face as a black metal: the faces no
  material look names wear the editor's plain look (`#8fa7bf`, roughness 0.45, metalness 0.15, the material with
  `role: "plain"`), a value a look lacks (or that is no colour, or no number) is the plain look's, and a metalness or roughness
  outside [0, 1] is clamped. Band and motif looks stay in the mesh's extras
  (`extras["nurbs-ts"].looks`, as the engine sends them), because glTF has no counterpart.
* **Face names** use `EXT_mesh_features` (a feature ID per vertex, the attribute `_FEATURE_ID_0`, the property table that
  names the faces) and `EXT_structural_metadata` (a schema with the class `face` and its STRING property `name`, and a
  property table per part). Why these two, not extras: the names are stored once each in the binary, as UTF-8 and the
  offsets of each, instead of once per triangle in the JSON; any viewer that supports the extensions can pick a face by name;
  and the arrays stay typed. The Khronos validator does not know these two extensions, so it cannot check them: it reports an
  information, `UNSUPPORTED_EXTENSION`. `test/testScene.cjs` checks their rules instead. Two faces that share one name
  are one entry of the table, and a part's feature IDs index only its own table.
* **Edges and seams** are the exact boundaries of the faces, sampled to the view mesh's chordal tolerance: trims and
  natural edges are one LINES primitive, seams another, each with its own material (`#111827` and `#0891b2`). Each
  segment of a face's loop in (u, v) is sampled first at the surface's knots it crosses, then by halving each piece
  until its points tested lie within a quarter of the tolerance of its chord, and the lines are thinned (Douglas and Peucker) to the
  other three quarters, so that the boundary lies within the tolerance of the lines (#303; the limit "Edges tested at points" below). Inspect
  draws the same samples unthinned, refined to the view tolerance (0.1 mm). Where a
  side of a face's domain collapses to a point (a cone's apex, a sphere's pole), a natural edge or a seam that runs into
  that point is drawn all the way to it (#302); the collapsed side itself is no line.

### Our extras, under the key `nurbs-ts`

Our own data sits inside any `extras` under the single key `"nurbs-ts"`, so that it never collides with another tool's.

| Where | Key | Holds |
|---|---|---|
| `asset.extras` | `version` | the version of the scene's conventions (`SCENE_VERSION`, 1) |
| model frame node | `frame` | `true` |
| a part's node | `part` | `true` |
| a part's mesh | `looks` | the looks, as the engine sends them |
| a part's mesh | `cornerNormals` | every triangle corner's exact normal, as the corners where it is not, bit for bit, the NORMAL of the corner's vertex: `corners`, the index of an accessor of their corner numbers (UNSIGNED_INT, increasing; corner `3t + k` is corner `k` of triangle `t` in the order of the part's index), and `normals`, the index of an accessor of their normals (VEC3 float32, (0, 0, 0) where the engine found none). `{}` when every corner's normal is its vertex's. Every other corner's exact normal is its vertex's NORMAL |
| a part's mesh | `cornerUV` | with the exact data (#254): the corners whose (u, v) is not, bit for bit, their vertex's `_NURBS_UV` (a vertex on a closed surface's seam, shared by both sides), as `cornerNormals` does: `corners` and `uvs` (VEC2 float32) |
| a part's mesh | `brepFaces` | with the exact data (#254): the index of an accessor of each triangle's face of the part's B-rep (UNSIGNED_INT, one per triangle in the order of the part's index), whose surface its corners' (u, v) are on and whose trim holds the triangle (a face that a seam cut into regions is a B-rep face per region, and each triangle names its region's). A face name does not tell it: two faces can share one (#122). Read with or without `_NURBS_UV` |
| a part's BrepArray | `faceNames`, `edgeTolerance` | with the exact data (#254): each B-rep face's name (as the mesh's face names), and the index of an accessor of each edge's own tolerance (DOUBLE) |
| a primitive | `role` | `"faces"`, `"edges"` or `"seams"` |
| a line material | `role` | `"edges"` or `"seams"` |
| a look's material | `look` | the look's id |
| the plain material | `role` | `"plain"` (the faces no look names) |

A view (`ViewScene`) adds, in the glTF scene's `extras["nurbs-ts"]`, the view's `title`, `kind`, `facts` and `items`
(`{ label, type, facts, overlay }`, `overlay` the indices of the overlay layers' nodes); in a layer's node, `layer` (`kind`,
`color`, `visible`, `dashed`, `itemColors`); and in a layer's primitive, `fields` (`name`, `unit`, `symmetric`), `noData`
and `pick` (the index of the accessor of the item index of each segment or triangle).

### A one-triangle part

This is what `Scenes.part` writes for one triangle, one face named `top`, with no looks, edges or seams (the binary
buffer has 128 bytes; the corners' normals are all their vertices' NORMAL, so `cornerNormals` lists no corner):

```json
{
  "asset": { "version": "2.0", "generator": "nurbs-ts", "extras": { "nurbs-ts": { "version": 1 } } },
  "extensionsUsed": ["EXT_mesh_features", "EXT_structural_metadata"],
  "scene": 0,
  "scenes": [{ "nodes": [0] }],
  "nodes": [
    { "name": "model frame", "matrix": [0.001, 0, 0, 0, 0, 0, -0.001, 0, 0, 0.001, 0, 0, 0, 0, 0, 1],
      "children": [1], "extras": { "nurbs-ts": { "frame": true } } },
    { "name": "tri", "mesh": 0, "extras": { "nurbs-ts": { "part": true } } }
  ],
  "meshes": [{
    "name": "tri",
    "primitives": [{
      "attributes": { "POSITION": 0, "NORMAL": 1, "_FEATURE_ID_0": 2 }, "indices": 3, "mode": 4,
      "extensions": { "EXT_mesh_features": { "featureIds": [
        { "featureCount": 1, "attribute": 0, "propertyTable": 0, "label": "face" }] } },
      "extras": { "nurbs-ts": { "role": "faces" } },
      "material": 0
    }],
    "extras": { "nurbs-ts": { "looks": [], "cornerNormals": {} } }
  }],
  "materials": [{
    "name": "plain",
    "pbrMetallicRoughness": { "baseColorFactor": [0.27467731206038465, 0.386429433787049, 0.5209955732043543, 1],
      "metallicFactor": 0.15, "roughnessFactor": 0.45 },
    "extras": { "nurbs-ts": { "role": "plain" } }
  }],
  "accessors": [
    { "bufferView": 0, "componentType": 5126, "count": 3, "type": "VEC3", "min": [0, 0, 0], "max": [10, 10, 0] },
    { "bufferView": 1, "componentType": 5126, "count": 3, "type": "VEC3" },
    { "bufferView": 2, "componentType": 5126, "count": 3, "type": "SCALAR" },
    { "bufferView": 3, "byteOffset": 0, "componentType": 5125, "count": 3, "type": "SCALAR" }
  ],
  "bufferViews": [
    { "buffer": 0, "byteOffset": 0, "byteLength": 36, "target": 34962 },
    { "buffer": 0, "byteOffset": 40, "byteLength": 36, "target": 34962 },
    { "buffer": 0, "byteOffset": 80, "byteLength": 12, "target": 34962 },
    { "buffer": 0, "byteOffset": 96, "byteLength": 12, "target": 34963 },
    { "buffer": 0, "byteOffset": 112, "byteLength": 3 },
    { "buffer": 0, "byteOffset": 120, "byteLength": 8 }
  ],
  "buffers": [{ "byteLength": 128 }],
  "extensions": { "EXT_structural_metadata": {
    "schema": { "id": "nurbs_ts_scene", "classes": { "face": { "name": "Face", "properties": { "name": { "type": "STRING" } } } } },
    "propertyTables": [{ "name": "tri", "class": "face", "count": 1, "properties": { "name": { "values": 4, "stringOffsets": 5 } } }]
  } }
}
```

(Buffer view 4 holds the UTF-8 bytes of the names, buffer view 5 the offsets `[0, 3]` of each name in them. The triangle
wears the plain material, the editor's plain look, since no look names its face. `test/testScene.cjs` checks that this
example is what `Scenes.part` writes.)

## The shelf's layout

A document with a shelf (`view.shelf`) shows its outputs side by side, in rows and columns. The layout is in the scene layer
(`src/scene/Shelf.ts`, exported as `Shelf`; the editor re-exports it from `editor/shelf.ts`), so that any reader of the
scene sees the parts where the editor draws them. `Shelf.layout( boxes, spec )` places boxes in the document's rows and
columns; `Shelf.arrange( scene, spec )` takes a scene of several parts, reads each part's box from its POSITION accessor's
`min` and `max` (the box of the drawn vertices, without reading the arrays), and writes the part's move as the
`translation` of its node, in millimetres under the model frame. `Shelf.boxes( scene )` reads the same boxes without
moving anything, so that a view that receives its parts one at a time (the editor's shelf) reads each part's box once,
when it arrives, and lays them all out again with `Shelf.layout`, without merging their scenes. It copies the glTF JSON (`structuredClone`), keeps every
other field and extension, shares the buffers (no byte copied), leaves a part with no triangles in place (listed in
`empty`), and refuses a part node with a `matrix`, `rotation` or `scale`, or two parts of one name. The engine never lays
parts out: the shelf is an exhibit of the document, and the app arranges it (the owner's decision of 2026-12-09 on #194).

## What it costs

The scene is built on every edit, so the phase measured what it adds (D-07 on #194: at most 5% of any sample's time from
an edit to the redrawn picture, read by the owner on 2026-12-11 as the whole edit, after against before). On an Apple M5
(10 cores), against main before the phase (8f7c34a):

* **In Node** (the engine as the editor drives it, each build in its own process after one untimed warm-up of its engine,
  41 runs after 2 discarded, at 8721745): every one of the 12 editor samples adds at most 2.59%
  ("Box less a cone, rounded"); the pottery shelf's edit takes 1.96 s against 17.6 s before. The scene's own time is
  at most 6.91% of an edit beside the rest of it in Node (the pottery shelf, whose 144 unchanged scenes are copies
  of those the engine kept).
* **In the browser** (headless Chrome 159, WebGL on SwiftShader, from the edit in the app's own field to the end of the
  drawing, 21 edits per build after 2 discarded, at 57d1242): every one of the 32 rows (the 12 editor samples and
  the 20 viewer examples) adds at most 2.86% ("Box less a cone, rounded"), and 26 are faster than before; the
  pottery shelf's edit takes 3.4 s against 14.4 s. The scene's own time (in Node, as above) is at most
  3.98% of an edit in the browser ("Pottery of ancient Italy, by period and form").
* What made it cheap: the engine keeps the scene it sent for each output and sends a copy of it when an edit leaves the
  output unchanged ([engine.md](engine.md), known limits), so a shelf edit builds only what changed; the buffers are
  handed over, never copied; the editor lays its shelf out from each part's box, read once (`Shelf.boxes`); the viewer
  keeps its materials; face names are one small integer per vertex, the names
  stored once; a corner's exact normal is written only where it is not its vertex's NORMAL; the engine packs each mesh into
  working buffers it reuses, which the scene copies at once (fresh arrays each edit made V8 collect the whole heap), and
  `Scenes.part` computes into working arrays of its own the same way; and the
  page no longer splits the mesh, which the scene arrives having done.

The numbers, with every sample's row and spread, are on the check page of PR 3 of #194 (`docs/check-pages.md`, "The speed
table" and "The time of an edit in the browser"). They are one machine's.

## A view as a scene

`ViewScene.of( view )` writes an Inspect `View` as a scene, and `ViewScene.read( scene )` gives back what the viewer draws.
The view layer does this, since the scene layer sits below it and needs nothing of Inspect (reading 3 of the owner's
comment of 2026-12-10 on #194, issuecomment-7601860089). Every field of a `View` has its place in the scene:

| Field of the view | Its place in the glTF |
|---|---|
| `title`, `kind`, `facts`, `items` | the glTF scene's `extras["nurbs-ts"]` |
| a layer, in the view's order | a node under the model frame; the overlay layers of the items are nodes of their own that the scene's tree does not reach, named by the item's `overlay` |
| `name` | the node's `name` |
| `kind` | the primitive's `mode` (POINTS, LINES, TRIANGLES) and the node's `layer.kind` |
| `color` | the material's `baseColorFactor` (linear) and, exactly as written, `layer.color` |
| `visible`, `dashed`, `itemColors` | the node's `layer` extras |
| `positions` | POSITION (float32; min and max are set) |
| `indices` | the primitive's indices (UNSIGNED_INT) |
| `normals` | NORMAL when every one is finite and its length is within `VIEW_NORMAL_LENGTH_TOL` (5e-4) of 1, else `_VIEW_NORMAL` |
| `pick` | a FLOAT SCALAR accessor, one per segment or triangle, that the primitive's extras name (item indices are exact in float32 below 2^24) |
| `fields` | `_FIELD_n` (FLOAT SCALAR, n in the order of the layer's fields), with name, unit and `symmetric` in the primitive's extras |
| an item's `label`, `type`, `facts`, `overlay` | the scene's extras `items` |

`test/testViewScene.cjs` proves it with a table that places each field and fails when a field of `View` has no row.

## Files, versions and stability

* **Files.** `Scenes.toGlb` and `Scenes.fromGlb` write and read a `.glb`: the 12-byte header, a JSON chunk padded with
  spaces and a BIN chunk padded with zeros, both to 4 bytes. `Scenes.toGltf` and `Scenes.fromGltf` write and read a `.gltf`
  text and its `.bin`. Every buffer view starts at a multiple of 8 bytes and none overlap. The same scene written twice gives
  the same bytes.
* **Versions.** The glTF version is 2.0; a reader refuses another major version and a `minVersion` above 2.0. Our own
  conventions have a version, `asset.extras["nurbs-ts"].version` (`SCENE_VERSION`). Fields are only added: a reader
  that knows version *n* refuses a scene of version *n* + 1 (`Scenes.parts` throws) rather than misread it.
* **What passes through.** The scene's readers and writers keep every field and every extension they do
  not know, at every level of the glTF (the asset, the root, the scene, the nodes, meshes, primitives, materials, accessors,
  buffer views and buffers) and inside our own extras, as parsed. An unknown extension listed in `extensionsUsed` stays
  listed. Copies are made with `structuredClone`, never `Object.assign`, so a key named `__proto__` stays a field and sets
  no prototype. `Scenes.merge` keeps every field and extension of the nodes, meshes, primitives, materials, accessors,
  buffer views and buffers of every scene, offsets the indices that are ours (nodes, meshes, materials, accessors, buffer
  views, buffers, the property tables of the two extensions, a mesh's `cornerNormals` (its `corners` and `normals`) and a primitive's `pick`), copies no
  byte and lists the `ArrayBuffer`s. Where the scenes meet at the top (the asset, the glTF's own `extras` and `extensions`,
  the glTF scene, the model frame), it keeps the first scene's value, adds what only a later scene holds, and takes the
  union of `extensionsUsed` and `extensionsRequired`. What it has no rule to join it **refuses**, naming the scene, and
  never drops: a later scene that has textures, images, samplers, cameras, skins or animations, a sparse accessor (its
  buffer views are not offset), more than one glTF scene,
  a view's `items` (their node indices name the view's own nodes, so a view can only be the first scene), or another
  `nurbs-ts` version than the first scene's. The first scene is taken whole, whatever it holds. A view merged first with
  parts after it stays a view: `ViewScene.read` passes by the part nodes under its frame, and `Scenes.parts` finds them.
* **An extension of ours** would carry a prefix of its own, as `src/engine/Protocol.ts` asks of an extension field, so
  that glTF or the protocol can add a name later without taking one that is in use.
* **Refusals.** A reader refuses, naming the object: a glTF version other than 2.x, a GLB with a wrong magic, container
  version or length (bytes after the length the header declares included), a BIN chunk shorter than its buffer, a byte
  length or offset that is not a whole number of bytes, a buffer view past its buffer, an accessor past its view, an
  unknown component type, a MAT2 of 1-byte components or a MAT3 of 1- or 2-byte components (glTF pads each of their
  columns to 4 bytes, so they are refused rather than misread), a sparse accessor read as an array, and, when writing, a number in the JSON that is not finite
  (the path is named). `Scenes.part` refuses a NaN or an infinity in a position or a normal, and a mesh whose arrays do not
  agree. glTF has no NaN: `ViewScene` writes a view's non-finite normals (in `_VIEW_NORMAL`) and field values as
  `-3.4028234663852886e38`, the lowest float32, which the primitive's extras name as `noData` (a layer with such normals
  and no field names it too), and reads them back as NaN.
* **Numbers.** Float accessors keep their bytes exactly, `-0` included. JSON has no `-0`: a `-0` in the JSON (a node's
  translation, say) comes back as `0`.

## Limits

* **One drawn normal per face and vertex.** A part's NORMAL is the first corner's, as the editor draws it (the vertices are
  split per face, not per corner). The engine's exact normal at every corner where it is not that NORMAL travels beside
  it in the corner normals, so nothing is lost; `Scenes.parts` gives every corner's, bit for bit. The check page's table
  counts the corners where the two differ. Only those corners are written (#194: on the pottery shelf, 0.5% of 25.5 M
  corners; every corner's normal in full was two thirds of the scene's bytes and of the time spent copying them).
* **No normal.** Where the engine found no normal for a triangle corner (a triangle of no area) the drawn NORMAL is
  (0, 0, 1) (`NO_NORMAL`), where the editor's is (0, 0, 0). Such a triangle covers no pixel, so no picture differs; a reader
  that tests the normal for zero length will not find those.
* **Looks.** Band and motif looks are in the mesh's extras only: a generic viewer shows the material looks and nothing else.
* **Edges and seams** are samples of the exact boundaries, thinned to the view mesh's chordal tolerance, not the exact curves.
* **Edges tested at points.** `FaceEdges` samples each boundary segment from the surface's knots along it and cuts a
  piece while the boundary's point at its middle (a piece of degree two) or at 1/4, 1/2 or 3/4 of it (of higher degree)
  lies beyond the tolerance of its chord (#303). That is exact for a polynomial piece of degree up to four, but it is a
  test at points, not a bound: a piece of higher degree (a diagonal trim across a bicubic face is of degree six) or
  with rational weights can stray between the points by more than the tolerance. A bound from the piece's control
  polygon would close it.
* **Trims that run into a pole.** A face's loops are its mesh's boundary in (u, v), and along a side collapsed to a point
  they zigzag between the point and the mesh's first row: those pieces are fan edges of the mesh, and `FaceEdges` cannot
  tell them from a trim curve that really runs into the point (a cut through a cone's apex). It keeps a segment that ends
  at a pole only when it runs along another side of the domain (a natural edge or a seam), so such a trim is not drawn
  in its last segment, and a seam that the loop leaves one mesh row before the pole (the radius of a cone's bottom disc)
  stops there. Inspect draws the same. A face loop that runs along the collapsed side, instead of zigzagging next to it, would
  lift this.
* **Views.** A generic viewer draws the hidden layers (`KHR_node_visibility` is not used), ignores `_VIEW_NORMAL`
  (it then computes its own normals for that layer) and the `_FIELD_n` attributes, and reports the overlay nodes as
  possibly unused. A layer with no vertices, or whose indices are an empty list, is a node with no mesh and is read back empty.
* **The no-data marker.** A view's finite field value or `_VIEW_NORMAL` number that is `-3.4028234663852886e38` in float32
  cannot be told from a missing one: `ViewScene.of` refuses the layer, naming the value, rather than read it back as NaN.
  No field Inspect computes reaches it; a layer that needs it would need a validity list of its own.
* **Bounds are the drawn mesh's box.** A part's `bounds` (and the box the shelf lays it out by) is the POSITION accessor's
  `min` and `max`: the box of the drawn vertices, not of the exact surfaces, which can bulge between vertices by up to the
  mesh's chordal tolerance. A box of the exact surfaces can be added as another field when a reader needs it.
* **No flat mesh fields.** Since `ENGINE_PROTOCOL` 2 the engine's mesh replies carry the scene alone: `pos`, `idx`, `face`,
  `names` and `normal` are gone (the owner's decision of 2026-12-11 on #194, issuecomment-7618867097: performance first,
  507 catches up later). A reader of those fields reads the scene instead (`Scenes.parts`), or packs the mesh itself with
  `Meshes.analysis` and `Meshes.view` ([engine.md](engine.md)).
* **Not yet in the scene** (later in #194): curves, points, planes, sections, exploded steps, measurements, annotations and
  camera views.
* **Buffers.** A file holds one buffer; a scene made by `Scenes.merge` has several in memory and puts them one after another
  when written. A buffer's own fields (its `extras`, `extensions` or `name`) have no place in that one buffer: writing a
  scene of several buffers refuses one that has any, naming the buffer and the field, rather than drop it.

## Exact NURBS data

A part can carry its exact solid beside its mesh (#254): `Parts.of( id, r, mesh, lines, { shell : graph.shellOf( r ) } )`,
with a mesh packed with `{ uv : true }` (`Meshes.view` or `Meshes.analysis`). Nothing else changes: a part made without it
writes no KHR_brep, no (u, v) and no new extras. The engine sends it with the view mesh of the shown output when its quality
profile asks (`meshes.brep`, [engine.md](engine.md)), which the editor's view does: its solid is shaded from the exact surfaces (#256). It follows Khronos's draft **KHR_brep** as it stands (the owner's decision of 2026-12-16 on #293;
[KhronosGroup/glTF#2763](https://github.com/KhronosGroup/glTF/pull/2763), draft of 2026-12-08, with
`KHR_brep_surface_nurbs` and `KHR_brep_curve_nurbs`), written by `src/scene/Brep.ts`:

* **The B-rep.** One BrepArray per part, on the part's node, the node's mesh being "an approximate representation" of it.
  Two regions, each with one shell: the void and the solid. Each face is used once by each shell, as the draft asks ("each
  face is referenced by exactly two face-uses"): face-use `u` and face-use `n + u` stand for face `u`, with opposite
  orientations. A face-use is SAME when the face's normal points into its shell's region, as the draft defines it. Each
  face's NURBS surface, its loops (outer first) of edge-uses, each with its edge's p-curve in that face as its UV curve, in the edge's direction (a use against the edge stores it
  as the edge runs: reverse it to walk the loop, as `PointInFace.build` does);
  each edge's NURBS curve, range and two vertices; the vertices (all of type POINT). The two uses of an edge are each
  other's next radial use. The draft lists loops per face but walks them per face-use; this keeps one set of loops, on
  the face, and the draft's "Requirements" are still TODO.
* **Doubles.** Every number of the geometry is a 64-bit float (`KHR_accessor_float64`, component type 5130): a reader
  that rebuilds the solid gets the kernel's numbers (the homogeneous points divided by their weights, as the draft asks).
  Counts and indices are UNSIGNED_INT, enumerations UNSIGNED_BYTE. `extensionsUsed` lists the four extensions; none is
  required, so a reader that knows none of them still draws the mesh, provided it skips the DOUBLE accessors it does not
  use (the nurbs-ts reader before this change refuses any accessor of an unknown type, so it reads no part of such a file:
  the format is a draft until milestone 2, and the writer leaves the exact data out unless asked). `Scenes.array` and every reader here read DOUBLE;
  the Khronos glTF Validator, which does not know it, warns about each such accessor and finds no error.
* **(u, v).** Each vertex's parameters on its face's surface as the `_NURBS_UV` attribute (VEC2 float32), the corners that
  differ in `cornerUV`, and each triangle's B-rep face in `brepFaces` (see the table above). A corner's (u, v) are on its
  triangle's side of a closed surface's seam, and at a pole (the centre of a turned cap) the collapsed parameter is the
  mean of its triangle's other corners, so a triangle's (u, v) cover the piece of surface it stands for.
* **Reading.** `Scenes.parts` gives `brep` (a `SceneBrep`: the same arrays, plain), `uv`, `cornerUV` and `brepFace`.
  `Parts.toSurface` and `Parts.toCurve` turn a surface or curve back into the kernel's; `Modify.decomposeSurfaceIntoBeziers`
  and `Modify.decomposeCurveIntoBeziers` split them into the rational Bézier patches and spans a drawing takes (#255). The
  point-in-face structure (#253) is built from the UV curves when read (`PointInFace`), so the file carries none. The
  reader checks every count against the arrays it indexes before building anything, and refuses the part otherwise.
* **Merging.** `Scenes.merge` joins the BrepArrays and offsets every accessor index in them, and each node's index into them.
* **Checked by** `test/testSceneBrep.cjs`: on every editor sample and the check-page fixtures, the surfaces, their Bézier
  patches, the edges and their Bézier spans evaluate to the kernel's to 1e-9 of the part's size (1e-13 or better is
  measured), and every corner's (u, v) gives its vertex within the view mesh's measured deviation from its faces.
* **Limits.** One closed shell per part: an open result, a lattice or several shells are not written. The B-rep's one
  tolerance is the largest of the shell's and its edges'. The view mesh's vertices are within the mesh's deviation of their
  faces (about 0.1 mm), not on them, so their (u, v) are the nearest points' and give the vertex to that deviation.
  A face must have loops and an outer loop; a face with none is refused (a full sphere or torus face, which the kernel
  does not make today), and a reader that does not sort loops takes the first as the outer one, as this writer orders
  them. A loop's UV curves, each turned the way its use runs, are head to tail except across a pole, where the surface collapses and the loop is open in
  (u, v): point-in-face (#253) closes it along the pole. `brepExtent` bounds the vertices and control points, so it holds
  the solid but is not tight.

## The GPU preview (#497)

A preview shows a part before its Boolean is computed, while a slider moves. **The owner's decision, 2026-12-15** (#497):
the preview is resolved by the GPU from the operands, with no mesh Boolean.

How it works. `Model.previewTree` (`Graph.previewTree` for a graph) gives the part's operands and its Boolean expression
as a structure, without building a solid: each operand with its canonical shape (a box, a cylinder, the catalogue's cone,
a prism with rounded corners) in its own frame, and the transforms it went through, composed. `PreviewPlans.plan` turns
that into plain data for a drawing: a display mesh per operand, its placement, and GLSL generated from the same packed
numbers that `Canonical.insidePacked` reads in TypeScript (one source for the formulas, so the shader and the kernel
cannot drift apart). `createPreview` of `@nurbs-ts/draw-three` draws each operand once, both sides; for each fragment the
shader asks, by formula, which other operands hold the point a step inside the fragment (against its operand's outward
normal) and the point a step outside it, evaluates the expression on the inside with the operand's own bit on and on
the outside with it off, drops the fragment when the two agree and turns its normal over when the part is on the
operand's outside (a subtracted tool). The step is the view's tolerance (0.01 mm in the editor, the plan's `step`): it
takes the question off a face that two operands share, where each operand's closed test would call the other's face
inside and a union would drop both (#557: the wall bracket lost the front of its base and lip, and its bottom). The
depth buffer keeps the nearest fragment left. It is rasterised: no ray is cast. (Hable and Rossignac, "Blister", ACM Transactions on Graphics 24(3), 2005; Rossignac, Fudos and Vasilakis, "Direct rendering of
Boolean combinations of self-trimmed surfaces", Computer-Aided Design 45(2), 2013.)

What it refuses. A document `evaluate` refuses is refused by `previewTree` too, with the same error (a `ModelError`
that names the feature): a prism is read by the one function both use, so an outline whose rounded corners overlap
along a side, a corner too flat or too sharp to round, and an outline that encloses no area never reach a formula. The
catalogue's cone takes its values through `Catalog.values`, as `Catalog.build` does.

What a slider costs. While the tree keeps its shape (the same kinds of operands, the same expression, prisms with as many
points), a new plan has the same `key` and `Preview.update` answers `uniforms`: the box, the cylinder and the cone are
unit meshes sized in the vertex shader, so only numbers change. A prism whose outline changed gets a new display mesh
(`meshes`); another tree builds the shader again (`program`). A drawing keeps each upload by its
leaf's `meshKey`; `PreviewPlans.ofMesh` (the exact part drawn by the same pass) keys a mesh by its name and a digest of
its content, so a second part given under the same name is drawn, and the same part given again is not uploaded again.

What a preview is not. It is a picture: it has no faces to pick, no volume, no verdict and nothing to export. It is drawn
dimmed (`PreviewOptions.dim`), the app writes the word "Preview" beside it, and measures and exports wait for the exact
part. Asking for a preview builds nothing and changes no entry of the model's cache: the exact result has the same
digest with and without it (`test/testPreviewTree.cjs`).

Known limits:

* **Canonical operands only.** A leaf that is not a box, a cylinder, a prism or the catalogue's cone (an extrusion of a
  profile, a sweep, a lathe, any other catalogue primitive), and a tree with a round, a shell or a lattice, give no
  preview: `previewTree` answers `unsupported` with the reason and the feature, and the app keeps what it showed. An
  offset that grows a box or a cylinder is written out as a round, so it gives none either.
* **The operands are drawn from display meshes**, not from their exact surfaces, until #259 and #260: a bore is a
  96-sided prism on the screen (0.002 mm off at a radius of 4 mm), a rounded corner is chords within the view's
  tolerance. Membership of the other operands is exact, by formula.
* **Faces closer than the step are taken as one.** Two operands' faces that coincide are decided a step (the view's
  tolerance) to either side of them, so they are drawn as the exact part has them: two faces of a union flush on the
  same side both drawn (they cover the same pixels), two back to back dropped, a face a tool ends on opened where the tool
  is. Faces that are apart by less than the step, but not coincident, are decided as if they were, and an edge where an
  operand's face meets another's at a grazing angle may move by the step over the sine of that angle. The step is
  well over single precision's rounding near the origin (below), but not 1 km out.
* **Single precision on the GPU.** The plan's `rows` and `values` and the leaves' placements are `Float32Array`s, and
  the shader's point (`vWorld`) is a 32-bit float as well: a float32 carries about 7 digits, so a coordinate is known
  to its size times 6e-8 (0.000006 mm at 100 mm from the origin, 0.00006 mm at 1 m, 0.06 mm at 1 km). Membership on
  the GPU is decided to that, not to the 1e-9 of the TypeScript formulas, which work in doubles. For a part of the
  editor's sizes near the origin this is far under a pixel. A part modelled far from the origin (a bracket 1 km out)
  would show its cuts' edges jitter by that much, and faces closer together than that are told apart at random; the
  cure is to draw relative to the part's centre, which is not done yet. The exact part has no such limit.
* **No antialiasing.** A fragment is kept or dropped whole, so the edges a cut makes are stepped by a pixel.
* **Uniforms bound the tree.** The operands' numbers are uniforms: WebGL 2 promises a fragment shader 224 vectors, and a
  plan takes 3 per operand plus its values (the batten bracket, 19 operands: 122). A tree that needs more than
  `maxVectors` gives no plan, with the count. A data texture would lift the bound.
* **In the editor, a canvas over the view.** The editor draws the preview during a slow gesture
  ([visual-programming.md](visual-programming.md), "Slow rebuilds: the GPU preview") on a canvas of its own, laid
  over the drawing's and drawn from the drawing's camera (`Drawing.currentCamera`), with its own WebGL 2 context.
  That keeps `@nurbs-ts/draw-three` taking plain data (the editor computes the tree and the plan; the package never
  imports the kernel) and reuses `createPreview` as the check page uses it; the cost is a second context, made on the
  first slow gesture. Drawing the preview inside the drawing's own renderer would save it, and is not done yet.

Measured (`test/testPreviewDraw.cjs`, headless Chrome on SwiftShader, 800 by 600): at 5 settings of the batten bracket
fixture, the preview and the exact part's view mesh, drawn from the same camera, differ on 0.09 % to 0.18 % of the part's
pixels (33 to 81 pixels of 33,000 to 45,000), all within 2 px of an edge. Frame times are not measured there: SwiftShader
is a CPU.
`test/testPreviewSliders.cjs` (#557) drags every slider of each editor sample that has a preview (today the wall
bracket's six) to its two ends and its middle: the preview reached plan after plan draws the same depth and normal
pictures as a fresh preview at that value, pixel for pixel, and both differ from the exact part on 0.02 % to 0.08 % of its
pixels, all within 2 px of an edge (an edge there also where the depth jumps, a face hiding a parallel one).
