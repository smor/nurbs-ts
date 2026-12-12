// Recomputes every row of a browser times.json (screens.mjs --time) with the Node scene times of another speed.json, as
// screens.mjs would have with --scene-times <that file>: timeRow on the same browser runs and nodeSceneTime of the new file.
// The browser runs are unchanged. Usage: node reshare.mjs <root> <times.json> <speed.json> <out>
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const [ root, timesFile, speedFile, out ] = process.argv.slice(2);
const { timeRow, nodeSceneTime } = await import(pathToFileURL(path.join(path.resolve(root), 'scripts/check-page/screens.mjs')).href);
const t = JSON.parse(readFileSync(timesFile, 'utf8')), speed = JSON.parse(readFileSync(speedFile, 'utf8'));
const rows = t.rows.map(r => {
	if (r.refused) return r;
	const sceneMs = nodeSceneTime(speed, r.app, r);
	if (sceneMs === null) throw new Error(`no Node scene time for ${r.app} ${r.id}`);
	const again = timeRow({ before: r.before.all, after: r.after.all, sceneMs, limit: t.limit });
	return { ...r, ...again, sceneMsBefore: r.sceneMs, shareBefore: r.share };
});
const record = { ...t, sceneTimes: { file: path.basename(speedFile), commit: speed.commit ?? null, viewer: speed.viewer ? speed.viewer.commit : null, recomputed: 'tools/reshare.mjs: the browser runs of ' + path.basename(timesFile) + ' with these Node scene times' }, rows };
writeFileSync(out, JSON.stringify(record, null, 1));
const p = x => (100 * x).toFixed(2) + '%';
for (const r of rows) console.log(`${r.app}\t${r.id}\tscene ${r.sceneMsBefore.toFixed(3)} -> ${r.sceneMs.toFixed(3)} ms\tshare ${p(r.shareBefore)} -> ${p(r.share)}\tadded ${p(r.added)}\t${r.ok ? 'ok' : r.why.join('; ')}`);
console.log(`${rows.filter(r => r.ok).length} of ${rows.length} rows within 5% on both`);
