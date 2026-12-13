// How many of the box's faces are the same, bit for bit (surface and loops), from one edit of its height to the next,
// and how many surface points FaceEdges evaluates on those faces.
import path from 'path'; import { pathToFileURL } from 'url';
const [ tool, root ] = process.argv.slice(2);
const S = await import(pathToFileURL(path.join(tool, 'scripts/check-page/speed.mjs')).href);
const D = await import(pathToFileURL(path.join(tool, 'scripts/check-page/data.mjs')).href);
const lib = await D.load(root);
const sample = (await S.loadSamples(tool)).find(s => s.title === 'Box less a cone, rounded');
const g = new lib.Graph();
const key = f => JSON.stringify([ f.surface.degreeU, f.surface.degreeV, f.surface.knotsU, f.surface.knotsV, f.surface.controlPoints, f.loops ]);
const a = g.evaluate(S.editedDocument(sample.doc, [ 'nodes', 'h', 'in', 'value' ], 3), {}).result.faces.map(key);
const b = g.evaluate(S.editedDocument(sample.doc, [ 'nodes', 'h', 'in', 'value' ], 4), {}).result.faces.map(key);
const A = new Set(a);
console.log('faces', b.length, 'unchanged', b.filter(k => A.has(k)).length);
process.exit(0);
