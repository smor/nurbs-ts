// Time budgets for slow suites.
//
// A budget guards against performance regressions in the plain test runs (`npm test`, and the nightly `npm run gate:full`).
// Under coverage (c8 sets NODE_V8_COVERAGE) every function is instrumented and runs several times slower, so the
// same budget would fail for reasons unrelated to the change being tested: there it is scaled up.
const SLOWDOWN = process.env.NODE_V8_COVERAGE ? 5 : 1; // COVERAGE_SLOWDOWN, below

module.exports = function budget(ms) {
	return ms * SLOWDOWN;
};
// how many times slower a run under coverage is taken to be: the gates scale their hang watchdog by it (#272)
module.exports.COVERAGE_SLOWDOWN = 5;
