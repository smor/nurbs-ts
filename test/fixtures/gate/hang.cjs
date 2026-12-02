// Never ends, on purpose (#272): a test with no timeout whose promise never settles, kept alive by a timer.
// Run only by test/testGateWatchdog.cjs.
describe('gate fixture: a test that never ends', function () {
	it('waits for ever', function () {
		this.timeout(0);
		return new Promise(function () { setInterval(function () {}, 1000); });
	});
});
