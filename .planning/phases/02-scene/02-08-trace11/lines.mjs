// Parts.lines alone on one sample's result (the library of <root>), repeated: its median time, and with --cpu-prof
// where it goes. Usage: node [--cpu-prof] lines.mjs <root> <title> <repeats>
import path from 'path'; import { pathToFileURL } from 'url';
const [ root, title, n ] = process.argv.slice(2);
const S = await import(pathToFileURL(path.join(root, 'scripts/check-page/speed.mjs')).href);
const D = await import(pathToFileURL(path.join(root, 'scripts/check-page/data.mjs')).href);
const lib = await D.load(root);
const sample = (await S.loadSamples(root)).find(s => s.title === title);
const r = new lib.Graph().evaluate(sample.doc, {});
const ms = [];
for (let k = 0; k < Number(n); k++) { const t = performance.now(); lib.Parts.lines(r); ms.push(performance.now() - t); }
const a = ms.slice(10).sort((x, y) => x - y);
console.log(title, 'Parts.lines median', a[a.length >> 1].toFixed(3), 'ms;', r.result.faces.length, 'faces');
