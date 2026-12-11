// Fails on purpose (#272): a should.js assertion on a large Float32Array. Run only by test/testGateWatchdog.cjs.
require('should');
describe('gate fixture: a failure on a large typed array', function () {
	it('compares two meshes', function () {
		var a = new Float32Array(300000), b = new Float32Array(300000);
		b[123] = 1;
		a.should.eql(b);
	});
});
