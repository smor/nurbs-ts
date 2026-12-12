// The editor's shelf work per part arrival, in Node: the pottery shelf through the engine (EngineClient.local), then, for
// each part message in order, what editor/main.tsx does on arrival: Shelf.arrange( Scenes.merge( every drawn scene ) ).
// Prints the total per edit, the JSON size of a part's glTF, and checks a box-per-part layout gives the same moves.
// Usage: node shelfcost.cjs <root>
const path = require('path'), fs = require('fs');
const root = process.argv[2];
const lib = require(path.join(root, 'dist/index.js'));
const d = JSON.parse(fs.readFileSync(path.join(root, 'editor/samples/ceramics/italy-by-period.graph.json'), 'utf8'));
const spec = d.view.shelf, view = lib.EngineClient.local().view('shelf');
const msgs = [];
new Promise((resolve) => {
	view.listen(r => { if (r.kind == 'part' && r.scene) msgs.push({ part: r.part, refine: !!r.refine, scene: r.scene }); if (r.kind == 'shelf') resolve(); });
	view.evaluate({ seq: 1, doc: d, shelf: true });
}).then(() => {
	console.log(`${msgs.length} part messages; a part's glTF JSON: ${JSON.stringify(msgs[0].scene.gltf).length} bytes (first), ${Math.round(msgs.reduce((a, m) => a + JSON.stringify(m.scene.gltf).length, 0) / msgs.length)} on average`);
	const drawn = new Map();
	let t = 0, last = null;
	const t0 = process.hrtime.bigint();
	for (const m of msgs) {
		drawn.set(m.part, m.scene);
		const s = process.hrtime.bigint();
		last = lib.Shelf.arrange(lib.Scenes.merge([ ...drawn.values() ]), spec);
		t += Number(process.hrtime.bigint() - s) / 1e6;
	}
	console.log(`merge + arrange on every arrival: ${t.toFixed(0)} ms an edit (${msgs.length} arrivals, ${drawn.size} parts)`);
	if (lib.Shelf.boxes) {
		const box = new Map(), order = new Map();
		let t2 = 0, L = null;
		for (const m of msgs) {
			const s = process.hrtime.bigint();
			order.set(m.part, true);
			box.set(m.part, lib.Shelf.boxes(m.scene).boxes[m.part]);
			const b = {}; for (const k of order.keys()) if (box.get(k)) b[k] = box.get(k);
			L = lib.Shelf.layout(b, spec);
			t2 += Number(process.hrtime.bigint() - s) / 1e6;
		}
		console.log(`a box per arrival + layout: ${t2.toFixed(1)} ms an edit; the same layout as arrange: ${JSON.stringify(L) === JSON.stringify(last.layout)}`);
	}
	process.exit(0);
});
