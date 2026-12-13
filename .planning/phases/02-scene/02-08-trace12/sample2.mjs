// One build's editing session of one editor sample, as speed-child.mjs runs it, for --cpu-prof, with the edit named
// (no search for one, so that the profile holds the session only): the warm-up, 2 untimed edits, then <runs> edits.
// Usage: node --cpu-prof sample2.mjs <tool root> <root> <title> <edit path> <runs>
import path from 'path'; import { pathToFileURL } from 'url';
const [ tool, root, title, editPath, runs ] = process.argv.slice(2);
const S = await import(pathToFileURL(path.join(tool, 'scripts/check-page/speed.mjs')).href);
const D = await import(pathToFileURL(path.join(tool, 'scripts/check-page/data.mjs')).href);
const lib = await D.load(root);
const sample = (await S.loadSamples(tool)).find(s => s.title === title);
const shelf = sample.doc.view != null && sample.doc.view.shelf != null;
const s = S.session(lib, null, null);
await s.warmup();
const ms = [];
for (let j = 0; j < Number(runs) + 2; j++) {
	const r = await s.run(S.editedDocument(sample.doc, editPath.split('.'), j + 1), shelf);
	if (r.error) throw new Error(r.error);
	if (j >= 2) ms.push(r.ms);
}
await s.close();
const med = a => { const x = [ ...a ].sort((p, q) => p - q); return (x[(x.length - 1) >> 1] + x[x.length >> 1]) / 2; };
console.log(root, title, 'median', med(ms).toFixed(1), 'ms of', ms.length);
process.exit(0);
