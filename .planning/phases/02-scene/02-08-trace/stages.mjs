// Where the engine's time goes in one pottery shelf edit, in Node: the shelf's loop written out with a clock per stage
// (Graph.evaluate, Meshes.analysis, Parts.lines, Parts.of, Scenes.transfer; then Meshes.view and Parts.of for the view
// meshes). Usage: node stages.mjs <root>
import path from 'path'; import fs from 'fs'; import { createRequire } from 'module';
const root = process.argv[2];
const lib = createRequire(import.meta.url)(path.join(root, 'dist/index.js'));
const d = JSON.parse(fs.readFileSync(path.join(root, 'editor/samples/ceramics/italy-by-period.graph.json'), 'utf8'));
const g = new lib.Graph();
const M = (await import(path.join(root, 'dist/engine/Meshes.js'))).Meshes;
const P = (await import(path.join(root, 'dist/engine/Parts.js'))).Parts;
const S = lib.Scenes;
const clock = {}, tick = (k, f) => { const s = performance.now(); const x = f(); clock[k] = (clock[k] ?? 0) + performance.now() - s; return x; };
const shelf = (doc, view) => {
	for (const k in clock) delete clock[k];
	const built = [], counts = {};
	for (const name of Object.keys(doc.outputs)) {
		let r; try { r = tick('evaluate', () => g.evaluate(doc, { output: name })); } catch (e) { continue; }
		const a = tick('analysis', () => M.analysis(r, { reuse: true, keep: true }));
		const lines = tick('lines', () => P.lines(r));
		const sc = tick('of', () => P.of(name, r, a, lines).scene);
		tick('transfer', () => S.transfer(sc));
		const st = Object.values(r.nodes); for (const v of st) counts[v] = (counts[v] ?? 0) + 1;
		built.push([name, r, lines]);
	}
	if (view) for (const [name, r, lines] of built) {
		try { tick('exportMesh', () => g.exportMesh(r, M.DISPLAY)); tick('closed check', () => r.result.mesh.checkClosedManifold()); } catch (e) {}
		const v = tick('view', () => M.view(g, r, { reuse: true, keep: true }));
		if (v) tick('of (view)', () => P.of(name, r, v, lines));
	}
	return { clock: Object.fromEntries(Object.entries(clock).map(([k, v]) => [k, Math.round(v)])), counts };
};
console.log('first', JSON.stringify(shelf(d, true)));
const e = structuredClone(d); e.nodes.EBA_cup.in.outer = e.nodes.EBA_cup.in.outer.replace(/^17 0/, '17.5 0');
console.log('edited', JSON.stringify(shelf(e, true)));
console.log('edited back', JSON.stringify(shelf(d, true)));
let sh = 0, n = 0, tri = 0, vtri = 0; for (const name of Object.keys(d.outputs)) { try { const r = g.evaluate(d, { output: name }); if (r.shell == null) sh++; n++; tri += r.result.mesh.triangles.length; vtri += g.exportMesh(r, M.DISPLAY).mesh.triangles.length; } catch (e) {} }
console.log(`outputs ${n}, without a shell of their own ${sh}, analysis triangles ${tri}, view triangles ${vtri}`);
