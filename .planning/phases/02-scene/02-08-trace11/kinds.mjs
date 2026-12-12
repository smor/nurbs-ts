// The elements kinds of the arrays Vec.normSquared is given during one build's editing session (as sample.mjs), with
// the first caller line of each unusual kind. Run with --allow-natives-syntax.
// Usage: node --allow-natives-syntax kinds.mjs <after root> <root> <title> <runs>
import path from 'path'; import { pathToFileURL } from 'url';
const [ after, root, title, runs ] = process.argv.slice(2);
const S = await import(pathToFileURL(path.join(after, 'scripts/check-page/speed.mjs')).href);
const D = await import(pathToFileURL(path.join(after, 'scripts/check-page/data.mjs')).href);
const lib = await D.load(root), libAfter = await D.load(after);
const { Vec } = await import(pathToFileURL(path.join(root, 'dist/core/Vec.js')).href);
const kindOf = new Function('a', 'return ArrayBuffer.isView(a) ? a.constructor.name : !Array.isArray(a) ? typeof a : (%HasHoleyElements(a) ? "HOLEY_" : "PACKED_") + (%HasSmiElements(a) ? "SMI" : %HasDoubleElements(a) ? "DOUBLE" : "ELEMENTS")');
const counts = new Map(), where = new Map();
const orig = Vec.normSquared;
Vec.normSquared = function (a) {
	const k = kindOf(a);
	counts.set(k, (counts.get(k) ?? 0) + 1);
	if (k !== 'PACKED_DOUBLE') { const w = new Error().stack.split('\n').slice(2, 5).map(l => l.trim().replace(/.*\/dist\//, '')).join(' < '); const key = k + ' ' + w; where.set(key, (where.get(key) ?? 0) + 1); }
	return orig.call(this, a);
};
const sample = (await S.loadSamples(after)).find(s => s.title === title);
const shelf = sample.doc.view != null && sample.doc.view.shelf != null;
const { edit } = await S.findEdit(libAfter, sample.doc, shelf, Number(runs) + 2, null);
const s = S.session(lib, null, null); counts.clear(); where.clear(); console.log('counting from the session');
await s.warmup();
for (let j = 0; j < Number(runs) + 2; j++) { const r = await s.run(S.editedDocument(sample.doc, edit.keys, j + 1), shelf); if (r.error) throw new Error(r.error); }
await s.close();
console.log(path.basename(root), [ ...counts ].map(([ k, n ]) => k + ' ' + n).join(', '));
for (const [ k, n ] of [ ...where ].filter(([ k ]) => !k.startsWith('HOLEY_DOUBLE'))) console.log('  ', n, k);
process.exit(0);
