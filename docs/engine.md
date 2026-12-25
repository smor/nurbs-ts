# The engine

The engine evaluates graph documents (`src/model/Graph.ts`, [visual-programming.md](visual-programming.md)) and answers
each request with typed messages. It lives in `src/engine/` and is exported from `nurbs-ts`:

* `Engine` takes a request and sends replies. It owns one `Graph`, so the content-hash cache that makes a second
  evaluation of a changed document fast is shared by everything that talks to it.
* `EngineClient` is the caller's side: it sends requests through a port (a `Worker`, a `MessagePort`, or an in-process
  pair) and hands each reply to the view it belongs to.
* `Meshes` packs a result into the arrays a page draws (analysis mesh, view mesh, STL file). It has no DOM or worker
  global, so a page, a worker and a Node script run the same code.
* `Protocol.ts` has the types of every message, `ENGINE_PROTOCOL` and `PROTOCOL_FIELDS`.
* `Parts` builds the scene of a result: a glTF 2.0 part with its mesh, edges, seams and looks (the scene is described in
  [scene.md](scene.md), and sits in `src/scene`, a layer below the engine).

The engine is a layer folder of the library, not a package of its own yet: it imports `core`, `eval`, `solid`,
`model` and `scene`, and nothing imports it (see [packages.md](packages.md)). Who uses it now: the editor, which draws every
mesh from the engine's glTF scenes (its worker serves the engine on its own global scope, `self`), and Node scripts
(`examples/engine.mjs`). 507, which read the flat mesh fields, is on hold and reads the scene when it resumes (see "The flat
mesh fields are gone" below). The viewer and the playground keep their own workers until the drawing adapter (#195); the
viewer already draws from glTF scenes, which its worker writes from its examples ([scene.md](scene.md)), and then talks to the
engine too.

The engine is pure. It imports no package, and it touches no worker or DOM global except the port it is handed.

## In a page

The worker's whole source is one call (this is `editor/worker.ts`):

```ts
import { Engine } from "nurbs-ts";
import type { EnginePort } from "nurbs-ts";
Engine.serve( self as unknown as EnginePort );
```

The cast is there because TypeScript's DOM library types `self` as `Window`, not as a worker's global scope; at run
time `self` in a worker has the `postMessage` and `addEventListener` an `EnginePort` needs. A worker compiled with the
`webworker` library may pass `self` as it is.

The page makes one client over the worker, opens a view, and asks:

```ts
import { EngineClient } from "nurbs-ts";

const engine = new EngineClient( new Worker( "worker.js" ) );
const view = engine.view( "main" );

view.listen( reply => {
    if (reply.kind == "result" && reply.ok) draw( reply );      // the analysis mesh, at once
    else if (reply.kind == "refine") draw( reply );             // the view mesh, a little later
    else if (reply.kind == "done") ;                            // this request's work is over
} );
view.evaluate( { doc, output : "bracket" } );                   // seq is numbered by the view

const file = await engine.export( { doc, output : "bracket", format : "stl" } );
if (file.kind == "file" && file.ok) save( file.data );          // an ArrayBuffer
```

`view.evaluate` sends the request and the replies reach every listener of the view. `view.run( request )` does the same
and resolves with the replies of that request once its `done` (or a refusal) arrives, which suits a script. A reply
that no open view claims (a view that was closed, an unknown view) goes to `engine.listen`. A `file` or `refused` reply with the id of an
export that waits settles that export first, even when it also names a view (a refused export whose extras had a
`view`). Call `engine.close()` when
the client is done.

The buffers of a reply (a scene's `buffers`, a preview's arrays, a file's `data`) are transferred, not copied: the page
owns them.

## In Node

`EngineClient.local()` makes an engine in the same thread and a client for it. Each message is copied with
`structuredClone` and delivered on a later macrotask, so the engine sees what a worker would see. It is the simplest way
to use the engine in a script or a test, and it computes on the calling thread:

```js
import { EngineClient } from "nurbs-ts";
const client = EngineClient.local();
const replies = await client.view().run( { doc } );
client.close();
```

To keep the script's thread free, serve the engine in a `node:worker_threads` worker over a `MessageChannel`. This is
`examples/engine.mjs`:

```
npm run build
node examples/engine.mjs <document.graph.json> [--output <name>]... [--stl <dir>]
```

For each output (all of the document's outputs when none is named) it prints the digest of the analysis mesh and of the
view mesh, the volume, the verdict and its reasons, and the digest of the looks; with `--stl <dir>` it also writes
`<dir>/<output>.stl`. A worker that dies fails the request that waits for it, and the script ends with exit code 1 when
anything is unreadable, refused or fails.

A document that uses components by path (`"use": "crank.graph.json"`) needs an engine that is given `resolve`, as
`Graph` is: `new Engine( { resolve : ( use, from ) => readJson( ... ) } )`. The script's `resolve` reads `use` from the
directory of the top document, joined with the directory of `from`. It is given only the path as the node wrote it, so a
component used from a component that is itself two levels down, written relative to a parent that was relative, would be
read from the wrong directory. One level, which the fixtures need, works. A script that needs more keeps the absolute
path of each document it reads.

## From another project

507 and any other project import `nurbs-ts` and use the same classes; there is nothing to configure. What a project adds
rides on the protocol's extra fields (see "Fields the protocol does not know"), not on a fork. The protocol is the
contract: it is versioned, fields are only added, and a client of an older engine keeps working.

## Requests

Every request is an object with a `kind`. Anything that is not an object, has another kind, lacks a field or has one of
the wrong type is refused (`refused`), not thrown.

**evaluate**: evaluates a document.

| Field | Type | Meaning |
|---|---|---|
| `kind` | `"evaluate"` | |
| `view` | string, not empty | The view that asks. Its replies carry it; a newer `seq` of it supersedes an older one |
| `seq` | finite number | The request's number within its view; its replies carry it |
| `doc` | `GraphDocument` | The document |
| `output` | string, optional | An output's name, or a reference to any solid node (`"@cut"`); default: the document's first output |
| `shelf` | boolean, optional | Every output of the document, one reply each, instead of one output |
| `have` | object, optional | The scenes the page holds (#315): by output name, the fingerprint of the scene it draws. A reply attaches a scene only where its fingerprint differs; without `have`, every scene is attached. See "Sending only what a page lacks" |
| `task` | `"moving"`, `"editing"`, `"viewing"`, `"export"` or `"analysis"`, optional | What the build is for: its quality profile decides which meshes are sent (see "Quality profiles"); default `"editing"`, today's replies |
| `quality` | object, optional | Changes to the task's profile for this request only (`QualityOverride`) |

**export**: a file of one output's solid.

| Field | Type | Meaning |
|---|---|---|
| `kind` | `"export"` | |
| `id` | string, not empty | Names the request; the reply carries it |
| `doc` | `GraphDocument` | The document |
| `output` | string, optional | As in evaluate |
| `format` | `"stl"` | A binary STL of the print mesh, in millimetres |
| `name` | string, optional | The name in the file's header, `<name>, from nurbs-ts`; default: `id` |
| `task` | as in evaluate, optional | Its profile's `meshes.print` is the print mesh's tolerance; default `"export"` |
| `quality` | object, optional | As in evaluate |

**preview**: the preview tree of one output (#650): its operands and their Boolean expression, as `Graph.previewTree`
gives it (`docs/architecture.md`, "Drawing by rays"). No solid is built and no Boolean is run; the request starts and stops no evaluation, not
even one of its own view. Its sketches are solved there, and an engine asked for trees reuses each drawing's last
diagnosis while only values move (`Model.previewTree`), so the editor sends it to an engine of its own while a slider is
dragged, and the page's thread solves no sketch (`editor/previewTrees.ts`).

| Field | Type | Meaning |
|---|---|---|
| `kind` | `"preview"` | |
| `view`, `seq` | string, number | As in evaluate; the reply carries them |
| `doc` | `GraphDocument` | The document |
| `output` | string, optional | As in evaluate |
| `outputs` | `"all"`, optional | Every output's tree at once, in the reply's `trees` (the shelf's, slice 6); `output` is then not read |
| `afresh` | `true`, optional | Auto's trial (slice 7e): one sketch, the document's of the most entities and constraints, solved again as a value that changed it would be, its cached solve not looked up; the trees are the same, and the cache is left as it was |

`EngineClient` fills in `kind`, `view`, `seq` and `id` (counted by the client) when they are not given. The client counts
`seq` per view name, and the count outlives the view: a view closed and opened again under the same name goes on from
the last number, so a reply still on its way to the old view's request never passes for one of the new view's, and the
new request supersedes the old one in the engine.

## Replies

Every reply has a `kind`. Every reply that answers a request also carries the request's extra fields.

Every reply that carries a mesh (an ok `result`, a `refine`, and each `part`) carries it as `scene`: a one-part glTF scene
(`{ gltf, buffers }`, see [scene.md](scene.md)). Its part is named for the output; its vertices are the mesh split per face as
the editor draws it, each with one face index into the part's face names; every triangle corner keeps the exact normal of the
face's surface there bit for bit; it has the output's edges and seams and the result's looks as materials, so each scene is
complete by itself (the refine reply's too). The editor reads only `scene` for a mesh, with `Scenes.parts( reply.scene )`
(`editor/main.tsx`), and the drawing adapter (`packages/draw-three/src/Parts.ts`, #195) draws its split vertices as they are. The parts of one request
together make the document's scene (`Scenes.merge`); the engine never lays them out: the apps arrange the parts (the shelf:
`Shelf.arrange`, which writes each part node's translation) from the bounds the scene reports. A scene that cannot be built
(`Scenes.part` refuses a non-finite number or more than 2^24 face names; the edges can fail to draw) leaves only itself out:
that reply carries `sceneError`, the reason, instead of `scene`, and then has no mesh; a shelf sends every other part and its
`shelf` reply as before.

**The flat mesh fields are gone (ENGINE_PROTOCOL 2, #194).** Up to version 1 a mesh reply also carried the mesh as flat arrays:
`pos`, `idx`, `face`, `names` and `normal`. The owner decided on 2026-12-11 (#194, issuecomment-7618867097) that this project
aims for the best performance now and that 507, which read those fields, is on hold and catches up later: so the engine sends
the scene alone, an edit hands over one buffer per reply, and the page no longer splits the mesh itself (the scene arrives
split). The five names stay in `PROTOCOL_FIELDS`, reserved, so that an extra never takes a name an older client reads as a mesh.
`Meshes.analysis` and `Meshes.view` still pack the mesh the scene is made from; a script that wants the flat arrays calls them.

The engine packs each mesh (`Meshes.analysis`, `Meshes.view`) into working buffers that it reuses from one output to the
next (`{ reuse : true }`, `PackOptions`): the packed mesh only feeds `Scenes.part`, which copies it into the scene at once.
Fresh arrays for every output made V8 collect the whole heap several times an edit on a large shelf (the pottery sample:
8 full collections and about 1.5 s an edit, #194). The buffers keep the size of the largest mesh packed so far.
`Scenes.part` does the same with what it computes on the way to a scene's buffer (the vertices split per face, their
normals, the triangle groups): working arrays kept from one part to the next, since `Pack.buffer` copies what the scene
keeps before it returns. They were about 5 MB of new arrays a request on the editor's box sample, made twice a request
(the result's scene and its refined one); they too keep the size of the largest part made so far.

`scene` costs no copy: it has an ArrayBuffer of its own, which is the reply's transfer list (with a preview's arrays). Only the
small glTF JSON object is cloned. `test/testEngineScene.cjs` checks over a real `MessageChannel` that every buffer of a reply is
in its transfer list once, reads `byteLength` 0 on the sending side after the post, and that no reply carries a flat mesh. A
part's edges and seams are computed once per result (`Parts.lines`) and written into each reply's own buffer, so one reply's
transfer never detaches another reply's lines. `scene` and `sceneError` are protocol fields: a request extra of either name is
refused.

**result**: the first answer to an evaluate request for one output.

| Field | Type | Meaning |
|---|---|---|
| `kind`, `view`, `seq` | `"result"`, string, number | |
| `ok` | `true` | |
| `ms` | number | Milliseconds the evaluation and the analysis mesh took |
| `volume` | number | The solid's volume |
| `faces` | number | How many faces the result has |
| `verdict` | `{ kind, reasons }` | `kind` is `"buildable"`, `"unproven"` or `"visual"`; `reasons` is an array of strings |
| `nodes` | object | The state of every node: `built`, `cached`, `parameter`, `unused`, `on`, `off` |
| `model` | `ModelDocument` | The model document the graph compiled to |
| `params` | object | The parameters' values |
| `looks` | array, optional | The looks that reach the output: `{ id, kind, values, faces }`, `faces` being face names |
| `values` | array | Every value the document gives (`Graph.values`, #175): `{ node, port, type, kind?, name, value?, error?, preview? }`. The nodes in the document's `view.preview` carry `preview`, the data to draw them (a curve's `polyline`, a surface's or a mesh's `pos`, `idx` and `loops`), whose buffers are transferred |
| `error` | string, optional | Why `Graph.values` could not be asked (then `values` is empty); the result itself is ok |
| `scene` | `Scene`, optional | The analysis mesh (the Booleans' own, at once) as a one-part glTF scene, in a buffer of its own that is handed over with the reply; absent when the page holds the scene `fingerprint` names |
| `fingerprint` | string | The fingerprint of the scene that stands for the output now (32 hexadecimal digits, #315), attached or not; absent with `sceneError`, and under a profile with no analysis mesh when the page holds no scene that stands ("Quality profiles") |

Or, when the evaluation fails: `kind`, `view`, `seq`, `ok` false, `error` (the message), `ms`, `failure` when the
evaluation says where (see below), and `values`: the values that compile, as on an ok result, previews included.

**refine**: the second answer, the view mesh.

| Field | Type | Meaning |
|---|---|---|
| `kind`, `view`, `seq` | `"refine"`, string, number | |
| `refine` | `true` | |
| `deviation` | number or null | The largest deviation of the view mesh from the exact faces (null: not measured) |
| `scene` | `Scene`, optional | The view mesh (tessellated from the exact shell within 0.1 mm with far fewer triangles) as a one-part glTF scene, with the result's looks, edges and seams, in a buffer of its own; absent when the page holds it |
| `fingerprint` | string | As in result |

It is absent when a newer request of the view came in first, or when the view mesh could not be built.

**part**: one output of a shelf.

| Field | Type | Meaning |
|---|---|---|
| `kind`, `view`, `seq` | `"part"`, string, number | |
| `part` | string | The output's name |
| `verdict` | string | `"buildable"`, `"unproven"` or `"visual"` |
| `looks` | array, optional | As in result |
| `refine` | `true`, optional | Present on the part that carries the output's view mesh |
| `deviation` | number or null, optional | On a part with `refine`, as in refine |
| `scene` | `Scene`, optional | The analysis mesh, or (with `refine`) the view mesh, as a one-part glTF scene named for the output, in a buffer of its own; absent when the page holds it |
| `fingerprint` | string | As in result |

**shelf**: the outputs of a shelf together, after every analysis mesh.

| Field | Type | Meaning |
|---|---|---|
| `kind`, `view`, `seq` | `"shelf"`, string, number | |
| `ok` | boolean | False when an output failed (`failures`) |
| `shelf` | `true` | |
| `off` | array of strings | The outputs that are switched off: left off the shelf, not failures |
| `ms` | number | Milliseconds |
| `volume` | number | The built outputs' volumes added up |
| `faces` | `0` | |
| `nodes` | object | Each node's state over the outputs |
| `params` | object | The parameters' values |
| `verdict` | `{ kind, reasons }` | `"buildable"` when every shown output is, `"unproven"` when each is buildable or unproven, else `"visual"` |
| `error` | string, optional | The failures joined by "; ", when there are any |
| `failures` | array | Each output that failed: `output`, `error`, and where (`stage`, `node`, `type`, `port`) when the evaluation says |
| `values` | array | Every value the document gives, as in result, with no preview (previews are not drawn on the shelf) |
| `parts` | array | Every output on the shelf, in the document's order: `{ part, fingerprint }`, the fingerprint its `part` reply named (null when its scene could not be built, or when the profile sends no analysis mesh and the page holds no scene that stands). An output not listed (removed, switched off, failed) is off the shelf, and the page drops what it drew of it |

**done**: the last answer to every evaluate request.

| Field | Type | Meaning |
|---|---|---|
| `kind`, `view`, `seq` | `"done"`, string, number | |
| `superseded` | boolean | True when a newer request of the view stopped this one's work |
| `error` | string, optional | The work failed after the request's first reply (a view mesh that threw, say): the replies already sent stay valid |

**file**: the answer to an export request.

| Field | Type | Meaning |
|---|---|---|
| `kind`, `id`, `format` | `"file"`, string, `"stl"` | |
| `ok` | boolean | |
| `data` | ArrayBuffer | The file's bytes (`ok` true) |
| `triangles` | number | The print mesh's triangle count; the file holds `84 + 50 * triangles` bytes (`ok` true) |
| `deviation` | number or null | The largest deviation of the print mesh from the exact faces (`ok` true) |
| `verdict` | string | The solid's verdict (`ok` true) |
| `error` | string | Why there is no file (`ok` false) |
| `failure` | object, optional | Where the evaluation failed (`ok` false) |

**preview**: the answer to a preview request.

| Field | Type | Meaning |
|---|---|---|
| `kind`, `view`, `seq` | `"preview"`, string, number | |
| `ok` | boolean | |
| `tree` | `ModelPreview` | The tree (`ok` true): plain data, copied by the message |
| `error` | string | Why there is no tree (`ok` false): the document cannot be read, or the exact part would be refused at these values |
| `failure` | object, optional | Where the document failed, when the engine knows (`ok` false) |
| `ms` | number | The time it took |

No `done` follows it.

**refused**: the answer to a request the engine cannot take: not an object, an unknown kind, a missing or malformed
field, a format it does not write, or a reserved extra field.

| Field | Type | Meaning |
|---|---|---|
| `kind` | `"refused"` | |
| `error` | string | Why |
| `view`, `seq`, `id` | optional | The request's own, where they were valid, so that its sender can tell which request it was |

A refusal does not carry the request's extras, and no `done` follows it.

**failure**: where a document failed, when the evaluation knows (a `GraphError`). `stage` is `"document"` (the document
itself), `"node"` (one node's value or wire) or `"build"` (the solid could not be built); `node`, `type`, `port` and
`output` name the fault and are left out when they do not apply.

## Sending only what a page lacks (#315)

An edit of a document with hundreds of outputs used to send every output's scene again, even the ones the edit left
alone, and the page uploaded them all to the graphics card again: the pottery sample's 146 scenes, about 208 MB, on
every edit, a cost that grew with the size of the document and not with the edit. **The owner's decision of 2026-12-12**
(#315): the page says what it already has, and the engine sends only what is missing or different.

**Fingerprints.** Every scene has a fingerprint, `Fingerprint.of( scene )` (`src/scene/Fingerprint.ts`): MurmurHash3
x86_128 (Austin Appleby, SMHasher, 2011) of the hashes of its glTF JSON and of each of its buffers, each with its length,
written as 32 hexadecimal digits. The engine computes it once, when it builds a scene, and keeps it with the scene
(`KeptScenes`): a scene taken again is never hashed again. The same bytes give the same fingerprint on every machine and
in every engine (after a restart, in another worker), which is what lets a page compare what it holds with what an engine
it has never talked to would send.

The function was chosen by measuring the candidates on 8 MB of scene bytes, in Node 22 on the container that built this
change (median of 9 runs; `checks/315/hash-cost.mjs` in the project files):

| Candidate | ms per MB |
|---|---|
| FNV-1a, 32 bits, byte by byte | 1.5 |
| MurmurHash3 x86_32, 32 bits, word by word | 0.70 |
| **MurmurHash3 x86_128, 128 bits** (chosen) | **0.63** |
| SHA-256, Node's native `crypto` (reference only: the engine imports nothing, and the browser's is asynchronous) | 0.59 |

A 32-bit fingerprint costs about the same but gives even odds that two of some 77,000 scenes collide by chance (the
birthday bound), and a collision shows the wrong shape; 128 bits makes a collision a 2^-128 event per pair. Runs vary by
about a quarter from one to the next (a first run gave 0.84 ms per MB for the chosen hash), never enough to change the
order. The pottery shelf's 208 MB hash in about 0.13 to 0.17 s once, when they are built, against seconds to build them; a kept scene costs nothing
more. MurmurHash3 is not cryptographic: it guards against chance, not against a scene made to collide, which a page and
its own engine never send each other.

**Requests.** An evaluate request may carry `have`: by output name, the fingerprint of the scene the page draws for it.

**Replies.** Every mesh reply (`result`, `refine`, each `part`) carries `fingerprint`, the scene that stands for the output
now, and attaches `scene` only when that fingerprint differs from the one in `have`. A reply with a fingerprint and no
scene tells the page to keep what it draws. The shelf reply lists every output on the shelf, in the document's order,
with its fingerprint (`parts`): an output it does not list is gone, and the page drops it. For one output, the reply
names the output's scene the same way.

The first answer of an output (its analysis scene) can name the page's view scene instead of its own:

- when the page holds the view scene the engine would take again now (its trace verifies, `KeptScenes.fingerprintOf`),
  nothing is built at all, and the reply names it;
- when the analysis scene, built again, has the same bytes as one the engine made a view scene from before, and the page
  holds that view scene (`KeptScenes.viewFor`, the 16 newest pairs per output), the reply names the view scene, and the
  page keeps drawing it. The view scene that follows decides: the same bytes, nothing sent; other bytes, sent. A lattice
  output is left out of this pairing: its view scene is the lattice's own mesh, which changes with the lattice's values
  while the solid it fills, and so its analysis scene, stays the same. The pairing assumes that, for any other output,
  two results with the same analysis bytes have the same exact shape; should the view phase be superseded, the page
  keeps the view scene of the identical analysis scene until the next request.

The view answer compares its fingerprint with what the page holds once the first answer reached it (the fingerprint that
answer named), not with `have`: an analysis scene sent replaces what the page held.

**The force.** A request without `have` gets every scene, as before #315: a fresh page, a reload and a script need nothing
new, and the scenes are byte for byte the ones an engine without `have` sent. An empty `have` (`{}`) is the same. The editor
always sends `have`; the viewer does not talk to the engine (its worker writes its examples' scenes itself, `ViewScene.of`),
so it has nothing to send.

**Early cutoff.** An edit that changes an input but rebuilds identical bytes gives the same fingerprint, so nothing is sent:
the early cutoff of Mokhov, Mitchell and Peyton Jones, *Build Systems à la Carte*, ICFP 2018, where a rule that rebuilds
the same value stops what depends on it. A slider moved and moved back before the page drew the first move is one such
edit (`test/testEngineFingerprint.cjs`).

**Prior art.** The exchange is HTTP's conditional request (RFC 9110, *HTTP Semantics*, 2022, sections 8.8.3 and 13.1.2):
the page's `have` is an `If-None-Match` carrying entity tags, and a reply with a fingerprint and no scene is a `304 Not
Modified`. Unlike HTTP, one request covers every output, and every reply still names its scene, so that the page's list
and the engine's agree after each request. Deciding inside the engine which scenes to build again stays with the verifying
traces of `KeptScenes` (Mokhov et al., above), not with dirty flags pushed from the change, as self-adjusting computation
does (Acar, *Self-Adjusting Computation*, PhD thesis, Carnegie Mellon University, 2005) and its demand-driven form, Adapton
(Hammer, Phang, Hicks and Foster, *Adapton: Composable, Demand-Driven Incremental Computation*, PLDI 2014): the fingerprints
need the engine to know only what each scene's bytes are, never what changed.

**Order.** The replies keep their order ("Order and superseding"): a `part` for each output in the document's order, the
`shelf`, then the view `part`s, then `done`. A part that sends nothing still comes, at its place.

**The page** (`editor/main.tsx`, `editor/replies.ts`) keeps, beside its requests, what it holds: every shelf part as it
arrived, and the solid on display. Each request lists exactly what the page will hold when its replies arrive (the replies
of an older request are dropped, so they never change it). A reply that names a held scene keeps its very scene part
(`kept`): the geometry drawn from it is not made, uploaded or disposed again, and a shelf piece keeps its box, read once per
scene. The shelf is laid out again from those boxes whenever a part arrives, so a piece that grows or shrinks moves its row
and column as `Shelf.layout` places a fresh build. A reply that names a fingerprint the page does not hold is a scene
error: nothing of an older edit is shown for it.

Limits:

- **Memory.** The engine keeps the scenes of each view's latest document (`KeptScenes`, "Known limits"); fingerprints add
  32 bytes per scene and 16 pairs per output, a few kB.
- **After an engine restart**, the first request sends every scene again: the new engine cannot tell that the view scenes
  the page holds go with the analysis scenes it builds, so it sends those, and the page then holds them in place of the
  view scenes. The next request sends only what changed.
- **Two connections** keep their scenes apart, so each page learns of an edit on its own request. Nothing stale is shown:
  a fingerprint names bytes, whoever built them.

## Order and superseding

For one output, a request is answered by `result`, then `refine`, then `done`. A failed evaluation is a `result` with
`ok` false, then `done`. When something fails after the request's first reply (the view mesh, say), the request ends
with a `done` that carries `error`, never with a `refused`: a page keeps the result it drew. The analysis mesh comes first because it is cheap and the page can draw at once; the view mesh
follows.

For a shelf: a `part` for each output that builds (its analysis mesh), in the order of the document's outputs; then one
`shelf` (the summary); then a `part` with `refine` for each (its view mesh); then `done`.

A newer request from the same view stops the older one's work, between stages: after the result, before each shelf
output and before each view mesh. The older request is then answered by a `done` with `superseded` true (and never by
a `refine`). The check never happens inside a `Graph` evaluation: a running evaluation is not interrupted. Replies of
the older request that were already sent stay valid; a client that wants only the newest looks at `seq`.

Exports neither start nor stop an evaluation: they are answered by one `file` reply, whatever else is running on the
engine.

The engine does the analysis mesh before the view mesh, as the editor's worker always did. The order is for speed only:
building the view mesh leaves the result as it was, so the analysis mesh is the same bytes before it and after it, for a
result just built or one from the cache (#220, `test/testViewLeavesResult.cjs` on every key of the mesh baseline).

## Quality profiles

What a build makes depends on what it is for (#476, the owner's decision of 2026-12-15 on #449). A **quality profile**
(`Quality`, `src/engine/Quality.ts`) says, for one task, which work is done and how fine each mesh is. It never reaches
the model: the exact result (faces, volume, verdict, content hashes) is the same under every profile, and only what is
sent with it changes. `test/testEngineQuality.cjs` holds that on the wall bracket, the stacked rings and the batten bracket.

| Task | When | Analysis mesh (the result's scene) | View mesh (`refine`) | Print mesh (export) |
|---|---|---|---|---|
| `moving` | a gesture lasts (a slider or a handle is held) | yes | no | 0.02 mm |
| `editing` | a value is committed; the default | yes, first | 0.1 mm, 20° | 0.02 mm |
| `viewing` | a document is opened to be looked at | no | 0.1 mm, 20° | 0.02 mm |
| `export` | a file is asked for | no | no | 0.02 mm |
| `analysis` | a measure, a check, a check page's numbers | yes | no | 0.02 mm |

The tolerances are `ShellMesher`'s `"view"` and `"print"` presets, read from there. A profile also holds `exact` (when a
client should ask for the exact part: `always`, `when-live` or `never`), `pacing` (the live or on-release rule's
thresholds, used by `Pacing`) and `budget` (the times the task should meet, #481). It holds no preview: the preview is
drawn by the page, on the GPU, from the part's operands (#497, [scene.md](scene.md), "The GPU preview"), and the engine
makes none. In the editor, a slow drag sends no request at all while the GPU preview draws; `moving` is sent only by a
live drag, when builds are quick.

Changes come in this order, each field replacing the one before (`Quality.resolve`):

1. the defaults, `Quality.PROFILES`;
2. the application's, for every view of an engine: `new Engine( { quality : { viewing : { meshes : { view : { chordal : 0.05 } } } } } )`;
3. a view's, for its own requests: `client.view( "before", { quality : { editing : { … } } } )`;
4. a request's: `view.evaluate( { doc, task : "moving", quality : { … } } )`.

A tolerance is replaced whole; `meshes`, `pacing` and `budget` field by field. An unknown task, field or a
value out of range is refused (the request) or thrown (`new Engine`, `client.view`), so a typo is never silently a
default. Every reply to a request that names a task carries it (`task`); a request without one gets today's replies,
field for field. With `meshes.analysis` false a result or part reply has no `scene`, and no `fingerprint` either unless the
page holds the view scene that still stands at the profile's tolerance (then it names it); a shelf's `parts` then lists
`fingerprint : null` for such an output, and the view answer that follows decides. With `meshes.view` null no `refine` (or
refine part) is sent. With `meshes.brep` true (off in every default profile; the editor's view turns it on, #256) the
view scene of one shown output carries its exact part (KHR_brep, each triangle's B-rep face and each corner's (u, v),
[scene.md](scene.md), "Exact NURBS data"), so that the page shades it from its surfaces; a shelf's parts never carry it, and
the analysis scene never does, nor an output with no exact shell (a lattice, an open result), whose view scene then has no
corner (u, v) either. The scene grows 2.5 to 5 times (wall bracket 19 to 98 KB, vine column 224 to 564 KB). A
view mesh kept for a view (`KeptScenes`) is taken again only at the same tolerance, and with the same `meshes.brep`. One case is
left: a page that holds a view scene and asks with a profile that sends the analysis scene but no view mesh (`moving`,
`analysis`) is told its view scene still stands when the analysis bytes are the same (`KeptScenes.viewFor`, the early
cutoff of #315), so it keeps a view mesh of another tolerance. The shape is the same; only how finely it is meshed
differs, as after a superseded view answer on main.

`Pacing` (`src/engine/Pacing.ts`) is the editor's live or on-release rule (#154) as a class: `note( ms )` after each build,
`live` at the start of a gesture, `typical()` for "about N s". The editor sends `task : "moving"` for the builds it makes
while a slider is held (only when builds are live) and `"editing"` on release.

## Fields the protocol does not know

A request may carry fields its kind does not define. The engine echoes them on every reply to that request, so a caller
can tag a request with whatever it needs to recognise the answer (a job number, a page's own request id). A client's
`view.evaluate( { doc, x507job : "a1" } )` gets `x507job : "a1"` back on its result, refine and done.

The names the protocol uses are in `PROTOCOL_FIELDS`. A request that has an extra field with one of those names is
refused, so an extra can never overwrite a field of a reply. An extension field should carry a prefix of its own
(`x507`, `acme_job`), as glTF's extensions do (research/viewers.md section 6), so that the protocol can add a field later
without taking a name an extension already uses. A client must in turn ignore fields and kinds it does not know: the
editor ignores any reply kind it was not written for.

## Several views, one engine

One engine has one `Graph` and so one cache. Everything that talks to it shares the cache: a second view that asks for
the same document finds the nodes already built.

The cache gives back the same result object, and a view mesh leaves it as it was: the exact shell it is built from works on
copies of the result's surfaces (#220). So a later request that finds a result in the cache gets the same analysis and view
meshes as the first request, whichever view or client asks. `test/testEngineViews.cjs` checks this with two views of one
client on `editor/samples/wall-bracket.graph.json#bracket` and `test/fixtures/export-open/N-stacked-rings.graph.json#solid`:
the second view builds 0 nodes, and both views get the baseline's bytes. (Until #220 the shell wrote its edges' ends into
the result's surfaces, and the second view's analysis mesh was another.)

Superseding is per connection and per view. A connection is one port: `Engine.serve( port, engine )` can be called for
several ports with the same engine, as two components of a page, or two pages of a shared worker, share one worker. Two
clients that both name a view `"main"` do not stop each other. Within one client, the views have ids that are unique
(opening a second view of the same name fails; close the first). `EngineClient.local( engine )` with the same engine
for several clients is the in-process version.

## Versions

`ENGINE_PROTOCOL` (2) names the version of the protocol. A page, a worker and a Node script that talk to each other agree
on it. A field or a kind only added keeps the version; a change that removes or renames a field or a kind raises it. A
client keeps working with a later engine of the same version that adds fields, because it ignores what it does not know.

Version 2 (#194, PR 3) removed the flat mesh fields (`pos`, `idx`, `face`, `names`, `normal`) from the result, refine and
part replies: their mesh is the glTF `scene` alone (see "Replies"). Version 1 added `scene` and `sceneError` beside them.

The wire values of #175 (`Graph.values`) arrived as a new field, `values`, on the result and shelf replies, with
`ENGINE_PROTOCOL` unchanged.

The fingerprints of #315 arrived the same way, with `ENGINE_PROTOCOL` still 2: `have` on the evaluate request, `fingerprint`
on every mesh reply, and `parts` on the shelf reply, each only added. A client that does not send `have` gets every scene
as before. The three names are now in `PROTOCOL_FIELDS`, so a request extra of one of those names, which an older engine
echoed, is refused.

The quality profiles of #476 added `task` and `quality` to the evaluate and export requests, and `task` to the replies of
a request that names one, with `ENGINE_PROTOCOL` unchanged.

The preview request of #650 (slice 4) added the `preview` kind, its reply and the `tree` field, only added, with
`ENGINE_PROTOCOL` unchanged; `tree` is in `PROTOCOL_FIELDS`, so a request extra of that name is refused. Slice 7e added `afresh` to the preview request, only added, with `ENGINE_PROTOCOL` unchanged: before it, the field
was an extra, copied into the reply and not read.

## Known limits

* **One engine is one thread.** The engine runs one `Graph` evaluation at a time, and other requests are taken between
  stages. Several workers, each with an engine, run in parallel but do not share a cache.
* **A running evaluation is not interrupted.** Superseding stops the work between stages, never inside a `Graph`
  evaluation, so a long Boolean finishes before a newer request starts.
* **Documents carry their components.** A document that uses a component by path needs an engine made with `resolve`;
  without it the evaluation fails with "nothing was given to resolve components". In Node the resolver is the script's to
  write (see the limit of `examples/engine.mjs` under "In Node").
* **Profiles do not skip the exact build.** `exact` is in the profiles and is checked, but the engine builds the exact
  part for every request; a client reads `exact` and `pacing` to decide when to ask. `budget` is read by nothing yet
  (#481).
* **Exports are STL only for now.** STEP, from `src/io`, can follow as another `format`.
* **Extras are copied onto every reply.** Keep them small: a document in an extra is sent back on every reply.
* **View ids are unique per client.** Opening a view whose id is open on the same client throws.
* **Mesh digests compare little-endian bytes.** The editor's baseline and `examples/engine.mjs` hash the bytes of the typed
  arrays, which are little-endian on every platform the library runs on today.
* **The engine keeps the scenes it sent.** Each view of each connection keeps the analysis and view scenes of the outputs
  of its latest document (`KeptScenes`, one entry per output), so that an edit does not build again an output it left
  unchanged. A kept scene is taken only when its trace verifies: the result is the same object from the graph's cache
  (its node, inputs and upstream results unchanged), and for a lattice output also the same lattice object (its scene is
  the lattice's own mesh, and the model keeps the solid it fills across an edit of the lattice alone), with the same
  output name, face names, looks and mesh settings, and its surfaces bit for bit as they were when the scene was built (a
  guard: nothing moves them in place since #220, when the exact shell moved some control points and the scene was then
  built once more). The trace does not cover the faces' trim loops (`f.loops`), the result's mesh (`R.mesh`) or its
  corner parameters (`R.cornerUV`), which the scene is also built from: nothing changes them once the result is made, and
  a change that did would have to add them to the trace. Reuse is decided by checking these, not
  by a flag set when something changes: the verifying traces of Mokhov, Mitchell and Peyton Jones, "Build Systems à la
  Carte", ICFP 2018. Each kept scene carries the fingerprint of its bytes (#315), computed once when it is built. What is sent is a copy, so the transfer never detaches what is kept;
  copying the pottery shelf's 146 scenes (217 MB) takes 0.56 to 0.89 s in Node, about what `Parts.of` alone takes to build
  them (0.52 to 0.58 s, the same bytes to allocate), and far less than building them from the results (their exact corner
  normals alone are 19 s of an edit). The memory is the bytes of those scenes, on top of the graph's cache: 217 MB for
  the pottery shelf's 73 outputs, about a sixth of what the page uploads for them. An output that leaves the document is let go at the
  view's next request; a view's scenes stay until its connection goes, even after the view is closed.
* **verb's async methods compute on the calling thread.** `NurbsCurve.pointAsync` and its siblings still return promises,
  but there is no worker pool behind them: whole documents go off the main thread through the engine, single curve
  and surface functions do not.
