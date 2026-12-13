// FaceEdges.lines on the box sample's result, again and again, for --cpu-prof: where the edges' 2.9 ms go.
// Usage: node --cpu-prof fe.mjs <tool root> <root> <n>
import path from 'path'; import { pathToFileURL } from 'url';
const [ tool, root, n ] = process.argv.slice(2);
const S = await import(pathToFileURL(path.join(tool, 'scripts/check-page/speed.mjs')).href);
const D = await import(pathToFileURL(path.join(tool, 'scripts/check-page/data.mjs')).href);
const lib = await D.load(root);
const sample = (await S.loadSamples(tool)).find(s => s.title === 'Box less a cone, rounded');
const g = new lib.Graph(), r = g.evaluate(sample.doc, {});
const tol = lib.ShellMesher.tolerance(lib.Meshes.DISPLAY).chordal;
const ms = [];
let segs = 0;
for (let i = 0; i < Number(n); i++) { const t = performance.now(); const l = lib.FaceEdges.lines(r.result, tol); ms.push(performance.now() - t); segs = l.trim.indices.length / 2 + l.natural.indices.length / 2 + l.seam.indices.length / 2; }
ms.sort((a, b) => a - b);
console.log('faces', r.result.faces.length, 'segments', segs, 'median', ms[ms.length >> 1].toFixed(3), 'ms');
process.exit(0);
