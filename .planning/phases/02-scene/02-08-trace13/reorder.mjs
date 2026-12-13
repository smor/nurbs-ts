// Applies another run order to recorded browser runs (the worker's slow edits come every 2nd or 3rd edit of its own,
// whatever the order): node reorder.mjs <tool root> <times.json> <title> [<times.json> <title> ...]
import path from 'path'; import { pathToFileURL } from 'url'; import { readFileSync } from 'fs';
const [ root, ...rest ] = process.argv.slice(2);
const S = await import(pathToFileURL(path.join(root, 'scripts/check-page/speed.mjs')).href);
for (let i = 0; i < rest.length; i += 2) {
	const rec = JSON.parse(readFileSync(rest[i], 'utf8'));
	const rows = [ ...(rec.rows || []), ...((rec.selfTest || {}).rows || []) ].filter(r => r.title === rest[i + 1] && r.before && r.before.all);
	for (const r of rows) for (const name of Object.keys(S.ORDERS)) {
		const b = S.balanced(r.before.all, r.after.all, S.ORDERS[name]);
		console.log(`${path.basename(path.dirname(rest[i]))} ${rest[i + 1]} ${name}: before first ${(100 * b.beforeFirst.added).toFixed(2)}%, after first ${(100 * b.afterFirst.added).toFixed(2)}%, balanced ${(100 * b.added).toFixed(2)}%`);
	}
}
process.exit(0);
