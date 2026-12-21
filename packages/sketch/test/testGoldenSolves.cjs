// gate:fast draws: packages/sketch/src/ packages/constraints/src/ packages/sketch/test/support/golden.cjs packages/sketch/test/fixtures/golden-solves.json
var should = require('should');
var fs = require('fs'), path = require('path');
var budget = require('../../../test/support/budget.cjs');

// The sketch package's default path is the same as before slice 4 of #650 (the review's B2): a hash of `solveSketch`'s
// whole result (its JSON, typed arrays as lists; or the words of its refusal) for every sketch document of the
// repository's samples and fixtures, recorded at 683bec46 (before the reused diagnosis and the chance checks reading each
// point once), against the same hash now, without the option. Each record keeps a hash of its input too: a document
// edited since is counted apart (input changed), never as a solve that differs. A hash is of the result's every byte: the solve's floats
// come from IEEE operations and Fdlibm, so they are the same on every machine.
describe('solveSketch without options gives what it gave before slice 4, on every sketch of the samples and fixtures (packages/sketch, #650)', function () {
	var lib = require('@nurbs-ts/sketch');
	var G = require('./support/golden.cjs');
	var golden = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'golden-solves.json'), 'utf8'));

	// about 12 s alone (180 sketches solved and hashed), past its 20 s default under gate:fast's parallel workers (#680):
	// @slow, so gate:fast runs it when this spec, its helpers, the sketch package's or the constraints solver's sources
	// change (the `gate:fast draws:` line at the top: none of their file names is a word this spec writes), and the
	// nightly gate:full always
	it('gives each recorded sketch\'s result byte for byte, its input unchanged @slow', function () {
		this.timeout(budget(60000));
		var now = new Map(G.sketches()), same = 0, differ = [], gone = [], changed = [];
		for (var key of Object.keys(golden.solves)) {
			var doc = now.get(key), rec = golden.solves[key];
			if (doc == null) { gone.push(key); continue; }
			// a sample or fixture edited since: its record no longer says what this document gives (not a difference of the
			// solve; never a reason to record the golden again)
			if (G.inputOf(doc) != rec.input) { changed.push(key); continue; }
			if (G.hashOf(lib.solveSketch, doc) == rec.result) same++; else differ.push(key);
		}
		console.log('      ' + same + ' of ' + Object.keys(golden.solves).length + ' sketches recorded at ' + golden.recorded + ' solve to the same bytes; gone ' + gone.length + ', input changed ' + changed.length);
		differ.should.eql([], 'sketches whose result changed');
		// (a sample or fixture removed or edited later leaves its record unread; most must still be read for the test to
		// mean anything)
		same.should.be.above(150);
	});
});
