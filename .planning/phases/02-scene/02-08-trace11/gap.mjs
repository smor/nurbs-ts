// One build's editing session of one sample (as speed-child runs it), each edit either straight after the last one's
// done or after a pause of <gap> ms; prints the median edit time. Usage: node gap.mjs <after root> <root> <title> <runs> <gap> <edit path>
import path from 'path'; import { pathToFileURL } from 'url';
const [ after, root, title, runs, gap, editPath ] = process.argv.slice(2);
const S = await import(pathToFileURL(path.join(after, 'scripts/check-page/speed.mjs')).href);
const D = await import(pathToFileURL(path.join(after, 'scripts/check-page/data.mjs')).href);
const lib = await D.load(root);
const sample = (await S.loadSamples(after)).find(s => s.title === title);
const shelf = sample.doc.view != null && sample.doc.view.shelf != null;
const keys = editPath.split('.');
const s = S.session(lib, null, null);
await s.warmup();
const ms = [];
for (let j = 0; j < Number(runs) + 2; j++) {
	if (Number(gap) > 0) await new Promise(r => setTimeout(r, Number(gap)));
	const r = await s.run(S.editedDocument(sample.doc, keys, j + 1), shelf);
	if (r.error) throw new Error(r.error);
	if (j >= 2) ms.push(r.ms);
}
await s.close();
const a = [ ...ms ].sort((x, y) => x - y);
console.log(path.basename(root), 'gap', gap, 'median', ((a[(a.length - 1) >> 1] + a[a.length >> 1]) / 2).toFixed(1), 'ms');
process.exit(0);
