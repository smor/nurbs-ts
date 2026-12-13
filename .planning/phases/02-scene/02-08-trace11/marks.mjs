// From marks.log (aa.mjs with AA_MARKS=1 and --trace-gc): for each timed run, how many ms of it a marking cycle was in
// progress (a Mark-Compact's "walltime since start of marking" window), back-to-back runs against runs after the other
// process. The two clocks (trace-gc's ms since the isolate started, performance.now) are a few ms apart.
import { readFileSync } from 'fs';
const text = readFileSync(process.argv[2], 'utf8').split('\n');
const runs = {}, marks = {};
for (const l of text) {
	let m = l.match(/^RUN (\d+) ([\d.]+) ([\d.]+) ([\d.]+)/);
	if (m) (runs[m[1]] ??= []).push({ s: +m[2], e: +m[3], ms: +m[4] });
	m = l.match(/^\[(\d+):\S+\s+([\d.]+) ms: Mark-Compact.*walltime since start of marking (\d+) ms/);
	if (m) (marks[m[1]] ??= []).push({ s: +m[2] - +m[3], e: +m[2] });
}
const pids = Object.keys(runs).sort((a, b) => a - b); // the before build's process is forked first
const runsN = runs[pids[0]].length - 2;
const order = j => j % 2 === 0 ? [ 0, 1 ] : [ 1, 0 ];
const seq = [ [ 0, 1 ], [ 0, 1 ] ];
for (let j = 0; j < runsN; j++) seq.push(order(j));
const flat = seq.flat(), idx = [ 0, 0 ], cls = { b2b: [], other: [] };
for (let i = 0; i < flat.length; i++) {
	const p = flat[i], r = runs[pids[p]][idx[p]++];
	if (i < 4) continue;
	const over = (marks[pids[p]] ?? []).reduce((a, w) => a + Math.max(0, Math.min(w.e, r.e) - Math.max(w.s, r.s)), 0);
	const atStart = (marks[pids[p]] ?? []).some(w => w.s <= r.s + 2 && w.e > r.s);
	(flat[i - 1] === p ? cls.b2b : cls.other).push({ ms: r.ms, over, atStart });
}
const med = a => { const s = [ ...a ].sort((x, y) => x - y); return (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2; };
for (const [ k, v ] of Object.entries(cls)) console.log(`${k}: ${v.length} runs, median ${med(v.map(x => x.ms)).toFixed(1)} ms, marking in progress at the start in ${v.filter(x => x.atStart).length}, ms under marking median ${med(v.map(x => x.over)).toFixed(1)}`);
