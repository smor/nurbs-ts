// Evaluate a document from Node through the engine protocol, with the engine in a worker thread: the same requests and
// replies the editor's worker serves (src/engine), over a MessageChannel instead of a browser Worker.
//
//   npm run build
//   node examples/engine.mjs <document.graph.json> [--output <name>]... [--stl <dir>]
//
// For each output asked for (all of the document's outputs when none is named) it prints, as one JSON object keyed by the
// output's name: `analysis` and `view` (the first 16 hex characters of the SHA-256 of the analysis mesh and of the view
// mesh, each read from its reply's glTF scene with `Scenes.parts`: the little-endian bytes of POSITION, NORMAL, the face of
// each vertex, the index and every corner's exact normal, then the names as JSON in UTF-8), `volume`, `verdict`,
// `reasons` and `looks` (the SHA-256 of their JSON, or null). With `--stl <dir>` it also asks for the STL file of each
// output and writes `<dir>/<output>.stl`; the record then has `stl`, the path.
//
// A component given by path (`"use": "crank.graph.json"`) is read from the directory of the document; one used from a
// component's document is read from the directory of that component's own `use` (one level below the document: a
// limit of this example's `resolve`, which keeps no more than the path a component was named by).
//
// An unreadable file, a refused request or an output that fails prints the error on stderr and ends with exit code 1;
// the client and the worker are closed in every case.

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join, resolve as resolvePath } from "node:path";
import { Worker, MessageChannel, isMainThread, workerData } from "node:worker_threads";
import { Engine, EngineClient, Scenes } from "../dist/index.js";

const readJson = file => JSON.parse(readFileSync(file, "utf8"));

// the first 16 hex characters of the SHA-256 of the byte chunks
const sha = chunks => {
  const h = createHash("sha256");
  for (const c of chunks) h.update(c);
  return h.digest("hex").slice(0, 16);
};
const bytes = a => Buffer.from(a.buffer, a.byteOffset, a.byteLength);
// a reply's mesh is its one-part scene (the engine sends no flat mesh since ENGINE_PROTOCOL 2)
const meshDigest = reply => {
  const [p] = Scenes.parts(reply.scene), v = p.vertices;
  return sha([bytes(v.position), bytes(v.normal), bytes(v.face), bytes(p.index), bytes(p.cornerNormals ?? new Float32Array(0)), Buffer.from(JSON.stringify(p.names), "utf8")]);
};
const looksDigest = looks => looks == null ? null : sha([Buffer.from(JSON.stringify(looks), "utf8")]);

function parse(args) {
  const o = { file: null, outputs: [], stl: null };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a == "--output" || a == "--stl") {
      if (i + 1 >= args.length) throw new Error(`${a} needs a value`);
      if (a == "--output") o.outputs.push(args[++i]); else o.stl = args[++i];
    } else if (a.startsWith("--") || o.file != null) throw new Error(`unexpected argument "${a}"`);
    else o.file = a;
  }
  if (o.file == null) throw new Error("usage: node examples/engine.mjs <document.graph.json> [--output <name>]... [--stl <dir>]");
  return o;
}

async function main(args) {
  let client = null, worker = null;
  try {
    const o = parse(args);
    const doc = readJson(o.file);
    const names = o.outputs.length > 0 ? o.outputs : Object.keys(doc.outputs ?? {});
    if (names.length == 0) throw new Error(`${o.file} has no outputs`);

    const { port1, port2 } = new MessageChannel();
    worker = new Worker(new URL(import.meta.url), { workerData: { port: port2, file: o.file }, transferList: [port2] });
    // a worker that dies would leave a request waiting for ever: its end is a failure of the request
    const dead = new Promise((_, fail) => {
      worker.once("error", fail);
      worker.once("exit", code => fail(new Error(`the engine's worker exited (code ${code})`)));
    });
    dead.catch(() => {});
    client = new EngineClient(port1);
    const view = client.view();
    if (o.stl != null) mkdirSync(o.stl, { recursive: true });

    const records = {};
    let failed = false;
    for (const output of names) {
      const replies = await Promise.race([view.run({ doc, output }), dead]);
      const refused = replies.find(r => r.kind == "refused");
      const result = replies.find(r => r.kind == "result");
      if (refused != null || result == null || !result.ok) {
        console.error(`${output}: ${refused != null ? refused.error : result == null ? "no result reply" : result.error}`);
        failed = true;
        continue;
      }
      const refine = replies.find(r => r.kind == "refine");
      records[output] = {
        analysis: meshDigest(result),
        view: refine == null ? null : meshDigest(refine),
        volume: result.volume,
        verdict: result.verdict.kind,
        reasons: result.verdict.reasons,
        looks: looksDigest(result.looks),
      };
      if (o.stl != null) {
        const file = await Promise.race([client.export({ doc, output, format: "stl", name: output }), dead]);
        if (file.kind != "file" || !file.ok) {
          console.error(`${output}: ${file.error ?? "no file"}`);
          failed = true;
          continue;
        }
        const path = join(o.stl, output + ".stl");
        writeFileSync(path, Buffer.from(file.data));
        records[output].stl = path;
      }
    }
    process.stdout.write(JSON.stringify(records, null, 1) + "\n");
    return failed ? 1 : 0;
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    return 1;
  } finally {
    // the client closes the port; the worker is ended, so the script never hangs
    client?.close();
    await worker?.terminate();
  }
}

// the main thread runs the script; in the worker, the same file serves the engine
if (isMainThread) {
  process.exitCode = await main(process.argv.slice(2));
} else {
  // an engine on the port the main thread gave it, reading components next to the top document
  const top = dirname(resolvePath(workerData.file));
  const resolve = (use, from) => readJson(resolvePath(top, from == null ? "." : dirname(from), use));
  Engine.serve(workerData.port, new Engine({ resolve }));
}
