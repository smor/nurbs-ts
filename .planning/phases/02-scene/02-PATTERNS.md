# Phase 2: Scene - Pattern Map

**Mapped:** 2026-12-10
**Source read:** `origin/main` @ 8f7c34a (all paths repo-relative, as on main; all analogs are git-tracked source)
**Files analyzed:** 17 new/modified
**Analogs found:** 15 / 17 (no analog: reliable headless screenshots, the stand-alone viewer's offline 3D)

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match |
|---|---|---|---|---|
| `src/view/Scene.ts` (new; types + build + pack/unpack + save/load) | model/utility (plain data) | transform | `src/view/Inspect.ts` (`View`) + `src/engine/Meshes.ts` (`PackedMesh`) | role-match |
| `src/index.ts` (export Scene) | config | n/a | existing re-exports of `Inspect`, `Meshes` | exact |
| `docs/packages.md`, `scripts/check-layers.mjs` | config/doc | n/a | the `view` and `engine` rows (see Layers) | exact |
| `schema/scene.v1.schema.json` (optional, SCN-06) | schema | n/a | `schema/graph.v2.schema.json`, `scripts/schema.mjs` | role-match |
| `test/testScene.cjs` (round trip, no-copy, passthrough, layers) | test | transform | `test/testInspect.cjs`, `test/testEngine.cjs` | role-match |
| `test/support/engineHash.cjs` (maybe extend with scene digest) | test util | batch | itself | exact |
| `src/engine/Protocol.ts` (scene on replies; add field names to `PROTOCOL_FIELDS`) | model | request-response | itself (`MeshArrays`, `PartReply`) | exact |
| `src/engine/Engine.ts`, `Meshes.ts`, `Client.ts` | service | request-response, event-driven | themselves | exact |
| `test/testEngine.cjs` additions (scene emitted; buffers transferred) | test | request-response | its fixture-hash test | exact |
| `editor/main.tsx` (`toGeometry`, pick, parts) | component | request-response | itself | exact |
| `editor/looks.ts`, `editor/previews.ts` | component | transform | themselves (looks arrive as `Look`) | exact |
| `viewer/worker.ts` (`pack`), `viewer/main.ts` (`show`) | service/component | request-response | themselves | exact |
| `scripts/check-page/data.mjs`, `build.mjs`, `page.html`, `docs/check-pages.md` | utility/config | batch | themselves | exact |
| `scripts/check-page/scene-viewer.html` (stand-alone, no nurbs-ts) | component | file-I/O | none (closest: `scripts/check-page/page.html`) | partial |
| headless screenshot + timing script (`scripts/...`) | utility | batch | none | none |

## Pattern Assignments

### `src/view/Scene.ts` (plain-data scene)

**Analog 1:** `src/view/Inspect.ts` lines 12-58 (`View`, `ViewLayer`, `ViewItem`; the scene extends `View`, D-13). Header comment line 12-16 states "plain arrays, no rendering library".
```ts
export type LayerKind = "points" | "lines" | "mesh";
export interface ViewLayer { name; kind; color; visible; positions : Array<number>; indices? ; normals? ; pick? ; fields? ; itemColors? ; dashed? }
export type IndexedLayer = ViewLayer & { indices : Array<number> };
export interface View { title; kind : "curve"|"surface"|"brep"|"mesh"; layers; items; facts }
```
Note `View` uses `Array<number>`; the scene must carry typed arrays (SCN-02), so it is `extends`/wraps `View` with the large arrays replaced by buffer views, not a change to `View` (the viewer/Inspect tests read `Array<number>`: `test/testInspect.cjs` e.g. `layer(v,'Control points').positions.length`).

**Analog 2 (the arrays to carry):** `src/engine/Meshes.ts` lines 14-25, 53-86 (`PackedMesh`: `pos` Float32 x3, `idx` Uint32 x3, `face` Uint32 one per triangle, `names` per-part list, `normal` Float32 9 per triangle, `transfer` list). This already is D-11/D-12: a per-part names list, one index per triangle, exact normals (0,0,0 where none).
```ts
return { pos, idx, face, names, normal, transfer : [pos.buffer, idx.buffer, face.buffer, normal.buffer] as Array<ArrayBuffer> };
```
Dedup of names: `Meshes.ts` 77-84 (`Map<string, number>`).

**Imports/style (Inspect.ts 1-11):** relative `.js` suffix imports, `import type` where only types (`Meshes.ts` 1-5). Class with only `public static` members naming the class, never `this` (`Meshes.ts` doc line 28-31). Tabs vs spaces: `src/` uses 4 spaces, spaces inside parentheses `f( x )`, `==` not `===`, TSDoc on public API with `/** */`. No `Math.random`; use `Fdlibm.hypot` not `Math.hypot` in `src/` (Meshes.ts uses it).

**Where it may sit (layers):** `scripts/check-layers.mjs` lines 14-27: `view : ["core","eval","solid"]`, `engine : ["core","eval","solid","model"]`. The scene must be imported by `engine` (D-17) AND be framework-free. `engine` may not import `view`. Options for the planner:
1. Put it in `src/view/Scene.ts` and widen `engine : [..., "view"]` (needs a note in `docs/packages.md`; "widening one needs a note", AGENTS.md ratchets), or
2. Put the pure-data types/pack in a layer both may use (`core`, `view` cannot be imported by `engine` today) and keep builders in `view`/`engine`. Narrowest change: scene types + pack/unpack in `src/core/` or a new folder with `ALLOWED` entry `[]` and both `view` and `engine` allowed to import it.
Mesh files (`TriMesh`, `MeshBVH`, `Makeable`) must stay NURBS-independent (check-layers MESH list); do not import Scene from them. D-09 ("imports no framework") is a gate `npm run layers` already runs: non-relative imports (three, react) are NOT checked by the script (line 39 `if (!spec.startsWith( "." )) continue;`), so D-09 needs a small addition (e.g. forbid `three`/`react` specifiers in the scene file) or a test; own this in the plan.

**Passthrough (SCN-03):** analog is the engine's extras echo: `src/engine/Protocol.ts` lines 11-17 (`Extras`), 213-220 (`PROTOCOL_FIELDS`, "an extension field should carry a prefix"), `Engine.ts` 107-108 `send( { ...extras, ...reply }, transfer )`. Copy: keep unknown keys via `{ ...extras, ...known }` and refuse/ignore collisions with the known-field list.

### `src/engine/Protocol.ts`, `Engine.ts`, `Meshes.ts`, `Client.ts`

**Analog:** themselves. Current replies carry mesh arrays flat (`MeshArrays`, Protocol 33-39; `ResultReply ... & MeshArrays`, `RefineReply`, `PartReply`). Keep every field the apps read (CONTEXT discretion), add scene next to it. Reply emission excerpts:
```ts
// Engine.ts 180
if (v != null) say( { kind : "refine", view, seq, refine : true, pos : v.pos, idx : v.idx, face : v.face, names : v.names, normal : v.normal, deviation : v.deviation }, v.transfer );
// Engine.ts 215 (shelf part)
say( { kind : "part", view, seq, part : name, pos : a.pos, ... looks : looksOf( r ) }, a.transfer );
// Engine.ts 174: result reply transfer list
[...a.transfer, ...buffersOf( found.values )]
```
Every new field name must be added to `PROTOCOL_FIELDS` (Protocol 213-220; Engine refuses requests whose extras collide). Adding a field does not bump `ENGINE_PROTOCOL` (line 8).

**Transfer today (D-08):** worker side: `EnginePort.postMessage( message, transfer : Array<ArrayBuffer> )` (Protocol 232-234); `Engine.serve` `port.postMessage( reply, transfer )` (Engine 275); `buffersOf( values )` for preview arrays (Engine ~24). Client posts requests with `[]`. The in-process client copies via `structuredClone( message, { transfer } )` (Client.ts 95-106), which detaches the listed buffers: this is the testable hook for "arrays are transferred, not cloned": after `engine.handle`/`client` the sender's `pos.buffer.byteLength == 0` (detached), or a spy `EnginePort` records the `transfer` list and asserts it contains each large buffer. Existing tests only check the STL `file.data.byteLength` (`test/testEngine.cjs` 190); no test of detachment exists yet, so this is new. Viewer's own worker also transfers: `viewer/worker.ts` 156-168 (`pack` builds the transfer list) and 171-193.

**Looks:** `EngineLook` Protocol 42-47 `{ id, kind, values, faces : Array<string> }` and `looksOf( r )` in Engine. Scene "look" derives from this; editor's `Look` (`editor/looks.ts` 7) is the same shape.

### `test/testScene.cjs` and test additions

**Conventions** (`test/testInspect.cjs` 1-12; `test/testEngine.cjs` 1-30):
```js
var should = require('should');
var lib = require('../dist/index.js');        // the built library is dist/, not build/
var budget = require('./support/budget.cjs');
describe("verb.view.Inspect", function(){
	this.timeout(budget(60000));
	it('a B-rep: one item per trimmed face, each triangle tagged with its face, ...', function(){ ... r.faceOf.length.should.be.equal(r.mesh.triangles.length); });
```
Specs are CommonJS `.cjs` with `var`, tabs, old-style `function`; `should.js` assertions (`.should.equal`, `.eql`, `.be.approximately`); async `it` allowed (`testEngine.cjs` uses `async function`). `@slow` is a suffix on the `it` title (3 s or more; AGENTS.md); budgets via `budget(ms)` (scales x5 under coverage). Under `--parallel` a failing should assertion hangs the gate (#272/#273): run alone with `npx mocha --no-config --no-parallel`. One spec: `npm run build && npx mocha --no-config --timeout 60000 test/testScene.cjs -g "<name>"`. `gate-fast.mjs` picks up any `test/*.cjs`.

**Fixtures hashed and compared (D-05, D-19):** `test/support/engineHash.cjs`: `digest( m )` (lines 36-38) = first 16 hex of SHA-256 over `bytes( pos ), bytes( idx ), bytes( face ), bytes( normal )`, then `JSON.stringify( names )` UTF-8. `FIXTURES`/`KEYS` (54-65) list `*.graph.json` under `test/fixtures/507`, `formats`, `export-open`, `editor/samples`, `editor/samples/ceramics`. `collect( lib, keys, seen )` runs one request per key through `EngineClient.local()` and records `analysis`, `view`, `volume`, `verdict`, `looks`, `stl`. The test compares to `test/fixtures/engine-meshes.json` for every key (`testEngine.cjs` 52-60). For the scene: digest the scene's mesh arrays with the same `digest` and require equality with the baseline, and for the round trip compare `bytes()` of every typed array before/after save-load (bit for bit; NaN/-0 safe because comparing bytes, not values). Do not regenerate `engine-meshes.json`; the header (lines 1-7) says only a deliberate mesh change may.

**Existing test for editor meshes:** `test/testEditorMeshes.cjs` bundles `editor/meshes.ts` (re-exports `Meshes`): keep it passing. Editor tests exist for previews (`testEditorPreviews.cjs`) and worker fields (`test/support/workerFields.cjs`, same looks digest recipe).

### `schema/scene.v1.schema.json` (optional)
**Analog:** `schema/graph.v2.schema.json` + `scripts/schema.mjs` (`npm run schema`, package.json line 34; `./schema/*` exported at line 82). Types in TS also satisfy SCN-06 ("A schema or TypeScript types"). Look at `scripts/schema.mjs` before adding; if schema is generated, extend the generator rather than hand-write.

### `editor/main.tsx` (draws from the scene)

**Receive:** a `Mesh` interface (99-100) `{ pos?, idx?, face?, names?, normal?, refine?, deviation?, looks? }`; replies handled at 164-174: `done` ignored, `part` to `partListener`, `refine` to `refineListener` when `at == seq`, else `listener( r )`. Page state merges refine into result (942): `setResult( r => ({ ...r, ...m }) )`. Keep this shape working while reading from the scene.

**Turn into three.js:** `toGeometry( m )` lines 541-577. Core excerpt to preserve exactly (0-pixel diff, D-02):
```ts
const given = m.normal != null && m.normal.length == idx.length * 3 ? m.normal : null;
// split vertices per (face, vertex): key = face[t] * pos.length + v
g.setAttribute( "position", new THREE.Float32BufferAttribute( p, 3 ) );
g.setIndex( new THREE.BufferAttribute( out, 1 ) );
g.computeVertexNormals();                // then exact normals overwrite where non-zero
g.userData = { face, names : m.names ?? [], vface : Uint32Array.from( vface ), lit : -1 };
```
Fallback when `face` is missing: `toCreasedNormals( g, Math.PI / 6 )` (line 11 import from `three/examples/jsm/utils/BufferGeometryUtils.js`). Pick: lines 671-679 `u.face[hit.faceIndex]` then `u.names![f]`. Use: 712 `dress( t.mesh.geometry, result.looks, t.material, plainLook() )`; shelf: 735. Dispose: `drop` (580).
Looks: `editor/looks.ts` `Look` interface (line 7) and `dress` (GLSL, materials by face names via `faces : Array<string>`). Previews: `editor/previews.ts` `buildPreviews( values : ReadonlyArray<GraphValue>, tokens, resolution )` (292); edges there (`EDGE_PX`, `BOUNDARY_PX`, lines 30-31, geometries 257-273 using `pos`/`idx`). Previews come from `values` in the result reply (Protocol 68-70), not from the mesh; decide whether they ride in the scene or stay as values (they are not in the scene list of #194's first cut).

### `viewer/worker.ts` and `viewer/main.ts`

`viewer/worker.ts` `pack( v : View )` (lines 155-169) turns `Array<number>` layers into typed arrays and builds the `transfer` list; `post( msg, transfer )` 171-193; replies `{ ok, title, kind, facts, layers, items, id, ms, solid }`. Excerpt:
```ts
const pos = new Float32Array( l.positions ), idx = l.indices != null ? new Uint32Array( l.indices ) : null;
const pick = l.pick != null ? new Int32Array( l.pick ) : null;
transfer.push( pos.buffer ); if (idx) transfer.push( idx.buffer ); if (pick) transfer.push( pick.buffer );
```
This is the closest existing "JSON + typed views, transferred" pattern, and the natural place for `Scene.pack` to replace. `viewer/main.ts`: `Layer` interface (line ~12 `pos, idx, pick, nrm, fields`), `ViewMsg` (15), mesh layer unwelded with exact normals (99-112: `l.nrm` per index), `show( r )` builds layers at 225-231, picking via `pickMesh.layer.pick[hit.faceIndex]` (326), items/facts (295-301). Colours by `itemColors`, `fields`.

### Check page (`scripts/check-page/*`, `docs/check-pages.md`)

`build.mjs`: `page( data, texts, template )` replaces `__TITLE__`/`__DATA__` in `page.html` in one pass with replacer functions; data embedded via `scriptJson` (`<` escaped as `<`) in a `<script type="application/json">`, and everything is shown with `textContent`:
```js
const put = { __TITLE__: () => escapeHtml(texts.title || 'Check page'), __DATA__: () => scriptJson({ data, texts }) };
return template.replace(/__TITLE__|__DATA__/g, k => put[k]());
```
CLI: `npm run check-page -- --texts texts.json --out page.html [--before <root>] [--gate-log gate.log] [--data-out data.json] doc.graph.json[:outs]`; refuses dirty tree or stale `dist/` (`data.mjs` `refusal`, 1-30), records commit, optional `--before` worktree of main (docs/check-pages.md "Making one"), measures per fixture volume/genus/face names/view-mesh hash with `Graph.evaluate` (`MESH_STEP` rounding keeps the page small: for the table of D-05 use exact bytes, not rounded). New tables (D-05 per-fixture ✓/✗, D-07 speed, D-02 pixel diff) = new fields in `data.mjs` + rendering in `page.html`. The vase scene download (D-06) can be embedded as base64 data URIs in the page or written next to it (the page is one self-contained HTML, keep that). Each PR of the phase ships its own page (D-01).

### No analog

| File | Why |
|---|---|
| Headless screenshots (D-03) and 0-pixel diff (D-02) | No browser automation in the repo: no puppeteer/playwright dependency, no script. Only mention is prose in `docs/visual-programming.md` line 531 (manual headless Chrome DevTools run) and roadmap line 50/85 (#169 "headless render tests" is open). Needs a new script; adding a dependency "needs a reason in the PR" (AGENTS.md "Dependencies"); a dev-only tool (system Chrome driven via CDP or `--screenshot`, with `--use-angle=swiftshader`/`--enable-unsafe-swiftshader` flags) may avoid a package. Compare the two PNGs by decoded pixels in Node. |
| Edit-to-redraw timing (D-07) | Only `test/support/budget.cjs` (a multiplier on time budgets: `SLOWDOWN = process.env.NODE_V8_COVERAGE ? 5 : 1`) and `performance.now()` for `ms` in replies (`viewer/worker.ts` 193; engine `ms` field). Timing in a browser has to be new: use repeated runs and medians so 5% is signal. Engine-side, the scene building time can be measured around the pack call in-process (Node), which is the deterministic half. |
| Stand-alone scene viewer (D-04) | Nothing loads three.js offline in a single HTML page; `page.html` has no 3D. Closest: `viewer/build.mjs` and `editor/build.mjs` bundle three into single-file apps (inline bundle). The stand-alone page may inline a tiny WebGL/canvas-2D rasteriser (own code, no nurbs-ts), or an inlined three.js bundle; nothing else in the repo does it. It must parse JSON + binary buffer and look up the face name from `face[tri]` -> `names`. |
| glTF-like JSON + binary | None in the repo outside `viewer/worker.ts` pack and `Meshes.stl` (binary STL via `DataView`, little-endian: `Meshes.ts` `stl`, a ready excerpt for explicit-endianness byte layout). Scene file layout: JSON with `buffers : [{ byteLength, uri }]`, `bufferViews : [{ buffer, byteOffset, byteLength }]`, typed `accessors` (glTF); align views to 4 bytes; write little-endian explicitly or assert `Buffer`/platform as `engineHash.cjs` does ("little-endian, as on every machine CI runs"). |

## Shared Patterns

- **Pure, framework-free, worker-safe:** `Meshes.ts` doc (lines 28-31): no DOM, no worker globals, so page, worker and Node run the same code; all members static, detached-safe.
- **Transfer lists:** each producer returns `transfer : Array<ArrayBuffer>` next to its arrays (`PackedMesh.transfer`, viewer `pack`), the sender passes it to `postMessage`. A scene's `buffers` must expose the same list.
- **Typed-array equality by bytes:** `bytes( a ) = Buffer.from( a.buffer, a.byteOffset, a.byteLength )` (`engineHash.cjs` 33).
- **Extras/unknown fields:** `Extras`, `PROTOCOL_FIELDS`, `{ ...extras, ...reply }` (Protocol 11-17, 213-220; Engine 107-108).
- **Ratchets (AGENTS.md):** do not add `eslint-disable`, `as any`, `@ts-ignore`; `Math.random` banned in `src/`; `T | null` for missing values; named tolerances; TSDoc on public API; update `docs/` (`docs/architecture.md`, `docs/packages.md`, `docs/check-pages.md`, an engine doc if present) when layering or behaviour changes.
- **Gate:** `npm run gate:fast` (`layers`, `lint`, `ratchets`, `build`, `scripts/gate-fast.mjs`); the build output is `dist/` (tests require `../dist/index.js`).

## Metadata

**Analog search scope:** `src/view`, `src/engine`, `editor/`, `viewer/`, `test/`, `test/support`, `scripts/`, `schema/`, `docs/`
**Pattern extraction date:** 2026-12-10
