// Mocha configuration. The default time budget per test is scaled under coverage like the slow suites' budgets
// (see test/support/budget.cjs).
const budget = require('./test/support/budget.cjs');
// the workers: the performance cores on a Mac, the cores less one elsewhere; esbuild takes 2 threads in each test
// process (test/support/workers.cjs, #658). The workers are forked after this file is read, so they inherit GOMAXPROCS.
// Only a mocha process takes it: the gates read this file too, and their build and apps steps keep every core
const workers = require('./test/support/workers.cjs');
const path = require('path');
if (/^mocha(\.js)?$|^_mocha$/.test(path.basename(process.argv[1] ?? ''))) Object.assign(process.env, workers.workerEnv());

module.exports = {
	// the library's specs, then each workspace package's (#319); scripts/specs.mjs lists the same files for the gates
	spec : [ 'test/*.cjs', 'packages/*/test/*.cjs' ],
	timeout : budget(20000),
	parallel : true,
	jobs : workers.testWorkers().count,
	'forbid-only' : true,
	// root hooks in every process: a failed test's error is made safe for --parallel, and the gates' watchdog sees
	// progress (test/support/gateHooks.cjs, #272)
	require : [ './test/support/gateHooks.cjs' ],
};
