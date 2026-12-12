// Graph.evaluate alone on one sample's edits, with optional extra work after each, on the library of <root>:
// mode "eval" (nothing else), "view" (Meshes.view after each, as the engine's refine), "lines" (Parts.lines after each),
// "both". Prints the median evaluate time. Usage: node evalonly.mjs <after root> <root> <title> <runs> <mode>
import path from 'path'; import { pathToFileURL } from 'url';
const [ after, root, title, runs, mode ] = process.argv.slice(2);
const S = await import(pathToFileURL(path.join(after, 'scripts/check-page/speed.mjs')).href);
const D = await import(pathToFileURL(path.join(after, 'scripts/check-page/data.mjs')).href);
const lib = await D.load(root), libAfter = await D.load(after);
const sample = (await S.loadSamples(after)).find(s => s.title === title);
const { edit } = await S.findEdit(libAfter, sample.doc, false, Number(runs) + 2, null);
const g = new lib.Graph(), ms = [];
for (let j = 0; j < Number(runs) + 2; j++) {
	const doc = S.editedDocument(sample.doc, edit.keys, j + 1);
	const t = performance.now();
	const r = g.evaluate(doc, process.env.OUT ? { output: Object.keys(doc.outputs)[0] } : {});
	const dt = performance.now() - t;
	if (j >= 2) ms.push(dt);
	if (mode === 'view' || mode === 'both') lib.Meshes.view(g, r);
	if ((mode === 'lines' || mode === 'both') && lib.Parts) lib.Parts.lines(r);
	if (mode === 'analysis' || mode === 'of' || mode === 'ofview') { const m = lib.Meshes.analysis(r, { reuse: true }); if (mode !== 'analysis') lib.Parts.of(r.output ?? 'x', r, m); if (mode === 'ofview') lib.Meshes.view(g, r); }
}
const a = [ ...ms ].sort((x, y) => x - y);
console.log(path.basename(root), mode, 'evaluate median', ((a[(a.length - 1) >> 1] + a[a.length >> 1]) / 2).toFixed(2), 'ms');
process.exit(0);
