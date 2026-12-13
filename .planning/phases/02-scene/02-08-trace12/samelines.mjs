// FaceEdges.lines (positions, indices, lengths) for tol = null, 0.01 and 0.1 on every editor sample's outputs but the
// pottery shelf's, on two builds, compared. Usage: node samelines.mjs <tool> <a> <b>
import path from 'path'; import { pathToFileURL } from 'url'; import { createHash } from 'crypto';
const [ tool, ra, rb ] = process.argv.slice(2);
const S = await import(pathToFileURL(path.join(tool, 'scripts/check-page/speed.mjs')).href);
const D = await import(pathToFileURL(path.join(tool, 'scripts/check-page/data.mjs')).href);
const of = async root => {
	const lib = await D.load(root), out = [];
	for (const s of await S.loadSamples(tool)) {
		if (s.title.startsWith('Pottery')) continue;
		const g = new lib.Graph();
		for (const o of Object.keys(s.doc.outputs)) {
			let r; try { r = g.evaluate(s.doc, { output: o }); } catch { continue; }
			for (const tol of [ null, 0.01, 0.1 ]) out.push(createHash('sha256').update(JSON.stringify(lib.FaceEdges.lines(r.result, tol))).digest('hex'));
		}
	}
	return out;
};
const A = await of(ra), B = await of(rb);
console.log(A.length, 'line sets,', A.filter((x, i) => x !== B[i]).length, 'differ');
process.exit(0);
