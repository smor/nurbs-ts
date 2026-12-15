// One process: where a build's time goes, by wrapping the kernel's static functions with timers (inclusive, outermost
// only), and optionally a prototype memo of the face-pair intersections (--memo) to size what an incremental N-ary
// Boolean could save. Requests: the defaults, then each --set, in one Graph. JSON on stdout.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
const [root, file, ...rest] = process.argv.slice(2);
const imp = p => import(join(root, 'dist', p));
const { Graph } = await imp('index.js');
const { SurfaceIntersect } = await imp('solid/SurfaceIntersect.js');
const { BrepBoolean } = await imp('solid/BrepBoolean.js');
const { BrepSolid, FaceMesher } = await imp('solid/Brep.js');
const doc = JSON.parse(readFileSync(file, 'utf8'));
let output, memo = false; const edits = [{}];
for (let i = 0; i < rest.length; i++) { if (rest[i] === '--set') { const s = {}; for (const kv of rest[++i].split(',')) { const [k, v] = kv.split('='); s[k] = Number(v); } edits.push(s); } else if (rest[i] === '--memo') memo = true; else if (rest[i] === '--back') edits.push({}); else output = rest[i]; }
const withSets = (d, s) => { const c = structuredClone(d); for (const [k, v] of Object.entries(s)) c.nodes[k].in.value = v; return c; };
const resolve = (use) => JSON.parse(readFileSync(join(dirname(file), use), 'utf8'));

let T = {}, N = {}, depth = {};
const wrap = (obj, name, label = name) => {
	const f = obj[name];
	obj[name] = function (...a) {
		N[label] = (N[label] || 0) + 1;
		if (depth[label]) return f.apply(this, a);
		depth[label] = 1; const t0 = performance.now();
		try { return f.apply(this, a); } finally { T[label] = (T[label] || 0) + performance.now() - t0; depth[label] = 0; }
	};
};
// the memo, under the timer: keyed by the two surfaces (the objects: an unchanged operand keeps its faces) and the options
const store = new WeakMap(); let hits = 0, misses = 0;
const clone = x => Array.isArray(x) ? x.map(clone) : x !== null && typeof x === 'object' ? (ArrayBuffer.isView(x) ? x.slice() : Object.fromEntries(Object.entries(x).map(([k, v]) => [k, clone(v)]))) : x;
// a plain recursive copy by default; CLONE=structured uses structuredClone, which slows the rest of the Boolean by about 2 s
const CLONE = process.env.CLONE === 'structured' ? structuredClone : clone;
if (memo) {
	const f = SurfaceIntersect.analyze;
	SurfaceIntersect.analyze = function (A, B, o) {
		let m = store.get(A.surface); if (m == null) store.set(A.surface, m = new WeakMap());
		let e = m.get(B.surface); if (e == null) m.set(B.surface, e = new Map());
		const key = JSON.stringify([A.periodic, B.periodic, o]);
		const known = e.get(key);
		if (known != null) { hits++; return CLONE(known); }
		misses++;
		const r = f.call(this, A, B, o);
		e.set(key, CLONE(r));
		return r;
	};
}
wrap(SurfaceIntersect, 'analyze', 'intersect face pairs');
wrap(BrepSolid.prototype, 'tessellation', 'operand meshes');
wrap(BrepBoolean, 'activeBoxes', 'active boxes');
wrap(BrepBoolean, 'insertTriplePoints', 'triple points');
wrap(FaceMesher, 'mesh', 'face meshing (cut faces)');
wrap(BrepBoolean, 'classify', 'classify');
wrap(BrepBoolean, 'evaluate', 'Boolean total');
const g = new Graph(); const out = { file, memo, runs: [] };
for (const s of edits) {
	T = {}; N = {}; hits = 0; misses = 0;
	const t0 = performance.now();
	const r = g.evaluate(withSets(doc, s), { output, resolve });
	const ms = performance.now() - t0;
	const c = r.result.mesh.checkClosedManifold();
	out.runs.push({ sets: s, ms, T: Object.fromEntries(Object.entries(T).map(([k, v]) => [k, Math.round(v)])), N, hits, misses, volume: r.result.report.volume, triangles: r.result.mesh.triangles.length, faces: r.faceNames.length, closed: c.closedManifold, genus: c.genus,
		digest: createHash('sha256').update(JSON.stringify([r.result.mesh.vertices, r.result.mesh.triangles, r.result.faceOf, r.faceNames, r.result.cornerUV])).digest('hex').slice(0, 16), built: Object.values(r.nodes).filter(v => v === 'built').length, leaves: undefined });
}
console.log(JSON.stringify(out));
