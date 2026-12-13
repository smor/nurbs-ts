// Time budgets for slow suites.
//
// A budget guards against performance regressions in the plain test runs (`npm test`, and the nightly `npm run gate:full`).
// Under coverage (c8 sets NODE_V8_COVERAGE) every function is instrumented and runs several times slower, so the
// same budget would fail for reasons unrelated to the change being tested: there it is scaled up.
// how many times slower a run under coverage is taken to be: the gates scale their hang watchdog by it too (#272)
const COVERAGE_SLOWDOWN = 5;
const SLOWDOWN = process.env.NODE_V8_COVERAGE ? COVERAGE_SLOWDOWN : 1;

module.exports = function budget(ms) {
	return ms * SLOWDOWN;
};
module.exports.COVERAGE_SLOWDOWN = COVERAGE_SLOWDOWN;
