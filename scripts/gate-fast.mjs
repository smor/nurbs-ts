// The everyday gate's tests (`npm run gate:fast`): every test not tagged @slow, plus the @slow tests of the spec files
// that the change touches. The nightly run (`npm run gate:full`) runs everything. See test/README.md, "Two levels".
//
// The change is the difference between the working tree (committed or not, untracked files included) and its merge
// base with the base branch: `--onto <ref>`, origin/main by default.
//
// Which @slow tests a change pulls in is read from the files, so it stays repeatable and needs no table to maintain:
//   - a changed spec file (test/*.cjs, or a package's packages/*/test/*.cjs) brings its own @slow tests;
//   - a changed source file src/**/X.ts brings the @slow tests of every spec file that names X as a word; a package's
//     packages/<p>/src/**/X.ts, those of the specs that name X and are the package's own or name "@nurbs-ts/<p>".
// Expects a fresh build in dist/ (the npm script builds first).
//
// Each mocha run is watched (scripts/mocha-watchdog.mjs, #272): a run that prints nothing and finishes no test for
// `IDLE_LIMIT_MS` is stopped, its failures so far are printed, the spec files it had not finished are run again one at a
// time without --parallel, and the gate fails.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { runWatched } from './mocha-watchdog.mjs';
import { specFiles } from './specs.mjs';

const args = process.argv.slice(2);
const at = args.indexOf('--onto');
const onto = at >= 0 ? args[at + 1] : 'origin/main';
const listOnly = args.includes('--list');

const git = (...a) => execFileSync('git', a, { encoding: 'utf8' }).trim();
const lines = s => s.split('\n').filter(Boolean);

const base = git('merge-base', 'HEAD', onto);
const changed = [ ...new Set([ ...lines(git('diff', '--name-only', base)), ...lines(git('ls-files', '--others', '--exclude-standard')) ]) ]
	.filter(f => existsSync(f));

const specs = specFiles();
const source = new Map(specs.map(f => [ f, readFileSync(f, 'utf8') ]));
const hasSlow = f => source.get(f).includes('@slow');

const slow = new Set();
for (const f of changed) {
	if (source.has(f) && hasSlow(f)) slow.add(f);
	const m = /^(?:packages\/([^/]+)\/)?src\/(?:.*\/)?([A-Za-z0-9_]+)\.ts$/.exec(f);
	if (m === null) continue;
	const word = new RegExp('\\b' + m[2] + '\\b');
	// a package's file is looked for only in the specs that can reach it: its own, and those that name the package
	const reaches = s => m[1] === undefined || s.startsWith(path.join('packages', m[1], 'test')) || source.get(s).includes(`@nurbs-ts/${m[1]}`);
	for (const s of specs) if (hasSlow(s) && reaches(s) && word.test(source.get(s))) slow.add(s);
}
const slowSpecs = [ ...slow ].sort();

console.log(`gate:fast: ${changed.length} files changed since ${onto} (${base.slice(0, 8)}); @slow tests of ${slowSpecs.length} spec files: ${slowSpecs.map(f => path.basename(f)).join(' ') || 'none'}`);
if (listOnly) process.exit(0);

const mocha = path.join('node_modules', '.bin', 'mocha');
// mocha adds the files named on its command line to the config's spec list, so the runs that name files take their
// settings from here (the config's, root hooks included)
const config = createRequire(import.meta.url)(path.resolve('.mocharc.cjs'));
const own = [ '--no-config', '--forbid-only', '--timeout', String(config.timeout), ...config.require.flatMap(r => [ '--require', r ]) ];
async function run(label, grep, argv, files) {
	const t0 = Date.now();
	const r = await runWatched({ label : `gate:fast: ${label}`, cmd : mocha, argv : [ ...grep, ...argv ], files,
		rerun : f => [ mocha, [ ...own, ...grep, f ] ] });
	const s = Math.round((Date.now() - t0) / 1000);
	console.log(`gate:fast: ${label} ${r.ok ? 'passed' : r.hung ? 'HUNG and was stopped' : 'FAILED'} in ${s} s`);
	return r.ok;
}

let ok = await run('untagged tests', [ '--grep', '@slow', '--invert' ], [], specs);
if (slowSpecs.length > 0) ok = await run('@slow tests of the touched spec files', [ '--grep', '@slow' ], [ ...own, '--parallel', ...slowSpecs ], slowSpecs) && ok;

// workbench reads this line into the commit's Tested-Affected trailer
console.log(`wb-summary: gate:fast (untagged tests, @slow of ${slowSpecs.map(f => path.basename(f, '.cjs')).join(', ') || 'none'})`);
process.exit(ok ? 0 : 1);
