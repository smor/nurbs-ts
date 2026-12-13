// From a marks log: for each run during whose end a marking cycle was in progress, how long after the run's end that
// cycle finished (in ms): the pause that lets it end before the next edit, if the process stays idle.
import { readFileSync } from 'fs';
const runs = {}, marks = {};
for (const l of readFileSync(process.argv[2], 'utf8').split('\n')) {
	let m = l.match(/^RUN (\d+) ([\d.]+) ([\d.]+)/);
	if (m) (runs[m[1]] ??= []).push({ s: +m[2], e: +m[3] });
	m = l.match(/^\[(\d+):\S+\s+([\d.]+) ms: Mark-Compact.*walltime since start of marking (\d+) ms/);
	if (m) (marks[m[1]] ??= []).push({ s: +m[2] - +m[3], e: +m[2] });
}
const tails = [];
let ends = 0;
for (const p of Object.keys(runs)) for (const r of runs[p]) { ends++; for (const w of marks[p] ?? []) if (w.s < r.e && w.e > r.e) tails.push(w.e - r.e); }
tails.sort((a, b) => a - b);
console.log(`${ends} run ends, ${tails.length} with marking in progress; ms until it finished: ${tails.map(x => x.toFixed(0)).join(' ')}`);
