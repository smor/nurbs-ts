// One process, one cold build: times each stage of a document's build. JSON on stdout.
// node stages.mjs <root> <doc> [output] [--set id=value]... [--warm]  (--warm: a first throwaway build to warm the JIT)
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
const [root, file, ...rest] = process.argv.slice(2);
const lib = await import(join(root, 'dist/index.js'));
const { Graph, Meshes, Parts, ShellMesher } = lib;
const doc = JSON.parse(readFileSync(file, 'utf8'));
const sets = {}; let output, warm = false;
for (let i = 0; i < rest.length; i++) { if (rest[i] === '--set') { const [k, v] = rest[++i].split('='); sets[k] = Number(v); } else if (rest[i] === '--warm') warm = true; else output = rest[i]; }
const withSets = (d, s) => { const c = structuredClone(d); for (const [k, v] of Object.entries(s)) c.nodes[k].in.value = v; return c; };
const resolve = (use) => JSON.parse(readFileSync(join(dirname(file), use), 'utf8'));
const t = f => { const a = performance.now(); const v = f(); return [performance.now() - a, v]; };
if (warm) new Graph().evaluate(withSets(doc, {}), { output, resolve });
const g = new Graph();
const out = { file, output, sets, warm };
const [tEval, r] = t(() => g.evaluate(withSets(doc, sets), { output, resolve }));
out.evaluate = tEval; out.analysisTriangles = r.result.mesh.triangles.length; out.faces = r.faceNames.length; out.volume = r.result.report.volume;
out.closedCheck = t(() => r.result.mesh.checkClosedManifold())[0];
out.packAnalysis = t(() => Meshes.analysis(r))[0];
const [tl, lines] = t(() => Parts.lines(r)); out.lines = tl;
out.sceneAnalysis = t(() => Parts.of('x', r, Meshes.analysis(r), lines))[0];
out.shell = t(() => g.shellOf(r))[0];
out.mesh = {};
for (const [name, T] of [['view', 'view'], ['print', 'print'], ['c0.5a30', { chordal: 0.5, angle: 30 }], ['c1', { chordal: 1 }], ['c0.5', { chordal: 0.5 }], ['c0.1', { chordal: 0.1 }]]) {
	try { const [ms, e] = t(() => g.exportMesh(r, T)); out.mesh[name] = { ms, triangles: e.mesh.triangles.length, deviation: e.deviation }; } catch (e) { out.mesh[name] = { error: String(e.message) }; }
}
const [tv, v] = t(() => Meshes.view(g, r)); out.packView = tv;   // the view mesh is cached above: this is the projection for exact normals
out.sceneView = v == null ? null : t(() => Parts.of('x', r, v, lines))[0];
out.values = t(() => g.values(withSets(doc, sets), { resolve }))[0];
console.log(JSON.stringify(out));
