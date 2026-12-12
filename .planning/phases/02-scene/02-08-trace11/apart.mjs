// speed.mjs's measureSample on one sample, each build in its own process (as the table), printing each timed run in the
// order it ran. Usage: node apart.mjs <after root> <before root> <title> <runs> <edit path>
import path from 'path'; import { pathToFileURL } from 'url';
const [ after, before, title, runs, editPath, variant ] = process.argv.slice(2);
const S = await import(pathToFileURL(path.join(after, 'scripts/check-page/speed.mjs')).href);
const sample = (await S.loadSamples(after)).find(s => s.title === title);
const r = await S.measureSample(sample, { roots: { before, after: variant ?? after } }, { runs: Number(runs), edit: { keys: editPath.split('.'), path: editPath, base: null } });
const o = S.order(Number(runs));
for (let j = 0; j < Number(runs); j++) console.log(`run ${j} ${o[j].join(' then ')}: before ${r.before.all[j].toFixed(1)}, after ${r.after.all[j].toFixed(1)}`);
console.log('added', (100 * r.added).toFixed(2) + '%', S.orderLine(r.orders));
