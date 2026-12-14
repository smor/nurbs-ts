# Request to smor/507: to open after #221 and #227 merge

The owner's decision on #193 (2026-12-01, issuecomment-7315420039):
* **When:** opened after the merge.
* **Label:** no label from the agent. The owner adds `request` in smor/507 before it is opened.
* **Acceptance:** a sentinel probe on 507's linked local build.
* **Scope:** what 507's kernel route reads is a prerequisite (#227), not a follow-up.
* **Opening condition:** both smor/nurbs-ts#221 and smor/nurbs-ts#227 are merged into main.

ENG-09 stays open until the probe passes on the build 507 uses.

*Updated on 2026-12-13* (CodeRabbit's review of #361): the protocol is `ENGINE_PROTOCOL` 2 since #194, so the mesh
travels as the glTF `scene` and the digest follows `examples/engine.mjs` as it is now; ENG-09, #227 and this request
are milestone 3's (the owner, 2026-12-03 and 2026-12-10, #227), and milestone 1 closes on nurbs-ts's own tests.

Title: `Build 507's parts through the nurbs-ts engine (request from smor/nurbs-ts#193)`

---

## Seen
nurbs-ts moved graph evaluation out of its editor into an engine module with a typed message protocol (smor/nurbs-ts#193, merged with smor/nurbs-ts#221). It is exported from `nurbs-ts` and described in `docs/engine.md`:

- **`Engine`** evaluates a request and sends replies. It owns one `Graph`, and so one content-hash cache.
  `Engine.serve( port, engine? )` serves it on a worker's global scope or on a `MessagePort`.
  `new Engine( { resolve } )` takes a component resolver, as `Graph` does.
- **`EngineClient`** is the caller's side:
  - `new EngineClient( port )`, or `EngineClient.local()` for an engine in the same thread;
  - `client.view( id? )`, whose view has `evaluate`, `run` (resolves with the replies of one request) and `listen`;
  - `client.export( ... )` and `client.close()`.
- **Protocol types** are in `src/engine/Protocol.ts`. `ENGINE_PROTOCOL` is 2, and `PROTOCOL_FIELDS` lists the
  reserved names. Since version 2 (#194) the `result`, `refine` and `part` replies carry their mesh as a one-part glTF
  `scene` alone; the flat `pos`, `idx`, `face`, `names` and `normal` fields are gone (`docs/scene.md`).
- **`examples/engine.mjs`** evaluates a document from Node through the same protocol, in a `node:worker_threads` worker.

smor/nurbs-ts#227, merged before this request, makes the engine carry what 507's kernel route reads today. All of it
is additive optional fields on protocol 2:
- the full verdict (`unproven`, `defects`, `notes`, `checks`);
- a `certify` flag on the request;
- `makeable` with its wall data;
- STEP as an export format;
- the print mesh as arrays.

The editor already runs on the engine. Byte equality with the editor's old worker is recorded for 32 fixture keys,
including 507's fixtures A to E.

Today 507 judges and prints a part by compiling its graph and calling
`new Graph().evaluate( model, { mesh : 'print' } )` in a child process with a timeout
(`packages/movement/src/kernel-worker.mjs`, `kernel-verdict.ts`). It does not go through the engine.

## Why
507 building its parts through the engine package is part of the test that closes milestone 3 of nurbs-ts,
"Customize and exchange" (`docs/roadmap.md`; moved out of milestone 1 on 3 December 2026 and into milestone 3 on
10 December, #227). Milestone 1 closes on nurbs-ts's own tests. One engine gives 507 what the editor has: analysis and view meshes, persistent face names,
verdicts, node states with the failing node, a shared cache and exports. It also lets 507 add its own fields to a
request, which the engine echoes untouched, instead of forking.

## Wanted
1. **Route parts through the engine.** 507's kernel route (the evaluator that `check` and `fab` share) gets
   everything it reads today from an `EngineClient`, at a nurbs-ts build containing smor/nurbs-ts#221 and #227.
   - The engine runs in a worker or process 507 can kill on its timeout, as `examples/engine.mjs` does with
     `Engine.serve( port, new Engine( { resolve } ) )`.
   - `EngineClient.local()` computes on the calling thread, so it can't replace the child process.
2. **507's own fields** carry a prefix (for example `x507job`) and come back on `result`, `refine` and `done`. Names in
   `PROTOCOL_FIELDS` are reserved.
3. **Prerequisites, all merged in nurbs-ts before this request was opened** (smor/nurbs-ts#227):
   - the full verdict (`kind`, `reasons`, `unproven`, `defects`, `notes`, `checks`) on `result`;
   - a `certify` flag on the evaluate request, for the re-run an unproven part gets today;
   - `makeable` with its wall data;
   - STEP as an export format (`format : "step"`), byte-equal to `Step.write`;
   - the print mesh as arrays, not only as STL bytes.

   If the route reads anything else, it goes back to smor/nurbs-ts as a `request` issue before this one closes, never
   into a fork.
4. **Known limits** (written in `docs/engine.md`):
   - **#220:** building a result's view mesh changes its analysis mesh. A cache hit after any view mesh gives other
     analysis bytes, so the probe compares analysis digests from a fresh engine, one request per document.
   - verb's `...Async` methods compute on the calling thread.
   - A running evaluation is not interrupted. Superseding stops work between stages only.
   - 507/D `one-by-one-4` and `one-by-one-6` have 4 open edges (smor/nurbs-ts#66).

## Tests
A sentinel probe in 507 (`sentinels/probes/engine-parts.mjs`, with an entry in `sentinels/waiting.json` that watches
smor/nurbs-ts#193) runs 507's kernel route for every part that route covers.

**Every field the route reads today** is compared with the same document evaluated directly by
`new Graph().evaluate( model, { mesh : 'print' } )`. That is:
* verdict kind, reasons, unproven, defects, notes and checks;
* the certified verdict for parts that need certification;
* makeable and wall data;
* the STEP bytes;
* the print mesh arrays;
* the volume;
* the analysis-mesh digest (from a fresh engine, see #220).

**The digest** is the one `examples/engine.mjs` prints: the first 16 hex characters of the SHA-256 of the reply's
one scene part, in this order: the little-endian `position`, `normal` and `face` vertex buffers, the `index` buffer,
the `cornerNormals` buffer (empty when the part has none), then the JSON of `names` as UTF-8.

**Engine check:** the probe fails when the route did not go through the engine, for example when its record carries
no `ENGINE_PROTOCOL` value.

**Time limit:** 507 chooses how the probe fits the 90 s limit of `docs/sentinels.md`.

## Acceptance
On 507's main, with the nurbs-ts checkout that 507 links pulled and built at a commit containing smor/nurbs-ts#221
and #227: `pnpm 507 sentinels` reports the task `engine-parts` as **ready**. nurbs-ts ticks ENG-09 only when this
passes on the build 507 uses. A closed issue is only a heads-up.

## Size
small (one pull request in 507): the prerequisites are already in nurbs-ts.
