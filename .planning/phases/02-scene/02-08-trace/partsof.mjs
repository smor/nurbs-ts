// Parts.of in Node on wall-bracket's bracket (analysis and view meshes), N times each; prints medians. Run with --cpu-prof.
import path from 'path'; import fs from 'fs'; import { createRequire } from 'module';
const [root, n] = [process.argv[2], Number(process.argv[3])];
const lib = createRequire(import.meta.url)(path.join(root, 'dist/index.js'));
const d = JSON.parse(fs.readFileSync(path.join(root, 'editor/samples/wall-bracket.graph.json'), 'utf8'));
const g = new lib.Graph(), r = g.evaluate(d, { output: 'bracket' });
const a = lib.Meshes.analysis(r), lines = lib.Parts.lines(r), v = lib.Meshes.view(g, r);
for (const [k, m] of [['analysis', a], ['view', v]]) {
	const t = [];
	for (let j = 0; j < n; j++) { const s = performance.now(); lib.Parts.of('bracket', r, m, lines); t.push(performance.now() - s); }
	t.sort((x, y) => x - y);
	console.log(k, m.idx.length / 3, 'triangles: Parts.of median', t[t.length >> 1].toFixed(2), 'ms');
}
