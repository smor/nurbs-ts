// Finishes one test, then never ends the next, on purpose (#309): the run shows a sign of life, then goes quiet.
// Run only by test/testGateWatchdog.cjs.
describe('gate fixture: a test that passes, then one that never ends', function () {
	it('passes', function () {});
	it('waits for ever', function () {
		this.timeout(0);
		return new Promise(function () { setInterval(function () {}, 1000); });
	});
});
