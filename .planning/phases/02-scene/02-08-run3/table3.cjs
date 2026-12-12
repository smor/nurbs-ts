// Prints run 3's table (every row) and the split of the rows over 5% by the before time (20 ms), as markdown.
const t = require(process.argv[2]);
const p = x => (x * 100).toFixed(2) + '%', f = x => (typeof x === 'number' ? x : x.median).toFixed(1);
const name = r => (r.app === 'editor' ? 'Editor: ' : 'Viewer: ') + r.title;
const line = r => r.refused ? `| ${name(r)} | refused: ${r.refused} |||||||` :
	`| ${name(r)} | ${f(r.before)} | ${f(r.after)} | ${r.added > 0.05 ? '**' + p(r.added) + '**' : p(r.added)} | ${f(r.pairDiff)} (${r.pairDiff.p25.toFixed(1)}/${r.pairDiff.p75.toFixed(1)}) | ${p(r.share)} | ${f(r.reply.before)} → ${f(r.reply.after)} | ${f(r.page.before)} → ${f(r.page.after)} |`;
const head = '| Sample | Before ms | After ms | Added | Paired diff ms, median (p25/p75) | Scene\'s share | Worker before → after | Drawing before → after |\n|---|---|---|---|---|---|---|---|';
console.log(head); for (const r of t.rows) console.log(line(r));
const over = t.rows.filter(r => !r.refused && !r.ok);
const a = over.filter(r => r.before.median >= 20), b = over.filter(r => r.before.median < 20);
console.log(`\nOver 5%: ${over.length}. (a) before 20 ms or more: ${a.length ? a.map(r => `${name(r)} ${p(r.added)}`).join('; ') : 'none'}. (b) under 20 ms: ${b.length ? b.map(r => `${name(r)} ${p(r.added)}`).join('; ') : 'none'}.`);
const ok = t.rows.filter(r => r.ok), timed = t.rows.filter(r => !r.refused);
console.log(`Within 5%: ${ok.length} (the largest ${p(Math.max(...ok.map(r => r.added)))}); scene's share at most ${p(Math.max(...timed.map(r => r.share)))}; refused ${t.rows.length - timed.length}; runs ${[ ...new Set(timed.map(r => r.runs)) ]}.`);
