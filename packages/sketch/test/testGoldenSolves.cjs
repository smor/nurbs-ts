var should = require('should');
var fs = require('fs'), path = require('path');

// The sketch package's default path is the same as before slice 4 of #650 (the review's B2): a hash of `solveSketch`'s
// whole result (its JSON, typed arrays as lists; or the words of its refusal) for every sketch document of the
// repository's samples and fixtures, recorded at 683bec46 (before the reused diagnosis and the chance checks reading each
// point once), against the same hash now, without the option. A hash is of the result's every byte: the solve's floats
// come from IEEE operations and Fdlibm, so they are the same on every machine.
describe('solveSketch without options gives what it gave before slice 4, on every sketch of the samples and fixtures (packages/sketch, #650)', function () {
	var lib = require('@nurbs-ts/sketch');
	var G = require('./support/golden.cjs');
	var golden = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'golden-solves.json'), 'utf8'));

	it('gives each recorded sketch\'s result byte for byte', function () {
		var now = new Map(G.sketches()), same = 0, differ = [], gone = [];
		for (var key of Object.keys(golden.solves)) {
			var doc = now.get(key);
			if (doc == null) { gone.push(key); continue; }
			if (G.hashOf(lib.solveSketch, doc) == golden.solves[key]) same++; else differ.push(key);
		}
		console.log('      ' + same + ' of ' + Object.keys(golden.solves).length + ' sketches recorded at ' + golden.recorded + ' solve to the same bytes; ' + gone.length + ' no longer in the repository');
		differ.should.eql([], 'sketches whose result changed');
		// (a sample or fixture removed later leaves its record unread; most must still be there for the test to mean anything)
		same.should.be.above(150);
	});
});
