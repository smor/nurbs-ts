// The check a pull request needs (CI's `trailers` job): every commit made by a workbench job carries the result of the
// gate it ran on (test/README.md, "Two levels"; smor/workbench, "When main takes nothing without a PR").
//
// A commit with a `Workbench-Job` trailer (or 507's older `Speedrun-Model`) must also carry
//   Tested-Affected: pass, <what ran> vs <base> <sha>
//   Tested-Tree: <the tree the gates ran on>
// A commit without a job trailer passes: a person's or a session's commit ran the gates through the pre-push hook.
// `Tested-Tree` is not compared with the commit's own tree: a landing retested on a newer main keeps the trailers of
// its first run (workbench's README says why).
//
//   node scripts/check-trailers.mjs <base> [<head>]     the commits in base..head (head: HEAD)
import { execFileSync } from 'node:child_process';

const [ base, head = 'HEAD' ] = process.argv.slice(2);
if (!base) {
	console.error('usage: node scripts/check-trailers.mjs <base> [<head>]');
	process.exit(2);
}
const git = (...a) => execFileSync('git', a, { encoding: 'utf8' });

const JOB = [ 'Workbench-Job', 'Speedrun-Model' ];
// one record per commit: its sha and subject, then its trailers as "Key: value" lines (git's own parser)
const SEP = '\u001e';
const records = git('log', '--no-merges', `--format=%H %s%n%(trailers:only,unfold)${SEP}`, `${base}..${head}`)
	.split(SEP).map(r => r.trim()).filter(Boolean);

let bad = 0;
for (const r of records) {
	const [ first, ...lines ] = r.split('\n');
	const trailers = new Map();
	for (const l of lines) {
		const m = /^([A-Za-z0-9-]+):\s*(.*)$/.exec(l);
		if (m) trailers.set(m[1], m[2]);
	}
	const job = JOB.find(k => trailers.has(k));
	if (job === undefined) continue;
	const tested = trailers.get('Tested-Affected') ?? '';
	const tree = trailers.get('Tested-Tree') ?? '';
	const wrong = [];
	if (!/^pass\b/.test(tested)) wrong.push(tested ? `Tested-Affected is "${tested}", not a pass` : 'no Tested-Affected');
	if (!/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/.test(tree)) wrong.push(tree ? `Tested-Tree "${tree}" is not a tree id` : 'no Tested-Tree');
	if (wrong.length) {
		bad++;
		console.error(`check-trailers: ${first.slice(0, 12)} (${job}: ${trailers.get(job)}): ${wrong.join('; ')}`);
	}
}
console.log(`check-trailers: ${records.length} commits in ${base}..${head}, ${bad} job commits without a passing gate`);
process.exit(bad === 0 ? 0 : 1);
