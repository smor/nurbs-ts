// One build's editing session of one editor sample, as speed-child.mjs runs it (the after tree's speed.mjs, the library
// of <root>), for --cpu-prof: the warm-up, 2 untimed edits, then <runs> edits; prints each edit's time and the median.
// Usage: node --cpu-prof --cpu-prof-dir <dir> sample.mjs <after root> <root> <title> <runs>
import path from 'path'; import { pathToFileURL } from 'url';
const [ after, root, title, runs ] = process.argv.slice(2);
const S = await import(pathToFileURL(path.join(after, 'scripts/check-page/speed.mjs')).href);
const D = await import(pathToFileURL(path.join(after, 'scripts/check-page/data.mjs')).href);
const lib = await D.load(root), libAfter = await D.load(after);
const sample = (await S.loadSamples(after)).find(s => s.title === title);
const shelf = sample.doc.view != null && sample.doc.view.shelf != null;
const { edit } = await S.findEdit(libAfter, sample.doc, shelf, Number(runs) + 2, null);
const s = S.session(lib, null, null);
await s.warmup();
const ms = [];
for (let j = 0; j < Number(runs) + 2; j++) {
	const r = await s.run(S.editedDocument(sample.doc, edit.keys, j + 1), shelf);
	if (r.error) throw new Error(r.error);
	if (j >= 2) ms.push(r.ms);
}
await s.close();
const m = [ ...ms ].sort((a, b) => a - b)[ms.length >> 1];
console.log(root, title, 'median', m.toFixed(1), 'ms of', ms.length, ':', ms.map(x => x.toFixed(0)).join(' '));
process.exit(0);
