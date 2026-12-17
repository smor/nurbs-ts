// Loads slowly and silently, then passes (#309): the start-up of mocha on a busy machine, which prints nothing until the
// spec file is loaded. Run only by test/testGateWatchdog.cjs.
Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2500);
describe('gate fixture: a spec file that loads slowly', function () {
	it('passes once loaded', function () {});
});
