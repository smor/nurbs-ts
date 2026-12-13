// speed.mjs's own selfTest (the tool of <tool root>), on one sample of <root>, as the table runs it before its verdicts.
// Usage: node st.mjs <tool root> <root> <title> <runs> <edit path> <pause> <gc> <processes> [label]
import path from 'path'; import { pathToFileURL } from 'url';
const [ tool, root, title, runs, editPath, pause, gc, processes, label = '' ] = process.argv.slice(2);
const S = await import(pathToFileURL(path.join(tool, 'scripts/check-page/speed.mjs')).href);
const sample = (await S.loadSamples(root)).find(s => s.title === title);
const t = await S.selfTest(sample, root, { runs: Number(runs), edit: { keys: editPath.split('.'), path: editPath, base: null }, pause: Number(pause), gc, processes: Number(processes) });
if (process.env.ST_OUT) (await import('fs')).writeFileSync(process.env.ST_OUT, JSON.stringify(t)); console.log(`${label} ${S.selfTestLine(t)} | balanced ${(100 * t.added).toFixed(2)}% | ${processes} pairs of processes`);
process.exit(0);
