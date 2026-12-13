// Fails on purpose (#272): a should.js assertion, whose error holds a reference cycle. Under mocha --parallel without
// test/support/gateHooks.cjs the worker never sends it back and the run hangs. Run only by test/testGateWatchdog.cjs.
require('should');
describe('gate fixture: a should.js failure', function () {
	it('compares a record with another', function () {
		({ key : 'vase', volume : 48165.42710400669 }).should.eql({ key : 'vase', volume : 48165.426992885594 }, 'the recorded volume');
	});
});
