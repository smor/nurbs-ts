// Mocha configuration. The default time budget per test is scaled under coverage like the slow suites' budgets
// (see test/support/budget.cjs).
const budget = require('./test/support/budget.cjs');

module.exports = {
	spec : 'test/*.cjs',
	timeout : budget(20000),
	parallel : true,
	'forbid-only' : true,
	// root hooks in every process: a failed test's error is made safe for --parallel, and the gates' watchdog sees
	// progress (test/support/gateHooks.cjs, #272)
	require : [ './test/support/gateHooks.cjs' ],
};
