# 01-10 checkpoint: the request to smor/507 (waiting for the owner)

Prepared on 2026-12-01 by a read-only run. Nothing has been opened, commented, labelled or pushed.

## Facts that change the plan's draft

1. **507 pins no nurbs-ts commit.** It links the kernel as a local checkout (`link:../../../nurbs-ts`, 507 issue #39):
   "a fix counts once it is pulled, built and probed". The acceptance below is therefore a **sentinel probe** run
   against 507's linked local build, not "the pinned commit":
   * the probe lives at `sentinels/probes/<file>.mjs`, with an entry in `sentinels/waiting.json`;
   * its shape is `export default (K, { root, kernel }) => false | "why ready"`;
   * it runs in a child process, where a hang of 90 s counts as not ready;
   * `pnpm 507 sentinels` runs it.
2. **smor/507 has no `request` label.** It has the GitHub defaults plus `ready-for-agent`, `blocked` and `needs-author`.
3. **The engine doesn't carry everything 507's kernel route uses today.** 507's `kernel-worker.mjs` reads the following
   from `new Graph().evaluate( model, { mesh : 'print' } )`:
   * `verdict.kind`, `reasons`, `unproven`, `defects`, `notes` and `checks`;
   * `makeable` and wall data;
   * the print mesh as arrays;
   * `Step.write`;
   * a `certify` re-run.

   The engine carries `verdict { kind, reasons }`, `volume` and STL bytes. There is no certify, unproven, defects,
   checks, makeable or STEP in `src/engine`.
4. **`examples/engine.mjs` resolves components only one directory level deep.** Deeper parts need
   `new Engine( { resolve } )` with 507's own resolver.
5. **The engine never interrupts a running evaluation.** 507's timeout, which kills a child process, needs a process
   or worker it can kill.

## Your choice (plan 01-10, Task 1)

| Option | What happens | For | Against |
|---|---|---|---|
| `open-now` | The agent opens the issue in smor/507 (no label created), comments the URL on #193, and saves the text as `01-507-REQUEST.md` | 507 can start at once, and the waiting is written down today | The engine's API may still change in the review of #221 |
| `after-merge` | The text is saved, and #193 gets a comment: to be opened when #221 merges | 507 builds against nurbs-ts main | ENG-09 waits longer |
| `owner-opens` | The text is saved, #193 gets a comment, and you open it in smor/507 | You word and time it | The link reaches #193 only when you give it |

Questions that change the text:
* **(a) Label:** open without a `request` label, or will you add it?
* **(b) Acceptance:** is it a sentinel probe on 507's linked local build, rather than "the pinned commit"?
* **(c) Probe scope:** does the probe cover only today's fields (verdict kind, reasons, volume, analysis digest, STL),
  with the rest as follow-up requests to nurbs-ts? Or does the whole request wait for them? The draft says the first.

In every case ENG-09 stays unchecked until 507's probe passes. Criteria 1 to 4 of phase 1 are met.

## Draft request (for smor/507)

Title: `Build 507's parts through the nurbs-ts engine (request from smor/nurbs-ts#193)`

---

## Seen
On 2026-12-01, nurbs-ts moved graph evaluation out of its editor into an engine module with a typed message
protocol: smor/nurbs-ts#193, pull request smor/nurbs-ts#221, branch `claude/193-engine-package`. It is not merged yet
as of this writing. It is exported from `nurbs-ts` and described in `docs/engine.md` on that branch:

- **`Engine`** evaluates a request and sends replies. It owns one `Graph`, and so one content-hash cache.
  `Engine.serve( port, engine? )` serves it on a worker's global scope or on a `MessagePort`.
  `new Engine( { resolve } )` takes a component resolver, as `Graph` does.
- **`EngineClient`** is the caller's side:
  - `new EngineClient( port )`, or `EngineClient.local()` for an engine in the same thread;
  - `client.view( id? )`, whose view has `evaluate`, `run` (resolves with the replies of one request) and `listen`;
  - `client.export( ... )` and `client.close()`.
- **Protocol types** (`src/engine/Protocol.ts`): `EvaluateRequest`, `ExportRequest`, `ResultReply`, `RefineReply`,
  `PartReply`, `ShelfReply`, `DoneReply`, `FileReply`, `RefusedReply` and `EnginePort`. `ENGINE_PROTOCOL` is 1, and
  `PROTOCOL_FIELDS` lists the reserved field names.
- **`examples/engine.mjs`** evaluates a document from Node through the same protocol, with the engine in a
  `node:worker_threads` worker: `node examples/engine.mjs <document.graph.json> [--output <name>]... [--stl <dir>]`.

The editor already runs on it. Byte equality with the editor's old worker is recorded for 32 fixture keys, including
507's fixtures A to E (`test/fixtures/engine-meshes.json`). The gate on the PR's tree is 912 passing.

On 507's main today, 507 judges and prints a part by compiling its graph and calling
`new Graph().evaluate( model, { mesh : 'print' } )` in a child process with a timeout
(`packages/movement/src/kernel-worker.mjs`, `kernel-verdict.ts`). It does not go through the engine.

## Why
Milestone 1 of nurbs-ts, "One engine, one view", closes when 507 builds its parts through the engine package
(`docs/roadmap.md`). One engine gives 507 what the editor has:
- analysis and view meshes, persistent face names and verdicts;
- node states with the failing node;
- a shared cache and STL export;
- its own fields on a request, echoed untouched, instead of a fork.

## Wanted
1. **Route parts through the engine.** 507's kernel route (the evaluator that `check` and `fab` share) gets a part's
   verdict, reasons, volume and print mesh from an `EngineClient`, at a nurbs-ts build that contains `src/engine`.
   - The engine runs in a worker or process 507 can kill on its timeout, as `examples/engine.mjs` does with
     `Engine.serve( port, new Engine( { resolve } ) )`.
   - A part is evaluated with `view.run( { doc, output } )`, and its print mesh comes from
     `client.export( { doc, output, format : "stl" } )`.
   - `EngineClient.local()` computes on the calling thread, so it can't replace the child process.
2. **507's own fields.** They carry a prefix (for example `x507job`) and come back on `result`, `refine` and `done`.
   Names in `PROTOCOL_FIELDS` are reserved.
3. **Gaps go back to nurbs-ts.** Whatever 507's route needs and the engine doesn't carry goes back to smor/nurbs-ts as
   a `request` issue, not into a fork. As far as nurbs-ts can see today, that is:
   - the `certify` re-run of an unproven part;
   - `verdict.unproven`, `defects`, `notes` and `checks`;
   - `Makeable` and the wall result;
   - STEP;
   - the print mesh as arrays.

   507 says which of these it needs, with a part for each.
4. **Known limits** (written in `docs/engine.md`):
   - **#220:** building a result's view mesh changes its analysis mesh. A cache hit after any view mesh gives other
     analysis bytes, so the probe compares the analysis digest from a fresh engine, one request per document.
   - verb's `...Async` methods compute on the calling thread.
   - A running evaluation is not interrupted.
   - 507/D `one-by-one-4` and `one-by-one-6` have 4 open edges (smor/nurbs-ts#66).

## Tests
A sentinel probe in 507 (`sentinels/probes/engine-parts.mjs`, with an entry in `sentinels/waiting.json` that watches
smor/nurbs-ts#193) runs 507's own kernel route for every part that route covers.
- **Against what:** for each part, it compares the route's verdict kind, volume and analysis-mesh digest with the same
  document evaluated by `node examples/engine.mjs <document> --output <part>`. Components nested deeper than one level
  use `new Engine( { resolve } )` with 507's own resolver.
- **The digest:** the first 16 hex characters of the SHA-256 of the little-endian `pos`, `idx`, `face` and `normal`
  buffers, then the JSON of `names`.
- **Engine check:** the probe also fails when the route did not go through the engine.
- **Time limit:** 507 chooses how the probe fits the 90 s limit.

## Acceptance
On 507's main, with the nurbs-ts checkout that 507 links pulled and built at a commit containing `src/engine`:
`pnpm 507 sentinels` reports the task `engine-parts` as **ready**. nurbs-ts ticks ENG-09 only when this passes on
the build 507 uses. A closed issue is only a heads-up.

## Size
small (one pull request in 507), unless the gaps in "Wanted" 3 first need work in nurbs-ts. Those come back as their
own `request` issues.
