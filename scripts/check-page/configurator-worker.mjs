// The configurator's worker (#411): one build's library, bundled by build.mjs (`configuratorBundle`) with its import of
// the library (this checkout's dist/index.js as written) pointed at that build's dist/index.js, and run in the page from a
// Blob URL. It evaluates a document
// with `new Graph().evaluate()` and measures it exactly as data.mjs `measure` does in Node (the volume is the result's
// report, closedness and genus are `checkClosedManifold` of the result's mesh), so the page's numbers are Node's.
//
// Messages from the page:
//   { kind: 'eval', seq, doc, output }  -> { kind: 'result', seq, ok, ms, volume, closed, genus, verdict, faces,
//                                            open, positions, index, edges } or { kind: 'result', seq, ok: false, error }
//   { kind: 'stl', seq, name }          -> { kind: 'stl', seq, data, triangles } or { kind: 'stl', seq, error }
// One Graph is kept for the worker's life, so its cache serves the next edit; the page cancels an evaluation that is
// still running by ending the worker and starting a new one.
import * as lib from '../../dist/index.js';

let graph = new lib.Graph(), last = null;

/**
 * The edges of a triangle mesh that are not shared by exactly two triangles running them in opposite directions, as
 * segments (six coordinates each): the open edges of an open part, and the bad edges (used three times or more, or
 * twice the same way). The same rule as `TriMesh.checkClosedManifold`, which counts them.
 */
export function openEdges(mesh) {
	const n = mesh.vertices.length, seen = new Map();
	for (const t of mesh.triangles) {
		if (t[0] === t[1] || t[1] === t[2] || t[0] === t[2]) continue;
		for (let k = 0; k < 3; k++) {
			const a = t[k], b = t[(k + 1) % 3], key = Math.min(a, b) * n + Math.max(a, b);
			const e = seen.get(key);
			if (e === undefined) seen.set(key, { a, b, count: 1, same: false });
			else { e.count++; if (e.a === a) e.same = true; }
		}
	}
	const out = [];
	for (const e of seen.values()) {
		if (e.count === 2 && !e.same) continue;
		const p = mesh.vertices[e.a], q = mesh.vertices[e.b];
		out.push(p[0], p[1], p[2], q[0], q[1], q[2]);
	}
	return new Float32Array(out);
}

function evaluate({ seq, doc, output }) {
	const t0 = performance.now();
	let r;
	try {
		r = graph.evaluate(doc, { output });
	} catch (e) {
		last = null;
		// a failed evaluation may leave the cache in any state: start the next one from a new graph
		graph = new lib.Graph();
		return { msg: { kind: 'result', seq, ok: false, error: String(e && e.message || e), ms: performance.now() - t0 }, transfer: [] };
	}
	last = { seq, r };
	const out = { kind: 'result', seq, ok: true, volume: null, closed: null, genus: null, verdict: r.verdict ? r.verdict.kind : null, faces: new Set(r.faceNames).size, edges: 0 };
	if (r.result && r.result.report) out.volume = r.result.report.volume;
	const transfer = [];
	const mesh = r.result && r.result.mesh;
	if (mesh) {
		const c = mesh.checkClosedManifold();
		out.closed = c.closedManifold;
		out.genus = c.genus;
		out.edges = c.boundaryEdges + c.badEdges;
		const positions = new Float32Array(3 * mesh.vertices.length), index = new Uint32Array(3 * mesh.triangles.length);
		mesh.vertices.forEach((p, i) => { positions[3 * i] = p[0]; positions[3 * i + 1] = p[1]; positions[3 * i + 2] = p[2]; });
		mesh.triangles.forEach((t, i) => { index[3 * i] = t[0]; index[3 * i + 1] = t[1]; index[3 * i + 2] = t[2]; });
		const open = c.closedManifold ? new Float32Array(0) : openEdges(mesh);
		Object.assign(out, { positions, index, open });
		transfer.push(positions.buffer, index.buffer, open.buffer);
	}
	out.ms = performance.now() - t0;
	return { msg: out, transfer };
}

// The print mesh as a binary STL, as the editor's engine writes it (`Meshes.printStl`: the export mesh within 0.02 mm of
// the exact faces, the analysis mesh failing that), for the evaluation `seq`, which must be the last one.
function stl({ seq, name }) {
	if (last === null || last.seq !== seq) return { msg: { kind: 'stl', seq, error: 'the part was changed since: build it again' }, transfer: [] };
	try {
		const f = lib.Meshes.printStl(graph, last.r, name);
		return { msg: { kind: 'stl', seq, data: f.data, triangles: f.triangles }, transfer: [ f.data ] };
	} catch (e) {
		return { msg: { kind: 'stl', seq, error: String(e && e.message || e) }, transfer: [] };
	}
}

if (typeof self !== 'undefined' && typeof self.postMessage === 'function' && typeof window === 'undefined') {
	self.onmessage = e => {
		const m = e.data, { msg, transfer } = m.kind === 'stl' ? stl(m) : evaluate(m);
		self.postMessage(msg, transfer);
	};
}
