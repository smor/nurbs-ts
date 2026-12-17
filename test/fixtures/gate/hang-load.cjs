// Never finishes loading, on purpose (#309): mocha prints nothing and finishes no test, so only the watchdog's start-up
// limit can stop it. Atomics.wait blocks without using the processor. Run only by test/testGateWatchdog.cjs.
Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);
describe('gate fixture: a spec file that never loads', function () {
	it('is never reached', function () {});
});
