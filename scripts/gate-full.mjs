// The nightly gate (`npm run gate:full`): every check and every test, on a quiet machine. See test/README.md,
// "Two levels". Its exit code is the verdict; each step runs even after one fails, so a night reports them all.
//
//   1. typecheck, layers, lint, ratchets and audit:tools (the counts of the standard tools against their baseline);
//   2. the build, then every test, @slow included, with the wall-clock budgets on (NIGHTLY=1, test/support/perf.cjs),
//      written as a mocha JSON report (--report <path>, out/test-report.json by default): the night's timings;
//   3. check-slow on that report: no untagged test takes 3 s or more;
//   4. `npm run apps`: the demos, the playground, the viewer, the editor and the API docs build;
//   5. the suite again under coverage, which fails below the thresholds of the `coverage` script.
// There is no CI on GitHub: this run, on the owner's machine, is where these steps are checked.
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const at = args.indexOf('--report');
const report = path.resolve(at >= 0 ? args[at + 1] : 'out/test-report.json');
mkdirSync(path.dirname(report), { recursive: true });

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const steps = [
	[ 'typecheck', npm, [ 'run', '--silent', 'typecheck' ] ],
	[ 'layers', npm, [ 'run', '--silent', 'layers' ] ],
	[ 'lint', npm, [ 'run', '--silent', 'lint' ] ],
	[ 'ratchets', npm, [ 'run', '--silent', 'ratchets' ] ],
	[ 'audit:tools', npm, [ 'run', '--silent', 'audit:tools' ] ],
	[ 'build', npm, [ 'run', '--silent', 'build' ] ],
	[ 'every test', path.join('node_modules', '.bin', 'mocha'), [ '--reporter', 'json', '--reporter-option', `output=${report}` ], { NIGHTLY: '1' } ],
	[ 'check-slow', process.execPath, [ 'scripts/check-slow.mjs', report ] ],
	[ 'apps', npm, [ 'run', '--silent', 'apps' ] ],
	[ 'coverage', npm, [ 'run', '--silent', 'coverage' ] ],
];

const results = [];
for (const [ label, cmd, argv, env ] of steps) {
	// check-slow reads the report of the run before it: without a finished run there is nothing to judge
	if (label === 'check-slow' && results.at(-1).status !== 0) {
		results.push({ label, status: null, s: 0 });
		continue;
	}
	const t0 = Date.now();
	const r = spawnSync(cmd, argv, { stdio: 'inherit', env: { ...process.env, ...env } });
	results.push({ label, status: r.status, s: Math.round((Date.now() - t0) / 1000) });
	console.log(`gate:full: ${label} ${r.status === 0 ? 'passed' : 'FAILED'} in ${results.at(-1).s} s`);
}

const failed = results.filter(r => r.status !== 0 && r.status !== null).map(r => r.label);
const skipped = results.filter(r => r.status === null).map(r => r.label);
console.log(`gate:full: ${failed.length === 0 ? 'pass' : 'FAILED: ' + failed.join(', ')}${skipped.length ? ' (not run: ' + skipped.join(', ') + ')' : ''}; report ${path.relative(process.cwd(), report)}`);
console.log(`wb-summary: gate:full (${failed.length === 0 ? 'every check and test, apps, coverage' : 'failed: ' + failed.join(', ')})`);
process.exit(failed.length === 0 && skipped.length === 0 ? 0 : 1);
