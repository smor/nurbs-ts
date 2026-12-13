// FaceEdges.lines on fresh box results (the edited height changed each time, as the table edits it): its first call on a
// result, a second call on the same result, and where the mesher stands (lines before or after Meshes.analysis).
// Usage: node fe2.mjs <tool root> <root> <n> <order: lines-first|mesh-first>
import path from 'path'; import { pathToFileURL } from 'url';
const [ tool, root, n, ord ] = process.argv.slice(2);
const S = await import(pathToFileURL(path.join(tool, 'scripts/check-page/speed.mjs')).href);
const D = await import(pathToFileURL(path.join(tool, 'scripts/check-page/data.mjs')).href);
const lib = await D.load(root);
const sample = (await S.loadSamples(tool)).find(s => s.title === 'Box less a cone, rounded');
const g = new lib.Graph(), tol = lib.ShellMesher.tolerance(lib.Meshes.DISPLAY).chordal;
const first = [], second = [], mesh = [];
for (let i = 0; i < Number(n); i++) {
	const r = g.evaluate(S.editedDocument(sample.doc, [ 'nodes', 'h', 'in', 'value' ], i + 1), {});
	let t;
	if (ord === 'mesh-first') { t = performance.now(); lib.Meshes.analysis(r); mesh.push(performance.now() - t); }
	process.stdout.write("FE<\n"); t = performance.now(); lib.FaceEdges.lines(r.result, tol); first.push(performance.now() - t); process.stdout.write("FE>\n");
	t = performance.now(); lib.FaceEdges.lines(r.result, tol); second.push(performance.now() - t);
	if (ord !== 'mesh-first') { t = performance.now(); lib.Meshes.analysis(r); mesh.push(performance.now() - t); }
}
const med = a => { const x = [ ...a ].slice(5).sort((p, q) => p - q); return x[x.length >> 1].toFixed(2); };
console.log(ord, 'first call', med(first), 'ms, second call', med(second), 'ms, Meshes.analysis', med(mesh), 'ms');
process.exit(0);
