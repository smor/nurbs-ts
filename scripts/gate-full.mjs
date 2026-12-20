// The nightly gate (`npm run gate:full`): every check and every test, on a quiet machine. See test/README.md,
// "Two levels". Its exit code is the verdict; each step runs even after one fails, so a night reports them all.
//
//   1. the build first, then typecheck, the editor's typecheck (#604: esbuild builds it without types), layers, lint, ratchets and audit:tools (the counts of the standard tools against
//      their baseline). The build comes first because a package's kernel import (`../../../dist/core/…`, #351) reads
//      dist/ when it exists: in a checkout that keeps last night's dist/ (the nightly's worktree), typecheck and
//      audit:tools would read the old kernel's declarations (#463: Fit.throughPoints, the night of 2026-12-14). A red
//      build leaves dist/ half updated: read its errors first, the later steps' may follow from them;
//   2. every test, @slow included, with the wall-clock budgets on (NIGHTLY=1, test/support/perf.cjs),
//      written as a mocha JSON report (--report <path>, out/test-report.json by default): the night's timings;
//   3. check-slow on that report: no untagged test takes 3 s or more. It runs whenever step 2 wrote a report, red or
//      green: a failed test is in the report with its time, and a red night must not hide a slow untagged test (#657;
//      recent nights were red and check-slow never ran);
//   4. `npm run apps`: the demos, the playground, the viewer, the editor and the API docs build;
//   5. the suite again under coverage, which fails below the thresholds of the `coverage` script.
// There is no CI on GitHub: this run, on the owner's machine, is where these steps are checked.
//
// The two steps that run the suite use `testWorkers()` mocha workers and GOMAXPROCS=2 for esbuild (test/support/workers.cjs,
// #658), printed first ("gate:full: 4 workers (…)"); the coverage run reads them through .mocharc.cjs.
//
// The two steps that run the suite are watched (scripts/mocha-watchdog.mjs, #272): a run that prints nothing and
// finishes no test for `IDLE_LIMIT_MS` (times the coverage slowdown, under coverage) is stopped and fails, its failures
// so far are printed, and the spec files it had not finished are run again one at a time without --parallel.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { IDLE_LIMIT_MS, runWatched } from './mocha-watchdog.mjs';
import { specFiles } from './specs.mjs';

const args = process.argv.slice(2);
const at = args.indexOf('--report');
const report = path.resolve(at >= 0 ? args[at + 1] : 'out/test-report.json');
mkdirSync(path.dirname(report), { recursive: true });

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const mocha = path.join('node_modules', '.bin', 'mocha');
const require = createRequire(import.meta.url);
const config = require(path.resolve('.mocharc.cjs'));
const { COVERAGE_SLOWDOWN } = require(path.resolve('test/support/budget.cjs'));
const specs = specFiles();
// the workers and esbuild's thread cap, from the one place that sets them (also read by .mocharc.cjs)
const { testWorkers, workerEnv } = require('../test/support/workers.cjs');
const workers = testWorkers();
console.log(`gate:full: ${workers.count} worker${workers.count === 1 ? '' : 's'} (${workers.why}), esbuild ${workerEnv().GOMAXPROCS} threads in each`);
// one spec file on its own, without --parallel, with the config's other settings
const rerun = f => [ mocha, [ '--no-config', '--forbid-only', '--timeout', String(config.timeout), ...config.require.flatMap(r => [ '--require', r ]), f ] ];
// the steps that run the suite, and how long each may stay quiet
const watched = { 'every test' : IDLE_LIMIT_MS, coverage : IDLE_LIMIT_MS * COVERAGE_SLOWDOWN };

const steps = [
	[ 'build', npm, [ 'run', '--silent', 'build' ] ],
	[ 'typecheck', npm, [ 'run', '--silent', 'typecheck' ] ],
	[ 'typecheck:editor', npm, [ 'run', '--silent', 'typecheck:editor' ] ],
	[ 'layers', npm, [ 'run', '--silent', 'layers' ] ],
	[ 'lint', npm, [ 'run', '--silent', 'lint' ] ],
	[ 'ratchets', npm, [ 'run', '--silent', 'ratchets' ] ],
	[ 'audit:tools', npm, [ 'run', '--silent', 'audit:tools' ] ],
	[ 'every test', path.join('node_modules', '.bin', 'mocha'), [ '--jobs', String(workers.count), '--reporter', 'json', '--reporter-option', `output=${report}` ], { NIGHTLY: '1', ...workerEnv() } ],
	[ 'check-slow', process.execPath, [ 'scripts/check-slow.mjs', report ] ],
	[ 'apps', npm, [ 'run', '--silent', 'apps' ] ],
	[ 'coverage', npm, [ 'run', '--silent', 'coverage' ], workerEnv() ],
];

const results = [];
for (const [ label, cmd, argv, env ] of steps) {
	// check-slow reads the report the run before it wrote, failed tests included; a run stopped before it wrote one
	// leaves nothing to judge. The old report is removed first, so last night's is never judged as tonight's.
	if (label === 'every test') rmSync(report, { force: true });
	if (label === 'check-slow' && !existsSync(report)) {
		results.push({ label, status: null, s: 0 });
		continue;
	}
	const t0 = Date.now();
	let status, hung = false;
	if (label in watched) {
		const r = await runWatched({ label : `gate:full: ${label}`, cmd, argv, files : specs, rerun, env, idleMs : watched[label] });
		status = r.ok ? 0 : 1;
		hung = r.hung;
	} else status = spawnSync(cmd, argv, { stdio: 'inherit', env: { ...process.env, ...env } }).status;
	results.push({ label, status, s: Math.round((Date.now() - t0) / 1000) });
	console.log(`gate:full: ${label} ${status === 0 ? 'passed' : hung ? 'HUNG and was stopped' : 'FAILED'} in ${results.at(-1).s} s`);
}

const failed = results.filter(r => r.status !== 0 && r.status !== null).map(r => r.label);
const skipped = results.filter(r => r.status === null).map(r => r.label);
console.log(`gate:full: ${failed.length === 0 ? 'pass' : 'FAILED: ' + failed.join(', ')}${skipped.length ? ' (not run: ' + skipped.join(', ') + ')' : ''}; report ${path.relative(process.cwd(), report)}`);
console.log(`wb-summary: gate:full (${failed.length === 0 ? 'every check and test, apps, coverage' : 'failed: ' + failed.join(', ')})`);
process.exit(failed.length === 0 && skipped.length === 0 ? 0 : 1);
