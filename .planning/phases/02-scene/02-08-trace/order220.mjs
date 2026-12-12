// What a view mesh changes in a result (#220): wall-bracket's bracket, its analysis mesh before and after Meshes.view
import path from 'path'; import fs from 'fs'; import { createRequire } from 'module'; import crypto from 'crypto';
const root = process.argv[2];
const lib = createRequire(import.meta.url)(path.join(root, 'dist/index.js'));
const M = (await import(path.join(root, 'dist/engine/Meshes.js'))).Meshes;
const d = JSON.parse(fs.readFileSync(path.join(root, 'editor/samples/wall-bracket.graph.json'), 'utf8'));
const g = new lib.Graph();
const r = g.evaluate(d, { output: 'bracket' });
const h = a => crypto.createHash('sha1').update(Buffer.from(a.buffer, a.byteOffset, a.byteLength)).digest('hex').slice(0, 10);
const dig = m => ({ pos: h(m.pos), idx: h(m.idx), face: h(m.face), normal: h(m.normal), names: m.names.length });
const R = r.result, snap = () => ({ mesh: R.mesh, nv: R.mesh.vertices.length, nt: R.mesh.triangles.length, uv: JSON.stringify(R.cornerUV).length, faces: R.faces.map(f => f.surface), faceOf: R.faceOf.slice() });
const s0 = snap(), a0 = dig(M.analysis(r));
M.view(g, r);
const s1 = snap(), a1 = dig(M.analysis(r));
console.log('before view', JSON.stringify(a0)); console.log('after view ', JSON.stringify(a1));
console.log('same mesh object', s0.mesh === s1.mesh, 'nv', s0.nv, s1.nv, 'nt', s0.nt, s1.nt, 'cornerUV json', s0.uv, s1.uv, 'same surfaces', s0.faces.every((s, i) => s === s1.faces[i]), 'faceOf same', s0.faceOf.every((x, i) => x === s1.faceOf[i]));
const r2 = g.evaluate(d, { output: 'bracket' });
console.log('second evaluate: same result', r2.result === R, JSON.stringify(dig(M.analysis(r2))));
{
	const r = new lib.Graph().evaluate(d, { output: 'bracket' }), R = r.result;
	const keys = s => Object.keys(s).sort().join(','), js = s => JSON.stringify(s, (k, v) => v instanceof Map ? [...v] : ArrayBuffer.isView(v) ? Array.from(v) : v);
	const before = R.faces.map(f => [keys(f.surface), js(f.surface)]);
	const g2 = new lib.Graph(); // (the view goes through the graph that evaluated r)
	M.analysis(r);
	const mid = R.faces.map(f => [keys(f.surface), js(f.surface)]);
	console.log('analysis changes surfaces:', mid.filter((x, i) => x[1] !== before[i][1]).length);
}
{
	const g3 = new lib.Graph(), r = g3.evaluate(d, { output: 'bracket' }), R = r.result;
	const js = s => JSON.stringify(s, (k, v) => v instanceof Map ? [...v] : ArrayBuffer.isView(v) ? Array.from(v) : v);
	const b = R.faces.map(f => js(f.surface)), bk = R.faces.map(f => Object.keys(f.surface).join(','));
	const a0 = M.analysis(r).normal.slice();
	g3.exportMesh(r, M.DISPLAY);
	const a1 = M.analysis(r).normal.slice();
	console.log('after exportMesh only: normals equal', a0.every((x, i) => Object.is(x, a1[i])));
	const c = R.faces.map(f => js(f.surface)), ck = R.faces.map(f => Object.keys(f.surface).join(','));
	const ch = c.map((x, i) => x !== b[i] || ck[i] !== bk[i] ? i : -1).filter(i => i >= 0);
	console.log('surfaces changed by exportMesh:', ch.length, ch.slice(0, 5), ch.length ? bk[ch[0]] + ' -> ' + ck[ch[0]] : '');
	M.view(g3, r);
	const a2 = M.analysis(r).normal.slice();
	console.log('after view: normals equal to after exportMesh', a1.every((x, i) => Object.is(x, a2[i])));
	M.view(g3, r); const a3 = M.analysis(r).normal.slice();
	console.log('after a second view: equal', a2.every((x, i) => Object.is(x, a3[i])));
	if (ch.length) { const i = ch[0]; const x = JSON.parse(b[i]), y = JSON.parse(c[i]); for (const k of Object.keys(y)) if (JSON.stringify(x[k]) !== JSON.stringify(y[k])) console.log('  field', k, JSON.stringify(x[k])?.slice(0, 200), '->', JSON.stringify(y[k])?.slice(0, 200)); }
}
