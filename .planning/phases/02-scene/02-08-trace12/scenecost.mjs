// Where a box edit's scene time goes in the after build: Parts.lines, Parts.of (Scenes.part inside it), KeptScenes.copy
// and KeptScenes.surfaces each timed on their own (outermost calls only), per edit, in one session.
// Usage: node --predictable-gc-schedule scenecost.mjs <tool root> <root> <title> <edit path> <runs>
import path from 'path'; import { pathToFileURL } from 'url';
const [ tool, root, title, editPath, runs ] = process.argv.slice(2);
const S = await import(pathToFileURL(path.join(tool, 'scripts/check-page/speed.mjs')).href);
const D = await import(pathToFileURL(path.join(tool, 'scripts/check-page/data.mjs')).href);
const lib = await D.load(root), K = await S.loadKept(root);
const acc = {}, wrap = (o, name, label) => { const f = o[name]; let depth = 0; o[name] = function (...a) { if (depth++ > 0) { try { return f.apply(this, a); } finally { depth--; } } const t = performance.now(); try { return f.apply(this, a); } finally { acc[label] = (acc[label] ?? 0) + performance.now() - t; depth--; } }; };
wrap(lib.Parts, 'lines', 'Parts.lines'); wrap(lib.Parts, 'of', 'Parts.of'); wrap(lib.Scenes, 'part', 'Scenes.part'); wrap(lib.FaceEdges, 'lines', 'FaceEdges.lines');
if (K) { wrap(K, 'copy', 'KeptScenes.copy'); wrap(K, 'surfaces', 'KeptScenes.surfaces'); }
const sample = (await S.loadSamples(tool)).find(s => s.title === title);
const s = S.session(lib, null, null);
await s.warmup();
const per = [];
for (let j = 0; j < Number(runs) + 2; j++) {
	for (const k of Object.keys(acc)) acc[k] = 0;
	const r = await s.run(S.editedDocument(sample.doc, editPath.split('.'), j + 1), false);
	if (j >= 2) per.push({ ms: r.ms, ...acc });
}
const med = a => { const x = [ ...a ].sort((p, q) => p - q); return (x[(x.length - 1) >> 1] + x[x.length >> 1]) / 2; };
console.log('edit (to the result reply)', med(per.map(p => p.ms)).toFixed(2), 'ms; per whole request, medians:', Object.keys(per[0]).filter(k => k !== 'ms').map(k => `${k} ${med(per.map(p => p[k])).toFixed(2)}`).join(', '));
process.exit(0);
