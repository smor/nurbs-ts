// The pottery shelf through Engine.handle, with replies handed over as a port does (structuredClone with the transfer
// list): the time of each request, the scenes built (Parts.of, timed), and, at the end, what the kept scenes hold and
// what copying all of them costs. Requests: the document, the edit of the speed table (EBA_cup's profile), a second
// edit, then a third. Usage: node keptcost.mjs <root>
import path from 'path'; import fs from 'fs'; import { createRequire } from 'module';
const root = process.argv[2];
const lib = createRequire(import.meta.url)(path.join(root, 'dist/index.js'));
const d = JSON.parse(fs.readFileSync(path.join(root, 'editor/samples/ceramics/italy-by-period.graph.json'), 'utf8'));
const e = new lib.Engine(), real = lib.Parts.of;
let built = 0, buildMs = 0, sent = 0;
lib.Parts.of = function () { const s = performance.now(); try { return real.apply(lib.Parts, arguments); } finally { built++; buildMs += performance.now() - s; } };
const send = (r, t) => { sent += t.reduce((a, b) => a + b.byteLength, 0); structuredClone(r, { transfer: t }); };
const edit = (k) => { const x = structuredClone(d); x.nodes.EBA_cup.in.outer = x.nodes.EBA_cup.in.outer.replace(/^17 0/, (17 + k / 2) + ' 0'); return x; };
const docs = process.env.ONE ? [d] : [d, edit(1), edit(2), edit(3)];
for (let i = 0; i < docs.length; i++) {
	built = 0; buildMs = 0; sent = 0;
	const s = performance.now();
	await e.handle({ kind: 'evaluate', view: 'v', seq: i + 1, doc: docs[i], shelf: true }, send);
	console.log(`request ${i + 1}: ${(performance.now() - s).toFixed(0)} ms, ${built} scenes built in ${buildMs.toFixed(0)} ms, ${(sent / 1048576).toFixed(1)} MB sent`);
}
const k = e.kept.get(send).get('v');
console.log('kept', JSON.stringify(k.size()), (k.size().bytes / 1048576).toFixed(1), 'MB');
// what a copy of every kept scene costs, against building them (request 1's Parts.of time is the building)
const scenes = [...k.outputs.values()].flatMap(o => [o.analysis, o.view].filter(Boolean).map(x => x.scene));
for (let rep = 0; rep < 3; rep++) {
	let g = 0, b = 0;
	for (const sc of scenes) {
		const t0 = performance.now(); const gl = structuredClone(sc.gltf); const t1 = performance.now();
		const bufs = sc.buffers.map(x => x.slice(0)); const t2 = performance.now();
		g += t1 - t0; b += t2 - t1; if (gl == null || bufs.length < 0) console.log();
	}
	console.log(`copying all ${scenes.length} kept scenes, round ${rep + 1}: glTF JSON ${g.toFixed(1)} ms, buffers ${b.toFixed(1)} ms`);
}
