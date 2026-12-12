// Recomputes every row of run 5's browser times.json (21 runs, an odd count) with the balanced estimator: the last
// before-first run (run 21, j = 20, the only extra one of the larger order) is dropped from each row, chosen in advance
// by its position, not by its value, leaving 10 runs in each order; then timeRow and nodeSceneTime of this branch with
// the Node scene times of the given speed.json. Usage: node rebalance.mjs <root> <times.json> <speed.json> <out>
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const [ root, timesFile, speedFile, out ] = process.argv.slice(2);
const { timeRow, nodeSceneTime } = await import(pathToFileURL(path.join(path.resolve(root), 'scripts/check-page/screens.mjs')).href);
const t = JSON.parse(readFileSync(timesFile, 'utf8')), speed = JSON.parse(readFileSync(speedFile, 'utf8'));
if (t.runs !== 21) throw new Error('expected 21 runs');
const p = x => (100 * x).toFixed(2) + '%';
const rows = t.rows.map(r => {
	if (r.refused) return r;
	const sceneMs = nodeSceneTime(speed, r.app, r);
	if (sceneMs === null) throw new Error(`no Node scene time for ${r.app} ${r.id}`);
	const again = timeRow({ before: r.before.all.slice(0, 20), after: r.after.all.slice(0, 20), sceneMs, limit: t.limit });
	return { app: r.app, id: r.id, title: r.title, ...again, addedUnbalanced21: r.added, shareBefore: r.share };
});
writeFileSync(out, JSON.stringify({ ...t, runs: 20, dropped: 'run 21 (j = 20), the extra before-first run', sceneTimes: { file: path.basename(speedFile), commit: speed.commit, viewer: speed.viewer ? speed.viewer.commit : null }, rows }, null, 1));
for (const r of rows) console.log(`${r.app}\t${r.id}\tadded ${p(r.added)} (unbalanced 21: ${p(r.addedUnbalanced21)}; before first ${p(r.orders.beforeFirst.added)}, after first ${p(r.orders.afterFirst.added)})\tshare ${p(r.share)}\t${r.ok ? 'ok' : r.why.join('; ')}`);
console.log(`${rows.filter(r => r.ok).length} of ${rows.length} rows within 5% on both`);
