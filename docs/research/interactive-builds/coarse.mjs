// Prototype measurement: the same exact Boolean on operands whose face grids (`divs`: the search grid of the
// intersections, their step, and the result's own mesh) are scaled by k. One process, JIT warmed by a full build first.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
const [root, file, ks, output] = process.argv.slice(2);
const imp = p => import(join(root, 'dist', p));
const { Graph } = await imp('index.js');
const { BrepBoolean } = await imp('solid/BrepBoolean.js');
const { BrepSolid } = await imp('solid/Brep.js');
const doc = JSON.parse(readFileSync(file, 'utf8'));
const resolve = (use) => JSON.parse(readFileSync(join(dirname(file), use), 'utf8'));
let k = 1;
const evaluate = BrepBoolean.evaluate;
BrepBoolean.evaluate = function (solids, expr, options) {
	if (k === 1) return evaluate.call(this, solids, expr, options);
	const coarse = solids.map(s => { const c = new BrepSolid(s.faces.map(f => ({ ...f, divs: [Math.max(2, Math.round(f.divs[0] * k)), Math.max(3, Math.round(f.divs[1] * k))] }))); c.edges = s.edges; c.boundary = s.boundary; return c; });
	return evaluate.call(this, coarse, expr, options);
};
new Graph().evaluate(doc, { output, resolve });
const out = [];
for (const x of ks.split(',').map(Number)) {
	k = x; const g = new Graph(); const t0 = performance.now();
	try {
		const r = g.evaluate(doc, { output, resolve }); const ms = performance.now() - t0; const c = r.result.mesh.checkClosedManifold();
		out.push({ k, ms: Math.round(ms), volume: r.result.report.volume, triangles: r.result.mesh.triangles.length, faces: r.faceNames.length, closed: c.closedManifold, genus: c.genus, verdict: r.verdict.kind });
	} catch (e) { out.push({ k, ms: Math.round(performance.now() - t0), error: String(e.message).slice(0, 200) }); }
}
console.log(JSON.stringify(out));
