// Parts.lines of every output of every fixture and editor sample, on two builds, compared bit for bit (positions and
// indices of the edges and the seams), on each result as evaluated fresh and again after its view mesh (#220 moves
// control points). Usage: node samelines.mjs <reference dist/index.js> <new dist/index.js>
import fs from 'fs'; import path from 'path'; import { pathToFileURL } from 'url'; import { createRequire } from 'module';
const [ refPath, newPath, root ] = process.argv.slice(2);
const A = await import(pathToFileURL(refPath).href), B = await import(pathToFileURL(newPath).href);
const require = createRequire(import.meta.url);
const hash = require(path.join(root, 'test/support/engineHash.cjs'));
const same = (x, y) => x.length === y.length && Buffer.from(x.buffer, x.byteOffset, x.byteLength).equals(Buffer.from(y.buffer, y.byteOffset, y.byteLength));
let checked = 0, segs = 0, bad = [];
const resolve = name => null;
for (const { file } of hash.FIXTURES) {
	const doc = JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
	for (const out of Object.keys(doc.outputs ?? { solid: 1 })) {
		const gA = new A.Graph(), gB = new B.Graph();
		let rA, rB;
		try { rA = gA.evaluate(doc, { output: out }); } catch { continue; }
		rB = gB.evaluate(doc, { output: out });
		for (const stage of [ 'fresh', 'after view' ]) {
			if (stage === 'after view') { try { A.Meshes.view(gA, rA); B.Meshes.view(gB, rB); } catch { continue; } }
			let lA, lB, eA = null, eB = null;
			try { lA = A.Parts.lines(rA); } catch (e) { eA = String(e); }
			try { lB = B.Parts.lines(rB); } catch (e) { eB = String(e); }
			if (eA !== eB) { bad.push(`${file}#${out} ${stage}: errors ${eA} / ${eB}`); continue; }
			if (eA !== null) continue;
			for (const k of [ 'edges', 'seams' ]) for (const f of [ 'pos', 'idx' ]) if (!same(lA[k][f], lB[k][f])) bad.push(`${file}#${out} ${stage}: ${k}.${f} differ`);
			checked++; segs += lA.edges.idx.length / 2 + lA.seams.idx.length / 2;
		}
	}
}
console.log(`${checked} line sets compared (${segs} segments), ${bad.length} differ`);
for (const b of bad.slice(0, 20)) console.log('  ' + b);
process.exit(bad.length ? 1 : 0);
