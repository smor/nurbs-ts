// Wall-clock budgets for performance checks: a test that asserts how long an operation took.
//
// They apply in the nightly run only (NIGHTLY=1), on a quiet machine. In the everyday gate a busy machine (another
// repository's build, a coverage run) makes a run slow, not wrong, so there the budget is unbounded and the test
// still checks its geometry. The budget is scaled under coverage like the suites' timeouts (budget.cjs).
const budget = require('./budget.cjs');

module.exports = function perf(ms) {
	return process.env.NIGHTLY === '1' ? budget(ms) : Infinity;
};
