// An A/A run of one sample through the scratch speed tool (vs/, with the AA_* knobs): the build at <root> against a copy
// of it at <copy>, each in its own process, as the table measures. Prints the balanced verdict, both orders, and each
// timed run's history: whether its process had just run (back to back) or the other process ran just before it.
// Usage: node aa.mjs <tool root> <root> <copy> <title> <runs> <edit path> [label]
import path from 'path'; import { pathToFileURL } from 'url';
const [ tool, root, copy, title, runs, editPath, label = '' ] = process.argv.slice(2);
const S = await import(pathToFileURL(path.join(tool, 'scripts/check-page/speed.mjs')).href);
const sample = (await S.loadSamples(root)).find(s => s.title === title);
const r = await S.measureSample(sample, { roots: { before: root, after: copy } }, { runs: Number(runs), edit: { keys: editPath.split('.'), path: editPath, base: null } });
const log = globalThis.AA_LOG.filter(e => e.j >= 2);
const med = a => { const s = [ ...a ].sort((x, y) => x - y); return s.length ? (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2 : NaN; };
const all = globalThis.AA_LOG;
const cls = { backToBack: [], afterOther: [] }, gcs = { backToBack: [], afterOther: [] };
for (let i = 0; i < all.length; i++) { const e = all[i]; if (e.j < 2 || i === 0) continue; const k = all[i - 1].b === e.b ? 'backToBack' : 'afterOther'; cls[k].push(e.ms); if (e.gc) gcs[k].push(e.gc.ms); }
let abab = '';
if (process.env.AA_SEQ === 'abab') {
	// pairs both ways on the strictly alternating sequence b a b a ...: (before_j, after_j) before first, (after_j, before_j+1) after first
	const b = r.before.all, a = r.after.all, bf = [], af = [];
	for (let j = 0; j < b.length; j++) bf.push(a[j] - b[j]);
	for (let j = 0; j + 1 < b.length; j++) af.push(b[j + 1] - a[j]);
	abab = ` abab: before-first pairs ${(100 * med(bf) / med(b)).toFixed(2)}%, after-first pairs ${(100 * -med(af) / med(b)).toFixed(2)}%`;
}
console.log(`${label} added ${(100 * r.added).toFixed(2)}% ${S.orderLine(r.orders)}; back to back ${med(cls.backToBack).toFixed(1)} ms (${cls.backToBack.length}), after the other ${med(cls.afterOther).toFixed(1)} ms (${cls.afterOther.length})${abab}; main-thread GC in a run: back to back ${med(gcs.backToBack).toFixed(1)} ms, after the other ${med(gcs.afterOther).toFixed(1)} ms`);
process.exit(0);
