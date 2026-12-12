// Fails on purpose (#272) after leaving a MessagePort open with a listener, which keeps its process alive.
// Run only by test/testGateWatchdog.cjs.
require('should');
var worker_threads = require('node:worker_threads');
describe('gate fixture: a failure that leaves a port open', function () {
	it('opens a channel and fails', function () {
		var channel = new worker_threads.MessageChannel();
		channel.port1.on('message', function () {});
		(1).should.equal(2);
	});
});
