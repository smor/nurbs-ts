// Prototype measurement of a mesh preview (never the model): the operands' own meshes, as the Boolean already makes them
// (BrepSolid.tessellate, at each face's grid, or coarser by k), combined by manifold-3d (a WebAssembly mesh Boolean,
// a dev dependency of the tests) along the model's own tree of unions, differences and intersections. Compared with the
// exact result's volume and genus. One process; the wasm module is loaded before timing; each timing is the median of 5.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
const [root, file, output] = process.argv.slice(2);
const imp = p => import(join(root, 'dist', p));
const { Graph } = await imp('index.js');
const { BrepBoolean } = await imp('solid/BrepBoolean.js');
const { BrepSolid } = await imp('solid/Brep.js');
const Module = (await import(join(root, 'node_modules/manifold-3d/manifold.js'))).default;
const wasm = await Module(); wasm.setup();
const { Manifold, Mesh } = wasm;
const doc = JSON.parse(readFileSync(file, 'utf8'));
const resolve = (use) => JSON.parse(readFileSync(join(dirname(file), use), 'utf8'));
let captured = null;
const evaluate = BrepBoolean.evaluate;
BrepBoolean.evaluate = function (solids, expr, options) { captured = { solids, expr }; return evaluate.call(this, solids, expr, options); };
const r = new Graph().evaluate(doc, { output, resolve });
const { solids, expr } = captured;
// the model's tree of Booleans over the leaves, in the leaves' order (a transform's leaves are its operand's, moved already)
const F = r.model.features;
const build = (id, ms, at) => { const f = F[id];
	if (f.type === 'union' || f.type === 'intersection') { const xs = f.of.map(x => build(x, ms, at)); return f.type === 'union' ? Manifold.union(xs) : Manifold.intersection(xs); }
	if (f.type === 'difference') { const a = build(f.from, ms, at), rest = f.minus.map(x => build(x, ms, at)); return Manifold.difference(a, Manifold.union(rest)); }
	if (f.type === 'transform') return build(f.of, ms, at);
	if (f.type === 'shell' || f.type === 'round' || f.type === 'lattice') throw new Error('not handled: ' + f.type);
	return ms[at.i++]; };
const n = solids.length;
const med = a => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const out = { operands: n, exactVolume: r.result.report.volume, exactTriangles: r.result.mesh.triangles.length, rows: [] };
for (const k of [1, 0.5, 0.25]) {
	const tess = [], csg = []; let vol = null, tris = null, opTris = 0, genus = null, status = null;
	for (let rep = 0; rep < 5; rep++) {
		let t0 = performance.now();
		const meshes = solids.map(s => { const c = k === 1 ? s : Object.assign(new BrepSolid(s.faces.map(f => ({ ...f, divs: [Math.max(2, Math.round(f.divs[0] * k)), Math.max(3, Math.round(f.divs[1] * k))] }))), { edges: s.edges, boundary: s.boundary }); return c.boundary != null && k === 1 ? c.boundary : c.tessellate(); });
		tess.push(performance.now() - t0);
		t0 = performance.now();
		const ms = meshes.map(m => { const vp = new Float32Array(3 * m.vertices.length), tv = new Uint32Array(3 * m.triangles.length); m.vertices.forEach((p, i) => vp.set(p, 3 * i)); m.triangles.forEach((q, i) => tv.set(q, 3 * i)); const mesh = new Mesh({ numProp: 3, vertProperties: vp, triVerts: tv }); mesh.merge(); return new Manifold(mesh); });
		const at = { i: 0 }; const res = build(r.model.output, ms, at); if (at.i !== n) throw new Error('leaves ' + at.i + ' of ' + n);
		const gm = res.getMesh(); 
		csg.push(performance.now() - t0);
		vol = res.volume(); tris = gm.numTri; genus = res.genus(); status = res.status(); opTris = meshes.reduce((s, m) => s + m.triangles.length, 0);
	}
	out.rows.push({ k, tessellateMs: med(tess), meshBooleanMs: med(csg), operandTriangles: opTris, triangles: tris, volume: vol, genus, status: String(status) });
}
console.log(JSON.stringify(out));
