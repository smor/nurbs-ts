// The real tool's measureSample (settling edit, the predictable schedule, a 50 ms pause) on one sample: <a> as the
// before build, <b> as the after build. Usage: node ab.mjs <tool> <a> <b> <title> <edit path> <runs> <processes> [label]
import path from 'path'; import { pathToFileURL } from 'url';
const [ tool, a, b, title, editPath, runs, processes, label = '' ] = process.argv.slice(2);
const S = await import(pathToFileURL(path.join(tool, 'scripts/check-page/speed.mjs')).href);
const sample = (await S.loadSamples(tool)).find(s => s.title === title);
const r = await S.measureSample(sample, { roots: { before: a, after: b } }, { runs: Number(runs), processes: Number(processes), edit: { keys: editPath.split('.'), path: editPath, base: null } });
console.log(`${label} ${title}: ${r.before.median.toFixed(1)} -> ${r.after.median.toFixed(1)} ms, added ${(100 * r.added).toFixed(2)}% (${S.orderLine(r.orders)}), scene ${r.sceneMs.balanced.toFixed(2)} ms, distinct ${r.distinct}, settled ${JSON.stringify(r.settled)}`);
process.exit(0);
