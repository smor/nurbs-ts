// Merges run 3's one-sample times.json files into one, in the order of the earlier run's rows, refusing parts that
// disagree on the commits, Chrome, flags, runs, warm-ups or limit. Usage: node merge-times.mjs <run3 dir> <order times.json> <out>
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
const [ dir, orderFile, out ] = process.argv.slice(2);
const order = JSON.parse(readFileSync(orderFile, 'utf8')).rows.map(r => r.app + ':' + r.id);
const parts = readdirSync(dir).filter(d => existsSync(path.join(dir, d, 'times.json'))).sort().map(d => ({ d, t: JSON.parse(readFileSync(path.join(dir, d, 'times.json'), 'utf8')) }));
const key = t => JSON.stringify([ t.before.commit, t.after.commit, t.chrome, t.flags, t.runs, t.warmups, t.limit, t.sceneTimes, t.window ]);
const first = parts[0].t;
for (const p of parts) if (key(p.t) !== key(first)) throw new Error(`part ${p.d} disagrees: ${key(p.t)} vs ${key(first)}`);
const rows = parts.flatMap(p => p.t.rows.map(r => ({ ...r, part: { dir: p.d, made: p.t.made, machine: p.t.machine, asleep: p.t.asleep } })));
const missing = order.filter(k => !rows.some(r => r.app + ':' + r.id === k));
if (missing.length) throw new Error(`no row for ${missing.join(', ')}`);
rows.sort((a, b) => order.indexOf(a.app + ':' + a.id) - order.indexOf(b.app + ':' + b.id));
const record = { ...first, made: first.made, asleep: parts.every(p => p.t.asleep), rows,
	note: 'browser run 6 (22 runs, balanced): each sample timed in its own process (screens.mjs --only), the pottery shelf last with --timeout 1800; merged by merge-times.mjs' };
writeFileSync(out, JSON.stringify(record, null, 2) + '\n');
console.log(`${rows.length} rows from ${parts.length} parts, runs ${first.runs}, before ${first.before.commit.short} after ${first.after.commit.short}`);
