// The pottery shelf's order effect, run by run: the scratch tool (vs/, with cpu time, page faults and context switches
// per timed edit) on <root> against <copy>, one pair of processes. Each timed run: its build, whether the same process ran
// just before it (back to back) or the other (after the other), wall ms, cpu ms of the whole process in that time,
// system ms, minor page faults, involuntary and voluntary context switches, and the whole request's time to done.
// Usage: node pot-cpu.mjs <tool root> <root> <copy> <title> <runs> <edit path> [label]
import path from 'path'; import { pathToFileURL } from 'url';
const [ tool, root, copy, title, runs, editPath, label = '' ] = process.argv.slice(2);
const S = await import(pathToFileURL(path.join(tool, 'scripts/check-page/speed.mjs')).href);
const sample = (await S.loadSamples(root)).find(s => s.title === title);
const r = await S.measureSample(sample, { roots: { before: root, after: copy } }, { runs: Number(runs), edit: { keys: editPath.split('.'), path: editPath, base: null } });
const all = globalThis.AA_LOG, med = a => { const s = [ ...a ].sort((x, y) => x - y); return s.length ? (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2 : NaN; };
const by = { backToBack: [], afterOther: [] };
for (let i = 1; i < all.length; i++) {
	const e = all[i], k = all[i - 1].b === e.b ? 'backToBack' : 'afterOther';
	console.log(`${label} j${e.j} ${e.b} ${k} wall ${e.ms.toFixed(1)} cpu ${e.cpuMs.toFixed(1)} sys ${e.sysMs.toFixed(1)} minflt ${e.minflt} nivcsw ${e.nivcsw} nvcsw ${e.nvcsw} done ${e.doneMs.toFixed(0)} gap ${(e.t0 - all[i - 1].t1).toFixed(0)}`);
	if (e.j >= 2) by[k].push(e);
}
for (const k of Object.keys(by)) { const x = by[k]; console.log(`${label} ${k} (${x.length}): wall ${med(x.map(e => e.ms)).toFixed(1)} cpu ${med(x.map(e => e.cpuMs)).toFixed(1)} sys ${med(x.map(e => e.sysMs)).toFixed(1)} minflt ${med(x.map(e => e.minflt))} nivcsw ${med(x.map(e => e.nivcsw))}`); }
console.log(`${label} added ${(100 * r.added).toFixed(2)}% ${S.orderLine(r.orders)}`);
process.exit(0);
